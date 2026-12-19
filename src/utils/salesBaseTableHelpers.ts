import {
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
} from '../types';
import {
  extractHoraGraf,
  formatSalesDia,
  formatSalesMesAnio,
  formatSalesMesAnioPago,
  normalizeNoVentaLocal,
  normalizeSalesLocal,
  parseArgentineNumber,
  parseFlexDateToIso,
  toSalesDisplayDate,
} from './salesHelpers';

export const EMPTY_FILTER_TOKEN = '__EMPTY__';
export const EMPTY_FILTER_LABEL = '(Vacío)';

export type ColumnFilterMap = Record<string, Set<string>>;
export type ColumnSortState = { key: string; direction: 'asc' | 'desc' } | null;

export interface ColumnUniqueValueOption {
  value: string;
  label: string;
  count: number;
}

export const normalizeFilterValue = (raw: unknown): string => {
  if (raw === null || raw === undefined) return EMPTY_FILTER_TOKEN;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-') return EMPTY_FILTER_TOKEN;
  return trimmed;
};

/**
 * Calcula los valores únicos disponibles para la columna `columnKey`
 * aplicando todos los demás filtros activos (estilo Excel AutoFilter).
 */
export const getColumnUniqueValues = <T>(
  rows: T[],
  columnKey: string,
  activeFilters: ColumnFilterMap,
  getters: Record<string, (row: T) => string>,
  options?: { isNumeric?: boolean }
): ColumnUniqueValueOption[] => {
  const targetGetter = getters[columnKey];
  if (!targetGetter) return [];

  const otherEntries = Object.entries(activeFilters).filter(
    ([key, set]) => key !== columnKey && set && set.size > 0
  );

  const counts = new Map<string, number>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let matchesOthers = true;
    for (let j = 0; j < otherEntries.length; j++) {
      const [otherKey, allowed] = otherEntries[j];
      const otherGetter = getters[otherKey];
      if (!otherGetter) continue;
      const val = normalizeFilterValue(otherGetter(row));
      if (!allowed.has(val)) {
        matchesOthers = false;
        break;
      }
    }
    if (!matchesOthers) continue;

    const val = normalizeFilterValue(targetGetter(row));
    counts.set(val, (counts.get(val) || 0) + 1);
  }

  const list: ColumnUniqueValueOption[] = [];
  counts.forEach((count, value) => {
    list.push({
      value,
      label: value === EMPTY_FILTER_TOKEN ? EMPTY_FILTER_LABEL : value,
      count,
    });
  });

  list.sort((a, b) => {
    if (a.value === EMPTY_FILTER_TOKEN) return 1;
    if (b.value === EMPTY_FILTER_TOKEN) return -1;
    if (options?.isNumeric) {
      const na = parseArgentineNumber(a.value);
      const nb = parseArgentineNumber(b.value);
      if (na !== nb) return na - nb;
    }
    return a.label.localeCompare(b.label, 'es', { numeric: true, sensitivity: 'base' });
  });

  return list;
};

const parseComparableDate = (raw: string): number | null => {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return Date.UTC(y, mo - 1, d);
};

export const applyColumnFiltersAndSort = <T>(
  rows: T[],
  activeFilters: ColumnFilterMap,
  sortState: ColumnSortState,
  getters: Record<string, (row: T) => string>,
  options?: {
    numericKeys?: Set<string>;
    dateKeys?: Set<string>;
  }
): T[] => {
  const filterEntries = Object.entries(activeFilters).filter(
    ([, set]) => set && set.size > 0
  );

  let result = rows;
  if (filterEntries.length > 0) {
    result = rows.filter((row) => {
      for (let i = 0; i < filterEntries.length; i++) {
        const [key, allowed] = filterEntries[i];
        const getter = getters[key];
        if (!getter) continue;
        const val = normalizeFilterValue(getter(row));
        if (!allowed.has(val)) return false;
      }
      return true;
    });
  } else if (sortState) {
    result = [...rows];
  }

  if (sortState && getters[sortState.key]) {
    const getter = getters[sortState.key];
    const dir = sortState.direction === 'asc' ? 1 : -1;
    const isNum = Boolean(options?.numericKeys?.has(sortState.key));
    const isDate = Boolean(options?.dateKeys?.has(sortState.key));

    result = [...result].sort((a, b) => {
      const va = normalizeFilterValue(getter(a));
      const vb = normalizeFilterValue(getter(b));
      if (va === vb) return 0;
      if (va === EMPTY_FILTER_TOKEN) return 1;
      if (vb === EMPTY_FILTER_TOKEN) return -1;

      if (isDate) {
        const da = parseComparableDate(va);
        const db = parseComparableDate(vb);
        if (da !== null && db !== null && da !== db) return (da - db) * dir;
      }
      if (isNum) {
        const na = parseArgentineNumber(va);
        const nb = parseArgentineNumber(vb);
        if (na !== nb) return (na - nb) * dir;
      }
      return va.localeCompare(vb, 'es', { numeric: true, sensitivity: 'base' }) * dir;
    });
  }

  return result;
};

export type EditableGeneralField =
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
  | 'tipoEmpresa'
  | 'fechaPago'
  | 'total'
  | 'hora'
  | 'horaGraf';

const PAYMENT_FIELDS = new Set<EditableGeneralField>([
  'efectivo',
  'debito',
  'credito',
  'mercadoPago',
  'modo',
  'cuentaCorriente',
  'cheque',
]);

const round2 = (n: number): number => Math.round(n * 100) / 100;

export const applyBaseGeneralCellEdit = (
  row: SalesGeneralRow,
  field: EditableGeneralField,
  rawInput: string
): SalesGeneralRow => {
  const trimmed = String(rawInput ?? '').trim();
  const next: SalesGeneralRow = { ...row };

  switch (field) {
    case 'fecha': {
      if (!trimmed) return next;
      const dateIso = parseFlexDateToIso(trimmed, row.dateIso);
      next.dateIso = dateIso;
      next.fecha = toSalesDisplayDate(dateIso);
      next.mesAnio = formatSalesMesAnio(dateIso);
      next.dia = formatSalesDia(dateIso);
      return next;
    }
    case 'fechaPago': {
      if (!trimmed || trimmed === '-') {
        next.paymentDateIso = undefined;
        next.fechaPago = '';
        next.mesAnioPago = '';
        return next;
      }
      const payIso = parseFlexDateToIso(trimmed, '');
      if (!payIso) return next;
      next.paymentDateIso = payIso;
      next.fechaPago = toSalesDisplayDate(payIso);
      next.mesAnioPago = formatSalesMesAnioPago(payIso);
      return next;
    }
    case 'local': {
      next.local = normalizeSalesLocal(trimmed || row.local);
      return next;
    }
    case 'tipoCliente': {
      next.tipoCliente = trimmed.toLowerCase().includes('empresa') ? 'Empresa' : 'Salón';
      return next;
    }
    case 'tipoEmpresa': {
      next.tipoEmpresa = trimmed.toUpperCase() as SalesGeneralRow['tipoEmpresa'];
      return next;
    }
    case 'hora': {
      next.hora = trimmed === '-' ? '' : trimmed;
      next.horaGraf = extractHoraGraf(next.hora);
      return next;
    }
    case 'horaGraf': {
      next.horaGraf = trimmed === '-' ? '' : trimmed;
      return next;
    }
    case 'cantidad': {
      next.cantidad = parseArgentineNumber(trimmed);
      return next;
    }
    case 'precioUnitario': {
      next.precioUnitario = round2(parseArgentineNumber(trimmed));
      return next;
    }
    case 'total': {
      next.total = round2(parseArgentineNumber(trimmed));
      return next;
    }
    case 'efectivo':
    case 'debito':
    case 'credito':
    case 'mercadoPago':
    case 'modo':
    case 'cuentaCorriente':
    case 'cheque': {
      next[field] = round2(parseArgentineNumber(trimmed));
      if (PAYMENT_FIELDS.has(field)) {
        next.total = round2(
          next.efectivo +
            next.debito +
            next.credito +
            next.mercadoPago +
            next.modo +
            next.cuentaCorriente +
            next.cheque
        );
      }
      return next;
    }
    case 'vendedor':
      next.vendedor = trimmed || 'General';
      return next;
    case 'cliente':
      next.cliente = trimmed || 'Consumidor Final';
      return next;
    case 'factura':
      next.factura = trimmed;
      return next;
    case 'codigo':
      next.codigo = trimmed;
      return next;
    case 'detalle':
      next.detalle = trimmed;
      return next;
    default:
      return next;
  }
};

export type EditableNoVentaField =
  | 'fecha'
  | 'hora'
  | 'horaGraf'
  | 'local'
  | 'vendedor'
  | 'codigo'
  | 'articulo'
  | 'sector'
  | 'razon';

export const applyBaseNoVentaCellEdit = (
  record: SalesNoVentaRecord,
  field: EditableNoVentaField,
  rawInput: string,
  productDictByCode?: Map<string, SalesBaseProductoItem>
): SalesNoVentaRecord => {
  const trimmed = String(rawInput ?? '').trim();
  const next: SalesNoVentaRecord = { ...record };

  switch (field) {
    case 'fecha': {
      if (!trimmed) return next;
      const dateIso = parseFlexDateToIso(trimmed, record.dateIso);
      next.dateIso = dateIso;
      next.fecha = toSalesDisplayDate(dateIso);
      return next;
    }
    case 'hora': {
      next.hora = trimmed;
      const hourStr = extractHoraGraf(trimmed);
      if (hourStr !== '') {
        next.horaGraf = Number(hourStr) || 0;
      }
      return next;
    }
    case 'horaGraf': {
      const parsed = parseInt(trimmed, 10);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 23) {
        next.horaGraf = parsed;
      }
      return next;
    }
    case 'local': {
      next.local = normalizeNoVentaLocal(trimmed || record.local);
      return next;
    }
    case 'vendedor': {
      next.vendedor = trimmed || record.vendedor;
      return next;
    }
    case 'codigo': {
      next.codigo = trimmed === '-' ? '' : trimmed;
      if (next.codigo && productDictByCode) {
        const hit = productDictByCode.get(next.codigo.toUpperCase());
        if (hit) {
          if (!next.articulo || next.articulo === '-' || next.articulo === 'No encontrado') {
            next.articulo = hit.name;
          }
          if (!next.sector || next.sector === 'GENERAL') {
            next.sector = hit.sector;
          }
        }
      }
      return next;
    }
    case 'articulo': {
      next.articulo = trimmed === '-' ? '' : trimmed;
      return next;
    }
    case 'sector': {
      next.sector = (trimmed || record.sector || 'GENERAL').toUpperCase();
      return next;
    }
    case 'razon': {
      next.razon = trimmed || record.razon;
      return next;
    }
    default:
      return next;
  }
};

export type EditableProductoField = 'code' | 'name' | 'sector' | 'price' | 'corpPrice';

export const applyBaseProductoCellEdit = (
  item: SalesBaseProductoItem,
  field: EditableProductoField,
  rawInput: string,
  now: Date = new Date()
): SalesBaseProductoItem => {
  const trimmed = String(rawInput ?? '').trim();
  const next: SalesBaseProductoItem = {
    ...item,
    updatedAt: now.toISOString(),
  };

  switch (field) {
    case 'code':
      if (trimmed) next.code = trimmed;
      return next;
    case 'name':
      if (trimmed) next.name = trimmed;
      return next;
    case 'sector':
      next.sector = (trimmed || item.sector || 'GENERAL').toUpperCase();
      return next;
    case 'price': {
      if (!trimmed || trimmed === '-') {
        delete next.price;
      } else {
        const n = round2(parseArgentineNumber(trimmed));
        if (n > 0) next.price = n;
        else delete next.price;
      }
      return next;
    }
    case 'corpPrice': {
      if (!trimmed || trimmed === '-') {
        delete next.corpPrice;
      } else {
        const n = round2(parseArgentineNumber(trimmed));
        if (n > 0) next.corpPrice = n;
        else delete next.corpPrice;
      }
      return next;
    }
    default:
      return next;
  }
};

export interface BatchRowDeletionPlan {
  batchesToUpdate: SalesBatchRecord[];
  batchIdsToDelete: string[];
  deletedRowCount: number;
}

/**
 * Calcula qué lotes deben actualizarse (conservando filas no seleccionadas) y cuáles
 * deben eliminarse por completo al borrar un conjunto de filas seleccionadas en Base_General.
 */
export const planBatchUpdatesForRowDeletion = (
  batches: SalesBatchRecord[],
  selectedRowIds: Set<string>,
  now: Date = new Date()
): BatchRowDeletionPlan => {
  const batchesToUpdate: SalesBatchRecord[] = [];
  const batchIdsToDelete: string[] = [];
  let deletedRowCount = 0;

  if (selectedRowIds.size === 0) {
    return { batchesToUpdate, batchIdsToDelete, deletedRowCount };
  }

  const updatedAt = now.toISOString();
  batches.forEach((b) => {
    const rows = Array.isArray(b.rows) ? b.rows : [];
    const remaining = rows.filter((r) => !selectedRowIds.has(r.id));
    const removedHere = rows.length - remaining.length;
    if (removedHere === 0) return;

    deletedRowCount += removedHere;
    if (remaining.length === 0) {
      batchIdsToDelete.push(b.id);
    } else {
      batchesToUpdate.push({
        ...b,
        rows: remaining,
        updatedAt,
      });
    }
  });

  return { batchesToUpdate, batchIdsToDelete, deletedRowCount };
};
