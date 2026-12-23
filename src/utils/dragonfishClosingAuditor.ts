import { DragonfishParserConfig } from '../types';
import {
  classifySalesPaymentBucket,
  DEFAULT_DRAGONFISH_PARSER_CONFIG,
  DragonfishParseResult,
  excelTimeFractionToStr,
  formatARS,
  getTodayIsoLocal,
  isDragonfishComprobante,
  parseArgentineNumber,
  parseDragonfishReport,
  parseFlexDateToIso,
  rawInputToMatrix,
  sanitizeDragonfishClientName,
  sanitizeDragonfishSellerName,
} from './salesHelpers';

export type ClosingAuditIssueCode =
  | 'payment_recibido_vs_total_mismatch'
  | 'unrecognized_payment'
  | 'missing_payment'
  | 'header_vs_payment_mismatch'
  | 'vuelto_skipped_impact'
  | 'sena_reference'
  | 'duplicate_page_header_merged'
  | 'zero_exchange';

export type ClosingAuditSeverity = 'error' | 'warning' | 'info';

export interface ClosingAuditIssue {
  code: ClosingAuditIssueCode;
  severity: ClosingAuditSeverity;
  title: string;
  detail: string;
  amountImpact: number;
  rawLine?: string;
  lineNumber?: number;
}

export interface AuditedPaymentLine {
  lineNumber: number;
  description: string;
  valorCode: string;
  recargoPct: number;
  recargo: number;
  recibido: number;
  total: number;
  bucket: string | null;
  recognized: boolean;
  isVuelto: boolean;
  rawText: string;
}

export interface AuditedComprobante {
  comprobante: string;
  dateIso: string;
  hora: string;
  cliente: string;
  cuit: string;
  vendedor: string;
  lineNumber: number;
  headerSubtotalBruto: number;
  headerDtos: number;
  headerNeto: number;
  itemsCount: number;
  senaReferences: Array<{ comprobanteRef: string; amount: number; lineNumber: number }>;
  payments: AuditedPaymentLine[];
  paymentsRecibidoSum: number;
  paymentsTotalSum: number;
  paymentFooterTotal: number | null;
  appParsedTotal: number;
  deltaHeaderVsApp: number;
  deltaRecibidoVsTotal: number;
  duplicateHeaderCount: number;
  issues: ClosingAuditIssue[];
  hasError: boolean;
  hasWarning: boolean;
  isExactCulprit: boolean;
}

export interface ClosingAuditCulpritExplanation {
  matchType:
    | 'exact_single'
    | 'exact_combined'
    | 'exact_subset'
    | 'unrecognized_payments'
    | 'file_consistent_external_diff'
    | 'unresolved';
  headline: string;
  summary: string;
  matchedComprobantes: string[];
  explainedAmount: number;
}

export interface DragonfishClosingAuditResult {
  expectedTotal: number | null;
  appParsedTotal: number;
  headerBrutoGrandTotal: number;
  headerDtosGrandTotal: number;
  headerNetoGrandTotal: number;
  paymentsRecibidoGrandTotal: number;
  paymentsTotalGrandTotal: number;
  footerBruto: number | null;
  footerDtos: number | null;
  footerNeto: number | null;
  /** Diferencia principal: expectedTotal - appParsedTotal (o headerNetoGrandTotal - appParsedTotal si no se cargó esperado) */
  difference: number;
  isBalanced: boolean;
  comprobantes: AuditedComprobante[];
  flaggedComprobantes: AuditedComprobante[];
  culprit: ClosingAuditCulpritExplanation | null;
  unrecognizedPaymentLines: Array<{
    lineNumber: number;
    comprobante: string;
    text: string;
    amount: number;
  }>;
  detectedBranches: string[];
  parseResult: DragonfishParseResult;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const normalizeHdr = (v: unknown): string =>
  String(v ?? '')
    .replace(/[\r\n\u00A0]+/g, ' ')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const ARG_MONEY_TOKEN_REGEX = /^-?\d{1,3}(?:\.\d{3})*,\d{2}$/;
const PLAIN_DECIMAL_REGEX = /^-?\d+[.,]\d{2}$/;

const isMoneyFormattedCell = (raw: unknown): boolean => {
  if (typeof raw === 'number' && Number.isFinite(raw)) return true;
  const s = String(raw ?? '').trim().replace(/^\$\s*/, '');
  if (!s) return false;
  return ARG_MONEY_TOKEN_REGEX.test(s) || PLAIN_DECIMAL_REGEX.test(s);
};

/**
 * Convierte un monto tipeado por el usuario (ej. "$ 1.461.522,00", "1461522", "1.461.522") a número.
 * Retorna null si el texto está vacío o no contiene dígitos válidos.
 */
export const parseExpectedTotalInput = (raw: string): number | null => {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned || !/\d/.test(cleaned)) return null;
  const parsed = parseArgentineNumber(cleaned);
  return Number.isFinite(parsed) ? round2(parsed) : null;
};

/**
 * Convierte texto pegado (con tabs, punto y coma, múltiples espacios o incluso espacios simples
 * colapsados desde chat/PDF) en una matriz 2D compatible tanto con parseDragonfishReport
 * como con el auditor de cierres.
 */
export const closingTextToMatrix = (rawText: string): string[][] => {
  const text = String(rawText || '');
  if (!text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const hasTabsOrSemicolons = lines.some((l) => l.includes('\t') || l.includes(';'));
  if (hasTabsOrSemicolons) {
    return rawInputToMatrix(text);
  }
  const hasDoubleSpaces = lines.filter((l) => /\s{2,}/.test(l.trim())).length >= 3;
  if (hasDoubleSpaces) {
    return rawInputToMatrix(text);
  }

  // Fallback inteligente para texto Dragonfish pegado con espacios simples (ej. copiado de WhatsApp/chat/PDF)
  return lines.map((rawLine) => {
    const line = rawLine.trim();
    if (!line) return [''];

    // Cabecera de factura: "Fecha Comprobante Cliente Cliente desc. Subtotal bruto Dtos. Hora alta Nombre"
    if (/^Fecha\s+Comprobante\b/i.test(line)) {
      return [
        'Fecha',
        'Comprobante',
        'Cliente',
        'Cliente desc.',
        'Subtotal bruto',
        'Dtos.',
        'Hora alta',
        'Nombre',
      ];
    }

    // Cabecera de artículos
    if (/^Art[ií]culo\s+Art[ií]culo\s+descripci[oó]n\b/i.test(line)) {
      return [
        'Artículo',
        'Artículo descripción',
        'Bruto',
        'Cantidad',
        'Precio con impuestos',
        'Recargos con impuestos',
        'Total',
      ];
    }

    // Cabecera de pagos
    if (/^%\s*Rec\b/i.test(line) && /Recibido/i.test(line)) {
      return ['% Rec', 'Descripción', 'Recargo', 'Recibido', 'Total', 'Valor'];
    }

    // Fila de factura: "22/12/26 FCV B 0001-00007253 42013960 ORNELLA MAGNONI 92.400,00 12:14:18 guadalupe gonzalez"
    const invMatch = line.match(
      /^(\d{1,2}\/\d{1,2}\/\d{2,4})\s+((?:FCV|FEN|NC|ND|FAC|TICKET|PRES)\s+[A-Z]?\s*\d{1,5}-\d{3,10})\s+(.*)$/i
    );
    if (invMatch) {
      const [, fecha, comp, rest] = invMatch;
      const horaMatch = rest.match(/\b(\d{1,2}:\d{2}:\d{2})\b/);
      let beforeHora = rest;
      let hora = '';
      let vendedor = '';
      if (horaMatch && horaMatch.index !== undefined) {
        beforeHora = rest.slice(0, horaMatch.index).trim();
        hora = horaMatch[1];
        vendedor = rest.slice(horaMatch.index + hora.length).trim();
      }

      // Extraer montos al final de beforeHora (Subtotal bruto y opcional Dtos.)
      const moneyMatches = Array.from(beforeHora.matchAll(/-?\d{1,3}(?:\.\d{3})*,\d{2}/g));
      let subtotalBruto = '';
      let dtos = '';
      let clientPart = beforeHora;
      if (moneyMatches.length >= 2) {
        const m1 = moneyMatches[moneyMatches.length - 2];
        const m2 = moneyMatches[moneyMatches.length - 1];
        subtotalBruto = m1[0];
        dtos = m2[0];
        clientPart = beforeHora.slice(0, m1.index).trim();
      } else if (moneyMatches.length === 1) {
        const m1 = moneyMatches[0];
        subtotalBruto = m1[0];
        clientPart = beforeHora.slice(0, m1.index).trim();
      }

      // Separar código/DNI cliente de Cliente desc.
      let cliCod = '';
      let cliDesc = clientPart;
      const cliCodMatch = clientPart.match(/^(\d{5,13})\s*(.*)$/);
      if (cliCodMatch) {
        cliCod = cliCodMatch[1];
        cliDesc = cliCodMatch[2].trim();
      }

      return [fecha, comp.replace(/\s+/g, ' '), cliCod, cliDesc, subtotalBruto, dtos, hora, vendedor];
    }

    // Fila de SEÑA dentro de artículos
    const senaMatch = line.match(
      /^(SE[ÑN]A)\s+((?:FCV|FEN|NC|ND|FAC|TICKET|PRES)\s+[A-Z]?\s*\d{1,5}-\d{3,10})\s+(.*)$/i
    );
    if (senaMatch) {
      const [, cod, refComp, rest] = senaMatch;
      const nums = rest.match(/-?\d{1,3}(?:\.\d{3})*,\d{2}/g) || [];
      return [cod, refComp, nums[0] || '', nums[1] || '', '', '', nums[nums.length - 1] || ''];
    }

    // Fila de Totales
    if (/^Totales\b/i.test(line)) {
      const nums = line.match(/-?\d{1,3}(?:\.\d{3})*,\d{2}/g) || [];
      return ['Totales', ...nums];
    }

    // Fila de pago o artículo con montos argentinos
    const moneyTokens = Array.from(line.matchAll(/-?\d{1,3}(?:\.\d{3})*,\d{2}/g));
    if (moneyTokens.length > 0) {
      const firstIdx = moneyTokens[0].index ?? 0;
      const lastToken = moneyTokens[moneyTokens.length - 1];
      const lastEnd = (lastToken.index ?? 0) + lastToken[0].length;
      const prefix = line.slice(0, firstIdx).trim();
      const suffix = line.slice(lastEnd).trim();
      const nums = moneyTokens.map((m) => m[0]);

      // Si parece línea de artículo (empieza por código SKU alfanumérico con dígitos)
      const skuMatch = prefix.match(/^([A-Z0-9]{4,16})\s+(.+)$/i);
      if (skuMatch && /\d/.test(skuMatch[1]) && !suffix) {
        const [, sku, desc] = skuMatch;
        if (nums.length >= 4) {
          return [sku, desc, nums[0], nums[1], nums[2], '', nums[nums.length - 1]];
        }
        if (nums.length === 1) {
          // Línea de promo/bonificación 2x1 con solo cantidad (ej. "824116002 PANCHA ULTRALIVIANA M. 1,00")
          return [sku, desc, '', nums[0], '', '', ''];
        }
        return [sku, desc, ...nums];
      }

      // Línea de pago (ej. "MERCADOPAGO 92.400,00 79.500,00 MP")
      if (nums.length === 2) {
        return ['', prefix, '', nums[0], nums[1], suffix];
      }
      if (nums.length === 3) {
        return ['', prefix, nums[0], nums[1], nums[2], suffix];
      }
      return ['', prefix, ...nums, suffix].filter((v, idx) => idx < 2 || v !== '');
    }

    return [line];
  });
};

interface PaymentRowColumns {
  colRecPct: number;
  colDesc: number;
  colRecargo: number;
  colRecibido: number;
  colTotal: number;
  colValor: number;
}

const extractPaymentAmounts = (
  fila: unknown[],
  payCols: PaymentRowColumns
): {
  description: string;
  valorCode: string;
  recargoPct: number;
  recargo: number;
  recibido: number;
  total: number;
} => {
  // Recolectar celdas numéricas con su índice de columna
  const numericCells: Array<{ col: number; val: number; isFormatted: boolean }> = [];
  for (let c = 0; c < fila.length; c++) {
    const raw = fila[c];
    const str = String(raw ?? '').trim();
    if (!str) continue;
    const isFmt = isMoneyFormattedCell(raw);
    const n = parseArgentineNumber(raw);
    if ((n !== 0 || str === '0,00' || str === '0.00') && Math.abs(n) < 99000000) {
      // Evitar códigos de texto puros que accidentalmente tengan un número como "CUOTA 3"
      const stripped = str.replace(/[\d.,$\s\-+%]/g, '');
      if (!stripped) {
        numericCells.push({ col: c, val: round2(n), isFormatted: isFmt });
      }
    }
  }

  // Descripción textual (primera celda no vacía con letras antes de los montos, o colDesc)
  let description = '';
  if (payCols.colDesc !== -1) {
    const d = String(fila[payCols.colDesc] ?? '').trim();
    if (d && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(d)) description = d;
  }
  const firstNumCol = numericCells.length > 0 ? numericCells[0].col : fila.length;
  if (!description) {
    for (let c = 0; c < firstNumCol; c++) {
      const s = String(fila[c] ?? '').trim();
      if (s && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(s)) {
        description = s;
        break;
      }
    }
  }

  // Valor code (celda corta de texto después del último número, ej. "MP", "MA", "PE", "VI", "DC")
  let valorCode = '';
  const lastNumCol = numericCells.length > 0 ? numericCells[numericCells.length - 1].col : -1;
  if (payCols.colValor !== -1 && payCols.colValor > lastNumCol) {
    const v = String(fila[payCols.colValor] ?? '').trim();
    if (v && /[A-Za-z]/.test(v)) valorCode = v;
  }
  if (!valorCode && lastNumCol !== -1) {
    for (let c = lastNumCol + 1; c < fila.length; c++) {
      const s = String(fila[c] ?? '').trim();
      if (s && /[A-Za-z]/.test(s)) {
        valorCode = s;
        break;
      }
    }
  }

  // Si aún no hay descripción (ej. solo texto después), tomar primera celda textual
  if (!description) {
    for (let c = 0; c < fila.length; c++) {
      const s = String(fila[c] ?? '').trim();
      if (s && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(s) && s !== valorCode) {
        description = s;
        break;
      }
    }
  }

  // Extraer recargoPct, recargo, recibido, total
  let recargoPct = 0;
  let recargo = 0;
  let recibido = 0;
  let total = 0;

  const nonZeroNums = numericCells.filter((x) => x.val !== 0);

  if (nonZeroNums.length === 0) {
    return { description, valorCode, recargoPct, recargo, recibido, total };
  }

  if (nonZeroNums.length === 1) {
    total = nonZeroNums[0].val;
    recibido = nonZeroNums[0].val;
    return { description, valorCode, recargoPct, recargo, recibido, total };
  }

  // En Dragonfish el orden en el bloque de pagos es siempre:
  // [% Rec] | Descripción | [Recargo] | Recibido | Total | Valor
  // Como Crystal Reports suele colapsar celdas vacías (ej. Recargo vacío desplaza Recibido/Total/Valor
  // hacia la izquierda), tomamos las celdas numéricas según su posición relativa a Descripción.
  const descIdx = description
    ? fila.findIndex((cell) => String(cell ?? '').trim() === description)
    : -1;

  const numsAfterDesc: Array<{ col: number; val: number; isFormatted: boolean }> = [];
  for (const cell of numericCells) {
    if (descIdx !== -1 && cell.col < descIdx) {
      recargoPct = cell.val;
    } else if (descIdx === -1 || cell.col > descIdx) {
      numsAfterDesc.push(cell);
    }
  }

  const relevant = numsAfterDesc.length > 0 ? numsAfterDesc : nonZeroNums;
  if (relevant.length === 1) {
    recibido = relevant[0].val;
    total = relevant[0].val;
  } else if (relevant.length === 2) {
    recibido = relevant[0].val;
    total = relevant[1].val;
  } else if (relevant.length >= 3) {
    recargo = relevant[relevant.length - 3].val;
    recibido = relevant[relevant.length - 2].val;
    total = relevant[relevant.length - 1].val;
  }

  return { description, valorCode, recargoPct, recargo, recibido, total };
};

/**
 * Audita un cierre completo de Dragonfish comprobante por comprobante y detecta automáticamente
 * la causa exacta de cualquier diferencia entre el total esperado y el total leído por la app.
 */
export const auditDragonfishClosing = (params: {
  matrix: unknown[][];
  expectedTotal?: number | null;
  parserConfig?: DragonfishParserConfig;
  branch?: string;
  fallbackDateIso?: string;
}): DragonfishClosingAuditResult => {
  const matrix = Array.isArray(params.matrix) ? params.matrix : [];
  const cfg: DragonfishParserConfig = {
    ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
    ...(params.parserConfig || {}),
    paymentRules: {
      ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
      ...(params.parserConfig?.paymentRules || {}),
    },
  };
  const fallbackDateIso = params.fallbackDateIso || getTodayIsoLocal();

  // 1. Ejecutar el parser oficial exacto de la app para obtener lo que la app suma hoy
  const parseResult = parseDragonfishReport(matrix, {
    batchId: 'audit-preview',
    local: params.branch || 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso,
    parserConfig: cfg,
  });

  // Agrupar totales parseados por la app por comprobante
  const appByComp = new Map<string, number>();
  parseResult.invoices.forEach((inv) => {
    const sum = round2(
      inv.pagos.ef +
        inv.pagos.db +
        inv.pagos.cr +
        inv.pagos.mp +
        inv.pagos.md +
        inv.pagos.cc +
        inv.pagos.ch
    );
    appByComp.set(inv.comprobante, round2((appByComp.get(inv.comprobante) || 0) + sum));
  });

  // 2. Escaneo profundo de la matriz cruda para extraer cabeceras (Subtotal bruto / Dtos.),
  //    artículos/SEÑAS, detalle completo de pagos (Recibido vs Total vs Recargo) y pie Totales.
  let colCod = 0;
  let colDesc = 1;
  let colCliCod = -1;
  let colCliDesc = -1;
  let colSubtotalBruto = -1;
  let colDtos = -1;
  let colHora = -1;
  let colVendedor = -1;

  let payCols: PaymentRowColumns = {
    colRecPct: -1,
    colDesc: -1,
    colRecargo: -1,
    colRecibido: -1,
    colTotal: -1,
    colValor: -1,
  };

  interface RawInvoiceBuilder {
    comprobante: string;
    dateIso: string;
    hora: string;
    cliente: string;
    cuit: string;
    vendedor: string;
    lineNumber: number;
    headerSubtotalBruto: number;
    headerDtos: number;
    itemsCount: number;
    senaReferences: Array<{ comprobanteRef: string; amount: number; lineNumber: number }>;
    payments: AuditedPaymentLine[];
    paymentFooterTotal: number | null;
    duplicateHeaderCount: number;
    enPagos: boolean;
    sawPaymentFooter: boolean;
  }

  const builders: RawInvoiceBuilder[] = [];
  const builderByComp = new Map<string, RawInvoiceBuilder>();
  let current: RawInvoiceBuilder | null = null;
  let lastValidDateIso = '';

  let footerBruto: number | null = null;
  let footerDtos: number | null = null;

  for (let i = 0; i < matrix.length; i++) {
    const fila = matrix[i] || [];
    const joinedClean = fila.map((c) => String(c ?? '').trim()).join('').trim();
    if (!joinedClean) continue;
    const txt = fila.map((c) => String(c ?? '')).join(' ').toUpperCase();

    if (cfg.ignoreLineTokens.some((tok) => tok && txt.includes(tok.toUpperCase()))) continue;

    // Cabecera de artículos
    if (txt.includes('ART') && (txt.includes('CANT') || txt.includes('DESC'))) {
      for (let c = 0; c < fila.length; c++) {
        const cell = normalizeHdr(fila[c]);
        if (!cell) continue;
        if (cell.includes('DESC') && !cell.includes('CLIENTE')) colDesc = c;
        else if (
          cell === 'ARTICULO' ||
          cell === 'CODIGO' ||
          cell === 'ART'
        ) {
          colCod = c;
        }
      }
      continue;
    }

    // Cabecera de factura: "Fecha | Comprobante | Cliente | Cliente desc. | Subtotal bruto | Dtos. | Hora alta | Nombre"
    if (
      txt.includes('CLIENTE DESC') ||
      (txt.includes('COMPROBANTE') &&
        (txt.includes('FECHA') ||
          txt.includes('SUBTOTAL') ||
          txt.includes('HORA') ||
          txt.includes('NOMBRE')))
    ) {
      let rowHasExplicitClientDesc = false;
      let rowHoraCol = -1;
      for (let c = 0; c < fila.length; c++) {
        const h = normalizeHdr(fila[c]);
        if (!h) continue;
        if (
          h === 'CLIENTE DESC' ||
          h === 'DESC CLIENTE' ||
          h === 'CLIENTE DESCRIPCION' ||
          h === 'NOMBRE CLIENTE' ||
          h === 'RAZON SOCIAL'
        ) {
          rowHasExplicitClientDesc = true;
          colCliDesc = c;
        } else if (h === 'CLIENTE' || h === 'CUIT' || h === 'DOC' || h === 'COD CLIENTE') {
          colCliCod = c;
        } else if (h.includes('SUBTOTAL') || h === 'NETO') {
          colSubtotalBruto = c;
        } else if (h === 'DTOS' || h === 'DTO' || h.includes('DESCUENTO')) {
          colDtos = c;
        } else if (h === 'HORA' || h === 'HORA ALTA' || h.startsWith('HORA ')) {
          rowHoraCol = c;
          colHora = c;
        } else if (
          h === 'VENDEDOR' ||
          h === 'VEND' ||
          h.includes('VENDEDOR') ||
          h === 'USUARIO' ||
          h === 'OPERADOR'
        ) {
          colVendedor = c;
        } else if (h === 'NOMBRE') {
          if (rowHasExplicitClientDesc || colCliDesc !== -1 || (rowHoraCol !== -1 && c > rowHoraCol)) {
            colVendedor = c;
          } else {
            colCliDesc = c;
          }
        }
      }
      continue;
    }

    // Cabecera de bloque de pagos
    if (
      (txt.includes('VALOR') && txt.includes('RECIBIDO')) ||
      (cfg.acceptPercentRecHeader && txt.includes('% REC') && txt.includes('RECIBIDO'))
    ) {
      payCols = {
        colRecPct: -1,
        colDesc: -1,
        colRecargo: -1,
        colRecibido: -1,
        colTotal: -1,
        colValor: -1,
      };
      for (let c = 0; c < fila.length; c++) {
        const h = normalizeHdr(fila[c]);
        if (!h) continue;
        if (h.includes('% REC') || h === '%REC') payCols.colRecPct = c;
        else if (h.includes('DESC')) payCols.colDesc = c;
        else if (h === 'RECARGO' || h === 'RECARGOS') payCols.colRecargo = c;
        else if (h === 'RECIBIDO') payCols.colRecibido = c;
        else if (h === 'TOTAL') payCols.colTotal = c;
        else if (h === 'VALOR') payCols.colValor = c;
      }
      if (current) {
        current.enPagos = true;
      }
      continue;
    }

    // Detectar fila de comprobante
    let compFound = '';
    let compColIdx = -1;
    for (let c = 0; c < Math.min(22, fila.length); c++) {
      if (isDragonfishComprobante(fila[c], cfg.comprobantePrefixes)) {
        compFound = String(fila[c] ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
        compColIdx = c;
        break;
      }
    }

    if (compFound) {
      // Buscar fecha en columnas iniciales
      let dateIso = lastValidDateIso || fallbackDateIso;
      let dateColIdx = -1;
      for (let fCol = 0; fCol < Math.min(4, fila.length); fCol++) {
        const val = fila[fCol];
        if (val instanceof Date) {
          dateIso = parseFlexDateToIso(val, dateIso);
          dateColIdx = fCol;
          break;
        }
        if (typeof val === 'number' && val > 35000 && val < 90000) {
          dateIso = parseFlexDateToIso(val, dateIso);
          dateColIdx = fCol;
          break;
        }
        const m = String(val ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
        if (m) {
          dateIso = parseFlexDateToIso(m[0], dateIso);
          dateColIdx = fCol;
          break;
        }
      }

      const isPaymentRef = Boolean(current?.enPagos) && dateColIdx === -1 && compColIdx >= 3;
      const colCodRaw = String(fila[colCod] ?? '').trim();
      const isArticleRef =
        Boolean(current && !current.enPagos) &&
        dateColIdx === -1 &&
        colCodRaw !== '' &&
        compColIdx > colCod &&
        (compColIdx === colDesc ||
          /^(SE[ÑN]A|VALE|ANTICIPO|DEV|DEVOL|SALDO|NC|N\/C|CR[EÉ]DITO)/i.test(colCodRaw));

      if (isArticleRef && current) {
        // Registrar la referencia de SEÑA dentro del comprobante padre (sin abrir factura fantasma)
        let senaAmt = 0;
        for (let c = fila.length - 1; c > compColIdx; c--) {
          const n = parseArgentineNumber(fila[c]);
          if (n !== 0 && Math.abs(n) < 99000000) {
            senaAmt = round2(n);
            break;
          }
        }
        current.senaReferences.push({
          comprobanteRef: compFound,
          amount: senaAmt,
          lineNumber: i + 1,
        });
        continue;
      }

      if (!isPaymentRef) {
        if (dateColIdx !== -1 && dateIso) {
          lastValidDateIso = dateIso;
        }

        // Si es el mismo comprobante repetido por salto de página, fusionarlo en el existente
        const existing = builderByComp.get(compFound);
        if (existing) {
          existing.duplicateHeaderCount += 1;
          current = existing;
          continue;
        }

        // Extraer hora
        let hora = '';
        let horaColIdx = -1;
        if (colHora !== -1 && colHora !== dateColIdx && colHora !== compColIdx) {
          const dh = excelTimeFractionToStr(fila[colHora]);
          if (dh) {
            hora = dh;
            horaColIdx = colHora;
          }
        }
        if (!hora) {
          for (let h = 0; h < fila.length; h++) {
            if (h === dateColIdx || h === compColIdx) continue;
            const hs = excelTimeFractionToStr(fila[h]);
            if (hs) {
              hora = hs;
              horaColIdx = h;
              break;
            }
          }
        }

        // Extraer cliente y CUIT/DNI
        let cliente = 'Consumidor Final';
        let cuit = '-';
        if (colCliDesc !== -1) {
          cliente = sanitizeDragonfishClientName(fila[colCliDesc]);
        } else if (colCliCod !== -1) {
          cliente = sanitizeDragonfishClientName(fila[colCliCod], { strictFallback: true });
        }
        if (colCliCod !== -1 && String(fila[colCliCod] ?? '').trim()) {
          cuit = String(fila[colCliCod]).trim();
        }

        // Extraer vendedor
        let vendedor = '';
        if (colVendedor !== -1) {
          vendedor = sanitizeDragonfishSellerName(fila[colVendedor]);
        }
        if (!vendedor && horaColIdx !== -1) {
          for (let sc = horaColIdx + 1; sc < fila.length; sc++) {
            if (sc === colCliDesc || sc === colCliCod || sc === compColIdx || sc === dateColIdx) {
              continue;
            }
            const cand = sanitizeDragonfishSellerName(fila[sc]);
            if (cand) {
              vendedor = cand;
              break;
            }
          }
        }

        // Extraer Subtotal bruto y Dtos. de la cabecera (evitando DNI/CUIT en colCliCod y fecha/hora)
        let headerSubtotalBruto = 0;
        let headerDtos = 0;

        const headerMoneyCells: Array<{ col: number; val: number }> = [];
        const scanEnd = horaColIdx !== -1 ? horaColIdx : fila.length;
        for (let c = compColIdx + 1; c < scanEnd; c++) {
          if (c === colCliCod || c === dateColIdx || c === horaColIdx) continue;
          const raw = fila[c];
          const str = String(raw ?? '').trim();
          if (!str) continue;
          // En texto crudo, el subtotal siempre tiene formato decimal (,XX) o está exactamente en colSubtotalBruto/colDtos
          const isExplicitCol = c === colSubtotalBruto || c === colDtos;
          const isFormattedMoney = isMoneyFormattedCell(raw);
          if (!isExplicitCol && !isFormattedMoney) continue;
          // Evitar confundir un DNI numérico en Excel cuando colCliCod no estaba mapeado
          if (typeof raw === 'number' && Number.isInteger(raw) && raw > 5000000 && !isExplicitCol) {
            continue;
          }
          const stripped = str.replace(/[\d.,$\s-]/g, '');
          if (stripped) continue;
          const n = round2(parseArgentineNumber(raw));
          headerMoneyCells.push({ col: c, val: n });
        }

        if (
          colSubtotalBruto !== -1 &&
          String(fila[colSubtotalBruto] ?? '').trim() !== '' &&
          !String(fila[colSubtotalBruto] ?? '').includes(':')
        ) {
          headerSubtotalBruto = round2(parseArgentineNumber(fila[colSubtotalBruto]));
          if (
            colDtos !== -1 &&
            colDtos !== horaColIdx &&
            String(fila[colDtos] ?? '').trim() !== '' &&
            !String(fila[colDtos] ?? '').includes(':')
          ) {
            headerDtos = round2(parseArgentineNumber(fila[colDtos]));
          }
        } else if (headerMoneyCells.length >= 2) {
          headerSubtotalBruto = headerMoneyCells[0].val;
          headerDtos = headerMoneyCells[1].val;
        } else if (headerMoneyCells.length === 1) {
          headerSubtotalBruto = headerMoneyCells[0].val;
        }

        // Si en algún export el Dtos. desplazó a la celda siguiente a Subtotal cuando colDtos estaba corrido
        if (headerDtos === 0 && headerMoneyCells.length >= 2) {
          const second = headerMoneyCells[1].val;
          if (second < 0) headerDtos = second;
        }

        const nextBuilder: RawInvoiceBuilder = {
          comprobante: compFound,
          dateIso,
          hora,
          cliente,
          cuit,
          vendedor: vendedor || 'General',
          lineNumber: i + 1,
          headerSubtotalBruto,
          headerDtos,
          itemsCount: 0,
          senaReferences: [],
          payments: [],
          paymentFooterTotal: null,
          duplicateHeaderCount: 0,
          enPagos: false,
          sawPaymentFooter: false,
        };
        builders.push(nextBuilder);
        builderByComp.set(compFound, nextBuilder);
        current = nextBuilder;
        continue;
      }
    }

    // Detectar filas "Totales" (de artículos, de pagos, o Pie Global del reporte Dragonfish)
    if (txt.includes('TOTALE')) {
      const nums: number[] = [];
      for (let c = 0; c < fila.length; c++) {
        const raw = fila[c];
        const str = String(raw ?? '').trim();
        if (!str) continue;
        const stripped = str.replace(/[\d.,$\s-]/g, '');
        if (stripped) continue;
        if (isMoneyFormattedCell(raw) || typeof raw === 'number') {
          nums.push(round2(parseArgentineNumber(raw)));
        }
      }

      if (current && current.enPagos && !current.sawPaymentFooter) {
        // Fila "Totales" del bloque de pagos de la factura actual (ej. "Totales | 0,00 | 79.500,00")
        current.sawPaymentFooter = true;
        if (nums.length > 0) {
          current.paymentFooterTotal = nums[nums.length - 1];
        }
      } else if (nums.length >= 1) {
        // Si ya pasó el pie de pagos de la factura actual (o tiene un bruto grande), puede ser el Totales global del cierre
        const maybeGrandBruto = nums[0];
        const runningBrutoSum = builders.reduce((s, b) => s + b.headerSubtotalBruto, 0);
        const looksLikeGrandFooter =
          builders.length > 0 &&
          (current?.sawPaymentFooter || !current) &&
          (nums.length >= 2 ||
            (runningBrutoSum > 0 && Math.abs(maybeGrandBruto - runningBrutoSum) <= Math.max(100, runningBrutoSum * 0.25)));

        if (looksLikeGrandFooter) {
          footerBruto = nums[0];
          footerDtos = nums.length >= 2 ? nums[1] : 0;
        }
      }
      continue;
    }

    if (!current) continue;

    // Dentro del bloque de pagos
    if (current.enPagos) {
      if (txt.includes('REGISTROS')) continue;
      const isVuelto = txt.includes('VUELTO');
      const extracted = extractPaymentAmounts(fila, payCols);
      if (extracted.total === 0 && extracted.recibido === 0 && !extracted.description) {
        continue;
      }

      const bucket = isVuelto ? null : classifySalesPaymentBucket(txt, cfg.paymentRules);
      const recognized = isVuelto ? true : Boolean(bucket);

      if (extracted.total !== 0 || extracted.recibido !== 0) {
        current.payments.push({
          lineNumber: i + 1,
          description: extracted.description || extracted.valorCode || 'Sin descripción',
          valorCode: extracted.valorCode,
          recargoPct: extracted.recargoPct,
          recargo: extracted.recargo,
          recibido: extracted.recibido,
          total: extracted.total,
          bucket,
          recognized,
          isVuelto,
          rawText: joinedClean.slice(0, 120),
        });
      }
    } else {
      // Bloque de artículos
      const codStr = fila[colCod] !== undefined && fila[colCod] !== null ? String(fila[colCod]).trim() : '';
      const isNoise =
        txt.includes('REGISTROS') ||
        txt.includes('FECHA') ||
        txt.includes('COMPROBANTE') ||
        txt.includes('ARTICULO') ||
        txt.includes('ARTÍCULO') ||
        txt.includes('DESCRIPCION');
      if (codStr && !isNoise) {
        if (/^SE[ÑN]A$/i.test(codStr)) {
          let senaAmt = 0;
          for (let c = fila.length - 1; c >= 0; c--) {
            const n = parseArgentineNumber(fila[c]);
            if (n < 0 && Math.abs(n) < 99000000) {
              senaAmt = round2(n);
              break;
            }
          }
          current.senaReferences.push({
            comprobanteRef: String(fila[colDesc] ?? '').trim() || 'SEÑA',
            amount: senaAmt,
            lineNumber: i + 1,
          });
        } else {
          current.itemsCount += 1;
        }
      }
    }
  }

  // 3. Construir diagnóstico por comprobante
  const unrecognizedPaymentLines: DragonfishClosingAuditResult['unrecognizedPaymentLines'] = [];

  const comprobantes: AuditedComprobante[] = builders.map((b) => {
    const activePayments = b.payments.filter((p) => !p.isVuelto);
    const vueltoPayments = b.payments.filter((p) => p.isVuelto);

    const paymentsRecibidoSum = round2(activePayments.reduce((s, p) => s + p.recibido, 0));
    const paymentsTotalSum = round2(activePayments.reduce((s, p) => s + p.total, 0));
    const recargoSum = round2(activePayments.reduce((s, p) => s + p.recargo, 0));
    const headerNeto = round2(b.headerSubtotalBruto + b.headerDtos);
    const appParsedTotalForComp = appByComp.has(b.comprobante)
      ? appByComp.get(b.comprobante)!
      : 0;

    const deltaHeaderVsApp = round2(headerNeto - appParsedTotalForComp);
    const deltaRecibidoVsTotal = round2(paymentsRecibidoSum - paymentsTotalSum);
    const issues: ClosingAuditIssue[] = [];

    // a) Pagos no reconocidos por las reglas Dragonfish
    const unrecognizedInComp = activePayments.filter((p) => !p.recognized && p.total !== 0);
    unrecognizedInComp.forEach((p) => {
      unrecognizedPaymentLines.push({
        lineNumber: p.lineNumber,
        comprobante: b.comprobante,
        text: p.rawText,
        amount: p.total,
      });
      issues.push({
        code: 'unrecognized_payment',
        severity: 'error',
        title: `Medio de pago no reconocido: ${p.description}`,
        detail: `La línea "${p.description}" (${p.valorCode || 'sin código'}) por ${formatARS(p.total)} no coincide con ninguna regla de medios de pago configurada y la app no la sumó.`,
        amountImpact: p.total,
        rawLine: p.rawText,
        lineNumber: p.lineNumber,
      });
    });

    // b) Recibido vs Total distinto en pago (ej. descuento/bonificación en MercadoPago no reflejado en Dtos. de cabecera)
    const mismatchedPayLines = activePayments.filter((p) => {
      const expectedTotalWithRecargo = round2(p.recibido + p.recargo);
      return Math.abs(expectedTotalWithRecargo - p.total) >= 1;
    });
    mismatchedPayLines.forEach((p) => {
      const diffLine = round2(p.recibido - p.total);
      issues.push({
        code: 'payment_recibido_vs_total_mismatch',
        severity: 'error',
        title: `Diferencia entre Recibido y Total en ${p.description}`,
        detail: `En el pago ${p.description}${p.valorCode ? ` (${p.valorCode})` : ''}, Dragonfish muestra Recibido ${formatARS(p.recibido)} pero Total ${formatARS(p.total)} (diferencia de ${formatARS(diffLine)}). La app suma la columna Total (${formatARS(p.total)}), mientras el pie de Dragonfish suma el Subtotal de cabecera (${formatARS(headerNeto)}).`,
        amountImpact: diffLine,
        rawLine: p.rawText,
        lineNumber: p.lineNumber,
      });
    });

    // c) Comprobante con importe en cabecera pero $0 en pagos
    if (Math.abs(headerNeto) >= 1 && activePayments.length === 0) {
      issues.push({
        code: 'missing_payment',
        severity: 'error',
        title: 'Comprobante sin bloque de pagos',
        detail: `La cabecera registra ${formatARS(headerNeto)}, pero no se encontró ninguna línea de pago debajo de este comprobante.`,
        amountImpact: headerNeto,
        lineNumber: b.lineNumber,
      });
    }

    // d) Impacto de línea VUELTO ignorada si genera diferencia
    if (vueltoPayments.length > 0 && Math.abs(deltaHeaderVsApp) >= 1) {
      const vueltoSum = round2(vueltoPayments.reduce((s, p) => s + p.total, 0));
      issues.push({
        code: 'vuelto_skipped_impact',
        severity: 'warning',
        title: 'Línea de VUELTO omitida con diferencia en el comprobante',
        detail: `Se omitió VUELTO (${formatARS(vueltoSum)}) y quedó una diferencia de ${formatARS(deltaHeaderVsApp)} entre cabecera (${formatARS(headerNeto)}) y pagos sumados (${formatARS(appParsedTotalForComp)}).`,
        amountImpact: deltaHeaderVsApp,
      });
    }

    // e) Diferencia genérica entre cabecera (Subtotal bruto + Dtos.) y total leído por la app
    const alreadyExplainedImpact = round2(
      issues
        .filter((iss) => iss.severity === 'error')
        .reduce((s, iss) => s + iss.amountImpact, 0)
    );
    const residualDelta = round2(deltaHeaderVsApp - alreadyExplainedImpact);
    if (
      Math.abs(deltaHeaderVsApp) >= 1 &&
      Math.abs(residualDelta) >= 1 &&
      // Si la diferencia es exactamente un recargo financiero cobrado en tarjeta, es esperada (no error)
      Math.abs(deltaHeaderVsApp + recargoSum) >= 1
    ) {
      issues.push({
        code: 'header_vs_payment_mismatch',
        severity: 'error',
        title: 'Subtotal de cabecera distinto al total cobrado',
        detail: `Cabecera neta: ${formatARS(headerNeto)} (Bruto ${formatARS(b.headerSubtotalBruto)}${b.headerDtos !== 0 ? `, Dtos. ${formatARS(b.headerDtos)}` : ''}) vs Total sumado por la app: ${formatARS(appParsedTotalForComp)} (diferencia: ${formatARS(deltaHeaderVsApp)}).`,
        amountImpact: deltaHeaderVsApp,
        lineNumber: b.lineNumber,
      });
    }

    // f) Informativas: SEÑA aplicada, salto de página fusionado, cambio en $0
    if (b.senaReferences.length > 0) {
      const refs = b.senaReferences
        .map((r) => `${r.comprobanteRef} (${formatARS(r.amount)})`)
        .join(', ');
      issues.push({
        code: 'sena_reference',
        severity: 'info',
        title: 'Seña aplicada dentro del comprobante',
        detail: `Incluye referencia de seña ${refs}. Quedó correctamente agrupada dentro de ${b.comprobante}.`,
        amountImpact: 0,
      });
    }

    if (b.duplicateHeaderCount > 0) {
      issues.push({
        code: 'duplicate_page_header_merged',
        severity: 'info',
        title: 'Salto de página fusionado sin duplicar',
        detail: `La cabecera de ${b.comprobante} se repitió ${b.duplicateHeaderCount} ${b.duplicateHeaderCount === 1 ? 'vez' : 'veces'} por salto de página de Dragonfish y se consolidó en un solo comprobante.`,
        amountImpact: 0,
      });
    }

    if (Math.abs(headerNeto) < 1 && Math.abs(appParsedTotalForComp) < 1) {
      issues.push({
        code: 'zero_exchange',
        severity: 'info',
        title: 'Cambio / comprobante en $0',
        detail: 'Comprobante sin movimiento monetario (cambio mano a mano).',
        amountImpact: 0,
      });
    }

    const hasError = issues.some((iss) => iss.severity === 'error');
    const hasWarning = issues.some((iss) => iss.severity === 'warning');

    return {
      comprobante: b.comprobante,
      dateIso: b.dateIso,
      hora: b.hora,
      cliente: b.cliente,
      cuit: b.cuit,
      vendedor: b.vendedor,
      lineNumber: b.lineNumber,
      headerSubtotalBruto: b.headerSubtotalBruto,
      headerDtos: b.headerDtos,
      headerNeto,
      itemsCount: b.itemsCount,
      senaReferences: b.senaReferences,
      payments: b.payments,
      paymentsRecibidoSum,
      paymentsTotalSum,
      paymentFooterTotal: b.paymentFooterTotal,
      appParsedTotal: appParsedTotalForComp,
      deltaHeaderVsApp,
      deltaRecibidoVsTotal,
      duplicateHeaderCount: b.duplicateHeaderCount,
      issues,
      hasError,
      hasWarning,
      isExactCulprit: false,
    };
  });

  // 4. Totales globales
  const appParsedTotal = round2(parseResult.totals.total);
  const headerBrutoGrandTotal = round2(comprobantes.reduce((s, c) => s + c.headerSubtotalBruto, 0));
  const headerDtosGrandTotal = round2(comprobantes.reduce((s, c) => s + c.headerDtos, 0));
  const headerNetoGrandTotal = round2(comprobantes.reduce((s, c) => s + c.headerNeto, 0));
  const paymentsRecibidoGrandTotal = round2(
    comprobantes.reduce((s, c) => s + c.paymentsRecibidoSum, 0)
  );
  const paymentsTotalGrandTotal = round2(comprobantes.reduce((s, c) => s + c.paymentsTotalSum, 0));
  const footerNeto =
    footerBruto !== null ? round2(footerBruto + (footerDtos ?? 0)) : null;

  const expectedTotal =
    params.expectedTotal !== undefined &&
    params.expectedTotal !== null &&
    Number.isFinite(params.expectedTotal)
      ? round2(params.expectedTotal)
      : null;

  const referenceTotal = expectedTotal !== null ? expectedTotal : headerNetoGrandTotal;
  const difference = round2(referenceTotal - appParsedTotal);
  const isBalanced = Math.abs(difference) < 1;

  // 5. Buscar la CAUSA EXACTA de la diferencia (cuando hay diferencia >= $1)
  let culprit: ClosingAuditCulpritExplanation | null = null;
  const markExactCulprits = (comps: string[]) => {
    const set = new Set(comps);
    comprobantes.forEach((c) => {
      if (set.has(c.comprobante)) c.isExactCulprit = true;
    });
  };

  if (!isBalanced && comprobantes.length > 0) {
    const tol = 1;

    // Prioridad 1: Un único comprobante cuyo delta (Cabecera - App o Recibido - Total) explica EXACTAMENTE la diferencia
    const exactSingle = comprobantes.find(
      (c) =>
        Math.abs(c.deltaHeaderVsApp - difference) <= tol ||
        Math.abs(c.deltaRecibidoVsTotal - difference) <= tol
    );

    if (exactSingle) {
      markExactCulprits([exactSingle.comprobante]);
      const mainIssue = exactSingle.issues.find((iss) => iss.severity === 'error');
      culprit = {
        matchType: 'exact_single',
        headline: `Causa exacta encontrada en ${exactSingle.comprobante} (${exactSingle.cliente})`,
        summary: mainIssue
          ? `${mainIssue.detail}`
          : `El comprobante ${exactSingle.comprobante} tiene una diferencia exacta de ${formatARS(exactSingle.deltaHeaderVsApp)} entre su cabecera (${formatARS(exactSingle.headerNeto)}) y lo sumado por la app (${formatARS(exactSingle.appParsedTotal)}).`,
        matchedComprobantes: [exactSingle.comprobante],
        explainedAmount: difference,
      };
    }

    // Prioridad 2: La suma de pagos no reconocidos explica exactamente la diferencia
    if (!culprit && unrecognizedPaymentLines.length > 0) {
      const unrecSum = round2(unrecognizedPaymentLines.reduce((s, u) => s + u.amount, 0));
      if (Math.abs(unrecSum - difference) <= tol) {
        const comps = Array.from(new Set(unrecognizedPaymentLines.map((u) => u.comprobante)));
        markExactCulprits(comps);
        culprit = {
          matchType: 'unrecognized_payments',
          headline: `Diferencia causada por ${unrecognizedPaymentLines.length} pago(s) no reconocido(s)`,
          summary: `La app no sumó ${formatARS(unrecSum)} porque ${unrecognizedPaymentLines.length === 1 ? 'un medio de pago no coincide' : 'medios de pago no coinciden'} con las reglas configuradas en Dragonfish.`,
          matchedComprobantes: comps,
          explainedAmount: unrecSum,
        };
      }
    }

    // Prioridad 3: Suma combinada de todos los comprobantes con error explica la diferencia
    const errorComps = comprobantes.filter((c) => Math.abs(c.deltaHeaderVsApp) >= 1);
    if (!culprit && errorComps.length > 1) {
      const combinedDelta = round2(errorComps.reduce((s, c) => s + c.deltaHeaderVsApp, 0));
      if (Math.abs(combinedDelta - difference) <= tol) {
        const comps = errorComps.map((c) => c.comprobante);
        markExactCulprits(comps);
        culprit = {
          matchType: 'exact_combined',
          headline: `Diferencia exacta distribuida en ${errorComps.length} comprobantes`,
          summary: `La suma de las diferencias de ${comps.join(', ')} da exactamente ${formatARS(combinedDelta)}.`,
          matchedComprobantes: comps,
          explainedAmount: combinedDelta,
        };
      }
    }

    // Prioridad 4: Subconjunto de 2 comprobantes con delta que suman exactamente la diferencia
    if (!culprit && errorComps.length >= 2) {
      outer: for (let a = 0; a < errorComps.length; a++) {
        for (let b = a + 1; b < errorComps.length; b++) {
          const sum2 = round2(errorComps[a].deltaHeaderVsApp + errorComps[b].deltaHeaderVsApp);
          if (Math.abs(sum2 - difference) <= tol) {
            const comps = [errorComps[a].comprobante, errorComps[b].comprobante];
            markExactCulprits(comps);
            culprit = {
              matchType: 'exact_subset',
              headline: `Diferencia exacta explicada por 2 comprobantes: ${comps.join(' y ')}`,
              summary: `Las diferencias de ${errorComps[a].comprobante} (${formatARS(errorComps[a].deltaHeaderVsApp)}) y ${errorComps[b].comprobante} (${formatARS(errorComps[b].deltaHeaderVsApp)}) suman exactamente ${formatARS(sum2)}.`,
              matchedComprobantes: comps,
              explainedAmount: sum2,
            };
            break outer;
          }
        }
      }
    }

    // Prioridad 5: Un comprobante entero cuyo importe coincide con |difference| (posible factura omitida o duplicada afuera)
    if (!culprit) {
      const wholeCompMatch = comprobantes.find(
        (c) =>
          Math.abs(Math.abs(c.appParsedTotal) - Math.abs(difference)) <= tol ||
          Math.abs(Math.abs(c.headerNeto) - Math.abs(difference)) <= tol
      );
      if (Math.abs(headerNetoGrandTotal - appParsedTotal) < 1 && expectedTotal !== null) {
        if (wholeCompMatch) {
          markExactCulprits([wholeCompMatch.comprobante]);
        }
        culprit = {
          matchType: 'file_consistent_external_diff',
          headline: 'El archivo cargado cuadra internamente, pero difiere del total esperado',
          summary: wholeCompMatch
            ? `Todos los comprobantes del archivo suman ${formatARS(appParsedTotal)} (sin diferencias internas). El comprobante ${wholeCompMatch.comprobante} (${wholeCompMatch.cliente}) coincide con el monto de la diferencia (${formatARS(Math.abs(difference))}); verificá si el total esperado incluyó o dejó afuera un comprobante.`
            : `Todos los comprobantes del archivo suman exactamente ${formatARS(appParsedTotal)} tanto en cabeceras como en pagos. Verificá si faltan filas/páginas en el archivo de Dragonfish o si el total esperado (${formatARS(expectedTotal)}) corresponde a otro filtro de fechas/sucursal.`,
          matchedComprobantes: wholeCompMatch ? [wholeCompMatch.comprobante] : [],
          explainedAmount: 0,
        };
      } else {
        culprit = {
          matchType: 'unresolved',
          headline: `Diferencia de ${formatARS(difference)} detectada`,
          summary:
            errorComps.length > 0
              ? `Se detectaron ${errorComps.length} comprobante(s) con alertas internas por ${formatARS(round2(errorComps.reduce((s, c) => s + c.deltaHeaderVsApp, 0)))}, revisá el detalle inferior para conciliar el resto.`
              : `No se encontró una coincidencia simple en un comprobante; revisá si hay comprobantes faltantes o duplicados en el archivo.`,
          matchedComprobantes: errorComps.map((c) => c.comprobante),
          explainedAmount: round2(errorComps.reduce((s, c) => s + c.deltaHeaderVsApp, 0)),
        };
      }
    }
  }

  const flaggedComprobantes = comprobantes.filter(
    (c) => c.isExactCulprit || c.hasError || c.hasWarning || Math.abs(c.deltaHeaderVsApp) >= 1
  );

  return {
    expectedTotal,
    appParsedTotal,
    headerBrutoGrandTotal,
    headerDtosGrandTotal,
    headerNetoGrandTotal,
    paymentsRecibidoGrandTotal,
    paymentsTotalGrandTotal,
    footerBruto,
    footerDtos,
    footerNeto,
    difference,
    isBalanced,
    comprobantes,
    flaggedComprobantes,
    culprit,
    unrecognizedPaymentLines,
    detectedBranches: parseResult.detectedBranches,
    parseResult,
  };
};
