import {
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import {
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

export interface ParseBaseGeneralMatrixResult {
  rows: SalesGeneralRow[];
  batches: SalesBatchRecord[];
}

export const parseBaseGeneralMatrix = (
  rawMatrix: unknown[][],
  options: { createdBy: string; now?: Date }
): ParseBaseGeneralMatrixResult => {
  if (!Array.isArray(rawMatrix) || rawMatrix.length < 2) {
    return { rows: [], batches: [] };
  }

  const now = options.now || new Date();
  const batchIdBase = `hist-${now.getTime()}`;
  const createdAt = now.toISOString();
  const importedRows: SalesGeneralRow[] = [];

  for (let i = 1; i < rawMatrix.length; i++) {
    const r = rawMatrix[i];
    if (!Array.isArray(r) || !r[0]) continue;
    const dateIso = parseFlexDateToIso(r[0]);
    const paymentIso = r[18] ? parseFlexDateToIso(r[18], '') : '';
    const ef = parseArgentineNumber(r[10]);
    const db = parseArgentineNumber(r[11]);
    const cr = parseArgentineNumber(r[12]);
    const mp = parseArgentineNumber(r[13]);
    const md = parseArgentineNumber(r[14]);
    const cc = parseArgentineNumber(r[15]);
    const ch = parseArgentineNumber(r[16]);
    const total = parseArgentineNumber(r[22]) || ef + db + cr + mp + md + cc + ch;
    const horaStr = String(r[23] ?? '').trim();

    const chunkIdx = Math.floor(importedRows.length / 700);
    importedRows.push({
      id: `${batchIdBase}-${i}`,
      batchId: `${batchIdBase}-c${chunkIdx}`,
      dateIso,
      fecha: toSalesDisplayDate(dateIso),
      local: normalizeSalesLocal(String(r[1] ?? '')),
      vendedor: String(r[2] ?? 'General').trim() || 'General',
      factura: String(r[3] ?? '').trim(),
      tipoCliente: String(r[4] ?? '').toLowerCase().includes('empresa') ? 'Empresa' : 'Salón',
      cliente: String(r[5] ?? 'Consumidor Final').trim(),
      codigo: String(r[6] ?? '').trim(),
      detalle: String(r[7] ?? '').trim(),
      cantidad: parseArgentineNumber(r[8]) || 1,
      precioUnitario: parseArgentineNumber(r[9]),
      efectivo: ef,
      debito: db,
      credito: cr,
      mercadoPago: mp,
      modo: md,
      cuentaCorriente: cc,
      cheque: ch,
      tipoEmpresa: (String(r[17] ?? '').trim().toUpperCase() as SalesGeneralRow['tipoEmpresa']) || '',
      paymentDateIso: paymentIso || undefined,
      fechaPago: paymentIso ? toSalesDisplayDate(paymentIso) : '',
      mesAnioPago: paymentIso ? formatSalesMesAnioPago(paymentIso) : '',
      mesAnio: formatSalesMesAnio(dateIso),
      dia: formatSalesDia(dateIso),
      total,
      hora: horaStr,
      horaGraf: String(r[24] ?? '').trim() || extractHoraGraf(horaStr),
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

  return {
    rows: importedRows,
    batches: Array.from(grouped.values()),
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
