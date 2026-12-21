import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMExpense,
  DirectCostAllocationScope,
  ExpenseInvoiceRecord,
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  SalesBatchRecord,
} from '../../types';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  subscribeToCRMExpenses,
  subscribeToExpenseInvoices,
  subscribeToSalesBatches,
} from '../../services/firebase';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  formatArs,
  getOrderedPriceSectors,
} from '../../utils/pricingEngine';
import {
  computeRealProfitabilityReport,
  CostPeriodFilter,
  DirectCostAggregationMode,
  ReferencePriceColumn,
} from '../../utils/directCostingEngine';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import {
  AlertTriangle,
  BarChart2,
  ChevronDown,
  ChevronRight,
  Layers,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { ExcelColumnHeader } from '../sales/ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { ExcelColumnDef, useExcelTableFilters } from '../../utils/useExcelTableFilters';

interface CostsMarginAnalysisTabProps {
  cardBg?: string;
  cardBorder?: string;
  expenses?: CRMExpense[];
  invoices?: ExpenseInvoiceRecord[];
  salesBatches?: SalesBatchRecord[];
  priceItems?: PriceListItem[];
  pricingConfig?: PricingModuleConfig;
  branches?: string[];
}

const SCOPE_LABELS: Record<DirectCostAllocationScope, string> = {
  products: 'Producto puntual',
  supplier: 'Por Proveedor',
  sector: 'Por Rubro',
};

const formatArsExact = (value: number): string => {
  const num = Number(value || 0);
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  return `$${num.toLocaleString('es-AR', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
};

const formatMonthLabel = (ym: string): string => {
  const [year, month] = ym.split('-');
  const months = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];
  const idx = parseInt(month, 10) - 1;
  return `${months[idx] || month} ${year}`;
};

export const CostsMarginAnalysisTab: React.FC<CostsMarginAnalysisTabProps> = ({
  cardBg = '#FFFFFF',
  cardBorder = '#DCD4C9',
  expenses: propExpenses,
  invoices: propInvoices,
  salesBatches: propSalesBatches,
  priceItems: propPriceItems,
  pricingConfig: propPricingConfig,
  branches: propBranches = [],
}) => {
  const [localPriceItems, setLocalPriceItems] = useState<PriceListItem[]>([]);
  const [localConfig, setLocalConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );
  const [localExpenses, setLocalExpenses] = useState<CRMExpense[]>([]);
  const [localInvoices, setLocalInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [localSalesBatches, setLocalSalesBatches] = useState<SalesBatchRecord[]>([]);

  // Subscribe only to collections not provided by parent CostsHubView
  useEffect(() => {
    const unsubs: Array<() => void> = [];
    if (!propPriceItems) unsubs.push(subscribeToPriceListItems(setLocalPriceItems));
    if (!propPricingConfig) unsubs.push(subscribeToPricingModuleConfig(setLocalConfig));
    if (!propExpenses) unsubs.push(subscribeToCRMExpenses(setLocalExpenses));
    if (!propInvoices) unsubs.push(subscribeToExpenseInvoices(setLocalInvoices));
    if (!propSalesBatches) unsubs.push(subscribeToSalesBatches(setLocalSalesBatches));
    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [propPriceItems, propPricingConfig, propExpenses, propInvoices, propSalesBatches]);

  const priceItems = propPriceItems ?? localPriceItems;
  const config = propPricingConfig ?? localConfig;
  const expenses = propExpenses ?? localExpenses;
  const invoices = propInvoices ?? localInvoices;
  const salesBatches = propSalesBatches ?? localSalesBatches;

  // Global costing analysis filters
  const [periodFilter, setPeriodFilter] = useState<CostPeriodFilter>('last_90d');
  const [branchFilter, setBranchFilter] = useState<string>('todas');
  const [aggregationMode, setAggregationMode] =
    useState<DirectCostAggregationMode>('weighted_avg');
  const [referencePriceColumn, setReferencePriceColumn] =
    useState<ReferencePriceColumn>('lista');

  // Product table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState<'TODOS' | PriceSectorKey>('TODOS');
  const [supplierFilter, setSupplierFilter] = useState<string>('TODOS');
  const [onlyWithDirectCost, setOnlyWithDirectCost] = useState(false);
  const [onlyWithSales, setOnlyWithSales] = useState(false);
  const [onlyLowMargin, setOnlyLowMargin] = useState(false);
  const [includeHiddenItems, setIncludeHiddenItems] = useState(false);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [showUnlinkedDetails, setShowUnlinkedDetails] = useState(false);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    const addYM = (iso?: string) => {
      if (iso && /^\d{4}-\d{2}/.test(iso)) set.add(iso.slice(0, 7));
    };
    expenses.forEach((e) => addYM(e.date));
    invoices.forEach((i) => addYM(i.paidDate || i.issueDate));
    salesBatches.forEach((b) => {
      addYM(b.dateIso);
      (b.rows || []).forEach((r) => addYM(r.dateIso));
    });
    addYM(new Date().toISOString().slice(0, 10));
    return Array.from(set).sort().reverse();
  }, [expenses, invoices, salesBatches]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>(propBranches);
    expenses.forEach((e) => e.branch && set.add(e.branch));
    invoices.forEach((i) => i.branch && set.add(i.branch));
    salesBatches.forEach((b) => b.branch && set.add(b.branch));
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  }, [propBranches, expenses, invoices, salesBatches]);

  const report = useMemo(
    () =>
      computeRealProfitabilityReport({
        priceItems,
        expenses,
        invoices,
        salesBatches,
        periodFilter,
        branchFilter,
        aggregationMode,
        referencePriceColumn,
        includeHiddenItems,
      }),
    [
      priceItems,
      expenses,
      invoices,
      salesBatches,
      periodFilter,
      branchFilter,
      aggregationMode,
      referencePriceColumn,
      includeHiddenItems,
    ]
  );

  const supplierOptions = useMemo(() => {
    const set = new Set<string>();
    report.productRows.forEach((row) => {
      if (row.item.supplierName) set.add(row.item.supplierName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [report.productRows]);

  const filteredProductRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.productRows
      .filter((row) => {
        if (sectorFilter !== 'TODOS' && row.item.sector !== sectorFilter) return false;
        if (
          supplierFilter !== 'TODOS' &&
          (row.item.supplierName || 'Sin Proveedor') !== supplierFilter
        ) {
          return false;
        }
        if (onlyWithDirectCost && row.directUnitCost <= 0) return false;
        if (onlyWithSales && row.soldUnits <= 0) return false;
        if (onlyLowMargin && row.realGrossMarginPct >= 20) return false;
        if (
          q &&
          !(row.item.code || '').toLowerCase().includes(q) &&
          !(row.item.name || '').toLowerCase().includes(q) &&
          !(row.item.supplierName || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Prioritize products with direct cost or real sales, then lowest real margin first
        if (b.soldRevenue !== a.soldRevenue) return b.soldRevenue - a.soldRevenue;
        if (b.directUnitCost !== a.directUnitCost) return b.directUnitCost - a.directUnitCost;
        return a.realGrossMarginPct - b.realGrossMarginPct;
      });
  }, [
    report.productRows,
    sectorFilter,
    supplierFilter,
    onlyWithDirectCost,
    onlyWithSales,
    onlyLowMargin,
    searchQuery,
  ]);

  const productTableColumns = useMemo<ExcelColumnDef<(typeof filteredProductRows)[number]>[]>(
    () => [
      { key: 'article', label: 'Código / Artículo', getValue: (r) => `${r.item.code} ${r.item.name}`.trim() },
      {
        key: 'sectorSupplier',
        label: 'Rubro · Proveedor',
        getValue: (r) => {
          const sec =
            config.sectorRules?.[r.item.sector]?.shortLabel ||
            DEFAULT_SECTOR_RULES[r.item.sector]?.shortLabel ||
            r.item.sector;
          return `${sec} · ${r.item.supplierName || 'Sin proveedor'}`;
        },
      },
      { key: 'baseCost', label: 'Costo Base', getValue: (r) => String(r.baseUnitCost), isNumeric: true, align: 'right' },
      { key: 'directCost', label: '+ Directo / u.', getValue: (r) => String(r.directUnitCost), isNumeric: true, align: 'right' },
      { key: 'realCost', label: 'Costo Real / u.', getValue: (r) => String(r.realUnitCost), isNumeric: true, align: 'right' },
      { key: 'price', label: 'Precio Ref.', getValue: (r) => String(r.referencePrice), isNumeric: true, align: 'right' },
      { key: 'margin', label: 'Mg. Base → Real', getValue: (r) => String(r.realGrossMarginPct), isNumeric: true, align: 'right' },
      { key: 'profit', label: 'Ganancia / u.', getValue: (r) => String(r.unitNetProfit), isNumeric: true, align: 'right' },
      { key: 'sales', label: 'Ventas Período', getValue: (r) => String(r.soldRevenue), isNumeric: true, align: 'right' },
    ],
    [config.sectorRules]
  );

  const productTable = useExcelTableFilters(filteredProductRows, productTableColumns, {
    variant: 'dark',
    defaultThClassName: 'p-2.5 text-[10px] font-black uppercase',
  });

  const hasActiveProductFilters =
    sectorFilter !== 'TODOS' ||
    supplierFilter !== 'TODOS' ||
    onlyWithDirectCost ||
    onlyWithSales ||
    onlyLowMargin ||
    searchQuery.trim() !== '';

  const { incomeStatement, summaryStats, indirectByCategory, directRanking } = report;
  const priceColLabel =
    referencePriceColumn === 'publico'
      ? 'Público'
      : referencePriceColumn === 'empSinIva'
        ? 'Emp. s/IVA'
        : 'Lista';

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header & Global Analysis Controls */}
      <div
        style={{ backgroundColor: cardBg, borderColor: cardBorder }}
        className="border rounded-xs p-4 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-[#B9522F]" />
              Rentabilidad Real & Costo Unitario (Directos + Indirectos)
            </h3>
            <p className="text-[11px] text-[#6F6860] mt-0.5">
              Cruza Listas de Precios en modo solo lectura con Costos Directos acumulados por unidad, Ventas Reales y Gastos Indirectos separados.
            </p>
          </div>

          {/* Criterio Envíos Directos */}
          <div className="inline-flex border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] p-0.5 shrink-0">
            <button
              type="button"
              id="btn-agg-weighted"
              onClick={() => setAggregationMode('weighted_avg')}
              className={`px-2.5 py-1 text-[11px] font-bold rounded-xs cursor-pointer transition-colors ${
                aggregationMode === 'weighted_avg'
                  ? 'bg-[#18231C] text-white'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              Promedio ponderado
            </button>
            <button
              type="button"
              id="btn-agg-latest"
              onClick={() => setAggregationMode('latest')}
              className={`px-2.5 py-1 text-[11px] font-bold rounded-xs cursor-pointer transition-colors ${
                aggregationMode === 'latest'
                  ? 'bg-[#18231C] text-white'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              Último envío
            </button>
          </div>
        </div>

        {/* Period, Branch, Price Column */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-[#ECE5DC]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              id="select-profit-period"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none cursor-pointer"
            >
              <option value="this_month">Este mes</option>
              <option value="last_90d">Últimos 90 días</option>
              <option value="all">Todo el histórico</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>

            <select
              id="select-profit-branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none cursor-pointer"
            >
              <option value="todas">Sucursal: Todas</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {fixUtf8Encoding(b)}
                </option>
              ))}
            </select>

            <select
              id="select-profit-price-col"
              value={referencePriceColumn}
              onChange={(e) => setReferencePriceColumn(e.target.value as ReferencePriceColumn)}
              className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none cursor-pointer"
            >
              <option value="lista">Precio ref.: Lista</option>
              <option value="publico">Precio ref.: Público</option>
              <option value="empSinIva">Precio ref.: Emp. s/IVA</option>
            </select>
          </div>

          <div className="text-[11px] font-mono tabular-nums text-[#6F6860]">
            {summaryStats.totalProductsAnalyzed} art. en lista ·{' '}
            {summaryStats.productsWithDirectCost} con costo directo ·{' '}
            {summaryStats.productsWithRealSales} con ventas reales
          </div>
        </div>
      </div>

      {/* ESTADO DE RESULTADOS REAL (4 KPIs — Margen Bruto Real y Gastos Indirectos Separados) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Ventas Reales Vinculadas
          </span>
          <span className="text-xl font-mono font-black tabular-nums text-[#18231C] block">
            {formatArs(incomeStatement.linkedSalesRevenue)}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#6F6860] block">
            {incomeStatement.linkedUnitsSold.toLocaleString('es-AR')} u. ·{' '}
            {incomeStatement.linkedRowCount.toLocaleString('es-AR')} línea(s)
          </span>
        </div>

        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860]">
              Margen Bruto Real
            </span>
            <span className="text-xs font-mono font-bold tabular-nums text-emerald-700">
              {incomeStatement.linkedGrossMarginPct}%
            </span>
          </div>
          <span
            className={`text-xl font-mono font-black tabular-nums block ${
              incomeStatement.linkedGrossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatArs(incomeStatement.linkedGrossProfit)}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#6F6860] block">
            Base {formatArs(incomeStatement.linkedBaseCost)} · Directos{' '}
            {formatArs(incomeStatement.linkedDirectCost)}
          </span>
        </div>

        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Gastos Indirectos Separados
          </span>
          <span className="text-xl font-mono font-black tabular-nums text-[#18231C] block">
            {formatArs(incomeStatement.indirectTotal)}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#6F6860] block">
            {incomeStatement.indirectCount} reg. estructura · sin prorratear
          </span>
        </div>

        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] whitespace-nowrap">
              Ganancia Neta Real
            </span>
            <span className="text-[11px] font-mono font-bold tabular-nums text-[#6F6860] whitespace-nowrap">
              Cob. {incomeStatement.indirectCoveragePct}%
            </span>
          </div>
          <span
            className={`text-xl font-mono font-black tabular-nums block ${
              incomeStatement.netOperatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatArs(incomeStatement.netOperatingProfit)}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#6F6860] block">
            Margen Bruto − Indirectos ({incomeStatement.netOperatingMarginPct}% s/ventas)
          </span>
        </div>
      </div>

      {/* VENTAS SIN VINCULAR (Aisladas limpiamente para no distorsionar márgenes) */}
      {incomeStatement.unlinkedSales.rowCount > 0 && (
        <div
          id="unlinked-sales-panel"
          className="border border-amber-300 bg-amber-50/50 rounded-xs p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="text-xs font-bold text-[#18231C] block">
                  Ventas sin vincular a Lista de Precios:{' '}
                  <span className="font-mono tabular-nums">
                    {incomeStatement.unlinkedSales.rowCount.toLocaleString('es-AR')} fila(s) ·{' '}
                    {incomeStatement.unlinkedSales.totalUnits.toLocaleString('es-AR')} u. ·{' '}
                    {formatArs(incomeStatement.unlinkedSales.totalRevenue)}
                  </span>
                </span>
                <span className="text-[11px] text-[#6F6860] block">
                  Se muestran aparte (incluye devoluciones o códigos que no figuran en Listas de Precios) para no distorsionar el Margen Bruto Real.
                </span>
              </div>
            </div>

            <button
              type="button"
              id="btn-toggle-unlinked-sales"
              onClick={() => setShowUnlinkedDetails((prev) => !prev)}
              className="px-2.5 py-1.5 text-[11px] font-bold border border-amber-400 bg-white hover:bg-amber-50 text-[#18231C] rounded-xs flex items-center gap-1 cursor-pointer shrink-0"
            >
              {showUnlinkedDetails ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> Ocultar detalle
                </>
              ) : (
                <>
                  <ChevronRight className="w-3.5 h-3.5" /> Ver ventas sin vincular
                </>
              )}
            </button>
          </div>

          {showUnlinkedDetails && (
            <div className="border border-[#DCD4C9] rounded-xs bg-white overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase text-[#6F6860] sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5 text-left">Fecha</th>
                    <th className="py-2 px-2.5 text-left">Sucursal</th>
                    <th className="py-2 px-2.5 text-left">Código</th>
                    <th className="py-2 px-2.5 text-left">Detalle</th>
                    <th className="py-2 px-2.5 text-right">Cant.</th>
                    <th className="py-2 px-2.5 text-right">Precio Unit.</th>
                    <th className="py-2 px-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {incomeStatement.unlinkedSales.rows.slice(0, 120).map((r) => (
                    <tr key={r.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-1.5 px-2.5 font-mono text-[#6F6860] whitespace-nowrap">
                        {r.dateIso || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-[#4A453F] whitespace-nowrap">
                        {fixUtf8Encoding(r.local)}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono font-bold text-[#18231C] whitespace-nowrap">
                        {r.codigo}
                      </td>
                      <td className="py-1.5 px-2.5 text-[#18231C]">
                        <span>{fixUtf8Encoding(r.detalle)}</span>
                        {r.isReturnOrAdjustment && (
                          <span className="ml-1.5 text-[10px] font-bold uppercase text-amber-800">
                            · Devolución / Ajuste
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                        {r.cantidad}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                        {formatArs(r.precioUnitario)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono font-bold tabular-nums text-[#18231C]">
                        {formatArs(r.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MATRIZ DE COSTO REAL UNITARIO POR PRODUCTO */}
      <div
        style={{ backgroundColor: cardBg, borderColor: cardBorder }}
        className="border rounded-xs p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#B9522F]" />
              Costo Real Unitario por Producto (Base + Capas Directas Acumulativas)
            </h4>
            <p className="text-[11px] text-[#6F6860]">
              Hacé clic en cualquier producto para ver el desglose exacto de sus capas directas (Producto + Proveedor + Rubro) y su resultado en ventas reales.
            </p>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#6F6860]">
            Mg. Base prom: <strong className="text-[#18231C]">{summaryStats.avgBaseMarginPct}%</strong> ·
            Mg. Real prom: <strong className="text-emerald-700">{summaryStats.avgRealMarginPct}%</strong> ·
            Alertas &lt;20%:{' '}
            <strong className={summaryStats.lowRealMarginCount > 0 ? 'text-rose-700' : 'text-emerald-700'}>
              {summaryStats.lowRealMarginCount}
            </strong>
          </div>
        </div>

        {/* Filter toolbar */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar código, artículo o proveedor..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs bg-white text-[#18231C] outline-none focus:border-[#B9522F]"
              />
            </div>

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value as 'TODOS' | PriceSectorKey)}
              className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-bold bg-white text-[#18231C] cursor-pointer"
            >
              <option value="TODOS">Todos los rubros</option>
              {getOrderedPriceSectors(config).map((s) => {
                const r = config.sectorRules?.[s] || DEFAULT_SECTOR_RULES[s];
                return (
                  <option key={s} value={s}>
                    {r?.label || s}
                  </option>
                );
              })}
            </select>

            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-bold bg-white text-[#18231C] cursor-pointer"
            >
              <option value="TODOS">Todos los proveedores</option>
              {supplierOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-3.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#18231C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithDirectCost}
                  onChange={(e) => setOnlyWithDirectCost(e.target.checked)}
                  className="accent-[#B9522F]"
                />
                Con directos
              </label>

              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#18231C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithSales}
                  onChange={(e) => setOnlyWithSales(e.target.checked)}
                  className="accent-[#18231C]"
                />
                Vendidos
              </label>

              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#18231C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyLowMargin}
                  onChange={(e) => setOnlyLowMargin(e.target.checked)}
                  className="accent-[#B9522F]"
                />
                Mg. real &lt;20%
              </label>

              <label className="flex items-center gap-1.5 text-xs text-[#6F6860] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHiddenItems}
                  onChange={(e) => setIncludeHiddenItems(e.target.checked)}
                  className="accent-[#18231C]"
                />
                Ocultos
              </label>

              {hasActiveProductFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSectorFilter('TODOS');
                    setSupplierFilter('TODOS');
                    setOnlyWithDirectCost(false);
                    setOnlyWithSales(false);
                    setOnlyLowMargin(false);
                  }}
                  className="px-2 py-1 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] text-[11px] font-bold text-[#6F6860] hover:text-[#18231C] flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Limpiar
                </button>
              )}
            </div>

            <span className="text-[11px] font-mono text-[#6F6860] tabular-nums">
              {filteredProductRows.length.toLocaleString('es-AR')} artículo(s)
            </span>
          </div>
        </div>

        {/* Product Matrix Table */}
        <div className="border border-[#DCD4C9] rounded-xs overflow-hidden">
          <ExcelTableFilterBar table={productTable} totalCount={filteredProductRows.length} />
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#18231C] text-[#F5F2EC] sticky top-0 z-10">
                <tr>
                  <ExcelColumnHeader {...productTable.getHeaderProps('article')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('sectorSupplier')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('baseCost')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('directCost')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('realCost')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('price', { label: `Precio ${priceColLabel}` })} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('margin')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('profit')} />
                  <ExcelColumnHeader {...productTable.getHeaderProps('sales')} />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD4C9]/60">
                {productTable.rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-xs text-[#6F6860]">
                      No hay artículos para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  productTable.rows.slice(0, 300).map((row) => {
                  const isExpanded = expandedProductId === row.item.id;
                  const isLow = row.realGrossMarginPct < 20;
                  const secLabel =
                    config.sectorRules?.[row.item.sector]?.shortLabel ||
                    DEFAULT_SECTOR_RULES[row.item.sector]?.shortLabel ||
                    row.item.sector;

                  return (
                    <React.Fragment key={row.item.id}>
                      <tr
                        onClick={() =>
                          setExpandedProductId((prev) =>
                            prev === row.item.id ? null : row.item.id
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-[#FAF8F5]'
                            : isLow
                              ? 'bg-rose-50/40 hover:bg-rose-50/70'
                              : 'hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <td className="p-2">
                          <div className="flex items-start gap-1.5">
                            <span className="mt-0.5 text-[#6F6860]">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                            <div>
                              <span className="font-mono font-bold text-[#18231C]">
                                {row.item.code}
                              </span>
                              <span className="block text-[11px] text-[#6F6860] line-clamp-1">
                                {row.item.name}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="p-2 text-[11px] text-[#6F6860] whitespace-nowrap">
                          <span className="font-semibold text-[#18231C]">{secLabel}</span>
                          <span className="block text-[10px]">
                            {row.item.supplierName || 'Sin proveedor'}
                          </span>
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-[#4A453F] whitespace-nowrap">
                          {formatArsExact(row.costoBase)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.directUnitCost > 0 ? (
                            <div>
                              <span className="font-bold text-[#B9522F]">
                                +{formatArsExact(row.directUnitCost)}
                              </span>
                              <span className="block text-[10px] text-[#6F6860]">
                                {row.directBreakdown.length} capa(s)
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#6F6860]">—</span>
                          )}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-black text-[#18231C] whitespace-nowrap">
                          {formatArsExact(row.realUnitCost)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-[#18231C] whitespace-nowrap">
                          {formatArs(row.referencePrice)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-[#6F6860]">{row.baseGrossMarginPct}% → </span>
                          <span
                            className={`font-black inline-flex items-center gap-0.5 ${
                              isLow ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {isLow && <AlertTriangle className="w-3 h-3" />}
                            {row.realGrossMarginPct}%
                          </span>
                        </td>
                        <td
                          className={`p-2 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            row.realGrossProfitPerUnit >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {formatArsExact(row.realGrossProfitPerUnit)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.soldUnits > 0 ? (
                            <div>
                              <span className="font-bold text-[#18231C]">
                                {row.soldUnits} u.
                              </span>
                              <span className="block text-[10px] text-[#6F6860]">
                                {formatArs(row.soldRevenue)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#6F6860]">—</span>
                          )}
                        </td>
                      </tr>

                      {/* Expanded Additive Direct Cost Breakdown + Real Sales Summary */}
                      {isExpanded && (
                        <tr className="bg-[#FAF8F5]">
                          <td colSpan={9} className="p-3 border-t border-[#DCD4C9]">
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                              {/* Additive Direct Cost Layers */}
                              <div className="lg:col-span-2 bg-white border border-[#DCD4C9] rounded-xs p-3 space-y-2">
                                <div className="flex items-center justify-between border-b border-[#ECE5DC] pb-1.5">
                                  <span className="text-[10px] font-black uppercase tracking-wider text-[#18231C]">
                                    Capas Acumulativas de Costo Directo ({aggregationMode === 'weighted_avg' ? 'Promedio ponderado' : 'Último envío'})
                                  </span>
                                  <span className="text-[11px] font-mono font-bold text-[#B9522F]">
                                    Total directo: +{formatArsExact(row.directUnitCost)} / u.
                                  </span>
                                </div>
                                {row.directBreakdown.length === 0 ? (
                                  <p className="text-[11px] text-[#6F6860]">
                                    Este artículo no tiene costos directos imputados en el período seleccionado. Cargá fletes o gastos directos en Costos y Ventas o Facturas.
                                  </p>
                                ) : (
                                  <table className="w-full text-[11px]">
                                    <thead className="text-[10px] uppercase text-[#6F6860] border-b border-[#ECE5DC]">
                                      <tr>
                                        <th className="py-1 text-left">Capa</th>
                                        <th className="py-1 text-left">Transporte / Concepto</th>
                                        <th className="py-1 text-right">Envíos</th>
                                        <th className="py-1 text-right">Unidades</th>
                                        <th className="py-1 text-right">IVA</th>
                                        <th className="py-1 text-right">Costo / u.</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#ECE5DC]">
                                      {row.directBreakdown.map((layer) => (
                                        <tr key={layer.groupKey}>
                                          <td className="py-1.5 font-semibold text-[#18231C]">
                                            {SCOPE_LABELS[layer.scope]}
                                          </td>
                                          <td className="py-1.5 text-[#4A453F]">
                                            {layer.transportOrConcept}
                                            <span className="text-[10px] text-[#6F6860] ml-1">
                                              · {layer.category}
                                            </span>
                                          </td>
                                          <td className="py-1.5 text-right font-mono tabular-nums">
                                            {layer.shipmentCount}
                                          </td>
                                          <td className="py-1.5 text-right font-mono tabular-nums">
                                            {layer.totalUnits} u.
                                          </td>
                                          <td className="py-1.5 text-right text-[10px] text-[#6F6860]">
                                            {layer.excludeVat21 ? 'Neto s/IVA 21%' : 'Monto total'}
                                          </td>
                                          <td className="py-1.5 text-right font-mono font-bold tabular-nums text-[#B9522F]">
                                            +{formatArsExact(layer.unitCost)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                )}
                              </div>

                              {/* Real Sales & Real Gross Profit for this product */}
                              <div className="bg-white border border-[#DCD4C9] rounded-xs p-3 space-y-1.5 text-xs">
                                <span className="text-[10px] font-black uppercase tracking-wider text-[#18231C] block border-b border-[#ECE5DC] pb-1.5">
                                  Resultado en Ventas Reales
                                </span>
                                <div className="flex justify-between text-[#4A453F]">
                                  <span>Unidades vendidas:</span>
                                  <span className="font-mono font-bold tabular-nums text-[#18231C]">
                                    {row.soldUnits} u.
                                  </span>
                                </div>
                                <div className="flex justify-between text-[#4A453F]">
                                  <span>Precio real prom.:</span>
                                  <span className="font-mono font-bold tabular-nums text-[#18231C]">
                                    {row.soldUnits > 0 ? formatArsExact(row.avgRealSalePrice) : '—'}
                                  </span>
                                </div>
                                <div className="flex justify-between text-[#4A453F]">
                                  <span>Facturación período:</span>
                                  <span className="font-mono font-bold tabular-nums text-[#18231C]">
                                    {formatArs(row.soldRevenue)}
                                  </span>
                                </div>
                                <div className="flex justify-between text-[#4A453F]">
                                  <span>Costo real total vendido:</span>
                                  <span className="font-mono font-bold tabular-nums text-[#18231C]">
                                    {formatArs(row.linkedBaseCostTotal + row.linkedDirectCostTotal)}
                                  </span>
                                </div>
                                <div className="flex justify-between pt-1.5 border-t border-[#ECE5DC]">
                                  <span className="font-bold text-[#18231C]">Ganancia bruta real:</span>
                                  <span
                                    className={`font-mono font-black tabular-nums ${
                                      row.linkedRealGrossProfit >= 0
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                    }`}
                                  >
                                    {formatArs(row.linkedRealGrossProfit)}
                                    {row.linkedRealGrossMarginPct !== null
                                      ? ` (${row.linkedRealGrossMarginPct}%)`
                                      : ''}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </div>
      </div>

      {/* SECCIÓN INFERIOR: 2 COLUMNAS (Indirectos Separados + Ranking de Directos) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Gastos Indirectos Separados */}
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[#ECE5DC] pb-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                Gastos Indirectos de Estructura (Separados)
              </h4>
              <p className="text-[11px] text-[#6F6860]">
                No se prorratean en el costo unitario; se cubren con el Margen Bruto Real.
              </p>
            </div>
            <span className="text-sm font-mono font-black tabular-nums text-[#18231C]">
              {formatArs(incomeStatement.indirectTotal)}
            </span>
          </div>

          {indirectByCategory.length === 0 ? (
            <p className="text-xs text-[#6F6860] py-4 text-center">
              No hay gastos indirectos registrados para este período y sucursal.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] font-bold uppercase text-[#6F6860] border-b border-[#ECE5DC]">
                  <tr>
                    <th className="py-1.5 text-left">Categoría</th>
                    <th className="py-1.5 text-left">Tipo</th>
                    <th className="py-1.5 text-right">Reg.</th>
                    <th className="py-1.5 text-right">Total</th>
                    <th className="py-1.5 text-right">% Ventas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {indirectByCategory.map((cat) => (
                    <tr key={`${cat.category}-${cat.type}`}>
                      <td className="py-2 font-semibold text-[#18231C]">
                        {fixUtf8Encoding(cat.category)}
                      </td>
                      <td className="py-2 text-[11px] text-[#6F6860]">{cat.type}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-[#6F6860]">
                        {cat.count}
                      </td>
                      <td className="py-2 text-right font-mono font-bold tabular-nums text-[#18231C]">
                        {formatArs(cat.amount)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[#6F6860]">
                        {cat.pctOfLinkedSales}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Ranking de Costos Directos por Transporte / Concepto */}
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[#ECE5DC] pb-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#B9522F]" />
                Costos Directos por Transporte / Concepto
              </h4>
              <p className="text-[11px] text-[#6F6860]">
                Distribución unitaria real por proveedor, rubro o producto puntual.
              </p>
            </div>
            <span className="text-sm font-mono font-black tabular-nums text-[#B9522F]">
              {formatArs(incomeStatement.directTotalComputable)}
            </span>
          </div>

          {directRanking.length === 0 ? (
            <div className="py-5 text-center space-y-1">
              <p className="text-xs font-semibold text-[#18231C]">
                Todavía no hay costos directos imputados en este período.
              </p>
              <p className="text-[11px] text-[#6F6860]">
                Al cargar un flete, transporte o gasto en Costos y Ventas o Facturas, elegí &ldquo;Directo (A Productos)&rdquo; e indicá las unidades del envío.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] font-bold uppercase text-[#6F6860] border-b border-[#ECE5DC]">
                  <tr>
                    <th className="py-1.5 text-left">Transporte / Destino</th>
                    <th className="py-1.5 text-right">Envíos</th>
                    <th className="py-1.5 text-right">Unidades</th>
                    <th className="py-1.5 text-right">Computable</th>
                    <th className="py-1.5 text-right">Prom. $/u</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {directRanking.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2">
                        <span className="font-bold text-[#18231C] block">
                          {fixUtf8Encoding(row.concept)}
                        </span>
                        <span className="text-[10px] text-[#6F6860] block">
                          {SCOPE_LABELS[row.scope]} · {fixUtf8Encoding(row.targetLabel)}
                          {row.hasVatDiscount ? ' · Neto s/IVA 21%' : ''}
                        </span>
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[#6F6860]">
                        {row.entriesCount}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[#18231C]">
                        {row.totalUnits.toLocaleString('es-AR')} u.
                      </td>
                      <td className="py-2 text-right font-mono font-bold tabular-nums text-[#18231C]">
                        {formatArs(row.totalComputableAmount)}
                      </td>
                      <td className="py-2 text-right font-mono font-black tabular-nums text-[#B9522F]">
                        +{formatArsExact(row.avgUnitCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
