import React from 'react';
import {
  CustomSalesChartConfig,
  CustomSalesChartGroupBy,
  CustomSalesChartMetric,
  SalesGeneralRow,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import { TrendingDown, TrendingUp } from 'lucide-react';
import {
  resolveCanonicalSellerName,
  TeamAccountMember,
} from '../../utils/teamAccountsRules';

export const CUSTOM_CHART_GROUP_OPTIONS_VENTAS: Array<{
  value: CustomSalesChartGroupBy;
  label: string;
}> = [
  { value: 'local', label: 'Local / Sucursal' },
  { value: 'vendedor', label: 'Vendedor' },
  { value: 'mesYm', label: 'Mes / Año' },
  { value: 'anio', label: 'Año' },
  { value: 'producto', label: 'Artículo / Producto' },
  { value: 'cliente', label: 'Cliente' },
  { value: 'tipoCliente', label: 'Tipo Cliente (Salón vs Empresa)' },
  { value: 'tipoEmpresa', label: 'Tipo de Empresa (Nueva vs Histórica)' },
  { value: 'medioPago', label: 'Medio de Pago' },
  { value: 'dia', label: 'Día de la Semana' },
  { value: 'horaGraf', label: 'Hora del Día' },
];

export const CUSTOM_CHART_GROUP_OPTIONS_NO_VENTAS: Array<{
  value: CustomSalesChartGroupBy;
  label: string;
}> = [
  { value: 'razon', label: 'Razón de No Compra' },
  { value: 'sector', label: 'Sector de Producto' },
  { value: 'local', label: 'Local / Sucursal' },
  { value: 'vendedor', label: 'Vendedor' },
  { value: 'producto', label: 'Artículo Consultado' },
  { value: 'mesYm', label: 'Mes / Año' },
  { value: 'anio', label: 'Año' },
  { value: 'horaGraf', label: 'Hora del Día' },
];

export const CUSTOM_CHART_METRIC_OPTIONS_VENTAS: Array<{
  value: CustomSalesChartMetric;
  label: string;
}> = [
  { value: 'total', label: 'Total Facturado ($)' },
  { value: 'cantidad', label: 'Unidades / Prendas Vendidas' },
  { value: 'tickets', label: 'Cantidad de Tickets / Facturas' },
  { value: 'ticketPromedio', label: 'Ticket Promedio ($)' },
];

export const CUSTOM_CHART_QUICK_PRESETS: Array<Omit<CustomSalesChartConfig, 'id' | 'createdAt'>> = [
  {
    title: 'Variación % Mensual (MoM)',
    subtitle: 'Aumento o disminución % mes contra mes anterior',
    targetTemplate: 'plantilla3',
    source: 'ventas',
    chartType: 'vertical_bars',
    groupBy: 'mesYm',
    metric: 'total',
    comparisonMode: 'mom_pct',
    yearFilter: 'TODOS',
    sortOrder: 'chrono',
    topLimit: 0,
    width: 'full',
  },
  {
    title: 'Variación % por Sucursal (Mes Actual vs Anterior)',
    subtitle: 'Comparativo porcentual entre el último mes y el previo',
    targetTemplate: 'plantilla3',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'local',
    metric: 'total',
    comparisonMode: 'mom_pct',
    yearFilter: 'TODOS',
    sortOrder: 'desc',
    topLimit: 0,
    width: 'half',
  },
  {
    title: 'Comparativa Facturación por Año',
    subtitle: 'Evolución acumulada anual',
    targetTemplate: 'plantilla3',
    source: 'ventas',
    chartType: 'vertical_bars',
    groupBy: 'anio',
    metric: 'total',
    comparisonMode: 'none',
    yearFilter: 'TODOS',
    sortOrder: 'chrono',
    topLimit: 0,
    width: 'half',
  },
  {
    title: 'Empresas Nuevas vs Históricas',
    subtitle: 'Participación corporativa por tipo de empresa',
    targetTemplate: 'plantilla1',
    source: 'ventas',
    chartType: 'donut',
    groupBy: 'tipoEmpresa',
    metric: 'total',
    comparisonMode: 'none',
    clientTypeFilter: 'Empresa',
    yearFilter: 'TODOS',
    topLimit: 10,
    width: 'half',
  },
  {
    title: 'Top 15 Clientes por Facturación',
    subtitle: 'Principales cuentas facturadas',
    targetTemplate: 'plantilla1',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'cliente',
    metric: 'total',
    comparisonMode: 'none',
    yearFilter: 'TODOS',
    topLimit: 15,
    width: 'half',
  },
  {
    title: 'No Ventas por Vendedor',
    subtitle: 'Oportunidades registradas sin compra',
    targetTemplate: 'plantilla2',
    source: 'no_ventas',
    chartType: 'bars',
    groupBy: 'vendedor',
    metric: 'noVentasCount',
    comparisonMode: 'none',
    yearFilter: 'TODOS',
    topLimit: 10,
    width: 'half',
  },
];

const CHART_PALETTE = [
  '#FDB813',
  '#FFE066',
  '#38BDF8',
  '#34D399',
  '#F472B6',
  '#FB923C',
  '#A78BFA',
  '#EAB308',
  '#94A3B8',
  '#F87171',
];

const PAYMENT_LABELS: Array<{ key: keyof SalesGeneralRow; label: string }> = [
  { key: 'efectivo', label: 'EFECTIVO' },
  { key: 'debito', label: 'DÉBITO' },
  { key: 'credito', label: 'CRÉDITO' },
  { key: 'mercadoPago', label: 'MERCADO PAGO' },
  { key: 'modo', label: 'MODO' },
  { key: 'cuentaCorriente', label: 'CUENTA CORRIENTE' },
  { key: 'cheque', label: 'CHEQUE' },
];

export const formatChartNumber = (val: number, decimals = 0): string =>
  new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);

export const formatMetricValue = (metric: CustomSalesChartMetric, val: number): string => {
  if (metric === 'total' || metric === 'ticketPromedio') return formatARS(val);
  return formatChartNumber(val, 0);
};

export interface CustomChartItem {
  key: string;
  label: string;
  value: number;
  baseValue?: number;
  delta?: number;
  pctChange?: number | null;
  tickets?: number;
  units?: number;
}

const applyConfigRowFilters = (
  cfg: CustomSalesChartConfig,
  salesRows: SalesGeneralRow[],
  noVentaRows: SalesNoVentaRecord[],
  skipYearFilter = false
): { sales: SalesGeneralRow[]; noVentas: SalesNoVentaRecord[] } => {
  const yearFilter = !skipYearFilter && cfg.yearFilter && cfg.yearFilter !== 'TODOS' ? cfg.yearFilter : '';
  const branchFilter = cfg.branchFilter && cfg.branchFilter !== 'TODOS' ? normalizeSalesLocal(cfg.branchFilter) : '';
  const clientType = cfg.clientTypeFilter && cfg.clientTypeFilter !== 'TODOS' ? cfg.clientTypeFilter : '';

  const sales = salesRows.filter((r) => {
    if (yearFilter && !String(r.dateIso || '').startsWith(yearFilter)) return false;
    if (branchFilter && normalizeSalesLocal(r.local) !== branchFilter) return false;
    if (clientType && r.tipoCliente !== clientType) return false;
    return true;
  });

  const noVentas = noVentaRows.filter((nv) => {
    if (yearFilter && !String(nv.dateIso || '').startsWith(yearFilter)) return false;
    if (branchFilter && normalizeSalesLocal(nv.local) !== branchFilter) return false;
    return true;
  });

  return { sales, noVentas };
};

export const computeCustomChartData = (
  cfg: CustomSalesChartConfig,
  rawSalesRows: SalesGeneralRow[],
  rawNoVentaRows: SalesNoVentaRecord[],
  skipYearFilter = false,
  staffAccounts: TeamAccountMember[] = []
): CustomChartItem[] => {
  const { sales: salesRows, noVentas: noVentaRows } = applyConfigRowFilters(
    cfg,
    rawSalesRows,
    rawNoVentaRows,
    skipYearFilter
  );

  if (cfg.source === 'no_ventas') {
    const map = new Map<string, CustomChartItem>();
    noVentaRows.forEach((nv) => {
      let key = '';
      let label = '';
      switch (cfg.groupBy) {
        case 'local':
          key = normalizeSalesLocal(nv.local);
          label = key;
          break;
        case 'vendedor':
          key = resolveCanonicalSellerName(nv.vendedor, staffAccounts, {
            fallback: 'Sin vendedor',
            includeBranchLabels: false,
          });
          label = key;
          break;
        case 'anio':
          key = (nv.dateIso || '').slice(0, 4) || 'S/D';
          label = key;
          break;
        case 'mesYm':
          key = (nv.dateIso || '').slice(0, 7) || 'S/D';
          label = key;
          break;
        case 'horaGraf':
          key = String(nv.horaGraf || '').trim().padStart(2, '0');
          label = key ? `${key}hs` : 'S/D';
          break;
        case 'producto':
          key = (nv.articulo || nv.codigo || 'Sin detalle').trim().toUpperCase();
          label = key;
          break;
        case 'sector':
          key = (nv.sector || 'GENERAL').trim().toUpperCase();
          label = key;
          break;
        case 'razon':
        default:
          key = (nv.razon || 'SIN MOTIVO').trim().toUpperCase();
          label = key;
          break;
      }
      if (!key) return;
      const prev = map.get(key) || { key, label, value: 0 };
      prev.value += 1;
      map.set(key, prev);
    });

    const list = Array.from(map.values());
    if (
      cfg.sortOrder === 'chrono' ||
      (!cfg.sortOrder &&
        (cfg.groupBy === 'mesYm' || cfg.groupBy === 'anio' || cfg.groupBy === 'horaGraf'))
    ) {
      list.sort((a, b) => a.key.localeCompare(b.key));
    } else if (cfg.sortOrder === 'asc') {
      list.sort((a, b) => a.value - b.value);
    } else {
      list.sort((a, b) => b.value - a.value);
    }
    return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
  }

  // Fuente: Ventas
  if (cfg.groupBy === 'medioPago') {
    const totals = new Map<string, number>();
    PAYMENT_LABELS.forEach((p) => totals.set(p.label, 0));
    salesRows.forEach((r) => {
      PAYMENT_LABELS.forEach((p) => {
        totals.set(p.label, (totals.get(p.label) || 0) + (Number(r[p.key]) || 0));
      });
    });
    const list: CustomChartItem[] = Array.from(totals.entries())
      .map(([label, value]) => ({ key: label, label, value }))
      .filter((x) => Math.abs(x.value) > 0.01);
    if (cfg.sortOrder === 'asc') list.sort((a, b) => a.value - b.value);
    else list.sort((a, b) => b.value - a.value);
    return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
  }

  const buckets = new Map<
    string,
    { key: string; label: string; total: number; units: number; tickets: Set<string> }
  >();

  salesRows.forEach((r) => {
    let key = '';
    let label = '';
    switch (cfg.groupBy) {
      case 'local':
        key = normalizeSalesLocal(r.local);
        label = key;
        break;
      case 'vendedor':
        key = resolveCanonicalSellerName(r.vendedor, staffAccounts, {
          fallback: 'General',
          includeBranchLabels: false,
        });
        label = key;
        break;
      case 'anio':
        key = (r.dateIso || '').slice(0, 4) || 'S/D';
        label = key;
        break;
      case 'mesYm':
        key = (r.dateIso || '').slice(0, 7) || 'S/D';
        label = r.mesAnio || key;
        break;
      case 'producto':
        key = (r.detalle || r.codigo || 'Sin detalle').trim().toUpperCase();
        label = key;
        break;
      case 'cliente':
        key = (r.cliente || 'Consumidor Final').trim().toUpperCase();
        label = key;
        break;
      case 'tipoCliente':
        key = r.tipoCliente === 'Empresa' ? 'Empresa' : 'Salón';
        label = key;
        break;
      case 'tipoEmpresa':
        key = r.tipoEmpresa ? r.tipoEmpresa : r.tipoCliente === 'Empresa' ? 'EMPRESA SIN CLASIFICAR' : 'SALÓN';
        label = key;
        break;
      case 'dia':
        key = r.dia || 'Sin día';
        label = key.replace(/^\d-/, '');
        break;
      case 'horaGraf':
        key = String(r.horaGraf || '').trim().padStart(2, '0');
        label = key ? `${key}hs` : 'S/D';
        break;
      default:
        key = normalizeSalesLocal(r.local);
        label = key;
        break;
    }
    if (!key) return;
    if (!buckets.has(key)) {
      buckets.set(key, { key, label, total: 0, units: 0, tickets: new Set<string>() });
    }
    const b = buckets.get(key)!;
    b.total += Number(r.total) || 0;
    b.units += Number(r.cantidad) || 0;
    const fac = (r.factura || r.id || '').trim();
    if (fac) b.tickets.add(`${normalizeSalesLocal(r.local)}|${r.dateIso}|${fac}`);
  });

  const list: CustomChartItem[] = Array.from(buckets.values()).map((b) => {
    const tCount = b.tickets.size;
    let value = b.total;
    if (cfg.metric === 'cantidad') value = b.units;
    else if (cfg.metric === 'tickets') value = tCount;
    else if (cfg.metric === 'ticketPromedio') value = tCount > 0 ? b.total / tCount : 0;
    return {
      key: b.key,
      label: b.label,
      value,
      tickets: tCount,
      units: b.units,
    };
  });

  if (
    cfg.sortOrder === 'chrono' ||
    (!cfg.sortOrder &&
      (cfg.groupBy === 'mesYm' ||
        cfg.groupBy === 'anio' ||
        cfg.groupBy === 'dia' ||
        cfg.groupBy === 'horaGraf'))
  ) {
    list.sort((a, b) => a.key.localeCompare(b.key));
  } else if (cfg.sortOrder === 'asc') {
    list.sort((a, b) => a.value - b.value);
  } else {
    list.sort((a, b) => b.value - a.value);
  }

  return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
};

export interface CustomComparisonSummary {
  mode: 'mom_pct' | 'yoy_pct' | 'two_periods';
  baseLabel: string;
  currentLabel: string;
  totalBase: number;
  totalCurrent: number;
  totalDelta: number;
  totalPctChange: number | null;
  items: CustomChartItem[];
}

export const computeCustomChartComparison = (
  cfg: CustomSalesChartConfig,
  rawSalesRows: SalesGeneralRow[],
  rawNoVentaRows: SalesNoVentaRecord[],
  staffAccounts: TeamAccountMember[] = []
): CustomComparisonSummary | null => {
  const mode = cfg.comparisonMode;
  if (!mode || mode === 'none') return null;

  const { sales, noVentas } = applyConfigRowFilters(cfg, rawSalesRows, rawNoVentaRows, true);

  // Caso 1: Variación Mes a Mes sobre eje temporal (mesYm)
  if (mode === 'mom_pct' && cfg.groupBy === 'mesYm') {
    const monthly = computeCustomChartData(
      { ...cfg, sortOrder: 'chrono', topLimit: 0 },
      sales,
      noVentas,
      true,
      staffAccounts
    );
    const enriched: CustomChartItem[] = monthly.map((m, idx) => {
      const prev = idx > 0 ? monthly[idx - 1].value : 0;
      const delta = idx > 0 ? m.value - prev : 0;
      const pctChange = idx > 0 && prev > 0 ? (delta / prev) * 100 : null;
      return {
        ...m,
        baseValue: prev,
        delta,
        pctChange,
      };
    });
    const last = enriched[enriched.length - 1];
    const prev = enriched.length > 1 ? enriched[enriched.length - 2] : undefined;
    const totalBase = prev?.value || 0;
    const totalCurrent = last?.value || 0;
    const totalDelta = totalCurrent - totalBase;
    const totalPctChange = totalBase > 0 ? (totalDelta / totalBase) * 100 : null;
    const sliced = cfg.topLimit && cfg.topLimit > 0 ? enriched.slice(-cfg.topLimit) : enriched;
    return {
      mode,
      baseLabel: prev?.label || 'Mes Anterior',
      currentLabel: last?.label || 'Último Mes',
      totalBase,
      totalCurrent,
      totalDelta,
      totalPctChange,
      items: sliced,
    };
  }

  // Determinar rangos Base (A) vs Actual (B)
  let periodASales: SalesGeneralRow[] = [];
  let periodBSales: SalesGeneralRow[] = [];
  let periodANv: SalesNoVentaRecord[] = [];
  let periodBNv: SalesNoVentaRecord[] = [];
  let baseLabel = cfg.periodALabel || 'Período Base';
  let currentLabel = cfg.periodBLabel || 'Período Actual';

  if (mode === 'two_periods') {
    const aFrom = cfg.periodAFrom || '';
    const aTo = cfg.periodATo || '';
    const bFrom = cfg.periodBFrom || '';
    const bTo = cfg.periodBTo || '';
    baseLabel = cfg.periodALabel || (aFrom && aTo ? `${aFrom} a ${aTo}` : 'Período A');
    currentLabel = cfg.periodBLabel || (bFrom && bTo ? `${bFrom} a ${bTo}` : 'Período B');

    periodASales = sales.filter((r) => (!aFrom || r.dateIso >= aFrom) && (!aTo || r.dateIso <= aTo));
    periodBSales = sales.filter((r) => (!bFrom || r.dateIso >= bFrom) && (!bTo || r.dateIso <= bTo));
    periodANv = noVentas.filter((nv) => (!aFrom || nv.dateIso >= aFrom) && (!aTo || nv.dateIso <= aTo));
    periodBNv = noVentas.filter((nv) => (!bFrom || nv.dateIso >= bFrom) && (!bTo || nv.dateIso <= bTo));
  } else if (mode === 'mom_pct') {
    const ymSet = new Set<string>();
    (cfg.source === 'no_ventas' ? noVentas : sales).forEach((row) => {
      const ym = String(row.dateIso || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) ymSet.add(ym);
    });
    const sortedYms = Array.from(ymSet).sort();
    const currentYm = sortedYms[sortedYms.length - 1] || '';
    const baseYm = sortedYms.length > 1 ? sortedYms[sortedYms.length - 2] : '';
    baseLabel = baseYm || 'Mes previo';
    currentLabel = currentYm || 'Mes actual';

    periodASales = baseYm ? sales.filter((r) => r.dateIso.startsWith(baseYm)) : [];
    periodBSales = currentYm ? sales.filter((r) => r.dateIso.startsWith(currentYm)) : [];
    periodANv = baseYm ? noVentas.filter((nv) => nv.dateIso.startsWith(baseYm)) : [];
    periodBNv = currentYm ? noVentas.filter((nv) => nv.dateIso.startsWith(currentYm)) : [];
  } else {
    // yoy_pct
    const yearsSet = new Set<string>();
    (cfg.source === 'no_ventas' ? noVentas : sales).forEach((row) => {
      const y = String(row.dateIso || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) yearsSet.add(y);
    });
    const sortedYears = Array.from(yearsSet).sort();
    const currentYear =
      cfg.yearFilter && cfg.yearFilter !== 'TODOS'
        ? cfg.yearFilter
        : sortedYears[sortedYears.length - 1] || String(new Date().getFullYear());
    const baseYear = String(Number(currentYear) - 1);
    baseLabel = `Año ${baseYear}`;
    currentLabel = `Año ${currentYear}`;

    periodASales = sales.filter((r) => r.dateIso.startsWith(baseYear));
    periodBSales = sales.filter((r) => r.dateIso.startsWith(currentYear));
    periodANv = noVentas.filter((nv) => nv.dateIso.startsWith(baseYear));
    periodBNv = noVentas.filter((nv) => nv.dateIso.startsWith(currentYear));
  }

  const listA = computeCustomChartData(
    { ...cfg, topLimit: 0 },
    periodASales,
    periodANv,
    true,
    staffAccounts
  );
  const listB = computeCustomChartData(
    { ...cfg, topLimit: 0 },
    periodBSales,
    periodBNv,
    true,
    staffAccounts
  );

  const mapA = new Map<string, CustomChartItem>(listA.map((x) => [x.key, x]));
  const mapB = new Map<string, CustomChartItem>(listB.map((x) => [x.key, x]));
  const allKeys = new Set<string>([...mapA.keys(), ...mapB.keys()]);

  const merged: CustomChartItem[] = Array.from(allKeys).map((k) => {
    const a = mapA.get(k);
    const b = mapB.get(k);
    const valA = a?.value || 0;
    const valB = b?.value || 0;
    const delta = valB - valA;
    const pctChange = valA > 0 ? (delta / valA) * 100 : null;
    return {
      key: k,
      label: b?.label || a?.label || k,
      value: valB,
      baseValue: valA,
      delta,
      pctChange,
      tickets: b?.tickets,
      units: b?.units,
    };
  });

  if (cfg.sortOrder === 'asc') {
    merged.sort((a, b) => (a.pctChange ?? -9999) - (b.pctChange ?? -9999));
  } else if (cfg.sortOrder === 'chrono') {
    merged.sort((a, b) => a.key.localeCompare(b.key));
  } else {
    merged.sort((a, b) => Math.max(b.value, b.baseValue || 0) - Math.max(a.value, a.baseValue || 0));
  }

  const totalBase = listA.reduce((acc, x) => acc + x.value, 0);
  const totalCurrent = listB.reduce((acc, x) => acc + x.value, 0);
  const totalDelta = totalCurrent - totalBase;
  const totalPctChange = totalBase > 0 ? (totalDelta / totalBase) * 100 : null;

  return {
    mode,
    baseLabel,
    currentLabel,
    totalBase,
    totalCurrent,
    totalDelta,
    totalPctChange,
    items: cfg.topLimit && cfg.topLimit > 0 ? merged.slice(0, cfg.topLimit) : merged,
  };
};

interface CustomSalesChartBodyProps {
  cfg: CustomSalesChartConfig;
  salesRows: SalesGeneralRow[];
  noVentaRows: SalesNoVentaRecord[];
  appearanceConfig?: SalesModuleAppearanceConfig;
  onCrossFilter?: (groupBy: CustomSalesChartGroupBy, itemKey: string) => void;
  staffAccounts?: TeamAccountMember[];
}

export const CustomSalesChartBody: React.FC<CustomSalesChartBodyProps> = ({
  cfg,
  salesRows,
  noVentaRows,
  appearanceConfig,
  onCrossFilter,
  staffAccounts = [],
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const primaryColor = cfg.accentColor || app.chartPrimaryColor || '#FDB813';
  const secondaryColor = app.chartSecondaryColor || '#FFE066';
  const posColor = app.positiveColor || '#34D399';
  const negColor = app.negativeColor || '#F87171';

  const comparison = computeCustomChartComparison(cfg, salesRows, noVentaRows, staffAccounts);
  const items = comparison
    ? comparison.items
    : computeCustomChartData(cfg, salesRows, noVentaRows, false, staffAccounts);

  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-neutral-400">
        Sin datos disponibles para esta configuración de gráfico y filtros.
      </div>
    );
  }

  const isCurrency = cfg.metric === 'total' || cfg.metric === 'ticketPromedio';

  // KPI de Variación Porcentual (Aumento / Disminución)
  if (cfg.chartType === 'kpi_variation') {
    const totalCurrent = comparison
      ? comparison.totalCurrent
      : items.reduce((acc, it) => acc + it.value, 0);
    const totalBase = comparison ? comparison.totalBase : 0;
    const totalDelta = comparison ? comparison.totalDelta : 0;
    const totalPct = comparison ? comparison.totalPctChange : null;
    const isPositive = (totalPct ?? 0) >= 0;

    return (
      <div className="space-y-3">
        <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block">
              {comparison ? `${comparison.currentLabel} vs ${comparison.baseLabel}` : 'Acumulado Seleccionado'}
            </span>
            <div className="text-2xl font-black tabular-nums mt-0.5" style={{ color: primaryColor }}>
              {formatMetricValue(cfg.metric, totalCurrent)}
            </div>
            {comparison && (
              <div className="text-[11px] text-neutral-400 font-mono">
                Base ({comparison.baseLabel}): {formatMetricValue(cfg.metric, totalBase)} · Dif.:{' '}
                {totalDelta >= 0 ? '+' : ''}
                {isCurrency ? formatARSCompact(totalDelta) : formatChartNumber(totalDelta, 0)}
              </div>
            )}
          </div>

          {comparison && (
            <div
              className="px-3 py-2 rounded-xs border flex items-center gap-1.5 text-base font-black tabular-nums"
              style={{
                borderColor: totalPct === null ? 'rgba(255,255,255,0.15)' : isPositive ? posColor : negColor,
                color: totalPct === null ? '#9CA3AF' : isPositive ? posColor : negColor,
                backgroundColor:
                  totalPct === null
                    ? 'rgba(255,255,255,0.04)'
                    : isPositive
                      ? 'rgba(52,211,153,0.12)'
                      : 'rgba(248,113,113,0.12)',
              }}
            >
              {totalPct !== null &&
                (isPositive ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />)}
              <span>
                {totalPct === null ? 'S/Base' : `${totalPct >= 0 ? '+' : ''}${totalPct.toFixed(1)}%`}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
          {items.slice(0, 8).map((it) => {
            const pct = it.pctChange ?? null;
            const pos = (pct ?? 0) >= 0;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => onCrossFilter?.(cfg.groupBy, it.key)}
                className={`bg-[#252525] border border-white/10 rounded-xs px-2.5 py-2 text-left flex items-center justify-between gap-2 ${
                  onCrossFilter ? 'cursor-pointer hover:bg-white/10' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-white truncate">{it.label}</div>
                  <div className="text-[10px] font-mono text-neutral-400">
                    {formatMetricValue(cfg.metric, it.value)}
                  </div>
                </div>
                {pct !== null ? (
                  <span
                    className="text-xs font-black tabular-nums shrink-0"
                    style={{ color: pos ? posColor : negColor }}
                  >
                    {pos ? '+' : ''}
                    {pct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-[10px] text-neutral-500">Nuevo</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Torta / Donut
  if (cfg.chartType === 'donut') {
    const positive = items.filter((i) => i.value > 0);
    const total = positive.reduce((acc, it) => acc + it.value, 0);
    let cumulative = 0;
    const radius = 58;
    const cx = 74;
    const cy = 74;
    const describeArc = (startFraction: number, endFraction: number) => {
      const startAngle = startFraction * 2 * Math.PI - Math.PI / 2;
      const endAngle = endFraction * 2 * Math.PI - Math.PI / 2;
      const x1 = cx + radius * Math.cos(startAngle);
      const y1 = cy + radius * Math.sin(startAngle);
      const x2 = cx + radius * Math.cos(endAngle);
      const y2 = cy + radius * Math.sin(endAngle);
      const largeArc = endFraction - startFraction > 0.5 ? 1 : 0;
      return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    };

    const palette = [primaryColor, secondaryColor, ...CHART_PALETTE.slice(2)];

    return (
      <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
        <svg viewBox="0 0 148 148" className="w-36 h-36 shrink-0">
          {positive.length === 1 ? (
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill={palette[0]}
              className={onCrossFilter ? 'cursor-pointer' : ''}
              onClick={() => onCrossFilter?.(cfg.groupBy, positive[0].key)}
            />
          ) : (
            positive.map((s, idx) => {
              const frac = total > 0 ? s.value / total : 0;
              const start = cumulative;
              const end = cumulative + frac;
              cumulative = end;
              const color = palette[idx % palette.length];
              return (
                <path
                  key={s.key}
                  d={describeArc(start, end)}
                  fill={color}
                  stroke="#252525"
                  strokeWidth="1.5"
                  className={onCrossFilter ? 'cursor-pointer hover:brightness-110' : ''}
                  onClick={() => onCrossFilter?.(cfg.groupBy, s.key)}
                >
                  <title>
                    {s.label}: {formatMetricValue(cfg.metric, s.value)} ({(frac * 100).toFixed(1)}%)
                  </title>
                </path>
              );
            })
          )}
        </svg>
        <div className="flex-1 min-w-0 w-full space-y-1 max-h-60 overflow-y-auto pr-1">
          {positive.map((s, idx) => {
            const pct = total > 0 ? (s.value / total) * 100 : 0;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => onCrossFilter?.(cfg.groupBy, s.key)}
                title={`${s.label}: ${formatMetricValue(cfg.metric, s.value)} (${pct.toFixed(1)}%)`}
                className={`w-full flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 rounded-xs text-left ${
                  onCrossFilter ? 'hover:bg-white/10 cursor-pointer' : ''
                }`}
              >
                <span className="flex items-center gap-1.5 text-neutral-200 min-w-0 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: palette[idx % palette.length] }}
                  />
                  <span className="truncate font-semibold">{s.label}</span>
                </span>
                <span className="font-black tabular-nums shrink-0 whitespace-nowrap" style={{ color: primaryColor }}>
                  {pct.toFixed(1)}% · {isCurrency ? formatARSCompact(s.value) : formatChartNumber(s.value, 0)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Línea / Evolución (se expande horizontalmente cuando hay muchos puntos)
  if (cfg.chartType === 'line') {
    const allVals = items.flatMap((i) => [Math.max(0, i.value), Math.max(0, i.baseValue || 0)]);
    const maxVal = Math.max(1, ...allVals);
    const padL = 74;
    const padR = 28;
    const padT = 26;
    const padB = 40;
    const width = Math.max(580, items.length * 66 + padL + padR);
    const height = 248;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const pts = items.map((m, idx) => {
      const x = items.length > 1 ? padL + (idx / (items.length - 1)) * innerW : padL + innerW / 2;
      const y = padT + innerH - (Math.max(0, m.value) / maxVal) * innerH;
      const yBase =
        comparison && cfg.groupBy !== 'mesYm'
          ? padT + innerH - (Math.max(0, m.baseValue || 0) / maxVal) * innerH
          : null;
      return { ...m, x, y, yBase };
    });
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const baseLinePath =
      comparison && cfg.groupBy !== 'mesYm'
        ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.yBase ?? p.y}`).join(' ')
        : '';

    return (
      <div className="space-y-1.5 min-w-0">
        {comparison && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="text-neutral-400">
              {comparison.currentLabel} vs {comparison.baseLabel}
            </span>
            {comparison.totalPctChange !== null && (
              <span
                className="font-black"
                style={{ color: comparison.totalPctChange >= 0 ? posColor : negColor }}
              >
                {comparison.totalPctChange >= 0 ? '+' : ''}
                {comparison.totalPctChange.toFixed(1)}%
              </span>
            )}
          </div>
        )}
        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: items.length > 8 ? `${width}px` : '100%', minWidth: `${Math.min(width, 540)}px` }}
            className="h-auto block"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const y = padT + innerH - frac * innerH;
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="1"
                  />
                  <text x={padL - 8} y={y + 3.5} textAnchor="end" fill="#9CA3AF" fontSize="10" fontWeight="700">
                    {isCurrency ? formatARSCompact(maxVal * frac) : formatChartNumber(Math.round(maxVal * frac), 0)}
                  </text>
                </g>
              );
            })}
            {baseLinePath && (
              <path
                d={baseLinePath}
                fill="none"
                stroke="#94A3B8"
                strokeDasharray="4 3"
                strokeWidth="1.8"
              />
            )}
            <path d={linePath} fill="none" stroke={primaryColor} strokeWidth="2.5" strokeLinecap="round" />
            {pts.map((p) => (
              <g
                key={p.key}
                className={onCrossFilter ? 'cursor-pointer' : ''}
                onClick={() => onCrossFilter?.(cfg.groupBy, p.key)}
              >
                <circle cx={p.x} cy={p.y} r="4.2" fill={primaryColor} stroke="#1B1B1B" strokeWidth="1.5" />
                <text
                  x={p.x}
                  y={Math.max(12, p.y - 8)}
                  textAnchor="middle"
                  fill="#E5E7EB"
                  fontSize="8.5"
                  fontWeight="700"
                >
                  {isCurrency ? formatARSCompact(p.value) : formatChartNumber(p.value, 0)}
                </text>
                <text
                  x={p.x}
                  y={height - 12}
                  textAnchor="middle"
                  fill="#D1D5DB"
                  fontSize="9"
                  fontWeight="700"
                >
                  {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
                </text>
                <title>
                  {p.label}: {formatMetricValue(cfg.metric, p.value)}
                  {p.pctChange !== undefined && p.pctChange !== null
                    ? ` (${p.pctChange >= 0 ? '+' : ''}${p.pctChange.toFixed(1)}%)`
                    : ''}
                </title>
              </g>
            ))}
          </svg>
        </div>
      </div>
    );
  }

  // Barras Verticales (soporta columnas comparativas y barras de variación %, con scroll horizontal automático)
  if (cfg.chartType === 'vertical_bars') {
    const visible = items;
    const isMomPctTimeline = comparison?.mode === 'mom_pct' && cfg.groupBy === 'mesYm';

    if (isMomPctTimeline) {
      const maxAbsPct = Math.max(10, ...visible.map((v) => Math.abs(v.pctChange || 0)));
      return (
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400">
            <span>Variación % mes contra mes anterior</span>
            <span className="flex items-center gap-3 font-bold">
              <span style={{ color: posColor }}>Aumento +%</span>
              <span style={{ color: negColor }}>Disminución -%</span>
            </span>
          </div>
          <div className="h-56 flex items-end gap-2 pt-4 overflow-x-auto pb-2">
            {visible.map((it) => {
              const pct = it.pctChange;
              const isPos = (pct ?? 0) >= 0;
              const hPct = pct === null || pct === undefined ? 6 : Math.max(10, (Math.abs(pct) / maxAbsPct) * 100);
              return (
                <button
                  key={it.key}
                  type="button"
                  onClick={() => onCrossFilter?.(cfg.groupBy, it.key)}
                  className={`flex-1 min-w-[70px] shrink-0 flex flex-col items-center gap-1.5 h-full justify-end ${
                    onCrossFilter ? 'cursor-pointer hover:bg-white/5' : ''
                  } p-1 rounded-xs`}
                  title={`${it.label}: ${formatMetricValue(cfg.metric, it.value)}${
                    pct !== null && pct !== undefined ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)` : ''
                  }`}
                >
                  <span
                    className="text-[9.5px] font-black tabular-nums whitespace-nowrap"
                    style={{
                      color: pct === null || pct === undefined ? '#9CA3AF' : isPos ? posColor : negColor,
                    }}
                  >
                    {pct === null || pct === undefined ? 'Base' : `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`}
                  </span>
                  <div className="w-full max-w-[34px] h-36 bg-[#252525] rounded-t-xs flex items-end overflow-hidden">
                    <div
                      className="w-full rounded-t-xs transition-all"
                      style={{
                        height: `${hPct}%`,
                        backgroundColor:
                          pct === null || pct === undefined ? '#64748B' : isPos ? posColor : negColor,
                      }}
                    />
                  </div>
                  <span className="text-[9px] font-bold text-neutral-300 truncate max-w-[66px]">
                    {it.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    const maxBar = Math.max(1, ...visible.flatMap((i) => [Math.max(0, i.value), Math.max(0, i.baseValue || 0)]));
    return (
      <div className="space-y-2 min-w-0">
        {comparison && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1 text-neutral-300">
                <span className="w-2.5 h-2.5 bg-slate-400 inline-block rounded-xs" />
                {comparison.baseLabel}
              </span>
              <span className="inline-flex items-center gap-1 font-bold" style={{ color: primaryColor }}>
                <span className="w-2.5 h-2.5 inline-block rounded-xs" style={{ backgroundColor: primaryColor }} />
                {comparison.currentLabel}
              </span>
            </span>
          </div>
        )}
        <div className="h-56 flex items-end gap-2.5 pt-4 overflow-x-auto pb-2">
          {visible.map((it) => {
            const hVal = Math.max(4, (Math.max(0, it.value) / maxBar) * 100);
            const hBase = comparison ? Math.max(4, (Math.max(0, it.baseValue || 0) / maxBar) * 100) : 0;
            const pct = it.pctChange;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => onCrossFilter?.(cfg.groupBy, it.key)}
                className={`flex-1 min-w-[74px] shrink-0 flex flex-col items-center gap-1.5 h-full justify-end ${
                  onCrossFilter ? 'cursor-pointer hover:bg-white/5' : ''
                } p-1 rounded-xs`}
                title={`${it.label}: ${formatMetricValue(cfg.metric, it.value)}`}
              >
                <span className="text-[9.5px] font-black tabular-nums whitespace-nowrap" style={{ color: primaryColor }}>
                  {comparison && pct !== null && pct !== undefined
                    ? `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`
                    : isCurrency
                      ? formatARSCompact(it.value)
                      : formatChartNumber(it.value, 0)}
                </span>
                <div className="w-full h-36 flex items-end justify-center gap-1">
                  {comparison && (
                    <div
                      className="w-3 bg-slate-400/80 rounded-t-xs"
                      style={{ height: `${(it.baseValue || 0) > 0 ? hBase : 0}%` }}
                    />
                  )}
                  <div
                    className={`${comparison ? 'w-3' : 'w-6'} rounded-t-xs`}
                    style={{
                      height: `${it.value > 0 ? hVal : 0}%`,
                      backgroundColor: primaryColor,
                    }}
                  />
                </div>
                <span className="text-[9px] font-bold text-neutral-300 truncate max-w-[70px]">
                  {it.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Tabla
  if (cfg.chartType === 'table') {
    const totalAll = items.reduce((acc, i) => acc + i.value, 0);
    return (
      <div className="overflow-x-auto max-h-80">
        <table className="w-full text-xs">
          <thead className="bg-[#1B1B1B] text-[10px] font-black uppercase text-neutral-300 sticky top-0 z-10">
            <tr>
              <th className="py-2 px-3 text-left whitespace-nowrap">#</th>
              <th className="py-2 px-3 text-left whitespace-nowrap">Concepto</th>
              {comparison && (
                <th className="py-2 px-3 text-right text-neutral-400 whitespace-nowrap">{comparison.baseLabel}</th>
              )}
              <th className="py-2 px-3 text-right whitespace-nowrap">
                {comparison ? comparison.currentLabel : 'Valor'}
              </th>
              <th className="py-2 px-3 text-right whitespace-nowrap">
                {comparison ? 'Var. %' : '% Part.'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {items.map((it, idx) => {
              const share = totalAll > 0 ? (it.value / totalAll) * 100 : 0;
              const pct = it.pctChange;
              return (
                <tr
                  key={it.key}
                  onClick={() => onCrossFilter?.(cfg.groupBy, it.key)}
                  className={onCrossFilter ? 'hover:bg-white/5 cursor-pointer' : ''}
                >
                  <td className="py-1.5 px-3 text-neutral-400 font-mono whitespace-nowrap">{idx + 1}</td>
                  <td className="py-1.5 px-3 font-bold text-white">{it.label}</td>
                  {comparison && (
                    <td className="py-1.5 px-3 text-right font-mono text-neutral-400 whitespace-nowrap">
                      {formatMetricValue(cfg.metric, it.baseValue || 0)}
                    </td>
                  )}
                  <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap" style={{ color: primaryColor }}>
                    {formatMetricValue(cfg.metric, it.value)}
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                    {comparison ? (
                      pct === null || pct === undefined ? (
                        <span className="text-neutral-500">-</span>
                      ) : (
                        <span style={{ color: pct >= 0 ? posColor : negColor }}>
                          {pct >= 0 ? '+' : ''}
                          {pct.toFixed(1)}%
                        </span>
                      )
                    ) : (
                      <span className="text-neutral-300">{share.toFixed(1)}%</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // Default: Barras Horizontales (con soporte automático de variación %)
  const maxVal = Math.max(
    1,
    ...items.flatMap((i) => [Math.max(0, i.value), Math.max(0, i.baseValue || 0)])
  );
  return (
    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
      {comparison && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] pb-1 border-b border-white/10">
          <span className="text-neutral-400">
            {comparison.currentLabel} vs {comparison.baseLabel}
          </span>
          {comparison.totalPctChange !== null && (
            <span
              className="font-black"
              style={{ color: comparison.totalPctChange >= 0 ? posColor : negColor }}
            >
              Total: {comparison.totalPctChange >= 0 ? '+' : ''}
              {comparison.totalPctChange.toFixed(1)}%
            </span>
          )}
        </div>
      )}
      {items.map((it, idx) => {
        const pctWidth = Math.max(3, (Math.max(0, it.value) / maxVal) * 100);
        const pctBaseWidth = comparison
          ? Math.max(2, (Math.max(0, it.baseValue || 0) / maxVal) * 100)
          : 0;
        const deltaPct = it.pctChange;
        return (
          <button
            key={it.key}
            type="button"
            onClick={() => onCrossFilter?.(cfg.groupBy, it.key)}
            className={`w-full text-left space-y-0.5 p-1 rounded-xs ${
              onCrossFilter ? 'hover:bg-white/5 cursor-pointer' : ''
            }`}
            title={onCrossFilter ? `Clic para filtrar por ${it.label}` : it.label}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-neutral-200 truncate min-w-0">{it.label}</span>
              <span className="flex items-center gap-2 shrink-0 font-mono whitespace-nowrap">
                <span className="font-black" style={{ color: primaryColor }}>
                  {formatMetricValue(cfg.metric, it.value)}
                </span>
                {comparison && deltaPct !== null && deltaPct !== undefined && (
                  <span
                    className="font-black text-[10px]"
                    style={{ color: deltaPct >= 0 ? posColor : negColor }}
                  >
                    {deltaPct >= 0 ? '+' : ''}
                    {deltaPct.toFixed(1)}%
                  </span>
                )}
              </span>
            </div>
            <div className="w-full space-y-0.5">
              <div className="w-full h-2.5 bg-[#1B1B1B] rounded-xs overflow-hidden">
                <div
                  className="h-full rounded-xs transition-all"
                  style={{
                    width: `${pctWidth}%`,
                    backgroundColor: idx === 0 ? primaryColor : secondaryColor,
                  }}
                />
              </div>
              {comparison && (it.baseValue || 0) > 0 && (
                <div className="w-full h-1.5 bg-[#1B1B1B] rounded-xs overflow-hidden">
                  <div
                    className="h-full rounded-xs bg-slate-400/70 transition-all"
                    style={{ width: `${pctBaseWidth}%` }}
                  />
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};
