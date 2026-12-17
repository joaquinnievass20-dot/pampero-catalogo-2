import {
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import {
  classifySalesPaymentBucket,
  extractHoraGraf,
  formatSalesDia,
  formatSalesMesAnio,
  formatSalesMesAnioPago,
  normalizeSalesLocal,
  parseArgentineNumber,
  parseFlexDateToIso,
  toSalesDisplayDate,
} from './salesHelpers';

export type SalesBaseKind = 'base_general' | 'base_no_ventas' | 'base_producto';

/**
 * Únicamente administradores (nunca cuentas de local ni vendedores/encargados)
 * pueden borrar en lote o reemplazar bases completas.
 */
export const isSalesBaseAdmin = (session?: UserSession | null): boolean => {
  if (!session) return false;
  const email = String(session.email || '').toLowerCase().trim();
  if (email === MASTER_ADMIN_EMAIL.toLowerCase()) return true;
  if (session.role === 'admin' || (session as { type?: string }).type === 'admin') return true;
  if (session.sellerRole === 'admin' && !session.isBranchAccount) return true;
  return false;
};

export interface LatestNoVentasImportInfo {
  batchKey: string;
  ids: string[];
  count: number;
  importedAtLabel: string;
}

const formatTimestampLabel = (tsMs: number, fallbackIso?: string): string => {
  const dt = Number.isFinite(tsMs) && tsMs > 0 ? new Date(tsMs) : fallbackIso ? new Date(fallbackIso) : null;
  if (!dt || isNaN(dt.getTime())) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

/**
 * Identifica el último lote importado desde Excel en Base_No_Ventas
 * agrupando por el prefijo `nv-imp-<timestamp>-` (o por `createdAt` si fue importado sin prefijo).
 */
export const findLatestNoVentasImportBatch = (
  noVentas: SalesNoVentaRecord[]
): LatestNoVentasImportInfo | null => {
  if (!Array.isArray(noVentas) || noVentas.length === 0) return null;

  const groups = new Map<string, { ts: number; ids: string[]; createdAt?: string }>();

  noVentas.forEach((nv) => {
    const idStr = String(nv.id || '');
    const m = idStr.match(/^nv-imp-(\d+)-/);
    if (m) {
      const ts = Number(m[1]) || 0;
      const key = `nv-imp-${m[1]}`;
      const existing = groups.get(key) || { ts, ids: [], createdAt: nv.createdAt };
      existing.ids.push(nv.id);
      groups.set(key, existing);
      return;
    }

    const createdByLower = String(nv.createdBy || '').toLowerCase();
    if (createdByLower.includes('importaci') && nv.createdAt) {
      const ts = Date.parse(nv.createdAt) || 0;
      const key = `iso-${nv.createdAt.slice(0, 19)}`;
      const existing = groups.get(key) || { ts, ids: [], createdAt: nv.createdAt };
      existing.ids.push(nv.id);
      groups.set(key, existing);
    }
  });

  if (groups.size === 0) return null;

  const latest = Array.from(groups.entries()).sort((a, b) => b[1].ts - a[1].ts)[0];
  if (!latest) return null;

  return {
    batchKey: latest[0],
    ids: latest[1].ids,
    count: latest[1].ids.length,
    importedAtLabel: formatTimestampLabel(latest[1].ts, latest[1].createdAt),
  };
};

export interface LatestGeneralImportInfo {
  batchKey: string;
  batchIds: string[];
  rowCount: number;
  importedAtLabel: string;
}

/**
 * Identifica la última importación histórica de Excel en Base_General
 * agrupando lotes `hist-<timestamp>-cN` (o lotes con `source === 'historico'`).
 */
export const findLatestHistoricalSalesBatches = (
  batches: SalesBatchRecord[]
): LatestGeneralImportInfo | null => {
  if (!Array.isArray(batches) || batches.length === 0) return null;

  const groups = new Map<
    string,
    { ts: number; batchIds: string[]; rowCount: number; createdAt?: string }
  >();

  batches.forEach((b) => {
    const idStr = String(b.id || '');
    const m = idStr.match(/^hist-(\d+)/);
    if (m) {
      const ts = Number(m[1]) || 0;
      const key = `hist-${m[1]}`;
      const existing = groups.get(key) || { ts, batchIds: [], rowCount: 0, createdAt: b.createdAt };
      existing.batchIds.push(b.id);
      existing.rowCount += Array.isArray(b.rows) ? b.rows.length : 0;
      groups.set(key, existing);
      return;
    }

    if (b.source === 'historico') {
      const ts = Date.parse(b.createdAt || '') || 0;
      const key = `hist-src-${(b.createdAt || b.id).slice(0, 19)}`;
      const existing = groups.get(key) || { ts, batchIds: [], rowCount: 0, createdAt: b.createdAt };
      existing.batchIds.push(b.id);
      existing.rowCount += Array.isArray(b.rows) ? b.rows.length : 0;
      groups.set(key, existing);
    }
  });

  if (groups.size === 0) return null;

  const latest = Array.from(groups.entries()).sort((a, b) => b[1].ts - a[1].ts)[0];
  if (!latest) return null;

  return {
    batchKey: latest[0],
    batchIds: latest[1].batchIds,
    rowCount: latest[1].rowCount,
    importedAtLabel: formatTimestampLabel(latest[1].ts, latest[1].createdAt),
  };
};

export interface BaseGeneralColumnMappingItem {
  field: string;
  label: string;
  colIndex: number;
  colLetter: string;
  excelHeader: string;
}

export interface BaseGeneralPaymentTotals {
  efectivo: number;
  debito: number;
  credito: number;
  mercadoPago: number;
  modo: number;
  cuentaCorriente: number;
  cheque: number;
  total: number;
  rowsCount: number;
  invoicesCount: number;
  mismatchRowsCount: number;
}

export interface BaseGeneralImportDiagnostics {
  headerRowIndex: number;
  usedHeaderMapping: boolean;
  columnMapping: BaseGeneralColumnMappingItem[];
  unmappedHeaders: Array<{ colIndex: number; colLetter: string; header: string }>;
  paymentTotals: BaseGeneralPaymentTotals;
  receivablesInvoicesCount: number;
  receivablesTotal: number;
  singlePaymentMethodMode: boolean;
  warnings: string[];
}

export interface ParseBaseGeneralMatrixResult {
  rows: SalesGeneralRow[];
  batches: SalesBatchRecord[];
  diagnostics: BaseGeneralImportDiagnostics;
}

const colIndexToLetter = (idx: number): string => {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || '?';
};

const normalizeHeaderToken = (raw: unknown): string =>
  String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export const summarizeBaseGeneralPayments = (
  rows: SalesGeneralRow[]
): BaseGeneralPaymentTotals => {
  let efectivo = 0;
  let debito = 0;
  let credito = 0;
  let mercadoPago = 0;
  let modo = 0;
  let cuentaCorriente = 0;
  let cheque = 0;
  let total = 0;
  let mismatchRowsCount = 0;
  const invoices = new Set<string>();

  (rows || []).forEach((r) => {
    const ef = Number(r.efectivo) || 0;
    const db = Number(r.debito) || 0;
    const cr = Number(r.credito) || 0;
    const mp = Number(r.mercadoPago) || 0;
    const md = Number(r.modo) || 0;
    const cc = Number(r.cuentaCorriente) || 0;
    const ch = Number(r.cheque) || 0;
    const rowSum = ef + db + cr + mp + md + cc + ch;
    const rowTotal = Number(r.total) || 0;

    efectivo += ef;
    debito += db;
    credito += cr;
    mercadoPago += mp;
    modo += md;
    cuentaCorriente += cc;
    cheque += ch;
    total += rowTotal;

    if (Math.abs(rowSum - rowTotal) > 1.5) {
      mismatchRowsCount += 1;
    }
    const comp = String(r.factura || '').trim().toUpperCase();
    if (comp) invoices.add(`${normalizeSalesLocal(r.local)}|${r.dateIso}|${comp}`);
  });

  return {
    efectivo: round2(efectivo),
    debito: round2(debito),
    credito: round2(credito),
    mercadoPago: round2(mercadoPago),
    modo: round2(modo),
    cuentaCorriente: round2(cuentaCorriente),
    cheque: round2(cheque),
    total: round2(total),
    rowsCount: (rows || []).length,
    invoicesCount: invoices.size,
    mismatchRowsCount,
  };
};

/**
 * Elige automáticamente la pestaña más probable para Base_General cuando un Excel
 * tiene múltiples hojas (evitando leer accidentalmente Control_Cierres o Cuenta_Corriente).
 */
export const pickBestBaseGeneralSheetName = (sheetNames: string[]): string => {
  if (!Array.isArray(sheetNames) || sheetNames.length === 0) return '';
  const scored = sheetNames.map((name, idx) => {
    const norm = normalizeHeaderToken(name);
    let score = 0;
    if (norm === 'BASE GENERAL' || norm === 'BASEGENERAL') score = 100;
    else if (norm.includes('BASE') && norm.includes('GENERAL')) score = 95;
    else if (norm.includes('VENTAS') && !norm.includes('NO VENTA') && !norm.includes('NOVENTA')) score = 60;
    else if (norm.includes('FACTURAS') && !norm.includes('CTA')) score = 50;
    else if (norm.includes('NO VENTA') || norm.includes('CUENTA CORRIENTE') || norm.includes('CONTROL')) score = -20;
    return { name, score, idx };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored[0]?.score > 0 ? scored[0].name : sheetNames[0];
};

type HeaderFieldKey =
  | 'fecha'
  | 'local'
  | 'vendedor'
  | 'factura'
  | 'tipoCliente'
  | 'cliente'
  | 'codigo'
  | 'detalle'
  | 'cantidad'
  | 'precioUnitario'
  | 'efectivo'
  | 'debito'
  | 'credito'
  | 'mercadoPago'
  | 'modo'
  | 'cuentaCorriente'
  | 'cheque'
  | 'medioPagoSingle'
  | 'tipoEmpresa'
  | 'fechaPago'
  | 'mesAnioPago'
  | 'mesAnio'
  | 'dia'
  | 'total'
  | 'hora'
  | 'horaGraf';

const HEADER_FIELD_LABELS: Record<HeaderFieldKey, string> = {
  fecha: 'Fecha',
  local: 'Local',
  vendedor: 'Vendedor',
  factura: 'Factura / Comprobante',
  tipoCliente: 'Tipo Cliente',
  cliente: 'Cliente',
  codigo: 'Código',
  detalle: 'Detalle / Producto',
  cantidad: 'Cantidad',
  precioUnitario: 'Precio Unitario',
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  mercadoPago: 'Mercado Pago / Transf.',
  modo: 'MODO',
  cuentaCorriente: 'Cuenta Corriente',
  cheque: 'Cheque',
  medioPagoSingle: 'Medio de Pago (texto)',
  tipoEmpresa: 'Tipo Empresa',
  fechaPago: 'Fecha de Pago',
  mesAnioPago: 'Mes/Año Pago',
  mesAnio: 'Mes/Año',
  dia: 'Día',
  total: 'Total',
  hora: 'Hora',
  horaGraf: 'Hora Graf',
};

const matchBaseGeneralHeader = (norm: string): HeaderFieldKey | null => {
  if (!norm) return null;

  // Fechas / períodos primero para que "FECHA DE PAGO" no caiga en "FECHA" ni en "PAGO"
  if (
    norm === 'FECHA DE PAGO' ||
    norm === 'FECHA PAGO' ||
    norm === 'F PAGO' ||
    (norm.includes('FECHA') && norm.includes('PAGO'))
  ) {
    return 'fechaPago';
  }
  if ((norm.includes('MES') || norm.includes('ANIO') || norm.includes('ANO')) && norm.includes('PAGO')) {
    return 'mesAnioPago';
  }
  if (norm === 'MES ANIO' || norm === 'MES ANO' || norm === 'MES / ANIO' || norm === 'PERIODO') {
    return 'mesAnio';
  }
  if (norm === 'DIA' || norm === 'DIA SEMANA') {
    return 'dia';
  }
  if (norm === 'FECHA' || norm === 'FECHA FACTURA' || norm === 'FECHA VENTA' || norm === 'FECHA EMISION') {
    return 'fecha';
  }

  // Hora
  if (norm === 'HORA GRAF' || norm === 'HORA GRAFICO' || norm === 'HORA_GRAF') {
    return 'horaGraf';
  }
  if (norm === 'HORA' || norm === 'HORA ALTA' || norm === 'HORA VENTA') {
    return 'hora';
  }

  // Medios de pago (columnas numéricas) — estrictos y sin solapamientos
  if (norm === 'MERCADO PAGO' || norm === 'MERCADOPAGO' || norm === 'MP' || norm === 'M P') {
    return 'mercadoPago';
  }
  if (
    norm.includes('MERCADO PAGO') ||
    norm.includes('MERCADOPAGO') ||
    norm === 'TRANSFERENCIA' ||
    norm === 'TRANSFERENCIAS' ||
    norm === 'TRANSF' ||
    norm === 'MP TRANSFERENCIA' ||
    norm === 'TRANSFERENCIA MP' ||
    norm === 'QR' ||
    norm === 'BILLETERA'
  ) {
    return 'mercadoPago';
  }
  if (
    norm === 'CUENTA CORRIENTE' ||
    norm === 'CTA CTE' ||
    norm === 'CTACTE' ||
    norm === 'CTA CORRIENTE' ||
    norm === 'CC' ||
    norm.includes('CUENTA CORRIENTE') ||
    norm.includes('CTA CTE')
  ) {
    return 'cuentaCorriente';
  }
  if (norm === 'MODO' || norm === 'MD' || norm === 'PAGO MODO') {
    return 'modo';
  }
  if (norm === 'EFECTIVO' || norm === 'EF' || norm === 'CASH' || norm === 'PESOS') {
    return 'efectivo';
  }
  if (
    norm === 'DEBITO' ||
    norm === 'T DEBITO' ||
    norm === 'TARJETA DEBITO' ||
    norm === 'TARJETA DE DEBITO' ||
    norm === 'DB'
  ) {
    return 'debito';
  }
  if (
    (norm === 'CREDITO' ||
      norm === 'T CREDITO' ||
      norm === 'TARJETA CREDITO' ||
      norm === 'TARJETA DE CREDITO' ||
      norm === 'TARJETA' ||
      norm === 'CR') &&
    !norm.includes('NOTA')
  ) {
    return 'credito';
  }
  if (norm === 'CHEQUE' || norm === 'CHEQUES' || norm === 'CHQ' || norm === 'ECHEQ') {
    return 'cheque';
  }
  if (
    norm === 'MEDIO DE PAGO' ||
    norm === 'MEDIO PAGO' ||
    norm === 'FORMA DE PAGO' ||
    norm === 'FORMA PAGO' ||
    norm === 'METODO DE PAGO' ||
    norm === 'PAGO'
  ) {
    return 'medioPagoSingle';
  }

  // Datos comerciales
  if (norm === 'TIPO DE EMPRESA' || norm === 'TIPO EMPRESA' || norm === 'SEGMENTO EMPRESA') {
    return 'tipoEmpresa';
  }
  if (norm === 'TIPO CLIENTE' || norm === 'TIPO DE CLIENTE' || norm === 'CANAL' || norm === 'ORIGEN') {
    return 'tipoCliente';
  }
  if (norm === 'LOCAL' || norm === 'SUCURSAL' || norm === 'TIENDA') {
    return 'local';
  }
  if (norm === 'VENDEDOR' || norm === 'VEND' || norm === 'ASESOR' || norm === 'COLABORADOR') {
    return 'vendedor';
  }
  if (
    norm === 'FACTURA' ||
    norm === 'COMPROBANTE' ||
    norm === 'NRO FACTURA' ||
    norm === 'N FACTURA' ||
    norm === 'NRO COMPROBANTE' ||
    norm === 'TICKET'
  ) {
    return 'factura';
  }
  if (
    norm === 'CLIENTE' ||
    norm === 'RAZON SOCIAL' ||
    norm === 'NOMBRE CLIENTE' ||
    norm === 'EMPRESA'
  ) {
    return 'cliente';
  }
  if (norm === 'CODIGO' || norm === 'COD' || norm === 'SKU' || norm === 'ARTICULO' || norm === 'ART') {
    return 'codigo';
  }
  if (
    norm === 'DETALLE' ||
    norm === 'DESCRIPCION' ||
    norm === 'PRODUCTO' ||
    norm === 'PRENDA' ||
    norm === 'ARTICULO DESC'
  ) {
    return 'detalle';
  }
  if (norm === 'CANTIDAD' || norm === 'CANT' || norm === 'UNIDADES' || norm === 'UNID') {
    return 'cantidad';
  }
  if (
    norm === 'PRECIO UNITARIO' ||
    norm === 'P UNIT' ||
    norm === 'PRECIO UNIT' ||
    norm === 'UNITARIO' ||
    norm === 'PRECIO'
  ) {
    return 'precioUnitario';
  }
  if (
    norm === 'TOTAL' ||
    norm === 'IMPORTE TOTAL' ||
    norm === 'TOTAL VENTA' ||
    norm === 'TOTAL FACTURA' ||
    norm === 'IMPORTE' ||
    norm === 'MONTO'
  ) {
    return 'total';
  }

  return null;
};

export const parseBaseGeneralMatrix = (
  rawMatrix: unknown[][],
  options: { createdBy: string; now?: Date }
): ParseBaseGeneralMatrixResult => {
  const emptyTotals = summarizeBaseGeneralPayments([]);
  const emptyDiag: BaseGeneralImportDiagnostics = {
    headerRowIndex: 0,
    usedHeaderMapping: false,
    columnMapping: [],
    unmappedHeaders: [],
    paymentTotals: emptyTotals,
    receivablesInvoicesCount: 0,
    receivablesTotal: 0,
    singlePaymentMethodMode: false,
    warnings: [],
  };

  if (!Array.isArray(rawMatrix) || rawMatrix.length < 2) {
    return { rows: [], batches: [], diagnostics: emptyDiag };
  }

  // 1. Detectar automáticamente la fila de encabezados (primeras 5 filas)
  let headerRowIndex = 0;
  let bestScore = 0;
  for (let r = 0; r < Math.min(5, rawMatrix.length); r++) {
    const candidate = rawMatrix[r];
    if (!Array.isArray(candidate)) continue;
    let score = 0;
    const seen = new Set<string>();
    candidate.forEach((cell) => {
      const matched = matchBaseGeneralHeader(normalizeHeaderToken(cell));
      if (matched && !seen.has(matched)) {
        seen.add(matched);
        score += 1;
      }
    });
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = r;
    }
  }

  const usedHeaderMapping = bestScore >= 3;
  const colIdxMap: Partial<Record<HeaderFieldKey, number>> = {};
  const mpColIndices: number[] = [];
  const columnMapping: BaseGeneralColumnMappingItem[] = [];
  const unmappedHeaders: Array<{ colIndex: number; colLetter: string; header: string }> = [];

  if (usedHeaderMapping) {
    const headerRow = rawMatrix[headerRowIndex] || [];
    headerRow.forEach((cell, idx) => {
      const rawHdr = String(cell ?? '').trim();
      if (!rawHdr) return;
      const norm = normalizeHeaderToken(rawHdr);
      const field = matchBaseGeneralHeader(norm);
      if (field) {
        if (field === 'mercadoPago') {
          // Si la planilla tiene tanto "MERCADO PAGO" como "TRANSFERENCIA", sumamos ambas columnas en mercadoPago
          mpColIndices.push(idx);
          if (colIdxMap.mercadoPago === undefined) colIdxMap.mercadoPago = idx;
          columnMapping.push({
            field,
            label: HEADER_FIELD_LABELS[field],
            colIndex: idx,
            colLetter: colIndexToLetter(idx),
            excelHeader: rawHdr,
          });
        } else if (colIdxMap[field] === undefined) {
          colIdxMap[field] = idx;
          columnMapping.push({
            field,
            label: HEADER_FIELD_LABELS[field],
            colIndex: idx,
            colLetter: colIndexToLetter(idx),
            excelHeader: rawHdr,
          });
        }
      } else {
        unmappedHeaders.push({
          colIndex: idx,
          colLetter: colIndexToLetter(idx),
          header: rawHdr,
        });
      }
    });
  } else {
    // Respaldo posicional clásico solo si el archivo NO trae fila de encabezados reconocible
    colIdxMap.fecha = 0;
    colIdxMap.local = 1;
    colIdxMap.vendedor = 2;
    colIdxMap.factura = 3;
    colIdxMap.tipoCliente = 4;
    colIdxMap.cliente = 5;
    colIdxMap.codigo = 6;
    colIdxMap.detalle = 7;
    colIdxMap.cantidad = 8;
    colIdxMap.precioUnitario = 9;
    colIdxMap.efectivo = 10;
    colIdxMap.debito = 11;
    colIdxMap.credito = 12;
    colIdxMap.mercadoPago = 13;
    mpColIndices.push(13);
    colIdxMap.modo = 14;
    colIdxMap.cuentaCorriente = 15;
    colIdxMap.cheque = 16;
    colIdxMap.tipoEmpresa = 17;
    colIdxMap.fechaPago = 18;
    colIdxMap.total = 22;
    colIdxMap.hora = 23;
    colIdxMap.horaGraf = 24;
  }

  const hasNumericPaymentColumns =
    colIdxMap.efectivo !== undefined ||
    colIdxMap.debito !== undefined ||
    colIdxMap.credito !== undefined ||
    mpColIndices.length > 0 ||
    colIdxMap.modo !== undefined ||
    colIdxMap.cuentaCorriente !== undefined ||
    colIdxMap.cheque !== undefined;

  const singlePaymentMethodMode = !hasNumericPaymentColumns && colIdxMap.medioPagoSingle !== undefined;

  const readCell = (row: unknown[], field: HeaderFieldKey): unknown => {
    const idx = colIdxMap[field];
    if (idx === undefined || idx < 0 || idx >= row.length) return '';
    return row[idx];
  };

  const now = options.now || new Date();
  const batchIdBase = `hist-${now.getTime()}`;
  const createdAt = now.toISOString();
  const importedRows: SalesGeneralRow[] = [];
  const startRow = usedHeaderMapping ? headerRowIndex + 1 : 1;

  for (let i = startRow; i < rawMatrix.length; i++) {
    const r = rawMatrix[i];
    if (!Array.isArray(r)) continue;
    const rawFecha = readCell(r, 'fecha');
    const rawFactura = readCell(r, 'factura');
    const rawCliente = readCell(r, 'cliente');
    const rawDetalle = readCell(r, 'detalle');
    if (
      (rawFecha === '' || rawFecha === null || rawFecha === undefined) &&
      !String(rawFactura ?? '').trim() &&
      !String(rawDetalle ?? '').trim()
    ) {
      continue;
    }
    // Ignorar filas de subtotales / totales al pie del Excel
    const firstNonEmpty = String(rawFecha || rawFactura || rawCliente || '').trim().toUpperCase();
    if (
      firstNonEmpty === 'TOTAL' ||
      firstNonEmpty === 'TOTALES' ||
      firstNonEmpty === 'SUBTOTAL' ||
      firstNonEmpty.startsWith('TOTAL GENERAL')
    ) {
      continue;
    }
    if (rawFecha === '' || rawFecha === null || rawFecha === undefined) continue;

    const dateIso = parseFlexDateToIso(rawFecha);
    const rawPaymentDate = readCell(r, 'fechaPago');
    const paymentIso = rawPaymentDate ? parseFlexDateToIso(rawPaymentDate, '') : '';

    let ef = colIdxMap.efectivo !== undefined ? parseArgentineNumber(readCell(r, 'efectivo')) : 0;
    let db = colIdxMap.debito !== undefined ? parseArgentineNumber(readCell(r, 'debito')) : 0;
    let cr = colIdxMap.credito !== undefined ? parseArgentineNumber(readCell(r, 'credito')) : 0;
    let mp = mpColIndices.reduce((sum, idx) => sum + parseArgentineNumber(r[idx]), 0);
    let md = colIdxMap.modo !== undefined ? parseArgentineNumber(readCell(r, 'modo')) : 0;
    let cc = colIdxMap.cuentaCorriente !== undefined ? parseArgentineNumber(readCell(r, 'cuentaCorriente')) : 0;
    let ch = colIdxMap.cheque !== undefined ? parseArgentineNumber(readCell(r, 'cheque')) : 0;

    const cant = parseArgentineNumber(readCell(r, 'cantidad')) || 1;
    const pUnit = parseArgentineNumber(readCell(r, 'precioUnitario'));
    const rawTotal = colIdxMap.total !== undefined ? parseArgentineNumber(readCell(r, 'total')) : 0;

    if (singlePaymentMethodMode) {
      const amount = rawTotal || round2(cant * pUnit);
      const rawMethod = String(readCell(r, 'medioPagoSingle') ?? '').trim();
      const bucket = classifySalesPaymentBucket(rawMethod);
      if (bucket === 'efectivo') ef = amount;
      else if (bucket === 'debito') db = amount;
      else if (bucket === 'credito') cr = amount;
      else if (bucket === 'mercadoPago') mp = amount;
      else if (bucket === 'modo') md = amount;
      else if (bucket === 'cuentaCorriente') cc = amount;
      else if (bucket === 'cheque') ch = amount;
    }

    const paymentSum = round2(ef + db + cr + mp + md + cc + ch);
    const total = rawTotal || paymentSum || round2(cant * pUnit);
    const horaStr = String(readCell(r, 'hora') ?? '').trim();
    const horaGrafRaw = String(readCell(r, 'horaGraf') ?? '').trim();

    const chunkIdx = Math.floor(importedRows.length / 700);
    importedRows.push({
      id: `${batchIdBase}-${i}`,
      batchId: `${batchIdBase}-c${chunkIdx}`,
      dateIso,
      fecha: toSalesDisplayDate(dateIso),
      local: normalizeSalesLocal(String(readCell(r, 'local') ?? '')),
      vendedor: String(readCell(r, 'vendedor') ?? 'General').trim() || 'General',
      factura: String(rawFactura ?? '').trim(),
      tipoCliente: String(readCell(r, 'tipoCliente') ?? '').toLowerCase().includes('empresa')
        ? 'Empresa'
        : 'Salón',
      cliente: String(rawCliente ?? 'Consumidor Final').trim() || 'Consumidor Final',
      codigo: String(readCell(r, 'codigo') ?? '').trim(),
      detalle: String(rawDetalle ?? '').trim(),
      cantidad: cant,
      precioUnitario: pUnit,
      efectivo: round2(ef),
      debito: round2(db),
      credito: round2(cr),
      mercadoPago: round2(mp),
      modo: round2(md),
      cuentaCorriente: round2(cc),
      cheque: round2(ch),
      tipoEmpresa:
        (String(readCell(r, 'tipoEmpresa') ?? '').trim().toUpperCase() as SalesGeneralRow['tipoEmpresa']) || '',
      paymentDateIso: paymentIso || undefined,
      fechaPago: paymentIso ? toSalesDisplayDate(paymentIso) : '',
      mesAnioPago: paymentIso ? formatSalesMesAnioPago(paymentIso) : '',
      mesAnio: formatSalesMesAnio(dateIso),
      dia: formatSalesDia(dateIso),
      total: round2(total),
      hora: horaStr,
      horaGraf: horaGrafRaw || extractHoraGraf(horaStr),
    });
  }

  const grouped = new Map<string, SalesBatchRecord>();
  importedRows.forEach((row) => {
    const b = grouped.get(row.batchId) || {
      id: row.batchId,
      source: 'historico' as const,
      branch: row.local,
      dateIso: row.dateIso,
      rows: [],
      createdBy: options.createdBy || 'Importación Excel',
      createdAt,
      updatedAt: createdAt,
    };
    b.rows.push(row);
    grouped.set(row.batchId, b);
  });

  const paymentTotals = summarizeBaseGeneralPayments(importedRows);
  const ccInvoices = new Set<string>();
  let receivablesTotal = 0;
  importedRows.forEach((row) => {
    if ((Number(row.cuentaCorriente) || 0) > 0) {
      receivablesTotal += Number(row.cuentaCorriente) || 0;
      const comp = String(row.factura || '').trim().toUpperCase();
      if (comp) ccInvoices.add(comp);
    }
  });

  const warnings: string[] = [];
  if (!usedHeaderMapping) {
    warnings.push(
      'No se reconocieron encabezados estándar en las primeras filas; se usó orden posicional clásico. Revisá los totales antes de confirmar.'
    );
  }
  if (paymentTotals.mismatchRowsCount > 0) {
    warnings.push(
      `Hay ${paymentTotals.mismatchRowsCount.toLocaleString('es-AR')} fila(s) donde la suma de los medios de pago no coincide con la columna TOTAL.`
    );
  }
  if (mpColIndices.length > 1) {
    warnings.push(
      `Se detectaron ${mpColIndices.length} columnas compatibles con Mercado Pago / Transferencia y sus importes se sumaron en MERCADO PAGO.`
    );
  }
  if (unmappedHeaders.length > 0) {
    const suspicious = unmappedHeaders.filter((u) => {
      const n = normalizeHeaderToken(u.header);
      return n.includes('PAGO') || n.includes('BANCO') || n.includes('TARJ') || n.includes('TRANS') || n.includes('IMPORTE');
    });
    if (suspicious.length > 0) {
      warnings.push(
        `Columnas financieras del Excel no mapeadas automáticamente: ${suspicious.map((s) => `${s.colLetter} ("${s.header}")`).join(', ')}.`
      );
    }
  }

  return {
    rows: importedRows,
    batches: Array.from(grouped.values()),
    diagnostics: {
      headerRowIndex,
      usedHeaderMapping,
      columnMapping,
      unmappedHeaders,
      paymentTotals,
      receivablesInvoicesCount: ccInvoices.size,
      receivablesTotal: round2(receivablesTotal),
      singlePaymentMethodMode,
      warnings,
    },
  };
};

export interface BaseGeneralAuditRowDiff {
  key: string;
  fecha: string;
  local: string;
  factura: string;
  cliente: string;
  codigo: string;
  detalle: string;
  pagePaymentsLabel: string;
  excelPaymentsLabel: string;
  pageTotal: number;
  excelTotal: number;
}

export interface BaseGeneralMissingExcelRow {
  key: string;
  fecha: string;
  local: string;
  factura: string;
  cliente: string;
  detalle: string;
  paymentsLabel: string;
  total: number;
}

export interface BaseGeneralExcelComparison {
  pageTotals: BaseGeneralPaymentTotals;
  excelTotals: BaseGeneralPaymentTotals;
  deltas: {
    efectivo: number;
    debito: number;
    credito: number;
    mercadoPago: number;
    modo: number;
    cuentaCorriente: number;
    cheque: number;
    total: number;
  };
  matchedRowsCount: number;
  paymentMismatchRowsCount: number;
  onlyInPageCount: number;
  onlyInExcelCount: number;
  sampleMismatches: BaseGeneralAuditRowDiff[];
  sampleOnlyInExcel: BaseGeneralMissingExcelRow[];
}

const buildRowMatchKey = (r: SalesGeneralRow): string => {
  const loc = normalizeSalesLocal(r.local);
  const comp = String(r.factura || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const cod = String(r.codigo || '').trim().toUpperCase();
  const det = String(r.detalle || '').trim().toUpperCase().slice(0, 32);
  const qty = Math.round((Number(r.cantidad) || 0) * 100);
  return `${loc}|${r.dateIso}|${comp}|${cod || det}|${qty}`;
};

const formatRowPaymentsSummary = (r: SalesGeneralRow): string => {
  const parts: string[] = [];
  if (Math.abs(Number(r.efectivo) || 0) > 0.01) parts.push(`Efec ${Math.round(r.efectivo).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.debito) || 0) > 0.01) parts.push(`Déb ${Math.round(r.debito).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.credito) || 0) > 0.01) parts.push(`Créd ${Math.round(r.credito).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.mercadoPago) || 0) > 0.01) parts.push(`MP ${Math.round(r.mercadoPago).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.modo) || 0) > 0.01) parts.push(`MODO ${Math.round(r.modo).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.cuentaCorriente) || 0) > 0.01) parts.push(`CtaCte ${Math.round(r.cuentaCorriente).toLocaleString('es-AR')}`);
  if (Math.abs(Number(r.cheque) || 0) > 0.01) parts.push(`Chq ${Math.round(r.cheque).toLocaleString('es-AR')}`);
  return parts.length > 0 ? parts.join(' + ') : 'Sin medio ($0)';
};

const rowsHaveDifferentPayments = (a: SalesGeneralRow, b: SalesGeneralRow): boolean => {
  return (
    Math.abs((Number(a.efectivo) || 0) - (Number(b.efectivo) || 0)) > 1 ||
    Math.abs((Number(a.debito) || 0) - (Number(b.debito) || 0)) > 1 ||
    Math.abs((Number(a.credito) || 0) - (Number(b.credito) || 0)) > 1 ||
    Math.abs((Number(a.mercadoPago) || 0) - (Number(b.mercadoPago) || 0)) > 1 ||
    Math.abs((Number(a.modo) || 0) - (Number(b.modo) || 0)) > 1 ||
    Math.abs((Number(a.cuentaCorriente) || 0) - (Number(b.cuentaCorriente) || 0)) > 1 ||
    Math.abs((Number(a.cheque) || 0) - (Number(b.cheque) || 0)) > 1
  );
};

/**
 * Compara en modo SOLO LECTURA la Base_General guardada en la página contra las filas
 * parseadas de un Excel de referencia para detectar medios de pago corridos o diferencias.
 */
export const compareBaseGeneralWithExcel = (
  pageRows: SalesGeneralRow[],
  excelRows: SalesGeneralRow[]
): BaseGeneralExcelComparison => {
  const pageTotals = summarizeBaseGeneralPayments(pageRows);
  const excelTotals = summarizeBaseGeneralPayments(excelRows);

  const excelBuckets = new Map<string, SalesGeneralRow[]>();
  excelRows.forEach((er) => {
    const k = buildRowMatchKey(er);
    const arr = excelBuckets.get(k) || [];
    arr.push(er);
    excelBuckets.set(k, arr);
  });

  const usedExcelIndexes = new Map<string, number>();
  let matchedRowsCount = 0;
  let paymentMismatchRowsCount = 0;
  let onlyInPageCount = 0;
  const sampleMismatches: BaseGeneralAuditRowDiff[] = [];

  pageRows.forEach((pr) => {
    const k = buildRowMatchKey(pr);
    const list = excelBuckets.get(k);
    const nextIdx = usedExcelIndexes.get(k) || 0;
    if (!list || nextIdx >= list.length) {
      onlyInPageCount += 1;
      return;
    }
    const er = list[nextIdx];
    usedExcelIndexes.set(k, nextIdx + 1);
    matchedRowsCount += 1;

    if (rowsHaveDifferentPayments(pr, er)) {
      paymentMismatchRowsCount += 1;
      if (sampleMismatches.length < 60) {
        sampleMismatches.push({
          key: `${k}#${nextIdx}`,
          fecha: pr.fecha || er.fecha,
          local: pr.local || er.local,
          factura: pr.factura || er.factura,
          cliente: pr.cliente || er.cliente,
          codigo: pr.codigo || er.codigo,
          detalle: pr.detalle || er.detalle,
          pagePaymentsLabel: formatRowPaymentsSummary(pr),
          excelPaymentsLabel: formatRowPaymentsSummary(er),
          pageTotal: Number(pr.total) || 0,
          excelTotal: Number(er.total) || 0,
        });
      }
    }
  });

  let onlyInExcelCount = 0;
  const sampleOnlyInExcel: BaseGeneralMissingExcelRow[] = [];
  excelBuckets.forEach((list, k) => {
    const used = usedExcelIndexes.get(k) || 0;
    if (list.length > used) {
      onlyInExcelCount += list.length - used;
      for (let i = used; i < list.length && sampleOnlyInExcel.length < 60; i++) {
        const er = list[i];
        sampleOnlyInExcel.push({
          key: `${k}#miss-${i}`,
          fecha: er.fecha,
          local: er.local,
          factura: er.factura,
          cliente: er.cliente,
          detalle: er.detalle,
          paymentsLabel: formatRowPaymentsSummary(er),
          total: Number(er.total) || 0,
        });
      }
    }
  });

  return {
    pageTotals,
    excelTotals,
    deltas: {
      efectivo: round2(pageTotals.efectivo - excelTotals.efectivo),
      debito: round2(pageTotals.debito - excelTotals.debito),
      credito: round2(pageTotals.credito - excelTotals.credito),
      mercadoPago: round2(pageTotals.mercadoPago - excelTotals.mercadoPago),
      modo: round2(pageTotals.modo - excelTotals.modo),
      cuentaCorriente: round2(pageTotals.cuentaCorriente - excelTotals.cuentaCorriente),
      cheque: round2(pageTotals.cheque - excelTotals.cheque),
      total: round2(pageTotals.total - excelTotals.total),
    },
    matchedRowsCount,
    paymentMismatchRowsCount,
    onlyInPageCount,
    onlyInExcelCount,
    sampleMismatches,
    sampleOnlyInExcel,
  };
};

export interface RepairPaymentsPlan {
  batchesToUpdate: SalesBatchRecord[];
  repairedRowsCount: number;
  untouchedRowsCount: number;
}

/**
 * Repara quirúrgicamente SOLO los medios de pago (y fecha de pago / total) en las filas
 * existentes de Base_General que coinciden con el Excel de referencia, sin borrar ni tocar
 * cierres nuevos ni otros lotes.
 */
export const planRepairBaseGeneralPaymentsFromExcel = (
  batches: SalesBatchRecord[],
  excelRows: SalesGeneralRow[],
  now: Date = new Date()
): RepairPaymentsPlan => {
  const excelBuckets = new Map<string, SalesGeneralRow[]>();
  excelRows.forEach((er) => {
    const k = buildRowMatchKey(er);
    const arr = excelBuckets.get(k) || [];
    arr.push(er);
    excelBuckets.set(k, arr);
  });

  const usedExcelIndexes = new Map<string, number>();
  const batchesToUpdate: SalesBatchRecord[] = [];
  let repairedRowsCount = 0;
  let untouchedRowsCount = 0;
  const nowIso = now.toISOString();

  (batches || []).forEach((batch) => {
    let batchChanged = false;
    const nextRows = (batch.rows || []).map((row) => {
      const k = buildRowMatchKey(row);
      const list = excelBuckets.get(k);
      const nextIdx = usedExcelIndexes.get(k) || 0;
      if (!list || nextIdx >= list.length) {
        untouchedRowsCount += 1;
        return row;
      }
      const er = list[nextIdx];
      usedExcelIndexes.set(k, nextIdx + 1);

      if (!rowsHaveDifferentPayments(row, er)) {
        untouchedRowsCount += 1;
        return row;
      }

      batchChanged = true;
      repairedRowsCount += 1;
      const repairedSum = round2(
        er.efectivo + er.debito + er.credito + er.mercadoPago + er.modo + er.cuentaCorriente + er.cheque
      );
      return {
        ...row,
        efectivo: er.efectivo,
        debito: er.debito,
        credito: er.credito,
        mercadoPago: er.mercadoPago,
        modo: er.modo,
        cuentaCorriente: er.cuentaCorriente,
        cheque: er.cheque,
        total: er.total || repairedSum || row.total,
        ...(er.paymentDateIso
          ? {
              paymentDateIso: er.paymentDateIso,
              fechaPago: er.fechaPago,
              mesAnioPago: er.mesAnioPago,
            }
          : {}),
      };
    });

    if (batchChanged) {
      batchesToUpdate.push({
        ...batch,
        rows: nextRows,
        updatedAt: nowIso,
      });
    }
  });

  return {
    batchesToUpdate,
    repairedRowsCount,
    untouchedRowsCount,
  };
};

export interface MissingExcelRowsPlan {
  missingRows: SalesGeneralRow[];
  newBatches: SalesBatchRecord[];
  missingInvoicesCount: number;
  missingTotal: number;
}

/**
 * Identifica únicamente las filas que existen en el Excel de referencia y NO están
 * cargadas en Base_General (usando conteo multiconjunto por clave de fila para no duplicar),
 * y las empaqueta en nuevos lotes listos para agregar sin tocar los cierres existentes.
 */
export const planAddMissingBaseGeneralRowsFromExcel = (
  pageRows: SalesGeneralRow[],
  excelRows: SalesGeneralRow[],
  options: { createdBy: string; now?: Date }
): MissingExcelRowsPlan => {
  const remainingPageCounts = new Map<string, number>();
  (pageRows || []).forEach((pr) => {
    const k = buildRowMatchKey(pr);
    remainingPageCounts.set(k, (remainingPageCounts.get(k) || 0) + 1);
  });

  const now = options.now || new Date();
  const batchIdBase = `hist-add-${now.getTime()}`;
  const createdAt = now.toISOString();
  const missingRows: SalesGeneralRow[] = [];
  const invoices = new Set<string>();
  let missingTotal = 0;

  (excelRows || []).forEach((er, idx) => {
    const k = buildRowMatchKey(er);
    const available = remainingPageCounts.get(k) || 0;
    if (available > 0) {
      remainingPageCounts.set(k, available - 1);
      return;
    }

    const chunkIdx = Math.floor(missingRows.length / 700);
    const batchId = `${batchIdBase}-c${chunkIdx}`;
    const clonedRow: SalesGeneralRow = {
      ...er,
      id: `${batchIdBase}-${idx}`,
      batchId,
    };
    missingRows.push(clonedRow);
    missingTotal += Number(clonedRow.total) || 0;
    const comp = String(clonedRow.factura || '').trim().toUpperCase();
    if (comp) invoices.add(`${normalizeSalesLocal(clonedRow.local)}|${clonedRow.dateIso}|${comp}`);
  });

  const grouped = new Map<string, SalesBatchRecord>();
  missingRows.forEach((row) => {
    const b = grouped.get(row.batchId) || {
      id: row.batchId,
      source: 'historico' as const,
      branch: row.local,
      dateIso: row.dateIso,
      rows: [],
      createdBy: options.createdBy || 'Auditoría Excel',
      createdAt,
      updatedAt: createdAt,
    };
    b.rows.push(row);
    grouped.set(row.batchId, b);
  });

  return {
    missingRows,
    newBatches: Array.from(grouped.values()),
    missingInvoicesCount: invoices.size,
    missingTotal: round2(missingTotal),
  };
};

export const parseBaseProductoMatrix = (
  rawMatrix: unknown[][],
  now: Date = new Date()
): SalesBaseProductoItem[] => {
  if (!Array.isArray(rawMatrix) || rawMatrix.length === 0) return [];
  const updatedAt = now.toISOString();
  const byCode = new Map<string, SalesBaseProductoItem>();

  rawMatrix.forEach((r, idx) => {
    if (!Array.isArray(r)) return;
    const code = String(r[0] ?? '').trim();
    const name = String(r[1] ?? '').trim();
    const sector = String(r[2] ?? 'GENERAL').trim().toUpperCase() || 'GENERAL';
    if (!code) return;
    const upperCode = code.toUpperCase();
    if (
      idx === 0 &&
      (upperCode.includes('COD') || upperCode === 'ART' || upperCode.includes('ARTIC'))
    ) {
      return;
    }
    const price = r[3] !== undefined && r[3] !== '' ? parseArgentineNumber(r[3]) : undefined;
    const corpPrice = r[4] !== undefined && r[4] !== '' ? parseArgentineNumber(r[4]) : undefined;
    byCode.set(upperCode, {
      code,
      name: name || code,
      sector,
      ...(price && price > 0 ? { price } : {}),
      ...(corpPrice && corpPrice > 0 ? { corpPrice } : {}),
      source: 'manual',
      updatedAt,
    });
  });

  return Array.from(byCode.values());
};
