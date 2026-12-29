import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PriceListColumnKey,
  PriceListItem,
  PricingModuleConfig,
} from '../../types';
import { DEFAULT_SECTOR_RULES, formatArs } from '../../utils/pricingEngine';
import {
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForItem,
  SYNCABLE_PRICE_COLUMNS,
} from '../../utils/pricingSyncColumn';
import { resolvePriceColumnLabel } from '../../utils/priceListInlineHelpers';
import {
  DEFAULT_MAX_QUICK_HISTORY,
  pushQuickPriceHistory,
  QUICK_PRICE_HISTORY_STORAGE_KEY,
  QuickPriceHistoryEntry,
  removeQuickPriceHistoryItem,
  searchQuickPriceItems,
} from '../../utils/quickPriceLookup';
import {
  Check,
  Clock,
  Copy,
  Edit3,
  History,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';

interface QuickPriceLookupPanelProps {
  priceItems: PriceListItem[];
  config: PricingModuleConfig;
  hiddenSectorsSet: Set<string>;
  canSeeCosts: boolean;
  canEditPrices: boolean;
  isColVisible: (colKey: PriceListColumnKey) => boolean;
  onEditItem?: (item: PriceListItem) => void;
}

function loadSessionHistory(): QuickPriceHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(QUICK_PRICE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const QuickPriceLookupPanel: React.FC<QuickPriceLookupPanelProps> = ({
  priceItems,
  config,
  hiddenSectorsSet,
  canSeeCosts,
  canEditPrices,
  isColVisible,
  onEditItem,
}) => {
  const [query, setQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recentHistory, setRecentHistory] = useState<QuickPriceHistoryEntry[]>(loadSessionHistory);
  const inputRef = useRef<HTMLInputElement>(null);

  const appearance = config.appearance;
  const globalSyncPriceColumn = resolveSyncPriceColumn(config);
  const getItemSyncedColAndLabel = (item?: Pick<PriceListItem, 'sector'> | null) => {
    const col = item ? resolveSyncPriceColumnForItem(item, config) : globalSyncPriceColumn;
    const meta = getSyncPriceColumnMeta(col);
    const label = resolvePriceColumnLabel(col, meta.label, config.columnLabels, col);
    return { col, meta, label };
  };

  useEffect(() => {
    try {
      sessionStorage.setItem(QUICK_PRICE_HISTORY_STORAGE_KEY, JSON.stringify(recentHistory));
    } catch {}
  }, [recentHistory]);

  const itemById = useMemo(() => {
    const map = new Map<string, PriceListItem>();
    priceItems.forEach((it) => map.set(it.id, it));
    return map;
  }, [priceItems]);

  const activeItemsCount = useMemo(
    () =>
      priceItems.filter(
        (it) => !it.hidden && !hiddenSectorsSet.has(it.sector)
      ).length,
    [priceItems, hiddenSectorsSet]
  );

  const suggestions = useMemo(
    () =>
      searchQuickPriceItems(priceItems, query, {
        hiddenSectors: hiddenSectorsSet,
        includeHiddenItems: false,
        limit: 12,
      }),
    [priceItems, query, hiddenSectorsSet]
  );

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query]);

  const selectedItem = useMemo(() => {
    if (selectedItemId && itemById.has(selectedItemId)) {
      return itemById.get(selectedItemId) || null;
    }
    return null;
  }, [selectedItemId, itemById]);

  const getSectorLabel = (sectorKey: string) =>
    config.sectorRules?.[sectorKey]?.shortLabel ||
    DEFAULT_SECTOR_RULES[sectorKey]?.shortLabel ||
    sectorKey;

  const handleSelectItem = (item: PriceListItem, clearSearch = false) => {
    setSelectedItemId(item.id);
    setRecentHistory((prev) =>
      pushQuickPriceHistory(prev, item, DEFAULT_MAX_QUICK_HISTORY)
    );
    if (clearSearch) {
      setQuery('');
    }
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = suggestions[highlightedIdx] || suggestions[0];
      if (target) handleSelectItem(target, true);
    } else if (e.key === 'Escape') {
      setQuery('');
    }
  };

  const handleCopyPrice = async (item: PriceListItem) => {
    const { col, label } = getItemSyncedColAndLabel(item);
    const syncedPrice = getSyncedItemPrice(item, col);
    const text = `${item.code} - ${item.name} · ${label}: ${formatArs(syncedPrice)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {}
  };

  const handleRemoveHistoryItem = (itemId: string) => {
    setRecentHistory((prev) => removeQuickPriceHistoryItem(prev, itemId));
  };

  const handleClearHistory = () => {
    setRecentHistory([]);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Columna Izquierda: Buscador Rápido + Cuadrito de Precio */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div
          style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
          className="p-4 sm:p-5 rounded-xs border shadow-2xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                <Search className="w-4 h-4 text-[#B9522F]" />
                <span>Buscador Rápido de Precios</span>
              </h3>
              <p className="text-xs text-[#6F6860] mt-0.5">
                Escribí el código o nombre del artículo para ver su precio al instante. Cada consulta se guarda a la derecha para repetirla rápido.
              </p>
            </div>
            <span className="text-[11px] font-mono font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2 py-0.5 rounded-xs">
              {activeItemsCount} artículos activos
            </span>
          </div>

          <div className="relative">
            <label htmlFor="quick-price-search-input" className="sr-only">
              Buscar artículo por código o nombre
            </label>
            <Search className="w-5 h-5 absolute left-3.5 top-3.5 text-[#6F6860]" />
            <input
              ref={inputRef}
              id="quick-price-search-input"
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ingresá código o artículo (ej: 1001, bombacha, camisa, botín)..."
              className="w-full pl-11 pr-10 py-3 bg-[#FAF8F5] border-2 border-[#18231C] rounded-xs text-sm font-semibold text-[#18231C] placeholder:text-[#8C827A] focus:bg-white outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Limpiar búsqueda"
                className="absolute right-3 top-3 p-1 text-[#6F6860] hover:text-[#18231C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Resultados instantáneos */}
          {query.trim().length > 0 && (
            <div className="border border-[#DCD4C9] rounded-xs bg-white divide-y divide-[#ECE5DC] max-h-80 overflow-y-auto shadow-xs">
              {suggestions.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#6F6860]">
                  No se encontraron artículos para <strong className="text-[#18231C]">“{query}”</strong>. Probá con otro código o palabra.
                </div>
              ) : (
                suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIdx;
                  const { col: itemSyncCol, label: itemSyncLabel } = getItemSyncedColAndLabel(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectItem(item, true)}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isHighlighted ? 'bg-amber-50' : 'hover:bg-[#FAF8F5]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 bg-[#18231C] text-[#FDB813] font-mono text-[10px] font-black rounded-xs shrink-0">
                            {item.code}
                          </span>
                          <span className="font-bold text-xs text-[#18231C] truncate">
                            {item.name}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#6F6860] mt-0.5 flex items-center gap-2">
                          <span>{getSectorLabel(item.sector)}</span>
                          {item.supplierName && <span>· {item.supplierName}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-black text-sm text-emerald-950 tabular-nums block">
                          {formatArs(getSyncedItemPrice(item, itemSyncCol))}
                        </span>
                        <span className="text-[9px] uppercase font-black text-emerald-800">
                          {itemSyncLabel}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Cuadrito de Precio del Artículo Consultado */}
        {selectedItem ? (
          <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-sm overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 bg-[#FDB813] text-[#18231C] font-mono font-black text-xs rounded-xs shrink-0">
                  {selectedItem.code}
                </span>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCD4C9] truncate">
                  {getSectorLabel(selectedItem.sector)}
                  {selectedItem.supplierName ? ` · ${selectedItem.supplierName}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopyPrice(selectedItem)}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === selectedItem.id ? (
                    <>
                      <Check className="w-3 h-3 text-[#FDB813]" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-[#FDB813]" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
                {canEditPrices && onEditItem && (
                  <button
                    type="button"
                    onClick={() => onEditItem(selectedItem)}
                    className="px-2.5 py-1 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Editar</span>
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                  Artículo
                </span>
                <h4 className="text-lg sm:text-xl font-black text-[#18231C] leading-snug mt-0.5">
                  {selectedItem.name}
                </h4>
              </div>

              {/* Cuadritos de precios (la columna sincronizada de la lista del artículo aparece destacada) */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-2.5">
                {(() => {
                  const selectedSyncCol = resolveSyncPriceColumnForItem(selectedItem, config);
                  return [
                    ...SYNCABLE_PRICE_COLUMNS.filter((c) => c.key === selectedSyncCol),
                    ...SYNCABLE_PRICE_COLUMNS.filter((c) => c.key !== selectedSyncCol),
                  ].map((col) => {
                    const isSynced = col.key === selectedSyncCol;
                    const val = getSyncedItemPrice(selectedItem, col.key);
                    if (!isColVisible(col.key)) return null;
                    if (!isSynced && val <= 0) return null;
                    return (
                      <div
                        key={col.key}
                        className={
                          isSynced
                            ? 'p-3.5 bg-[#FAF8F5] border-2 border-[#FDB813] rounded-xs'
                            : 'p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs'
                        }
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`text-[10px] font-black uppercase tracking-wider block ${
                              isSynced ? 'text-[#18231C]' : 'text-[#6F6860]'
                            }`}
                          >
                            {resolvePriceColumnLabel(
                              col.key,
                              col.label,
                              config.columnLabels,
                              selectedSyncCol
                            )}
                          </span>
                          {isSynced && (
                            <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C]">
                              Catálogo
                            </span>
                          )}
                        </div>
                        <span
                          className={`${
                            isSynced ? 'text-2xl text-emerald-950' : 'text-lg text-[#18231C]'
                          } font-mono font-black tabular-nums block mt-0.5`}
                        >
                          {formatArs(val)}
                        </span>
                      </div>
                    );
                  });
                })()}

                {canSeeCosts && isColVisible('costo') && Number(selectedItem.costo) > 0 && (
                  <div className="p-3.5 bg-neutral-900 text-white border border-neutral-800 rounded-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#FDB813] block">
                      Costo
                    </span>
                    <span className="text-base font-mono font-black text-white tabular-nums block mt-0.5">
                      {formatArs(selectedItem.costo)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-8 bg-white rounded-xs border border-dashed border-[#DCD4C9] text-center space-y-2">
            <Tag className="w-8 h-8 text-[#B9522F] mx-auto opacity-80" />
            <p className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
              Consultá un código o artículo arriba
            </p>
            <p className="text-xs text-[#6F6860] max-w-md mx-auto">
              Al elegir un resultado aparece acá el cuadrito con todos los precios actualizados y se suma al historial rápido de la derecha.
            </p>
          </div>
        )}
      </div>

      {/* Columna Derecha: Historial de Corto Plazo */}
      <div className="lg:col-span-5 xl:col-span-4 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        <div className="px-4 py-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-[#B9522F] shrink-0" />
            <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C] whitespace-nowrap">
              Recientes ({recentHistory.length})
            </h3>
          </div>
          {recentHistory.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="px-2.5 py-1 bg-white hover:bg-red-50 border border-[#DCD4C9] hover:border-red-300 text-[#6F6860] hover:text-red-700 rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
              title="Limpiar el historial de corto plazo para el próximo cliente"
            >
              <Trash2 className="w-3 h-3" />
              <span>Borrar historial</span>
            </button>
          )}
        </div>

        {recentHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#6F6860] space-y-1.5">
            <Clock className="w-6 h-6 mx-auto text-[#8C827A] opacity-70" />
            <p className="font-semibold text-[#18231C]">Sin consultas recientes</p>
            <p className="text-[11px] leading-relaxed">
              Los precios que busques para un cliente van quedando acá para repetírselos al instante sin volver a buscar.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#ECE5DC] max-h-[460px] overflow-y-auto">
            {recentHistory.map((entry) => {
              const liveItem = itemById.get(entry.itemId);
              const { col: entrySyncCol, label: entrySyncLabel } = getItemSyncedColAndLabel(liveItem);
              const displaySyncedPrice = liveItem
                ? getSyncedItemPrice(liveItem, entrySyncCol)
                : entry.lista;
              const isSelected = selectedItem?.id === entry.itemId;
              return (
                <div
                  key={entry.itemId}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                    isSelected ? 'bg-amber-50/90 border-l-3 border-l-[#FDB813]' : 'hover:bg-[#FAF8F5]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (liveItem) {
                        setSelectedItemId(liveItem.id);
                      }
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-black px-1.5 py-0.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
                        {entry.code}
                      </span>
                      <span className="text-[10px] font-mono text-[#8C827A]">
                        {entry.consultedAt}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#18231C] truncate mt-0.5" title={entry.name}>
                      {entry.name}
                    </p>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="font-mono font-black text-sm text-emerald-950 tabular-nums block">
                        {formatArs(displaySyncedPrice)}
                      </span>
                      <span className="text-[9px] uppercase font-bold text-emerald-800">
                        {entrySyncLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveHistoryItem(entry.itemId)}
                      aria-label={`Quitar ${entry.name} del historial`}
                      className="p-1 text-[#8C827A] hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                      title="Quitar del historial"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
