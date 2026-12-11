import React, { useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';

export interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface CompactFilterBarProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  quickActions?: React.ReactNode;
  rightActions?: React.ReactNode;
  activeChips: ActiveFilterChip[];
  onClearAll: () => void;
  children: React.ReactNode; // Contenido del panel desplegable de filtros avanzados
  panelLabel?: string;
}

/**
 * Barra de filtros compacta de una sola fila con panel desplegable opcional
 * y chips removibles de filtros activos para no ocupar espacio visual innecesario.
 */
export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Buscar...',
  quickActions,
  rightActions,
  activeChips,
  onClearAll,
  children,
  panelLabel = 'Filtros',
}) => {
  const [expanded, setExpanded] = useState(false);
  const activeCount = activeChips.length;

  return (
    <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs">
      {/* Fila única compacta siempre visible */}
      <div className="p-2.5 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full pl-8 pr-7 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-[#FAF8F5] focus:bg-white focus:border-[#18231C] font-medium text-[#18231C]"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1.5 text-[#8C827A] hover:text-[#18231C] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Accesos rápidos de alta frecuencia (ej. Demorados / Bloqueados) */}
        {quickActions && <div className="flex flex-wrap items-center gap-1.5">{quickActions}</div>}

        {/* Botón desplegable de filtros avanzados */}
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={`px-2.5 py-1.5 rounded-xs border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
            expanded || activeCount > 0
              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
              : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{panelLabel}</span>
          {activeCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black tabular-nums">
              {activeCount}
            </span>
          )}
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {activeCount > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="px-2 py-1.5 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
            title="Limpiar todos los filtros activos"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Limpiar</span>
          </button>
        )}

        {/* Controles adicionales a la derecha (ej. Solo nombres, Excel) */}
        {rightActions && (
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">{rightActions}</div>
        )}
      </div>

      {/* Chips removibles de filtros activos (solo si hay filtros aplicados y panel plegado o abierto) */}
      {activeChips.length > 0 && (
        <div className="px-2.5 pb-2 flex flex-wrap items-center gap-1.5 border-t border-[#ECE5DC] pt-2 bg-[#FAF8F5]/70">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] mr-0.5">
            Activos:
          </span>
          {activeChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-[11px] font-semibold text-[#18231C]"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`Quitar filtro ${chip.label}`}
                className="text-[#8C827A] hover:text-rose-700 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Panel plegable de filtros precisos */}
      {expanded && (
        <div className="p-3 border-t border-[#DCD4C9] bg-[#FAF8F5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
