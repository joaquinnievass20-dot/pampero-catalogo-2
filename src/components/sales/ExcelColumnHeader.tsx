import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  Filter,
  Search,
  X,
} from 'lucide-react';
import {
  ColumnSortState,
  ColumnUniqueValueOption,
} from '../../utils/salesBaseTableHelpers';

export interface ExcelColumnHeaderProps {
  columnKey: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  isNumeric?: boolean;
  variant?: 'light' | 'dark';
  thClassName?: string;
  activeSelectedValues?: Set<string>;
  sortState: ColumnSortState;
  getUniqueValues: () => ColumnUniqueValueOption[];
  onApplyFilter: (columnKey: string, selected: Set<string> | null) => void;
  onChangeSort: (next: ColumnSortState) => void;
}

const MAX_RENDERED_OPTIONS = 250;

export type ExcelColumnFilterButtonProps = Omit<ExcelColumnHeaderProps, 'thClassName'>;

export const ExcelColumnFilterButton: React.FC<ExcelColumnFilterButtonProps> = ({
  columnKey,
  label,
  align = 'left',
  isNumeric = false,
  variant = 'light',
  activeSelectedValues,
  sortState,
  getUniqueValues,
  onApplyFilter,
  onChangeSort,
}) => {
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [draftSelected, setDraftSelected] = useState<Set<string>>(new Set());
  const [hasUserEditedDraft, setHasUserEditedDraft] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const isFiltered = Boolean(activeSelectedValues && activeSelectedValues.size > 0);
  const isSortedAsc = sortState?.key === columnKey && sortState.direction === 'asc';
  const isSortedDesc = sortState?.key === columnKey && sortState.direction === 'desc';

  const allOptions = useMemo(
    () => (open ? getUniqueValues() : []),
    [open, getUniqueValues]
  );

  useEffect(() => {
    if (!open || hasUserEditedDraft) return;
    if (activeSelectedValues && activeSelectedValues.size > 0) {
      setDraftSelected(new Set(activeSelectedValues));
    } else {
      setDraftSelected(new Set(allOptions.map((o) => o.value)));
    }
  }, [open, hasUserEditedDraft, allOptions, activeSelectedValues]);

  const openDropdown = () => {
    const opts = getUniqueValues();
    setSearchTerm('');
    setHasUserEditedDraft(false);

    if (activeSelectedValues && activeSelectedValues.size > 0) {
      setDraftSelected(new Set(activeSelectedValues));
    } else {
      setDraftSelected(new Set(opts.map((o) => o.value)));
    }

    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const popoverWidth = 272;
      const popoverEstHeight = 365;
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;

      let left = align === 'right' ? rect.right - popoverWidth : rect.left;
      if (left + popoverWidth > viewportW - 12) {
        left = Math.max(12, viewportW - popoverWidth - 12);
      }
      if (left < 12) left = 12;

      let top = rect.bottom + 4;
      if (top + popoverEstHeight > viewportH - 12 && rect.top > popoverEstHeight) {
        top = Math.max(12, rect.top - popoverEstHeight - 4);
      }

      setPopoverPos({ top, left });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleScrollOrResize = (e: Event) => {
      if (popoverRef.current && popoverRef.current.contains(e.target as Node)) return;
      setOpen(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  const matchingOptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((o) => o.label.toLowerCase().includes(q));
  }, [allOptions, searchTerm]);

  const renderedOptions = useMemo(
    () => matchingOptions.slice(0, MAX_RENDERED_OPTIONS),
    [matchingOptions]
  );

  const allMatchingSelected = useMemo(() => {
    if (matchingOptions.length === 0) return false;
    return matchingOptions.every((o) => draftSelected.has(o.value));
  }, [matchingOptions, draftSelected]);

  const handleToggleAllMatching = () => {
    setHasUserEditedDraft(true);
    setDraftSelected((prev) => {
      const next = new Set(prev);
      if (allMatchingSelected) {
        matchingOptions.forEach((o) => next.delete(o.value));
      } else {
        matchingOptions.forEach((o) => next.add(o.value));
      }
      return next;
    });
  };

  const handleToggleValue = (val: string) => {
    setHasUserEditedDraft(true);
    setDraftSelected((prev) => {
      const next = new Set(prev);
      if (next.has(val)) next.delete(val);
      else next.add(val);
      return next;
    });
  };

  const handleApply = () => {
    if (draftSelected.size === 0 || draftSelected.size >= allOptions.length) {
      onApplyFilter(columnKey, null);
    } else {
      onApplyFilter(columnKey, new Set(draftSelected));
    }
    setOpen(false);
  };

  const handleClear = () => {
    onApplyFilter(columnKey, null);
    setOpen(false);
  };

  return (
    <>
      {(isSortedAsc || isSortedDesc) && (
        <span
          className={`text-[9px] font-black ${
            variant === 'dark' ? 'text-[#FDB813]' : 'text-[#B9522F]'
          }`}
          title={isSortedAsc ? 'Orden ascendente' : 'Orden descendente'}
        >
          {isSortedAsc ? '↑' : '↓'}
        </span>
      )}
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else openDropdown();
        }}
        aria-label={`Filtrar columna ${label}`}
        aria-expanded={open}
        title={
          isFiltered
            ? `Filtro activo en ${label} (${activeSelectedValues?.size})`
            : `Filtrar u ordenar ${label}`
        }
        className={`p-0.5 rounded-xs border transition-colors cursor-pointer shrink-0 ${
          isFiltered
            ? 'bg-[#FDB813] border-[#18231C] text-[#18231C]'
            : open
              ? 'bg-[#18231C] border-[#FDB813] text-[#FDB813]'
              : variant === 'dark'
                ? 'bg-white/10 border-white/25 text-white/80 hover:border-[#FDB813] hover:text-[#FDB813]'
                : 'bg-white/70 border-[#D4CFC3] text-[#6F6860] hover:border-[#18231C] hover:text-[#18231C]'
        }`}
      >
        <Filter className="w-2.5 h-2.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: popoverPos.top, left: popoverPos.left, width: 272 }}
            className="fixed z-[160] bg-white border border-[#18231C]/35 rounded-sm shadow-2xl text-left font-sans normal-case tracking-normal text-[#18231C] overflow-hidden"
            role="dialog"
            aria-label={`Filtro de columna ${label}`}
          >
            {/* Header */}
            <div className="px-3 py-2 bg-[#18231C] text-white flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] truncate">
                Filtro · {label}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-0.5 text-[#D4CFC3] hover:text-white cursor-pointer"
                aria-label="Cerrar filtro"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Sort controls */}
            <div className="p-2 border-b border-[#ECE5DC] grid grid-cols-2 gap-1.5 bg-[#FAF8F5]">
              <button
                type="button"
                onClick={() => {
                  onChangeSort(isSortedAsc ? null : { key: columnKey, direction: 'asc' });
                  setOpen(false);
                }}
                className={`px-2 py-1 rounded-xs border text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  isSortedAsc
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-amber-50'
                }`}
              >
                <ArrowUpAZ className="w-3 h-3" />
                <span>{isNumeric ? 'Menor → Mayor' : 'Ordenar A → Z'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeSort(isSortedDesc ? null : { key: columnKey, direction: 'desc' });
                  setOpen(false);
                }}
                className={`px-2 py-1 rounded-xs border text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  isSortedDesc
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-amber-50'
                }`}
              >
                <ArrowDownAZ className="w-3 h-3" />
                <span>{isNumeric ? 'Mayor → Menor' : 'Ordenar Z → A'}</span>
              </button>
            </div>

            {/* Search box */}
            <div className="p-2 border-b border-[#ECE5DC] space-y-1.5">
              <div className="relative">
                <Search className="w-3 h-3 text-[#6F6860] absolute left-2 top-2" />
                <input
                  type="text"
                  autoFocus
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar valor..."
                  className="w-full pl-6 pr-2 py-1 text-[11px] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <button
                  type="button"
                  onClick={handleToggleAllMatching}
                  className="font-bold text-[#18231C] hover:underline cursor-pointer"
                >
                  {allMatchingSelected ? 'Deseleccionar todo' : 'Seleccionar todo'}
                </button>
                <span className="text-[#6F6860] tabular-nums">
                  {draftSelected.size}/{allOptions.length}
                </span>
              </div>
            </div>

            {/* Values list */}
            <div className="max-h-52 overflow-y-auto divide-y divide-[#F3EFE6]">
              {renderedOptions.map((opt) => {
                const checked = draftSelected.has(opt.value);
                return (
                  <label
                    key={opt.value}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] hover:bg-amber-50/60 cursor-pointer select-none"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleValue(opt.value)}
                        className="accent-[#18231C] shrink-0 cursor-pointer"
                      />
                      <span
                        className={`truncate ${
                          opt.label === '(Vacío)' ? 'italic text-[#6F6860]' : 'text-[#18231C]'
                        }`}
                        title={opt.label}
                      >
                        {opt.label}
                      </span>
                    </span>
                    <span className="text-[10px] font-bold text-[#6F6860] tabular-nums shrink-0">
                      {opt.count}
                    </span>
                  </label>
                );
              })}

              {matchingOptions.length === 0 && (
                <div className="py-5 text-center text-[11px] text-[#6F6860]">
                  Sin coincidencias.
                </div>
              )}

              {matchingOptions.length > MAX_RENDERED_OPTIONS && (
                <div className="px-2.5 py-1.5 bg-amber-50 text-[10px] text-amber-900 font-semibold">
                  Mostrando primeros {MAX_RENDERED_OPTIONS} de {matchingOptions.length}. Usá el buscador para acotar.
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-2.5 py-2 bg-[#FAF8F5] border-t border-[#ECE5DC] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleClear}
                className="px-2.5 py-1 text-[10px] font-bold uppercase text-[#6F6860] hover:text-red-700 border border-[#DCD4C9] bg-white rounded-xs cursor-pointer"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="px-3 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Aplicar</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const ExcelColumnHeader: React.FC<ExcelColumnHeaderProps> = ({
  thClassName = 'py-2 px-2',
  align = 'left',
  label,
  ...rest
}) => {
  return (
    <th
      className={`${thClassName} ${
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
      }`}
    >
      <div
        className={`inline-flex items-center gap-1 select-none ${
          align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'
        }`}
      >
        <span className="truncate">{label}</span>
        <ExcelColumnFilterButton label={label} align={align} {...rest} />
      </div>
    </th>
  );
};

