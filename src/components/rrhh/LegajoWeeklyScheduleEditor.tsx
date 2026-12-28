import React, { useMemo } from 'react';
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
  syncLegajoScheduleWithBranchHours,
} from '../../utils/rrhhBranches';
import { Clock, Copy, RefreshCw, RotateCcw } from 'lucide-react';

interface LegajoWeeklyScheduleEditorProps {
  legajo: RRHHEmployeeRecord;
  branches: BranchLocation[];
  onChange?: (updated: RRHHEmployeeRecord) => void;
  readOnly?: boolean;
}

const WEEKDAYS_MON_TO_FRI: readonly WeekDayKey[] = ['Mar', 'Mié', 'Jue', 'Vie'];

export const LegajoWeeklyScheduleEditor: React.FC<LegajoWeeklyScheduleEditorProps> = ({
  legajo,
  branches,
  onChange,
  readOnly = false,
}) => {
  const configuredBranches = useMemo(() => getConfiguredBranchList(branches), [branches]);
  const branchNames = useMemo(
    () => configuredBranches.map((b) => b.name),
    [configuredBranches]
  );

  const editableSchedule = useMemo(
    () => buildEditableWeeklySchedule(legajo, configuredBranches),
    [legajo, configuredBranches]
  );

  const summary = useMemo(
    () => computeWeeklyScheduleSummary(legajo, configuredBranches),
    [legajo, configuredBranches]
  );

  if (readOnly) {
    return (
      <div className="border border-[#DCD4C9] rounded-xs bg-white overflow-hidden">
        <div className="px-3 py-2 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#B9522F]" />
            <span>Mi Cronograma Semanal por Día</span>
          </span>
          <span className="text-[11px] font-mono font-bold text-[#18231C] tabular-nums">
            {summary.totalHoursLabel}/sem · {summary.activeDaysCount} días
          </span>
        </div>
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

  const handleDayChange = (
    dayKey: WeekDayKey,
    patch: Parameters<typeof updateLegajoDaySchedule>[2]
  ) => {
    if (!onChange) return;
    onChange(updateLegajoDaySchedule(legajo, dayKey, patch, configuredBranches));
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
            Horarios por Día (Lun a Dom)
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
                legajo,
                configuredBranches,
                undefined,
                { forceOverwriteCustom: true }
              );
              onChange?.(updated);
            }}
            title="Restaura los horarios de apertura actuales de cada sucursal asignada en todos los días laborales"
            className="px-2 py-1 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] rounded-xs text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sincronizar con sucursales</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onChange?.(
                copyDayScheduleToDays(legajo, 'Lun', WEEKDAYS_MON_TO_FRI, configuredBranches)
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
              onChange?.(applyHabitualHoursToActiveDays(legajo, configuredBranches))
            }
            title="Aplica el horario habitual configurado arriba a todos los días laborales activos"
            className="px-2 py-1 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3 text-[#FDB813]" />
            <span>Aplicar habitual a activos</span>
          </button>
        </div>
      </div>

      <p className="px-3.5 py-2 bg-[#FAF8F5] border-b border-[#ECE5DC] text-[11px] text-[#5C534A]">
        Al elegir la sucursal de cada día se cargan automáticamente sus horarios vigentes. Si editás una hora a mano queda como <strong>Manual</strong> y podés volver al horario de la sucursal con un clic.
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
                        handleDayChange(dayKey, { isOffDay: false, isHalfDayOff: false })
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
                        const fHrs = legajo.francoHours && legajo.francoHours > 0 ? legajo.francoHours : 4;
                        handleDayChange(dayKey, {
                          isOffDay: false,
                          isHalfDayOff: true,
                          francoPeriod: entry.francoPeriod === 'manana' ? 'manana' : 'tarde',
                          francoHours: entry.francoHours || fHrs,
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
                          onChange={(e) =>
                            handleDayChange(dayKey, {
                              isHalfDayOff: true,
                              francoPeriod: e.target.value as 'manana' | 'tarde' | 'custom',
                            })
                          }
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
