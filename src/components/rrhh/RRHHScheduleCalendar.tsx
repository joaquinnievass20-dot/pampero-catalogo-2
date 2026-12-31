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
  entryMatchesBranchSchedule,
  findConfiguredBranch,
  formatHoursLabel,
  formatScheduleEntryTimeRange,
  getBranchScheduleEntryForDay,
  getConfiguredBranchList,
  normalizeScheduleEntryWithBranch,
  parseBranchOpeningHours,
  resolveConfiguredBranchName,
} from '../../utils/rrhhBranches';
import {
  applyScheduleEntryToDates,
  buildFrancoScheduleEntry,
  DEFAULT_HALF_DAY_FRANCO_HOURS,
  formatFrancoBadgeLabel,
  getWeekDatesFromCells,
  resolveEffectiveFrancoHours,
} from '../../utils/rrhhScheduleHelpers';
import {
  deleteLegajoSchedulePeriod,
  findMatchingSchedulePeriod,
  getMonthDateBounds,
  getPreviousPeriodScheduleForCopy,
  removeDateFromVacations,
  ResolvedDayScheduleResult,
  resolvePeriodAwareDaySchedule,
  upsertLegajoSchedulePeriod,
} from '../../utils/rrhhClockEvaluator';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eraser,
  Paintbrush,
  Palmtree,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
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
  if (norm === 'sin horario') return '#9C9289';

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
): ResolvedDayScheduleResult {
  return resolvePeriodAwareDaySchedule(legajo, dateStr, branches);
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
  viewedMonthDate?: Date;
  onViewedMonthChange?: (nextDate: Date) => void;
}

export const RRHHScheduleCalendar: React.FC<RRHHScheduleCalendarProps> = ({
  legajo,
  config,
  branches = [],
  editable = false,
  onUpdateLegajo,
  compact = false,
  externalBranchFilter,
  viewedMonthDate,
  onViewedMonthChange,
}) => {
  const now = new Date();
  const [year, setYear] = useState<number>(
    viewedMonthDate ? viewedMonthDate.getFullYear() : now.getFullYear()
  );
  const [month, setMonth] = useState<number>(
    viewedMonthDate ? viewedMonthDate.getMonth() : now.getMonth()
  );

  useEffect(() => {
    if (!viewedMonthDate) return;
    const targetY = viewedMonthDate.getFullYear();
    const targetM = viewedMonthDate.getMonth();
    if (targetY !== year) setYear(targetY);
    if (targetM !== month) setMonth(targetM);
  }, [viewedMonthDate, year, month]);

  const setViewedYearMonth = (nextY: number, nextM: number) => {
    setYear(nextY);
    setMonth(nextM);
    onViewedMonthChange?.(new Date(nextY, nextM, 1));
  };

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

  // Modal & Multi-day / Weekly Grouping state (NO permanent right column!)
  const [activeDayModal, setActiveDayModal] = useState<string | null>(null);
  const [showWeeklyModal, setShowWeeklyModal] = useState<boolean>(false);
  const [quickPaintMode, setQuickPaintMode] = useState<boolean>(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [groupApplyNotice, setGroupApplyNotice] = useState<string | null>(null);

  // Período de vigencia activo para edición de horarios (por mes o rango personalizado, NO retroactivo)
  const viewedMonthBounds = useMemo(() => getMonthDateBounds(year, month), [year, month]);
  const [periodMode, setPeriodMode] = useState<'month' | 'custom'>('month');
  const [customPeriodStart, setCustomPeriodStart] = useState<string>(viewedMonthBounds.startDate);
  const [customPeriodEnd, setCustomPeriodEnd] = useState<string>(viewedMonthBounds.endDate);

  // Al cambiar de mes en el calendario, volver automáticamente a modo "Mes" para no escribir por error en un período viejo
  useEffect(() => {
    setPeriodMode('month');
    setCustomPeriodStart(viewedMonthBounds.startDate);
    setCustomPeriodEnd(viewedMonthBounds.endDate);
  }, [viewedMonthBounds.startDate, viewedMonthBounds.endDate]);

  const activePeriodStart = periodMode === 'month' ? viewedMonthBounds.startDate : customPeriodStart;
  const activePeriodEnd = periodMode === 'month' ? viewedMonthBounds.endDate : customPeriodEnd;
  const activePeriodLabel =
    periodMode === 'month'
      ? viewedMonthBounds.label
      : `${activePeriodStart} a ${activePeriodEnd}`;

  const matchedActivePeriod = useMemo(
    () => findMatchingSchedulePeriod(legajo, activePeriodStart),
    [legajo, activePeriodStart]
  );

  // Selected shift / franco controls (shared by Day Modal and Weekly/Multi-day Group Strip)
  const [editBranch, setEditBranch] = useState<string>(initialBrushBranch);
  const [editStart, setEditStart] = useState<string>(legajo.scheduledStart || '08:30');
  const [editEnd, setEditEnd] = useState<string>(legajo.scheduledEnd || '17:30');
  const [editIsSplit, setEditIsSplit] = useState<boolean>(
    Boolean(legajo.scheduledSecondStart && legajo.scheduledSecondEnd)
  );
  const [editSecondStart, setEditSecondStart] = useState<string>(legajo.scheduledSecondStart || '16:30');
  const [editSecondEnd, setEditSecondEnd] = useState<string>(legajo.scheduledSecondEnd || '20:30');
  const [editDayHoursOverride, setEditDayHoursOverride] = useState<string>('');
  const [editFrancoMode, setEditFrancoMode] = useState<'none' | 'manana' | 'tarde' | 'custom' | 'completo'>('none');
  const [editFrancoHours, setEditFrancoHours] = useState<string>(
    String(legajo.francoHours && legajo.francoHours > 0 ? legajo.francoHours : DEFAULT_HALF_DAY_FRANCO_HOURS)
  );
  const [dailyHoursInput, setDailyHoursInput] = useState<string>(
    legajo.dailyHours && legajo.dailyHours > 0 ? String(legajo.dailyHours) : ''
  );
  const [francoHoursInput, setFrancoHoursInput] = useState<string>(
    String(legajo.francoHours && legajo.francoHours > 0 ? legajo.francoHours : DEFAULT_HALF_DAY_FRANCO_HOURS)
  );

  useEffect(() => {
    const resolved = resolveConfiguredBranchName(legajo.assignedBranch, configuredBranches, false);
    const bName = branchNames.includes(resolved) ? resolved : branchNames[0] || 'Pampero Maipú';
    const bObj = findConfiguredBranch(bName, configuredBranches);
    const hasExplicitLegajoTimes = Boolean(legajo.scheduledStart && legajo.scheduledEnd);
    const rawCandidate: RRHHScheduleEntry = {
      branch: bName,
      startTime: legajo.scheduledStart || '08:30',
      endTime: legajo.scheduledEnd || '17:30',
      secondStartTime: legajo.scheduledSecondStart,
      secondEndTime: legajo.scheduledSecondEnd,
    };
    const isCustomLegajo =
      hasExplicitLegajoTimes && !entryMatchesBranchSchedule(rawCandidate, bObj, 'Lun');
    const norm = normalizeScheduleEntryWithBranch(
      { ...rawCandidate, isCustom: isCustomLegajo },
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
    const defaultFranco =
      legajo.francoHours && legajo.francoHours > 0 ? legajo.francoHours : DEFAULT_HALF_DAY_FRANCO_HOURS;
    setFrancoHoursInput(String(defaultFranco));
    setEditFrancoHours(String(defaultFranco));
    setEditFrancoMode('none');
    setSelectedDates([]);
    setGroupApplyNotice(null);
  }, [
    legajo.id,
    legajo.assignedBranch,
    legajo.scheduledStart,
    legajo.scheduledEnd,
    legajo.scheduledSecondStart,
    legajo.scheduledSecondEnd,
    legajo.dailyHours,
    legajo.francoHours,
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
    let totalFrancoHours = 0;
    let overridesCount = 0;
    let unscheduledDays = 0;

    calendarCells.forEach((cell) => {
      if (!cell.inCurrentMonth) return;
      totalDaysInMonth += 1;
      if (cell.resolved.source === 'unscheduled') {
        unscheduledDays += 1;
        counts['Sin horario'] = (counts['Sin horario'] || 0) + 1;
        return;
      }
      if (cell.resolved.source === 'override') overridesCount += 1;
      const b = cell.resolved.source === 'vacation' ? 'Vacaciones' : cell.resolved.entry.branch || 'Franco';
      counts[b] = (counts[b] || 0) + 1;
      if (cell.resolved.entry.isHalfDayOff && !cell.resolved.entry.isOffDay) {
        totalFrancoHours += resolveEffectiveFrancoHours(cell.resolved.entry, legajo);
      } else if (
        cell.resolved.source !== 'vacation' &&
        (cell.resolved.entry.isOffDay || cell.resolved.entry.branch === 'Franco')
      ) {
        const dt = new Date(`${cell.dateStr}T12:00:00`);
        // Los domingos no son jornada laboral: solo sumamos horas de franco si es día hábil (Lun–Sáb)
        if (!isNaN(dt.getTime()) && dt.getDay() !== 0) {
          totalFrancoHours += resolveEffectiveFrancoHours(cell.resolved.entry, legajo);
        }
      }
      if (!cell.resolved.entry.isOffDay && cell.resolved.source !== 'vacation') {
        const bObj = findConfiguredBranch(cell.resolved.entry.branch, configuredBranches);
        const dt = new Date(`${cell.dateStr}T12:00:00`);
        const dKey = isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
        totalMinutes += calcScheduleEntryMinutes(
          cell.resolved.entry,
          bObj,
          cell.resolved.entry.isCustom ? undefined : legajo.dailyHours,
          dKey
        );
      }
    });

    return {
      counts,
      totalDaysInMonth,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      totalFrancoHours: Math.round(totalFrancoHours * 10) / 10,
      overridesCount,
      unscheduledDays,
    };
  }, [calendarCells, configuredBranches, legajo]);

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
      setViewedYearMonth(year - 1, 11);
    } else {
      setViewedYearMonth(year, month - 1);
    }
  };

  const handleNextMonth = () => {
    if (month === 11) {
      setViewedYearMonth(year + 1, 0);
    } else {
      setViewedYearMonth(year, month + 1);
    }
  };

  const handleGoToday = () => {
    setViewedYearMonth(now.getFullYear(), now.getMonth());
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
    dateStr?: string,
    francoModeVal: 'none' | 'manana' | 'tarde' | 'custom' | 'completo' = editFrancoMode,
    francoHoursVal: number = Number(String(editFrancoHours || '').replace(',', '.')) ||
      legajo.francoHours ||
      DEFAULT_HALF_DAY_FRANCO_HOURS
  ): RRHHScheduleEntry => {
    if (branchVal === 'Franco' || francoModeVal === 'completo') {
      return buildFrancoScheduleEntry({
        branchName: branchVal === 'Franco' ? initialBrushBranch : branchVal,
        branches: configuredBranches,
        period: 'completo',
        francoHours: francoHoursVal,
        dateStr,
      });
    }
    if (francoModeVal === 'manana' || francoModeVal === 'tarde' || francoModeVal === 'custom') {
      return buildFrancoScheduleEntry({
        branchName: branchVal,
        branches: configuredBranches,
        period: francoModeVal,
        francoHours: francoHoursVal,
        baseStart: startVal,
        baseEnd: endVal,
        baseSecondStart: secondStartVal,
        baseSecondEnd: secondEndVal,
        baseDailyHours: dailyHoursVal || legajo.dailyHours,
        dateStr,
      });
    }
    const candidate: RRHHScheduleEntry = {
      ...(dateStr ? { date: dateStr } : {}),
      branch: branchVal,
      startTime: startVal || '08:30',
      endTime: endVal || '17:30',
      ...(isSplitVal && secondStartVal && secondEndVal
        ? { secondStartTime: secondStartVal, secondEndTime: secondEndVal }
        : {}),
      ...(dailyHoursVal && dailyHoursVal > 0 ? { dailyHours: dailyHoursVal } : {}),
      isOffDay: false,
      isHalfDayOff: false,
    };
    const branchObj = findConfiguredBranch(branchVal, configuredBranches);
    const dayKeyForCheck = dateStr
      ? (() => {
          const dt = new Date(`${dateStr}T12:00:00`);
          return isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
        })()
      : 'Lun';
    const matchesBranch = branchObj
      ? entryMatchesBranchSchedule(candidate, branchObj, dayKeyForCheck)
      : false;
    return {
      ...candidate,
      isCustom: !matchesBranch,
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

  const buildCurrentPeriodBaseWeekly = (): Record<string, RRHHScheduleEntry> => {
    if (matchedActivePeriod?.weeklySchedule && Object.keys(matchedActivePeriod.weeklySchedule).length > 0) {
      return { ...matchedActivePeriod.weeklySchedule };
    }
    const base: Record<string, RRHHScheduleEntry> = {};
    const defaultB = resolveConfiguredBranchName(legajo.assignedBranch, configuredBranches, true);
    const defaultBObj = findConfiguredBranch(defaultB, configuredBranches);
    const existingWeekly = legajo.weeklySchedule || {};
    WEEKDAY_MON_FIRST.forEach((d) => {
      if (existingWeekly[d]) {
        base[d] = { ...existingWeekly[d] };
      } else {
        const isWork = (legajo.workDays || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']).includes(d);
        if (!isWork) {
          base[d] = { branch: 'Franco', isOffDay: true };
        } else {
          const fromB = defaultBObj ? getBranchScheduleEntryForDay(defaultBObj, d) : null;
          base[d] = fromB || {
            branch: defaultB,
            startTime: legajo.scheduledStart || '08:30',
            endTime: legajo.scheduledEnd || '17:30',
            ...(legajo.scheduledSecondStart && legajo.scheduledSecondEnd
              ? {
                  secondStartTime: legajo.scheduledSecondStart,
                  secondEndTime: legajo.scheduledSecondEnd,
                }
              : {}),
            isOffDay: false,
          };
        }
      }
    });
    return base;
  };

  const applyShiftToWeekday = (
    dayKey: string,
    branchVal = editBranch,
    startVal = editStart,
    endVal = editEnd,
    isSplitVal = editIsSplit,
    secondStartVal = editSecondStart,
    secondEndVal = editSecondEnd,
    dailyHoursVal = Number(editDayHoursOverride) > 0 ? Number(editDayHoursOverride) : undefined,
    options?: {
      targetBounds?: { startDate: string; endDate: string; label: string };
      francoMode?: 'none' | 'manana' | 'tarde' | 'custom' | 'completo';
    }
  ) => {
    if (!editable || !onUpdateLegajo) return;
    const effStart = options?.targetBounds?.startDate || activePeriodStart;
    const effEnd = options?.targetBounds?.endDate || activePeriodEnd;
    const effLabel = options?.targetBounds?.label || activePeriodLabel;
    const targetPeriodForBase = findMatchingSchedulePeriod(legajo, effStart);
    const currentWeekly =
      targetPeriodForBase?.weeklySchedule && Object.keys(targetPeriodForBase.weeklySchedule).length > 0
        ? { ...targetPeriodForBase.weeklySchedule }
        : buildCurrentPeriodBaseWeekly();
    const builtEntry = buildEditedEntry(
      branchVal,
      startVal,
      endVal,
      isSplitVal,
      secondStartVal,
      secondEndVal,
      dailyHoursVal,
      undefined,
      options?.francoMode ?? editFrancoMode
    );
    let computedIsCustom = true;
    if (builtEntry.isOffDay || builtEntry.branch === 'Franco') {
      const assignedBranchObj = findConfiguredBranch(legajo.assignedBranch, configuredBranches);
      const branchDay = assignedBranchObj
        ? getBranchScheduleEntryForDay(assignedBranchObj, dayKey)
        : null;
      computedIsCustom = branchDay ? !branchDay.isOffDay : dayKey !== 'Dom';
    } else if (builtEntry.isHalfDayOff) {
      computedIsCustom = true;
    } else {
      const entryBranchObj = findConfiguredBranch(builtEntry.branch, configuredBranches);
      computedIsCustom = entryBranchObj
        ? !entryMatchesBranchSchedule(builtEntry, entryBranchObj, dayKey)
        : true;
    }

    currentWeekly[dayKey] = {
      ...builtEntry,
      isCustom: computedIsCustom,
    };

    const updated = upsertLegajoSchedulePeriod(legajo, {
      startDate: effStart,
      endDate: effEnd,
      label: effLabel,
      weeklySchedule: currentWeekly,
      assignedBranch: legajo.assignedBranch,
      dailyHours: legajo.dailyHours,
      francoHours: legajo.francoHours,
      clearDateOverrides: { weekdayKey: dayKey },
    });
    onUpdateLegajo(updated);
  };

  const handleApplyBranchScheduleToWeek = (branchName: string) => {
    if (!editable || !onUpdateLegajo) return;
    const bObj = findConfiguredBranch(branchName, configuredBranches);
    if (!bObj) return;
    const built = buildWeeklyScheduleFromBranch(bObj, 'full');
    const updated = upsertLegajoSchedulePeriod(legajo, {
      startDate: activePeriodStart,
      endDate: activePeriodEnd,
      label: activePeriodLabel,
      weeklySchedule: built.weeklySchedule,
      assignedBranch: bObj.name,
      dailyHours: built.dailyHours,
      francoHours: legajo.francoHours,
      clearDateOverrides: true,
    });
    onUpdateLegajo(updated);
    setEditBranch(bObj.name);
    setEditStart(built.scheduledStart);
    setEditEnd(built.scheduledEnd);
    setEditIsSplit(Boolean(built.scheduledSecondStart && built.scheduledSecondEnd));
    if (built.scheduledSecondStart) setEditSecondStart(built.scheduledSecondStart);
    if (built.scheduledSecondEnd) setEditSecondEnd(built.scheduledSecondEnd);
  };

  const handleCopyPreviousMonthPeriod = () => {
    if (!editable || !onUpdateLegajo) return;
    const prevSource = getPreviousPeriodScheduleForCopy(legajo, activePeriodStart);
    if (!prevSource || Object.keys(prevSource.weeklySchedule).length === 0) return;
    const updated = upsertLegajoSchedulePeriod(legajo, {
      startDate: activePeriodStart,
      endDate: activePeriodEnd,
      label: activePeriodLabel,
      weeklySchedule: { ...prevSource.weeklySchedule },
      assignedBranch: prevSource.assignedBranch || legajo.assignedBranch,
      dailyHours: prevSource.dailyHours ?? legajo.dailyHours,
      francoHours: prevSource.francoHours ?? legajo.francoHours,
      clearDateOverrides: true,
    });
    onUpdateLegajo(updated);
  };

  const handleDeleteSchedulePeriod = (periodId: string) => {
    if (!editable || !onUpdateLegajo) return;
    onUpdateLegajo(deleteLegajoSchedulePeriod(legajo, periodId));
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

  const handleCommitFrancoHours = (rawVal: string) => {
    if (!editable || !onUpdateLegajo) return;
    const parsed = Number(String(rawVal || '').replace(',', '.'));
    const nextFrancoHours =
      Number.isFinite(parsed) && parsed > 0
        ? Math.min(12, Math.round(parsed * 10) / 10)
        : DEFAULT_HALF_DAY_FRANCO_HOURS;
    setFrancoHoursInput(String(nextFrancoHours));
    setEditFrancoHours(String(nextFrancoHours));
    if (nextFrancoHours === legajo.francoHours) return;
    onUpdateLegajo({
      ...legajo,
      francoHours: nextFrancoHours,
    });
  };

  const toggleSelectedDate = (dateStr: string) => {
    setSelectedDates((prev) =>
      prev.includes(dateStr) ? prev.filter((d) => d !== dateStr) : [...prev, dateStr]
    );
  };

  const toggleWeekSelection = (weekIndex: number) => {
    const weekDates = getWeekDatesFromCells(calendarCells, weekIndex, false);
    if (weekDates.length === 0) return;
    setSelectedDates((prev) => {
      const allSelected = weekDates.every((d) => prev.includes(d));
      if (allSelected) {
        return prev.filter((d) => !weekDates.includes(d));
      }
      const next = new Set(prev);
      weekDates.forEach((d) => next.add(d));
      return Array.from(next);
    });
  };

  const handleApplyToSelectedDates = () => {
    if (!editable || !onUpdateLegajo || selectedDates.length === 0) return;
    const parsedDailyOverride =
      Number(editDayHoursOverride) > 0 ? Number(editDayHoursOverride) : undefined;
    const blockedVacationDates: string[] = [];
    const editableSelectedDates: string[] = [];
    selectedDates.forEach((dStr) => {
      const res = resolveDayScheduleEntry(legajo, dStr, configuredBranches);
      if (res.source === 'vacation') {
        blockedVacationDates.push(dStr);
      } else {
        editableSelectedDates.push(dStr);
      }
    });

    if (editableSelectedDates.length > 0) {
      let updated: RRHHEmployeeRecord = legajo;
      editableSelectedDates.forEach((dStr) => {
        const entryForDate = buildEditedEntry(
          editBranch,
          editStart,
          editEnd,
          editIsSplit,
          editSecondStart,
          editSecondEnd,
          parsedDailyOverride,
          dStr
        );
        updated = applyScheduleEntryToDates(updated, [dStr], entryForDate);
      });
      onUpdateLegajo(updated);
    }

    if (blockedVacationDates.length > 0) {
      setGroupApplyNotice(
        `${blockedVacationDates.length} día${blockedVacationDates.length === 1 ? '' : 's'} (${blockedVacationDates
          .slice(0, 4)
          .join(', ')}${blockedVacationDates.length > 4 ? '…' : ''}) tienen vacaciones cargadas y no se pueden pisar hasta quitar/recortar las vacaciones haciendo clic en ese día.`
      );
    } else {
      setGroupApplyNotice(null);
    }
    setSelectedDates([]);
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
    if (editable && quickPaintMode) {
      toggleSelectedDate(dateStr);
      return;
    }

    if (!inCurrentMonth) {
      const dt = new Date(`${dateStr}T12:00:00`);
      if (!isNaN(dt.getTime())) {
        setViewedYearMonth(dt.getFullYear(), dt.getMonth());
      }
    }

    // Open clean day modal prefilled with that day's current branch/hours/franco
    const resolved = resolveDayScheduleEntry(legajo, dateStr, configuredBranches);
    if (resolved.source === 'unscheduled') {
      const bObj = findConfiguredBranch(initialBrushBranch, configuredBranches);
      const dt = new Date(`${dateStr}T12:00:00`);
      const dKey = isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS[dt.getDay()];
      const branchDay = bObj ? getBranchScheduleEntryForDay(bObj, dKey) : null;
      setEditBranch(initialBrushBranch);
      setEditStart(branchDay?.startTime || legajo.scheduledStart || '08:30');
      setEditEnd(branchDay?.endTime || legajo.scheduledEnd || '17:30');
      setEditIsSplit(Boolean(branchDay?.secondStartTime && branchDay?.secondEndTime));
      setEditSecondStart(branchDay?.secondStartTime || '16:30');
      setEditSecondEnd(branchDay?.secondEndTime || '20:30');
      setEditDayHoursOverride('');
      setEditFrancoMode('none');
      setEditFrancoHours(String(resolveEffectiveFrancoHours(undefined, legajo)));
    } else if (resolved.source !== 'vacation') {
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
      if (resolved.entry.isOffDay) {
        setEditFrancoMode('completo');
      } else if (resolved.entry.isHalfDayOff) {
        setEditFrancoMode(resolved.entry.francoPeriod || 'tarde');
      } else {
        setEditFrancoMode('none');
      }
      setEditFrancoHours(String(resolveEffectiveFrancoHours(resolved.entry, legajo)));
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
            <>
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

              <label
                title="Cantidad de horas de franco asignadas para este colaborador (los francos semanales son medios días porque no se trabajan domingos)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-300 rounded-xs text-xs text-amber-950"
              >
                <span className="font-semibold whitespace-nowrap">Horas de franco:</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="12"
                  value={francoHoursInput}
                  onChange={(e) => setFrancoHoursInput(e.target.value)}
                  onBlur={(e) => handleCommitFrancoHours(e.target.value)}
                  placeholder="4"
                  aria-label="Horas de franco del colaborador"
                  className="w-14 px-1.5 py-0.5 bg-white border border-amber-300 rounded-xs font-mono font-bold text-[#18231C] text-center outline-none focus:border-amber-700"
                />
                <span className="font-mono text-[11px]">hs</span>
              </label>
            </>
          ) : (
            <>
              {legajo.dailyHours && legajo.dailyHours > 0 && (
                <span className="text-xs font-mono font-semibold text-[#5C534A] px-2">
                  Jornada: <strong className="text-[#18231C]">{legajo.dailyHours} hs/día</strong>
                </span>
              )}
              <span className="text-xs font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xs px-2 py-0.5">
                Franco: <strong>{resolveEffectiveFrancoHours(undefined, legajo)} hs</strong>
              </span>
            </>
          )}

          <span className="text-xs font-mono font-semibold text-[#5C534A] tabular-nums px-2">
            Total mes: <strong className="text-[#18231C]">{monthStats.totalHours} hs</strong>
            {monthStats.totalFrancoHours > 0 && (
              <span className="ml-2 text-amber-800">
                · Francos: <strong>{monthStats.totalFrancoHours} hs</strong>
              </span>
            )}
          </span>

          {editable && (
            <>
              <button
                type="button"
                onClick={() => {
                  setPeriodMode('month');
                  setShowWeeklyModal(true);
                }}
                className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>Horarios de {MONTH_NAMES[month]} / Período</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickPaintMode((v) => {
                    const next = !v;
                    if (!next) setSelectedDates([]);
                    return next;
                  });
                }}
                className={`px-3 py-1.5 rounded-xs border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  quickPaintMode
                    ? 'bg-[#18231C] border-[#18231C] text-[#FDB813]'
                    : 'bg-white border-[#DCD4C9] text-[#18231C] hover:bg-[#FAF8F5]'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>
                  {quickPaintMode ? 'Salir de agrupar días' : 'Agrupar días / Semana'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Multi-Day & Weekly Grouping Strip */}
      {editable && quickPaintMode && (
        <div
          data-testid="rrhh-group-days-bar"
          className="bg-[#FAF8F5] px-4 py-3.5 rounded-xs border-2 border-[#18231C] space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[#18231C]">
                1) Marcá los días o semanas en el calendario ({selectedDates.length} seleccionados):
              </span>
              <button
                type="button"
                onClick={() => {
                  const monFri = calendarCells
                    .filter((c) => {
                      if (!c.inCurrentMonth) return false;
                      const d = new Date(`${c.dateStr}T12:00:00`).getDay();
                      return d >= 1 && d <= 5;
                    })
                    .map((c) => c.dateStr);
                  setSelectedDates(monFri);
                }}
                className="px-2 py-1 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] cursor-pointer"
              >
                Todos Lun–Vie
              </button>
              <button
                type="button"
                onClick={() => {
                  const sats = calendarCells
                    .filter((c) => {
                      if (!c.inCurrentMonth) return false;
                      return new Date(`${c.dateStr}T12:00:00`).getDay() === 6;
                    })
                    .map((c) => c.dateStr);
                  setSelectedDates(sats);
                }}
                className="px-2 py-1 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] cursor-pointer"
              >
                Todos Sábados
              </button>
              {selectedDates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDates([])}
                  className="px-2 py-1 bg-white hover:bg-red-50 border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-red-700 cursor-pointer"
                >
                  Limpiar selección
                </button>
              )}
            </div>
            <span className="text-[11px] text-[#6F6860]">
              Tip: usá los botones <strong>Sem 1..5</strong> a la izquierda para elegir una semana entera (Lun–Sáb).
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#DCD4C9]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[#18231C]">2) Asignar:</span>
              <select
                aria-label="Sucursal para grupo de días"
                value={editBranch}
                onChange={(e) => {
                  selectBranchPreset(e.target.value);
                  if (e.target.value === 'Franco') setEditFrancoMode('completo');
                  else if (editFrancoMode === 'completo') setEditFrancoMode('none');
                }}
                className="px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-bold text-[#18231C] cursor-pointer outline-none"
              >
                {branchNames.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="Franco">Franco completo</option>
              </select>

              {editBranch !== 'Franco' && (
                <select
                  aria-label="Modalidad de franco para grupo de días"
                  value={editFrancoMode}
                  onChange={(e) =>
                    setEditFrancoMode(
                      e.target.value as 'none' | 'manana' | 'tarde' | 'custom' | 'completo'
                    )
                  }
                  className="px-2.5 py-1.5 bg-white border border-amber-300 rounded-xs font-bold text-[#18231C] cursor-pointer outline-none"
                >
                  <option value="none">Jornada normal</option>
                  <option value="manana">½ Franco Mañana (trabaja tarde)</option>
                  <option value="tarde">½ Franco Tarde (trabaja mañana)</option>
                  <option value="custom">Franco por horas</option>
                </select>
              )}

              {editFrancoMode !== 'none' && (
                <label className="inline-flex items-center gap-1 bg-amber-50 border border-amber-300 rounded-xs px-2 py-1 text-[11px] font-bold text-amber-900">
                  <span>Franco:</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="12"
                    value={editFrancoHours}
                    onChange={(e) => setEditFrancoHours(e.target.value)}
                    className="w-12 px-1 py-0.5 bg-white border border-amber-300 rounded-xs font-mono text-center"
                  />
                  <span>hs</span>
                </label>
              )}

              {editBranch !== 'Franco' && editFrancoMode === 'none' && (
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

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedDates.length === 0}
                onClick={handleApplyToSelectedDates}
                className="px-3.5 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-45 text-[#FDB813] font-bold rounded-xs cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  Aplicar a {selectedDates.length} día{selectedDates.length === 1 ? '' : 's'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickPaintMode(false);
                  setSelectedDates([]);
                  setGroupApplyNotice(null);
                }}
                className="px-2.5 py-1.5 bg-white border border-[#DCD4C9] text-[#5C534A] hover:text-[#18231C] font-semibold rounded-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
          {groupApplyNotice && (
            <div className="px-3 py-2 bg-amber-50 border border-amber-300 rounded-xs text-[11px] text-amber-950 flex items-center justify-between gap-2">
              <span>{groupApplyNotice}</span>
              <button
                type="button"
                onClick={() => setGroupApplyNotice(null)}
                className="text-amber-800 hover:text-amber-950 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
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

      {/* FULL-WIDTH Monthly Calendar Grid (with optional left Week Selector column in Group Mode) */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
        <div
          className={`grid ${
            editable && quickPaintMode ? 'grid-cols-[54px_repeat(7,minmax(0,1fr))]' : 'grid-cols-7'
          } border-b border-[#DCD4C9] bg-[#FAF8F5]`}
        >
          {editable && quickPaintMode && (
            <div className="py-2.5 text-center text-[10px] font-black uppercase text-[#B9522F] border-r border-[#ECE5DC]">
              Sem
            </div>
          )}
          {WEEKDAY_MON_FIRST.map((dayName) => (
            <div
              key={dayName}
              className="py-2.5 text-center text-xs font-bold text-[#5C534A] border-r border-[#ECE5DC] last:border-r-0"
            >
              {dayName}
            </div>
          ))}
        </div>

        <div className="divide-y divide-[#ECE5DC]">
          {Array.from({ length: Math.ceil(calendarCells.length / 7) }).map((_, weekIdx) => {
            const weekSlice = calendarCells.slice(weekIdx * 7, weekIdx * 7 + 7);
            const weekWorkDates = getWeekDatesFromCells(calendarCells, weekIdx, false);
            const allWeekSelected =
              weekWorkDates.length > 0 && weekWorkDates.every((d) => selectedDates.includes(d));

            return (
              <div
                key={`week-${weekIdx}`}
                className={`grid ${
                  editable && quickPaintMode
                    ? 'grid-cols-[54px_repeat(7,minmax(0,1fr))]'
                    : 'grid-cols-7'
                }`}
              >
                {editable && quickPaintMode && (
                  <button
                    type="button"
                    onClick={() => toggleWeekSelection(weekIdx)}
                    title={`Seleccionar toda la Semana ${weekIdx + 1} (Lun–Sáb)`}
                    className={`border-r border-[#ECE5DC] flex flex-col items-center justify-center gap-1 text-[10px] font-black uppercase cursor-pointer transition-colors ${
                      allWeekSelected
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : 'bg-[#FAF8F5] text-[#5C534A] hover:bg-[#ECE5DC]'
                    }`}
                  >
                    <span>Sem {weekIdx + 1}</span>
                    <span className="text-[9px] font-mono opacity-80">L–S</span>
                  </button>
                )}

                {weekSlice.map((cell) => {
                  const { entry, source } = cell.resolved;
                  const isToday = cell.dateStr === todayStr;
                  const isVacation = source === 'vacation';
                  const isUnscheduled = source === 'unscheduled';
                  const isOff = isUnscheduled || entry.isOffDay || entry.branch === 'Franco';
                  const isHalfFranco = Boolean(!isVacation && !isOff && entry.isHalfDayOff);
                  const francoLabel = !isVacation && !isUnscheduled ? formatFrancoBadgeLabel(entry, legajo) : null;
                  const isDaySelected = quickPaintMode && selectedDates.includes(cell.dateStr);
                  const effectiveBranch = isVacation
                    ? 'Vacaciones'
                    : isUnscheduled
                      ? 'Sin horario'
                      : entry.branch || 'Franco';
                  const color = isVacation
                    ? '#059669'
                    : isUnscheduled
                      ? '#9C9289'
                      : getBranchColor(effectiveBranch, config.branchColors, configuredBranches);

                  const matchesFilter =
                    categoryFilter === 'all' ||
                    effectiveBranch.toLowerCase() === categoryFilter.toLowerCase() ||
                    (categoryFilter === 'Franco' && isHalfFranco);
                  const cellBranchObj = findConfiguredBranch(effectiveBranch, configuredBranches);
                  const cellDt = new Date(`${cell.dateStr}T12:00:00`);
                  const cellDayKey = isNaN(cellDt.getTime()) ? 'Lun' : WEEKDAY_KEYS[cellDt.getDay()];
                  const cellMinutes =
                    !isVacation && !isOff
                      ? calcScheduleEntryMinutes(
                          entry,
                          cellBranchObj,
                          entry.isCustom ? undefined : legajo.dailyHours,
                          cellDayKey
                        )
                      : 0;
                  const hasSplit = Boolean(entry.secondStartTime && entry.secondEndTime);

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => handleDayClick(cell.dateStr, cell.inCurrentMonth)}
                      className={`${
                        compact ? 'min-h-[82px]' : 'min-h-[104px]'
                      } p-2 border-r last:border-r-0 border-[#ECE5DC] text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        isDaySelected
                          ? 'bg-amber-50 ring-2 ring-inset ring-[#18231C]'
                          : cell.inCurrentMonth
                          ? isUnscheduled
                            ? 'bg-[#FAF8F5]/55 hover:bg-[#FAF8F5]'
                            : 'bg-white hover:bg-[#FAF8F5]'
                          : 'bg-[#FAF8F5]/60 text-[#9C9289] hover:bg-[#FAF8F5]'
                      } ${!matchesFilter ? 'opacity-25' : ''}`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <span
                          className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full tabular-nums ${
                            isDaySelected
                              ? 'bg-[#18231C] text-[#FDB813]'
                              : isToday
                              ? 'bg-[#18231C] text-[#FDB813]'
                              : cell.inCurrentMonth
                              ? 'text-[#18231C]'
                              : 'text-[#9C9289]'
                          }`}
                        >
                          {isDaySelected ? <Check className="w-3.5 h-3.5" /> : cell.dayNum}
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
                        {isHalfFranco && francoLabel && (
                          <div className="text-[10px] font-bold px-1.5 py-0.5 rounded-xs border bg-amber-50 border-amber-300 text-amber-900 truncate">
                            {francoLabel}
                          </div>
                        )}
                        {isUnscheduled ? (
                          <div className="text-[10px] font-medium px-1.5 py-0.5 rounded-xs border border-dashed border-[#DCD4C9] text-[#8C827A] truncate">
                            Sin horario
                          </div>
                        ) : (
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
                            <span className="truncate">
                              {isOff && francoLabel ? francoLabel : effectiveBranch}
                            </span>
                          </div>
                        )}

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
              {activeDayResolved.source === 'vacation' ? (() => {
                const blockingVacation = (legajo.vacations || []).find(
                  (v) =>
                    v.status !== 'finalizada' &&
                    v.status !== 'cancelada' &&
                    v.startDate <= activeDayModal &&
                    v.endDate >= activeDayModal
                );
                return (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xs space-y-3">
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-emerald-900 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Palmtree className="w-4 h-4" />
                          <span>Vacaciones</span>
                        </span>
                        {blockingVacation?.status && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-white border border-emerald-300 text-emerald-800">
                            {blockingVacation.status}
                          </span>
                        )}
                      </div>
                      {blockingVacation && (
                        <p className="font-mono text-[11px] font-semibold text-emerald-900">
                          Período: {blockingVacation.startDate} al {blockingVacation.endDate} ({blockingVacation.daysCount} días)
                        </p>
                      )}
                      {activeDayResolved.vacationNote && (
                        <p className="text-emerald-800">{activeDayResolved.vacationNote}</p>
                      )}
                    </div>
                    {editable && onUpdateLegajo && blockingVacation && (
                      <div className="pt-2.5 border-t border-emerald-200 space-y-2">
                        <p className="text-[11px] text-emerald-900">
                          Este día está bloqueado por vacaciones cargadas. Para poder asignarle un horario o franco, podés liberar este día o eliminar el período:
                        </p>
                        <div className="flex flex-col gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const nextVacs = removeDateFromVacations(legajo.vacations, activeDayModal);
                              onUpdateLegajo({
                                ...legajo,
                                vacations: nextVacs,
                              });
                            }}
                            className="w-full py-2 px-3 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Eraser className="w-3.5 h-3.5" />
                            <span>Quitar solo este día de vacaciones y editar horario</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextVacs = (legajo.vacations || []).filter(
                                (v) => v.id !== blockingVacation.id
                              );
                              onUpdateLegajo({
                                ...legajo,
                                vacations: nextVacs,
                              });
                            }}
                            className="w-full py-1.5 px-3 bg-white hover:bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              Eliminar vacaciones ({blockingVacation.startDate} → {blockingVacation.endDate})
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })() : !editable ? (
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
                            activeDayResolved.entry.isCustom ? undefined : legajo.dailyHours,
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
                        const active =
                          b === 'Franco'
                            ? editBranch === 'Franco' || editFrancoMode === 'completo'
                            : editBranch === b && editFrancoMode !== 'completo';
                        const col = getBranchColor(b, config.branchColors, configuredBranches);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => {
                              selectBranchPreset(b);
                              if (b === 'Franco') {
                                setEditFrancoMode('completo');
                              } else if (editFrancoMode === 'completo') {
                                setEditFrancoMode('none');
                              }
                            }}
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
                            <span className="truncate">
                              {b === 'Franco' ? 'Franco completo' : b}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Half-Day / Custom-Hours Franco selector */}
                  {editBranch !== 'Franco' && (
                    <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#18231C]">
                          Modalidad de franco (medios días / por horas)
                        </span>
                        {editFrancoMode !== 'none' && (
                          <label className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900">
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="12"
                              value={editFrancoHours}
                              onChange={(e) => setEditFrancoHours(e.target.value)}
                              className="w-12 px-1.5 py-0.5 bg-white border border-amber-300 rounded-xs font-mono text-center"
                            />
                            <span>hs franco</span>
                          </label>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'Jornada completa' },
                            { id: 'manana', label: '½ Franco Mañana' },
                            { id: 'tarde', label: '½ Franco Tarde' },
                            { id: 'custom', label: 'Franco por horas' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setEditFrancoMode(opt.id)}
                            className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold cursor-pointer transition-colors ${
                              editFrancoMode === opt.id
                                ? 'bg-amber-600 text-white border-amber-700'
                                : 'bg-white text-[#4A453F] border-amber-200 hover:bg-amber-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Time pickers + split shift + branch shift shortcuts */}
                  {editBranch !== 'Franco' && editFrancoMode === 'none' && (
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
                        setPeriodMode('month');
                        applyShiftToWeekday(
                          activeDayWeekdayKey,
                          editBranch,
                          editStart,
                          editEnd,
                          editIsSplit,
                          editSecondStart,
                          editSecondEnd,
                          Number(editDayHoursOverride) > 0 ? Number(editDayHoursOverride) : undefined,
                          { targetBounds: viewedMonthBounds }
                        );
                        setActiveDayModal(null);
                      }}
                      className="w-full py-2 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-semibold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CalendarIcon className="w-3.5 h-3.5" />
                      <span>
                        Aplicar a todos los {WEEKDAY_FULL_ES[activeDayWeekdayKey]} de {MONTH_NAMES[month]} {year}
                      </span>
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
                <span>Horarios por período · {legajo.fullName || legajo.name || 'Colaborador'}</span>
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
              {/* Período de vigencia (NO retroactivo) */}
              <div className="bg-amber-50/70 p-3 rounded-xs border border-amber-300 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#18231C] uppercase tracking-wider text-[11px]">
                    Período de vigencia (solo aplica en este rango)
                  </span>
                  <div className="inline-flex rounded-xs border border-[#DCD4C9] overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => setPeriodMode('month')}
                      className={`px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                        periodMode === 'month'
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'text-[#5C534A] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      Mes: {viewedMonthBounds.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPeriodMode('custom')}
                      className={`px-2.5 py-1 text-[10px] font-bold cursor-pointer border-l border-[#DCD4C9] ${
                        periodMode === 'custom'
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'text-[#5C534A] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      Rango personalizado
                    </button>
                  </div>
                </div>

                {periodMode === 'custom' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10px] font-bold text-[#5C534A] uppercase block mb-0.5">Desde</span>
                      <input
                        type="date"
                        value={customPeriodStart}
                        onChange={(e) => setCustomPeriodStart(e.target.value)}
                        className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold text-[#5C534A] uppercase block mb-0.5">Hasta</span>
                      <input
                        type="date"
                        value={customPeriodEnd}
                        onChange={(e) => setCustomPeriodEnd(e.target.value)}
                        className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px]"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C534A]">
                    <span>
                      Vigencia: <strong className="font-mono text-[#18231C]">{activePeriodStart}</strong> al{' '}
                      <strong className="font-mono text-[#18231C]">{activePeriodEnd}</strong> (no modifica meses anteriores).
                    </span>
                    {!matchedActivePeriod && (
                      <button
                        type="button"
                        onClick={handleCopyPreviousMonthPeriod}
                        className="px-2 py-1 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[10px] font-bold text-[#18231C] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-[#B9522F]" />
                        <span>Copiar esquema anterior</span>
                      </button>
                    )}
                  </div>
                )}

                {Array.isArray(legajo.schedulePeriods) && legajo.schedulePeriods.length > 0 && (
                  <div className="pt-2 border-t border-amber-200/80 space-y-1">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                      Períodos cargados ({legajo.schedulePeriods.length}):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {legajo.schedulePeriods.map((per) => {
                        const isCurr =
                          per.startDate === activePeriodStart && per.endDate === activePeriodEnd;
                        return (
                          <span
                            key={per.id}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border text-[10px] font-mono ${
                              isCurr
                                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C] font-bold'
                                : 'bg-white text-[#4A453F] border-[#DCD4C9]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setPeriodMode('custom');
                                setCustomPeriodStart(per.startDate);
                                setCustomPeriodEnd(per.endDate);
                              }}
                              className="cursor-pointer hover:underline"
                            >
                              {per.label || `${per.startDate} → ${per.endDate}`}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSchedulePeriod(per.id)}
                              title="Eliminar este período"
                              className="hover:text-red-500 cursor-pointer ml-0.5"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 1-click fill whole week from a branch */}
              <div className="bg-[#FAF8F5] p-3 rounded-xs border border-[#ECE5DC] space-y-2">
                <span className="font-bold text-[#18231C] flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-[#B9522F]" />
                  <span>Cargar horario de Sucursal para {activePeriodLabel}:</span>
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
                  const weeklyEntry =
                    matchedActivePeriod?.weeklySchedule?.[dayKey] ?? legajo.weeklySchedule?.[dayKey];
                  const defaultBranch = resolveConfiguredBranchName(
                    matchedActivePeriod?.assignedBranch || legajo.assignedBranch,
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
                      secondStartTime: weeklyEntry
                        ? weeklyEntry.secondStartTime
                        : legajo.scheduledSecondStart,
                      secondEndTime: weeklyEntry
                        ? weeklyEntry.secondEndTime
                        : legajo.scheduledSecondEnd,
                      isOffDay: resolvedBranch === 'Franco' || weeklyEntry?.isOffDay,
                      isCustom: weeklyEntry?.isCustom,
                      isHalfDayOff: weeklyEntry?.isHalfDayOff,
                      dailyHours: weeklyEntry?.dailyHours,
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
                    : calcScheduleEntryMinutes(
                        normalizedRow,
                        rowBranchObj,
                        normalizedRow.isCustom ? undefined : legajo.dailyHours,
                        dayKey
                      );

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
                            if (nextB === 'Franco') {
                              applyShiftToWeekday(
                                dayKey,
                                'Franco',
                                '',
                                '',
                                false,
                                '',
                                '',
                                undefined,
                                { francoMode: 'completo' }
                              );
                              return;
                            }
                            const bObj = findConfiguredBranch(nextB, configuredBranches);
                            const parsed = bObj ? parseBranchOpeningHours(bObj) : null;
                            if (dayKey === 'Sáb' && parsed?.saturdayShift) {
                              applyShiftToWeekday(
                                dayKey,
                                nextB,
                                parsed.saturdayShift.start,
                                parsed.saturdayShift.end,
                                Boolean(parsed.isSaturdaySplitShift && parsed.saturdaySecondShift),
                                parsed.saturdaySecondShift?.start || '',
                                parsed.saturdaySecondShift?.end || '',
                                undefined,
                                { francoMode: 'none' }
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
                                undefined,
                                { francoMode: 'none' }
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
                                undefined,
                                { francoMode: 'none' }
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
                                  undefined,
                                  { francoMode: 'none' }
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
                                  undefined,
                                  { francoMode: 'none' }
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
                                  undefined,
                                  { francoMode: 'none' }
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
                                    undefined,
                                    { francoMode: 'none' }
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
                                    undefined,
                                    { francoMode: 'none' }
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
