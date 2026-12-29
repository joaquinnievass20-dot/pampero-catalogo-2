import { ExpenseInvoiceType, SalesPendingAfipInvoice } from '../types';

export type AfipPendingMode = 'emitidos' | 'recibidos';

const stripAccentsLower = (raw: unknown): string =>
  String(raw ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * Parsea números en formato argentino ("322523,38", "1.234.567,89", "$ 390.253,28"),
 * formato inglés ("1,234.56") o celdas numéricas de Excel.
 */
export function parseArgentineNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const s = String(val ?? '')
    .trim()
    .replace(/\$/g, '')
    .replace(/\s+/g, '');
  if (!s || s === '-') return 0;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  let normalized = s;
  if (hasComma && hasDot) {
    // El último separador indica decimales
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    // En AFIP/ARCA la coma es siempre decimal (ej: 67729,91 o 322523,38)
    normalized = s.replace(',', '.');
  } else if (hasDot) {
    // Si tiene múltiples puntos o 3 dígitos exactos al final con 1 punto y longitud > 5, son miles
    const parts = s.split('.');
    if (parts.length > 2) {
      normalized = parts.join('');
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Parsea fechas de AFIP/ARCA: DD/MM/YYYY, YYYY-MM-DD, objeto Date o número serial de Excel.
 */
export function parseAfipDate(val: unknown): { fechaIso: string; fechaDisplay: string } | null {
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return { fechaIso: `${y}-${m}-${d}`, fechaDisplay: `${d}/${m}/${y}` };
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Número serial de Excel (base 1899-12-30 UTC)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return { fechaIso: `${y}-${m}-${d}`, fechaDisplay: `${d}/${m}/${y}` };
  }

  const s = String(val ?? '').trim();
  if (!s) return null;

  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const dd = String(day).padStart(2, '0');
      const mm = String(month).padStart(2, '0');
      return { fechaIso: `${year}-${mm}-${dd}`, fechaDisplay: `${dd}/${mm}/${year}` };
    }
  }

  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (ymd) {
    return {
      fechaIso: `${ymd[1]}-${ymd[2]}-${ymd[3]}`,
      fechaDisplay: `${ymd[3]}/${ymd[2]}/${ymd[1]}`,
    };
  }

  return null;
}

/**
 * Formatea un CUIT/CUIL de 11 dígitos como XX-XXXXXXXX-X.
 */
export function formatAfipCuit(raw: unknown): { cuitRaw: string; cuitFormatted: string } {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 11) {
    return {
      cuitRaw: digits,
      cuitFormatted: `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`,
    };
  }
  const trimmed = String(raw ?? '').trim();
  return {
    cuitRaw: digits,
    cuitFormatted: trimmed || digits,
  };
}

const AFIP_TIPO_CODE_MAP: Record<number, { tipoCodigo: string; isCreditNote: boolean }> = {
  1: { tipoCodigo: 'FA', isCreditNote: false },
  2: { tipoCodigo: 'NDA', isCreditNote: false },
  3: { tipoCodigo: 'NCA', isCreditNote: true },
  6: { tipoCodigo: 'FB', isCreditNote: false },
  7: { tipoCodigo: 'NDB', isCreditNote: false },
  8: { tipoCodigo: 'NCB', isCreditNote: true },
  11: { tipoCodigo: 'FC', isCreditNote: false },
  12: { tipoCodigo: 'NDC', isCreditNote: false },
  13: { tipoCodigo: 'NCC', isCreditNote: true },
  51: { tipoCodigo: 'FM', isCreditNote: false },
  52: { tipoCodigo: 'NDM', isCreditNote: false },
  53: { tipoCodigo: 'NCM', isCreditNote: true },
  201: { tipoCodigo: 'FCEA', isCreditNote: false },
  202: { tipoCodigo: 'NDEA', isCreditNote: false },
  203: { tipoCodigo: 'NCEA', isCreditNote: true },
  206: { tipoCodigo: 'FCEB', isCreditNote: false },
  207: { tipoCodigo: 'NDEB', isCreditNote: false },
  208: { tipoCodigo: 'NCEB', isCreditNote: true },
  211: { tipoCodigo: 'FCEC', isCreditNote: false },
  212: { tipoCodigo: 'NDEC', isCreditNote: false },
  213: { tipoCodigo: 'NCEC', isCreditNote: true },
};

/**
 * Convierte la columna "Tipo" de AFIP/ARCA (ej: "1 - Factura A", "3 - Nota de Crédito A")
 * a código estándar Pampero ("FA", "NCA", "FB", etc.).
 */
export function mapAfipTipoToCode(rawTipo: string): { tipoCodigo: string; isCreditNote: boolean } {
  const s = String(rawTipo || '').trim();
  const numPrefix = /^(\d{1,3})\s*-/.exec(s) || /^(\d{1,3})$/.exec(s);
  if (numPrefix) {
    const codeNum = Number(numPrefix[1]);
    if (AFIP_TIPO_CODE_MAP[codeNum]) {
      return AFIP_TIPO_CODE_MAP[codeNum];
    }
  }

  const lower = stripAccentsLower(s);
  const letterMatch = /\b([abcm])\s*$/i.exec(lower);
  const letter = (letterMatch ? letterMatch[1] : '').toUpperCase();

  if (lower.includes('nota de credito') || lower.startsWith('nc')) {
    return { tipoCodigo: `NC${letter || 'A'}`, isCreditNote: true };
  }
  if (lower.includes('nota de debito') || lower.startsWith('nd')) {
    return { tipoCodigo: `ND${letter || 'A'}`, isCreditNote: false };
  }
  if (lower.includes('factura') || lower.startsWith('f')) {
    return { tipoCodigo: `F${letter || 'A'}`, isCreditNote: false };
  }
  return { tipoCodigo: 'COMP', isCreditNote: false };
}

/**
 * Formatea comprobante con padding oficial de Pampero: "FA 00001-00000132".
 */
export function formatAfipComprobante(
  tipoCodigo: string,
  puntoVenta: number,
  numero: number
): string {
  const pv = String(Math.max(0, Math.trunc(puntoVenta))).padStart(5, '0');
  const nro = String(Math.max(0, Math.trunc(numero))).padStart(8, '0');
  return `${tipoCodigo.toUpperCase()} ${pv}-${nro}`;
}

/**
 * Formatea solo el número de comprobante ("00001-00000132") para formularios que separan Tipo y Número (Proveedores).
 */
export function formatAfipInvoiceNumberOnly(puntoVenta: number, numero: number): string {
  const pv = String(Math.max(0, Math.trunc(puntoVenta))).padStart(5, '0');
  const nro = String(Math.max(0, Math.trunc(numero))).padStart(8, '0');
  return `${pv}-${nro}`;
}

/**
 * Mapea un tipo de comprobante AFIP/ARCA a ExpenseInvoiceType del módulo Costos / Proveedores.
 */
export function mapAfipTipoToExpenseInvoiceType(
  tipoComprobanteRaw: string,
  tipoCodigo?: string
): ExpenseInvoiceType {
  const code = (tipoCodigo || mapAfipTipoToCode(tipoComprobanteRaw).tipoCodigo).toUpperCase();
  if (code.startsWith('NC')) return 'Nota de Crédito';
  if (code.startsWith('ND')) return 'Nota de Débito';
  if (code === 'FB' || code === 'FCEB') return 'Factura B';
  if (code === 'FC' || code === 'FCEC') return 'Factura C';
  if (code === 'FA' || code === 'FCEA' || code === 'FM') return 'Factura A';
  const lower = stripAccentsLower(tipoComprobanteRaw);
  if (lower.includes('recibo') || lower.includes('ticket')) return 'Recibo / Ticket';
  return 'Factura A';
}

/**
 * Normaliza cualquier representación de comprobante ("FA 00001-00000132", "FA 1-132",
 * "Factura A 0001-132") a una clave canónica ("FA|1|132") para detectar duplicados
 * contra `Base_General` sin falsos negativos por ceros o espacios.
 */
export function normalizeAfipComprobanteKey(raw: string | undefined | null): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';

  const match = /^([A-Z]{1,5})\s*0*(\d+)\s*[-/]\s*0*(\d+)$/.exec(clean);
  if (match) {
    return `${match[1]}|${Number(match[2])}|${Number(match[3])}`;
  }

  // Fallback si viene con texto tipo "FACTURA A 00001-00000132"
  const numPart = /0*(\d+)\s*[-/]\s*0*(\d+)$/.exec(clean);
  if (numPart) {
    const prefix = clean.slice(0, numPart.index).trim();
    const { tipoCodigo } = mapAfipTipoToCode(prefix);
    return `${tipoCodigo}|${Number(numPart[1])}|${Number(numPart[2])}`;
  }

  return clean.replace(/\s+/g, ' ');
}

/**
 * Extrae el par numérico canónico "pv|nro" de cualquier número de factura ("00001-00000132", "FA 1-132", "1-132").
 */
export function normalizeAfipPvNumKey(raw: string | undefined | null): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  const m = /0*(\d+)\s*[-/]\s*0*(\d+)$/.exec(clean);
  if (m) return `${Number(m[1])}|${Number(m[2])}`;
  const digits = clean.replace(/\D/g, '');
  return digits ? String(Number(digits) || digits) : '';
}

/**
 * Construye clave canónica para facturas de PROVEEDORES (Comprobantes Recibidos),
 * combinando CUIT del emisor + punto de venta + número (para evitar colisiones entre distintos proveedores).
 */
export function buildSupplierAfipMatchKey(params: {
  cuit?: string | null;
  comprobanteOrNumber?: string | null;
}): string {
  const pvNum = normalizeAfipPvNumKey(params.comprobanteOrNumber);
  if (!pvNum) return '';
  const cuitDigits = String(params.cuit || '').replace(/\D/g, '');
  return cuitDigits.length >= 8 ? `${cuitDigits}|${pvNum}` : `NOCUIT|${pvNum}`;
}

export function getAfipInvoiceMatchKey(
  inv: Pick<SalesPendingAfipInvoice, 'comprobante' | 'cuitRaw' | 'cuitFormatted'>,
  mode: AfipPendingMode = 'emitidos'
): string {
  if (mode === 'recibidos') {
    return buildSupplierAfipMatchKey({
      cuit: inv.cuitRaw || inv.cuitFormatted,
      comprobanteOrNumber: inv.comprobante,
    });
  }
  return normalizeAfipComprobanteKey(inv.comprobante);
}

export function inferAfipCondicionIva(params: {
  iva21: number;
  neto21: number;
  iva105: number;
  neto105: number;
  totalIva: number;
  opExentas: number;
  netoNoGravado: number;
  impTotal: number;
}): '21%' | '10,5%' | 'IVA Exento' {
  if (params.iva21 > 0.01 || params.neto21 > 0.01) return '21%';
  if (params.iva105 > 0.01 || params.neto105 > 0.01) return '10,5%';
  if (params.totalIva <= 0.01 && (params.opExentas > 0 || params.netoNoGravado > 0 || params.impTotal > 0)) {
    return 'IVA Exento';
  }
  return '21%';
}

interface AfipColumnMap {
  fecha: number;
  tipo: number;
  puntoVenta: number;
  numeroDesde: number;
  numeroHasta: number;
  cae: number;
  tipoDocReceptor: number;
  nroDocReceptor: number;
  denominacionReceptor: number;
  tipoCambio: number;
  moneda: number;
  iva105: number;
  neto105: number;
  iva21: number;
  neto21: number;
  netoGravadoTotal: number;
  netoNoGravado: number;
  opExentas: number;
  otrosTributos: number;
  totalIva: number;
  impTotal: number;
}

function detectAfipHeaderRow(
  rows: unknown[][]
): { headerIndex: number; cols: AfipColumnMap; detectedMode: AfipPendingMode } | null {
  const maxScan = Math.min(rows.length, 20);
  for (let i = 0; i < maxScan; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length < 6) continue;
    const normCells = row.map((c) => stripAccentsLower(c));

    const findCol = (predicate: (cell: string) => boolean): number =>
      normCells.findIndex((cell) => Boolean(cell) && predicate(cell));

    const fecha = findCol((c) => c === 'fecha' || c.startsWith('fecha '));
    const tipo = findCol((c) => c === 'tipo' || c === 'tipo comprobante' || c.startsWith('tipo de comprobante'));
    const puntoVenta = findCol((c) => c.includes('punto de venta') || c === 'pto. venta' || c === 'pv');
    const numeroDesde = findCol((c) => c.includes('numero desde') || c === 'nro desde' || c === 'numero');
    const denominacionReceptor = findCol(
      (c) =>
        c.includes('denominacion receptor') ||
        c.includes('denominacion emisor') ||
        c.includes('razon social') ||
        c === 'proveedor' ||
        c === 'emisor' ||
        c === 'cliente'
    );

    if (fecha >= 0 && tipo >= 0 && puntoVenta >= 0 && numeroDesde >= 0 && denominacionReceptor >= 0) {
      const denomHeader = normCells[denominacionReceptor] || '';
      const detectedMode: AfipPendingMode =
        denomHeader.includes('emisor') || denomHeader === 'proveedor' ? 'recibidos' : 'emitidos';
      const numeroHasta = findCol((c) => c.includes('numero hasta') || c === 'nro hasta');
      const cae = findCol((c) => c.includes('autorizacion') || c === 'cae');
      const tipoDocReceptor = findCol((c) => c.includes('tipo doc'));
      const nroDocReceptor = findCol((c) => c.includes('nro. doc') || c.includes('nro doc') || c.includes('cuit'));
      const tipoCambio = findCol((c) => c.includes('tipo cambio'));
      const moneda = findCol((c) => c === 'moneda');
      const iva105 = findCol((c) => c === 'iva 10,5%' || c === 'iva 10.5%');
      const neto105 = findCol((c) => c.includes('neto grav') && (c.includes('10,5%') || c.includes('10.5%')));
      const iva21 = findCol((c) => c === 'iva 21%');
      const neto21 = findCol((c) => c.includes('neto grav') && c.includes('21%'));
      const netoGravadoTotal = findCol(
        (c) => c.includes('neto gravado total') || c === 'imp. neto gravado' || c === 'neto gravado'
      );
      const netoNoGravado = findCol((c) => c.includes('no gravado'));
      const opExentas = findCol((c) => c.includes('exenta'));
      const otrosTributos = findCol((c) => c.includes('otros tributos'));
      const totalIva = findCol((c) => c === 'total iva' || c === 'iva');
      const impTotal = findCol((c) => c.includes('imp. total') || c === 'imp total' || c === 'total');

      return {
        headerIndex: i,
        detectedMode,
        cols: {
          fecha,
          tipo,
          puntoVenta,
          numeroDesde,
          numeroHasta,
          cae,
          tipoDocReceptor,
          nroDocReceptor,
          denominacionReceptor,
          tipoCambio,
          moneda,
          iva105,
          neto105,
          iva21,
          neto21,
          netoGravadoTotal,
          netoNoGravado,
          opExentas,
          otrosTributos,
          totalIva,
          impTotal,
        },
      };
    }
  }
  return null;
}

export interface AfipParseResult {
  invoices: SalesPendingAfipInvoice[];
  skippedRows: number;
  headerDetected: boolean;
  detectedMode?: AfipPendingMode;
}

/**
 * Parsea la matriz de filas de un archivo Excel/CSV de AFIP/ARCA
 * ("Mis Comprobantes Emitidos" para Empresas o "Mis Comprobantes Recibidos" para Proveedores).
 */
export function parseAfipComprobantesRows(
  rows: unknown[][],
  uploadedBy?: string,
  nowIso = new Date().toISOString(),
  mode?: AfipPendingMode
): AfipParseResult {
  const detected = detectAfipHeaderRow(rows);
  if (!detected) {
    return { invoices: [], skippedRows: rows.length, headerDetected: false };
  }

  const { headerIndex, cols, detectedMode } = detected;
  const effectiveMode: AfipPendingMode = mode || detectedMode;
  const byId = new Map<string, SalesPendingAfipInvoice>();
  let skippedRows = 0;

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.every((c) => String(c ?? '').trim() === '')) {
      continue;
    }

    const parsedDate = parseAfipDate(row[cols.fecha]);
    const tipoRaw = String(row[cols.tipo] ?? '').trim();
    const razonSocial = String(row[cols.denominacionReceptor] ?? '').trim().replace(/\s+/g, ' ');
    const pv = Math.trunc(parseArgentineNumber(row[cols.puntoVenta]));
    const nroDesde = Math.trunc(parseArgentineNumber(row[cols.numeroDesde]));
    const nroHasta =
      cols.numeroHasta >= 0
        ? Math.trunc(parseArgentineNumber(row[cols.numeroHasta])) || nroDesde
        : nroDesde;

    if (!parsedDate || !tipoRaw || !razonSocial || nroDesde <= 0) {
      skippedRows += 1;
      continue;
    }

    const { tipoCodigo, isCreditNote } = mapAfipTipoToCode(tipoRaw);
    const comprobante = formatAfipComprobante(tipoCodigo, pv, nroDesde);
    const { cuitRaw, cuitFormatted } =
      cols.nroDocReceptor >= 0
        ? formatAfipCuit(row[cols.nroDocReceptor])
        : { cuitRaw: '', cuitFormatted: '' };

    const iva21 = cols.iva21 >= 0 ? parseArgentineNumber(row[cols.iva21]) : 0;
    const neto21 = cols.neto21 >= 0 ? parseArgentineNumber(row[cols.neto21]) : 0;
    const iva105 = cols.iva105 >= 0 ? parseArgentineNumber(row[cols.iva105]) : 0;
    const neto105 = cols.neto105 >= 0 ? parseArgentineNumber(row[cols.neto105]) : 0;
    const netoGravadoTotal =
      cols.netoGravadoTotal >= 0
        ? parseArgentineNumber(row[cols.netoGravadoTotal])
        : Math.round((neto21 + neto105) * 100) / 100;
    const netoNoGravado = cols.netoNoGravado >= 0 ? parseArgentineNumber(row[cols.netoNoGravado]) : 0;
    const opExentas = cols.opExentas >= 0 ? parseArgentineNumber(row[cols.opExentas]) : 0;
    const otrosTributos = cols.otrosTributos >= 0 ? parseArgentineNumber(row[cols.otrosTributos]) : 0;
    const totalIva =
      cols.totalIva >= 0
        ? parseArgentineNumber(row[cols.totalIva])
        : Math.round((iva21 + iva105) * 100) / 100;
    const impTotal =
      cols.impTotal >= 0
        ? parseArgentineNumber(row[cols.impTotal])
        : Math.round((netoGravadoTotal + netoNoGravado + opExentas + otrosTributos + totalIva) * 100) / 100;

    const pvPad = String(pv).padStart(5, '0');
    const nroPad = String(nroDesde).padStart(8, '0');
    const id =
      effectiveMode === 'recibidos'
        ? `AFIP_REC_${cuitRaw || 'NOCUIT'}_${tipoCodigo}_${pvPad}_${nroPad}`
        : `AFIP_${tipoCodigo}_${pvPad}_${nroPad}`;
    const suggestedCondicionIva = inferAfipCondicionIva({
      iva21,
      neto21,
      iva105,
      neto105,
      totalIva,
      opExentas,
      netoNoGravado,
      impTotal,
    });

    byId.set(id, {
      id,
      fechaIso: parsedDate.fechaIso,
      fechaDisplay: parsedDate.fechaDisplay,
      tipoComprobanteRaw: tipoRaw,
      tipoCodigo,
      isCreditNote,
      puntoVenta: pv,
      numeroDesde: nroDesde,
      numeroHasta: nroHasta,
      comprobante,
      cae: cols.cae >= 0 ? String(row[cols.cae] ?? '').trim() || undefined : undefined,
      tipoDocReceptor:
        cols.tipoDocReceptor >= 0 ? String(row[cols.tipoDocReceptor] ?? '').trim() || undefined : undefined,
      cuitRaw,
      cuitFormatted,
      razonSocial,
      moneda: cols.moneda >= 0 ? String(row[cols.moneda] ?? '$').trim() || '$' : '$',
      tipoCambio: cols.tipoCambio >= 0 ? parseArgentineNumber(row[cols.tipoCambio]) || 1 : 1,
      netoGravadoTotal: Math.round(netoGravadoTotal * 100) / 100,
      netoNoGravado: Math.round(netoNoGravado * 100) / 100,
      opExentas: Math.round(opExentas * 100) / 100,
      otrosTributos: Math.round(otrosTributos * 100) / 100,
      iva21: Math.round(iva21 * 100) / 100,
      neto21: Math.round(neto21 * 100) / 100,
      iva105: Math.round(iva105 * 100) / 100,
      neto105: Math.round(neto105 * 100) / 100,
      totalIva: Math.round(totalIva * 100) / 100,
      impTotal: Math.round(impTotal * 100) / 100,
      suggestedCondicionIva,
      status: 'pendiente',
      uploadedAt: nowIso,
      ...(uploadedBy ? { uploadedBy } : {}),
    });
  }

  return {
    invoices: Array.from(byId.values()).sort(
      (a, b) => b.fechaIso.localeCompare(a.fechaIso) || b.comprobante.localeCompare(a.comprobante)
    ),
    skippedRows,
    headerDetected: true,
    detectedMode: effectiveMode,
  };
}

/**
 * Parsea texto pegado directamente desde Excel/ARCA (separado por tabulaciones o punto y coma/comas).
 */
export function parseAfipComprobantesText(
  rawText: string,
  uploadedBy?: string,
  nowIso = new Date().toISOString(),
  mode?: AfipPendingMode
): AfipParseResult {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((ln) => ln.trim().length > 0);

  if (lines.length === 0) {
    return { invoices: [], skippedRows: 0, headerDetected: false };
  }

  // Detectar delimitador predominante (tabulación de Excel vs ';' de CSV ARCA vs ',')
  const sample = lines.slice(0, 5).join('\n');
  const delimiter = sample.includes('\t')
    ? '\t'
    : sample.split(';').length > sample.split(',').length
    ? ';'
    : ',';

  const splitLine = (line: string): string[] => {
    if (delimiter === '\t') {
      return line.split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
    }
    const out: string[] = [];
    let curr = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          curr += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(curr.trim());
        curr = '';
      } else {
        curr += ch;
      }
    }
    out.push(curr.trim());
    return out;
  };

  const rows = lines.map(splitLine);
  return parseAfipComprobantesRows(rows, uploadedBy, nowIso, mode);
}

/**
 * Combina un nuevo lote de comprobantes AFIP/ARCA con la lista existente:
 * - No duplica comprobantes ya importados.
 * - Respeta estados previos (`cargada` o `descartada`) para no volver a abrir facturas ya trabajadas.
 * - Marca automáticamente como `cargada` cualquier comprobante que ya exista en Base General / Facturas de Proveedores.
 */
export function mergeAfipPendingInvoices(
  existing: SalesPendingAfipInvoice[],
  incoming: SalesPendingAfipInvoice[],
  loadedComprobanteKeys: Set<string>,
  mode: AfipPendingMode = 'emitidos'
): {
  merged: SalesPendingAfipInvoice[];
  addedPendingCount: number;
  autoMarkedLoadedCount: number;
  duplicateSkippedCount: number;
} {
  const byId = new Map<string, SalesPendingAfipInvoice>();

  const isAlreadyLoaded = (inv: SalesPendingAfipInvoice): boolean => {
    const primaryKey = getAfipInvoiceMatchKey(inv, mode);
    if (primaryKey && loadedComprobanteKeys.has(primaryKey)) return true;
    if (mode === 'recibidos') {
      const noCuitKey = buildSupplierAfipMatchKey({ comprobanteOrNumber: inv.comprobante });
      if (noCuitKey && loadedComprobanteKeys.has(noCuitKey)) return true;
    }
    return false;
  };

  for (const inv of existing) {
    const alreadyInBase = isAlreadyLoaded(inv);
    byId.set(inv.id, {
      ...inv,
      status: alreadyInBase && inv.status === 'pendiente' ? 'cargada' : inv.status,
    });
  }

  let addedPendingCount = 0;
  let autoMarkedLoadedCount = 0;
  let duplicateSkippedCount = 0;

  for (const inc of incoming) {
    const alreadyInBase = isAlreadyLoaded(inc);
    const prev = byId.get(inc.id);

    if (prev) {
      duplicateSkippedCount += 1;
      byId.set(inc.id, {
        ...inc,
        status: alreadyInBase ? 'cargada' : prev.status,
        loadedAt: prev.loadedAt,
        loadedBy: prev.loadedBy,
      });
    } else if (alreadyInBase) {
      autoMarkedLoadedCount += 1;
      byId.set(inc.id, {
        ...inc,
        status: 'cargada',
      });
    } else {
      addedPendingCount += 1;
      byId.set(inc.id, {
        ...inc,
        status: 'pendiente',
      });
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => b.fechaIso.localeCompare(a.fechaIso) || b.comprobante.localeCompare(a.comprobante)
  );

  return {
    merged,
    addedPendingCount,
    autoMarkedLoadedCount,
    duplicateSkippedCount,
  };
}

/**
 * Elimina de la pre-carga una factura recién registrada (ya sea seleccionada del desplegable
 * o cargada manualmente con el mismo número de comprobante / CUIT), para que salga de inmediato
 * del listado de pendientes y sea más fácil controlar qué falta cargar.
 */
export function removeLoadedAfipInvoiceFromPending(
  existing: SalesPendingAfipInvoice[],
  matcher: {
    selectedId?: string;
    comprobanteOrNumber?: string;
    cuit?: string;
    mode?: AfipPendingMode;
  }
): { remaining: SalesPendingAfipInvoice[]; removedCount: number } {
  const mode: AfipPendingMode = matcher.mode || 'emitidos';
  const targetSelectedId = (matcher.selectedId || '').trim();
  const targetEmitidosKey =
    mode === 'emitidos' ? normalizeAfipComprobanteKey(matcher.comprobanteOrNumber) : '';
  const targetSupplierKey =
    mode === 'recibidos'
      ? buildSupplierAfipMatchKey({
          cuit: matcher.cuit,
          comprobanteOrNumber: matcher.comprobanteOrNumber,
        })
      : '';
  const targetPvNum = mode === 'recibidos' ? normalizeAfipPvNumKey(matcher.comprobanteOrNumber) : '';
  const targetCuitDigits = String(matcher.cuit || '').replace(/\D/g, '');

  const remaining = existing.filter((inv) => {
    if (targetSelectedId && inv.id === targetSelectedId) {
      return false;
    }
    if (mode === 'emitidos') {
      if (targetEmitidosKey && normalizeAfipComprobanteKey(inv.comprobante) === targetEmitidosKey) {
        return false;
      }
      return true;
    }
    // Modo recibidos (Proveedores): coincide por CUIT+PV+NRO, o por PV+NRO si alguno no tenía CUIT
    if (targetSupplierKey) {
      const invKey = getAfipInvoiceMatchKey(inv, 'recibidos');
      if (invKey && invKey === targetSupplierKey) return false;
      const invCuitDigits = String(inv.cuitRaw || inv.cuitFormatted || '').replace(/\D/g, '');
      const invPvNum = normalizeAfipPvNumKey(inv.comprobante);
      if (
        targetPvNum &&
        invPvNum === targetPvNum &&
        (!targetCuitDigits || !invCuitDigits || targetCuitDigits === invCuitDigits)
      ) {
        return false;
      }
    }
    return true;
  });

  return {
    remaining,
    removedCount: existing.length - remaining.length,
  };
}
