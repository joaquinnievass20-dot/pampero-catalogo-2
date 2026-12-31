import React, { useMemo, useState } from 'react';
import { BranchLocation, RRHHEmployeeRecord } from '../../types';
import {
  applyHabitualHoursToActiveDays,
  buildEditableWeeklySchedule,
  computeWeeklyScheduleSummary,
  copyDayScheduleToDays,
  updateLegajoDaySchedule,
  WEEK_DAY_FULL_LABELS,
  WEEK_DAYS_ORDER,
  WeekDayKey,
} from '../../utils/rrhhLegajoSchedule';
import {
  entryMatchesBranchSchedule,
  findConfiguredBranch,
  formatCompactBranchLabel,
  getConfiguredBranchList,
  resolveBranchForDate,
  syncLegajoScheduleWithBranchHours,
} from '../../utils/rrhhBranches';
import {
  deleteLegajoSchedulePeriod,
  findMatchingSchedulePeriod,
  getMonthBoundsFromIso,
  getPreviousPeriodScheduleForCopy,
  upsertLegajoSchedulePeriod,
} from '../../utils/rrhhClockEvaluator';
import { buildFrancoScheduleEntry } from '../../utils/rrhhScheduleHelpers';
import { Calendar, Clock, Copy, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';

interface LegajoWeeklyScheduleEditorProps {
  legajo: RRHHEmployeeRecord;
  branches: BranchLocation[];
  onChange?: (updated: RRHHEmployeeRecord) => void;
  readOnly?: boolean;
  selectedMonthIso?: string;
  onSelectedMonthChange?: (monthIso: string) => void;
}

const WEEKDAYS_MON_TO_FRI: readonly WeekDayKey[] = ['Mar', 'Mié', 'Jue', 'Vie'];

export const LegajoWeeklyScheduleEditor: React.FC<LegajoWeeklyScheduleEditorProps> = ({
  legajo,
  branches,
  onChange,
  readOnly = false,
  selectedMonthIso: controlledMonthIso,
  onSelectedMonthChange,
}) => {
  const configuredBranches = useMemo(() => getConfiguredBranchList(branches), [branches]);
  const branchNames = useMemo(
    () => configuredBranches.map((b) => b.name),
    [configuredBranches]
  );

  const now = new Date();
  const defaultMonthIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [periodMode, setPeriodMode] = useState<'month' | 'custom'>('month');
  const [internalMonthIso, setInternalMonthIso] = useState<string>(controlledMonthIso || defaultMonthIso);
  const selectedMonthIso = controlledMonthIso || internalMonthIso;
  const setSelectedMonthIso = (nextMonthIso: string) => {
    setInternalMonthIso(nextMonthIso);
    onSelectedMonthChange?.(nextMonthIso);
  };
  const initialBounds = getMonthBoundsFromIso(defaultMonthIso);
  const [customStartDate, setCustomStartDate] = useState<string>(initialBounds.startDate);
  const [customEndDate, setCustomEndDate] = useState<string>(initialBounds.endDate);

  const periodBounds = useMemo(() => {
    if (periodMode === 'month') {
      return getMonthBoundsFromIso(selectedMonthIso);
    }
    const s = customStartDate || initialBounds.startDate;
    const e = customEndDate || initialBounds.endDate;
    return {
      startDate: s <= e ? s : e,
      endDate: s <= e ? e : s,
      monthKey: s.slice(0, 7),
      label: `${s} a ${e}`,
    };
  }, [periodMode, selectedMonthIso, customStartDate, customEndDate, initialBounds.startDate, initialBounds.endDate]);

  const matchedPeriod = useMemo(
    () => findMatchingSchedulePeriod(legajo, periodBounds.startDate),
    [legajo, periodBounds.startDate]
  );

  const previousPeriodForCopy = useMemo(
    () => getPreviousPeriodScheduleForCopy(legajo, periodBounds.startDate),
    [legajo, periodBounds.startDate]
  );

  const scopedLegajo = useMemo<RRHHEmployeeRecord>(() => {
    if (!matchedPeriod) return legajo;
    return {
      ...legajo,
      assignedBranch: matchedPeriod.assignedBranch || legajo.assignedBranch,
      weeklySchedule: matchedPeriod.weeklySchedule,
    };
  }, [legajo, matchedPeriod]);

  const periodConfiguredBranches = useMemo(
    () =>
      configuredBranches.map(
        (b) => resolveBranchForDate(b, periodBounds.startDate) || b
      ),
    [configuredBranches, periodBounds.startDate]
  );

  const editableSchedule = useMemo(
    () => buildEditableWeeklySchedule(scopedLegajo, periodConfiguredBranches),
    [scopedLegajo, periodConfiguredBranches]
  );

  const summary = useMemo(
    () => computeWeeklyScheduleSummary(scopedLegajo, periodConfiguredBranches),
    [scopedLegajo, periodConfiguredBranches]
  );

  if (readOnly) {
    const savedPeriods = Array.isArray(legajo.schedulePeriods) ? legajo.schedulePeriods : [];
    return (
      <div className="border border-[#DCD4C9] rounded-xs bg-white overflow-hidden">
        <div className="px-3 py-2 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#B9522F]" />
            <span>Mi Cronograma Semanal · {matchedPeriod?.label || periodBounds.label}</span>
          </span>
          <span className="text-[11px] font-mono font-bold text-[#18231C] tabular-nums">
            {summary.totalHoursLabel}/sem · {summary.activeDaysCount} días
          </span>
        </div>
        {savedPeriods.length > 0 && (
          <div className="px-3 py-1.5 bg-white border-b border-[#ECE5DC] flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-bold uppercase text-[#6F6860]">Meses cargados:</span>
            {savedPeriods.map((p) => {
              const isCurr = p.startDate === periodBounds.startDate && p.endDate === periodBounds.endDate;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    const mIso = p.startDate.slice(0, 7);
                    const fullBounds = getMonthBoundsFromIso(mIso);
                    if (p.startDate === fullBounds.startDate && p.endDate === fullBounds.endDate) {
                      setPeriodMode('month');
                      setSelectedMonthIso(mIso);
                    } else {
                      setPeriodMode('custom');
                      setCustomStartDate(p.startDate);
                      setCustomEndDate(p.endDate);
                    }
                  }}
                  className={`px-2 py-0.5 rounded-xs border font-mono cursor-pointer transition-colors ${
                    isCurr
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C] font-bold'
                      : 'bg-[#FAF8F5] text-[#4A453F] border-[#DCD4C9] hover:border-[#18231C]'
                  }`}
                >
                  {p.label || `${p.startDate} → ${p.endDate}`}
                </button>
              );
            })}
          </div>
        )}
        <div className="divide-y divide-[#ECE5DC] text-xs">
          {WEEK_DAYS_ORDER.map((dayKey) => {
            const item = summary.perDay[dayKey];
            return (
              <div
                key={dayKey}
                className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                  item.isOffDay ? 'bg-[#FAF8F5]/60 text-[#8C827A]' : 'bg-white text-[#18231C]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-[110px]">
                  <span className="font-bold w-20">{WEEK_DAY_FULL_LABELS[dayKey]}</span>
                  {!item.isOffDay && (
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#5C534A]">
                      {formatCompactBranchLabel(item.entry.branch)}
                    </span>
                  )}
                </div>
                <div className="font-mono text-[11px] tabular-nums flex items-center gap-2">
                  <span>{item.rangeLabel}</span>
                  {!item.isOffDay && (
                    <span className="font-bold text-[#B9522F] bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-xs text-[10px]">
                      {item.hoursLabel}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const commitScopedChange = (
    mutated: RRHHEmployeeRecord,
    clearDateOverrides: boolean | { weekdayKey?: string } = false
  ) => {
    if (!onChange) return;
    const persisted = upsertLegajoSchedulePeriod(legajo, {
      startDate: periodBounds.startDate,
      endDate: periodBounds.endDate,
      label: periodBounds.label,
      weeklySchedule: mutated.weeklySchedule || editableSchedule,
      assignedBranch: mutated.assignedBranch || legajo.assignedBranch,
      dailyHours: mutated.dailyHours ?? legajo.dailyHours,
      francoHours: mutated.francoHours ?? legajo.francoHours,
      clearDateOverrides,
    });
    onChange(persisted);
  };

  const handleDayChange = (
    dayKey: WeekDayKey,
    patch: Parameters<typeof updateLegajoDaySchedule>[2]
  ) => {
    if (!onChange) return;
    const nextScoped = updateLegajoDaySchedule(scopedLegajo, dayKey, patch, configuredBranches);
    commitScopedChange(nextScoped, { weekdayKey: dayKey });
  };

  return (
    <div
      data-testid="legajo-weekly-schedule-editor"
      className="border border-[#DCD4C9] rounded-xs bg-white overflow-hidden"
    >
      {/* Header & Quick Actions */}
      <div className="px-3.5 py-2.5 bg-[#18231C] text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Clock className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-white">
            Horarios por Día ({periodBounds.label})
          </span>
          <span className="px-2 py-0.5 rounded-xs bg-white/10 text-[#FDB813] font-mono text-[10px] font-bold tabular-nums">
            {summary.totalHoursLabel}/sem · {summary.activeDaysCount} días
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const { updated } = syncLegajoScheduleWithBranchHours(
                scopedLegajo,
                periodConfiguredBranches,
                undefined,
                { forceOverwriteCustom: true, referenceDateIso: periodBounds.startDate }
              );
              commitScopedChange(updated, true);
            }}
            title="Restaura los horarios de apertura actuales de cada sucursal asignada en todos los días laborales para este período"
            className="px-2 py-1 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] rounded-xs text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sincronizar con sucursales</span>
          </button>
          <button
            type="button"
            onClick={() =>
              commitScopedChange(
                copyDayScheduleToDays(scopedLegajo, 'Lun', WEEKDAYS_MON_TO_FRI, configuredBranches),
                true
              )
            }
            title="Copia la sucursal y el horario del Lunes a Martes, Miércoles, Jueves y Viernes"
            className="px-2 py-1 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Copy className="w-3 h-3 text-[#FDB813]" />
            <span>Copiar Lunes a Lun–Vie</span>
          </button>
          <button
            type="button"
            onClick={() =>
              commitScopedChange(
                applyHabitualHoursToActiveDays(scopedLegajo, configuredBranches),
                true
              )
            }
            title="Aplica el horario habitual configurado arriba a todos los días laborales activos de este período"
            className="px-2 py-1 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3 text-[#FDB813]" />
            <span>Aplicar habitual a activos</span>
          </button>
        </div>
      </div>

      {/* Period Selector Bar (Strictly scoped — never modifies past or future months) */}
      <div className="px-3.5 py-2.5 bg-amber-50/75 border-b border-amber-200 space-y-2 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-[#18231C]">
            <Calendar className="w-3.5 h-3.5 text-[#B9522F]" />
            <span>Vigencia del horario (solo modifica este mes/período):</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-xs border border-[#DCD4C9] overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setPeriodMode('month')}
                className={`px-2 py-1 text-[10px] font-bold cursor-pointer ${
                  periodMode === 'month'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#5C534A] hover:bg-[#FAF8F5]'
                }`}
              >
                Por Mes
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('custom')}
                className={`px-2 py-1 text-[10px] font-bold cursor-pointer border-l border-[#DCD4C9] ${
                  periodMode === 'custom'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#5C534A] hover:bg-[#FAF8F5]'
                }`}
              >
                Rango de Fechas
              </button>
            </div>

            {periodMode === 'month' ? (
              <input
                type="month"
                aria-label="Mes de vigencia del horario"
                value={selectedMonthIso}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonthIso(e.target.value);
                }}
                className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] font-bold text-[#18231C]"
              />
            ) : (
              <div className="flex items-center gap-1">
                <input
                  type="date"
                  aria-label="Fecha desde de vigencia"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px]"
                />
                <span className="text-[#6F6860]">a</span>
                <input
                  type="date"
                  aria-label="Fecha hasta de vigencia"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px]"
                />
              </div>
            )}
          </div>
        </div>

        {!matchedPeriod && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 bg-white border border-amber-300 rounded-xs text-[11px] text-amber-950">
            <span>
              <strong>{periodBounds.label}</strong> aún no tiene esquema guardado. Cualquier cambio se guarda solo para <strong>{periodBounds.label}</strong> (otros meses quedan intactos).
            </span>
            {previousPeriodForCopy && (
              <button
                type="button"
                onClick={() => {
                  if (!onChange) return;
                  const copied = upsertLegajoSchedulePeriod(legajo, {
                    startDate: periodBounds.startDate,
                    endDate: periodBounds.endDate,
                    label: periodBounds.label,
                    weeklySchedule: previousPeriodForCopy.weeklySchedule,
                    assignedBranch: previousPeriodForCopy.assignedBranch,
                    dailyHours: previousPeriodForCopy.dailyHours,
                    francoHours: previousPeriodForCopy.francoHours,
                    clearDateOverrides: true,
                  });
                  onChange(copied);
                }}
                className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>Copiar {previousPeriodForCopy.label} a {periodBounds.label}</span>
              </button>
            )}
          </div>
        )}

        {Array.isArray(legajo.schedulePeriods) && legajo.schedulePeriods.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-200/70">
            <span className="text-[10px] font-bold uppercase text-[#6F6860]">
              Períodos guardados:
            </span>
            {legajo.schedulePeriods.map((p) => {
              const isSelected =
                p.startDate === periodBounds.startDate && p.endDate === periodBounds.endDate;
              return (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border text-[10px] font-mono ${
                    isSelected
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C] font-bold'
                      : 'bg-white text-[#4A453F] border-[#DCD4C9]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const monthCandidate = p.startDate.slice(0, 7);
                      const fullBounds = getMonthBoundsFromIso(monthCandidate);
                      if (p.startDate === fullBounds.startDate && p.endDate === fullBounds.endDate) {
                        setPeriodMode('month');
                        setSelectedMonthIso(monthCandidate);
                      } else {
                        setPeriodMode('custom');
                        setCustomStartDate(p.startDate);
                        setCustomEndDate(p.endDate);
                      }
                    }}
                    className="cursor-pointer hover:underline"
                  >
                    {p.label || `${p.startDate} → ${p.endDate}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange?.(deleteLegajoSchedulePeriod(legajo, p.id))}
                    title="Eliminar período"
                    className="hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      <p className="px-3.5 py-2 bg-[#FAF8F5] border-b border-[#ECE5DC] text-[11px] text-[#5C534A]">
        <strong>Protección de liquidación:</strong> al editar cualquier día se modifica únicamente <strong>{periodBounds.label}</strong> ({periodBounds.startDate} al {periodBounds.endDate}). Meses anteriores y posteriores permanecen intactos.
      </p>

      {/* 7-Day Grid Rows */}
      <div className="divide-y divide-[#ECE5DC]">
        {WEEK_DAYS_ORDER.map((dayKey) => {
          const entry = editableSchedule[dayKey];
          const dayStats = summary.perDay[dayKey];
          const isOff = dayStats.isOffDay;
          const isSplit = Boolean(!isOff && entry.secondStartTime && entry.secondEndTime);
          const dayBranch = !isOff
            ? branchNames.includes(entry.branch)
              ? entry.branch
              : branchNames[0] || entry.branch
            : '';

          return (
            <div
              key={dayKey}
              data-testid={`legajo-day-row-${dayKey}`}
              className={`px-3.5 py-2.5 transition-colors ${
                isOff ? 'bg-[#FAF8F5]/75' : 'bg-white hover:bg-[#FAF8F5]/40'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                {/* Day Name + Active / ½ Franco / Franco Toggle */}
                <div className="flex items-center justify-between lg:justify-start gap-2 shrink-0">
                  <span
                    className={`font-bold text-xs w-[70px] shrink-0 ${
                      isOff ? 'text-[#8C827A]' : 'text-[#18231C]'
                    }`}
                  >
                    {WEEK_DAY_FULL_LABELS[dayKey]}
                  </span>
                  <div className="inline-flex shrink-0 rounded-xs border border-[#DCD4C9] overflow-hidden">
                    <button
                      type="button"
                      aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]}: Trabaja`}
                      onClick={() =>
                        handleDayChange(dayKey, {
                          isOffDay: false,
                          isHalfDayOff: false,
                          resetToBranchHours: Boolean(entry.isHalfDayOff),
                        })
                      }
                      className={`px-2 py-1 text-[10px] font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors ${
                        !isOff && !entry.isHalfDayOff
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'bg-white text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      Trabaja
                    </button>
                    <button
                      type="button"
                      aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]}: Medio Franco`}
                      onClick={() => {
                        const fHrs =
                          entry.francoHours && entry.francoHours > 0
                            ? entry.francoHours
                            : legajo.francoHours && legajo.francoHours > 0
                              ? legajo.francoHours
                              : 4;
                        const nextPeriod = entry.francoPeriod === 'manana' ? 'manana' : 'tarde';
                        const built = buildFrancoScheduleEntry({
                          branchName: dayBranch || legajo.assignedBranch || branchNames[0] || '',
                          branches: configuredBranches,
                          period: nextPeriod,
                          francoHours: fHrs,
                          baseStart: entry.startTime,
                          baseEnd: entry.endTime,
                          baseSecondStart: entry.secondStartTime,
                          baseSecondEnd: entry.secondEndTime,
                          baseDailyHours: legajo.dailyHours,
                        });
                        handleDayChange(dayKey, {
                          isOffDay: false,
                          isHalfDayOff: true,
                          francoPeriod: nextPeriod,
                          francoHours: fHrs,
                          startTime: built.startTime,
                          endTime: built.endTime,
                          dailyHours: built.dailyHours,
                          isSplitShift: false,
                        });
                      }}
                      className={`px-2 py-1 text-[10px] font-black uppercase tracking-wider whitespace-nowrap border-x border-[#DCD4C9] cursor-pointer transition-colors ${
                        !isOff && entry.isHalfDayOff
                          ? 'bg-amber-600 text-white'
                          : 'bg-white text-[#6F6860] hover:text-amber-700'
                      }`}
                    >
                      ½ Franco
                    </button>
                    <button
                      type="button"
                      aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]}: Franco completo`}
                      onClick={() =>
                        handleDayChange(dayKey, {
                          isOffDay: true,
                          isHalfDayOff: false,
                          francoPeriod: 'completo',
                        })
                      }
                      className={`px-2 py-1 text-[10px] font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors ${
                        isOff
                          ? 'bg-[#57534E] text-white'
                          : 'bg-white text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      Franco
                    </button>
                  </div>
                </div>

                {isOff ? (
                  <div className="flex-1 flex items-center justify-between gap-2 text-[11px] text-[#8C827A]">
                    <span>Día no laborable (Franco completo)</span>
                    <span className="font-mono font-bold text-[10px] uppercase px-2 py-0.5 rounded-xs bg-[#ECE5DC]/60 text-[#6F6860]">
                      0 hs
                    </span>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    {entry.isHalfDayOff && (
                      <div className="flex items-center gap-1 px-2 py-1 bg-amber-50 border border-amber-300 rounded-xs text-[10px] font-bold text-amber-900">
                        <select
                          aria-label={`Franja medio franco ${WEEK_DAY_FULL_LABELS[dayKey]}`}
                          value={entry.francoPeriod || 'tarde'}
                          onChange={(e) => {
                            const nextPeriod = e.target.value as 'manana' | 'tarde' | 'custom';
                            const fHrs = entry.francoHours ?? legajo.francoHours ?? 4;
                            const built = buildFrancoScheduleEntry({
                              branchName: dayBranch || legajo.assignedBranch || branchNames[0] || '',
                              branches: configuredBranches,
                              period: nextPeriod,
                              francoHours: fHrs,
                              baseDailyHours: legajo.dailyHours,
                            });
                            handleDayChange(dayKey, {
                              isHalfDayOff: true,
                              francoPeriod: nextPeriod,
                              francoHours: fHrs,
                              startTime: built.startTime,
                              endTime: built.endTime,
                              dailyHours: built.dailyHours,
                              isSplitShift: false,
                            });
                          }}
                          className="bg-white border border-amber-300 rounded-xs px-1 py-0.5 text-[10px] font-bold text-amber-900 outline-none cursor-pointer"
                        >
                          <option value="manana">Franco Mañana</option>
                          <option value="tarde">Franco Tarde</option>
                          <option value="custom">Por horas</option>
                        </select>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="10"
                          aria-label={`Horas de franco ${WEEK_DAY_FULL_LABELS[dayKey]}`}
                          value={entry.francoHours ?? legajo.francoHours ?? 4}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              handleDayChange(dayKey, { isHalfDayOff: true, francoHours: val });
                            }
                          }}
                          className="w-11 px-1 py-0.5 bg-white border border-amber-300 rounded-xs font-mono text-center text-[10px]"
                        />
                        <span>hs franco</span>
                      </div>
                    )}
                    {/* Branch per Day */}
                    <select
                      aria-label={`Sucursal ${WEEK_DAY_FULL_LABELS[dayKey]}`}
                      value={dayBranch}
                      onChange={(e) => handleDayChange(dayKey, { branch: e.target.value })}
                      className="px-2 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] outline-none cursor-pointer min-w-[140px] max-w-[185px]"
                    >
                      {branchNames.map((bName) => (
                        <option key={bName} value={bName}>
                          {formatCompactBranchLabel(bName)}
                        </option>
                      ))}
                    </select>

                    {/* 1st Shift Times */}
                    <div className="flex items-center gap-1">
                      <input
                        type="time"
                        aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]} ingreso 1er turno`}
                        value={entry.startTime || '08:30'}
                        onChange={(e) => handleDayChange(dayKey, { startTime: e.target.value })}
                        className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums text-[#18231C] outline-none focus:border-[#18231C]"
                      />
                      <span className="text-[#8C827A] font-bold">–</span>
                      <input
                        type="time"
                        aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]} salida 1er turno`}
                        value={entry.endTime || '17:30'}
                        onChange={(e) => handleDayChange(dayKey, { endTime: e.target.value })}
                        className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums text-[#18231C] outline-none focus:border-[#18231C]"
                      />
                    </div>

                    {/* Split Shift Toggle + 2nd Shift Inputs */}
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4A453F] cursor-pointer select-none px-1.5 py-1 rounded-xs hover:bg-[#FAF8F5]">
                      <input
                        type="checkbox"
                        checked={isSplit}
                        onChange={(e) =>
                          handleDayChange(dayKey, { isSplitShift: e.target.checked })
                        }
                        className="accent-[#18231C]"
                      />
                      <span>Cortado</span>
                    </label>

                    {isSplit && (
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]} ingreso 2do turno`}
                          value={entry.secondStartTime || '16:30'}
                          onChange={(e) =>
                            handleDayChange(dayKey, { secondStartTime: e.target.value })
                          }
                          className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums text-[#18231C] outline-none focus:border-[#18231C]"
                        />
                        <span className="text-[#8C827A] font-bold">–</span>
                        <input
                          type="time"
                          aria-label={`${WEEK_DAY_FULL_LABELS[dayKey]} salida 2do turno`}
                          value={entry.secondEndTime || '20:30'}
                          onChange={(e) =>
                            handleDayChange(dayKey, { secondEndTime: e.target.value })
                          }
                          className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums text-[#18231C] outline-none focus:border-[#18231C]"
                        />
                      </div>
                    )}

                    {/* Sync Status + Effective Hours Badge */}
                    <div className="ml-auto flex items-center gap-1.5">
                      {(() => {
                        const dayBranchObj = findConfiguredBranch(dayBranch, configuredBranches);
                        const isSyncedWithBranch =
                          !entry.isHalfDayOff &&
                          !entry.isCustom &&
                          entryMatchesBranchSchedule(entry, dayBranchObj, dayKey);
                        if (isSyncedWithBranch) {
                          return (
                            <span
                              title="Sincronizado automáticamente con el horario configurado en Sucursales Mendoza"
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-emerald-50 border border-emerald-200 text-emerald-800"
                            >
                              Sucursal
                            </span>
                          );
                        }
                        if (!entry.isHalfDayOff) {
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                handleDayChange(dayKey, { resetToBranchHours: true })
                              }
                              title={`Restaurar horario vigente de ${formatCompactBranchLabel(dayBranch)} para ${WEEK_DAY_FULL_LABELS[dayKey]}`}
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <span>Manual</span>
                              <RotateCcw className="w-2.5 h-2.5" />
                            </button>
                          );
                        }
                        return null;
                      })()}
                      <span className="font-mono font-bold text-[11px] tabular-nums px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C]">
                        {dayStats.hoursLabel}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
