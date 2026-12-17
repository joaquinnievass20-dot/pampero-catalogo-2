import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  CustomSalesChartComparisonMode,
  CustomSalesChartConfig,
  CustomSalesChartGroupBy,
  CustomSalesChartMetric,
  CustomSalesChartSource,
  CustomSalesChartType,
  DragonfishParserConfig,
  DragonfishPaymentRules,
  PriceListItem,
  PricingModuleConfig,
  SalesBatchRecord,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
} from '../../types';
import {
  saveCustomSalesCharts,
  saveSalesAppearanceConfig,
  saveSalesParserConfig,
  subscribeToCustomSalesCharts,
  subscribeToSalesAppearanceConfig,
  subscribeToSalesBatches,
  subscribeToSalesNoVentas,
  subscribeToSalesParserConfig,
} from '../../services/firebase';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import { DEFAULT_PRICING_MODULE_CONFIG } from '../../utils/pricingEngine';
import { resolveSyncPriceColumn } from '../../utils/pricingSyncColumn';
import {
  buildPriceListProductDictionary,
  CLOSING_SUMMARY_VARIABLES,
  DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE,
  DEFAULT_CLOSING_SUMMARY_TEMPLATE,
  DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE,
  DEFAULT_DRAGONFISH_PARSER_CONFIG,
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  getTodayIsoLocal,
  normalizeSalesLocal,
  parseDragonfishReport,
  rawInputToMatrix,
  renderClosingSummaryTemplate,
} from '../../utils/salesHelpers';
import { useRealStaffAccounts } from '../../utils/staffHelpers';
import { resolveCanonicalSellerName } from '../../utils/teamAccountsRules';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  Code2,
  Copy,
  Edit3,
  Eye,
  Maximize2,
  Minimize2,
  Palette,
  PieChart,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  CUSTOM_CHART_GROUP_OPTIONS_NO_VENTAS,
  CUSTOM_CHART_GROUP_OPTIONS_VENTAS,
  CUSTOM_CHART_METRIC_OPTIONS_VENTAS,
  CUSTOM_CHART_QUICK_PRESETS,
  CustomSalesChartBody,
} from '../sales/CustomSalesChartRenderer';

interface AdminSalesStudioTabProps {
  branches: BranchLocation[];
  triggerSaveNotice: () => void;
}

type StudioSubTab = 'charts' | 'appearance' | 'dragonfish';

const buildEmptyDraftChart = (): Omit<CustomSalesChartConfig, 'id' | 'createdAt'> => {
  const today = getTodayIsoLocal();
  const [y, m] = today.split('-').map(Number);
  const prevStart = new Date(y, m - 2, 1);
  const prevEnd = new Date(y, m - 1, 0);
  const toIso = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

  return {
    title: '',
    subtitle: '',
    targetTemplate: 'plantilla3',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'vendedor',
    metric: 'total',
    comparisonMode: 'none',
    periodALabel: 'Mes Anterior',
    periodAFrom: toIso(prevStart),
    periodATo: toIso(prevEnd),
    periodBLabel: 'Mes Actual',
    periodBFrom: `${today.slice(0, 7)}-01`,
    periodBTo: today,
    branchFilter: 'TODOS',
    clientTypeFilter: 'TODOS',
    yearFilter: 'TODOS',
    sortOrder: 'desc',
    topLimit: 10,
    width: 'half',
    accentColor: '',
  };
};

const tokensToText = (tokens: string[]): string => tokens.join(', ');
const textToTokens = (text: string): string[] =>
  Array.from(
    new Set(
      text
        .split(/[,;\n]+/)
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
    )
  );

const TAB_LABEL_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'tableros', label: 'Pestaña Tableros' },
  { key: 'carga_publico', label: 'Pestaña Carga Público' },
  { key: 'carga_empresas', label: 'Pestaña Carga Empresas' },
  { key: 'carga_no_venta', label: 'Pestaña Carga No Venta' },
  { key: 'control_cierres', label: 'Pestaña Control Cierres' },
  { key: 'cuenta_corriente', label: 'Pestaña Cuenta Corriente' },
  { key: 'base_general', label: 'Pestaña Base General' },
  { key: 'base_no_ventas', label: 'Pestaña Base No Ventas' },
  { key: 'liq_colaborador', label: 'Pestaña Liq_Colaborador (Admin)' },
];

export const AdminSalesStudioTab: React.FC<AdminSalesStudioTabProps> = ({
  branches,
  triggerSaveNotice,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('charts');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Datos reales en vivo para vista previa y analizador
  const [batches, setBatches] = useState<SalesBatchRecord[]>([]);
  const [noVentas, setNoVentas] = useState<SalesNoVentaRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );

  // Configs
  const [customCharts, setCustomCharts] = useState<CustomSalesChartConfig[]>([]);
  const [appearance, setAppearance] = useState<SalesModuleAppearanceConfig>(
    DEFAULT_SALES_APPEARANCE_CONFIG
  );
  const [parserConfig, setParserConfig] = useState<DragonfishParserConfig>(
    DEFAULT_DRAGONFISH_PARSER_CONFIG
  );

  // Builder state
  const [editingChartId, setEditingChartId] = useState<string | null>(null);
  const [draftChart, setDraftChart] = useState<Omit<CustomSalesChartConfig, 'id' | 'createdAt'>>(
    buildEmptyDraftChart
  );

  // Dragonfish Paste Analyzer state
  const [sampleText, setSampleText] = useState<string>('');
  const [sampleBranch, setSampleBranch] = useState<string>('CIUDAD');
  const { staffAccounts } = useRealStaffAccounts();

  useEffect(() => {
    const unsubB = subscribeToSalesBatches(setBatches);
    const unsubNV = subscribeToSalesNoVentas(setNoVentas);
    const unsubPL = subscribeToPriceListItems(setPriceListItems);
    const unsubPC = subscribeToPricingModuleConfig(setPricingConfig);
    const unsubCharts = subscribeToCustomSalesCharts(setCustomCharts);
    const unsubApp = subscribeToSalesAppearanceConfig((cfg) => {
      if (cfg) {
        setAppearance({
          ...DEFAULT_SALES_APPEARANCE_CONFIG,
          ...cfg,
          branchColors: {
            ...DEFAULT_SALES_APPEARANCE_CONFIG.branchColors,
            ...(cfg.branchColors || {}),
          },
          tabLabels: {
            ...DEFAULT_SALES_APPEARANCE_CONFIG.tabLabels,
            ...(cfg.tabLabels || {}),
          },
        });
      }
    });
    const unsubParser = subscribeToSalesParserConfig((cfg) => {
      if (cfg) {
        setParserConfig({
          ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
          ...cfg,
          paymentRules: {
            ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
            ...(cfg.paymentRules || {}),
          },
        });
      }
    });

    return () => {
      unsubB();
      unsubNV();
      unsubPL();
      unsubPC();
      unsubCharts();
      unsubApp();
      unsubParser();
    };
  }, []);

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    triggerSaveNotice();
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const allSalesRows = useMemo(() => batches.flatMap((b) => b.rows || []), [batches]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branches.forEach((b) => b?.name && set.add(normalizeSalesLocal(b.name)));
    allSalesRows.forEach((r) => r.local && set.add(normalizeSalesLocal(r.local)));
    return Array.from(set);
  }, [branches, allSalesRows]);

  const availableYears = useMemo(() => {
    const current = getTodayIsoLocal().slice(0, 4);
    const set = new Set<string>([String(Number(current) - 1), current]);
    allSalesRows.forEach((r) => {
      const y = (r.dateIso || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort();
  }, [allSalesRows]);

  const syncPriceColumn = useMemo(
    () => resolveSyncPriceColumn(pricingConfig),
    [pricingConfig]
  );

  const productMap = useMemo(
    () => buildPriceListProductDictionary(priceListItems, syncPriceColumn).byCode,
    [priceListItems, syncPriceColumn]
  );

  // =============================================
  // HANDLERS: GRÁFICOS PERSONALIZADOS
  // =============================================
  const handlePersistCharts = async (next: CustomSalesChartConfig[], msg: string) => {
    setCustomCharts(next);
    await saveCustomSalesCharts(next);
    flashMsg(msg);
  };

  const handleSubmitChart = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = draftChart.title.trim();
    if (!cleanTitle) return;

    if (editingChartId) {
      const next = customCharts.map((c) =>
        c.id === editingChartId ? { ...c, ...draftChart, title: cleanTitle } : c
      );
      await handlePersistCharts(next, 'Gráfico actualizado en Venta > Tableros.');
    } else {
      const created: CustomSalesChartConfig = {
        id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...draftChart,
        title: cleanTitle,
        createdAt: new Date().toISOString(),
      };
      await handlePersistCharts([created, ...customCharts], 'Nuevo gráfico creado y publicado.');
    }
    setEditingChartId(null);
    setDraftChart(buildEmptyDraftChart());
  };

  const handleAddPreset = async (preset: Omit<CustomSalesChartConfig, 'id' | 'createdAt'>) => {
    const created: CustomSalesChartConfig = {
      ...preset,
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    await handlePersistCharts([created, ...customCharts], `"${preset.title}" publicado.`);
  };

  const handleEditChart = (cfg: CustomSalesChartConfig) => {
    setEditingChartId(cfg.id);
    setDraftChart({
      ...buildEmptyDraftChart(),
      ...cfg,
    });
  };

  const handleMoveChart = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= customCharts.length) return;
    const copy = [...customCharts];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    await handlePersistCharts(copy, 'Orden de gráficos actualizado.');
  };

  // =============================================
  // HANDLERS: APARIENCIA Y BOTONES
  // =============================================
  const handleSaveAppearance = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...appearance, updatedAt: new Date().toISOString() };
    setAppearance(payload);
    await saveSalesAppearanceConfig(payload);
    flashMsg('Botones, etiquetas y colores del Módulo Venta actualizados.');
  };

  const handleResetAppearance = async () => {
    const payload = {
      ...DEFAULT_SALES_APPEARANCE_CONFIG,
      updatedAt: new Date().toISOString(),
    };
    setAppearance(payload);
    await saveSalesAppearanceConfig(payload);
    flashMsg('Apariencia restaurada a los valores originales.');
  };

  // =============================================
  // HANDLERS: REGLAS Y CÓDIGOS DRAGONFISH
  // =============================================
  const handleSaveParserConfig = async () => {
    const payload = { ...parserConfig, updatedAt: new Date().toISOString() };
    setParserConfig(payload);
    await saveSalesParserConfig(payload);
    flashMsg('Reglas y códigos Dragonfish guardados.');
  };

  const handleResetParserConfig = async () => {
    const payload = {
      ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
      updatedAt: new Date().toISOString(),
    };
    setParserConfig(payload);
    await saveSalesParserConfig(payload);
    flashMsg('Reglas Dragonfish restauradas a los valores base.');
  };

  const sampleAnalysis = useMemo(() => {
    if (!sampleText.trim()) return null;
    const matrix = rawInputToMatrix(sampleText);
    return parseDragonfishReport(matrix, {
      batchId: 'preview-analyzer',
      local: sampleBranch,
      vendedor: 'General',
      fallbackDateIso: getTodayIsoLocal(),
      productDict: productMap,
      parserConfig,
      resolveSellerName: (raw) =>
        resolveCanonicalSellerName(raw, staffAccounts, {
          fallback: raw,
          includeBranchLabels: false,
        }),
    });
  }, [sampleText, sampleBranch, productMap, parserConfig, staffAccounts]);

  const handleAssignTokenToPaymentRule = async (
    rawLineText: string,
    ruleKey: keyof DragonfishPaymentRules
  ) => {
    const words = rawLineText
      .toUpperCase()
      .replace(/[^A-ZÁÉÍÓÚÑ0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !/^\d+$/.test(w));
    const candidate = words[0] || rawLineText.trim().slice(0, 16).toUpperCase();
    if (!candidate) return;

    const currentTokens = parserConfig.paymentRules[ruleKey] || [];
    if (currentTokens.includes(candidate)) return;

    const nextConfig: DragonfishParserConfig = {
      ...parserConfig,
      paymentRules: {
        ...parserConfig.paymentRules,
        [ruleKey]: [...currentTokens, candidate],
      },
      updatedAt: new Date().toISOString(),
    };
    setParserConfig(nextConfig);
    await saveSalesParserConfig(nextConfig);
    flashMsg(`Código "${candidate}" agregado a ${ruleKey}.`);
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#B86E22] block">
            ADMINISTRACIÓN AVANZADA DEL MÓDULO VENTA
          </span>
          <h3 className="text-xl font-display font-bold uppercase tracking-wider text-[#18231C]">
            Venta, Tableros, Botones &amp; Códigos Dragonfish
          </h3>
          <p className="text-xs text-[#6F6860] mt-0.5">
            Creá gráficos personalizados con comparativas %, editá colores/botones del módulo Venta y controlá las reglas del lector Dragonfish.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'charts', label: 'Constructor de Gráficos', Icon: BarChart3 },
              { id: 'appearance', label: 'Botones & Colores', Icon: Palette },
              { id: 'dragonfish', label: 'Dragonfish & Resumen Cierre', Icon: Code2 },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
                subTab === id
                  ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                  : 'bg-[#F5F2EC] text-[#18231C] border-[#DCD4C9] hover:bg-[#EAE4D8]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          {statusMsg}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUBTAB 1: CONSTRUCTOR AVANZADO DE GRÁFICOS                           */}
      {/* ==================================================================== */}
      {subTab === 'charts' && (
        <div className="space-y-6">
          {/* Presets 1 clic */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-2.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
              Plantillas rápidas (1 clic para publicar en Venta &gt; Tableros)
            </div>
            <div className="flex flex-wrap gap-2">
              {CUSTOM_CHART_QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => handleAddPreset(preset)}
                  className="px-3 py-1.5 bg-[#F5F2EC] hover:bg-[#FDB813] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {preset.title}
                </button>
              ))}
            </div>
          </div>

          {/* Formulario + Vista previa en vivo */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={handleSubmitChart}
              className="xl:col-span-7 bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-3">
                <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#B86E22]" />
                  {editingChartId ? 'Editando Gráfico Existente' : 'Diseñar Nuevo Gráfico'}
                </h4>
                {editingChartId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChartId(null);
                      setDraftChart(buildEmptyDraftChart());
                    }}
                    className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Cancelar edición
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Título del Gráfico *
                  </label>
                  <input
                    type="text"
                    required
                    value={draftChart.title}
                    onChange={(e) => setDraftChart({ ...draftChart, title: e.target.value })}
                    placeholder="Ej: Variación % por Sucursal vs Mes Anterior"
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Subtítulo / Descripción breve
                  </label>
                  <input
                    type="text"
                    value={draftChart.subtitle || ''}
                    onChange={(e) => setDraftChart({ ...draftChart, subtitle: e.target.value })}
                    placeholder="Ej: Comparativa mensual en pesos"
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Dónde mostrarlo
                  </label>
                  <select
                    value={draftChart.targetTemplate || 'plantilla3'}
                    onChange={(e) =>
                      setDraftChart({
                        ...draftChart,
                        targetTemplate: e.target.value as 'plantilla1' | 'plantilla2' | 'plantilla3',
                      })
                    }
                    className="w-full px-2.5 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="plantilla1">Plantilla 1 (Comercial)</option>
                    <option value="plantilla2">Plantilla 2 (Ventas vs No Ventas)</option>
                    <option value="plantilla3">Plantilla 3 (Comparativas &amp; Var %)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Base de Datos
                  </label>
                  <select
                    value={draftChart.source}
                    onChange={(e) => {
                      const nextSource = e.target.value as CustomSalesChartSource;
                      setDraftChart({
                        ...draftChart,
                        source: nextSource,
                        groupBy: nextSource === 'no_ventas' ? 'razon' : 'vendedor',
                        metric: nextSource === 'no_ventas' ? 'noVentasCount' : 'total',
                      });
                    }}
                    className="w-full px-2.5 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="ventas">Base General (Ventas)</option>
                    <option value="no_ventas">Base No Ventas</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Modo de Análisis / Comparación
                  </label>
                  <select
                    value={draftChart.comparisonMode || 'none'}
                    onChange={(e) =>
                      setDraftChart({
                        ...draftChart,
                        comparisonMode: e.target.value as CustomSalesChartComparisonMode,
                      })
                    }
                    className="w-full px-2.5 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    <option value="none">Valor Directo</option>
                    <option value="mom_pct">Variación % Mes a Mes (MoM)</option>
                    <option value="yoy_pct">Variación % Interanual (YoY)</option>
                    <option value="two_periods">Comparar 2 Períodos (A vs B)</option>
                  </select>
                </div>
              </div>

              {draftChart.comparisonMode === 'two_periods' && (
                <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-black uppercase text-[#6F6860]">
                      Período A (Base)
                    </label>
                    <input
                      type="text"
                      value={draftChart.periodALabel || ''}
                      onChange={(e) => setDraftChart({ ...draftChart, periodALabel: e.target.value })}
                      placeholder="Nombre período A"
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={draftChart.periodAFrom || ''}
                        onChange={(e) => setDraftChart({ ...draftChart, periodAFrom: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px]"
                      />
                      <span className="text-[10px] text-[#6F6860]">a</span>
                      <input
                        type="date"
                        value={draftChart.periodATo || ''}
                        onChange={(e) => setDraftChart({ ...draftChart, periodATo: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-black uppercase text-[#B86E22]">
                      Período B (Actual / Comparado)
                    </label>
                    <input
                      type="text"
                      value={draftChart.periodBLabel || ''}
                      onChange={(e) => setDraftChart({ ...draftChart, periodBLabel: e.target.value })}
                      placeholder="Nombre período B"
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={draftChart.periodBFrom || ''}
                        onChange={(e) => setDraftChart({ ...draftChart, periodBFrom: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px]"
                      />
                      <span className="text-[10px] text-[#6F6860]">a</span>
                      <input
                        type="date"
                        value={draftChart.periodBTo || ''}
                        onChange={(e) => setDraftChart({ ...draftChart, periodBTo: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                  Tipo de Visualización
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {(
                    [
                      { id: 'bars', label: 'Barras Horiz.', Icon: BarChart3 },
                      { id: 'vertical_bars', label: 'Barras Vert.', Icon: BarChart3 },
                      { id: 'kpi_variation', label: 'Tarjeta Var.%', Icon: TrendingUp },
                      { id: 'donut', label: 'Torta', Icon: PieChart },
                      { id: 'line', label: 'Línea', Icon: TrendingUp },
                      { id: 'table', label: 'Tabla', Icon: Table2 },
                    ] as Array<{ id: CustomSalesChartType; label: string; Icon: React.ElementType }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDraftChart({ ...draftChart, chartType: id })}
                      className={`py-2 px-1 rounded-xs border text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                        draftChart.chartType === id
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-[#F5F2EC] text-[#18231C] border-[#DCD4C9] hover:bg-[#EAE4D8]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="text-center leading-tight">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Agrupar Por (Eje / Concepto)
                  </label>
                  <select
                    value={draftChart.groupBy}
                    onChange={(e) =>
                      setDraftChart({ ...draftChart, groupBy: e.target.value as CustomSalesChartGroupBy })
                    }
                    className="w-full px-2.5 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    {(draftChart.source === 'no_ventas'
                      ? CUSTOM_CHART_GROUP_OPTIONS_NO_VENTAS
                      : CUSTOM_CHART_GROUP_OPTIONS_VENTAS
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                    Métrica a Medir
                  </label>
                  <select
                    value={draftChart.metric}
                    onChange={(e) =>
                      setDraftChart({ ...draftChart, metric: e.target.value as CustomSalesChartMetric })
                    }
                    disabled={draftChart.source === 'no_ventas'}
                    className="w-full px-2.5 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] disabled:opacity-60"
                  >
                    {draftChart.source === 'no_ventas' ? (
                      <option value="noVentasCount">Cantidad de No Ventas</option>
                    ) : (
                      CUSTOM_CHART_METRIC_OPTIONS_VENTAS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Filtros propios + Diseño */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Local fijo
                  </label>
                  <select
                    value={draftChart.branchFilter || 'TODOS'}
                    onChange={(e) => setDraftChart({ ...draftChart, branchFilter: e.target.value })}
                    className="w-full px-2 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                  >
                    <option value="TODOS">Todos</option>
                    {branchOptions.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Canal fijo
                  </label>
                  <select
                    value={draftChart.clientTypeFilter || 'TODOS'}
                    onChange={(e) =>
                      setDraftChart({
                        ...draftChart,
                        clientTypeFilter: e.target.value as 'TODOS' | 'Salón' | 'Empresa',
                      })
                    }
                    className="w-full px-2 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                  >
                    <option value="TODOS">Todos</option>
                    <option value="Salón">Salón</option>
                    <option value="Empresa">Empresa</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Año fijo
                  </label>
                  <select
                    value={draftChart.yearFilter || 'TODOS'}
                    onChange={(e) => setDraftChart({ ...draftChart, yearFilter: e.target.value })}
                    className="w-full px-2 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                  >
                    <option value="TODOS">Todos</option>
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Orden
                  </label>
                  <select
                    value={draftChart.sortOrder || 'desc'}
                    onChange={(e) =>
                      setDraftChart({
                        ...draftChart,
                        sortOrder: e.target.value as 'desc' | 'asc' | 'chrono',
                      })
                    }
                    className="w-full px-2 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                  >
                    <option value="desc">Mayor a menor</option>
                    <option value="asc">Menor a mayor</option>
                    <option value="chrono">Cronológico</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Límite
                  </label>
                  <select
                    value={draftChart.topLimit ?? 10}
                    onChange={(e) => setDraftChart({ ...draftChart, topLimit: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                  >
                    <option value={10}>Top 10</option>
                    <option value={15}>Top 15</option>
                    <option value={25}>Top 25</option>
                    <option value={0}>Todos</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-1">
                    Ancho / Color
                  </label>
                  <div className="flex items-center gap-1">
                    <select
                      value={draftChart.width || 'half'}
                      onChange={(e) =>
                        setDraftChart({ ...draftChart, width: e.target.value as 'half' | 'full' })
                      }
                      className="w-full px-1.5 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                    >
                      <option value="half">1/2</option>
                      <option value="full">100%</option>
                    </select>
                    <input
                      type="color"
                      value={draftChart.accentColor || appearance.chartPrimaryColor || '#FDB813'}
                      onChange={(e) => setDraftChart({ ...draftChart, accentColor: e.target.value })}
                      title="Color propio del gráfico"
                      className="w-8 h-8 border border-[#DCD4C9] rounded-xs cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#DCD4C9]">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {editingChartId ? 'Guardar Cambios' : 'Publicar Gráfico en Tableros'}
                </button>
              </div>
            </form>

            {/* Vista Previa En Vivo */}
            <div
              style={{ backgroundColor: appearance.dashboardBgColor || '#1B1B1B' }}
              className="xl:col-span-5 rounded-xs border border-[#18231C] p-4 space-y-3 text-white"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" />
                  VISTA PREVIA EN VIVO ({allSalesRows.length} filas)
                </span>
                <span className="text-[10px] text-neutral-400">
                  {draftChart.targetTemplate === 'plantilla1'
                    ? 'Plantilla 1'
                    : draftChart.targetTemplate === 'plantilla2'
                      ? 'Plantilla 2'
                      : 'Plantilla 3'}
                </span>
              </div>

              <div
                style={{ backgroundColor: appearance.dashboardCardBgColor || '#252525' }}
                className="border border-white/10 rounded-xs p-3.5 space-y-2"
              >
                <div>
                  <h5 className="text-xs font-black uppercase text-white">
                    {draftChart.title.trim() || 'Título de tu gráfico'}
                  </h5>
                  {draftChart.subtitle && (
                    <p className="text-[11px] text-neutral-400">{draftChart.subtitle}</p>
                  )}
                </div>

                <CustomSalesChartBody
                  cfg={{
                    id: 'admin-live-preview',
                    createdAt: '',
                    ...draftChart,
                    title: draftChart.title.trim() || 'Vista Previa',
                  }}
                  salesRows={allSalesRows}
                  noVentaRows={noVentas}
                  appearanceConfig={appearance}
                />
              </div>
            </div>
          </div>

          {/* Lista de gráficos publicados */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2.5">
              <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
                Gráficos Publicados en Venta &gt; Tableros ({customCharts.length})
              </h4>
            </div>

            {customCharts.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#6F6860]">
                Todavía no hay gráficos personalizados creados. Usá el diseñador de arriba o un botón rápido.
              </div>
            ) : (
              <div className="divide-y divide-[#EAE4D8]">
                {customCharts.map((cfg, idx) => (
                  <div
                    key={cfg.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#18231C]">{cfg.title}</span>
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-[#F5F2EC] border border-[#DCD4C9] text-[#18231C]">
                          {cfg.targetTemplate === 'plantilla1'
                            ? 'Plantilla 1'
                            : cfg.targetTemplate === 'plantilla2'
                              ? 'Plantilla 2'
                              : 'Comparativas & Var.%'}
                        </span>
                        {cfg.comparisonMode && cfg.comparisonMode !== 'none' && (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
                            {cfg.comparisonMode === 'mom_pct'
                              ? 'Var % MoM'
                              : cfg.comparisonMode === 'yoy_pct'
                                ? 'Var % YoY'
                                : '2 Períodos'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6F6860] mt-0.5">
                        Base: {cfg.source === 'ventas' ? 'Ventas' : 'No Ventas'} · Tipo: {cfg.chartType} · Eje: {cfg.groupBy} · Ancho: {cfg.width === 'full' ? '100%' : '1/2'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveChart(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#F5F2EC] rounded-xs disabled:opacity-30 cursor-pointer"
                        title="Subir"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveChart(idx, 1)}
                        disabled={idx === customCharts.length - 1}
                        className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#F5F2EC] rounded-xs disabled:opacity-30 cursor-pointer"
                        title="Bajar"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handlePersistCharts(
                            customCharts.map((c) =>
                              c.id === cfg.id
                                ? { ...c, width: c.width === 'full' ? 'half' : 'full' }
                                : c
                            ),
                            'Ancho actualizado.'
                          )
                        }
                        className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#F5F2EC] rounded-xs cursor-pointer"
                        title="Cambiar ancho 1/2 o completo"
                      >
                        {cfg.width === 'full' ? (
                          <Minimize2 className="w-4 h-4" />
                        ) : (
                          <Maximize2 className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handlePersistCharts(
                            [
                              {
                                ...cfg,
                                id: `chart-${Date.now()}`,
                                title: `${cfg.title} (Copia)`,
                                createdAt: new Date().toISOString(),
                              },
                              ...customCharts,
                            ],
                            'Gráfico duplicado.'
                          )
                        }
                        className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#F5F2EC] rounded-xs cursor-pointer"
                        title="Duplicar"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditChart(cfg)}
                        className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-xs cursor-pointer"
                        title="Editar"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handlePersistCharts(
                            customCharts.filter((c) => c.id !== cfg.id),
                            'Gráfico eliminado.'
                          )
                        }
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUBTAB 2: BOTONES, ETIQUETAS Y COLORES DEL MÓDULO VENTA              */}
      {/* ==================================================================== */}
      {subTab === 'appearance' && (
        <form onSubmit={handleSaveAppearance} className="space-y-5">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xs p-3.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="uppercase tracking-wider">Sincronizado con Logo & Estilos Visuales:</strong>{' '}
              Estos colores, botones y pestañas también podés editarlos desde{' '}
              <span className="font-bold">Configuración del Sitio &gt; Logo &amp; Estilos Visuales &gt; Módulo Venta</span>.
            </div>
          </div>

          {/* Encabezado y Colores Principales */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4">
            <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9] pb-2">
              Encabezado, Barra de Pestañas y Colores de Tableros
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Título Superior del Módulo
                </label>
                <input
                  type="text"
                  value={appearance.moduleTitle}
                  onChange={(e) => setAppearance({ ...appearance, moduleTitle: e.target.value })}
                  className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Subtítulo
                </label>
                <input
                  type="text"
                  value={appearance.moduleSubtitle}
                  onChange={(e) => setAppearance({ ...appearance, moduleSubtitle: e.target.value })}
                  className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
              {(
                [
                  { key: 'headerBgColor', label: 'Fondo Encabezado' },
                  { key: 'navBarBgColor', label: 'Barra Pestañas' },
                  { key: 'accentColor', label: 'Color Acento / Activo' },
                  { key: 'dashboardBgColor', label: 'Fondo Tableros' },
                  { key: 'dashboardCardBgColor', label: 'Fondo Tarjetas' },
                  { key: 'chartPrimaryColor', label: 'Barras / Líneas 1' },
                  { key: 'chartSecondaryColor', label: 'Barras / Líneas 2' },
                  { key: 'positiveColor', label: 'Aumento (+%)' },
                  { key: 'negativeColor', label: 'Disminución (-%)' },
                ] as const
              ).map(({ key, label }) => (
                <div key={key} className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1.5">
                    {label}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={appearance[key]}
                      onChange={(e) => setAppearance({ ...appearance, [key]: e.target.value })}
                      className="w-8 h-8 rounded-xs border border-[#DCD4C9] cursor-pointer"
                    />
                    <span className="text-[11px] font-mono font-bold text-[#18231C]">
                      {appearance[key]}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Colores por Sucursal */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-3">
            <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9] pb-2">
              Colores de Sucursales en Gráficos
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {branchOptions.map((loc) => (
                <div
                  key={loc}
                  className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5 flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-black text-[#18231C]">{loc}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={appearance.branchColors?.[loc] || '#FDB813'}
                      onChange={(e) =>
                        setAppearance({
                          ...appearance,
                          branchColors: {
                            ...appearance.branchColors,
                            [loc]: e.target.value,
                          },
                        })
                      }
                      className="w-8 h-8 rounded-xs border border-[#DCD4C9] cursor-pointer"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Botones de Acción y Nombres de Pestañas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-3">
              <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9] pb-2">
                Botones de Carga (Público, Empresas y No Venta)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Texto Botón Principal (Carga Público)
                  </label>
                  <input
                    type="text"
                    value={appearance.sendButtonLabel}
                    onChange={(e) =>
                      setAppearance({ ...appearance, sendButtonLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Texto Botón Secundario (No Usar)
                  </label>
                  <input
                    type="text"
                    value={appearance.noUsarButtonLabel}
                    onChange={(e) =>
                      setAppearance({ ...appearance, noUsarButtonLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Color Fondo Botón Principal
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={appearance.sendButtonBg}
                      onChange={(e) => setAppearance({ ...appearance, sendButtonBg: e.target.value })}
                      className="w-9 h-8 border border-[#DCD4C9] rounded-xs cursor-pointer"
                    />
                    <span className="text-xs font-mono">{appearance.sendButtonBg}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Color Texto Botón Principal
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={appearance.sendButtonText}
                      onChange={(e) =>
                        setAppearance({ ...appearance, sendButtonText: e.target.value })
                      }
                      className="w-9 h-8 border border-[#DCD4C9] rounded-xs cursor-pointer"
                    />
                    <span className="text-xs font-mono">{appearance.sendButtonText}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Texto Botón Carga Empresas
                  </label>
                  <input
                    type="text"
                    value={appearance.registerInvoiceLabel}
                    onChange={(e) =>
                      setAppearance({ ...appearance, registerInvoiceLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Texto Botón Carga No Venta
                  </label>
                  <input
                    type="text"
                    value={appearance.registerNoVentaLabel}
                    onChange={(e) =>
                      setAppearance({ ...appearance, registerNoVentaLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-3">
              <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9] pb-2">
                Nombres de las Pestañas de Navegación
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TAB_LABEL_FIELDS.map(({ key, label }) => (
                  <div key={key}>
                    <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-0.5">
                      {label}
                    </label>
                    <input
                      type="text"
                      value={appearance.tabLabels?.[key] || ''}
                      onChange={(e) =>
                        setAppearance({
                          ...appearance,
                          tabLabels: {
                            ...appearance.tabLabels,
                            [key]: e.target.value,
                          },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleResetAppearance}
              className="px-4 py-2 bg-white hover:bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#6F6860] flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar Valores Originales
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Guardar Apariencia y Botones
            </button>
          </div>
        </form>
      )}

      {/* ==================================================================== */}
      {/* SUBTAB 3: CÓDIGOS Y REGLAS DRAGONFISH + ANALIZADOR EN VIVO           */}
      {/* ==================================================================== */}
      {subTab === 'dragonfish' && (
        <div className="space-y-5">
          {/* Reglas Activas */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD4C9] pb-3">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
                  Reglas Activas del Lector Dragonfish
                </h4>
                <p className="text-xs text-[#6F6860]">
                  Incluye las mejoras de columna BRUTO (descuentos), % REC + RECIBIDO, omisión de VUELTO y control de duplicados sin Notas de Crédito.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetParserConfig}
                  className="px-3 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#6F6860] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar
                </button>
                <button
                  type="button"
                  onClick={handleSaveParserConfig}
                  className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Guardar Reglas
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  {
                    key: 'useBrutoColumnForDiscount',
                    title: 'Usar columna BRUTO para capturar descuentos',
                    desc: 'Calcula Precio Unitario = BRUTO / Cantidad cuando el reporte incluye columna BRUTO.',
                  },
                  {
                    key: 'acceptPercentRecHeader',
                    title: 'Aceptar encabezado "% REC" + "RECIBIDO"',
                    desc: 'Reconoce el bloque de pagos tanto si dice VALOR + RECIBIDO como % REC + RECIBIDO.',
                  },
                  {
                    key: 'ignoreVueltoLines',
                    title: 'Ignorar filas VUELTO en bloque de pagos',
                    desc: 'Evita restar o duplicar vueltos porque el importe PESOS de Dragonfish ya viene neto.',
                  },
                  {
                    key: 'ignoreCreditNotesInDuplicateCheck',
                    title: 'Ignorar Notas de Crédito (NC / N/C) en duplicados',
                    desc: 'Controla duplicados por LOCAL + FECHA + COMPROBANTE sin marcar falsos positivos en NC.',
                  },
                  {
                    key: 'confirmOnSameDayBranchDuplicate',
                    title: 'Confirmar antes de cargar cierre repetido del mismo día',
                    desc: 'Pide confirmación explícita al vendedor si ya existe un lote para ese Local y Fecha.',
                  },
                ] as const
              ).map(({ key, title, desc }) => (
                <label
                  key={key}
                  className="flex items-start gap-3 p-3 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(parserConfig[key])}
                    onChange={(e) =>
                      setParserConfig({ ...parserConfig, [key]: e.target.checked })
                    }
                    className="mt-0.5 w-4 h-4 accent-[#18231C]"
                  />
                  <div>
                    <div className="text-xs font-black text-[#18231C]">{title}</div>
                    <div className="text-[11px] text-[#6F6860]">{desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Códigos y Palabras Clave Editables */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4">
            <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9] pb-2">
              Códigos Reconocidos (separados por coma)
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Prefijos de Comprobantes
                </label>
                <input
                  type="text"
                  value={tokensToText(parserConfig.comprobantePrefixes)}
                  onChange={(e) =>
                    setParserConfig({
                      ...parserConfig,
                      comprobantePrefixes: textToTokens(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Líneas a Ignorar (ej: CONTROL STOCK, ZOO LOGIC)
                </label>
                <input
                  type="text"
                  value={tokensToText(parserConfig.ignoreLineTokens)}
                  onChange={(e) =>
                    setParserConfig({
                      ...parserConfig,
                      ignoreLineTokens: textToTokens(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold"
                />
              </div>

              {(
                [
                  { key: 'efectivoTokens', label: 'Códigos de EFECTIVO' },
                  { key: 'debitoTokens', label: 'Códigos de DÉBITO' },
                  { key: 'creditoTokens', label: 'Códigos de CRÉDITO / TARJETAS' },
                  { key: 'mercadoPagoTokens', label: 'Códigos de MERCADO PAGO' },
                  { key: 'modoTokens', label: 'Códigos de MODO' },
                  { key: 'cuentaCorrienteTokens', label: 'Códigos de CUENTA CORRIENTE' },
                  { key: 'chequeTokens', label: 'Códigos de CHEQUES / VALORES' },
                ] as Array<{ key: keyof DragonfishPaymentRules; label: string }>
              ).map(({ key, label }) => (
                <div key={key}>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    {label}
                  </label>
                  <input
                    type="text"
                    value={tokensToText(parserConfig.paymentRules[key] || [])}
                    onChange={(e) =>
                      setParserConfig({
                        ...parserConfig,
                        paymentRules: {
                          ...parserConfig.paymentRules,
                          [key]: textToTokens(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Plantilla Editable del Resumen que aparece al enviar el reporte */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD4C9] pb-3">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
                  Plantilla Editable del Resumen de Cierre (al enviar el reporte)
                </h4>
                <p className="text-xs text-[#6F6860] mt-0.5">
                  Personalizá el texto exacto que ven y copian los locales al cerrar la caja. Por defecto los retiros figuran como <strong>Apartado por</strong> (pendiente de entrega) en vez de &ldquo;Se lo llevó&rdquo;.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setParserConfig({
                      ...parserConfig,
                      closingSummaryTemplate: DEFAULT_CLOSING_SUMMARY_TEMPLATE,
                      closingSummaryWithdrawalsLine: DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE,
                      closingSummaryReceivablesLine: DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE,
                    })
                  }
                  className="px-3 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#6F6860] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar texto
                </button>
                <button
                  type="button"
                  onClick={handleSaveParserConfig}
                  className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Guardar Plantilla
                </button>
              </div>
            </div>

            {/* Clickable variables helper */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                Variables disponibles (hacé clic para insertar en el cuerpo principal):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CLOSING_SUMMARY_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() =>
                      setParserConfig({
                        ...parserConfig,
                        closingSummaryTemplate: `${parserConfig.closingSummaryTemplate ?? DEFAULT_CLOSING_SUMMARY_TEMPLATE}${v.token}`,
                      })
                    }
                    className="px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono text-[#18231C] cursor-pointer"
                    title={v.label}
                  >
                    {v.token}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Cuerpo principal del resumen
                  </label>
                  <textarea
                    rows={12}
                    value={parserConfig.closingSummaryTemplate ?? DEFAULT_CLOSING_SUMMARY_TEMPLATE}
                    onChange={(e) =>
                      setParserConfig({
                        ...parserConfig,
                        closingSummaryTemplate: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono leading-relaxed outline-none focus:border-[#18231C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Línea de retiros (solo aparece si hubo retiros apartados ese día)
                  </label>
                  <textarea
                    rows={2}
                    value={
                      parserConfig.closingSummaryWithdrawalsLine ??
                      DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE
                    }
                    onChange={(e) =>
                      setParserConfig({
                        ...parserConfig,
                        closingSummaryWithdrawalsLine: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono outline-none focus:border-[#18231C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                    Línea de Cuenta Corriente (solo aparece si se enviaron facturas a Cta. Cte.)
                  </label>
                  <input
                    type="text"
                    value={
                      parserConfig.closingSummaryReceivablesLine ??
                      DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE
                    }
                    onChange={(e) =>
                      setParserConfig({
                        ...parserConfig,
                        closingSummaryReceivablesLine: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              {/* Live preview */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-black uppercase text-[#6F6860]">
                  Vista previa en vivo (ejemplo con cierre y retiro apartado)
                </label>
                <div className="bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-4">
                  <pre className="whitespace-pre-wrap font-sans text-xs text-[#18231C] leading-relaxed">
                    {(() => {
                      const previewVars = {
                        local: 'MAIPU',
                        fecha: '10/12/2026',
                        comprobantes: 18,
                        items: 42,
                        efectivo: formatARS(245000),
                        debito: formatARS(180000),
                        credito: formatARS(310500),
                        mp: formatARS(95000),
                        modo: formatARS(42000),
                        ctacte: formatARS(120000),
                        cheques: formatARS(0),
                        total: formatARS(992500),
                        retiros_cantidad: 1,
                        retiros_total: formatARS(150000),
                        apartado_por: 'Carolina Gomez',
                        entregado_a: 'Pendiente de entrega',
                        estado_retiros: 'pendiente de entrega',
                        ctacte_nuevas: 2,
                      };
                      const mainPart = renderClosingSummaryTemplate(
                        (parserConfig.closingSummaryTemplate || '').trim() ||
                          DEFAULT_CLOSING_SUMMARY_TEMPLATE,
                        previewVars
                      );
                      const retPart = renderClosingSummaryTemplate(
                        (parserConfig.closingSummaryWithdrawalsLine || '').trim() ||
                          DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE,
                        previewVars
                      );
                      const ccPart = renderClosingSummaryTemplate(
                        (parserConfig.closingSummaryReceivablesLine || '').trim() ||
                          DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE,
                        previewVars
                      );
                      return `${mainPart}\n\n${retPart}\n\n${ccPart}`;
                    })()}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {/* Analizador en Vivo de Pegado Dragonfish */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD4C9] pb-3">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                  <Search className="w-4 h-4 text-[#B86E22]" />
                  Analizador en Vivo: Detectá Códigos Nuevos o Sin Mapear
                </h4>
                <p className="text-xs text-[#6F6860]">
                  Pegá un reporte de Dragonfish de prueba para ver qué reglas se activaron, qué líneas de pago nuevas no tienen código asignado y qué artículos faltan en Lista de Precios.
                </p>
              </div>
              <select
                value={sampleBranch}
                onChange={(e) => setSampleBranch(e.target.value)}
                className="px-3 py-1.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-bold"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={6}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              placeholder="Pegá acá el reporte copiado desde Dragonfish o Excel para analizar sus códigos..."
              className="w-full px-3 py-2 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
            />

            {sampleAnalysis && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                    <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                      Facturas / Artículos
                    </span>
                    <span className="text-sm font-black text-[#18231C]">
                      {sampleAnalysis.invoices.length} fac. / {sampleAnalysis.rows.length} artículos
                    </span>
                  </div>
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                    <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                      Total Neto
                    </span>
                    <span className="text-sm font-black text-[#18231C]">
                      {formatARS(sampleAnalysis.totals.total)}
                    </span>
                  </div>
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                    <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                      Columna BRUTO
                    </span>
                    <span className="text-sm font-black text-[#18231C]">
                      {sampleAnalysis.diagnostics.detectedBrutoColumn ? 'Detectada' : 'No presente'}
                    </span>
                  </div>
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                    <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                      Líneas VUELTO
                    </span>
                    <span className="text-sm font-black text-[#18231C]">
                      {sampleAnalysis.diagnostics.skippedVueltoLines} omitidas
                    </span>
                  </div>
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-2.5">
                    <span className="text-[10px] font-black uppercase text-[#6F6860] block">
                      Nuevos / Sin Mapear
                    </span>
                    <span className="text-sm font-black text-amber-700">
                      {sampleAnalysis.diagnostics.unrecognizedPaymentLines.length} pagos ·{' '}
                      {sampleAnalysis.diagnostics.unmappedProductCodes.length} art.
                    </span>
                  </div>
                </div>

                {/* Líneas de pago nuevas no reconocidas */}
                {sampleAnalysis.diagnostics.unrecognizedPaymentLines.length > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-xs p-4 space-y-2">
                    <div className="text-xs font-black uppercase text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      Líneas de pago nuevas detectadas sin código asignado
                    </div>
                    <div className="space-y-2">
                      {sampleAnalysis.diagnostics.unrecognizedPaymentLines.map((line, i) => (
                        <div
                          key={`${line.lineNumber}-${i}`}
                          className="bg-white border border-amber-200 rounded-xs p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-mono text-[11px] text-[#6F6860]">
                              Línea {line.lineNumber}:
                            </span>{' '}
                            <strong className="text-[#18231C]">{line.text}</strong>{' '}
                            <span className="font-mono font-bold text-amber-800">
                              ({formatARS(line.amount)})
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {(
                              [
                                { key: 'efectivoTokens', label: '+ Efectivo' },
                                { key: 'debitoTokens', label: '+ Débito' },
                                { key: 'creditoTokens', label: '+ Crédito' },
                                { key: 'mercadoPagoTokens', label: '+ MP' },
                                { key: 'modoTokens', label: '+ MODO' },
                                { key: 'cuentaCorrienteTokens', label: '+ Cta Cte' },
                                { key: 'chequeTokens', label: '+ Cheque' },
                              ] as Array<{ key: keyof DragonfishPaymentRules; label: string }>
                            ).map((btn) => (
                              <button
                                key={btn.key}
                                type="button"
                                onClick={() => handleAssignTokenToPaymentRule(line.text, btn.key)}
                                className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer hover:brightness-110"
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Códigos de artículos no mapeados */}
                {sampleAnalysis.diagnostics.unmappedProductCodes.length > 0 && (
                  <div className="bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs p-4 space-y-2">
                    <div className="text-xs font-black uppercase text-[#18231C]">
                      Códigos de artículos que todavía no están en Lista de Precios (
                      {sampleAnalysis.diagnostics.unmappedProductCodes.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                      {sampleAnalysis.diagnostics.unmappedProductCodes.map((p) => (
                        <div
                          key={p.code}
                          className="bg-white border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-mono font-black text-[#B86E22]">{p.code}</span> —{' '}
                          <span className="text-[#18231C]">{p.originalDesc}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
