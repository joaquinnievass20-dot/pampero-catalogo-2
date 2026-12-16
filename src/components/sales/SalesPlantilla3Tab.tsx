import React, { useMemo, useState } from 'react';
import {
  CustomSalesChartConfig,
  CustomSalesChartGroupBy,
  SalesGeneralRow,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarRange,
  Percent,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { CustomSalesChartBody, formatChartNumber } from './CustomSalesChartRenderer';
import {
  resolveCanonicalSellerName,
  TeamAccountMember,
} from '../../utils/teamAccountsRules';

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
  appearanceConfig?: SalesModuleAppearanceConfig;
  customCharts?: CustomSalesChartConfig[];
  staffAccounts?: TeamAccountMember[];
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

const toIso = (dt: Date): string =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

const getInitialPeriodDefaults = () => {
  const today = getTodayIsoLocal();
  const [y, m, d] = today.split('-').map(Number);
  const thisMonthStart = `${today.slice(0, 7)}-01`;
  const prevMonthFirst = new Date(y, m - 2, 1);
  const prevMonthLast = new Date(y, m - 1, 0);
  return {
    aFrom: toIso(prevMonthFirst),
    aTo: toIso(prevMonthLast),
    bFrom: thisMonthStart,
    bTo: today,
    todayDay: d,
  };
};

interface PeriodSummaryMetrics {
  total: number;
  units: number;
  tickets: number;
  avgTicket: number;
  byBranch: Map<string, number>;
  byClientType: { salon: number; empresa: number };
  bySeller: Map<string, number>;
}

const computePeriodMetrics = (
  rows: SalesGeneralRow[],
  staffAccounts: TeamAccountMember[] = []
): PeriodSummaryMetrics => {
  let total = 0;
  let units = 0;
  const tickets = new Set<string>();
  const byBranch = new Map<string, number>();
  const byClientType = { salon: 0, empresa: 0 };
  const bySeller = new Map<string, number>();

  rows.forEach((r) => {
    const amt = Number(r.total) || 0;
    const qty = Number(r.cantidad) || 0;
    const loc = normalizeSalesLocal(r.local);
    const seller = resolveCanonicalSellerName(r.vendedor, staffAccounts, {
      fallback: 'General',
      includeBranchLabels: false,
    });
    const fac = (r.factura || r.id || '').trim();

    total += amt;
    units += qty;
    if (fac) tickets.add(`${loc}|${r.dateIso}|${fac}`);
    byBranch.set(loc, (byBranch.get(loc) || 0) + amt);
    if (r.tipoCliente === 'Empresa') byClientType.empresa += amt;
    else byClientType.salon += amt;
    bySeller.set(seller, (bySeller.get(seller) || 0) + amt);
  });

  const ticketCount = tickets.size;
  return {
    total,
    units,
    tickets: ticketCount,
    avgTicket: ticketCount > 0 ? total / ticketCount : 0,
    byBranch,
    byClientType,
    bySeller,
  };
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
  appearanceConfig,
  customCharts = [],
  staffAccounts = [],
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const cardBg = app.dashboardCardBgColor || '#252525';
  const primaryColor = app.chartPrimaryColor || '#FDB813';
  const posColor = app.positiveColor || '#34D399';
  const negColor = app.negativeColor || '#F87171';

  const currentYear = getTodayIsoLocal().slice(0, 4);
  const prevYearDefault = String(Number(currentYear) - 1);

  const defaults = useMemo(() => getInitialPeriodDefaults(), []);
  const [periodAFrom, setPeriodAFrom] = useState<string>(defaults.aFrom);
  const [periodATo, setPeriodATo] = useState<string>(defaults.aTo);
  const [periodBFrom, setPeriodBFrom] = useState<string>(defaults.bFrom);
  const [periodBTo, setPeriodBTo] = useState<string>(defaults.bTo);
  const [activePresetId, setActivePresetId] = useState<string>('this_vs_prev_month');
  const [momMetric, setMomMetric] = useState<'total' | 'units' | 'tickets'>('total');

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

  // Filtrado respetando Local y subfiltros de sucursal/vendedor/tipo para comparativas temporales
  const comparisonRows = useMemo(() => {
    return allRows.filter((r) => {
      const loc = normalizeSalesLocal(r.local);
      if (branchFilter !== 'TODOS' && loc !== branchFilter) return false;
      if (subFilters.local && loc !== subFilters.local) return false;
      if (subFilters.tipoCliente && r.tipoCliente !== subFilters.tipoCliente) return false;
      if (
        subFilters.vendedor &&
        resolveCanonicalSellerName(r.vendedor, staffAccounts, {
          fallback: 'General',
          includeBranchLabels: false,
        }) !== subFilters.vendedor
      ) {
        return false;
      }
      return true;
    });
  }, [allRows, branchFilter, subFilters.local, subFilters.tipoCliente, subFilters.vendedor, staffAccounts]);

  // Presets rápidos de comparación de 2 períodos
  const applyTwoPeriodPreset = (
    preset: 'this_vs_prev_month' | 'this_vs_prev_month_same_day' | 'last7_vs_prev7' | 'month_yoy'
  ) => {
    const today = getTodayIsoLocal();
    const [y, m, d] = today.split('-').map(Number);
    setActivePresetId(preset);

    if (preset === 'this_vs_prev_month') {
      const prevStart = new Date(y, m - 2, 1);
      const prevEnd = new Date(y, m - 1, 0);
      setPeriodAFrom(toIso(prevStart));
      setPeriodATo(toIso(prevEnd));
      setPeriodBFrom(`${today.slice(0, 7)}-01`);
      setPeriodBTo(today);
      return;
    }

    if (preset === 'this_vs_prev_month_same_day') {
      const prevStart = new Date(y, m - 2, 1);
      const prevLastDay = new Date(y, m - 1, 0).getDate();
      const clampedDay = Math.min(d, prevLastDay);
      const prevEndSameDay = new Date(y, m - 2, clampedDay);
      setPeriodAFrom(toIso(prevStart));
      setPeriodATo(toIso(prevEndSameDay));
      setPeriodBFrom(`${today.slice(0, 7)}-01`);
      setPeriodBTo(today);
      return;
    }

    if (preset === 'last7_vs_prev7') {
      const bEnd = new Date(y, m - 1, d);
      const bStart = new Date(y, m - 1, d - 6);
      const aEnd = new Date(y, m - 1, d - 7);
      const aStart = new Date(y, m - 1, d - 13);
      setPeriodAFrom(toIso(aStart));
      setPeriodATo(toIso(aEnd));
      setPeriodBFrom(toIso(bStart));
      setPeriodBTo(toIso(bEnd));
      return;
    }

    // month_yoy: Este mes vs mismo mes año anterior
    const lastYearMonthStart = new Date(y - 1, m - 1, 1);
    const lastYearMonthEnd = new Date(y - 1, m, 0);
    setPeriodAFrom(toIso(lastYearMonthStart));
    setPeriodATo(toIso(lastYearMonthEnd));
    setPeriodBFrom(`${today.slice(0, 7)}-01`);
    setPeriodBTo(today);
  };

  // Cálculo Comparador de 2 Períodos
  const twoPeriodData = useMemo(() => {
    const rowsA = comparisonRows.filter(
      (r) => (!periodAFrom || r.dateIso >= periodAFrom) && (!periodATo || r.dateIso <= periodATo)
    );
    const rowsB = comparisonRows.filter(
      (r) => (!periodBFrom || r.dateIso >= periodBFrom) && (!periodBTo || r.dateIso <= periodBTo)
    );
    const mA = computePeriodMetrics(rowsA, staffAccounts);
    const mB = computePeriodMetrics(rowsB, staffAccounts);

    const calcPct = (base: number, curr: number): number | null =>
      base > 0 ? ((curr - base) / base) * 100 : null;

    const allBranchKeys = Array.from(
      new Set([...localOptions, ...mA.byBranch.keys(), ...mB.byBranch.keys()])
    );
    const branchDeltas = allBranchKeys
      .map((branch) => {
        const valA = mA.byBranch.get(branch) || 0;
        const valB = mB.byBranch.get(branch) || 0;
        return {
          branch,
          valA,
          valB,
          diff: valB - valA,
          pct: calcPct(valA, valB),
        };
      })
      .filter((x) => x.valA > 0 || x.valB > 0)
      .sort((a, b) => Math.max(b.valB, b.valA) - Math.max(a.valB, a.valA));

    const clientTypeDeltas: Array<{
      type: 'Salón' | 'Empresa';
      valA: number;
      valB: number;
      diff: number;
      pct: number | null;
    }> = [
      {
        type: 'Salón',
        valA: mA.byClientType.salon,
        valB: mB.byClientType.salon,
        diff: mB.byClientType.salon - mA.byClientType.salon,
        pct: calcPct(mA.byClientType.salon, mB.byClientType.salon),
      },
      {
        type: 'Empresa',
        valA: mA.byClientType.empresa,
        valB: mB.byClientType.empresa,
        diff: mB.byClientType.empresa - mA.byClientType.empresa,
        pct: calcPct(mA.byClientType.empresa, mB.byClientType.empresa),
      },
    ];

    const allSellers = Array.from(new Set([...mA.bySeller.keys(), ...mB.bySeller.keys()]));
    const sellerDeltas = allSellers
      .map((seller) => {
        const valA = mA.bySeller.get(seller) || 0;
        const valB = mB.bySeller.get(seller) || 0;
        return {
          seller,
          valA,
          valB,
          diff: valB - valA,
          pct: calcPct(valA, valB),
        };
      })
      .filter((x) => x.valA > 0 || x.valB > 0)
      .sort((a, b) => Math.max(b.valB, b.valA) - Math.max(a.valB, a.valA))
      .slice(0, 10);

    return {
      mA,
      mB,
      totalPct: calcPct(mA.total, mB.total),
      unitsPct: calcPct(mA.units, mB.units),
      ticketsPct: calcPct(mA.tickets, mB.tickets),
      avgTicketPct: calcPct(mA.avgTicket, mB.avgTicket),
      branchDeltas,
      clientTypeDeltas,
      sellerDeltas,
    };
  }, [comparisonRows, periodAFrom, periodATo, periodBFrom, periodBTo, localOptions]);

  // Evolución de Variación % Mes a Mes (MoM)
  const momTimeline = useMemo(() => {
    const map = new Map<
      string,
      { ym: string; label: string; total: number; units: number; tickets: Set<string> }
    >();
    comparisonRows.forEach((r) => {
      const ym = String(r.dateIso || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) return;
      if (!map.has(ym)) {
        const [yr, mo] = ym.split('-').map(Number);
        map.set(ym, {
          ym,
          label: `${MONTHS_LABELS_ES[(mo - 1) % 12] || mo} ${yr}`,
          total: 0,
          units: 0,
          tickets: new Set<string>(),
        });
      }
      const b = map.get(ym)!;
      b.total += Number(r.total) || 0;
      b.units += Number(r.cantidad) || 0;
      const fac = (r.factura || r.id || '').trim();
      if (fac) b.tickets.add(`${normalizeSalesLocal(r.local)}|${r.dateIso}|${fac}`);
    });

    const sorted = Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
    return sorted.map((m, idx) => {
      const prev = idx > 0 ? sorted[idx - 1] : null;
      const valCurr = momMetric === 'total' ? m.total : momMetric === 'units' ? m.units : m.tickets.size;
      const valPrev = prev
        ? momMetric === 'total'
          ? prev.total
          : momMetric === 'units'
            ? prev.units
            : prev.tickets.size
        : 0;
      const diff = prev ? valCurr - valPrev : 0;
      const pct = prev && valPrev > 0 ? (diff / valPrev) * 100 : null;
      return {
        ym: m.ym,
        label: m.label,
        prevLabel: prev?.label || '-',
        valCurr,
        valPrev,
        diff,
        pct,
      };
    });
  }, [comparisonRows, momMetric]);

  // Comparativa Interanual y Proyecciones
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

    const activeTargetMonths = targetMonths.filter((m) => m.total > 0);
    const avgTargetMonthly =
      activeTargetMonths.length > 0
        ? activeTargetMonths.reduce((acc, m) => acc + m.total, 0) / activeTargetMonths.length
        : 0;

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
        projected = mTarget;
      } else if (isCurrentMonthOfTarget && mTarget > 0) {
        const runRate = (mTarget / Math.max(1, todayDayNum)) * daysInCurrentMonth;
        const baseRef = mBase > 0 ? mBase * factor : 0;
        projected = baseRef > 0 ? (runRate + baseRef) / 2 : runRate;
      } else if (mBase > 0) {
        projected = mBase * factor;
      } else if (avgTargetMonthly > 0) {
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

  const renderPctChip = (pct: number | null, suffix = '') => {
    if (pct === null) {
      return <span className="text-[10px] font-bold text-neutral-500">Sin base</span>;
    }
    const positive = pct >= 0;
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-black tabular-nums"
        style={{ color: positive ? posColor : negColor }}
      >
        {positive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
        {positive ? '+' : ''}
        {pct.toFixed(1)}% {suffix}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* ======================================================================== */}
      {/* BLOQUE 1: COMPARADOR LIBRE DE 2 PERÍODOS (AUMENTOS Y DISMINUCIONES %)    */}
      {/* ======================================================================== */}
      <div
        style={{ backgroundColor: cardBg }}
        className="border border-white/10 rounded-xs p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <span
              style={{ color: primaryColor }}
              className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-1.5"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              COMPARADOR DE 2 PERÍODOS · VARIACIÓN %
            </span>
            <h4 className="text-base font-display font-bold uppercase tracking-wider text-white mt-0.5">
              Medí aumentos y disminuciones porcentuales entre dos fechas
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'this_vs_prev_month', label: 'Este mes vs Mes pasado' },
                { id: 'this_vs_prev_month_same_day', label: 'A igual día mes ant.' },
                { id: 'last7_vs_prev7', label: 'Últ. 7d vs 7d ant.' },
                { id: 'month_yoy', label: 'Mes vs Año anterior' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyTwoPeriodPreset(btn.id)}
                style={
                  activePresetId === btn.id
                    ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                    : undefined
                }
                className={`px-2.5 py-1.5 rounded-xs text-[10px] font-black uppercase tracking-wider border cursor-pointer transition-colors ${
                  activePresetId === btn.id
                    ? ''
                    : 'bg-[#1B1B1B] text-neutral-300 border-white/15 hover:bg-white/10'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {/* Selectores de Fechas Período A y Período B */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
              Período A (Base)
            </span>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={periodAFrom}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setPeriodAFrom(e.target.value);
                }}
                className="px-2 py-1 bg-[#252525] border border-white/15 rounded-xs text-xs text-white"
              />
              <span className="text-xs text-neutral-400">a</span>
              <input
                type="date"
                value={periodATo}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setPeriodATo(e.target.value);
                }}
                className="px-2 py-1 bg-[#252525] border border-white/15 rounded-xs text-xs text-white"
              />
            </div>
          </div>

          <div
            style={{ borderColor: `${primaryColor}55` }}
            className="bg-[#1B1B1B] border rounded-xs p-3 flex flex-wrap items-center justify-between gap-2"
          >
            <span
              style={{ color: primaryColor }}
              className="text-[10px] font-black uppercase tracking-wider"
            >
              Período B (Actual / Comparado)
            </span>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={periodBFrom}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setPeriodBFrom(e.target.value);
                }}
                className="px-2 py-1 bg-[#252525] border border-white/15 rounded-xs text-xs text-white"
              />
              <span className="text-xs text-neutral-400">a</span>
              <input
                type="date"
                value={periodBTo}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setPeriodBTo(e.target.value);
                }}
                className="px-2 py-1 bg-[#252525] border border-white/15 rounded-xs text-xs text-white"
              />
            </div>
          </div>
        </div>

        {/* 4 Scorecards de Variación % */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              title: 'Facturación Total',
              curr: formatARS(twoPeriodData.mB.total),
              base: formatARS(twoPeriodData.mA.total),
              diff: twoPeriodData.mB.total - twoPeriodData.mA.total,
              pct: twoPeriodData.totalPct,
              isCurrency: true,
            },
            {
              title: 'Prendas / Unidades',
              curr: `${formatChartNumber(twoPeriodData.mB.units, 0)} u.`,
              base: `${formatChartNumber(twoPeriodData.mA.units, 0)} u.`,
              diff: twoPeriodData.mB.units - twoPeriodData.mA.units,
              pct: twoPeriodData.unitsPct,
              isCurrency: false,
            },
            {
              title: 'Tickets Cerrados',
              curr: formatChartNumber(twoPeriodData.mB.tickets, 0),
              base: formatChartNumber(twoPeriodData.mA.tickets, 0),
              diff: twoPeriodData.mB.tickets - twoPeriodData.mA.tickets,
              pct: twoPeriodData.ticketsPct,
              isCurrency: false,
            },
            {
              title: 'Ticket Promedio',
              curr: formatARS(twoPeriodData.mB.avgTicket),
              base: formatARS(twoPeriodData.mA.avgTicket),
              diff: twoPeriodData.mB.avgTicket - twoPeriodData.mA.avgTicket,
              pct: twoPeriodData.avgTicketPct,
              isCurrency: true,
            },
          ].map((kpi) => (
            <div
              key={kpi.title}
              className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-1 min-w-0"
              title={`${kpi.title}: ${kpi.curr} (Base: ${kpi.base})`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 truncate">
                  {kpi.title}
                </span>
                {renderPctChip(kpi.pct)}
              </div>
              <div className="text-base xl:text-lg font-black text-white tabular-nums break-words leading-tight">
                {kpi.curr}
              </div>
              <div className="text-[10.5px] text-neutral-400 font-mono break-words">
                Base: {kpi.base} · Dif.: {kpi.diff >= 0 ? '+' : ''}
                {kpi.isCurrency ? formatARSCompact(kpi.diff) : formatChartNumber(kpi.diff, 0)}
              </div>
            </div>
          ))}
        </div>

        {/* Desglose de Variación % por Local, Canal y Vendedor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Por Sucursal */}
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-2.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-neutral-300 border-b border-white/10 pb-1.5">
              Variación % por Sucursal
            </div>
            {twoPeriodData.branchDeltas.length === 0 ? (
              <div className="py-6 text-center text-xs text-neutral-500">Sin movimientos</div>
            ) : (
              <div className="space-y-2">
                {twoPeriodData.branchDeltas.map((b) => {
                  const isSel = subFilters.local === b.branch;
                  return (
                    <button
                      key={b.branch}
                      type="button"
                      onClick={() => onToggleSubFilter('local', b.branch)}
                      className={`w-full text-left p-2 rounded-xs border transition-colors cursor-pointer ${
                        isSel
                          ? 'border-[#FDB813] bg-[#FDB813]/10'
                          : 'border-white/5 bg-white/[0.02] hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white">{b.branch}</span>
                        {renderPctChip(b.pct)}
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400 mt-1">
                        <span>Base: {formatARSCompact(b.valA)}</span>
                        <span style={{ color: primaryColor }}>Actual: {formatARSCompact(b.valB)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Por Canal Salón vs Empresa */}
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-2.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-neutral-300 border-b border-white/10 pb-1.5">
              Variación % Salón vs Empresas
            </div>
            <div className="space-y-2">
              {twoPeriodData.clientTypeDeltas.map((c) => {
                const isSel = subFilters.tipoCliente === c.type;
                return (
                  <button
                    key={c.type}
                    type="button"
                    onClick={() => onToggleSubFilter('tipoCliente', c.type)}
                    className={`w-full text-left p-2.5 rounded-xs border transition-colors cursor-pointer ${
                      isSel
                        ? 'border-[#FDB813] bg-[#FDB813]/10'
                        : 'border-white/5 bg-white/[0.02] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">{c.type}</span>
                      {renderPctChip(c.pct)}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400 mt-1">
                      <span>Base: {formatARS(c.valA)}</span>
                      <span style={{ color: primaryColor }}>Actual: {formatARS(c.valB)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Por Vendedor */}
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-2.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-neutral-300 border-b border-white/10 pb-1.5">
              Variación % por Vendedor (Top 10)
            </div>
            {twoPeriodData.sellerDeltas.length === 0 ? (
              <div className="py-6 text-center text-xs text-neutral-500">Sin vendedores en el rango</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {twoPeriodData.sellerDeltas.map((s) => {
                  const isSel = subFilters.vendedor === s.seller;
                  return (
                    <button
                      key={s.seller}
                      type="button"
                      onClick={() => onToggleSubFilter('vendedor', s.seller)}
                      className={`w-full text-left px-2 py-1.5 rounded-xs border transition-colors cursor-pointer ${
                        isSel
                          ? 'border-[#FDB813] bg-[#FDB813]/10'
                          : 'border-white/5 hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-white truncate">{s.seller}</span>
                        {renderPctChip(s.pct)}
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400">
                        <span>{formatARSCompact(s.valA)} → {formatARSCompact(s.valB)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ======================================================================== */}
      {/* BLOQUE 2: EVOLUCIÓN DE VARIACIÓN % MES A MES (MoM)                       */}
      {/* ======================================================================== */}
      <div
        style={{ backgroundColor: cardBg }}
        className="border border-white/10 rounded-xs p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <span
              style={{ color: primaryColor }}
              className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-1.5"
            >
              <Percent className="w-3.5 h-3.5" />
              VARIACIÓN PORCENTUAL MES CONTRA MES ANTERIOR (MoM)
            </span>
            <h4 className="text-base font-display font-bold uppercase tracking-wider text-white mt-0.5">
              Cuánto aumentó o bajó cada mes respecto al anterior
            </h4>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'total', label: 'Facturación ($)' },
                { id: 'units', label: 'Prendas (u.)' },
                { id: 'tickets', label: 'Tickets' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMomMetric(opt.id)}
                style={
                  momMetric === opt.id
                    ? { backgroundColor: primaryColor, color: '#18231C' }
                    : undefined
                }
                className={`px-2.5 py-1.5 rounded-xs text-[10px] font-black uppercase cursor-pointer ${
                  momMetric === opt.id
                    ? ''
                    : 'bg-[#1B1B1B] text-neutral-300 border border-white/10 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {momTimeline.length < 2 ? (
          <div className="py-8 text-center text-xs text-neutral-400">
            Se necesitan al menos 2 meses cargados para calcular variación porcentual mensual.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Barras de % variación */}
            <div className="lg:col-span-7 bg-[#1B1B1B] border border-white/10 rounded-xs p-4 min-w-0">
              {(() => {
                const maxAbsPct = Math.max(15, ...momTimeline.map((m) => Math.abs(m.pct || 0)));
                return (
                  <div className="h-60 flex items-end gap-2.5 overflow-x-auto pt-4 pb-2">
                    {momTimeline.map((m) => {
                      const pct = m.pct;
                      const isPos = (pct ?? 0) >= 0;
                      const hPct =
                        pct === null ? 8 : Math.max(10, (Math.abs(pct) / maxAbsPct) * 100);
                      const isSel = subFilters.mesYm === m.ym;
                      return (
                        <button
                          key={m.ym}
                          type="button"
                          onClick={() => onToggleSubFilter('mesYm', m.ym)}
                          className={`flex-1 min-w-[68px] shrink-0 flex flex-col items-center gap-1.5 h-full justify-end p-1 rounded-xs cursor-pointer ${
                            isSel ? 'bg-white/10 ring-1 ring-[#FDB813]' : 'hover:bg-white/5'
                          }`}
                          title={`${m.label}: ${
                            momMetric === 'total'
                              ? formatARS(m.valCurr)
                              : formatChartNumber(m.valCurr, 0)
                          }${pct !== null ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs ${m.prevLabel})` : ''}`}
                        >
                          <span
                            className="text-[10px] font-black tabular-nums whitespace-nowrap"
                            style={{ color: pct === null ? '#9CA3AF' : isPos ? posColor : negColor }}
                          >
                            {pct === null ? 'Base' : `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`}
                          </span>
                          <div className="w-full max-w-[36px] h-36 bg-[#252525] rounded-t-xs flex items-end overflow-hidden">
                            <div
                              className="w-full rounded-t-xs transition-all"
                              style={{
                                height: `${hPct}%`,
                                backgroundColor:
                                  pct === null ? '#64748B' : isPos ? posColor : negColor,
                              }}
                            />
                          </div>
                          <span className="text-[9.5px] font-bold text-neutral-300 whitespace-nowrap">
                            {m.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Tabla detallada MoM */}
            <div className="lg:col-span-5 bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden max-h-60 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-black/40 text-[10px] font-black uppercase text-neutral-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-3 text-left">Mes</th>
                    <th className="py-2 px-3 text-right">Actual</th>
                    <th className="py-2 px-3 text-right">Mes Ant.</th>
                    <th className="py-2 px-3 text-right">Var. %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {[...momTimeline].reverse().map((m) => {
                    const isSel = subFilters.mesYm === m.ym;
                    return (
                      <tr
                        key={m.ym}
                        onClick={() => onToggleSubFilter('mesYm', m.ym)}
                        className={`cursor-pointer ${
                          isSel ? 'bg-[#FDB813]/15' : 'hover:bg-white/5'
                        }`}
                      >
                        <td className="py-1.5 px-3 font-bold text-white">{m.label}</td>
                        <td className="py-1.5 px-3 text-right font-mono text-neutral-200">
                          {momMetric === 'total'
                            ? formatARSCompact(m.valCurr)
                            : formatChartNumber(m.valCurr, 0)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono text-neutral-400">
                          {m.valPrev > 0
                            ? momMetric === 'total'
                              ? formatARSCompact(m.valPrev)
                              : formatChartNumber(m.valPrev, 0)
                            : '-'}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-black">
                          {m.pct === null ? (
                            <span className="text-neutral-500">Base</span>
                          ) : (
                            <span style={{ color: m.pct >= 0 ? posColor : negColor }}>
                              {m.pct >= 0 ? '+' : ''}
                              {m.pct.toFixed(1)}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ======================================================================== */}
      {/* BLOQUE 3: COMPARATIVA INTERANUAL (2025 vs 2026) Y PROYECCIONES           */}
      {/* ======================================================================== */}
      <div
        style={{ backgroundColor: cardBg }}
        className="border border-white/10 rounded-xs p-4 sm:p-5 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <span
              style={{ color: primaryColor }}
              className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-1.5"
            >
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
                  style={{ color: primaryColor }}
                  className="w-20 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-black text-center outline-none"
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
              Todavía no hay ventas cargadas para el año <strong style={{ color: primaryColor }}>{baseYear}</strong>. Cuando subas tu planilla histórica desde <strong className="text-white">Base_General &gt; Importar Excel</strong>, todas las columnas comparativas y variaciones interanuales de {baseYear} vs {targetYear} se completarán automáticamente.
            </span>
          </div>
        )}

        {/* 4 Scorecards Comparativos y de Proyección */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-1 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block truncate">
              Facturado {targetYear} vs {baseYear}
            </span>
            <div className="text-base xl:text-lg font-black text-white tabular-nums break-words leading-tight">
              {formatARS(yearComparison.targetTotal)}
            </div>
            <div className="text-[10.5px] text-neutral-400 font-mono break-words">
              {baseYear}: {formatARS(yearComparison.baseTotal)}
            </div>
            <div>{renderPctChip(yearComparison.totalDeltaPct, `vs ${baseYear}`)}</div>
          </div>

          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-1 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block truncate">
              Prendas {targetYear} vs {baseYear}
            </span>
            <div className="text-base xl:text-lg font-black text-white tabular-nums break-words leading-tight">
              {formatChartNumber(yearComparison.targetUnits, 0)} u.
            </div>
            <div className="text-[10.5px] text-neutral-400 font-mono break-words">
              {baseYear}: {formatChartNumber(yearComparison.baseUnits, 0)} u. · {yearComparison.targetTicketsCount} tickets
            </div>
            <div>{renderPctChip(yearComparison.unitsDeltaPct, `vs ${baseYear}`)}</div>
          </div>

          <div className="bg-[#1B1B1B] border border-amber-400/30 rounded-xs p-3.5 space-y-1 min-w-0">
            <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-wider block truncate">
              Proyección Cierre Mes Actual
            </span>
            <div style={{ color: primaryColor }} className="text-base xl:text-lg font-black tabular-nums break-words leading-tight">
              {formatARS(yearComparison.currentMonthProjected)}
            </div>
            <div className="text-[10.5px] text-neutral-400">
              Ritmo diario + escenario ({growthAdjPct >= 0 ? '+' : ''}
              {growthAdjPct}%)
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-emerald-400/30 rounded-xs p-3.5 space-y-1 min-w-0">
            <span style={{ color: posColor }} className="text-[10px] font-black uppercase tracking-wider block truncate">
              Proyección Anual {targetYear}
            </span>
            <div style={{ color: posColor }} className="text-base xl:text-lg font-black tabular-nums break-words leading-tight">
              {formatARS(yearComparison.annualProjected)}
            </div>
            <div className="text-[10.5px] text-neutral-400">
              Real acumulado + meses restantes ({growthAdjPct >= 0 ? '+' : ''}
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
              <span className="inline-flex items-center gap-1.5" style={{ color: primaryColor }}>
                <span className="w-2.5 h-2.5 inline-block rounded-xs" style={{ backgroundColor: primaryColor }} />
                Real {targetYear}
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: posColor }}>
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
              <div className="overflow-x-auto pb-2">
                <div className="flex items-end gap-2 min-w-[780px] pt-3">
                  {yearComparison.monthlyCombined.map((m) => {
                    const hBase = m.base > 0 ? Math.max(4, (m.base / maxBar) * 100) : 0;
                    const hTarget = m.target > 0 ? Math.max(4, (m.target / maxBar) * 100) : 0;
                    const hProj = m.projected > 0 ? Math.max(4, (m.projected / maxBar) * 100) : 0;
                    const isSel = subFilters.mesYm === m.ymTarget;
                    const highlightVal = m.target > 0 ? m.target : m.projected;
                    return (
                      <button
                        key={m.monthPad}
                        type="button"
                        onClick={() => onToggleSubFilter('mesYm', m.ymTarget)}
                        className={`flex-1 min-w-[60px] flex flex-col items-center gap-1.5 cursor-pointer p-1 rounded-xs transition-colors ${
                          isSel ? 'bg-[#FDB813]/15 ring-1 ring-[#FDB813]' : 'hover:bg-white/5'
                        }`}
                        title={`${m.label} · ${baseYear}: ${formatARS(m.base)} | ${targetYear} Real: ${formatARS(m.target)} | Proy.: ${formatARS(m.projected)}`}
                      >
                        <span className="text-[8.5px] font-bold text-neutral-400 tabular-nums whitespace-nowrap">
                          {highlightVal > 0 ? formatARSCompact(highlightVal) : '-'}
                        </span>
                        <div className="w-full h-44 flex items-end justify-center gap-1.5">
                          <div
                            className="w-3 bg-slate-400/80 rounded-t-xs transition-all"
                            style={{ height: `${hBase}%` }}
                          />
                          {m.target > 0 ? (
                            <div
                              className="w-3 rounded-t-xs transition-all"
                              style={{ height: `${hTarget}%`, backgroundColor: primaryColor }}
                            />
                          ) : (
                            <div
                              className="w-3 border border-dashed border-emerald-400 bg-emerald-500/35 rounded-t-xs transition-all"
                              style={{ height: `${hProj}%` }}
                            />
                          )}
                        </div>
                        <span
                          className="text-[10px] font-bold whitespace-nowrap"
                          style={isSel ? { color: primaryColor, fontWeight: 900 } : undefined}
                        >
                          {m.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Tablas Comparativas por Local y Vendedor */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden min-w-0">
            <div
              style={{ color: primaryColor }}
              className="px-3.5 py-2 bg-black/30 border-b border-white/10 text-[10px] font-black uppercase tracking-wider"
            >
              Comparativa por Sucursal ({baseYear} vs {targetYear})
            </div>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 border-b border-white/10 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 text-left whitespace-nowrap">Local</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">{baseYear}</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">{targetYear}</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Var. %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {yearComparison.branchRows.map((row) => (
                    <tr
                      key={row.branch}
                      onClick={() => onToggleSubFilter('local', row.branch)}
                      className="hover:bg-white/5 cursor-pointer"
                    >
                      <td className="py-2 px-3 font-bold text-white whitespace-nowrap">{row.branch}</td>
                      <td className="py-2 px-3 text-right font-mono text-neutral-300 whitespace-nowrap">
                        {row.base > 0 ? formatARSCompact(row.base) : '-'}
                      </td>
                      <td style={{ color: primaryColor }} className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {row.target > 0 ? formatARSCompact(row.target) : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {row.pct === null ? (
                          <span className="text-neutral-500">-</span>
                        ) : (
                          <span style={{ color: row.pct >= 0 ? posColor : negColor }}>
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
          </div>

          <div className="bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden min-w-0">
            <div
              style={{ color: primaryColor }}
              className="px-3.5 py-2 bg-black/30 border-b border-white/10 text-[10px] font-black uppercase tracking-wider"
            >
              Comparativa por Vendedor ({baseYear} vs {targetYear})
            </div>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 border-b border-white/10 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 text-left whitespace-nowrap">Vendedor</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">{baseYear}</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">{targetYear}</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Var. %</th>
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
                        <td className="py-2 px-3 font-bold text-white truncate max-w-[160px]" title={row.seller}>
                          {row.seller}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-300 whitespace-nowrap">
                          {row.base > 0 ? formatARSCompact(row.base) : '-'}
                        </td>
                        <td style={{ color: primaryColor }} className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {row.target > 0 ? formatARSCompact(row.target) : '-'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {row.pct === null ? (
                            <span className="text-neutral-500">-</span>
                          ) : (
                            <span style={{ color: row.pct >= 0 ? posColor : negColor }}>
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
      </div>

      {/* ======================================================================== */}
      {/* BLOQUE 4: GRÁFICOS PERSONALIZADOS CONFIGURADOS DESDE PANEL DE CONTROL    */}
      {/* ======================================================================== */}
      {customCharts.length > 0 ? (
        <div
          style={{ backgroundColor: cardBg }}
          className="border border-white/10 rounded-xs p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <span
                style={{ color: primaryColor }}
                className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-1.5"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                GRÁFICOS CONFIGURADOS ({customCharts.length})
              </span>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                Creá o editá estos gráficos desde <strong>Panel de Control &gt; Venta, Tableros &amp; Códigos</strong>.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {customCharts.map((cfg) => (
              <div
                key={cfg.id}
                className={`bg-[#1B1B1B] border border-white/10 rounded-xs p-4 space-y-2.5 ${
                  cfg.width === 'full' ? 'lg:col-span-2' : ''
                }`}
              >
                <div className="border-b border-white/10 pb-2">
                  <h5 className="text-xs font-black uppercase tracking-wider text-white">
                    {cfg.title}
                  </h5>
                  {cfg.subtitle && <p className="text-[11px] text-neutral-400">{cfg.subtitle}</p>}
                </div>

                <CustomSalesChartBody
                  cfg={cfg}
                  salesRows={filteredRows}
                  noVentaRows={filteredNoVentas}
                  appearanceConfig={appearanceConfig}
                  onCrossFilter={triggerCustomCrossFilter}
                  staffAccounts={staffAccounts}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          style={{ backgroundColor: cardBg }}
          className="border border-dashed border-white/15 rounded-xs p-5 text-center text-xs text-neutral-400"
        >
          Podés sumar más gráficos personalizados y comparativos desde{' '}
          <strong className="text-white">Panel de Control &gt; Venta, Tableros &amp; Códigos</strong>.
        </div>
      )}
    </div>
  );
};
