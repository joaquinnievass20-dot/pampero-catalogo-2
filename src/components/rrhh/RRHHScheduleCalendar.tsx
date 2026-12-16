import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  RRHHScheduleEntry,
} from '../../types';
import {
  buildWeeklyScheduleFromBranch,
  calcScheduleEntryMinutes,
  findConfiguredBranch,
  formatHoursLabel,
  formatScheduleEntryTimeRange,
  getConfiguredBranchList,
  normalizeScheduleEntryWithBranch,
  parseBranchOpeningHours,
  resolveConfiguredBranchName,
} from '../../utils/rrhhBranches';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Paintbrush,
  Palmtree,
  RotateCcw,
  SlidersHorizontal,
  Wand2,
  X,
} from 'lucide-react';

export const WEEKDAY_KEYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;
export const WEEKDAY_MON_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

const WEEKDAY_FULL_ES: Record<string, string> = {
  Dom: 'Domingo',
  Lun: 'Lunes',
  Mar: 'Martes',
  Mié: 'Miércoles',
  Jue: 'Jueves',
  Vie: 'Viernes',
  Sáb: 'Sábado',
};

const MONTH_NAMES = [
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

const DEFAULT_FALLBACK_COLORS: Record<string, string> = {
  Maipú: '#10B981',
  Ciudad: '#2563EB',
  Luján: '#D97706',
  Todas: '#7C3AED',
  Franco: '#6B7280',
};

const PALETTE_CYCLE = ['#10B981', '#2563EB', '#D97706', '#0D9488', '#DB2777', '#7C3AED'];

export function getBranchColor(
  branch: string,
  branchColors?: Record<string, string>,
  branches?: BranchLocation[]
): string {
  if (!branch) return '#6B7280';
  const norm = branch
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (norm === 'vacaciones') return '#059669';

  if (branchColors) {
    if (branchColors[branch]) return branchColors[branch];
    const matchedKey = Object.keys(branchColors).find(
      (k) =>
        k
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim() === norm
    );
    if (matchedKey) return branchColors[matchedKey];
  }

  if (norm.includes('maip')) return branchColors?.['Maipú'] || DEFAULT_FALLBACK_COLORS.Maipú;
  if (norm.includes('ciudad') || norm.includes('mendoza'))
    return branchColors?.['Ciudad'] || DEFAULT_FALLBACK_COLORS.Ciudad;
  if (norm.includes('luj')) return branchColors?.['Luján'] || DEFAULT_FALLBACK_COLORS.Luján;
  if (norm === 'todas') return branchColors?.['Todas'] || DEFAULT_FALLBACK_COLORS.Todas;
  if (norm === 'franco') return branchColors?.['Franco'] || DEFAULT_FALLBACK_COLORS.Franco;

  if (branches && branches.length > 0) {
    const idx = branches.findIndex(
      (b) =>
        b.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim() === norm
    );
    if (idx >= 0) return PALETTE_CYCLE[idx % PALETTE_CYCLE.length];
  }

  return '#B9522F';
}

export function resolveDayScheduleEntry(
  legajo: RRHHEmployeeRecord | undefined | null,
  dateStr: string,
  branches?: BranchLocation[]
): {
  entry: RRHHScheduleEntry;
  source: 'vacation' | 'override' | 'weekly' | 'default';
  vacationNote?: string;
} {
  const configuredBranches = getConfiguredBranchList(branches);
  const rawBaseBranch = (legajo?.assignedBranch || '').trim();
  const isBaseRotative =
    !rawBaseBranch ||
    rawBaseBranch.toLowerCase() === 'rotativo' ||
    rawBaseBranch.toLowerCase() === 'sin local fijo';
  const resolvedBaseBranch = isBaseRotative
    ? 'Rotativo'
    : resolveConfiguredBranchName(rawBaseBranch, configuredBranches, true);

  const branchObj = isBaseRotative
    ? undefined
    : findConfiguredBranch(resolvedBaseBranch, configuredBranches);
  const branchParsed = branchObj ? parseBranchOpeningHours(branchObj) : null;

  const dt = new Date(`${dateStr}T12:00:00`);
  const dayKey = isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];

  const defaultStart =
    legajo?.scheduledStart ||
    (branchParsed?.isSplitShift && branchParsed.morningShift
      ? branchParsed.morningShift.start
      : branchParsed?.fullShift.start) ||
    '08:30';
  const defaultEnd =
    legajo?.scheduledEnd ||
    (branchParsed?.isSplitShift && branchParsed.morningShift
      ? branchParsed.morningShift.end
      : branchParsed?.fullShift.end) ||
    '17:30';
  const defaultSecondStart =
    legajo?.scheduledSecondStart ||
    (!legajo?.scheduledStart && branchParsed?.isSplitShift ? branchParsed.afternoonShift?.start : undefined);
  const defaultSecondEnd =
    legajo?.scheduledSecondEnd ||
    (!legajo?.scheduledEnd && branchParsed?.isSplitShift ? branchParsed.afternoonShift?.end : undefined);

  const workDays =
    legajo?.workDays && legajo.workDays.length > 0
      ? legajo.workDays
      : branchParsed?.openDays || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  // 1. Vacaciones activas
  const activeVac = (legajo?.vacations || []).find(
    (v) =>
      v.status !== 'finalizada' &&
      v.status !== 'cancelada' &&
      v.startDate <= dateStr &&
      v.endDate >= dateStr
  );
  if (activeVac) {
    return {
      entry: {
        date: dateStr,
        branch: 'Vacaciones',
        isOffDay: true,
        note: activeVac.notes,
      },
      source: 'vacation',
      vacationNote: activeVac.notes,
    };
  }

  // 2. Excepción puntual por fecha
  const dateOverride = legajo?.dateSchedules?.[dateStr];
  if (dateOverride) {
    const resolvedB = resolveConfiguredBranchName(dateOverride.branch, configuredBranches, true);
    const overrideBranchObj = findConfiguredBranch(resolvedB, configuredBranches);
    const normalized = normalizeScheduleEntryWithBranch(
      {
        ...dateOverride,
        branch: resolvedB,
        date: dateStr,
        isOffDay: dateOverride.isOffDay || resolvedB === 'Franco',
      },
      overrideBranchObj,
      dayKey
    );
    return {
      entry: normalized,
      source: 'override',
    };
  }

  // 3. Plantilla por día de semana
  const weeklyEntry = legajo?.weeklySchedule?.[dayKey];
  if (weeklyEntry) {
    const resolvedB = resolveConfiguredBranchName(weeklyEntry.branch, configuredBranches, true);
    const weeklyBranchObj = findConfiguredBranch(resolvedB, configuredBranches);
    const normalized = normalizeScheduleEntryWithBranch(
      {
        ...weeklyEntry,
        branch: resolvedB,
        date: dateStr,
        isOffDay: weeklyEntry.isOffDay || resolvedB === 'Franco',
      },
      weeklyBranchObj,
      dayKey
    );
    return {
      entry: normalized,
      source: 'weekly',
    };
  }

  // 4. Fallback a días laborales + horarios de la sucursal configurada (con horario cortado si corresponde)
  if (workDays.includes(dayKey)) {
    const isSat = dayKey === 'Sáb' && Boolean(branchParsed?.saturdayShift);
    const baseEntry: RRHHScheduleEntry = isSat
      ? {
          date: dateStr,
          branch: resolvedBaseBranch,
          startTime: branchParsed!.saturdayShift!.start,
          endTime: branchParsed!.saturdayShift!.end,
          ...(branchParsed!.saturdaySecondShift
            ? {
                secondStartTime: branchParsed!.saturdaySecondShift.start,
                secondEndTime: branchParsed!.saturdaySecondShift.end,
              }
            : {}),
          isOffDay: false,
        }
      : {
          date: dateStr,
          branch: resolvedBaseBranch,
          startTime: defaultStart,
          endTime: defaultEnd,
          ...(defaultSecondStart && defaultSecondEnd
            ? { secondStartTime: defaultSecondStart, secondEndTime: defaultSecondEnd }
            : {}),
          isOffDay: false,
        };
    return {
      entry: normalizeScheduleEntryWithBranch(baseEntry, branchObj, dayKey),
      source: 'default',
    };
  }

  return {
    entry: {
      date: dateStr,
      branch: 'Franco',
      isOffDay: true,
    },
    source: 'default',
  };
}

function formatReadableDateEs(dateStr: string): string {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (isNaN(dt.getTime())) return dateStr;
  const wd = WEEKDAY_FULL_ES[WEEKDAY_KEYS[dt.getDay()]] || '';
  const dayNum = dt.getDate();
  const monthName = MONTH_NAMES[dt.getMonth()] || '';
  return `${wd} ${dayNum} de ${monthName.toLowerCase()}`;
}

interface RRHHScheduleCalendarProps {
  legajo: RRHHEmployeeRecord;
  config: RRHHModuleConfig;
  branches?: BranchLocation[];
  editable?: boolean;
  onUpdateLegajo?: (updated: RRHHEmployeeRecord) => void | Promise<void>;
  compact?: boolean;
  externalBranchFilter?: string;
}

export const RRHHScheduleCalendar: React.FC<RRHHScheduleCalendarProps> = ({
  legajo,
  config,
  branches = [],
  editable = false,
  onUpdateLegajo,
  compact = false,
  externalBranchFilter,
}) => {
  const now = new Date();
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth());
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  useEffect(() => {
    if (!externalBranchFilter || externalBranchFilter === 'Todas') {
      setCategoryFilter('all');
    } else {
      setCategoryFilter(externalBranchFilter);
    }
  }, [externalBranchFilter]);

  const { branches: configuredBranches, branchNames } = useConfiguredBranches(branches);

  const initialBrushBranch = useMemo(() => {
    const resolved = resolveConfiguredBranchName(legajo.assignedBranch, configuredBranches, false);
    return branchNames.includes(resolved) ? resolved : branchNames[0] || 'Pampero Maipú';
  }, [legajo.assignedBranch, configuredBranches, branchNames]);

  // Modal & Quick Paint state (NO permanent right column!)
  const [activeDayModal, setActiveDayModal] = useState<string | null>(null);
  const [showWeeklyModal, setShowWeeklyModal] = useState<boolean>(false);
  const [quickPaintMode, setQuickPaintMode] = useState<boolean>(false);

  // Selected shift controls (shared by Day Modal and Quick Paint bar)
  const [editBranch, setEditBranch] = useState<string>(initialBrushBranch);
  const [editStart, setEditStart] = useState<string>(legajo.scheduledStart || '08:30');
  const [editEnd, setEditEnd] = useState<string>(legajo.scheduledEnd || '17:30');
  const [editIsSplit, setEditIsSplit] = useState<boolean>(
    Boolean(legajo.scheduledSecondStart && legajo.scheduledSecondEnd)
  );
  const [editSecondStart, setEditSecondStart] = useState<string>(legajo.scheduledSecondStart || '16:30');
  const [editSecondEnd, setEditSecondEnd] = useState<string>(legajo.scheduledSecondEnd || '20:30');
  const [editDayHoursOverride, setEditDayHoursOverride] = useState<string>('');
  const [dailyHoursInput, setDailyHoursInput] = useState<string>(
    legajo.dailyHours && legajo.dailyHours > 0 ? String(legajo.dailyHours) : ''
  );

  useEffect(() => {
    const resolved = resolveConfiguredBranchName(legajo.assignedBranch, configuredBranches, false);
    const bName = branchNames.includes(resolved) ? resolved : branchNames[0] || 'Pampero Maipú';
    const bObj = findConfiguredBranch(bName, configuredBranches);
    const norm = normalizeScheduleEntryWithBranch(
      {
        branch: bName,
        startTime: legajo.scheduledStart || '08:30',
        endTime: legajo.scheduledEnd || '17:30',
        secondStartTime: legajo.scheduledSecondStart,
        secondEndTime: legajo.scheduledSecondEnd,
      },
      bObj,
      'Lun'
    );
    setEditBranch(bName);
    setEditStart(norm.startTime || '08:30');
    setEditEnd(norm.endTime || '17:30');
    setEditIsSplit(Boolean(norm.secondStartTime && norm.secondEndTime));
    setEditSecondStart(norm.secondStartTime || '16:30');
    setEditSecondEnd(norm.secondEndTime || '20:30');
    setDailyHoursInput(legajo.dailyHours && legajo.dailyHours > 0 ? String(legajo.dailyHours) : '');
  }, [
    legajo.id,
    legajo.assignedBranch,
    legajo.scheduledStart,
    legajo.scheduledEnd,
    legajo.scheduledSecondStart,
    legajo.scheduledSecondEnd,
    legajo.dailyHours,
    configuredBranches,
    branchNames,
  ]);

  const selectedEditBranchObj = useMemo(
    () => findConfiguredBranch(editBranch, configuredBranches),
    [editBranch, configuredBranches]
  );
  const selectedEditParsed = useMemo(
    () => (selectedEditBranchObj ? parseBranchOpeningHours(selectedEditBranchObj) : null),
    [selectedEditBranchObj]
  );

  // Month calendar cells
  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{
      dateStr: string;
      dayNum: number;
      inCurrentMonth: boolean;
      resolved: ReturnType<typeof resolveDayScheduleEntry>;
    }> = [];

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNum: d.getDate(),
        inCurrentMonth: false,
        resolved: resolveDayScheduleEntry(legajo, dateStr, configuredBranches),
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNum: d,
        inCurrentMonth: true,
        resolved: resolveDayScheduleEntry(legajo, dateStr, configuredBranches),
      });
    }

    let nextDay = 1;
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month + 1, nextDay++);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNum: d.getDate(),
        inCurrentMonth: false,
        resolved: resolveDayScheduleEntry(legajo, dateStr, configuredBranches),
      });
    }

    return cells;
  }, [year, month, legajo, configuredBranches]);

  const monthStats = useMemo(() => {
    const counts: Record<string, number> = {};
    let totalDaysInMonth = 0;
    let totalMinutes = 0;
    let overridesCount = 0;

    calendarCells.forEach((cell) => {
      if (!cell.inCurrentMonth) return;
      totalDaysInMonth += 1;
      if (cell.resolved.source === 'override') overridesCount += 1;
      const b = cell.resolved.source === 'vacation' ? 'Vacaciones' : cell.resolved.entry.branch || 'Franco';
      counts[b] = (counts[b] || 0) + 1;
      if (!cell.resolved.entry.isOffDay && cell.resolved.source !== 'vacation') {
        const bObj = findConfiguredBranch(cell.resolved.entry.branch, configuredBranches);
        const dt = new Date(`${cell.dateStr}T12:00:00`);
        const dKey = isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
        totalMinutes += calcScheduleEntryMinutes(
          cell.resolved.entry,
          bObj,
          legajo.dailyHours,
          dKey
        );
      }
    });

    return {
      counts,
      totalDaysInMonth,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      overridesCount,
    };
  }, [calendarCells, configuredBranches, legajo.dailyHours]);

  const filterItems = useMemo(() => {
    const items: Array<{ key: string; label: string; count: number; color: string }> = [
      { key: 'all', label: 'Todos', count: monthStats.totalDaysInMonth, color: '#18231C' },
    ];
    branchNames.forEach((b) => {
      items.push({
        key: b,
        label: b,
        count: monthStats.counts[b] || 0,
        color: getBranchColor(b, config.branchColors, configuredBranches),
      });
    });
    if ((monthStats.counts['Rotativo'] || 0) > 0) {
      items.push({
        key: 'Rotativo',
        label: 'Rotativo',
        count: monthStats.counts['Rotativo'] || 0,
        color: '#7C3AED',
      });
    }
    items.push({
      key: 'Franco',
      label: 'Franco',
      count: monthStats.counts['Franco'] || 0,
      color: getBranchColor('Franco', config.branchColors, configuredBranches),
    });
    items.push({
      key: 'Vacaciones',
      label: 'Vacaciones',
      count: monthStats.counts['Vacaciones'] || 0,
      color: '#059669',
    });
    return items.filter((item) => item.key === 'all' || item.count > 0);
  }, [monthStats, branchNames, config.branchColors, configuredBranches]);

  const handlePrevMonth = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
  };

  const selectBranchPreset = (nextBranch: string) => {
    setEditBranch(nextBranch);
    if (nextBranch !== 'Franco') {
      const bObj = findConfiguredBranch(nextBranch, configuredBranches);
      if (bObj) {
        const parsed = parseBranchOpeningHours(bObj);
        const modalDayKey = activeDayModal
          ? (() => {
              const dt = new Date(`${activeDayModal}T12:00:00`);
              return isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
            })()
          : null;
        if (modalDayKey === 'Sáb' && parsed.saturdayShift) {
          setEditStart(parsed.saturdayShift.start);
          setEditEnd(parsed.saturdayShift.end);
          if (parsed.isSaturdaySplitShift && parsed.saturdaySecondShift) {
            setEditIsSplit(true);
            setEditSecondStart(parsed.saturdaySecondShift.start);
            setEditSecondEnd(parsed.saturdaySecondShift.end);
          } else {
            setEditIsSplit(false);
          }
          return;
        }
        if (parsed.isSplitShift && parsed.morningShift && parsed.afternoonShift) {
          setEditStart(parsed.morningShift.start);
          setEditEnd(parsed.morningShift.end);
          setEditIsSplit(true);
          setEditSecondStart(parsed.afternoonShift.start);
          setEditSecondEnd(parsed.afternoonShift.end);
        } else {
          setEditStart(parsed.fullShift.start);
          setEditEnd(parsed.fullShift.end);
          setEditIsSplit(false);
        }
      }
    }
  };

  const buildEditedEntry = (
    branchVal: string,
    startVal: string,
    endVal: string,
    isSplitVal: boolean,
    secondStartVal: string,
    secondEndVal: string,
    dailyHoursVal?: number,
    dateStr?: string
  ): RRHHScheduleEntry => {
    if (branchVal === 'Franco') {
      return { ...(dateStr ? { date: dateStr } : {}), branch: 'Franco', isOffDay: true };
    }
    return {
      ...(dateStr ? { date: dateStr } : {}),
      branch: branchVal,
      startTime: startVal || '08:30',
      endTime: endVal || '17:30',
      ...(isSplitVal && secondStartVal && secondEndVal
        ? { secondStartTime: secondStartVal, secondEndTime: secondEndVal }
        : {}),
      ...(dailyHoursVal && dailyHoursVal > 0 ? { dailyHours: dailyHoursVal } : {}),
      isOffDay: false,
    };
  };

  const applyShiftToDate = (
    dateStr: string,
    branchVal = editBranch,
    startVal = editStart,
    endVal = editEnd,
    isSplitVal = editIsSplit,
    secondStartVal = editSecondStart,
    secondEndVal = editSecondEnd,
    dailyHoursVal = Number(editDayHoursOverride) > 0 ? Number(editDayHoursOverride) : undefined
  ) => {
    if (!editable || !onUpdateLegajo) return;
    const currentOverrides = { ...(legajo.dateSchedules || {}) };
    currentOverrides[dateStr] = buildEditedEntry(
      branchVal,
      startVal,
      endVal,
      isSplitVal,
      secondStartVal,
      secondEndVal,
      dailyHoursVal,
      dateStr
    );
    onUpdateLegajo({
      ...legajo,
      dateSchedules: currentOverrides,
    });
  };

  const clearOverrideForDate = (dateStr: string) => {
    if (!editable || !onUpdateLegajo) return;
    const currentOverrides = { ...(legajo.dateSchedules || {}) };
    delete currentOverrides[dateStr];
    onUpdateLegajo({
      ...legajo,
      dateSchedules: currentOverrides,
    });
  };

  const applyShiftToWeekday = (
    dayKey: string,
    branchVal = editBranch,
    startVal = editStart,
    endVal = editEnd,
    isSplitVal = editIsSplit,
    secondStartVal = editSecondStart,
    secondEndVal = editSecondEnd,
    dailyHoursVal = Number(editDayHoursOverride) > 0 ? Number(editDayHoursOverride) : undefined
  ) => {
    if (!editable || !onUpdateLegajo) return;
    const currentWeekly = { ...(legajo.weeklySchedule || {}) };
    currentWeekly[dayKey] = {
      ...buildEditedEntry(
        branchVal,
        startVal,
        endVal,
        isSplitVal,
        secondStartVal,
        secondEndVal,
        dailyHoursVal
      ),
      isCustom: true,
    };

    const nextWorkDays = WEEKDAY_MON_FIRST.filter((d) => {
      const w = currentWeekly[d];
      if (w) return !w.isOffDay && w.branch !== 'Franco';
      return (legajo.workDays || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']).includes(d);
    });

    onUpdateLegajo({
      ...legajo,
      weeklySchedule: currentWeekly,
      workDays: nextWorkDays,
    });
  };

  const handleApplyBranchScheduleToWeek = (branchName: string) => {
    if (!editable || !onUpdateLegajo) return;
    const bObj = findConfiguredBranch(branchName, configuredBranches);
    if (!bObj) return;
    const built = buildWeeklyScheduleFromBranch(bObj, 'full');
    onUpdateLegajo({
      ...legajo,
      assignedBranch: bObj.name,
      scheduledStart: built.scheduledStart,
      scheduledEnd: built.scheduledEnd,
      scheduledSecondStart: built.scheduledSecondStart,
      scheduledSecondEnd: built.scheduledSecondEnd,
      dailyHours: legajo.dailyHours && legajo.dailyHours > 0 ? legajo.dailyHours : built.dailyHours,
      workDays: built.workDays,
      weeklySchedule: built.weeklySchedule,
    });
    setEditBranch(bObj.name);
    setEditStart(built.scheduledStart);
    setEditEnd(built.scheduledEnd);
    setEditIsSplit(Boolean(built.scheduledSecondStart && built.scheduledSecondEnd));
    if (built.scheduledSecondStart) setEditSecondStart(built.scheduledSecondStart);
    if (built.scheduledSecondEnd) setEditSecondEnd(built.scheduledSecondEnd);
  };

  const handleCommitDailyHours = (rawVal: string) => {
    if (!editable || !onUpdateLegajo) return;
    const parsed = Number(String(rawVal || '').replace(',', '.'));
    const nextDailyHours = Number.isFinite(parsed) && parsed > 0 ? Math.min(24, Math.round(parsed * 10) / 10) : undefined;
    if (nextDailyHours === legajo.dailyHours) return;
    onUpdateLegajo({
      ...legajo,
      dailyHours: nextDailyHours,
    });
  };

  const handleResetMonthOverrides = () => {
    if (!editable || !onUpdateLegajo) return;
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const nextOverrides: Record<string, RRHHScheduleEntry> = {};
    Object.entries<RRHHScheduleEntry>(legajo.dateSchedules || {}).forEach(([k, v]) => {
      if (!k.startsWith(prefix) && v) nextOverrides[k] = v;
    });
    onUpdateLegajo({
      ...legajo,
      dateSchedules: nextOverrides,
    });
  };

  const handleDayClick = (dateStr: string, inCurrentMonth: boolean) => {
    if (!inCurrentMonth) {
      const dt = new Date(`${dateStr}T12:00:00`);
      if (!isNaN(dt.getTime())) {
        setYear(dt.getFullYear());
        setMonth(dt.getMonth());
      }
    }

    if (editable && quickPaintMode) {
      applyShiftToDate(dateStr);
      return;
    }

    // Open clean day modal prefilled with that day's current branch/hours
    const resolved = resolveDayScheduleEntry(legajo, dateStr, configuredBranches);
    if (resolved.source !== 'vacation') {
      const b = resolved.entry.isOffDay ? 'Franco' : resolved.entry.branch || initialBrushBranch;
      setEditBranch(b === 'Rotativo' ? initialBrushBranch : b);
      if (resolved.entry.startTime) setEditStart(resolved.entry.startTime);
      if (resolved.entry.endTime) setEditEnd(resolved.entry.endTime);
      setEditIsSplit(Boolean(resolved.entry.secondStartTime && resolved.entry.secondEndTime));
      setEditSecondStart(resolved.entry.secondStartTime || '16:30');
      setEditSecondEnd(resolved.entry.secondEndTime || '20:30');
      setEditDayHoursOverride(
        resolved.entry.dailyHours && resolved.entry.dailyHours > 0
          ? String(resolved.entry.dailyHours)
          : ''
      );
    }
    setActiveDayModal(dateStr);
  };

  const activeDayResolved = useMemo(
    () => (activeDayModal ? resolveDayScheduleEntry(legajo, activeDayModal, configuredBranches) : null),
    [legajo, activeDayModal, configuredBranches]
  );

  const activeDayWeekdayKey = useMemo(() => {
    if (!activeDayModal) return 'Lun';
    const dt = new Date(`${activeDayModal}T12:00:00`);
    return isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
  }, [activeDayModal]);

  return (
    <div className="space-y-3">
      {/* Top Toolbar */}
      <div className="bg-white px-4 py-3 rounded-xs border border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-[#DCD4C9] rounded-xs overflow-hidden bg-white">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-2 hover:bg-[#FAF8F5] text-[#18231C] cursor-pointer"
              title="Mes anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleGoToday}
              className="px-3 py-1.5 text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] border-x border-[#DCD4C9] cursor-pointer whitespace-nowrap"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-2 hover:bg-[#FAF8F5] text-[#18231C] cursor-pointer"
              title="Mes siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h4 className="font-display font-bold text-base text-[#18231C] ml-1 whitespace-nowrap">
            {MONTH_NAMES[month]} {year}
          </h4>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {editable ? (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#5C534A]">
              <span className="font-semibold whitespace-nowrap">Horas diarias:</span>
              <input
                type="number"
                step="0.5"
                min="1"
                max="16"
                value={dailyHoursInput}
                onChange={(e) => setDailyHoursInput(e.target.value)}
                onBlur={(e) => handleCommitDailyHours(e.target.value)}
                placeholder="Auto"
                aria-label="Horas diarias del colaborador"
                className="w-14 px-1.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs font-mono font-bold text-[#18231C] text-center outline-none focus:border-[#18231C]"
              />
              <span className="font-mono text-[11px]">hs/día</span>
            </label>
          ) : legajo.dailyHours && legajo.dailyHours > 0 ? (
            <span className="text-xs font-mono font-semibold text-[#5C534A] px-2">
              Jornada: <strong className="text-[#18231C]">{legajo.dailyHours} hs/día</strong>
            </span>
          ) : null}

          <span className="text-xs font-mono font-semibold text-[#5C534A] tabular-nums px-2">
            Total mes: <strong className="text-[#18231C]">{monthStats.totalHours} hs</strong>
          </span>

          {editable && (
            <>
              <button
                type="button"
                onClick={() => setShowWeeklyModal(true)}
                className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>Semana habitual</span>
              </button>

              <button
                type="button"
                onClick={() => setQuickPaintMode((v) => !v)}
                className={`px-3 py-1.5 rounded-xs border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  quickPaintMode
                    ? 'bg-[#18231C] border-[#18231C] text-[#FDB813]'
                    : 'bg-white border-[#DCD4C9] text-[#18231C] hover:bg-[#FAF8F5]'
                }`}
              >
                <Paintbrush className="w-3.5 h-3.5" />
                <span>{quickPaintMode ? 'Salir de asignación rápida' : 'Asignar varios días'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Slim Quick-Assign Strip (ONLY visible when user explicitly toggles "Asignar varios días") */}
      {editable && quickPaintMode && (
        <div className="bg-[#FAF8F5] px-4 py-3 rounded-xs border border-[#18231C] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-[#18231C]">Hacé clic en cada día para asignar:</span>
            <select
              value={editBranch}
              onChange={(e) => selectBranchPreset(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-bold text-[#18231C] cursor-pointer outline-none"
            >
              {branchNames.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
              <option value="Franco">Franco</option>
            </select>

            {editBranch !== 'Franco' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  type="time"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums"
                />
                <span className="text-[#6F6860]">a</span>
                <input
                  type="time"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                  className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums"
                />
                <label className="inline-flex items-center gap-1 pl-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editIsSplit}
                    onChange={(e) => setEditIsSplit(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  <span className="text-[11px] font-semibold">Cortado</span>
                </label>
                {editIsSplit && (
                  <>
                    <input
                      type="time"
                      value={editSecondStart}
                      onChange={(e) => setEditSecondStart(e.target.value)}
                      className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums"
                    />
                    <span className="text-[#6F6860]">a</span>
                    <input
                      type="time"
                      value={editSecondEnd}
                      onChange={(e) => setEditSecondEnd(e.target.value)}
                      className="px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums"
                    />
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setQuickPaintMode(false)}
            className="px-3 py-1.5 bg-[#18231C] text-[#FDB813] font-bold rounded-xs cursor-pointer"
          >
            Listo
          </button>
        </div>
      )}

      {/* Compact Branch Filter Bar */}
      <div className="bg-white px-4 py-2.5 rounded-xs border border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {filterItems.map((item) => {
            const isSelected = categoryFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setCategoryFilter(item.key)}
                className="px-2.5 py-1 text-xs font-semibold rounded-xs border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                style={
                  isSelected
                    ? { backgroundColor: item.color, borderColor: item.color, color: '#FFFFFF' }
                    : { backgroundColor: '#FFFFFF', borderColor: '#DCD4C9', color: '#4A453F' }
                }
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: isSelected ? '#FFFFFF' : item.color }}
                />
                <span>{item.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{item.count}</span>
              </button>
            );
          })}
        </div>

        {editable && monthStats.overridesCount > 0 && (
          <button
            type="button"
            onClick={handleResetMonthOverrides}
            className="text-xs font-semibold text-[#6F6860] hover:text-red-700 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Limpiar cambios de {MONTH_NAMES[month]}</span>
          </button>
        )}
      </div>

      {/* FULL-WIDTH Monthly Calendar Grid (NO permanent right column!) */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
        <div className="grid grid-cols-7 border-b border-[#DCD4C9] bg-[#FAF8F5]">
          {WEEKDAY_MON_FIRST.map((dayName) => (
            <div
              key={dayName}
              className="py-2.5 text-center text-xs font-bold text-[#5C534A] border-r border-[#ECE5DC] last:border-r-0"
            >
              {dayName}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {calendarCells.map((cell) => {
            const { entry, source } = cell.resolved;
            const isToday = cell.dateStr === todayStr;
            const isVacation = source === 'vacation';
            const isOff = entry.isOffDay || entry.branch === 'Franco';
            const effectiveBranch = isVacation ? 'Vacaciones' : entry.branch || 'Franco';
            const color = isVacation
              ? '#059669'
              : getBranchColor(effectiveBranch, config.branchColors, configuredBranches);

            const matchesFilter =
              categoryFilter === 'all' ||
              effectiveBranch.toLowerCase() === categoryFilter.toLowerCase();
            const cellBranchObj = findConfiguredBranch(effectiveBranch, configuredBranches);
            const cellDt = new Date(`${cell.dateStr}T12:00:00`);
            const cellDayKey = isNaN(cellDt.getTime()) ? 'Lun' : WEEKDAY_KEYS[cellDt.getDay()];
            const cellMinutes =
              !isVacation && !isOff
                ? calcScheduleEntryMinutes(entry, cellBranchObj, legajo.dailyHours, cellDayKey)
                : 0;
            const hasSplit = Boolean(entry.secondStartTime && entry.secondEndTime);

            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() => handleDayClick(cell.dateStr, cell.inCurrentMonth)}
                className={`${
                  compact ? 'min-h-[82px]' : 'min-h-[102px]'
                } p-2 border-b border-r border-[#ECE5DC] text-left flex flex-col justify-between transition-colors cursor-pointer ${
                  cell.inCurrentMonth
                    ? 'bg-white hover:bg-[#FAF8F5]'
                    : 'bg-[#FAF8F5]/60 text-[#9C9289] hover:bg-[#FAF8F5]'
                } ${!matchesFilter ? 'opacity-25' : ''}`}
              >
                <div className="flex items-center justify-between w-full gap-1">
                  <span
                    className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full tabular-nums ${
                      isToday
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : cell.inCurrentMonth
                        ? 'text-[#18231C]'
                        : 'text-[#9C9289]'
                    }`}
                  >
                    {cell.dayNum}
                  </span>

                  <div className="flex items-center gap-1">
                    {!isVacation && !isOff && cellMinutes > 0 && (
                      <span className="text-[10px] font-mono font-bold text-[#5C534A] bg-[#FAF8F5] border border-[#ECE5DC] px-1 py-0.2 rounded-xs tabular-nums">
                        {formatHoursLabel(cellMinutes)}
                      </span>
                    )}
                    {source === 'override' && (
                      <span
                        className="w-2 h-2 rounded-full bg-[#B9522F]"
                        title="Horario modificado solo para esta fecha"
                      />
                    )}
                    {isVacation && <Palmtree className="w-3.5 h-3.5 text-emerald-700" />}
                  </div>
                </div>

                <div className="space-y-0.5 w-full min-w-0">
                  <div
                    className="text-[11px] font-semibold px-1.5 py-0.5 rounded-xs border truncate flex items-center gap-1.5"
                    style={{
                      backgroundColor: isVacation ? '#ECFDF5' : isOff ? '#F5F5F4' : `${color}12`,
                      borderColor: isVacation ? '#A7F3D0' : isOff ? '#E7E5E4' : `${color}40`,
                      color: isVacation ? '#065F46' : isOff ? '#57534E' : color,
                    }}
                    title={effectiveBranch}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{effectiveBranch}</span>
                  </div>

                  {!isVacation && !isOff && entry.startTime && (
                    <div className="text-[10px] font-mono text-[#5C534A] tabular-nums leading-tight pl-0.5">
                      <div className="truncate">
                        {entry.startTime}–{entry.endTime || ''}
                      </div>
                      {hasSplit && (
                        <div className="truncate text-[#6F6860]">
                          {entry.secondStartTime}–{entry.secondEndTime}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* === FLOATING MODAL: CLICKED DAY DETAIL / EDITOR === */}
      {activeDayModal && activeDayResolved && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setActiveDayModal(null)}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#18231C] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-bold text-sm capitalize">
                  {activeDayModal === todayStr
                    ? `Hoy · ${formatReadableDateEs(activeDayModal)}`
                    : formatReadableDateEs(activeDayModal)}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setActiveDayModal(null)}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Current status summary */}
              {activeDayResolved.source === 'vacation' ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xs space-y-1">
                  <div className="font-bold text-sm text-emerald-900 flex items-center gap-1.5">
                    <Palmtree className="w-4 h-4" />
                    <span>Vacaciones</span>
                  </div>
                  {activeDayResolved.vacationNote && (
                    <p className="text-emerald-800">{activeDayResolved.vacationNote}</p>
                  )}
                </div>
              ) : !editable ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#18231C]">
                      {activeDayResolved.entry.isOffDay ? 'Franco / Descanso' : activeDayResolved.entry.branch}
                    </span>
                    {!activeDayResolved.entry.isOffDay && (
                      <span className="font-mono font-bold text-xs text-[#18231C] tabular-nums text-right">
                        {formatScheduleEntryTimeRange(
                          activeDayResolved.entry,
                          findConfiguredBranch(activeDayResolved.entry.branch, configuredBranches),
                          activeDayWeekdayKey
                        )}{' '}
                        ({formatHoursLabel(
                          calcScheduleEntryMinutes(
                            activeDayResolved.entry,
                            findConfiguredBranch(activeDayResolved.entry.branch, configuredBranches),
                            legajo.dailyHours,
                            activeDayWeekdayKey
                          )
                        )})
                      </span>
                    )}
                  </div>
                  <p className="text-[#6F6860]">
                    {activeDayResolved.source === 'override'
                      ? 'Turno asignado especialmente para esta fecha.'
                      : 'Según tu horario semanal habitual.'}
                  </p>
                </div>
              ) : (
                /* Editable Mode: Simple, clear controls */
                <div className="space-y-4">
                  {/* Pick Branch as clean clickable buttons */}
                  <div>
                    <label className="block font-bold text-[#18231C] mb-1.5">Local o Franco</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[...branchNames, 'Franco'].map((b) => {
                        const active = editBranch === b;
                        const col = getBranchColor(b, config.branchColors, configuredBranches);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => selectBranchPreset(b)}
                            className={`px-3 py-2 rounded-xs border text-left text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#18231C] text-white border-[#18231C]'
                                : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: active ? '#FDB813' : col }}
                            />
                            <span className="truncate">{b}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Time pickers + split shift + branch shift shortcuts */}
                  {editBranch !== 'Franco' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-[#18231C] mb-1">
                            {editIsSplit ? '1er Turno · Ingreso' : 'Ingreso'}
                          </label>
                          <input
                            type="time"
                            value={editStart}
                            onChange={(e) => setEditStart(e.target.value)}
                            className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs font-mono tabular-nums outline-none focus:border-[#18231C]"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#18231C] mb-1">
                            {editIsSplit ? '1er Turno · Salida' : 'Salida'}
                          </label>
                          <input
                            type="time"
                            value={editEnd}
                            onChange={(e) => setEditEnd(e.target.value)}
                            className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs font-mono tabular-nums outline-none focus:border-[#18231C]"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs font-semibold text-[#18231C] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editIsSplit}
                          onChange={(e) => setEditIsSplit(e.target.checked)}
                          className="accent-[#18231C]"
                        />
                        <span>Horario cortado (agregar 2do turno)</span>
                      </label>

                      {editIsSplit && (
                        <div className="grid grid-cols-2 gap-3 p-2.5 bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs">
                          <div>
                            <label className="block font-bold text-[#18231C] mb-1">
                              2do Turno · Ingreso
                            </label>
                            <input
                              type="time"
                              value={editSecondStart}
                              onChange={(e) => setEditSecondStart(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums outline-none focus:border-[#18231C]"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-[#18231C] mb-1">
                              2do Turno · Salida
                            </label>
                            <input
                              type="time"
                              value={editSecondEnd}
                              onChange={(e) => setEditSecondEnd(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono tabular-nums outline-none focus:border-[#18231C]"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block font-semibold text-[#5C534A] mb-1">
                          Horas a computar para este día (opcional, vacío = automático)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="16"
                          value={editDayHoursOverride}
                          onChange={(e) => setEditDayHoursOverride(e.target.value)}
                          placeholder={
                            legajo.dailyHours ? `Ej: ${legajo.dailyHours}` : 'Automático según horario'
                          }
                          className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs font-mono tabular-nums outline-none focus:border-[#18231C]"
                        />
                      </div>

                      {selectedEditParsed && (
                        <div className="flex flex-wrap gap-1.5">
                          {selectedEditParsed.isSplitShift &&
                          selectedEditParsed.morningShift &&
                          selectedEditParsed.afternoonShift ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditStart(selectedEditParsed.morningShift!.start);
                                setEditEnd(selectedEditParsed.morningShift!.end);
                                setEditIsSplit(true);
                                setEditSecondStart(selectedEditParsed.afternoonShift!.start);
                                setEditSecondEnd(selectedEditParsed.afternoonShift!.end);
                              }}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-semibold text-[#18231C] cursor-pointer"
                            >
                              Cortado {selectedEditParsed.morningShift.start}-{selectedEditParsed.morningShift.end} y{' '}
                              {selectedEditParsed.afternoonShift.start}-{selectedEditParsed.afternoonShift.end} (
                              {formatHoursLabel(selectedEditParsed.effectiveWeekdayMinutes)})
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditStart(selectedEditParsed.fullShift.start);
                                setEditEnd(selectedEditParsed.fullShift.end);
                                setEditIsSplit(false);
                              }}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-semibold text-[#18231C] cursor-pointer"
                            >
                              Completo {selectedEditParsed.fullShift.start}-{selectedEditParsed.fullShift.end}
                            </button>
                          )}
                          {selectedEditParsed.morningShift && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditStart(selectedEditParsed.morningShift!.start);
                                setEditEnd(selectedEditParsed.morningShift!.end);
                                setEditIsSplit(false);
                              }}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-semibold text-[#18231C] cursor-pointer"
                            >
                              Mañana {selectedEditParsed.morningShift.start}-{selectedEditParsed.morningShift.end}
                            </button>
                          )}
                          {selectedEditParsed.afternoonShift && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditStart(selectedEditParsed.afternoonShift!.start);
                                setEditEnd(selectedEditParsed.afternoonShift!.end);
                                setEditIsSplit(false);
                              }}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-semibold text-[#18231C] cursor-pointer"
                            >
                              Tarde {selectedEditParsed.afternoonShift.start}-{selectedEditParsed.afternoonShift.end}
                            </button>
                          )}
                          {selectedEditParsed.saturdayShift && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditStart(selectedEditParsed.saturdayShift!.start);
                                setEditEnd(selectedEditParsed.saturdayShift!.end);
                                setEditIsSplit(false);
                              }}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-semibold text-[#18231C] cursor-pointer"
                            >
                              Sáb {selectedEditParsed.saturdayShift.start}-{selectedEditParsed.saturdayShift.end}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Clean Save Buttons */}
                  <div className="pt-3 border-t border-[#ECE5DC] space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        applyShiftToDate(activeDayModal);
                        setActiveDayModal(null);
                      }}
                      className="w-full py-2.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>Guardar solo para este día</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        applyShiftToWeekday(activeDayWeekdayKey);
                        setActiveDayModal(null);
                      }}
                      className="w-full py-2 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-semibold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CalendarIcon className="w-3.5 h-3.5" />
                      <span>Aplicar a todos los {WEEKDAY_FULL_ES[activeDayWeekdayKey]}</span>
                    </button>

                    {activeDayResolved.source === 'override' && (
                      <button
                        type="button"
                        onClick={() => {
                          clearOverrideForDate(activeDayModal);
                          setActiveDayModal(null);
                        }}
                        className="w-full py-1.5 text-[#B9522F] hover:underline text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        <span>Volver al horario habitual</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === FLOATING MODAL: SEMANA HABITUAL (ADMIN) === */}
      {editable && showWeeklyModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setShowWeeklyModal(false)}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#18231C] text-white flex items-center justify-between gap-2">
              <h4 className="font-bold text-sm flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#FDB813]" />
                <span>Semana habitual de {legajo.fullName || legajo.name || 'Colaborador'}</span>
              </h4>
              <button
                type="button"
                onClick={() => setShowWeeklyModal(false)}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* 1-click fill whole week from a branch */}
              <div className="bg-[#FAF8F5] p-3 rounded-xs border border-[#ECE5DC] space-y-2">
                <span className="font-bold text-[#18231C] flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-[#B9522F]" />
                  <span>Sincronizar semana completa según horario de Sucursales:</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {configuredBranches.map((bObj) => {
                    const parsedB = parseBranchOpeningHours(bObj);
                    return (
                      <button
                        key={bObj.name}
                        type="button"
                        onClick={() => handleApplyBranchScheduleToWeek(bObj.name)}
                        className="px-2.5 py-1.5 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C] cursor-pointer"
                      >
                        {bObj.name} ({formatHoursLabel(parsedB.effectiveWeekdayMinutes)})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean 7-day inline editable rows */}
              <div className="divide-y divide-[#ECE5DC] border border-[#DCD4C9] rounded-xs overflow-hidden">
                {WEEKDAY_MON_FIRST.map((dayKey) => {
                  const weeklyEntry = legajo.weeklySchedule?.[dayKey];
                  const defaultBranch = resolveConfiguredBranchName(
                    legajo.assignedBranch,
                    configuredBranches,
                    true
                  );
                  const isDefaultWork = (
                    legajo.workDays || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
                  ).includes(dayKey);
                  const resolvedBranch = weeklyEntry
                    ? resolveConfiguredBranchName(weeklyEntry.branch, configuredBranches, true)
                    : isDefaultWork
                    ? defaultBranch
                    : 'Franco';
                  const rowBranchObj = findConfiguredBranch(resolvedBranch, configuredBranches);
                  const normalizedRow = normalizeScheduleEntryWithBranch(
                    {
                      branch: resolvedBranch,
                      startTime: weeklyEntry?.startTime || legajo.scheduledStart || '08:30',
                      endTime: weeklyEntry?.endTime || legajo.scheduledEnd || '17:30',
                      secondStartTime: weeklyEntry?.secondStartTime || legajo.scheduledSecondStart,
                      secondEndTime: weeklyEntry?.secondEndTime || legajo.scheduledSecondEnd,
                      isOffDay: resolvedBranch === 'Franco' || weeklyEntry?.isOffDay,
                    },
                    rowBranchObj,
                    dayKey
                  );
                  const resolvedStart = normalizedRow.startTime || '08:30';
                  const resolvedEnd = normalizedRow.endTime || '17:30';
                  const resolvedSecondStart = normalizedRow.secondStartTime || '';
                  const resolvedSecondEnd = normalizedRow.secondEndTime || '';
                  const rowHasSplit = Boolean(resolvedSecondStart && resolvedSecondEnd);
                  const isOff = resolvedBranch === 'Franco' || weeklyEntry?.isOffDay;
                  const rowMins = isOff
                    ? 0
                    : calcScheduleEntryMinutes(normalizedRow, rowBranchObj, legajo.dailyHours, dayKey);

                  return (
                    <div
                      key={dayKey}
                      className="px-3 py-2.5 bg-white space-y-1.5"
                    >
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                        <div className="w-24 shrink-0">
                          <span className="font-bold text-[#18231C] block">{WEEKDAY_FULL_ES[dayKey]}</span>
                          {!isOff && rowMins > 0 && (
                            <span className="text-[10px] font-mono text-[#6F6860]">
                              {formatHoursLabel(rowMins)}
                            </span>
                          )}
                        </div>

                        <select
                          value={isOff ? 'Franco' : resolvedBranch}
                          onChange={(e) => {
                            const nextB = e.target.value;
                            const bObj = findConfiguredBranch(nextB, configuredBranches);
                            const parsed = bObj ? parseBranchOpeningHours(bObj) : null;
                            if (dayKey === 'Sáb' && parsed?.saturdayShift) {
                              applyShiftToWeekday(
                                dayKey,
                                nextB,
                                parsed.saturdayShift.start,
                                parsed.saturdayShift.end,
                                false,
                                '',
                                '',
                                undefined
                              );
                            } else if (parsed?.isSplitShift && parsed.morningShift && parsed.afternoonShift) {
                              applyShiftToWeekday(
                                dayKey,
                                nextB,
                                parsed.morningShift.start,
                                parsed.morningShift.end,
                                true,
                                parsed.afternoonShift.start,
                                parsed.afternoonShift.end,
                                undefined
                              );
                            } else {
                              applyShiftToWeekday(
                                dayKey,
                                nextB,
                                parsed ? parsed.fullShift.start : resolvedStart,
                                parsed ? parsed.fullShift.end : resolvedEnd,
                                false,
                                '',
                                '',
                                undefined
                              );
                            }
                          }}
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] cursor-pointer outline-none"
                        >
                          {branchNames.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                          <option value="Franco">Franco</option>
                        </select>

                        {!isOff ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="time"
                              value={resolvedStart}
                              onChange={(e) =>
                                applyShiftToWeekday(
                                  dayKey,
                                  resolvedBranch,
                                  e.target.value,
                                  resolvedEnd,
                                  rowHasSplit,
                                  resolvedSecondStart,
                                  resolvedSecondEnd,
                                  undefined
                                )
                              }
                              className="px-1.5 py-1 border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums"
                            />
                            <span className="text-[#8C827A]">–</span>
                            <input
                              type="time"
                              value={resolvedEnd}
                              onChange={(e) =>
                                applyShiftToWeekday(
                                  dayKey,
                                  resolvedBranch,
                                  resolvedStart,
                                  e.target.value,
                                  rowHasSplit,
                                  resolvedSecondStart,
                                  resolvedSecondEnd,
                                  undefined
                                )
                              }
                              className="px-1.5 py-1 border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums"
                            />
                          </div>
                        ) : (
                          <span className="text-[#8C827A] font-mono w-[144px] text-center shrink-0">
                            Descanso
                          </span>
                        )}
                      </div>

                      {!isOff && (
                        <div className="flex items-center justify-end gap-2 pl-24 text-[11px]">
                          <label className="inline-flex items-center gap-1 text-[#5C534A] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={rowHasSplit}
                              onChange={(e) =>
                                applyShiftToWeekday(
                                  dayKey,
                                  resolvedBranch,
                                  resolvedStart,
                                  resolvedEnd,
                                  e.target.checked,
                                  resolvedSecondStart || '16:30',
                                  resolvedSecondEnd || '20:30',
                                  undefined
                                )
                              }
                              className="accent-[#18231C]"
                            />
                            <span>2do turno</span>
                          </label>
                          {rowHasSplit && (
                            <div className="flex items-center gap-1">
                              <input
                                type="time"
                                value={resolvedSecondStart}
                                onChange={(e) =>
                                  applyShiftToWeekday(
                                    dayKey,
                                    resolvedBranch,
                                    resolvedStart,
                                    resolvedEnd,
                                    true,
                                    e.target.value,
                                    resolvedSecondEnd,
                                    undefined
                                  )
                                }
                                className="px-1.5 py-0.5 border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums"
                              />
                              <span className="text-[#8C827A]">–</span>
                              <input
                                type="time"
                                value={resolvedSecondEnd}
                                onChange={(e) =>
                                  applyShiftToWeekday(
                                    dayKey,
                                    resolvedBranch,
                                    resolvedStart,
                                    resolvedEnd,
                                    true,
                                    resolvedSecondStart,
                                    e.target.value,
                                    undefined
                                  )
                                }
                                className="px-1.5 py-0.5 border border-[#DCD4C9] rounded-xs font-mono text-[11px] tabular-nums"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowWeeklyModal(false)}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold rounded-xs cursor-pointer"
                >
                  Listo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
