import React from 'react';
import { Filter, X } from 'lucide-react';
import type { ExcelTableFilterState } from '../../utils/useExcelTableFilters';

interface ExcelTableFilterBarProps<T> {
  table: ExcelTableFilterState<T>;
  totalCount: number;
  className?: string;
}

export function ExcelTableFilterBar<T>({
  table,
  totalCount,
  className = '',
}: ExcelTableFilterBarProps<T>) {
  if (!table.hasActiveFiltersOrSort) return null;

  return (
    <div
      className={`px-3 py-2 bg-amber-50/90 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px] ${className}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 font-black uppercase text-[10px] text-[#18231C]">
          <Filter className="w-3 h-3 text-[#B9522F]" />
          <span>
            Mostrando {table.rows.length.toLocaleString('es-AR')} de{' '}
            {totalCount.toLocaleString('es-AR')}
          </span>
        </span>

        {table.activeSortLabel && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-bold">
            <span>Orden: {table.activeSortLabel}</span>
            <button
              type="button"
              onClick={() => table.setSortState(null)}
              aria-label="Quitar orden"
              className="hover:text-white cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        )}

        {table.activeFilterEntries.map((entry) => (
          <span
            key={entry.key}
            className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-amber-400 text-[#18231C] rounded-xs text-[10px] font-bold"
          >
            <span>
              {entry.label}: {entry.count}
            </span>
            <button
              type="button"
              onClick={() => table.clearColumnFilter(entry.key)}
              aria-label={`Quitar filtro de ${entry.label}`}
              className="text-[#6F6860] hover:text-rose-700 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        ))}
      </div>

      <button
        type="button"
        onClick={table.clearAll}
        className="px-2 py-0.5 bg-white hover:bg-rose-50 border border-amber-300 hover:border-rose-300 text-[#18231C] hover:text-rose-800 rounded-xs text-[10px] font-black uppercase cursor-pointer"
      >
        Limpiar filtros
      </button>
    </div>
  );
}
