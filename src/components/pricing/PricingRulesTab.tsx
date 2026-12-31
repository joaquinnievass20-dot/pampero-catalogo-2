import React, { useEffect, useMemo, useState } from 'react';
import {
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  PricingSectorRule,
  SyncablePriceColumnKey,
  UserSession,
} from '../../types';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  formatArs,
  getOrderedPriceSectors,
  hasItemCostInputs,
  isItemOutOfSyncWithFormulas,
  recalculateItemFromCostOnly,
} from '../../utils/pricingEngine';
import {
  countCustomSyncPriceSectors,
  getSyncPriceColumnMeta,
  isSyncablePriceColumn,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForSector,
  SYNCABLE_PRICE_COLUMNS,
} from '../../utils/pricingSyncColumn';
import {
  savePriceListItemsBatch,
  savePricingModuleConfig,
  syncPriceListItemsToSalesBase,
} from '../../services/pricingFirebase';
import {
  Bell,
  Calculator,
  Check,
  Clock,
  Link2,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
} from 'lucide-react';
import {
  buildSectorFormulaSimulation,
  DEFAULT_MONITORED_COST_SECTORS,
  resolveStalePriceAlertSettings,
} from '../../utils/pricingFormulaHelpers';
import { QuoteTemplateAndSizesEditor } from '../admin/QuoteTemplateAndSizesEditor';

interface PricingRulesTabProps {
  config: PricingModuleConfig;
  priceItems: PriceListItem[];
  userSession: UserSession;
  initialSector?: PriceSectorKey;
}

export const PricingRulesTab: React.FC<PricingRulesTabProps> = ({
  config,
  priceItems,
  userSession,
  initialSector,
}) => {
  const [draft, setDraft] = useState<PricingModuleConfig>(config);
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [simSector, setSimSector] = useState<PriceSectorKey>(initialSector || '1-INDUSTRIA');
  const [simCosto, setSimCosto] = useState<number>(initialSector === 'TRANSNET' ? 10 : 20000);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    if (initialSector) {
      setSimSector(initialSector);
      setSimCosto(initialSector === 'TRANSNET' ? 10 : 20000);
    }
  }, [initialSector]);

  const handleSelectSimSector = (sec: PriceSectorKey) => {
    setSimSector(sec);
    if (sec === 'TRANSNET' && simCosto > 500) {
      setSimCosto(10);
    } else if (sec !== 'TRANSNET' && simCosto <= 500) {
      setSimCosto(20000);
    }
  };

  const simRows = useMemo(
    () => buildSectorFormulaSimulation(simSector, simCosto, draft),
    [simSector, simCosto, draft]
  );
  const simActiveSyncCol = resolveSyncPriceColumnForSector(draft, simSector);
  const simRule =
    draft.sectorRules?.[simSector] ||
    DEFAULT_SECTOR_RULES[simSector] ||
    DEFAULT_SECTOR_RULES['1-INDUSTRIA'];

  const appearance = config.appearance;
  const actorName =
    userSession.clientData?.fullName ||
    userSession.sellerName ||
    userSession.email ||
    'Admin';

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const updateSectorRule = (
    sector: PriceSectorKey,
    patch: Partial<PricingSectorRule>
  ) => {
    setDraft((prev) => ({
      ...prev,
      sectorRules: {
        ...prev.sectorRules,
        [sector]: {
          ...(prev.sectorRules?.[sector] || DEFAULT_SECTOR_RULES[sector]),
          ...patch,
        },
      },
    }));
  };

  const handleSaveRules = async () => {
    setSaving(true);
    try {
      const prevSyncCol = resolveSyncPriceColumn(config);
      const nextSyncCol = resolveSyncPriceColumn(draft);
      const allSectorKeys = new Set([
        ...Object.keys(config.sectorRules || {}),
        ...Object.keys(draft.sectorRules || {}),
      ]);
      let anySectorSyncChanged = prevSyncCol !== nextSyncCol;
      if (!anySectorSyncChanged) {
        for (const sec of allSectorKeys) {
          if (
            resolveSyncPriceColumnForSector(config, sec) !==
            resolveSyncPriceColumnForSector(draft, sec)
          ) {
            anySectorSyncChanged = true;
            break;
          }
        }
      }

      const res = await savePricingModuleConfig(draft);
      if (res.success) {
        const nowIso = new Date().toISOString();
        const recalculatedChanged = priceItems
          .filter((it) => hasItemCostInputs(it) && isItemOutOfSyncWithFormulas(it, draft))
          .map((it) =>
            recalculateItemFromCostOnly(it, draft, {
              nowIso,
              updatedBy: actorName,
            })
          );

        if (recalculatedChanged.length > 0) {
          const batchRes = await savePriceListItemsBatch(
            recalculatedChanged,
            `Recálculo automático tras guardar fórmulas (${recalculatedChanged.length} artículos)`
          );
          if (batchRes.success) {
            void syncPriceListItemsToSalesBase(recalculatedChanged, draft);
          }
        } else if (anySectorSyncChanged && priceItems.length > 0) {
          void syncPriceListItemsToSalesBase(priceItems, draft);
        }

        if (recalculatedChanged.length > 0) {
          notify(
            `Reglas guardadas y ${recalculatedChanged.length} artículos recalculados automáticamente desde sus Costos.`
          );
        } else if (anySectorSyncChanged && priceItems.length > 0) {
          const customCount = countCustomSyncPriceSectors(draft);
          const colMeta = getSyncPriceColumnMeta(nextSyncCol);
          notify(
            customCount > 0
              ? `Reglas guardadas. Precio Lista general: "${colMeta.label}" + ${customCount} ${
                  customCount === 1 ? 'lista con columna propia' : 'listas con columna propia'
                }. Actualizado en vivo en Módulo Venta.`
              : `Reglas guardadas. Precio Lista sincronizado ahora toma de "${colMeta.label}" y se refleja en vivo en Módulo Venta.`
          );
        } else {
          notify('Reglas comerciales y multiplicadores guardados correctamente.');
        }
      } else {
        notify(`Error guardando reglas: ${res.error}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRecalculateAll = async () => {
    setRecalculating(true);
    try {
      await savePricingModuleConfig(draft);
      const nowIso = new Date().toISOString();
      const targetItems = priceItems
        .filter((it) => hasItemCostInputs(it))
        .map((it) =>
          recalculateItemFromCostOnly(it, draft, {
            nowIso,
            updatedBy: actorName,
          })
        );

      if (targetItems.length === 0) {
        notify('Reglas guardadas. No hay artículos con Costo cargado para recalcular.');
        return;
      }

      const res = await savePriceListItemsBatch(
        targetItems,
        `Recálculo global desde Costos con fórmulas vigentes (${targetItems.length} artículos)`
      );
      if (res.success) {
        void syncPriceListItemsToSalesBase(targetItems, draft);
        notify(
          `Reglas guardadas y ${res.count} artículos recalculados 100% desde sus Costos (todas las columnas sincronizadas).`
        );
      } else {
        notify(`Error recalculando: ${res.error}`);
      }
    } finally {
      setRecalculating(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft((prev) => {
      const preservedCustom: Record<string, PricingSectorRule> = {};
      (Object.entries(prev.sectorRules || {}) as Array<[string, PricingSectorRule]>).forEach(
        ([k, val]) => {
          if (val?.isCustom || !DEFAULT_SECTOR_RULES[k]) {
            preservedCustom[k] = val;
          }
        }
      );
      return {
        ...prev,
        usdRate: DEFAULT_PRICING_MODULE_CONFIG.usdRate,
        lista1Recargo: DEFAULT_PRICING_MODULE_CONFIG.lista1Recargo,
        defaultLogoCost: DEFAULT_PRICING_MODULE_CONFIG.defaultLogoCost,
        defaultIvaRate: DEFAULT_PRICING_MODULE_CONFIG.defaultIvaRate,
        defaultAdvancePct: DEFAULT_PRICING_MODULE_CONFIG.defaultAdvancePct,
        defaultValidityText: DEFAULT_PRICING_MODULE_CONFIG.defaultValidityText,
        defaultConditionsText: DEFAULT_PRICING_MODULE_CONFIG.defaultConditionsText,
        syncPriceColumn: DEFAULT_PRICING_MODULE_CONFIG.syncPriceColumn,
        stalePriceAlertEnabled: DEFAULT_PRICING_MODULE_CONFIG.stalePriceAlertEnabled,
        stalePriceAlertDays: DEFAULT_PRICING_MODULE_CONFIG.stalePriceAlertDays,
        stalePriceAlertSectors: DEFAULT_PRICING_MODULE_CONFIG.stalePriceAlertSectors,
        sectorRules: {
          ...DEFAULT_SECTOR_RULES,
          ...preservedCustom,
        },
      };
    });
    notify('Valores base restaurados (pendiente de guardar; pestañas propias conservadas).');
  };

  const staleSettings = resolveStalePriceAlertSettings(draft);

  const toggleMonitoredSector = (sec: PriceSectorKey) => {
    const current = new Set<string>(staleSettings.monitoredSectors);
    if (current.has(sec)) current.delete(sec);
    else current.add(sec);
    setDraft((prev) => ({
      ...prev,
      stalePriceAlertSectors: Array.from(current) as PriceSectorKey[],
    }));
  };

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#18231C] text-[#FDB813] border border-[#FDB813] px-4 py-3 rounded-xs shadow-xl text-xs font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Parámetros Generales del Cotizador y Tipo de Cambio */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="border rounded-xs p-4 shadow-2xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#B9522F]" />
              Parámetros Globales & Fórmulas del Cotizador
            </h3>
            <p className="text-xs text-[#6F6860]">
              Definí el dólar de referencia (Transnet), costo por defecto del logo/bordado, IVA y condiciones comerciales.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-neutral-100 text-xs font-bold text-[#6F6860] flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar Base
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveRules}
              className="px-3.5 py-1.5 rounded-xs border border-[#18231C] bg-white hover:bg-[#FAF8F5] text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar Reglas
            </button>
            <button
              type="button"
              disabled={recalculating}
              onClick={handleRecalculateAll}
              style={{ backgroundColor: appearance.buttonBgColor, color: appearance.buttonTextColor }}
              className="px-3.5 py-1.5 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${recalculating ? 'animate-spin' : ''}`} />
              Guardar + Recalcular Todo desde Costos
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              Dólar Referencia (U$S)
            </label>
            <input
              type="number"
              value={draft.usdRate}
              onChange={(e) => setDraft({ ...draft, usdRate: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              Recargo Lista 1 (%)
            </label>
            <input
              type="number"
              step="0.5"
              value={Number(((draft.lista1Recargo || 0.08) * 100).toFixed(2))}
              onChange={(e) =>
                setDraft({ ...draft, lista1Recargo: (Number(e.target.value) || 0) / 100 })
              }
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              Logo / Bordado Base ($)
            </label>
            <input
              type="number"
              value={draft.defaultLogoCost}
              onChange={(e) => setDraft({ ...draft, defaultLogoCost: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              IVA Estándar (%)
            </label>
            <input
              type="number"
              step="0.5"
              value={Number(((draft.defaultIvaRate || 0.21) * 100).toFixed(2))}
              onChange={(e) =>
                setDraft({ ...draft, defaultIvaRate: (Number(e.target.value) || 0) / 100 })
              }
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              Adelanto / Seña (%)
            </label>
            <input
              type="number"
              value={Number(((draft.defaultAdvancePct || 0.5) * 100).toFixed(1))}
              onChange={(e) =>
                setDraft({ ...draft, defaultAdvancePct: (Number(e.target.value) || 0) / 100 })
              }
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
              Validez por Defecto
            </label>
            <input
              type="text"
              value={draft.defaultValidityText}
              onChange={(e) => setDraft({ ...draft, defaultValidityText: e.target.value })}
              className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-bold bg-white"
            />
          </div>
        </div>

        {/* Columna de precio sincronizada con Catálogo Público y Ventas */}
        <div className="p-3 rounded-xs bg-emerald-50/90 border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-xs bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Link2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="rules-sync-price-column"
                  className="text-[11px] font-black uppercase tracking-wider text-[#18231C]"
                >
                  Columna Origen de Precio Lista (General por defecto)
                </label>
                {countCustomSyncPriceSectors(draft) > 0 && (
                  <span className="px-1.5 py-0.5 rounded-xs bg-emerald-600 text-white text-[10px] font-black uppercase">
                    {countCustomSyncPriceSectors(draft)}{' '}
                    {countCustomSyncPriceSectors(draft) === 1 ? 'lista personalizada' : 'listas personalizadas'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#4A453F]">
                Define qué columna se usa por defecto como <strong>Precio Lista</strong> (Catálogo, Buscador, Cotizador y Ventas). Podés asignar una columna distinta para cada lista individualmente en la tabla de abajo o desde cada pestaña en <strong>Listas de Precios</strong>.
              </p>
            </div>
          </div>
          <select
            id="rules-sync-price-column"
            aria-label="Columna de precio sincronizada general por defecto"
            value={resolveSyncPriceColumn(draft)}
            onChange={(e) =>
              setDraft({
                ...draft,
                syncPriceColumn: e.target.value as SyncablePriceColumnKey,
              })
            }
            className="px-3 py-2 border-2 border-emerald-500 rounded-xs text-xs font-black text-emerald-950 bg-white outline-none focus:border-emerald-700 cursor-pointer shrink-0"
          >
            {SYNCABLE_PRICE_COLUMNS.map((col) => (
              <option key={col.key} value={col.key}>
                {col.label} — {col.description}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
            Condiciones Comerciales por Defecto (Cotizador)
          </label>
          <textarea
            rows={3}
            value={draft.defaultConditionsText}
            onChange={(e) => setDraft({ ...draft, defaultConditionsText: e.target.value })}
            className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs bg-white text-[#18231C]"
          />
        </div>
      </div>

      {/* Control & Simulador de Fórmulas en Vivo */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="border rounded-xs p-4 shadow-2xs space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-[#B9522F]" />
              Control &amp; Simulador de Fórmulas en Vivo (fx)
            </h4>
            <p className="text-[11px] text-[#6F6860]">
              Elegí un rubro y un Costo de prueba para verificar cada fórmula y su resultado exacto al instante mientras ajustás los multiplicadores de abajo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Rubro a simular"
              value={simSector}
              onChange={(e) => handleSelectSimSector(e.target.value as PriceSectorKey)}
              className="px-2.5 py-1.5 border border-[#18231C]/40 rounded-xs text-xs font-bold text-[#18231C] bg-white cursor-pointer"
            >
              {getOrderedPriceSectors(draft).map((sec) => {
                const r = draft.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                return (
                  <option key={sec} value={sec}>
                    {r?.label || sec}
                  </option>
                );
              })}
            </select>

            <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-2.5 py-1">
              <label
                htmlFor="formula-sim-costo"
                className="text-[10px] font-black uppercase text-[#B9522F] whitespace-nowrap"
              >
                {simSector === 'TRANSNET' ? 'Costo U$S:' : 'Costo ($):'}
              </label>
              <input
                id="formula-sim-costo"
                type="number"
                min={0}
                step={simSector === 'TRANSNET' ? '0.5' : '1000'}
                value={simCosto}
                onChange={(e) => setSimCosto(Math.max(0, Number(e.target.value) || 0))}
                className="w-24 px-1.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono text-xs font-black text-[#18231C]"
              />
            </div>

            <div className="flex items-center gap-1">
              {(simSector === 'TRANSNET' ? [5, 10, 25] : [10000, 20000, 50000]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSimCosto(preset)}
                  className={`px-2 py-1 rounded-xs border text-[10px] font-mono font-bold cursor-pointer ${
                    simCosto === preset
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                  }`}
                >
                  {simSector === 'TRANSNET' ? `US$${preset}` : formatArs(preset)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {simRows.map((row) => {
            const isSyncCol = row.colKey === simActiveSyncCol;
            return (
              <div
                key={row.colKey}
                title={row.detailedFormula}
                className={`p-2.5 rounded-xs border flex flex-col justify-between gap-1 ${
                  isSyncCol
                    ? 'bg-amber-50/90 border-[#FDB813]'
                    : 'bg-[#FAF8F5] border-[#DCD4C9]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#4A453F]">
                    {row.label}
                  </span>
                  {isSyncCol && (
                    <span className="px-1 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[8px] font-black uppercase">
                      Lista
                    </span>
                  )}
                </div>
                <div className="text-sm font-mono font-black text-[#18231C] tabular-nums">
                  {formatArs(row.value)}
                </div>
                <div className="text-[10px] font-mono font-bold text-emerald-800 bg-white/80 px-1.5 py-0.5 rounded-xs border border-emerald-200/80">
                  {row.shortFormula}
                </div>
              </div>
            );
          })}
        </div>

        {simRule.formulaNote && (
          <div className="text-[11px] text-[#4A453F] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-3 py-1.5">
            <span className="font-black uppercase text-[10px] text-[#18231C] mr-1.5">
              Nota {simRule.shortLabel}:
            </span>
            {simRule.formulaNote}
          </div>
        )}
      </div>

      {/* Tabla de Multiplicadores por Rubro / Hoja */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="border rounded-xs p-4 shadow-2xs space-y-3"
      >
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
            Multiplicadores de Fórmulas por Rubro (sobre Costo / Público)
          </h4>
          <p className="text-[11px] text-[#6F6860]">
            Regla Escala F18: Tipo A (10-50u +10%, 51-119u +5%, ≥120u Base) · Tipo B (10-20u +36%, ≥21u +15%). Hacé clic en <strong>Probar</strong> en cualquier fila para auditarla arriba.
          </p>
        </div>

        <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#18231C] text-[#F5F2EC]">
              <tr>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Rubro / Lista</th>
                <th className="text-left p-2.5 text-[10px] font-black uppercase text-[#FDB813] whitespace-nowrap">
                  Precio Lista (Origen)
                </th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Emp. s/IVA (x)</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Mayor s/IVA (x)</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Empresa c/IVA (x)</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Público (x)</th>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Modo Lista</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Lista (x)</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Lista 1 (%)</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Trabajo (x)</th>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Escala F18</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]/70">
              {getOrderedPriceSectors(draft).map((sec) => {
                const rule = draft.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec] || DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
                const globalSyncMeta = getSyncPriceColumnMeta(resolveSyncPriceColumn(draft));
                const customCol = isSyncablePriceColumn(rule.syncPriceColumn) ? rule.syncPriceColumn : '';
                const isSimulated = sec === simSector;
                const lista1PctVal = Number(
                  (((rule.lista1Recargo ?? draft.lista1Recargo ?? 0.08) * 100)).toFixed(2)
                );
                return (
                  <tr
                    key={sec}
                    className={isSimulated ? 'bg-amber-50/60' : 'hover:bg-[#FAF8F5]'}
                  >
                    <td className="p-2 font-bold text-[#18231C] whitespace-nowrap">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          {rule.label}
                          {rule.isCustom && (
                            <span className="ml-1.5 px-1 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-xs text-[9px] font-black uppercase">
                              Propia
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSimSector(sec)}
                          className={`px-1.5 py-0.5 rounded-xs border text-[9px] font-black uppercase cursor-pointer ${
                            isSimulated
                              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                              : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:border-[#18231C]'
                          }`}
                        >
                          {isSimulated ? 'En fx' : 'Probar'}
                        </button>
                      </div>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      <select
                        aria-label={`Columna Precio Lista para ${rule.label}`}
                        value={customCol}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateSectorRule(sec, {
                            syncPriceColumn: isSyncablePriceColumn(val) ? val : undefined,
                          });
                        }}
                        className={`px-2 py-1 rounded-xs text-[11px] font-bold cursor-pointer ${
                          customCol
                            ? 'border-2 border-emerald-500 bg-emerald-50 text-emerald-950 font-black'
                            : 'border border-[#DCD4C9] bg-white text-[#4A453F]'
                        }`}
                      >
                        <option value="">General ({globalSyncMeta.shortLabel})</option>
                        {SYNCABLE_PRICE_COLUMNS.map((col) => (
                          <option key={col.key} value={col.key}>
                            {col.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={rule.empSinIvaMult}
                        onChange={(e) =>
                          updateSectorRule(sec, { empSinIvaMult: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        Costo × {rule.empSinIvaMult}
                      </div>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={rule.mayorSinIvaMult}
                        onChange={(e) =>
                          updateSectorRule(sec, { mayorSinIvaMult: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        Costo × {rule.mayorSinIvaMult}
                      </div>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={rule.empresaMult}
                        onChange={(e) =>
                          updateSectorRule(sec, { empresaMult: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        Costo × {rule.empresaMult}
                      </div>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={rule.publicoMult}
                        onChange={(e) =>
                          updateSectorRule(sec, { publicoMult: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        Costo × {rule.publicoMult}
                      </div>
                    </td>
                    <td className="p-2">
                      <select
                        value={rule.listaMode}
                        onChange={(e) =>
                          updateSectorRule(sec, { listaMode: e.target.value as any })
                        }
                        className="px-2 py-1 border border-[#DCD4C9] rounded-xs text-[11px] font-bold bg-white"
                      >
                        <option value="costo_mult">Sobre Costo</option>
                        <option value="publico_mult">Sobre Público</option>
                        <option value="promo_discount">Promo Descuento</option>
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={rule.listaMult}
                        onChange={(e) =>
                          updateSectorRule(sec, { listaMult: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        {rule.listaMode === 'publico_mult' ? 'Púb' : 'Costo'} × {rule.listaMult}
                      </div>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.5"
                        value={lista1PctVal}
                        onChange={(e) =>
                          updateSectorRule(sec, {
                            lista1Recargo: Math.max(0, (Number(e.target.value) || 0) / 100),
                          })
                        }
                        className="w-16 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        Lista +{lista1PctVal}%
                      </div>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.001"
                        placeholder="—"
                        value={rule.trabajoMult ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          updateSectorRule(sec, {
                            trabajoMult: raw === '' ? undefined : Number(raw) || 0,
                          });
                        }}
                        className="w-20 px-2 py-1 border border-[#DCD4C9] rounded-xs text-right font-mono font-bold bg-white"
                      />
                      <div className="text-[9px] font-mono text-emerald-700 mt-0.5">
                        {rule.trabajoMult ? `Costo × ${rule.trabajoMult}` : '—'}
                      </div>
                    </td>
                    <td className="p-2">
                      <select
                        value={rule.scaleRuleType}
                        onChange={(e) =>
                          updateSectorRule(sec, { scaleRuleType: e.target.value as any })
                        }
                        className="px-2 py-1 border border-[#DCD4C9] rounded-xs text-[11px] font-bold bg-white"
                      >
                        <option value="A">Tipo A (+10%/+5%/Base)</option>
                        <option value="B">Tipo B (+36%/+15%)</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Alertas de Costos sin Actualizar (Solo Administrador) */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="border rounded-xs p-4 shadow-2xs space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#B9522F]" />
              Alertas al Administrador: Costos Sin Actualizar
            </h4>
            <p className="text-[11px] text-[#6F6860]">
              Definí a partir de cuántos días sin actualizar el costo se dispara un aviso agrupado por rubro en la campanita del Administrador.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#18231C] cursor-pointer bg-[#FAF8F5] border border-[#DCD4C9] px-3 py-1.5 rounded-xs">
            <input
              type="checkbox"
              checked={staleSettings.enabled}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, stalePriceAlertEnabled: e.target.checked }))
              }
              className="accent-[#18231C]"
            />
            <span>Alertas activas</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
          <div className="md:col-span-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-3 space-y-1.5">
            <label className="text-[10px] font-bold uppercase text-[#6F6860] flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#B9522F]" />
              Avisar después de (días)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={365}
                value={staleSettings.thresholdDays}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    stalePriceAlertDays: Math.max(1, Number(e.target.value) || 60),
                  }))
                }
                className="w-24 px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-black text-[#18231C]"
              />
              <span className="text-[11px] font-semibold text-[#4A453F]">días corridos</span>
            </div>
            <p className="text-[10px] text-[#6F6860]">
              Semáforo visual: ≤30d verde · 31-60d verde suave · 61-90d amarillo · 91-120d naranja · &gt;120d rojo.
            </p>
          </div>

          <div className="md:col-span-8 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase text-[#6F6860]">
                Rubros Monitoreados ({staleSettings.monitoredSectors.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    stalePriceAlertSectors: [...DEFAULT_MONITORED_COST_SECTORS],
                  }))
                }
                className="text-[10px] font-bold text-[#B9522F] hover:underline cursor-pointer"
              >
                Usar rubros principales (1 a 7 + Maipú)
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {getOrderedPriceSectors(draft).map((sec) => {
                const r = draft.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                const active = staleSettings.monitoredSectors.includes(sec);
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => toggleMonitoredSector(sec)}
                    className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                        : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:border-[#18231C]'
                    }`}
                  >
                    {r?.shortLabel || sec}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Editor de Plantilla de Cotización & Curvas de Talles */}
      <QuoteTemplateAndSizesEditor
        externalConfig={draft}
        showHeaderEditor={true}
        onSaved={(savedCfg) => setDraft(savedCfg)}
      />
    </div>
  );
};
