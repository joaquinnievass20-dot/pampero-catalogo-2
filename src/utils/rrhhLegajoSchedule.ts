import { BranchLocation, RRHHEmployeeRecord, RRHHScheduleEntry } from '../types';
import {
  buildWeeklyScheduleFromBranch,
  calcScheduleEntryMinutes,
  findConfiguredBranch,
  formatHoursLabel,
  formatScheduleEntryTimeRange,
  getConfiguredBranchList,
  isRotativeBranch,
  parseBranchOpeningHours,
  resolveConfiguredBranchName,
} from './rrhhBranches';

export const WEEK_DAYS_ORDER = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
export type WeekDayKey = (typeof WEEK_DAYS_ORDER)[number];

export const WEEK_DAY_FULL_LABELS: Record<WeekDayKey, string> = {
  Lun: 'Lunes',
  Mar: 'Martes',
  Mié: 'Miércoles',
  Jue: 'Jueves',
  Vie: 'Viernes',
  Sáb: 'Sábado',
  Dom: 'Domingo',
};

const DEFAULT_ACTIVE_DAYS: WeekDayKey[] = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function resolveDefaultBranchForDay(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): string {
  const configured = getConfiguredBranchList(branches);
  const base = resolveConfiguredBranchName(legajo.assignedBranch, configured, true);
  if (
    base &&
    !isRotativeBranch(base) &&
    base.toLowerCase() !== 'todas' &&
    base.toLowerCase() !== 'todos'
  ) {
    return base;
  }
  return configured[0]?.name || 'Pampero Ciudad de Mendoza';
}

function isEntryOffDay(entry?: RRHHScheduleEntry): boolean {
  if (!entry) return true;
  const b = String(entry.branch || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return Boolean(entry.isOffDay) || b === 'franco' || b === 'vacaciones';
}

function cleanEntry(entry: RRHHScheduleEntry): RRHHScheduleEntry {
  if (entry.isOffDay || String(entry.branch || '').toLowerCase() === 'franco') {
    const off: RRHHScheduleEntry = {
      branch: 'Franco',
      isOffDay: true,
    };
    if (typeof entry.francoHours === 'number' && Number.isFinite(entry.francoHours) && entry.francoHours > 0) {
      off.francoHours = entry.francoHours;
    }
    if (entry.francoPeriod) off.francoPeriod = entry.francoPeriod;
    if (entry.isCustom) off.isCustom = true;
    if (entry.note && entry.note.trim()) off.note = entry.note.trim();
    return off;
  }

  const next: RRHHScheduleEntry = {
    branch: entry.branch,
    startTime: entry.startTime || '08:30',
    endTime: entry.endTime || '17:30',
    isOffDay: false,
  };
  if (entry.secondStartTime && entry.secondEndTime) {
    next.secondStartTime = entry.secondStartTime;
    next.secondEndTime = entry.secondEndTime;
  }
  if (typeof entry.dailyHours === 'number' && Number.isFinite(entry.dailyHours) && entry.dailyHours > 0) {
    next.dailyHours = entry.dailyHours;
  }
  if (entry.isHalfDayOff) {
    next.isHalfDayOff = true;
    if (typeof entry.francoHours === 'number' && Number.isFinite(entry.francoHours) && entry.francoHours > 0) {
      next.francoHours = entry.francoHours;
    }
    if (entry.francoPeriod) {
      next.francoPeriod = entry.francoPeriod;
    }
  }
  if (entry.isCustom) {
    next.isCustom = true;
  }
  if (entry.note && entry.note.trim()) {
    next.note = entry.note.trim();
  }
  return next;
}

/**
 * Construye una grilla editable completa de 7 días (Lun..Dom) para el legajo.
 * Respeta cualquier día ya guardado en `legajo.weeklySchedule` y completa los faltantes
 * desde el horario habitual del legajo (y horario de sábado de su sucursal si aplica).
 */
export function buildEditableWeeklySchedule(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): Record<WeekDayKey, RRHHScheduleEntry> {
  const configured = getConfiguredBranchList(branches);
  const defaultBranchName = resolveDefaultBranchForDay(legajo, configured);
  const defaultBranchObj = findConfiguredBranch(defaultBranchName, configured);
  const parsedBranch = defaultBranchObj ? parseBranchOpeningHours(defaultBranchObj) : null;
  const branchBuilt = defaultBranchObj
    ? buildWeeklyScheduleFromBranch(defaultBranchObj, 'full').weeklySchedule
    : null;

  const activeWorkDays =
    Array.isArray(legajo.workDays) && legajo.workDays.length > 0
      ? legajo.workDays
      : DEFAULT_ACTIVE_DAYS;

  const existing = legajo.weeklySchedule || {};
  const result = {} as Record<WeekDayKey, RRHHScheduleEntry>;

  WEEK_DAYS_ORDER.forEach((dayKey) => {
    const saved = existing[dayKey];
    if (saved) {
      if (isEntryOffDay(saved)) {
        result[dayKey] = cleanEntry({
          branch: 'Franco',
          isOffDay: true,
          isCustom: saved.isCustom,
          note: saved.note,
        });
      } else {
        const resolvedBr =
          resolveConfiguredBranchName(saved.branch, configured, true) || defaultBranchName;
        result[dayKey] = cleanEntry({
          ...saved,
          branch: resolvedBr,
          startTime: saved.startTime || legajo.scheduledStart || '08:30',
          endTime: saved.endTime || legajo.scheduledEnd || '17:30',
          isOffDay: false,
        });
      }
      return;
    }

    const isWorking = activeWorkDays.includes(dayKey);
    if (!isWorking) {
      result[dayKey] = { branch: 'Franco', isOffDay: true };
      return;
    }

    if (dayKey === 'Sáb' && branchBuilt?.['Sáb'] && !branchBuilt['Sáb'].isOffDay) {
      result[dayKey] = cleanEntry({
        ...branchBuilt['Sáb'],
        branch: defaultBranchName,
        isOffDay: false,
      });
      return;
    }

    result[dayKey] = cleanEntry({
      branch: defaultBranchName,
      startTime: legajo.scheduledStart || parsedBranch?.morningShift?.start || '08:30',
      endTime: legajo.scheduledEnd || parsedBranch?.morningShift?.end || '17:30',
      secondStartTime: legajo.scheduledSecondStart,
      secondEndTime: legajo.scheduledSecondEnd,
      isOffDay: false,
    });
  });

  return result;
}

/**
 * Devuelve la lista ordenada de días laborales activos a partir de `weeklySchedule`.
 */
export function deriveWorkDaysFromWeeklySchedule(
  weeklySchedule: Record<string, RRHHScheduleEntry> | undefined
): WeekDayKey[] {
  if (!weeklySchedule) return [...DEFAULT_ACTIVE_DAYS];
  return WEEK_DAYS_ORDER.filter((dayKey) => {
    const entry = weeklySchedule[dayKey];
    return entry ? !isEntryOffDay(entry) : false;
  });
}

export interface DaySchedulePatch {
  isOffDay?: boolean;
  isHalfDayOff?: boolean;
  francoHours?: number;
  francoPeriod?: 'manana' | 'tarde' | 'completo' | 'custom';
  dailyHours?: number;
  branch?: string;
  startTime?: string;
  endTime?: string;
  isSplitShift?: boolean;
  secondStartTime?: string;
  secondEndTime?: string;
  note?: string;
}

/**
 * Actualiza un día específico (Lun..Dom) dentro del legajo, marcándolo como `isCustom: true`
 * y sincronizando automáticamente `workDays`.
 */
export function updateLegajoDaySchedule(
  legajo: RRHHEmployeeRecord,
  dayKey: WeekDayKey,
  patch: DaySchedulePatch,
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const configured = getConfiguredBranchList(branches);
  const fullWeekly = buildEditableWeeklySchedule(legajo, configured);
  const prev = fullWeekly[dayKey];
  const defaultBranchName = resolveDefaultBranchForDay(legajo, configured);

  const nextIsOff = patch.isOffDay !== undefined ? patch.isOffDay : isEntryOffDay(prev);

  let nextEntry: RRHHScheduleEntry;
  if (nextIsOff) {
    nextEntry = cleanEntry({
      branch: 'Franco',
      isOffDay: true,
      francoHours: patch.francoHours ?? prev.francoHours ?? legajo.francoHours,
      francoPeriod: patch.francoPeriod ?? 'completo',
      isCustom: true,
      note: patch.note !== undefined ? patch.note : prev.note,
    });
  } else {
    const prevWasOff = isEntryOffDay(prev);
    const chosenBranch =
      patch.branch && patch.branch !== 'Franco'
        ? patch.branch
        : !prevWasOff && prev.branch && prev.branch !== 'Franco'
        ? prev.branch
        : defaultBranchName;

    const branchObj = findConfiguredBranch(chosenBranch, configured);
    const parsedBranch = branchObj ? parseBranchOpeningHours(branchObj) : null;

    const baseStart = prevWasOff
      ? legajo.scheduledStart || parsedBranch?.morningShift?.start || '08:30'
      : prev.startTime || legajo.scheduledStart || '08:30';
    const baseEnd = prevWasOff
      ? legajo.scheduledEnd || parsedBranch?.morningShift?.end || '17:30'
      : prev.endTime || legajo.scheduledEnd || '17:30';

    let nextStart = patch.startTime !== undefined ? patch.startTime : baseStart;
    let nextEnd = patch.endTime !== undefined ? patch.endTime : baseEnd;

    const prevWasSplit = Boolean(!prevWasOff && prev.secondStartTime && prev.secondEndTime);
    let nextSecondStart = prevWasOff ? legajo.scheduledSecondStart : prev.secondStartTime;
    let nextSecondEnd = prevWasOff ? legajo.scheduledSecondEnd : prev.secondEndTime;

    if (patch.isSplitShift === true) {
      nextEnd = patch.endTime ?? (prevWasSplit ? nextEnd : parsedBranch?.morningShift?.end || '12:30');
      nextSecondStart =
        patch.secondStartTime ||
        nextSecondStart ||
        legajo.scheduledSecondStart ||
        parsedBranch?.afternoonShift?.start ||
        '16:30';
      nextSecondEnd =
        patch.secondEndTime ||
        nextSecondEnd ||
        legajo.scheduledSecondEnd ||
        parsedBranch?.afternoonShift?.end ||
        '20:30';
    } else if (patch.isSplitShift === false) {
      nextSecondStart = undefined;
      nextSecondEnd = undefined;
    } else {
      if (patch.secondStartTime !== undefined) nextSecondStart = patch.secondStartTime || undefined;
      if (patch.secondEndTime !== undefined) nextSecondEnd = patch.secondEndTime || undefined;
    }

    const nextIsHalf =
      patch.isHalfDayOff !== undefined ? patch.isHalfDayOff : Boolean(prev.isHalfDayOff);

    nextEntry = cleanEntry({
      branch: chosenBranch,
      startTime: nextStart,
      endTime: nextEnd,
      secondStartTime: nextSecondStart,
      secondEndTime: nextSecondEnd,
      dailyHours: patch.dailyHours !== undefined ? patch.dailyHours : prev.dailyHours,
      isOffDay: false,
      isHalfDayOff: nextIsHalf,
      francoHours: nextIsHalf ? (patch.francoHours ?? prev.francoHours ?? legajo.francoHours ?? 4) : undefined,
      francoPeriod: nextIsHalf ? (patch.francoPeriod ?? prev.francoPeriod ?? 'tarde') : undefined,
      isCustom: true,
      note: patch.note !== undefined ? patch.note : prev.note,
    });
  }

  const nextWeekly: Record<WeekDayKey, RRHHScheduleEntry> = {
    ...fullWeekly,
    [dayKey]: nextEntry,
  };

  return {
    ...legajo,
    weeklySchedule: nextWeekly,
    workDays: deriveWorkDaysFromWeeklySchedule(nextWeekly),
  };
}

/**
 * Copia la configuración horaria de un día (ej: Lun) hacia varios días destino (ej: Mar..Vie).
 */
export function copyDayScheduleToDays(
  legajo: RRHHEmployeeRecord,
  sourceDay: WeekDayKey,
  targetDays: readonly WeekDayKey[],
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const fullWeekly = buildEditableWeeklySchedule(legajo, branches);
  const src = fullWeekly[sourceDay];
  const nextWeekly: Record<WeekDayKey, RRHHScheduleEntry> = { ...fullWeekly };

  targetDays.forEach((dayKey) => {
    nextWeekly[dayKey] = cleanEntry({
      ...src,
      isCustom: true,
    });
  });

  return {
    ...legajo,
    weeklySchedule: nextWeekly,
    workDays: deriveWorkDaysFromWeeklySchedule(nextWeekly),
  };
}

/**
 * Aplica el horario habitual base del legajo (`scheduledStart`, `scheduledEnd`, 2do turno y local base)
 * a todos los días laborales actualmente activos, manteniendo intactos los días de Franco.
 */
export function applyHabitualHoursToActiveDays(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const configured = getConfiguredBranchList(branches);
  const fullWeekly = buildEditableWeeklySchedule(legajo, configured);
  const defaultBranchName = resolveDefaultBranchForDay(legajo, configured);
  const nextWeekly: Record<WeekDayKey, RRHHScheduleEntry> = { ...fullWeekly };

  WEEK_DAYS_ORDER.forEach((dayKey) => {
    const curr = fullWeekly[dayKey];
    if (isEntryOffDay(curr)) return;
    nextWeekly[dayKey] = cleanEntry({
      branch: curr.branch && curr.branch !== 'Franco' ? curr.branch : defaultBranchName,
      startTime: legajo.scheduledStart || '08:30',
      endTime: legajo.scheduledEnd || '17:30',
      secondStartTime: legajo.scheduledSecondStart,
      secondEndTime: legajo.scheduledSecondEnd,
      isOffDay: false,
      isCustom: true,
      note: curr.note,
    });
  });

  return {
    ...legajo,
    weeklySchedule: nextWeekly,
    workDays: deriveWorkDaysFromWeeklySchedule(nextWeekly),
  };
}

export interface DaySummaryItem {
  dayKey: WeekDayKey;
  entry: RRHHScheduleEntry;
  minutes: number;
  hours: number;
  hoursLabel: string;
  rangeLabel: string;
  isOffDay: boolean;
  isCustom: boolean;
}

export interface WeeklyScheduleSummary {
  perDay: Record<WeekDayKey, DaySummaryItem>;
  totalMinutes: number;
  totalHours: number;
  totalHoursLabel: string;
  activeDaysCount: number;
  customDaysCount: number;
  hasVariableDayHours: boolean;
}

/**
 * Calcula horas diarias y total semanal de toda la grilla del legajo.
 */
export function computeWeeklyScheduleSummary(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): WeeklyScheduleSummary {
  const configured = getConfiguredBranchList(branches);
  const fullWeekly = buildEditableWeeklySchedule(legajo, configured);
  const perDay = {} as Record<WeekDayKey, DaySummaryItem>;

  let totalMinutes = 0;
  let activeDaysCount = 0;
  let customDaysCount = 0;
  const distinctSignatures = new Set<string>();

  WEEK_DAYS_ORDER.forEach((dayKey) => {
    const entry = fullWeekly[dayKey];
    const off = isEntryOffDay(entry);
    const branchObj = off ? undefined : findConfiguredBranch(entry.branch, configured);
    const minutes = off
      ? 0
      : calcScheduleEntryMinutes(entry, branchObj, entry.isCustom ? undefined : legajo.dailyHours, dayKey);
    const rangeLabel = off ? 'Franco' : formatScheduleEntryTimeRange(entry, branchObj, dayKey) || '—';

    if (!off) {
      totalMinutes += minutes;
      activeDaysCount += 1;
      distinctSignatures.add(`${entry.branch}|${rangeLabel}`);
    }
    if (entry.isCustom) {
      customDaysCount += 1;
    }

    perDay[dayKey] = {
      dayKey,
      entry,
      minutes,
      hours: Math.round((minutes / 60) * 100) / 100,
      hoursLabel: off ? 'Franco' : formatHoursLabel(minutes),
      rangeLabel,
      isOffDay: off,
      isCustom: Boolean(entry.isCustom),
    };
  });

  return {
    perDay,
    totalMinutes,
    totalHours: Math.round((totalMinutes / 60) * 100) / 100,
    totalHoursLabel: formatHoursLabel(totalMinutes),
    activeDaysCount,
    customDaysCount,
    hasVariableDayHours: distinctSignatures.size > 1,
  };
}

/**
 * Normaliza `weeklySchedule` y sincroniza `workDays` antes de guardar un legajo.
 */
export function prepareLegajoForSave(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const weekly = buildEditableWeeklySchedule(legajo, branches);
  return {
    ...legajo,
    weeklySchedule: weekly,
    workDays: deriveWorkDaysFromWeeklySchedule(weekly),
  };
}
