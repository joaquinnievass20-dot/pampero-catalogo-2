import React, { useMemo, useState } from 'react';
import {
  BranchLocation,
  CRMTask,
  LeadVisit,
  PriceQuoteRecord,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  SalesGeneralRow,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
} from '../../types';
import type { KanbanColumnConfig } from '../../services/firebase';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
} from '../../utils/salesHelpers';
import { branchMatches } from '../../utils/rrhhBranches';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import { getMonthBoundsFromIso } from '../../utils/rrhhClockEvaluator';
import {
  buildRRHHPerformanceAnalytics,
  formatDurationHoursEs,
  RRHHShiftFilter,
  SHIFT_CATEGORY_LABELS,
} from '../../utils/rrhhPerformanceAnalytics';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Filter,
  HelpCircle,
  Palmtree,
  Repeat,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';

interface RRHHDashboardTabProps {
  legajos: RRHHEmployeeRecord[];
  checkIns: RRHHCheckInRecord[];
  salesRows: SalesGeneralRow[];
  noVentas?: SalesNoVentaRecord[];
  tasks?: CRMTask[];
  priceQuotes?: PriceQuoteRecord[];
  leadVisits?: LeadVisit[];
  taskColumns?: KanbanColumnConfig[];
  rrhhConfig?: RRHHModuleConfig | null;
  branches: BranchLocation[];
  appearanceConfig?: SalesModuleAppearanceConfig;
}

type PeriodMode = 'today' | 'day' | 'last7' | 'month' | 'custom';
type AnalyticsSubTab = 'collaborators' | 'daily' | 'shifts';

function shiftDaysIso(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T12:00:00`);
  if (isNaN(dt.getTime())) return baseIso;
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatDateShort(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function fmtMoneyCompact(val: number): string {
  const n = Number(val) || 0;
  if (n === 0) return '$ 0';
  const raw = formatARSCompact(n);
  return raw.startsWith('$') ? raw : `$ ${raw}`;
}

export const RRHHDashboardTab: React.FC<RRHHDashboardTabProps> = ({
  legajos,
  checkIns,
  salesRows,
  noVentas = [],
  tasks = [],
  priceQuotes = [],
  leadVisits = [],
  taskColumns = [],
  rrhhConfig = null,
  branches,
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';

  const todayIso = getTodayIsoLocal();
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [monthFilter, setMonthFilter] = useState<string>(todayIso.slice(0, 7));
  const [singleDayFilter, setSingleDayFilter] = useState<string>(todayIso);
  const [customFrom, setCustomFrom] = useState<string>(shiftDaysIso(todayIso, -14));
  const [customTo, setCustomTo] = useState<string>(todayIso);

  const [branchFilter, setBranchFilter] = useState<string>('todas');
  const [employeeFilter, setEmployeeFilter] = useState<string>('todos');
  const [shiftFilter, setShiftFilter] = useState<RRHHShiftFilter>('todos');
  const [activeSubTab, setActiveSubTab] = useState<AnalyticsSubTab>('collaborators');
  const [expandedCollabKey, setExpandedCollabKey] = useState<string | null>(null);

  const { dateFrom, dateTo, periodLabel } = useMemo(() => {
    if (periodMode === 'today') {
      return { dateFrom: todayIso, dateTo: todayIso, periodLabel: `Hoy (${formatDateShort(todayIso)})` };
    }
    if (periodMode === 'day') {
      const d = singleDayFilter || todayIso;
      return { dateFrom: d, dateTo: d, periodLabel: `Día ${formatDateShort(d)}` };
    }
    if (periodMode === 'last7') {
      const from = shiftDaysIso(todayIso, -6);
      return {
        dateFrom: from,
        dateTo: todayIso,
        periodLabel: `Últimos 7 días (${formatDateShort(from)} → ${formatDateShort(todayIso)})`,
      };
    }
    if (periodMode === 'custom') {
      const a = customFrom || todayIso;
      const b = customTo || todayIso;
      const start = a <= b ? a : b;
      const end = a <= b ? b : a;
      return {
        dateFrom: start,
        dateTo: end,
        periodLabel: `${formatDateShort(start)} → ${formatDateShort(end)}`,
      };
    }
    const bounds = getMonthBoundsFromIso(monthFilter);
    return {
      dateFrom: bounds.startDate,
      dateTo: bounds.endDate,
      periodLabel: bounds.label,
    };
  }, [periodMode, todayIso, singleDayFilter, customFrom, customTo, monthFilter]);

  const branchOptions = useMemo(() => {
    const names = branches.map((b) => fixUtf8Encoding(b.name || '').trim()).filter(Boolean);
    return names.length > 0
      ? Array.from(new Set(names))
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];
  }, [branches]);

  const employeeOptions = useMemo(() => {
    const set = new Set<string>();
    legajos.forEach((l) => {
      const n = fixUtf8Encoding(l.fullName || l.name || '').trim();
      if (n) set.add(n);
    });
    checkIns.forEach((c) => {
      const n = fixUtf8Encoding(c.employeeName || '').trim();
      if (n) set.add(n);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [legajos, checkIns]);

  // Motor analítico sincronizado con horarios por período, horario cortado, ventas propias vs local, no-ventas, cotizaciones, visitas y tareas
  const analytics = useMemo(
    () =>
      buildRRHHPerformanceAnalytics({
        legajos,
        checkIns,
        salesRows,
        noVentas,
        tasks,
        priceQuotes,
        leadVisits,
        taskColumns,
        branches,
        rrhhConfig,
        dateFrom,
        dateTo,
        branchFilter,
        employeeFilter,
        shiftFilter,
      }),
    [
      legajos,
      checkIns,
      salesRows,
      noVentas,
      tasks,
      priceQuotes,
      leadVisits,
      taskColumns,
      branches,
      rrhhConfig,
      dateFrom,
      dateTo,
      branchFilter,
      employeeFilter,
      shiftFilter,
    ]
  );

  // Vacaciones y alertas de superposición
  const vacationStats = useMemo(() => {
    const activeAndUpcoming: Array<{
      employeeName: string;
      branch: string;
      startDate: string;
      endDate: string;
      days: number;
      status: string;
      overlapsWith: string[];
    }> = [];

    legajos.forEach((leg) => {
      const empName = fixUtf8Encoding(leg.fullName || leg.name || 'Colaborador');
      const empBranch = fixUtf8Encoding(leg.assignedBranch || 'Rotativo');
      if (
        branchFilter !== 'todas' &&
        empBranch !== 'Rotativo' &&
        !branchMatches(empBranch, branchFilter)
      ) {
        return;
      }
      if (employeeFilter !== 'todos' && empName.toLowerCase() !== employeeFilter.toLowerCase()) {
        return;
      }
      (leg.vacations || []).forEach((v) => {
        if (v.status === 'cancelada' || v.status === 'finalizada') return;
        const s = v.startDate || '';
        const e = v.endDate || '';
        if (!s || !e) return;
        const d1 = new Date(`${s}T00:00:00`).getTime();
        const d2 = new Date(`${e}T00:00:00`).getTime();
        const days =
          !isNaN(d1) && !isNaN(d2)
            ? Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1)
            : 1;
        activeAndUpcoming.push({
          employeeName: empName,
          branch: empBranch,
          startDate: s,
          endDate: e,
          days,
          status:
            s <= todayIso && e >= todayIso ? 'En curso' : e < todayIso ? 'Pasada' : 'Programada',
          overlapsWith: [],
        });
      });
    });

    for (let i = 0; i < activeAndUpcoming.length; i++) {
      for (let j = i + 1; j < activeAndUpcoming.length; j++) {
        const a = activeAndUpcoming[i];
        const b = activeAndUpcoming[j];
        if (a.startDate <= b.endDate && b.startDate <= a.endDate) {
          a.overlapsWith.push(b.employeeName);
          b.overlapsWith.push(a.employeeName);
        }
      }
    }

    activeAndUpcoming.sort((a, b) => a.startDate.localeCompare(b.startDate));
    const overlapCount = activeAndUpcoming.filter((v) => v.overlapsWith.length > 0).length;
    return { list: activeAndUpcoming, overlapCount };
  }, [legajos, branchFilter, employeeFilter, todayIso]);

  const { summary } = analytics;

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Barra de Filtros Completa */}
      <div className="space-y-3 border-b border-white/10 pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <span
              style={{ color: primaryColor }}
              className="text-[10px] font-black uppercase tracking-[0.22em] block"
            >
              TABLERO DE RRHH &amp; RENDIMIENTO POR HORARIO · {periodLabel}
            </span>
            <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
              Asistencia Sincronizada, Ventas, No Ventas &amp; Tareas por Turno
            </h3>
          </div>

          {/* Botones rápidos de período */}
          <div className="flex flex-wrap items-center gap-1.5 bg-[#252525] border border-white/10 rounded-xs p-1.5">
            {(
              [
                { id: 'today', label: 'Hoy' },
                { id: 'day', label: 'Día' },
                { id: 'last7', label: '7 días' },
                { id: 'month', label: 'Mes' },
                { id: 'custom', label: 'Período' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setPeriodMode(btn.id)}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                  periodMode === btn.id
                    ? 'bg-[#FDB813] text-[#18231C]'
                    : 'bg-transparent text-neutral-300 hover:bg-white/10'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {/* Fila de selectores: fecha, local, colaborador, turno */}
        <div className="bg-[#252525] border border-white/10 rounded-xs p-2.5 flex flex-wrap items-center gap-2.5">
          <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />

          {periodMode === 'month' && (
            <div className="flex items-center gap-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-neutral-400" />
              <input
                type="month"
                aria-label="Seleccionar mes"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
              />
            </div>
          )}

          {periodMode === 'day' && (
            <div className="flex items-center gap-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-neutral-400" />
              <input
                type="date"
                aria-label="Seleccionar día"
                value={singleDayFilter}
                onChange={(e) => setSingleDayFilter(e.target.value)}
                className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
              />
            </div>
          )}

          {periodMode === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-neutral-400" />
              <input
                type="date"
                aria-label="Fecha desde"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
              />
              <span className="text-[11px] text-neutral-500">→</span>
              <input
                type="date"
                aria-label="Fecha hasta"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
              />
            </div>
          )}

          <select
            aria-label="Filtrar por sucursal"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="todas">Todas las sucursales</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por colaborador"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="todos">Todos los colaboradores</option>
            {employeeOptions.map((emp) => (
              <option key={emp} value={emp}>
                {emp}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tipo de turno"
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value as RRHHShiftFilter)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="todos">Todos los turnos</option>
            <option value="cortado">Horario Cortado</option>
            <option value="corrido">Horario Corrido</option>
            <option value="manana">Turno Mañana</option>
            <option value="tarde">Turno Tarde</option>
            <option value="sin_horario">Sin Horario Cargado</option>
          </select>

          {(branchFilter !== 'todas' || employeeFilter !== 'todos' || shiftFilter !== 'todos') && (
            <button
              type="button"
              onClick={() => {
                setBranchFilter('todas');
                setEmployeeFilter('todos');
                setShiftFilter('todos');
              }}
              className="px-2.5 py-1.5 bg-white/5 hover:bg-white/15 border border-white/15 rounded-xs text-[11px] font-bold text-neutral-300 cursor-pointer"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* 6 Scorecards Sincronizadas de Rendimiento Integral */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Puntualidad Real</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-400 tabular-nums mt-1">
            {summary.punctualityPct !== null ? `${summary.punctualityPct.toFixed(1)}%` : 'Sin horario'}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {summary.onTimeCount} a tiempo · {summary.lateCount} tarde
            {summary.earlyExitCount > 0 ? ` · ${summary.earlyExitCount} sal. ant.` : ''}
          </p>
          {summary.unscheduledPunchesCount > 0 && (
            <p className="text-[10px] text-neutral-500 mt-0.5">
              {summary.unscheduledPunchesCount} fichaje(s) sin horario excluidos
            </p>
          )}
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Horas Fichadas / Prog.</span>
            <Clock className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {summary.totalWorkedHours.toFixed(1)} hs
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Prog.: {summary.totalScheduledHours.toFixed(1)} hs · Demora:{' '}
            <strong className="text-amber-400">{summary.avgLateMinutes}m</strong>
          </p>
        </div>

        <div
          className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0"
          title="Ventas propias atribuibles a cada vendedor vs ventas compartidas de salón General durante sus turnos"
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Ventas Propias / Turno</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-[#FDB813] tabular-nums mt-1">
            {fmtMoneyCompact(summary.totalDirectSalesAmount)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Total atr.: <strong className="text-white">{fmtMoneyCompact(summary.totalSalesAmount)}</strong> ·{' '}
            {fmtMoneyCompact(summary.globalSalesPerHour)}/h
          </p>
        </div>

        <div
          className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0"
          title="Conv. % = Ventas cerradas ÷ (Ventas cerradas + No Ventas registradas). Mide qué porcentaje de las atenciones del turno terminaron en venta."
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span className="inline-flex items-center gap-1">
              No Ventas &amp; Conv. %
              <HelpCircle className="w-3 h-3 text-neutral-500" />
            </span>
            <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {summary.globalConversionPct !== null ? `${summary.globalConversionPct.toFixed(1)}%` : '—'}{' '}
            <span className="text-xs font-bold text-rose-300">{summary.totalNoVentasCount} NV</span>
          </p>
          <p className="text-[10px] text-neutral-400 mt-0.5 leading-snug">
            Cierre de atención: {summary.totalTicketsCount} vtas / {summary.totalTicketsCount + summary.totalNoVentasCount} consultas
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Cotizaciones &amp; Visitas</span>
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-300 tabular-nums mt-1">
            {summary.totalQuotesCount}{' '}
            <span className="text-xs font-bold text-neutral-400">
              ({summary.totalQuotesApprovedCount} aprob.)
            </span>
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {fmtMoneyCompact(summary.totalQuotesAmount)} ·{' '}
            <strong className="text-white">{summary.totalVisitsCount}</strong> visitas
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Tareas &amp; Demora Prom.</span>
            <CheckSquare className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-sky-400 tabular-nums mt-1">
            {formatDurationHoursEs(summary.avgTaskResolutionHours)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {summary.totalTasksCompleted} comp. / {summary.totalTasksExecuted} trabaj. ({summary.totalTaskActions} mov.)
          </p>
        </div>
      </div>

      {/* Leyenda clara de indicadores (responde Conv.% y Ventas Local vs Propias) */}
      <div className="bg-[#222222] border border-white/10 rounded-xs px-3.5 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-neutral-300">
        <span className="inline-flex items-center gap-1.5">
          <HelpCircle className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
          <strong className="text-white">Conv. % (Conversión de atención):</strong> Ventas ÷ (Ventas + No Ventas). Ej: 8 ventas y 2 No Ventas = 80% de cierre.
        </span>
        <span>
          <strong className="text-[#FDB813]">Vendido en su Horario</strong> = total facturado por el local durante su turno vs{' '}
          <strong className="text-emerald-300">Él Solo</strong> = ventas directas a su nombre.
        </span>
      </div>

      {/* PANEL PRINCIPAL: RENDIMIENTO POR HORARIO (3 Vistas) */}
      <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-[#FDB813]" />
              Rendimiento Comercial y Operativo por Horario Asignado
            </h4>
            <p className="text-[11px] text-neutral-400">
              Cruza horario real de cada colaborador (incluyendo rotaciones de sucursal) con Ventas, No Ventas y Tareas ejecutadas
            </p>
          </div>

          <div className="flex items-center gap-1 bg-[#1B1B1B] border border-white/10 rounded-xs p-1 shrink-0 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveSubTab('collaborators')}
              className={`px-2.5 py-1.5 rounded-xs text-[11px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'collaborators'
                  ? 'bg-[#FDB813] text-[#18231C]'
                  : 'text-neutral-300 hover:bg-white/10'
              }`}
            >
              Por Colaborador ({analytics.collaborators.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('daily')}
              className={`px-2.5 py-1.5 rounded-xs text-[11px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'daily'
                  ? 'bg-[#FDB813] text-[#18231C]'
                  : 'text-neutral-300 hover:bg-white/10'
              }`}
            >
              Detalle Día / Turno ({analytics.dailyShifts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('shifts')}
              className={`px-2.5 py-1.5 rounded-xs text-[11px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'shifts'
                  ? 'bg-[#FDB813] text-[#18231C]'
                  : 'text-neutral-300 hover:bg-white/10'
              }`}
            >
              Turnos &amp; Motivos NV
            </button>
          </div>
        </div>

        {/* SUB-TAB 1: POR COLABORADOR (CON COMPARATIVA LOCAL VS PROPIO, COTIZACIONES Y DEMORA DE TAREAS) */}
        {activeSubTab === 'collaborators' && (
          <div className="space-y-4">
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-2.5 text-left">Colaborador &amp; Local(es)</th>
                    <th className="py-2 px-2 text-right">Horas / Punt.</th>
                    <th
                      className="py-2 px-2 text-right"
                      title="Total vendido por el local completo durante las franjas horarias en las que estuvo de turno"
                    >
                      Local en su Horario
                    </th>
                    <th
                      className="py-2 px-2 text-right"
                      title="Ventas cerradas directamente a nombre de este colaborador (y % sobre lo vendido en su horario)"
                    >
                      Vendió Él Solo
                    </th>
                    <th className="py-2 px-2 text-right">$/Hora</th>
                    <th
                      className="py-2 px-2 text-right"
                      title="Porcentaje de atenciones convertidas en venta: Ventas ÷ (Ventas + No Ventas)"
                    >
                      NV / Conv. %
                    </th>
                    <th className="py-2 px-2 text-right">Cotizaciones</th>
                    <th className="py-2 px-2 text-right">Tareas &amp; Demora</th>
                    <th className="py-2 px-2.5 text-right">Visitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {analytics.collaborators.map((c) => {
                    const isExpanded = expandedCollabKey === c.employeeKey;
                    const canExpand = c.branchBreakdown.length > 0;
                    return (
                      <React.Fragment key={c.employeeKey}>
                        <tr
                          onClick={() =>
                            canExpand &&
                            setExpandedCollabKey(isExpanded ? null : c.employeeKey)
                          }
                          className={`hover:bg-white/5 transition-colors ${
                            canExpand ? 'cursor-pointer' : ''
                          }`}
                        >
                          <td className="py-2.5 px-2.5 min-w-[175px]">
                            <div className="flex items-center gap-1.5">
                              {canExpand && (
                                <span className="text-neutral-400">
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-white">{c.employeeName}</span>
                                  {c.isRotative && (
                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 inline-flex items-center gap-0.5">
                                      <Repeat className="w-2.5 h-2.5" /> Rotativo
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-neutral-400 block truncate">
                                  {SHIFT_CATEGORY_LABELS[c.dominantShift]} ·{' '}
                                  {c.branchesWorked.length > 0
                                    ? c.branchesWorked.join(' · ')
                                    : c.assignedBranch}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="text-[#FDB813] font-bold">
                              {c.workedHours.toFixed(1)}h
                            </span>
                            {c.punctualityPct !== null ? (
                              <span
                                className={`text-[10px] font-black block ${
                                  c.punctualityPct >= 90
                                    ? 'text-emerald-400'
                                    : c.punctualityPct >= 75
                                      ? 'text-amber-300'
                                      : 'text-rose-400'
                                }`}
                              >
                                {c.punctualityPct.toFixed(0)}% punt. ({c.lateEntries}t)
                              </span>
                            ) : (
                              <span className="text-[10px] text-neutral-500 block">
                                prog {c.scheduledHours.toFixed(1)}h
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-black text-[#FDB813]">
                              {c.branchShiftSalesAmount > 0
                                ? formatARSCompact(c.branchShiftSalesAmount)
                                : '—'}
                            </span>
                            <span className="text-[10px] text-neutral-400 block">
                              {c.branchShiftTicketsCount} tkt local
                            </span>
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-black text-emerald-300">
                              {c.directSalesAmount > 0 ? formatARSCompact(c.directSalesAmount) : '$ 0'}
                            </span>
                            <span className="text-[10px] text-neutral-400 block">
                              {c.directTicketsCount} tkt
                              {c.directShareOfBranchShiftPct !== null
                                ? ` · ${c.directShareOfBranchShiftPct.toFixed(0)}% del turno`
                                : ''}
                            </span>
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-white whitespace-nowrap">
                            {c.salesPerHour > 0 ? `${formatARSCompact(c.salesPerHour)}/h` : '—'}
                            {c.avgTicket > 0 && (
                              <span className="text-[10px] text-neutral-500 font-normal block">
                                tkt {formatARSCompact(c.avgTicket)}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {c.conversionPct !== null ? (
                              <span
                                className={`font-black ${
                                  c.conversionPct >= 75
                                    ? 'text-emerald-400'
                                    : c.conversionPct >= 50
                                      ? 'text-amber-300'
                                      : 'text-rose-400'
                                }`}
                              >
                                {c.conversionPct.toFixed(0)}%
                              </span>
                            ) : (
                              <span className="text-neutral-500">—</span>
                            )}
                            <span
                              className={`text-[10px] block ${
                                c.noVentasCount > 0 ? 'text-rose-300' : 'text-neutral-500'
                              }`}
                            >
                              {c.noVentasCount} NV
                            </span>
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`font-black ${
                                c.quotesCount > 0 ? 'text-emerald-300' : 'text-neutral-500'
                              }`}
                            >
                              {c.quotesCount}
                            </span>
                            {c.quotesCount > 0 ? (
                              <span className="text-[10px] text-neutral-400 block">
                                {c.quotesApprovedCount} aprob. · {formatARSCompact(c.quotesTotalAmount)}
                              </span>
                            ) : (
                              <span className="text-[10px] text-neutral-600 block">sin cotiz.</span>
                            )}
                          </td>

                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-bold text-sky-400">
                              {c.tasksCompletedCount} comp.
                            </span>
                            <span className="text-[10px] text-neutral-300 block">
                              demora:{' '}
                              <strong className="text-white">
                                {formatDurationHoursEs(c.avgTaskResolutionHours)}
                              </strong>
                              {c.tasksPendingCount > 0 ? ` · ${c.tasksPendingCount} ab.` : ''}
                            </span>
                          </td>

                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={
                                c.visitsCount > 0 ? 'font-bold text-amber-300' : 'text-neutral-500'
                              }
                            >
                              {c.visitsCount}
                            </span>
                          </td>
                        </tr>

                        {/* Desglose por sucursal (especialmente útil para rotativos) */}
                        {isExpanded && c.branchBreakdown.length > 0 && (
                          <tr className="bg-[#181818]">
                            <td colSpan={9} className="px-4 py-2.5 border-t border-white/5">
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 flex items-center gap-1">
                                  <Building2 className="w-3 h-3 text-[#FDB813]" />
                                  Desglose por Sucursal ({c.employeeName})
                                </span>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                  {c.branchBreakdown.map((b) => (
                                    <div
                                      key={b.branch}
                                      className="bg-[#232323] border border-white/10 rounded-xs p-2.5 flex items-center justify-between gap-2 text-[11px]"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-bold text-white block truncate">
                                          {b.branch}
                                        </span>
                                        <span className="text-[10px] text-neutral-400 font-mono">
                                          {b.days} día(s) · {b.hoursWorked.toFixed(1)} hs
                                        </span>
                                      </div>
                                      <div className="text-right font-mono tabular-nums shrink-0">
                                        <span className="font-black text-[#FDB813] block">
                                          Local: {formatARSCompact(b.branchShiftSalesAmount)}
                                        </span>
                                        <span className="text-[10px] text-emerald-300 block">
                                          Propio: {formatARSCompact(b.directSalesAmount)}
                                        </span>
                                        <span className="text-[10px] text-neutral-400">
                                          {b.ticketsCount} tkt · {b.noVentasCount} NV · {b.tasksExecuted} tar.
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  {analytics.collaborators.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-neutral-500">
                        Sin turnos, fichajes ni actividad comercial en el período seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Gráfico visual comparativo: Vendido por el Local en su Horario vs Vendió Él Solo */}
            {analytics.collaborators.some((c) => c.branchShiftSalesAmount > 0 || c.directSalesAmount > 0) && (
              <div className="border-t border-white/10 pt-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-[11px] font-black uppercase tracking-wider text-neutral-200">
                    Comparativa Visual: Vendido en su Horario (Local) vs Vendió Él Solo
                  </h5>
                  <div className="flex items-center gap-4 text-[10px] font-bold">
                    <span className="inline-flex items-center gap-1.5 text-neutral-300">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#FDB813]/40 border border-[#FDB813]" />
                      Total Local en su Horario
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-emerald-300">
                      <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" />
                      Ventas Propias (Él Solo)
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {analytics.collaborators
                    .filter((c) => c.branchShiftSalesAmount > 0 || c.directSalesAmount > 0)
                    .slice(0, 10)
                    .map((c) => {
                      const maxRef = Math.max(
                        1,
                        ...analytics.collaborators.map((x) =>
                          Math.max(x.branchShiftSalesAmount, x.directSalesAmount)
                        )
                      );
                      const branchPct = Math.min(100, (c.branchShiftSalesAmount / maxRef) * 100);
                      const directPct = Math.min(100, (c.directSalesAmount / maxRef) * 100);
                      return (
                        <div
                          key={`bar_${c.employeeKey}`}
                          className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold text-white truncate">{c.employeeName}</span>
                            <span className="font-mono tabular-nums text-[10px] text-neutral-300 shrink-0">
                              <strong className="text-emerald-300">
                                {formatARSCompact(c.directSalesAmount)}
                              </strong>{' '}
                              / {formatARSCompact(c.branchShiftSalesAmount)}
                              {c.directShareOfBranchShiftPct !== null
                                ? ` (${c.directShareOfBranchShiftPct.toFixed(0)}%)`
                                : ''}
                            </span>
                          </div>
                          <div className="relative w-full h-2.5 bg-black/60 rounded-xs overflow-hidden">
                            <div
                              className="absolute inset-y-0 left-0 bg-[#FDB813]/35 border-r border-[#FDB813]"
                              style={{ width: `${Math.max(branchPct > 0 ? 3 : 0, branchPct)}%` }}
                            />
                            <div
                              className="absolute inset-y-0 left-0 bg-emerald-400"
                              style={{ width: `${Math.max(directPct > 0 ? 3 : 0, directPct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: DETALLE DÍA POR DÍA / TURNO */}
        {activeSubTab === 'daily' && (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0 z-10">
                <tr>
                  <th className="py-2 px-2.5 text-left">Fecha</th>
                  <th className="py-2 px-2 text-left">Colaborador</th>
                  <th className="py-2 px-2 text-left">Local del día</th>
                  <th className="py-2 px-2 text-left">Horario / Turno</th>
                  <th className="py-2 px-2 text-left">Asistencia</th>
                  <th className="py-2 px-2 text-right">Horas</th>
                  <th className="py-2 px-2 text-right">Ventas</th>
                  <th className="py-2 px-2 text-right">No Ventas</th>
                  <th className="py-2 px-2.5 text-right">Tareas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {analytics.dailyShifts.slice(0, 120).map((row) => (
                  <tr key={row.id} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-mono text-neutral-300 whitespace-nowrap">
                      {formatDateShort(row.dateIso)}
                    </td>
                    <td className="py-2 px-2 font-bold text-white whitespace-nowrap">
                      {row.employeeName}
                    </td>
                    <td className="py-2 px-2 text-neutral-300 whitespace-nowrap">{row.branch}</td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <span className="text-[11px] font-mono text-neutral-200 block">
                        {row.scheduleLabel}
                      </span>
                      <span className="text-[9px] uppercase font-bold text-neutral-500">
                        {SHIFT_CATEGORY_LABELS[row.shiftCategory]}
                      </span>
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      {row.attendanceStatus === 'on_time' && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-emerald-500/20 text-emerald-300">
                          A tiempo
                        </span>
                      )}
                      {row.attendanceStatus === 'late' && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-rose-500/20 text-rose-300">
                          Tarde +{row.lateMinutes}m
                        </span>
                      )}
                      {row.attendanceStatus === 'early_exit' && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-500/20 text-amber-300">
                          Sal. ant. -{row.earlyLeaveMinutes}m
                        </span>
                      )}
                      {row.attendanceStatus === 'wrong_branch' && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-500/20 text-amber-200">
                          Otro local
                        </span>
                      )}
                      {row.attendanceStatus === 'unscheduled' && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-white/10 text-neutral-400">
                          Sin horario
                        </span>
                      )}
                      {row.attendanceStatus === 'no_punch' && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-white/5 text-neutral-500">
                          Sin fichaje
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#FDB813] whitespace-nowrap">
                      {row.workedHours > 0 ? `${row.workedHours.toFixed(1)}h` : `${row.scheduledHours.toFixed(1)}h*`}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="font-bold text-white">
                        {row.salesAmount > 0 ? formatARSCompact(row.salesAmount) : '—'}
                      </span>
                      {row.ticketsCount > 0 && (
                        <span className="text-[10px] text-neutral-400 block">
                          {row.ticketsCount} tkt
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={row.noVentasCount > 0 ? 'text-rose-300 font-bold' : 'text-neutral-500'}>
                        {row.noVentasCount}
                      </span>
                      {row.conversionPct !== null && (
                        <span className="text-[10px] text-neutral-400 block">
                          {row.conversionPct.toFixed(0)}% conv
                        </span>
                      )}
                    </td>
                    <td
                      className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap"
                      title={row.taskTitles.join(' | ')}
                    >
                      <span className={row.tasksExecutedCount > 0 ? 'text-sky-400 font-bold' : 'text-neutral-500'}>
                        {row.tasksExecutedCount}
                      </span>
                      {row.tasksCompletedCount > 0 && (
                        <span className="text-[10px] text-emerald-400 block">
                          {row.tasksCompletedCount} comp.
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {analytics.dailyShifts.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-neutral-500">
                      No hay turnos registrados con los filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* SUB-TAB 3: COMPARATIVA POR TURNO & TOP MOTIVOS DE NO VENTA */}
        {activeSubTab === 'shifts' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 space-y-2.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-neutral-300">
                Comparativa por Tipo de Turno (Cortado vs Corrido vs Mañana vs Tarde)
              </h5>
              {analytics.byShiftCategory.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">
                  Sin datos de turnos en el período seleccionado.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400">
                      <tr>
                        <th className="py-2 px-2.5 text-left">Tipo de Turno</th>
                        <th className="py-2 px-2 text-right">Turnos</th>
                        <th className="py-2 px-2 text-right">Horas</th>
                        <th className="py-2 px-2 text-right">Ventas</th>
                        <th className="py-2 px-2 text-right">$/Hora</th>
                        <th className="py-2 px-2 text-right">NV / Conv.</th>
                        <th className="py-2 px-2.5 text-right">Tareas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {analytics.byShiftCategory.map((st) => (
                        <tr key={st.shiftCategory} className="hover:bg-white/5">
                          <td className="py-2 px-2.5 font-bold text-white">{st.label}</td>
                          <td className="py-2 px-2 text-right font-mono text-neutral-300">
                            {st.shiftsCount}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-neutral-300">
                            {st.workedHours.toFixed(1)}h
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">
                            {formatARSCompact(st.salesAmount)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-[#FDB813]">
                            {st.salesPerHour > 0 ? `${formatARSCompact(st.salesPerHour)}/h` : '—'}
                          </td>
                          <td className="py-2 px-2 text-right font-mono">
                            <span className="text-rose-300 font-bold">{st.noVentasCount}</span>
                            {st.conversionPct !== null && (
                              <span className="text-neutral-400 text-[10px] ml-1">
                                ({st.conversionPct.toFixed(0)}%)
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-sky-400 font-bold">
                            {st.tasksExecutedCount}{' '}
                            <span className="text-neutral-500 font-normal">
                              ({st.tasksCompletedCount}c)
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="xl:col-span-5 space-y-2.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-rose-400" />
                Top Motivos de No Venta en los Horarios Filtrados
              </h5>
              {analytics.topNoVentaReasons.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">
                  Sin registros de No Venta en los horarios filtrados.
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.topNoVentaReasons.map((r) => (
                    <div
                      key={r.reason}
                      className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white truncate">{r.reason}</span>
                        <span className="font-mono text-rose-300 font-black tabular-nums shrink-0">
                          {r.count} ({r.pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-black/60 rounded-xs overflow-hidden">
                        <div
                          className="h-full bg-rose-400"
                          style={{ width: `${Math.max(4, r.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* FILA INFERIOR: PRODUCTIVIDAD POR LOCAL + COBERTURA SINCRONIZADA Y VACACIONES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div
          style={{ backgroundColor: cardBg }}
          className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0"
        >
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#FDB813]" />
              Productividad, Conversión y Puntualidad por Local
            </h4>
            <p className="text-[11px] text-neutral-400">
              Cruce real del período seleccionado ({periodLabel})
            </p>
          </div>

          {analytics.byBranch.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              Sin datos cruzados de ventas y horarios en este período.
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.byBranch.map((b) => {
                const maxVal = Math.max(1, ...analytics.byBranch.map((x) => x.salesPerHour));
                return (
                  <div
                    key={b.branch}
                    className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-black text-white truncate">{b.branch}</span>
                      <span className="font-mono font-black text-[#FDB813] tabular-nums shrink-0">
                        {b.hoursWorked > 0 ? `${formatARS(b.salesPerHour)}/h` : 'Sin horas'}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-black/60 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#FDB813]"
                        style={{
                          width: `${
                            b.salesPerHour > 0 ? Math.max(5, (b.salesPerHour / maxVal) * 100) : 0
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400 font-mono tabular-nums">
                      <span>
                        Ventas: <strong className="text-white">{formatARSCompact(b.salesAmount)}</strong> ({b.ticketsCount} tkt)
                      </span>
                      <span>
                        {b.hoursWorked.toFixed(1)}h · {b.noVentasCount} NV
                        {b.conversionPct !== null ? ` (${b.conversionPct.toFixed(0)}%)` : ''} ·{' '}
                        {b.tasksExecutedCount} tar.
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{ backgroundColor: cardBg }}
          className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-4 min-w-0"
        >
          {/* Cobertura semanal sincronizada con el período */}
          <div className="space-y-2.5">
            <div className="border-b border-white/10 pb-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Cobertura Semanal por Sucursal (Horarios Vigentes del Período)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Solo cuenta colaboradores con horario efectivamente cargado para el período seleccionado
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400">
                  <tr>
                    <th className="py-2 px-2.5 text-left">Sucursal</th>
                    {analytics.coverageDays.map((d) => (
                      <th key={d} className="py-2 px-2 text-center">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {analytics.coverageMatrix.map((row) => (
                    <tr key={row.branch} className="hover:bg-white/5">
                      <td className="py-2 px-2.5 font-bold text-white whitespace-nowrap">
                        {row.branch}
                      </td>
                      {row.counts.map((c, idx) => (
                        <td key={idx} className="py-2 px-2 text-center font-mono tabular-nums">
                          <span
                            className={`inline-block min-w-[26px] py-0.5 rounded-xs font-black ${
                              c === 0
                                ? 'bg-rose-500/20 text-rose-400'
                                : c === 1
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-emerald-500/20 text-emerald-400'
                            }`}
                          >
                            {c}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Vacaciones y Superposiciones */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                <Palmtree className="w-4 h-4 text-emerald-400" />
                Vacaciones &amp; Superposiciones ({vacationStats.list.length})
              </h4>
              {vacationStats.overlapCount > 0 ? (
                <span className="text-[10px] font-black uppercase text-rose-400">
                  {vacationStats.overlapCount} con superposición
                </span>
              ) : (
                <span className="text-[10px] font-bold text-emerald-400">Sin superposiciones</span>
              )}
            </div>

            {vacationStats.list.length === 0 ? (
              <p className="text-xs text-neutral-500 py-3 text-center">
                No hay vacaciones programadas actualmente.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {vacationStats.list.map((v, idx) => (
                  <div
                    key={`${v.employeeName}_${v.startDate}_${idx}`}
                    className={`p-2 rounded-xs border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      v.overlapsWith.length > 0
                        ? 'bg-rose-950/30 border-rose-500/40'
                        : 'bg-[#1B1B1B] border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-white block truncate">
                        {v.employeeName}{' '}
                        <span className="text-neutral-400 font-normal">· {v.branch}</span>
                      </span>
                      <span className="text-[10px] font-mono text-neutral-400">
                        {v.startDate} → {v.endDate} ({v.days} días)
                      </span>
                      {v.overlapsWith.length > 0 && (
                        <span className="text-[10px] text-rose-400 font-bold flex items-center gap-1 mt-0.5">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          Superpuesto con: {v.overlapsWith.join(', ')}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider ${
                        v.status === 'En curso' ? 'text-emerald-400' : 'text-[#FDB813]'
                      }`}
                    >
                      {v.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
