import React, { useMemo, useState } from 'react';
import {
  BranchLocation,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  SalesGeneralRow,
  SalesModuleAppearanceConfig,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import { branchMatches } from '../../utils/rrhhBranches';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Filter,
  Palmtree,
  TrendingUp,
  Users,
} from 'lucide-react';

interface RRHHDashboardTabProps {
  legajos: RRHHEmployeeRecord[];
  checkIns: RRHHCheckInRecord[];
  salesRows: SalesGeneralRow[];
  branches: BranchLocation[];
  appearanceConfig?: SalesModuleAppearanceConfig;
}

const parseTimeToMinutes = (t?: string): number | null => {
  if (!t || !t.includes(':')) return null;
  const [h, m] = t.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
};

const normName = (s?: string): string =>
  fixUtf8Encoding(String(s || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const RRHHDashboardTab: React.FC<RRHHDashboardTabProps> = ({
  legajos,
  checkIns,
  salesRows,
  branches,
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';

  const todayIso = getTodayIsoLocal();
  const [monthFilter, setMonthFilter] = useState<string>(todayIso.slice(0, 7));
  const [branchFilter, setBranchFilter] = useState<string>('todas');

  const branchOptions = useMemo(() => {
    const names = branches.map((b) => fixUtf8Encoding(b.name || '').trim()).filter(Boolean);
    return names.length > 0
      ? Array.from(new Set(names))
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];
  }, [branches]);

  // 1. Puntualidad, Asistencia y Horas Trabajadas (emparejando entrada y salida por día)
  const attendanceStats = useMemo(() => {
    const filtered = checkIns.filter((c) => {
      if (monthFilter && !(c.dateStr || '').startsWith(monthFilter)) return false;
      if (!branchMatches(c.branch, branchFilter)) return false;
      return true;
    });

    const entries = filtered.filter((c) => c.type !== 'exit');
    const onTimeCount = entries.filter((c) => c.status === 'on_time').length;
    const lateCount = entries.filter((c) => c.status === 'late').length;
    const wrongBranchCount = entries.filter((c) => c.status === 'wrong_branch').length;
    const earlyExitCount = filtered.filter((c) => c.status === 'early_exit').length;

    const totalLateMinutes = entries.reduce((acc, c) => acc + (Number(c.lateMinutes) || 0), 0);
    const avgLateMinutes = lateCount > 0 ? Math.round(totalLateMinutes / lateCount) : 0;
    const punctualityPct = entries.length > 0 ? (onTimeCount / entries.length) * 100 : 0;

    // Emparejar entradas y salidas por empleado + fecha para horas trabajadas
    const dayPairs = new Map<
      string,
      { employeeName: string; branch: string; entries: number[]; exits: number[] }
    >();

    filtered.forEach((c) => {
      const mins = parseTimeToMinutes(c.timeStr);
      if (mins === null) return;
      const key = `${normName(c.employeeName)}::${c.dateStr}`;
      const cur = dayPairs.get(key) || {
        employeeName: fixUtf8Encoding(c.employeeName || 'Colaborador'),
        branch: fixUtf8Encoding(c.branch || 'Sin sucursal'),
        entries: [],
        exits: [],
      };
      if (c.type === 'exit') cur.exits.push(mins);
      else cur.entries.push(mins);
      dayPairs.set(key, cur);
    });

    const hoursByEmp = new Map<
      string,
      { name: string; hours: number; shifts: number; onTime: number; late: number; lateMins: number; wrongBranch: number }
    >();
    const hoursByBranch = new Map<
      string,
      { branch: string; hours: number; shifts: number; onTime: number; late: number }
    >();

    let totalWorkedHours = 0;

    dayPairs.forEach((p) => {
      p.entries.sort((a, b) => a - b);
      p.exits.sort((a, b) => a - b);
      let dayMinutes = 0;
      const pairs = Math.min(p.entries.length, p.exits.length);
      for (let i = 0; i < pairs; i++) {
        const diff = p.exits[i] - p.entries[i];
        if (diff > 15 && diff < 16 * 60) dayMinutes += diff;
      }
      // Si fichó entrada pero olvidó marcar salida, estimamos 4h base conservadoras para no inflar
      if (pairs === 0 && p.entries.length > 0) {
        dayMinutes = 0;
      }
      const hrs = dayMinutes / 60;
      totalWorkedHours += hrs;

      const empKey = normName(p.employeeName);
      const eCur = hoursByEmp.get(empKey) || {
        name: p.employeeName,
        hours: 0,
        shifts: 0,
        onTime: 0,
        late: 0,
        lateMins: 0,
        wrongBranch: 0,
      };
      eCur.hours += hrs;
      eCur.shifts += p.entries.length;
      hoursByEmp.set(empKey, eCur);

      const bKey = normalizeSalesLocal(p.branch);
      const bCur = hoursByBranch.get(bKey) || {
        branch: bKey,
        hours: 0,
        shifts: 0,
        onTime: 0,
        late: 0,
      };
      bCur.hours += hrs;
      bCur.shifts += p.entries.length;
      hoursByBranch.set(bKey, bCur);
    });

    entries.forEach((c) => {
      const empKey = normName(c.employeeName);
      const eCur = hoursByEmp.get(empKey) || {
        name: fixUtf8Encoding(c.employeeName || 'Colaborador'),
        hours: 0,
        shifts: 0,
        onTime: 0,
        late: 0,
        lateMins: 0,
        wrongBranch: 0,
      };
      if (c.status === 'on_time') eCur.onTime += 1;
      if (c.status === 'late') {
        eCur.late += 1;
        eCur.lateMins += Number(c.lateMinutes) || 0;
      }
      if (c.status === 'wrong_branch') eCur.wrongBranch += 1;
      hoursByEmp.set(empKey, eCur);

      const bKey = normalizeSalesLocal(c.branch);
      const bCur = hoursByBranch.get(bKey) || {
        branch: bKey,
        hours: 0,
        shifts: 0,
        onTime: 0,
        late: 0,
      };
      if (c.status === 'on_time') bCur.onTime += 1;
      if (c.status === 'late') bCur.late += 1;
      hoursByBranch.set(bKey, bCur);
    });

    const empList = Array.from(hoursByEmp.values())
      .map((e) => {
        const tot = e.onTime + e.late + e.wrongBranch;
        return {
          ...e,
          punctualityPct: tot > 0 ? (e.onTime / tot) * 100 : 0,
        };
      })
      .sort((a, b) => b.shifts - a.shifts);

    const branchList = Array.from(hoursByBranch.values()).sort((a, b) => b.hours - a.hours);

    return {
      totalCheckIns: filtered.length,
      entriesCount: entries.length,
      onTimeCount,
      lateCount,
      wrongBranchCount,
      earlyExitCount,
      avgLateMinutes,
      punctualityPct,
      totalWorkedHours,
      empList,
      branchList,
      hoursByBranch,
      hoursByEmp,
    };
  }, [checkIns, monthFilter, branchFilter]);

  // 2. Productividad por Hora Trabajada (Ventas de Salón / Horas Fichadas)
  const productivityStats = useMemo(() => {
    const periodSales = salesRows.filter((r) => {
      if (monthFilter && !(r.dateIso || '').startsWith(monthFilter)) return false;
      if (!branchMatches(r.local, branchFilter)) return false;
      return true;
    });

    const salesByBranch = new Map<string, number>();
    const salesBySeller = new Map<string, number>();
    let totalSalonSales = 0;

    periodSales.forEach((r) => {
      const amt = Number(r.total) || 0;
      totalSalonSales += amt;
      const bKey = normalizeSalesLocal(r.local);
      salesByBranch.set(bKey, (salesByBranch.get(bKey) || 0) + amt);
      const sKey = normName(r.vendedor);
      if (sKey && sKey !== 'general') {
        salesBySeller.set(sKey, (salesBySeller.get(sKey) || 0) + amt);
      }
    });

    const byBranch = Array.from(
      new Set([...salesByBranch.keys(), ...attendanceStats.hoursByBranch.keys()])
    )
      .map((bKey) => {
        const sales = salesByBranch.get(bKey) || 0;
        const hours = attendanceStats.hoursByBranch.get(bKey)?.hours || 0;
        return {
          branch: bKey,
          sales,
          hours,
          salesPerHour: hours > 0 ? sales / hours : 0,
        };
      })
      .sort((a, b) => b.salesPerHour - a.salesPerHour);

    const byEmployee = attendanceStats.empList
      .map((emp) => {
        const key = normName(emp.name);
        let sales = salesBySeller.get(key) || 0;
        if (sales === 0) {
          // Match parcial por primer nombre
          const firstToken = key.split(' ')[0];
          if (firstToken && firstToken.length >= 3) {
            salesBySeller.forEach((val, sKey) => {
              if (sKey.includes(firstToken) || firstToken.includes(sKey)) {
                sales += val;
              }
            });
          }
        }
        return {
          name: emp.name,
          hours: emp.hours,
          sales,
          salesPerHour: emp.hours > 0 ? sales / emp.hours : 0,
        };
      })
      .filter((e) => e.hours > 0 || e.sales > 0)
      .sort((a, b) => b.salesPerHour - a.salesPerHour);

    const globalSalesPerHour =
      attendanceStats.totalWorkedHours > 0
        ? totalSalonSales / attendanceStats.totalWorkedHours
        : 0;

    return {
      totalSalonSales,
      globalSalesPerHour,
      byBranch,
      byEmployee,
    };
  }, [salesRows, monthFilter, branchFilter, attendanceStats]);

  // 3. Mapa de Vacaciones y Cobertura por Sucursal (con detección de superposiciones)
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
      if (branchFilter !== 'todas' && empBranch !== 'Rotativo' && !branchMatches(empBranch, branchFilter)) {
        return;
      }
      (leg.vacations || []).forEach((v) => {
        if (v.status === 'cancelada' || v.status === 'finalizada') return;
        const s = v.startDate || '';
        const e = v.endDate || '';
        if (!s || !e) return;
        const d1 = new Date(`${s}T00:00:00`).getTime();
        const d2 = new Date(`${e}T00:00:00`).getTime();
        const days = !isNaN(d1) && !isNaN(d2) ? Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1) : 1;
        activeAndUpcoming.push({
          employeeName: empName,
          branch: empBranch,
          startDate: s,
          endDate: e,
          days,
          status: s <= todayIso && e >= todayIso ? 'En curso' : e < todayIso ? 'Pasada' : 'Programada',
          overlapsWith: [],
        });
      });
    });

    // Detectar superposiciones de fechas entre empleados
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

    // Cobertura semanal promedio por sucursal desde weeklySchedule
    const coverageDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const coverageMatrix = branchOptions.map((bName) => {
      const counts = coverageDays.map((dayKey) => {
        return legajos.filter((leg) => {
          const w = leg.weeklySchedule?.[dayKey];
          if (w) {
            return !w.isOffDay && branchMatches(w.branch, bName);
          }
          if (leg.assignedBranch && leg.assignedBranch !== 'Rotativo' && leg.assignedBranch !== 'Todas') {
            const wd = leg.workDays && leg.workDays.length > 0 ? leg.workDays : coverageDays;
            return wd.includes(dayKey) && branchMatches(leg.assignedBranch, bName);
          }
          return false;
        }).length;
      });
      return { branch: bName, counts };
    });

    const overlapCount = activeAndUpcoming.filter((v) => v.overlapsWith.length > 0).length;

    return {
      list: activeAndUpcoming,
      overlapCount,
      coverageDays,
      coverageMatrix,
    };
  }, [legajos, branchFilter, branchOptions, todayIso]);

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            TABLERO DE RRHH &amp; ASISTENCIA · CONTROL DE EQUIPO
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            Puntualidad, Productividad por Hora &amp; Cobertura de Sucursales
          </h3>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-2.5 flex flex-wrap items-center gap-3">
          <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />
          <div className="flex items-center gap-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-neutral-400" />
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
            />
          </div>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
          >
            <option value="todas">Todas las sucursales</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Puntualidad del Equipo</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-400 tabular-nums mt-1">
            {attendanceStats.punctualityPct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {attendanceStats.onTimeCount} a tiempo · {attendanceStats.lateCount} llegadas tarde
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Horas Fichadas</span>
            <Clock className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {attendanceStats.totalWorkedHours.toFixed(1)} hs
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Demora prom. en tardanzas: <strong className="text-amber-400">{attendanceStats.avgLateMinutes} min</strong>
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Venta por Hora Trabajada</span>
            <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-[#FDB813] tabular-nums mt-1">
            {formatARSCompact(productivityStats.globalSalesPerHour)}/h
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Sobre {formatARSCompact(productivityStats.totalSalonSales)} facturados en el período
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Vacaciones &amp; Alertas</span>
            <Palmtree className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {vacationStats.list.length} licencias
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {vacationStats.overlapCount > 0 ? (
              <strong className="text-rose-400">{vacationStats.overlapCount} con superposición de fechas</strong>
            ) : (
              <span className="text-emerald-400">Sin superposiciones detectadas</span>
            )}
          </p>
        </div>
      </div>

      {/* FILA 1: PUNTUALIDAD & ASISTENCIA POR COLABORADOR + PRODUCTIVIDAD POR HORA POR LOCAL */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#FDB813]" />
                Puntualidad, Tardanzas y Horas Trabajadas por Colaborador
              </h4>
              <p className="text-[11px] text-neutral-400">
                Basado en fichajes GPS de entrada y salida del mes seleccionado
              </p>
            </div>
          </div>

          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Colaborador</th>
                  <th className="py-2 px-2 text-right">Fichajes</th>
                  <th className="py-2 px-2 text-right">A Tiempo</th>
                  <th className="py-2 px-2 text-right">Tarde</th>
                  <th className="py-2 px-2 text-right">Horas</th>
                  <th className="py-2 px-2.5 text-right">Puntualidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {attendanceStats.empList.map((e) => (
                  <tr key={e.name} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white truncate max-w-[150px]">{e.name}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{e.shifts}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-400">{e.onTime}</td>
                    <td className={`py-2 px-2 text-right font-mono tabular-nums ${e.late > 0 ? 'text-rose-400 font-bold' : 'text-neutral-500'}`}>
                      {e.late}{e.lateMins > 0 ? ` (${e.lateMins}m)` : ''}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#FDB813] font-bold">
                      {e.hours.toFixed(1)}h
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums font-black text-white">
                      {e.punctualityPct.toFixed(0)}%
                    </td>
                  </tr>
                ))}
                {attendanceStats.empList.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-neutral-500">
                      Sin fichajes registrados en este mes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Productividad por Hora Trabajada (por Local)
            </h4>
            <p className="text-[11px] text-neutral-400">
              Cruce real entre facturación del local y horas fichadas
            </p>
          </div>

          {productivityStats.byBranch.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin datos cruzados de ventas y fichajes aún.</p>
          ) : (
            <div className="space-y-3">
              {productivityStats.byBranch.map((b) => {
                const maxVal = Math.max(1, ...productivityStats.byBranch.map((x) => x.salesPerHour));
                return (
                  <div key={b.branch} className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-black text-white">{b.branch}</span>
                      <span className="font-mono font-black text-[#FDB813] tabular-nums">
                        {b.hours > 0 ? `${formatARS(b.salesPerHour)}/h` : 'Sin horas fichadas'}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-black/60 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#FDB813]"
                        style={{ width: `${b.salesPerHour > 0 ? Math.max(5, (b.salesPerHour / maxVal) * 100) : 0}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-neutral-400 font-mono tabular-nums">
                      <span>Ventas: {formatARSCompact(b.sales)}</span>
                      <span>Horas: {b.hours.toFixed(1)} hs</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FILA 2: COBERTURA SEMANAL POR SUCURSAL + MAPA DE VACACIONES Y SUPERPOSICIONES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Mapa de Cobertura Semanal por Sucursal (Horarios RRHH)
            </h4>
            <p className="text-[11px] text-neutral-400">
              Cantidad de colaboradores programados por día en cada local
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400">
                <tr>
                  <th className="py-2 px-2.5 text-left">Sucursal</th>
                  {vacationStats.coverageDays.map((d) => (
                    <th key={d} className="py-2 px-2 text-center">
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {vacationStats.coverageMatrix.map((row) => (
                  <tr key={row.branch} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white whitespace-nowrap">{row.branch}</td>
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

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                <Palmtree className="w-4 h-4 text-emerald-400" />
                Calendario de Vacaciones &amp; Superposiciones
              </h4>
              <p className="text-[11px] text-neutral-400">
                Licencias activas y programadas con alerta de coincidencia
              </p>
            </div>
          </div>

          {vacationStats.list.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">No hay vacaciones programadas actualmente.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {vacationStats.list.map((v, idx) => (
                <div
                  key={`${v.employeeName}_${v.startDate}_${idx}`}
                  className={`p-2.5 rounded-xs border flex flex-wrap items-center justify-between gap-2 text-xs ${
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
                    <span className="text-[11px] font-mono text-neutral-400">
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
  );
};
