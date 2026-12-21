import { useCallback, useMemo, useState } from 'react';
import {
  applyColumnFiltersAndSort,
  ColumnFilterMap,
  ColumnSortState,
  ColumnUniqueValueOption,
  getColumnUniqueValues,
} from './salesBaseTableHelpers';
import type { ExcelColumnHeaderProps } from '../components/sales/ExcelColumnHeader';

export interface ExcelColumnDef<T> {
  key: string;
  label: string;
  getValue: (row: T) => string | number | null | undefined;
  isNumeric?: boolean;
  isDate?: boolean;
  align?: 'left' | 'right' | 'center';
}

export interface ExcelColumnRegistry<T> {
  getters: Record<string, (row: T) => string>;
  labels: Record<string, string>;
  aligns: Record<string, 'left' | 'right' | 'center'>;
  numericKeys: Set<string>;
  dateKeys: Set<string>;
}

export interface ExcelTableFilterState<T> {
  rows: T[];
  columnFilters: ColumnFilterMap;
  sortState: ColumnSortState;
  setSortState: (next: ColumnSortState) => void;
  applyFilter: (columnKey: string, selected: Set<string> | null) => void;
  clearColumnFilter: (columnKey: string) => void;
  clearAll: () => void;
  activeFilterEntries: Array<{ key: string; label: string; count: number }>;
  activeSortLabel: string | null;
  hasActiveFiltersOrSort: boolean;
  getUniqueValuesFor: (columnKey: string) => ColumnUniqueValueOption[];
  getHeaderProps: (
    columnKey: string,
    overrides?: Partial<
      Pick<ExcelColumnHeaderProps, 'label' | 'align' | 'isNumeric' | 'thClassName' | 'variant'>
    >
  ) => ExcelColumnHeaderProps;
}

/**
 * Pure helper to build getter maps and numeric/date sets from column definitions.
 * Decoupled from React so it can be unit tested directly.
 */
export function buildExcelColumnRegistry<T>(columns: ExcelColumnDef<T>[]): ExcelColumnRegistry<T> {
  const getters: Record<string, (row: T) => string> = {};
  const labels: Record<string, string> = {};
  const aligns: Record<string, 'left' | 'right' | 'center'> = {};
  const numericKeys = new Set<string>();
  const dateKeys = new Set<string>();

  for (const col of columns) {
    const rawGetter = col.getValue;
    getters[col.key] = (row: T) => {
      const val = rawGetter(row);
      if (val === null || val === undefined) return '';
      return String(val);
    };
    labels[col.key] = col.label;
    aligns[col.key] = col.align || (col.isNumeric ? 'right' : 'left');
    if (col.isNumeric) numericKeys.add(col.key);
    if (col.isDate) dateKeys.add(col.key);
  }

  return { getters, labels, aligns, numericKeys, dateKeys };
}

type NoInferRow<T> = [T][T extends unknown ? 0 : never];

/**
 * Reusable Excel-style AutoFilter + A→Z / Z→A / numeric / date sorting hook
 * matching the Base_General table UX.
 */
export function useExcelTableFilters<T>(
  sourceRows: T[],
  columnsOrRegistry: ExcelColumnDef<NoInferRow<T>>[] | ExcelColumnRegistry<NoInferRow<T>>,
  options?: {
    defaultSort?: ColumnSortState;
    variant?: 'light' | 'dark';
    defaultThClassName?: string;
  }
): ExcelTableFilterState<unknown extends T ? any : T> {
  const [columnFilters, setColumnFilters] = useState<ColumnFilterMap>({});
  const [sortState, setSortState] = useState<ColumnSortState>(options?.defaultSort ?? null);

  const registry = useMemo<ExcelColumnRegistry<T>>(
    () =>
      (Array.isArray(columnsOrRegistry)
        ? buildExcelColumnRegistry(columnsOrRegistry as ExcelColumnDef<T>[])
        : (columnsOrRegistry as ExcelColumnRegistry<T>)),
    [columnsOrRegistry]
  );

  const applyFilter = useCallback((columnKey: string, selected: Set<string> | null) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (!selected || selected.size === 0) {
        delete next[columnKey];
      } else {
        next[columnKey] = selected;
      }
      return next;
    });
  }, []);

  const clearColumnFilter = useCallback((columnKey: string) => {
    setColumnFilters((prev) => {
      if (!(columnKey in prev)) return prev;
      const next = { ...prev };
      delete next[columnKey];
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setColumnFilters({});
    setSortState(options?.defaultSort ?? null);
  }, [options?.defaultSort]);

  const rows = useMemo(
    () =>
      applyColumnFiltersAndSort(sourceRows, columnFilters, sortState, registry.getters, {
        numericKeys: registry.numericKeys,
        dateKeys: registry.dateKeys,
      }),
    [sourceRows, columnFilters, sortState, registry]
  );

  const getUniqueValuesFor = useCallback(
    (columnKey: string) =>
      getColumnUniqueValues(sourceRows, columnKey, columnFilters, registry.getters, {
        isNumeric: registry.numericKeys.has(columnKey),
      }),
    [sourceRows, columnFilters, registry]
  );

  const activeFilterEntries = useMemo(
    () =>
      (Object.entries(columnFilters) as Array<[string, Set<string> | undefined]>)
        .filter((entry): entry is [string, Set<string>] => Boolean(entry[1] && entry[1].size > 0))
        .map(([key, set]) => ({
          key,
          label: registry.labels[key] || key,
          count: set.size,
        })),
    [columnFilters, registry.labels]
  );

  const activeSortLabel = useMemo(() => {
    if (!sortState) return null;
    const lbl = registry.labels[sortState.key] || sortState.key;
    const isNum = registry.numericKeys.has(sortState.key);
    const dirLabel = isNum
      ? sortState.direction === 'asc'
        ? 'Menor → Mayor'
        : 'Mayor → Menor'
      : sortState.direction === 'asc'
        ? 'A → Z'
        : 'Z → A';
    return `${lbl} (${dirLabel})`;
  }, [sortState, registry.labels, registry.numericKeys]);

  const hasActiveFiltersOrSort =
    activeFilterEntries.length > 0 ||
    (sortState !== null &&
      (options?.defaultSort?.key !== sortState.key ||
        options?.defaultSort?.direction !== sortState.direction));

  const getHeaderProps = useCallback(
    (
      columnKey: string,
      overrides?: Partial<
        Pick<ExcelColumnHeaderProps, 'label' | 'align' | 'isNumeric' | 'thClassName' | 'variant'>
      >
    ): ExcelColumnHeaderProps => ({
      columnKey,
      label: overrides?.label ?? registry.labels[columnKey] ?? columnKey,
      align: overrides?.align ?? registry.aligns[columnKey] ?? 'left',
      isNumeric: overrides?.isNumeric ?? registry.numericKeys.has(columnKey),
      variant: overrides?.variant ?? options?.variant ?? 'light',
      thClassName: overrides?.thClassName ?? options?.defaultThClassName ?? 'py-2.5 px-2.5',
      activeSelectedValues: columnFilters[columnKey],
      sortState,
      getUniqueValues: () => getUniqueValuesFor(columnKey),
      onApplyFilter: applyFilter,
      onChangeSort: setSortState,
    }),
    [
      registry,
      options?.variant,
      options?.defaultThClassName,
      columnFilters,
      sortState,
      getUniqueValuesFor,
      applyFilter,
    ]
  );

  return {
    rows,
    columnFilters,
    sortState,
    setSortState,
    applyFilter,
    clearColumnFilter,
    clearAll,
    activeFilterEntries,
    activeSortLabel,
    hasActiveFiltersOrSort,
    getUniqueValuesFor,
    getHeaderProps,
  };
}
