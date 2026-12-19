import { SalesBaseProductoItem, SalesNoVentaRecord } from '../types';
import {
  excelTimeFractionToStr,
  extractHoraGraf,
  normalizeNoVentaLocal,
  parseFlexDateToIso,
  toSalesDisplayDate,
} from './salesHelpers';

const normalizeHeaderCell = (val: unknown): string =>
  String(val ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const formatNoVentaHora = (val: unknown): string => {
  const fromExcel = excelTimeFractionToStr(val);
  if (fromExcel) return fromExcel.slice(0, 5);
  const raw = String(val ?? '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (match) return `${match[1].padStart(2, '0')}:${match[2]}`;
  return '12:00';
};

export interface ParseNoVentasMatrixOptions {
  createdBy: string;
  productDictByCode?: Map<string, SalesBaseProductoItem>;
  now?: Date;
}

export interface ParseNoVentasMatrixResult {
  records: SalesNoVentaRecord[];
  skippedRows: number;
}

/**
 * Parsea una matriz de Excel/CSV de Base_No_Ventas detectando columnas por cabecera
 * (en cualquier orden) con respaldo posicional al formato exportado de 9 columnas:
 * FECHA | HORA | HORA GRAF | LOCAL | VENDEDOR | CÓDIGO | ARTICULO | SECTOR | RAZÓN DE NO COMPRA
 */
export const parseNoVentasMatrix = (
  rawMatrix: unknown[][],
  options: ParseNoVentasMatrixOptions
): ParseNoVentasMatrixResult => {
  if (!Array.isArray(rawMatrix) || rawMatrix.length === 0) {
    return { records: [], skippedRows: 0 };
  }

  const headerRowIdx = rawMatrix.findIndex((row) => {
    if (!Array.isArray(row)) return false;
    const cells = row.map(normalizeHeaderCell);
    return cells.some(
      (c) =>
        c === 'FECHA' ||
        c.includes('RAZON') ||
        c.includes('MOTIVO') ||
        c === 'LOCAL' ||
        c === 'SUCURSAL'
    );
  });

  const hasHeader = headerRowIdx >= 0;
  const headerCells = hasHeader ? (rawMatrix[headerRowIdx] || []).map(normalizeHeaderCell) : [];
  const startIdx = hasHeader ? headerRowIdx + 1 : 0;

  const findCol = (matcher: (cell: string) => boolean, fallbackIdx: number): number => {
    if (!hasHeader) return fallbackIdx;
    const idx = headerCells.findIndex(matcher);
    return idx >= 0 ? idx : -1;
  };

  let colFecha = findCol((c) => c === 'FECHA' || c.startsWith('FECHA'), 0);
  let colHora = findCol((c) => c === 'HORA', 1);
  let colHoraGraf = findCol((c) => c.includes('HORA') && c.includes('GRAF'), 2);
  let colLocal = findCol((c) => c === 'LOCAL' || c.includes('SUCURSAL'), 3);
  let colVendedor = findCol((c) => c.includes('VENDEDOR') || c.includes('COLABORADOR'), 4);
  let colCodigo = findCol((c) => c === 'CODIGO' || c.startsWith('COD'), 5);
  let colArticulo = findCol(
    (c) => c.includes('ARTICULO') || c.includes('PRENDA') || c.includes('DETALLE') || c.includes('PRODUCTO'),
    6
  );
  let colSector = findCol((c) => c.includes('SECTOR') || c.includes('CATEGORIA'), 7);
  let colRazon = findCol(
    (c) => c.includes('RAZON') || c.includes('MOTIVO') || c.includes('NO COMPRA') || c.includes('NO VENTA'),
    8
  );

  // Si hay cabecera pero muy pocos encabezados reconocidos (ej: hoja sin nombres estándar), usar respaldo posicional
  const matchedHeadersCount = [colFecha, colLocal, colVendedor, colSector, colRazon].filter(
    (i) => i >= 0
  ).length;
  if (hasHeader && matchedHeadersCount < 2) {
    colFecha = 0;
    colHora = 1;
    colHoraGraf = 2;
    colLocal = 3;
    colVendedor = 4;
    colCodigo = 5;
    colArticulo = 6;
    colSector = 7;
    colRazon = 8;
  }

  const now = options.now || new Date();
  const baseTs = now.getTime();
  const createdAt = now.toISOString();
  const records: SalesNoVentaRecord[] = [];
  let skippedRows = 0;

  const readCell = (row: unknown[], colIdx: number): unknown =>
    colIdx >= 0 && colIdx < row.length ? row[colIdx] : '';

  for (let i = startIdx; i < rawMatrix.length; i++) {
    const r = rawMatrix[i];
    if (!Array.isArray(r) || r.map((c) => String(c ?? '').trim()).join('') === '') {
      continue;
    }

    const rawLocal = String(readCell(r, colLocal) ?? '').trim();
    const rawVendedor = String(readCell(r, colVendedor) ?? '').trim();
    const rawCodigo = String(readCell(r, colCodigo) ?? '').trim();
    const rawArticulo = String(readCell(r, colArticulo) ?? '').trim();
    const rawSector = String(readCell(r, colSector) ?? '').trim();
    const rawRazon = String(readCell(r, colRazon) ?? '').trim();

    if (!rawLocal && !rawVendedor && !rawRazon && !rawCodigo && !rawArticulo) {
      skippedRows++;
      continue;
    }

    const dictHit = rawCodigo
      ? options.productDictByCode?.get(rawCodigo.toUpperCase())
      : undefined;

    const dateIso = parseFlexDateToIso(readCell(r, colFecha));
    const hora = formatNoVentaHora(readCell(r, colHora));
    const rawHoraGrafVal = Number(readCell(r, colHoraGraf));
    const horaGraf =
      Number.isFinite(rawHoraGrafVal) && rawHoraGrafVal >= 0 && rawHoraGrafVal <= 23 && String(readCell(r, colHoraGraf) ?? '').trim() !== ''
        ? Math.floor(rawHoraGrafVal)
        : Number(extractHoraGraf(hora)) || 12;

    records.push({
      id: `nv-imp-${baseTs}-${i}`,
      dateIso,
      fecha: toSalesDisplayDate(dateIso),
      hora,
      horaGraf,
      local: normalizeNoVentaLocal(rawLocal),
      vendedor: rawVendedor || 'General',
      codigo: rawCodigo,
      articulo: rawArticulo || dictHit?.name || '',
      sector: (rawSector || dictHit?.sector || 'GENERAL').toUpperCase(),
      razon: (rawRazon || 'SOLO CONSULTABA').toUpperCase(),
      createdBy: options.createdBy || 'Importación Excel',
      createdAt,
    });
  }

  return { records, skippedRows };
};
