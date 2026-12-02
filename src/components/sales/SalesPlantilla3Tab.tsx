import React, { useEffect, useMemo, useState } from 'react';
import {
  CustomSalesChartConfig,
  CustomSalesChartGroupBy,
  CustomSalesChartMetric,
  CustomSalesChartSource,
  CustomSalesChartType,
  SalesGeneralRow,
  SalesNoVentaRecord,
} from '../../types';
import {
  saveCustomSalesCharts,
  subscribeToCustomSalesCharts,
} from '../../services/firebase';
import {
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import {
  BarChart3,
  CalendarRange,
  Check,
  Copy,
  Edit3,
  Layers,
  Maximize2,
  Minimize2,
  PieChart,
  Plus,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';

export interface Plantilla3SubFiltersBridge {
  local?: string;
  tipoCliente?: 'Salón' | 'Empresa';
  vendedor?: string;
  medioPagoKey?: keyof SalesGeneralRow;
  dia?: string;
  mesYm?: string;
  producto?: string;
  horaGraf?: string;
  razonNoVenta?: string;
  sectorNoVenta?: string;
}

interface SalesPlantilla3TabProps {
  allRows: SalesGeneralRow[];
  filteredRows: SalesGeneralRow[];
  noVentas: SalesNoVentaRecord[];
  filteredNoVentas: SalesNoVentaRecord[];
  localOptions: string[];
  branchFilter: string;
  subFilters: Plantilla3SubFiltersBridge;
  onToggleSubFilter: <K extends keyof Plantilla3SubFiltersBridge>(
    key: K,
    value: Plantilla3SubFiltersBridge[K]
  ) => void;
}

const MONTHS_LABELS_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sept',
  'Oct',
  'Nov',
  'Dic',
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

const GROUP_OPTIONS_VENTAS: Array<{ value: CustomSalesChartGroupBy; label: string }> = [
  { value: 'local', label: 'Local / Sucursal' },
  { value: 'vendedor', label: 'Vendedor' },
  { value: 'anio', label: 'Año' },
  { value: 'mesYm', label: 'Mes / Año' },
  { value: 'producto', label: 'Artículo / Producto' },
  { value: 'cliente', label: 'Cliente' },
  { value: 'tipoCliente', label: 'Tipo Cliente (Salón vs Empresa)' },
  { value: 'tipoEmpresa', label: 'Tipo de Empresa (Nueva vs Histórica)' },
  { value: 'medioPago', label: 'Medio de Pago' },
  { value: 'dia', label: 'Día de la Semana' },
  { value: 'horaGraf', label: 'Hora del Día' },
];

const GROUP_OPTIONS_NO_VENTAS: Array<{ value: CustomSalesChartGroupBy; label: string }> = [
  { value: 'razon', label: 'Razón de No Compra' },
  { value: 'sector', label: 'Sector de Producto' },
  { value: 'local', label: 'Local / Sucursal' },
  { value: 'vendedor', label: 'Vendedor' },
  { value: 'producto', label: 'Artículo Consultado' },
  { value: 'anio', label: 'Año' },
  { value: 'mesYm', label: 'Mes / Año' },
  { value: 'horaGraf', label: 'Hora del Día' },
];

const METRIC_OPTIONS_VENTAS: Array<{ value: CustomSalesChartMetric; label: string }> = [
  { value: 'total', label: 'Total Facturado ($)' },
  { value: 'cantidad', label: 'Unidades / Prendas Vendidas' },
  { value: 'tickets', label: 'Cantidad de Tickets / Facturas' },
  { value: 'ticketPromedio', label: 'Ticket Promedio ($)' },
];

const QUICK_PRESETS: Array<Omit<CustomSalesChartConfig, 'id' | 'createdAt'>> = [
  {
    title: 'Comparativa Facturación por Año',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'anio',
    metric: 'total',
    yearFilter: 'TODOS',
    topLimit: 0,
    width: 'half',
  },
  {
    title: 'Empresas Nuevas vs Históricas',
    source: 'ventas',
    chartType: 'donut',
    groupBy: 'tipoEmpresa',
    metric: 'total',
    yearFilter: 'TODOS',
    topLimit: 10,
    width: 'half',
  },
  {
    title: 'Top 15 Clientes por Facturación',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'cliente',
    metric: 'total',
    yearFilter: 'TODOS',
    topLimit: 15,
    width: 'half',
  },
  {
    title: 'No Ventas por Sector y Vendedor',
    source: 'no_ventas',
    chartType: 'bars',
    groupBy: 'vendedor',
    metric: 'noVentasCount',
    yearFilter: 'TODOS',
    topLimit: 10,
    width: 'half',
  },
];

const formatNumber = (val: number, decimals = 0): string =>
  new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);

const computeCustomChartData = (
  cfg: CustomSalesChartConfig,
  salesRows: SalesGeneralRow[],
  noVentaRows: SalesNoVentaRecord[]
): Array<{ key: string; label: string; value: number; tickets?: number; units?: number }> => {
  const yearFilter = cfg.yearFilter && cfg.yearFilter !== 'TODOS' ? cfg.yearFilter : '';

  if (cfg.source === 'no_ventas') {
    const map = new Map<string, { key: string; label: string; value: number }>();
    noVentaRows.forEach((nv) => {
      if (yearFilter && !String(nv.dateIso || '').startsWith(yearFilter)) return;
      let key = '';
      let label = '';
      switch (cfg.groupBy) {
        case 'local':
          key = normalizeSalesLocal(nv.local);
          label = key;
          break;
        case 'vendedor':
          key = (nv.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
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
    if (cfg.groupBy === 'mesYm' || cfg.groupBy === 'anio' || cfg.groupBy === 'horaGraf') {
      list.sort((a, b) => a.key.localeCompare(b.key));
    } else {
      list.sort((a, b) => b.value - a.value);
    }
    return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
  }

  // Fuente: ventas
  if (cfg.groupBy === 'medioPago') {
    const totals = new Map<string, number>();
    PAYMENT_LABELS.forEach((p) => totals.set(p.label, 0));
    salesRows.forEach((r) => {
      if (yearFilter && !String(r.dateIso || '').startsWith(yearFilter)) return;
      PAYMENT_LABELS.forEach((p) => {
        totals.set(p.label, (totals.get(p.label) || 0) + (Number(r[p.key]) || 0));
      });
    });
    const list = Array.from(totals.entries())
      .map(([label, value]) => ({ key: label, label, value }))
      .filter((x) => Math.abs(x.value) > 0.01)
      .sort((a, b) => b.value - a.value);
    return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
  }

  const buckets = new Map<
    string,
    { key: string; label: string; total: number; units: number; tickets: Set<string> }
  >();

  salesRows.forEach((r) => {
    if (yearFilter && !String(r.dateIso || '').startsWith(yearFilter)) return;
    let key = '';
    let label = '';
    switch (cfg.groupBy) {
      case 'local':
        key = normalizeSalesLocal(r.local);
        label = key;
        break;
      case 'vendedor':
        key = (r.vendedor || 'General').trim() || 'General';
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

  const list = Array.from(buckets.values()).map((b) => {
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
    cfg.groupBy === 'mesYm' ||
    cfg.groupBy === 'anio' ||
    cfg.groupBy === 'dia' ||
    cfg.groupBy === 'horaGraf'
  ) {
    list.sort((a, b) => a.key.localeCompare(b.key));
  } else {
    list.sort((a, b) => b.value - a.value);
  }

  return cfg.topLimit && cfg.topLimit > 0 ? list.slice(0, cfg.topLimit) : list;
};

export const SalesPlantilla3Tab: React.FC<SalesPlantilla3TabProps> = ({
  allRows,
  filteredRows,
  noVentas,
  filteredNoVentas,
  localOptions,
  branchFilter,
  subFilters,
  onToggleSubFilter,
}) => {
  const currentYear = getTodayIsoLocal().slice(0, 4);
  const prevYearDefault = String(Number(currentYear) - 1);

  const availableYears = useMemo(() => {
    const set = new Set<string>([prevYearDefault, currentYear]);
    allRows.forEach((r) => {
      const y = (r.dateIso || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    noVentas.forEach((nv) => {
      const y = (nv.dateIso || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort();
  }, [allRows, noVentas, prevYearDefault, currentYear]);

  const [baseYear, setBaseYear] = useState<string>(prevYearDefault);
  const [targetYear, setTargetYear] = useState<string>(currentYear);
  const [growthAdjPct, setGrowthAdjPct] = useState<number>(15);

  // Gráficos personalizados guardados en Firestore + localStorage
  const [customCharts, setCustomCharts] = useState<CustomSalesChartConfig[]>([]);
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [editingChartId, setEditingChartId] = useState<string | null>(null);
  const [savingMsg, setSavingMsg] = useState<string | null>(null);

  const [draftChart, setDraftChart] = useState<Omit<CustomSalesChartConfig, 'id' | 'createdAt'>>({
    title: '',
    source: 'ventas',
    chartType: 'bars',
    groupBy: 'vendedor',
    metric: 'total',
    yearFilter: 'TODOS',
    topLimit: 10,
    width: 'half',
  });

  useEffect(() => {
    const unsub = subscribeToCustomSalesCharts(setCustomCharts);
    return () => unsub();
  }, []);

  // Filtrado respetando Local y subfiltros de sucursal/vendedor/tipo para la comparativa interanual
  const comparisonRows = useMemo(() => {
    return allRows.filter((r) => {
      const loc = normalizeSalesLocal(r.local);
      if (branchFilter !== 'TODOS' && loc !== branchFilter) return false;
      if (subFilters.local && loc !== subFilters.local) return false;
      if (subFilters.tipoCliente && r.tipoCliente !== subFilters.tipoCliente) return false;
      if (subFilters.vendedor && ((r.vendedor || 'General').trim() || 'General') !== subFilters.vendedor) {
        return false;
      }
      return true;
    });
  }, [allRows, branchFilter, subFilters.local, subFilters.tipoCliente, subFilters.vendedor]);

  const yearComparison = useMemo(() => {
    const initMonths = () =>
      Array.from({ length: 12 }, (_, idx) => ({
        monthIndex: idx + 1,
        monthPad: String(idx + 1).padStart(2, '0'),
        label: MONTHS_LABELS_ES[idx],
        total: 0,
        units: 0,
        tickets: new Set<string>(),
      }));

    const baseMonths = initMonths();
    const targetMonths = initMonths();
    const byBranch = new Map<string, { base: number; target: number }>();
    const bySeller = new Map<string, { base: number; target: number }>();

    localOptions.forEach((loc) => byBranch.set(loc, { base: 0, target: 0 }));

    let baseTotal = 0;
    let baseUnits = 0;
    const baseTickets = new Set<string>();
    let targetTotal = 0;
    let targetUnits = 0;
    const targetTickets = new Set<string>();

    comparisonRows.forEach((r) => {
      const y = (r.dateIso || '').slice(0, 4);
      const mNum = Number((r.dateIso || '').slice(5, 7));
      if (!mNum || mNum < 1 || mNum > 12) return;
      const mIdx = mNum - 1;
      const amt = Number(r.total) || 0;
      const qty = Number(r.cantidad) || 0;
      const loc = normalizeSalesLocal(r.local);
      const seller = (r.vendedor || 'General').trim() || 'General';
      const invKey = `${loc}|${r.dateIso}|${(r.factura || r.id || '').trim()}`;

      if (!byBranch.has(loc)) byBranch.set(loc, { base: 0, target: 0 });
      if (!bySeller.has(seller)) bySeller.set(seller, { base: 0, target: 0 });

      if (y === baseYear) {
        baseTotal += amt;
        baseUnits += qty;
        baseTickets.add(invKey);
        baseMonths[mIdx].total += amt;
        baseMonths[mIdx].units += qty;
        baseMonths[mIdx].tickets.add(invKey);
        byBranch.get(loc)!.base += amt;
        bySeller.get(seller)!.base += amt;
      }
      if (y === targetYear) {
        targetTotal += amt;
        targetUnits += qty;
        targetTickets.add(invKey);
        targetMonths[mIdx].total += amt;
        targetMonths[mIdx].units += qty;
        targetMonths[mIdx].tickets.add(invKey);
        byBranch.get(loc)!.target += amt;
        bySeller.get(seller)!.target += amt;
      }
    });

    // Ritmo promedio mensual de targetYear (con los meses que ya tienen datos)
    const activeTargetMonths = targetMonths.filter((m) => m.total > 0);
    const avgTargetMonthly =
      activeTargetMonths.length > 0
        ? activeTargetMonths.reduce((acc, m) => acc + m.total, 0) / activeTargetMonths.length
        : 0;

    // Variación real observada en meses superpuestos
    let overlapBase = 0;
    let overlapTarget = 0;
    for (let i = 0; i < 12; i++) {
      if (baseMonths[i].total > 0 && targetMonths[i].total > 0) {
        overlapBase += baseMonths[i].total;
        overlapTarget += targetMonths[i].total;
      }
    }
    const observedYoYPct =
      overlapBase > 0 ? ((overlapTarget - overlapBase) / overlapBase) * 100 : null;

    const factor = 1 + growthAdjPct / 100;
    const todayIso = getTodayIsoLocal();
    const todayYear = todayIso.slice(0, 4);
    const todayMonthNum = Number(todayIso.slice(5, 7));
    const todayDayNum = Number(todayIso.slice(8, 10));
    const daysInCurrentMonth = new Date(Number(todayYear), todayMonthNum, 0).getDate();

    const monthlyCombined = MONTHS_LABELS_ES.map((lbl, idx) => {
      const mBase = baseMonths[idx].total;
      const mTarget = targetMonths[idx].total;
      const monthPad = String(idx + 1).padStart(2, '0');
      const ymTarget = `${targetYear}-${monthPad}`;

      let projected = 0;
      const isCurrentMonthOfTarget =
        targetYear === todayYear && idx + 1 === todayMonthNum && todayDayNum > 0;

      if (mTarget > 0 && !isCurrentMonthOfTarget) {
        // Mes ya cerrado en año objetivo
        projected = mTarget;
      } else if (isCurrentMonthOfTarget && mTarget > 0) {
        // Mes en curso: run-rate lineal por días transcurridos
        const runRate = (mTarget / Math.max(1, todayDayNum)) * daysInCurrentMonth;
        const baseRef = mBase > 0 ? mBase * factor : 0;
        projected = baseRef > 0 ? (runRate + baseRef) / 2 : runRate;
      } else if (mBase > 0) {
        // Mes aún sin cargar en año objetivo pero existe en año base (ej. 2025)
        projected = mBase * factor;
      } else if (avgTargetMonthly > 0) {
        // Sin histórico previo del año base: proyecta según promedio mensual * factor
        projected = avgTargetMonthly * factor;
      }

      return {
        label: lbl,
        monthPad,
        ymTarget,
        base: mBase,
        target: mTarget,
        projected,
        isProjectedOnly: mTarget === 0 || isCurrentMonthOfTarget,
      };
    });

    const currentMonthIdx = Math.max(0, todayMonthNum - 1);
    const currentMonthProjected = monthlyCombined[currentMonthIdx]?.projected || 0;
    const annualProjected = monthlyCombined.reduce(
      (acc, m) => acc + (m.target > 0 && !m.isProjectedOnly ? m.target : m.projected),
      0
    );

    const totalDeltaPct = baseTotal > 0 ? ((targetTotal - baseTotal) / baseTotal) * 100 : null;
    const unitsDeltaPct = baseUnits > 0 ? ((targetUnits - baseUnits) / baseUnits) * 100 : null;

    const branchRows = Array.from(byBranch.entries())
      .map(([branch, vals]) => ({
        branch,
        base: vals.base,
        target: vals.target,
        diff: vals.target - vals.base,
        pct: vals.base > 0 ? ((vals.target - vals.base) / vals.base) * 100 : null,
      }))
      .sort((a, b) => Math.max(b.target, b.base) - Math.max(a.target, a.base));

    const sellerRows = Array.from(bySeller.entries())
      .map(([seller, vals]) => ({
        seller,
        base: vals.base,
        target: vals.target,
        diff: vals.target - vals.base,
        pct: vals.base > 0 ? ((vals.target - vals.base) / vals.base) * 100 : null,
      }))
      .filter((s) => s.base > 0 || s.target > 0)
      .sort((a, b) => Math.max(b.target, b.base) - Math.max(a.target, a.base))
      .slice(0, 10);

    return {
      baseTotal,
      baseUnits,
      baseTicketsCount: baseTickets.size,
      targetTotal,
      targetUnits,
      targetTicketsCount: targetTickets.size,
      totalDeltaPct,
      unitsDeltaPct,
      observedYoYPct,
      currentMonthProjected,
      annualProjected,
      monthlyCombined,
      branchRows,
      sellerRows,
    };
  }, [comparisonRows, baseYear, targetYear, growthAdjPct, localOptions]);

  const handlePersistCharts = async (nextCharts: CustomSalesChartConfig[], msg: string) => {
    setCustomCharts(nextCharts);
    await saveCustomSalesCharts(nextCharts);
    setSavingMsg(msg);
    setTimeout(() => setSavingMsg(null), 3000);
  };

  const handleSaveChartFromBuilder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = draftChart.title.trim();
    if (!cleanTitle) return;

    if (editingChartId) {
      const next = customCharts.map((c) =>
        c.id === editingChartId
          ? {
              ...c,
              ...draftChart,
              title: cleanTitle,
            }
          : c
      );
      await handlePersistCharts(next, 'Gráfico actualizado en el tablero.');
    } else {
      const created: CustomSalesChartConfig = {
        id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...draftChart,
        title: cleanTitle,
        createdAt: new Date().toISOString(),
      };
      await handlePersistCharts([created, ...customCharts], 'Nuevo gráfico guardado en Tableros.');
    }

    setIsBuilderOpen(false);
    setEditingChartId(null);
    setDraftChart({
      title: '',
      source: 'ventas',
      chartType: 'bars',
      groupBy: 'vendedor',
      metric: 'total',
      yearFilter: 'TODOS',
      topLimit: 10,
      width: 'half',
    });
  };

  const handleAddQuickPreset = async (
    preset: Omit<CustomSalesChartConfig, 'id' | 'createdAt'>
  ) => {
    const created: CustomSalesChartConfig = {
      ...preset,
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    await handlePersistCharts([created, ...customCharts], `"${preset.title}" agregado al tablero.`);
  };

  const handleDeleteCustomChart = async (id: string) => {
    const next = customCharts.filter((c) => c.id !== id);
    await handlePersistCharts(next, 'Gráfico eliminado.');
  };

  const handleToggleWidth = async (id: string) => {
    const next = customCharts.map((c) =>
      c.id === id ? { ...c, width: c.width === 'full' ? ('half' as const) : ('full' as const) } : c
    );
    await handlePersistCharts(next, 'Diseño actualizado.');
  };

  const handleDuplicateChart = async (cfg: CustomSalesChartConfig) => {
    const copy: CustomSalesChartConfig = {
      ...cfg,
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${cfg.title} (Copia)`,
      createdAt: new Date().toISOString(),
    };
    await handlePersistCharts([copy, ...customCharts], 'Gráfico duplicado.');
  };

  const handleStartEditChart = (cfg: CustomSalesChartConfig) => {
    setEditingChartId(cfg.id);
    setDraftChart({
      title: cfg.title,
      source: cfg.source,
      chartType: cfg.chartType,
      groupBy: cfg.groupBy,
      metric: cfg.metric,
      yearFilter: cfg.yearFilter || 'TODOS',
      topLimit: cfg.topLimit ?? 10,
      width: cfg.width || 'half',
    });
    setIsBuilderOpen(true);
  };

  const triggerCustomCrossFilter = (groupBy: CustomSalesChartGroupBy, itemKey: string) => {
    if (groupBy === 'local') onToggleSubFilter('local', itemKey);
    else if (groupBy === 'vendedor') onToggleSubFilter('vendedor', itemKey);
    else if (groupBy === 'mesYm') onToggleSubFilter('mesYm', itemKey);
    else if (groupBy === 'producto') onToggleSubFilter('producto', itemKey);
    else if (groupBy === 'tipoCliente') {
      onToggleSubFilter('tipoCliente', itemKey === 'Empresa' ? 'Empresa' : 'Salón');
    } else if (groupBy === 'dia') onToggleSubFilter('dia', itemKey);
    else if (groupBy === 'horaGraf') onToggleSubFilter('horaGraf', itemKey);
    else if (groupBy === 'razon') onToggleSubFilter('razonNoVenta', itemKey);
    else if (groupBy === 'sector') onToggleSubFilter('sectorNoVenta', itemKey);
  };

  const formatMetricVal = (metric: CustomSalesChartMetric, val: number): string => {
    if (metric === 'total' || metric === 'ticketPromedio') return formatARS(val);
    return formatNumber(val, 0);
  };

  const renderCustomChartBody = (cfg: CustomSalesChartConfig) => {
    const items = computeCustomChartData(cfg, filteredRows, filteredNoVentas);
    if (items.length === 0) {
      return (
        <div className="py-10 text-center text-xs text-neutral-400">
          Sin datos disponibles para esta combinación de filtros.
        </div>
      );
    }

    const isCurrency = cfg.metric === 'total' || cfg.metric === 'ticketPromedio';

    if (cfg.chartType === 'donut') {
      const total = items.reduce((acc, it) => acc + Math.max(0, it.value), 0);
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

      const positive = items.filter((i) => i.value > 0);
      return (
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
          <svg viewBox="0 0 148 148" className="w-36 h-36 shrink-0">
            {positive.length === 1 ? (
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill={CHART_PALETTE[0]}
                className="cursor-pointer"
                onClick={() => triggerCustomCrossFilter(cfg.groupBy, positive[0].key)}
              />
            ) : (
              positive.map((s, idx) => {
                const frac = total > 0 ? s.value / total : 0;
                const start = cumulative;
                const end = cumulative + frac;
                cumulative = end;
                const color = CHART_PALETTE[idx % CHART_PALETTE.length];
                return (
                  <path
                    key={s.key}
                    d={describeArc(start, end)}
                    fill={color}
                    stroke="#252525"
                    strokeWidth="1.5"
                    className="cursor-pointer hover:brightness-110"
                    onClick={() => triggerCustomCrossFilter(cfg.groupBy, s.key)}
                  >
                    <title>
                      {s.label}: {formatMetricVal(cfg.metric, s.value)} ({(frac * 100).toFixed(1)}%)
                    </title>
                  </path>
                );
              })
            )}
          </svg>
          <div className="flex-1 min-w-0 w-full space-y-1 max-h-52 overflow-y-auto pr-1">
            {positive.map((s, idx) => {
              const pct = total > 0 ? (s.value / total) * 100 : 0;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => triggerCustomCrossFilter(cfg.groupBy, s.key)}
                  className="w-full flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 rounded-xs hover:bg-white/10 cursor-pointer text-left"
                >
                  <span className="flex items-center gap-1.5 text-neutral-200 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                    />
                    <span className="truncate font-semibold">{s.label}</span>
                  </span>
                  <span className="text-[#FDB813] font-black tabular-nums shrink-0">
                    {pct.toFixed(1)}% · {isCurrency ? formatARSCompact(s.value) : formatNumber(s.value, 0)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (cfg.chartType === 'line') {
      const maxVal = Math.max(1, ...items.map((i) => Math.max(0, i.value)));
      const width = 560;
      const height = 210;
      const padL = 52;
      const padR = 18;
      const padT = 18;
      const padB = 34;
      const innerW = width - padL - padR;
      const innerH = height - padT - padB;

      const pts = items.map((m, idx) => {
        const x =
          items.length > 1 ? padL + (idx / (items.length - 1)) * innerW : padL + innerW / 2;
        const y = padT + innerH - (Math.max(0, m.value) / maxVal) * innerH;
        return { ...m, x, y };
      });
      const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

      return (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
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
                <text x={padL - 6} y={y + 3} textAnchor="end" fill="#9CA3AF" fontSize="9" fontWeight="700">
                  {isCurrency ? formatARSCompact(maxVal * frac) : Math.round(maxVal * frac)}
                </text>
              </g>
            );
          })}
          <path d={linePath} fill="none" stroke="#FDB813" strokeWidth="2.5" strokeLinecap="round" />
          {pts.map((p, idx) => (
            <g
              key={p.key}
              className="cursor-pointer"
              onClick={() => triggerCustomCrossFilter(cfg.groupBy, p.key)}
            >
              <circle cx={p.x} cy={p.y} r="4" fill="#FDB813" stroke="#1B1B1B" strokeWidth="1.5" />
              {(pts.length <= 12 || idx % Math.ceil(pts.length / 8) === 0) && (
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor="middle"
                  fill="#D1D5DB"
                  fontSize="8.5"
                  fontWeight="700"
                >
                  {p.label.slice(0, 10)}
                </text>
              )}
              <title>
                {p.label}: {formatMetricVal(cfg.metric, p.value)}
              </title>
            </g>
          ))}
        </svg>
      );
    }

    if (cfg.chartType === 'table') {
      const totalAll = items.reduce((acc, i) => acc + i.value, 0);
      return (
        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-xs">
            <thead className="bg-[#1B1B1B] text-[10px] font-black uppercase text-neutral-300 sticky top-0">
              <tr>
                <th className="py-2 px-3 text-left">#</th>
                <th className="py-2 px-3 text-left">Concepto</th>
                <th className="py-2 px-3 text-right">Valor</th>
                <th className="py-2 px-3 text-right">% Part.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {items.map((it, idx) => {
                const share = totalAll > 0 ? (it.value / totalAll) * 100 : 0;
                return (
                  <tr
                    key={it.key}
                    onClick={() => triggerCustomCrossFilter(cfg.groupBy, it.key)}
                    className="hover:bg-white/5 cursor-pointer"
                  >
                    <td className="py-1.5 px-3 text-neutral-400 font-mono">{idx + 1}</td>
                    <td className="py-1.5 px-3 font-bold text-white">{it.label}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-[#FDB813]">
                      {formatMetricVal(cfg.metric, it.value)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono text-neutral-300">
                      {share.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    // Default: Barras Horizontales
    const maxVal = Math.max(1, ...items.map((i) => Math.max(0, i.value)));
    return (
      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
        {items.map((it, idx) => {
          const pct = Math.max(3, (Math.max(0, it.value) / maxVal) * 100);
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => triggerCustomCrossFilter(cfg.groupBy, it.key)}
              className="w-full text-left space-y-0.5 p-1 rounded-xs hover:bg-white/5 cursor-pointer"
              title={`Clic para filtrar por ${it.label}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-neutral-200 truncate">{it.label}</span>
                <span className="font-mono font-black text-[#FDB813] shrink-0">
                  {formatMetricVal(cfg.metric, it.value)}
                </span>
              </div>
              <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                <div
                  className="h-full rounded-xs transition-all"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: idx === 0 ? '#FDB813' : '#FFE066',
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const renderDeltaBadge = (pct: number | null) => {
    if (pct === null) {
      return (
        <span className="text-[10px] font-bold text-neutral-400">
          Sin datos en {baseYear} para comparar
        </span>
      );
    }
    const positive = pct >= 0;
    return (
      <span
        className={`inline-flex items-center gap-1 text-[11px] font-black ${
          positive ? 'text-emerald-400' : 'text-red-400'
        }`}
      >
        {positive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
        {positive ? '+' : ''}
        {pct.toFixed(1)}% vs {baseYear}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* ======================================================== */}
      {/* BLOQUE 1: COMPARATIVA INTERANUAL (2025 vs 2026) Y PROYECCIONES */}
      {/* ======================================================== */}
      <div className="bg-[#252525] border border-white/10 rounded-xs p-4 sm:p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FDB813] flex items-center gap-1.5">
              <CalendarRange className="w-3.5 h-3.5" />
              COMPARATIVA INTERANUAL Y PROYECCIONES
            </span>
            <h4 className="text-base font-display font-bold uppercase tracking-wider text-white mt-0.5">
              Comparar Años ({baseYear} vs {targetYear}) y Simular Cierre Proyectado
            </h4>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-neutral-400">
                Año Base (Comparar)
              </label>
              <select
                value={baseYear}
                onChange={(e) => setBaseYear(e.target.value)}
                className="mt-1 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-neutral-400">
                Año Actual / Objetivo
              </label>
              <select
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value)}
                className="mt-1 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-neutral-400">
                % Crecimiento Proyectado
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  min={-50}
                  max={300}
                  step={1}
                  value={growthAdjPct}
                  onChange={(e) => setGrowthAdjPct(Number(e.target.value) || 0)}
                  className="w-20 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-black text-[#FDB813] text-center outline-none"
                />
                <span className="text-xs font-bold text-neutral-400">%</span>
                {yearComparison.observedYoYPct !== null && (
                  <button
                    type="button"
                    onClick={() => setGrowthAdjPct(Math.round(yearComparison.observedYoYPct || 0))}
                    className="px-2 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                    title="Aplicar automáticamente el crecimiento real detectado entre ambos años"
                  >
                    Usar real ({yearComparison.observedYoYPct >= 0 ? '+' : ''}
                    {yearComparison.observedYoYPct.toFixed(0)}%)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {yearComparison.baseTotal === 0 && (
          <div className="p-3 bg-[#1B1B1B] border border-[#FDB813]/40 rounded-xs text-xs text-neutral-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Todavía no hay ventas cargadas para el año <strong className="text-[#FDB813]">{baseYear}</strong>. Cuando subas tu planilla histórica desde <strong className="text-white">Base_General &gt; Importar Excel</strong>, todas las columnas comparativas y variaciones interanuales de {baseYear} vs {targetYear} se completarán automáticamente.
            </span>
          </div>
        )}

        {/* 4 Scorecards Comparativos y de Proyección */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
              Facturado {targetYear} vs {baseYear}
            </span>
            <div className="text-lg font-black text-white tabular-nums">
              {formatARS(yearComparison.targetTotal)}
            </div>
            <div className="text-[11px] text-neutral-400 font-mono">
              {baseYear}: {formatARS(yearComparison.baseTotal)}
            </div>
            <div>{renderDeltaBadge(yearComparison.totalDeltaPct)}</div>
          </div>

          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
              Prendas {targetYear} vs {baseYear}
            </span>
            <div className="text-lg font-black text-white tabular-nums">
              {formatNumber(yearComparison.targetUnits, 0)} u.
            </div>
            <div className="text-[11px] text-neutral-400 font-mono">
              {baseYear}: {formatNumber(yearComparison.baseUnits, 0)} u. · {yearComparison.targetTicketsCount} tickets
            </div>
            <div>{renderDeltaBadge(yearComparison.unitsDeltaPct)}</div>
          </div>

          <div className="bg-[#1B1B1B] border border-amber-400/30 rounded-xs p-3.5 space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813]">
              Proyección Cierre Mes Actual
            </span>
            <div className="text-lg font-black text-[#FDB813] tabular-nums">
              {formatARS(yearComparison.currentMonthProjected)}
            </div>
            <div className="text-[11px] text-neutral-400">
              Calculado según ritmo diario del mes y escenario ({growthAdjPct >= 0 ? '+' : ''}
              {growthAdjPct}%)
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-emerald-400/30 rounded-xs p-3.5 space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
              Proyección Anual {targetYear}
            </span>
            <div className="text-lg font-black text-emerald-300 tabular-nums">
              {formatARS(yearComparison.annualProjected)}
            </div>
            <div className="text-[11px] text-neutral-400">
              Suma real acumulado + meses restantes proyectados ({growthAdjPct >= 0 ? '+' : ''}
              {growthAdjPct}%)
            </div>
          </div>
        </div>

        {/* Gráfico Comparativo Mes a Mes: Base vs Objetivo vs Proyección */}
        <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="text-xs font-black uppercase tracking-wider text-white">
                Comparativa Mensual: {baseYear} vs {targetYear} + Proyección
              </h5>
              <p className="text-[11px] text-neutral-400">
                Hacé clic en un mes para filtrar los tableros por ese mes de {targetYear}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold">
              <span className="inline-flex items-center gap-1.5 text-neutral-300">
                <span className="w-2.5 h-2.5 bg-slate-400 inline-block rounded-xs" />
                Año {baseYear}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#FDB813]">
                <span className="w-2.5 h-2.5 bg-[#FDB813] inline-block rounded-xs" />
                Real {targetYear}
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="w-2.5 h-2.5 border border-dashed border-emerald-400 bg-emerald-500/30 inline-block rounded-xs" />
                Proyectado ({growthAdjPct >= 0 ? '+' : ''}
                {growthAdjPct}%)
              </span>
            </div>
          </div>

          {(() => {
            const maxBar = Math.max(
              1,
              ...yearComparison.monthlyCombined.flatMap((m) => [m.base, m.target, m.projected])
            );
            return (
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 items-end pt-3">
                {yearComparison.monthlyCombined.map((m) => {
                  const hBase = m.base > 0 ? Math.max(4, (m.base / maxBar) * 100) : 0;
                  const hTarget = m.target > 0 ? Math.max(4, (m.target / maxBar) * 100) : 0;
                  const hProj = m.projected > 0 ? Math.max(4, (m.projected / maxBar) * 100) : 0;
                  const isSel = subFilters.mesYm === m.ymTarget;
                  return (
                    <button
                      key={m.monthPad}
                      type="button"
                      onClick={() => onToggleSubFilter('mesYm', m.ymTarget)}
                      className={`flex flex-col items-center gap-1.5 cursor-pointer p-1 rounded-xs transition-colors ${
                        isSel ? 'bg-[#FDB813]/15 ring-1 ring-[#FDB813]' : 'hover:bg-white/5'
                      }`}
                      title={`${m.label} · ${baseYear}: ${formatARS(m.base)} | ${targetYear} Real: ${formatARS(m.target)} | Proy.: ${formatARS(m.projected)}`}
                    >
                      <div className="w-full h-36 flex items-end justify-center gap-1">
                        <div
                          className="w-2.5 bg-slate-400/80 rounded-t-xs transition-all"
                          style={{ height: `${hBase}%` }}
                        />
                        {m.target > 0 ? (
                          <div
                            className="w-2.5 bg-[#FDB813] rounded-t-xs transition-all"
                            style={{ height: `${hTarget}%` }}
                          />
                        ) : (
                          <div
                            className="w-2.5 border border-dashed border-emerald-400 bg-emerald-500/35 rounded-t-xs transition-all"
                            style={{ height: `${hProj}%` }}
                          />
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-bold ${
                          isSel ? 'text-[#FDB813] font-black' : 'text-neutral-300'
                        }`}
                      >
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {/* Tablas Comparativas por Local y Vendedor */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden">
            <div className="px-3.5 py-2 bg-black/30 border-b border-white/10 text-[10px] font-black uppercase tracking-wider text-[#FDB813]">
              Comparativa por Sucursal ({baseYear} vs {targetYear})
            </div>
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase text-neutral-400 border-b border-white/10">
                <tr>
                  <th className="py-2 px-3 text-left">Local</th>
                  <th className="py-2 px-3 text-right">{baseYear}</th>
                  <th className="py-2 px-3 text-right">{targetYear}</th>
                  <th className="py-2 px-3 text-right">Var. %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {yearComparison.branchRows.map((row) => (
                  <tr
                    key={row.branch}
                    onClick={() => onToggleSubFilter('local', row.branch)}
                    className="hover:bg-white/5 cursor-pointer"
                  >
                    <td className="py-2 px-3 font-bold text-white">{row.branch}</td>
                    <td className="py-2 px-3 text-right font-mono text-neutral-300">
                      {row.base > 0 ? formatARSCompact(row.base) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-[#FDB813]">
                      {row.target > 0 ? formatARSCompact(row.target) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold">
                      {row.pct === null ? (
                        <span className="text-neutral-500">-</span>
                      ) : (
                        <span className={row.pct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {row.pct >= 0 ? '+' : ''}
                          {row.pct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden">
            <div className="px-3.5 py-2 bg-black/30 border-b border-white/10 text-[10px] font-black uppercase tracking-wider text-[#FDB813]">
              Comparativa por Vendedor ({baseYear} vs {targetYear})
            </div>
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase text-neutral-400 border-b border-white/10">
                <tr>
                  <th className="py-2 px-3 text-left">Vendedor</th>
                  <th className="py-2 px-3 text-right">{baseYear}</th>
                  <th className="py-2 px-3 text-right">{targetYear}</th>
                  <th className="py-2 px-3 text-right">Var. %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {yearComparison.sellerRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-neutral-400">
                      Sin vendedores registrados.
                    </td>
                  </tr>
                ) : (
                  yearComparison.sellerRows.map((row) => (
                    <tr
                      key={row.seller}
                      onClick={() => onToggleSubFilter('vendedor', row.seller)}
                      className="hover:bg-white/5 cursor-pointer"
                    >
                      <td className="py-2 px-3 font-bold text-white truncate max-w-[140px]">
                        {row.seller}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-neutral-300">
                        {row.base > 0 ? formatARSCompact(row.base) : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#FDB813]">
                        {row.target > 0 ? formatARSCompact(row.target) : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {row.pct === null ? (
                          <span className="text-neutral-500">-</span>
                        ) : (
                          <span className={row.pct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {row.pct >= 0 ? '+' : ''}
                            {row.pct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* BLOQUE 2: CREADOR DE GRÁFICOS PROPIOS EN LA APP */}
      {/* ======================================================== */}
      <div className="bg-[#252525] border border-white/10 rounded-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FDB813] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              MIS GRÁFICOS PERSONALIZADOS ({customCharts.length})
            </span>
            <h4 className="text-base font-display font-bold uppercase tracking-wider text-white mt-0.5">
              Creá tus propios gráficos directo desde acá
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {savingMsg && (
              <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> {savingMsg}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                if (isBuilderOpen && !editingChartId) {
                  setIsBuilderOpen(false);
                } else {
                  setEditingChartId(null);
                  setDraftChart({
                    title: '',
                    source: 'ventas',
                    chartType: 'bars',
                    groupBy: 'vendedor',
                    metric: 'total',
                    yearFilter: 'TODOS',
                    topLimit: 10,
                    width: 'half',
                  });
                  setIsBuilderOpen(true);
                }
              }}
              className="px-4 py-2 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              {isBuilderOpen && !editingChartId ? 'Cerrar Creador' : 'Crear Nuevo Gráfico'}
            </button>
          </div>
        </div>

        {/* Botones rápidos de 1 clic */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-neutral-400 font-bold uppercase text-[10px] mr-1">
            Agregar rápido:
          </span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.title}
              type="button"
              onClick={() => handleAddQuickPreset(p)}
              className="px-2.5 py-1 bg-[#1B1B1B] hover:bg-white/10 border border-white/15 rounded-xs text-neutral-200 font-bold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3 text-[#FDB813]" />
              {p.title}
            </button>
          ))}
        </div>

        {/* Formulario Constructor de Gráficos */}
        {isBuilderOpen && (
          <form
            onSubmit={handleSaveChartFromBuilder}
            className="bg-[#1B1B1B] border border-[#FDB813]/50 rounded-xs p-4 space-y-4 animate-fadeIn"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h5 className="text-xs font-black uppercase tracking-wider text-[#FDB813] flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {editingChartId ? 'Editar Gráfico Personalizado' : 'Diseñador de Nuevo Gráfico'}
              </h5>
              <button
                type="button"
                onClick={() => {
                  setIsBuilderOpen(false);
                  setEditingChartId(null);
                }}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                  Título del Gráfico *
                </label>
                <input
                  type="text"
                  required
                  value={draftChart.title}
                  onChange={(e) => setDraftChart({ ...draftChart, title: e.target.value })}
                  placeholder="Ej: Ventas 2025 por Vendedor"
                  className="w-full px-3 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-semibold outline-none focus:border-[#FDB813]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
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
                  className="w-full px-3 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none"
                >
                  <option value="ventas">Base General (Ventas)</option>
                  <option value="no_ventas">Base No Ventas</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                  Tipo de Gráfico
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'bars', label: 'Barras', Icon: BarChart3 },
                      { id: 'donut', label: 'Torta', Icon: PieChart },
                      { id: 'line', label: 'Línea', Icon: TrendingUp },
                      { id: 'table', label: 'Tabla', Icon: Table2 },
                    ] as Array<{ id: CustomSalesChartType; label: string; Icon: React.ElementType }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDraftChart({ ...draftChart, chartType: id })}
                      className={`py-1.5 px-1 rounded-xs border text-[10px] font-bold flex flex-col items-center gap-0.5 cursor-pointer ${
                        draftChart.chartType === id
                          ? 'bg-[#FDB813] text-[#18231C] border-[#FDB813]'
                          : 'bg-[#252525] text-neutral-300 border-white/15 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                  Agrupar Por (Eje / Concepto)
                </label>
                <select
                  value={draftChart.groupBy}
                  onChange={(e) =>
                    setDraftChart({
                      ...draftChart,
                      groupBy: e.target.value as CustomSalesChartGroupBy,
                    })
                  }
                  className="w-full px-3 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none"
                >
                  {(draftChart.source === 'no_ventas'
                    ? GROUP_OPTIONS_NO_VENTAS
                    : GROUP_OPTIONS_VENTAS
                  ).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                  Métrica a Medir
                </label>
                <select
                  value={draftChart.metric}
                  onChange={(e) =>
                    setDraftChart({
                      ...draftChart,
                      metric: e.target.value as CustomSalesChartMetric,
                    })
                  }
                  disabled={draftChart.source === 'no_ventas'}
                  className="w-full px-3 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none disabled:opacity-60"
                >
                  {draftChart.source === 'no_ventas' ? (
                    <option value="noVentasCount">Cantidad de No Ventas</option>
                  ) : (
                    METRIC_OPTIONS_VENTAS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                    Año Fijo
                  </label>
                  <select
                    value={draftChart.yearFilter || 'TODOS'}
                    onChange={(e) => setDraftChart({ ...draftChart, yearFilter: e.target.value })}
                    className="w-full px-2 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none"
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
                  <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                    Límite
                  </label>
                  <select
                    value={draftChart.topLimit ?? 10}
                    onChange={(e) =>
                      setDraftChart({ ...draftChart, topLimit: Number(e.target.value) })
                    }
                    className="w-full px-2 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none"
                  >
                    <option value={10}>Top 10</option>
                    <option value={15}>Top 15</option>
                    <option value={25}>Top 25</option>
                    <option value={0}>Todos</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-neutral-400 mb-1">
                    Ancho
                  </label>
                  <select
                    value={draftChart.width || 'half'}
                    onChange={(e) =>
                      setDraftChart({
                        ...draftChart,
                        width: e.target.value as 'half' | 'full',
                      })
                    }
                    className="w-full px-2 py-2 bg-[#252525] border border-white/15 rounded-xs text-xs text-white font-bold outline-none"
                  >
                    <option value="half">1/2 fila</option>
                    <option value="full">Completo</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Vista previa en tiempo real */}
            <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 space-y-2">
              <div className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                Vista previa en vivo: {draftChart.title || 'Mi nuevo gráfico'}
              </div>
              {renderCustomChartBody({
                id: 'preview',
                createdAt: '',
                ...draftChart,
                title: draftChart.title || 'Vista previa',
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsBuilderOpen(false);
                  setEditingChartId(null);
                }}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xs text-xs font-bold uppercase cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                {editingChartId ? 'Guardar Cambios' : 'Agregar Gráfico al Tablero'}
              </button>
            </div>
          </form>
        )}

        {/* Grilla de gráficos personalizados guardados */}
        {customCharts.length === 0 ? (
          <div className="bg-[#1B1B1B] border border-dashed border-white/15 rounded-xs p-8 text-center space-y-2">
            <BarChart3 className="w-8 h-8 text-[#FDB813]/70 mx-auto" />
            <p className="text-xs font-bold text-neutral-200">
              Todavía no agregaste gráficos propios en este tablero.
            </p>
            <p className="text-[11px] text-neutral-400 max-w-lg mx-auto">
              Usá <strong>Crear Nuevo Gráfico</strong> o cualquiera de los botones de <strong>Agregar rápido</strong> de arriba para armar comparativas por año, por cliente, por vendedor o por tipo de empresa cuando se te ocurra una idea.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {customCharts.map((cfg) => (
              <div
                key={cfg.id}
                className={`bg-[#1B1B1B] border border-white/10 rounded-xs p-4 space-y-3 ${
                  cfg.width === 'full' ? 'lg:col-span-2' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="min-w-0">
                    <h5 className="text-xs font-black uppercase tracking-wider text-white truncate">
                      {cfg.title}
                    </h5>
                    <p className="text-[10px] text-neutral-400">
                      {cfg.source === 'ventas' ? 'Ventas' : 'No Ventas'} ·{' '}
                      {cfg.yearFilter && cfg.yearFilter !== 'TODOS'
                        ? `Año ${cfg.yearFilter}`
                        : 'Según filtro global'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleWidth(cfg.id)}
                      className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/10 rounded-xs cursor-pointer"
                      title={cfg.width === 'full' ? 'Reducir a media fila' : 'Expandir a ancho completo'}
                    >
                      {cfg.width === 'full' ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateChart(cfg)}
                      className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/10 rounded-xs cursor-pointer"
                      title="Duplicar gráfico"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEditChart(cfg)}
                      className="p-1.5 text-neutral-400 hover:text-[#FDB813] hover:bg-white/10 rounded-xs cursor-pointer"
                      title="Editar configuración"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomChart(cfg.id)}
                      className="p-1.5 text-neutral-400 hover:text-red-400 hover:bg-red-500/10 rounded-xs cursor-pointer"
                      title="Eliminar gráfico"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {renderCustomChartBody(cfg)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
