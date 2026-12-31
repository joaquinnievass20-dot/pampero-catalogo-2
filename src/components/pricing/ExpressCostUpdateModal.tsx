import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  PricingSupplier,
  Product,
} from '../../types';
import {
  applyListPricesToCatalogProducts,
  buildCatalogPriceSyncPreview,
  DEFAULT_SECTOR_RULES,
  countCustomSyncPriceSectors,
  formatArs,
  getOrderedPriceSectors,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  recalculatePriceListItem,
  resolveSyncPriceColumn,
} from '../../utils/pricingEngine';
import {
  CostStalenessFilterKey,
  getCostStalenessInfo,
  matchesCostStalenessFilter,
  parseExpressCostText,
} from '../../utils/pricingFormulaHelpers';
import {
  savePriceListItemsBatch,
  syncPriceListItemsToSalesBase,
} from '../../services/pricingFirebase';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardPaste,
  FileSpreadsheet,
  Percent,
  RefreshCw,
  ShoppingBag,
  Upload,
  X,
  Zap,
} from 'lucide-react';

interface ExpressCostUpdateModalProps {
  priceItems: PriceListItem[];
  suppliers: PricingSupplier[];
  products: Product[];
  config: PricingModuleConfig;
  actorName: string;
  initialSector?: 'TODOS' | PriceSectorKey;
  onClose: () => void;
  onSyncCatalogProducts: (updatedProducts: Product[]) => void;
  onApplied: (message: string) => void;
}

type ExpressModeTab = 'pegar' | 'porcentaje';

export const ExpressCostUpdateModal: React.FC<ExpressCostUpdateModalProps> = ({
  priceItems,
  suppliers,
  products,
  config,
  actorName,
  initialSector = 'TODOS',
  onClose,
  onSyncCatalogProducts,
  onApplied,
}) => {
  const [activeTab, setActiveTab] = useState<ExpressModeTab>('pegar');
  const [saving, setSaving] = useState(false);

  // Tab 1: Pegar / Subir 2 columnas (Código + Costo)
  const [rawPasteText, setRawPasteText] = useState('');
  const [pasteSectorFilter, setPasteSectorFilter] = useState<'TODOS' | PriceSectorKey>(initialSector);
  const [pasteForceFormula, setPasteForceFormula] = useState(true);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tab 2: Ajuste Rápido por %
  const [pctSectorFilter, setPctSectorFilter] = useState<'TODOS' | PriceSectorKey>(initialSector);
  const [pctSupplierFilter, setPctSupplierFilter] = useState<string>('TODOS');
  const [pctStalenessFilter, setPctStalenessFilter] = useState<CostStalenessFilterKey>('todos');
  const [pctValue, setPctValue] = useState<string>('10');
  const [pctForceFormula, setPctForceFormula] = useState(true);
  const [pctIncludeHidden, setPctIncludeHidden] = useState(false);

  const orderedSectors = useMemo(() => getOrderedPriceSectors(config), [config]);
  const syncCol = useMemo(() => resolveSyncPriceColumn(config), [config]);
  const syncColMeta = useMemo(() => getSyncPriceColumnMeta(syncCol), [syncCol]);
  const hasPerListSync = useMemo(() => countCustomSyncPriceSectors(config) > 0, [config]);
  const syncColHeaderLabel = hasPerListSync ? 'Precio Lista' : syncColMeta.label;

  const supplierNames = useMemo(() => {
    const set = new Set<string>();
    suppliers.forEach((s) => s.name && set.add(s.name));
    priceItems.forEach((it) => it.supplierName && set.add(it.supplierName));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [suppliers, priceItems]);

  // Parse live preview for Tab 1
  const pastePreview = useMemo(() => {
    if (!rawPasteText.trim()) {
      return { matched: [], unmatched: [], ignoredRows: 0 };
    }
    return parseExpressCostText(rawPasteText, priceItems, config, {
      sectorFilter: pasteSectorFilter,
      updatedBy: actorName,
      forceAutoFormula: pasteForceFormula,
    });
  }, [rawPasteText, priceItems, config, pasteSectorFilter, actorName, pasteForceFormula]);

  // Build live preview for Tab 2
  const pctPreview = useMemo(() => {
    const pct = Number(pctValue);
    if (!Number.isFinite(pct) || pct === 0) return [];
    const now = new Date();
    const nowIso = now.toISOString();

    return priceItems
      .filter((it) => {
        if (!pctIncludeHidden && it.hidden) return false;
        if (pctSectorFilter !== 'TODOS' && it.sector !== pctSectorFilter) return false;
        if (pctSupplierFilter !== 'TODOS' && (it.supplierName || '') !== pctSupplierFilter) return false;
        if (!matchesCostStalenessFilter(it.costUpdatedAt, pctStalenessFilter, now)) return false;
        const baseCosto = it.sector === 'TRANSNET' ? Number(it.usdCost || 0) : Number(it.costo || 0);
        return baseCosto > 0;
      })
      .map((before) => {
        const isTransnet = before.sector === 'TRANSNET';
        const nextBase: PriceListItem = {
          ...before,
          ...(isTransnet
            ? { usdCost: Number((Number(before.usdCost || 0) * (1 + pct / 100)).toFixed(2)) }
            : { costo: Math.max(0, Math.round(Number(before.costo || 0) * (1 + pct / 100))) }),
          useAutoFormula: pctForceFormula ? true : before.useAutoFormula,
          ...(pctForceFormula ? { manualColumnLocks: undefined } : {}),
          costUpdatedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: actorName,
        };
        const after = recalculatePriceListItem(nextBase, config);
        return { before, after };
      });
  }, [
    priceItems,
    pctValue,
    pctIncludeHidden,
    pctSectorFilter,
    pctSupplierFilter,
    pctStalenessFilter,
    pctForceFormula,
    actorName,
    config,
  ]);

  const handleUploadTwoColFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) return;
      const ws = wb.Sheets[firstSheet];
      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: true, defval: '' });
      const lines = rows
        .map((r) =>
          (r || [])
            .map((cell) => String(cell ?? '').trim())
            .filter(Boolean)
            .join('\t')
        )
        .filter(Boolean);
      setRawPasteText(lines.join('\n'));
    } catch {
      // ignore invalid files cleanly
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const applyItems = async (itemsToSave: PriceListItem[], summaryLabel: string, alsoSyncCatalog: boolean) => {
    if (itemsToSave.length === 0) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const stamped = itemsToSave.map((it) => ({
        ...it,
        costUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedBy: actorName,
      }));
      const res = await savePriceListItemsBatch(stamped, summaryLabel);
      if (!res.success) {
        onApplied(`Error aplicando actualización rápida: ${res.error}`);
        return;
      }
      void syncPriceListItemsToSalesBase(stamped, config);

      if (alsoSyncCatalog && products.length > 0) {
        const catalogMatches = buildCatalogPriceSyncPreview(stamped, products, config);
        const changed = catalogMatches.filter((m) => m.changed);
        if (changed.length > 0) {
          const nextCatalog = applyListPricesToCatalogProducts(changed, products);
          onSyncCatalogProducts(nextCatalog);
          onApplied(
            `Actualizados ${res.count} costos con fórmulas y sincronizados ${changed.length} precios (${
              hasPerListSync ? 'Precio Lista por lista' : syncColMeta.label
            }) en el Catálogo.`
          );
        } else {
          onApplied(
            `Actualizados ${res.count} costos y fechas de actualización (sin cambios pendientes en Catálogo).`
          );
        }
      } else {
        onApplied(`Actualizados ${res.count} costos con recálculo automático y sello de fecha.`);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const activeItemsToApply =
    activeTab === 'pegar'
      ? pastePreview.matched.map((m) => m.after)
      : pctPreview.map((p) => p.after);

  const avgDeltaPct = useMemo(() => {
    if (activeTab === 'porcentaje') return Number(pctValue) || 0;
    const withPct = pastePreview.matched.filter((m) => m.deltaPct !== null);
    if (withPct.length === 0) return null;
    const sum = withPct.reduce((acc, m) => acc + (m.deltaPct || 0), 0);
    return Number((sum / withPct.length).toFixed(1));
  }, [activeTab, pctValue, pastePreview.matched]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Actualización Rápida de Costos"
    >
      <div className="bg-white border border-[#DCD4C9] rounded-xs max-w-5xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-[#18231C] text-[#F5F2EC] px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-xs bg-[#FDB813] text-[#18231C] flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-black uppercase tracking-wider truncate">
                Actualización Rápida de Costos (Sin Re-subir el Excel Completo)
              </h3>
              <p className="text-[11px] text-[#DCD4C9] truncate">
                Recalcula todas las columnas con fórmulas activas y actualiza automáticamente la fecha de costo.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar actualización rápida"
            className="text-neutral-300 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="bg-[#FAF8F5] border-b border-[#DCD4C9] px-4 pt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('pegar')}
            className={`px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-t-xs border-t border-x flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'pegar'
                ? 'bg-white text-[#18231C] border-[#DCD4C9] -mb-px'
                : 'bg-transparent text-[#6F6860] border-transparent hover:text-[#18231C]'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#B9522F]" />
            Pegar / Subir 2 Columnas (Código + Costo)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('porcentaje')}
            className={`px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-t-xs border-t border-x flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'porcentaje'
                ? 'bg-white text-[#18231C] border-[#DCD4C9] -mb-px'
                : 'bg-transparent text-[#6F6860] border-transparent hover:text-[#18231C]'
            }`}
          >
            <Percent className="w-3.5 h-3.5 text-[#B9522F]" />
            Ajuste Masivo por % (Rubro / Proveedor / Vencidos)
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {activeTab === 'pegar' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                <div className="md:col-span-7 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="express-paste-textarea"
                      className="text-[11px] font-black uppercase tracking-wider text-[#18231C]"
                    >
                      Pegá desde Excel / Google Sheets (Código + Costo nuevo)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleUploadTwoColFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-neutral-100 text-[11px] font-bold text-[#18231C] flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="w-3 h-3 text-[#B9522F]" />
                        Cargar Excel/CSV
                      </button>
                      {rawPasteText && (
                        <button
                          type="button"
                          onClick={() => setRawPasteText('')}
                          className="px-2 py-1 rounded-xs border border-[#DCD4C9] bg-white hover:bg-neutral-50 text-[11px] font-bold text-[#6F6860] cursor-pointer"
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    id="express-paste-textarea"
                    rows={6}
                    value={rawPasteText}
                    onChange={(e) => setRawPasteText(e.target.value)}
                    placeholder={`Ejemplo (copiá 2 o 3 columnas directo de la lista del proveedor):\n10001\t28500\n10002\t31200\nCAL-42\t54900`}
                    className="w-full p-2.5 border border-[#DCD4C9] rounded-xs font-mono text-xs bg-[#FAF8F5]/60 focus:bg-white focus:border-[#18231C] outline-none"
                  />
                </div>

                <div className="md:col-span-5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-3 space-y-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                      Limitar búsqueda a un Rubro (opcional)
                    </label>
                    <select
                      value={pasteSectorFilter}
                      onChange={(e) => setPasteSectorFilter(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                    >
                      <option value="TODOS">Todos los rubros</option>
                      {orderedSectors.map((sec) => {
                        const r = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                        return (
                          <option key={sec} value={sec}>
                            {r?.label || sec}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pasteForceFormula}
                      onChange={(e) => setPasteForceFormula(e.target.checked)}
                      className="mt-0.5 accent-[#18231C]"
                    />
                    <span className="text-[11px] text-[#18231C] leading-snug">
                      <strong>Recalcular todas las columnas desde Costo</strong> usando las fórmulas del rubro (limpia valores fijos viejos).
                    </span>
                  </label>

                  {/* Summary metrics */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#DCD4C9]">
                    <div className="p-2 bg-white border border-emerald-200 rounded-xs text-center">
                      <span className="text-[10px] font-bold uppercase text-emerald-700 block">Detectados</span>
                      <span className="text-base font-mono font-black text-emerald-800">
                        {pastePreview.matched.length}
                      </span>
                    </div>
                    <div className="p-2 bg-white border border-amber-200 rounded-xs text-center">
                      <span className="text-[10px] font-bold uppercase text-amber-700 block">Sin match</span>
                      <span className="text-base font-mono font-black text-amber-800">
                        {pastePreview.unmatched.length}
                      </span>
                    </div>
                    <div className="p-2 bg-white border border-[#DCD4C9] rounded-xs text-center">
                      <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Prom. Var.</span>
                      <span className="text-base font-mono font-black text-[#18231C]">
                        {avgDeltaPct !== null ? `${avgDeltaPct > 0 ? '+' : ''}${avgDeltaPct}%` : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Unmatched warning */}
              {pastePreview.unmatched.length > 0 && (
                <div className="p-2.5 rounded-xs bg-amber-50 border border-amber-200 text-amber-950">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      {pastePreview.unmatched.length} código(s) pegados no coinciden con ningún artículo en las listas.
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowUnmatched((v) => !v)}
                      className="text-[11px] font-black underline cursor-pointer"
                    >
                      {showUnmatched ? 'Ocultar' : 'Ver códigos'}
                    </button>
                  </div>
                  {showUnmatched && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {pastePreview.unmatched.slice(0, 40).map((u, idx) => (
                        <span
                          key={`${u.code}-${idx}`}
                          className="px-1.5 py-0.5 bg-white border border-amber-300 rounded-xs font-mono text-[10px]"
                        >
                          {u.code} (${u.inputCosto.toLocaleString('es-AR')})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Preview Table */}
              {pastePreview.matched.length > 0 ? (
                <div className="border border-[#DCD4C9] rounded-xs overflow-x-auto max-h-[300px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[#FAF8F5] text-[#6F6860] sticky top-0 border-b border-[#DCD4C9]">
                      <tr>
                        <th className="text-left p-2 font-black uppercase text-[10px]">Código / Artículo</th>
                        <th className="text-left p-2 font-black uppercase text-[10px]">Rubro</th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">Costo Anterior → Nuevo</th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">Var.</th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">
                          {syncColHeaderLabel} Ant. → Nuevo
                        </th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">Emp. s/IVA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCD4C9]/60">
                      {pastePreview.matched.slice(0, 150).map((row) => {
                        const isTransnet = row.before.sector === 'TRANSNET';
                        const beforeLista = getSyncedItemPrice(row.before, config);
                        const afterLista = getSyncedItemPrice(row.after, config);
                        return (
                          <tr key={row.before.id} className="hover:bg-[#FAF8F5]">
                            <td className="p-2">
                              <span className="font-mono font-bold text-[#18231C] block">{row.before.code}</span>
                              <span className="text-[11px] text-[#6F6860] line-clamp-1">{row.before.name}</span>
                            </td>
                            <td className="p-2 text-[11px] font-semibold text-[#6F6860] whitespace-nowrap">
                              {config.sectorRules?.[row.before.sector]?.shortLabel || row.before.sector}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className="text-[#6F6860] line-through mr-1">
                                {isTransnet ? `U$S ${row.before.usdCost || 0}` : formatArs(row.before.costo)}
                              </span>
                              <ArrowRight className="w-3 h-3 inline text-[#B9522F] mr-1" />
                              <span className="font-bold text-[#18231C]">
                                {isTransnet ? `U$S ${row.after.usdCost || 0}` : formatArs(row.after.costo)}
                              </span>
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                              {row.deltaPct !== null ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-xs text-[10px] font-bold border ${
                                    row.deltaPct > 0
                                      ? 'bg-red-50 text-red-700 border-red-200'
                                      : row.deltaPct < 0
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-neutral-50 text-neutral-600 border-neutral-200'
                                  }`}
                                >
                                  {row.deltaPct > 0 ? '+' : ''}
                                  {row.deltaPct}%
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className="text-[#6F6860] mr-1">{formatArs(beforeLista)}</span>
                              <ArrowRight className="w-3 h-3 inline text-emerald-700 mr-1" />
                              <span className="font-black text-emerald-800">{formatArs(afterLista)}</span>
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums font-bold text-[#18231C]">
                              {formatArs(row.after.empSinIva)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-6 text-center border border-dashed border-[#DCD4C9] rounded-xs text-[#6F6860] space-y-1">
                  <FileSpreadsheet className="w-6 h-6 mx-auto text-[#B9522F]/70" />
                  <p className="font-bold text-[#18231C]">Pegá códigos y costos nuevos arriba para ver la vista previa en vivo</p>
                  <p className="text-[11px]">
                    También podés subir un Excel/CSV simple de 2 columnas (Código + Costo) que te mande el proveedor.
                  </p>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Tab 2: Ajuste por % */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Rubro / Hoja
                  </label>
                  <select
                    value={pctSectorFilter}
                    onChange={(e) => setPctSectorFilter(e.target.value as any)}
                    className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="TODOS">Todos los rubros</option>
                    {orderedSectors.map((sec) => {
                      const r = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                      return (
                        <option key={sec} value={sec}>
                          {r?.label || sec}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Proveedor
                  </label>
                  <select
                    value={pctSupplierFilter}
                    onChange={(e) => setPctSupplierFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="TODOS">Todos los proveedores</option>
                    {supplierNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Antigüedad del Costo
                  </label>
                  <select
                    value={pctStalenessFilter}
                    onChange={(e) => setPctStalenessFilter(e.target.value as CostStalenessFilterKey)}
                    className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="todos">Cualquier fecha</option>
                    <option value="gt30">Solo &gt; 30 días sin actualizar</option>
                    <option value="gt60">Solo &gt; 60 días sin actualizar</option>
                    <option value="gt90">Solo &gt; 90 días sin actualizar</option>
                    <option value="gt120">Solo &gt; 120 días (críticos)</option>
                    <option value="sin_fecha">Solo sin fecha registrada</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Variación sobre Costo (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.5"
                      value={pctValue}
                      onChange={(e) => setPctValue(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-black text-[#18231C]"
                    />
                    <Percent className="w-3.5 h-3.5 text-[#6F6860] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-[#18231C]">
                    <input
                      type="checkbox"
                      checked={pctForceFormula}
                      onChange={(e) => setPctForceFormula(e.target.checked)}
                      className="accent-[#18231C]"
                    />
                    Activar fórmulas automáticas al recalcular
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-[#6F6860]">
                    <input
                      type="checkbox"
                      checked={pctIncludeHidden}
                      onChange={(e) => setPctIncludeHidden(e.target.checked)}
                      className="accent-[#18231C]"
                    />
                    Incluir artículos ocultos
                  </label>
                </div>
                <span className="text-[11px] font-bold text-[#18231C]">
                  Artículos alcanzados: <strong className="font-mono">{pctPreview.length}</strong>
                </span>
              </div>

              {pctPreview.length > 0 ? (
                <div className="border border-[#DCD4C9] rounded-xs overflow-x-auto max-h-[320px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[#FAF8F5] text-[#6F6860] sticky top-0 border-b border-[#DCD4C9]">
                      <tr>
                        <th className="text-left p-2 font-black uppercase text-[10px]">Código / Artículo</th>
                        <th className="text-left p-2 font-black uppercase text-[10px]">Rubro</th>
                        <th className="text-center p-2 font-black uppercase text-[10px]">Últ. Costo</th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">Costo Ant. → Nuevo</th>
                        <th className="text-right p-2 font-black uppercase text-[10px]">
                          {syncColHeaderLabel} Ant. → Nuevo
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCD4C9]/60">
                      {pctPreview.slice(0, 150).map(({ before, after }) => {
                        const stale = getCostStalenessInfo(before.costUpdatedAt);
                        const beforeLista = getSyncedItemPrice(before, config);
                        const afterLista = getSyncedItemPrice(after, config);
                        return (
                          <tr key={before.id} className="hover:bg-[#FAF8F5]">
                            <td className="p-2">
                              <span className="font-mono font-bold text-[#18231C] block">{before.code}</span>
                              <span className="text-[11px] text-[#6F6860] line-clamp-1">{before.name}</span>
                            </td>
                            <td className="p-2 text-[11px] text-[#6F6860] whitespace-nowrap">
                              {config.sectorRules?.[before.sector]?.shortLabel || before.sector}
                            </td>
                            <td className="p-2 text-center whitespace-nowrap">
                              <span
                                className="px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold border"
                                style={{
                                  backgroundColor: stale.bgHex || 'transparent',
                                  color: stale.textHex,
                                  borderColor: stale.borderHex,
                                }}
                              >
                                {stale.shortLabel}
                              </span>
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className="text-[#6F6860] line-through mr-1">{formatArs(before.costo)}</span>
                              <ArrowRight className="w-3 h-3 inline text-[#B9522F] mr-1" />
                              <span className="font-bold text-[#18231C]">{formatArs(after.costo)}</span>
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className="text-[#6F6860] mr-1">{formatArs(beforeLista)}</span>
                              <ArrowRight className="w-3 h-3 inline text-emerald-700 mr-1" />
                              <span className="font-black text-emerald-800">{formatArs(afterLista)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-6 text-center border border-dashed border-[#DCD4C9] rounded-xs text-[#6F6860]">
                  No hay artículos con costo mayor a $0 para esa combinación de filtros y porcentaje.
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#6F6860]">
            Al aplicar se guarda la fecha de hoy en <strong>Últ. Costo</strong> (semáforo en verde).
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-xs font-bold text-[#6F6860] cursor-pointer hover:bg-neutral-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || activeItemsToApply.length === 0}
              onClick={() =>
                applyItems(
                  activeItemsToApply,
                  activeTab === 'pegar'
                    ? `Actualización rápida por pegado (${activeItemsToApply.length} artículos)`
                    : `Ajuste rápido ${pctValue}% (${activeItemsToApply.length} artículos)`,
                  false
                )
              }
              className="px-3.5 py-1.5 rounded-xs border border-[#18231C] bg-white hover:bg-neutral-50 text-[#18231C] text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
              Guardar Listas ({activeItemsToApply.length})
            </button>
            <button
              type="button"
              disabled={saving || activeItemsToApply.length === 0}
              onClick={() =>
                applyItems(
                  activeItemsToApply,
                  activeTab === 'pegar'
                    ? `Actualización rápida + Sync Catálogo (${activeItemsToApply.length} artículos)`
                    : `Ajuste rápido ${pctValue}% + Sync Catálogo (${activeItemsToApply.length} artículos)`,
                  true
                )
              }
              className="px-4 py-1.5 rounded-xs bg-[#18231C] text-[#FDB813] text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50 hover:brightness-110"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Aplicar + Sync Catálogo ({activeItemsToApply.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
