import { BranchLocation, RRHHEmployeeRecord, RRHHScheduleEntry } from '../types';
import {
  buildWeeklyScheduleFromBranch,
  calcScheduleEntryMinutes,
  entryMatchesBranchSchedule,
  findConfiguredBranch,
  formatHoursLabel,
  formatScheduleEntryTimeRange,
  getBranchScheduleEntryForDay,
  getConfiguredBranchList,
  isRotativeBranch,
  normalizeScheduleEntryWithBranch,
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
 * Respeta días personalizados (`isCustom`) y sincroniza automáticamente los días no personalizados
 * con el horario vigente de su sucursal en Panel de Control → Sucursales.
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
      : parsedBranch?.openDays || DEFAULT_ACTIVE_DAYS;

  const existing = legajo.weeklySchedule || {};
  const result = {} as Record<WeekDayKey, RRHHScheduleEntry>;

  WEEK_DAYS_ORDER.forEach((dayKey) => {
    const saved = existing[dayKey];
    if (saved) {
      if (isEntryOffDay(saved)) {
        result[dayKey] = cleanEntry({
          branch: 'Franco',
          isOffDay: true,
          francoHours: saved.francoHours,
          francoPeriod: saved.francoPeriod,
          isCustom: saved.isCustom,
          note: saved.note,
        });
      } else {
        const resolvedBr =
          resolveConfiguredBranchName(saved.branch, configured, true) || defaultBranchName;
        const dayBranchObj = findConfiguredBranch(resolvedBr, configured);
        const rawEntry: RRHHScheduleEntry = {
          ...saved,
          branch: resolvedBr,
          startTime: saved.startTime || legajo.scheduledStart || '08:30',
          endTime: saved.endTime || legajo.scheduledEnd || '17:30',
          isOffDay: false,
        };
        const liveNormalized = normalizeScheduleEntryWithBranch(rawEntry, dayBranchObj, dayKey);
        result[dayKey] = cleanEntry(liveNormalized);
      }
      return;
    }

    const isWorking = activeWorkDays.includes(dayKey);
    if (!isWorking) {
      result[dayKey] = { branch: 'Franco', isOffDay: true };
      return;
    }

    const branchDay = branchBuilt?.[dayKey];
    if (dayKey === 'Sáb' && branchDay && !branchDay.isOffDay) {
      result[dayKey] = cleanEntry({
        ...branchDay,
        branch: defaultBranchName,
        isOffDay: false,
      });
      return;
    }

    if (branchDay && !branchDay.isOffDay && !legajo.scheduledStart) {
      result[dayKey] = cleanEntry({
        ...branchDay,
        branch: defaultBranchName,
        isOffDay: false,
      });
      return;
    }

    const fallbackEntry: RRHHScheduleEntry = {
      branch: defaultBranchName,
      startTime: legajo.scheduledStart || branchDay?.startTime || parsedBranch?.morningShift?.start || '08:30',
      endTime: legajo.scheduledEnd || branchDay?.endTime || parsedBranch?.morningShift?.end || '17:30',
      secondStartTime:
        legajo.scheduledSecondStart ??
        (!legajo.scheduledStart ? branchDay?.secondStartTime : undefined),
      secondEndTime:
        legajo.scheduledSecondEnd ??
        (!legajo.scheduledEnd ? branchDay?.secondEndTime : undefined),
      isOffDay: false,
    };

    const matchesBranch = entryMatchesBranchSchedule(fallbackEntry, defaultBranchObj, dayKey);
    result[dayKey] = cleanEntry(
      matchesBranch
        ? { ...fallbackEntry, isCustom: false }
        : normalizeScheduleEntryWithBranch(fallbackEntry, defaultBranchObj, dayKey)
    );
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
  resetToBranchHours?: boolean;
}

/**
 * Actualiza un día específico (Lun..Dom) dentro del legajo.
 * - Si se cambia de sucursal sin especificar horas manuales, adopta automáticamente el horario
 *   vigente de la nueva sucursal para ese día (cortado/corrido/sábado) y lo mantiene sincronizado (`isCustom: false`).
 * - Solo marca `isCustom: true` cuando el horario o estado difiere del horario vigente de esa sucursal.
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
    const prevBranchObj = findConfiguredBranch(
      !isEntryOffDay(prev) ? prev.branch : defaultBranchName,
      configured
    );
    const branchDay = prevBranchObj ? getBranchScheduleEntryForDay(prevBranchObj, dayKey) : null;
    // Si la sucursal ya está cerrada ese día (ej. Domingo), no hace falta marcar isCustom
    const offIsCustom = branchDay ? !branchDay.isOffDay : dayKey !== 'Dom';

    nextEntry = cleanEntry({
      branch: 'Franco',
      isOffDay: true,
      francoHours: patch.francoHours ?? prev.francoHours ?? legajo.francoHours,
      francoPeriod: patch.francoPeriod ?? 'completo',
      isCustom: offIsCustom,
      note: patch.note !== undefined ? patch.note : prev.note,
    });
  } else {
    const prevWasOff = isEntryOffDay(prev);
    const chosenBranch =
      patch.branch && patch.branch !== 'Franco'
        ? resolveConfiguredBranchName(patch.branch, configured, true)
        : !prevWasOff && prev.branch && prev.branch !== 'Franco'
          ? resolveConfiguredBranchName(prev.branch, configured, true)
          : defaultBranchName;

    const branchObj = findConfiguredBranch(chosenBranch, configured);
    const parsedBranch = branchObj ? parseBranchOpeningHours(branchObj) : null;
    const branchDayEntry = branchObj ? getBranchScheduleEntryForDay(branchObj, dayKey) : null;

    const branchChanged =
      Boolean(patch.branch) &&
      !prevWasOff &&
      resolveConfiguredBranchName(prev.branch, configured, true).toLowerCase() !==
        chosenBranch.toLowerCase();

    const explicitTimeEdit =
      patch.startTime !== undefined ||
      patch.endTime !== undefined ||
      patch.isSplitShift !== undefined ||
      patch.secondStartTime !== undefined ||
      patch.secondEndTime !== undefined;

    const shouldAdoptBranchHours =
      Boolean(patch.resetToBranchHours) ||
      (branchChanged && !explicitTimeEdit && !patch.isHalfDayOff) ||
      (prevWasOff && !explicitTimeEdit && !patch.isHalfDayOff && Boolean(branchDayEntry && !branchDayEntry.isOffDay));

    let nextStart: string;
    let nextEnd: string;
    let nextSecondStart: string | undefined;
    let nextSecondEnd: string | undefined;

    if (shouldAdoptBranchHours && branchDayEntry && !branchDayEntry.isOffDay) {
      nextStart = branchDayEntry.startTime || '08:30';
      nextEnd = branchDayEntry.endTime || '17:30';
      nextSecondStart = branchDayEntry.secondStartTime;
      nextSecondEnd = branchDayEntry.secondEndTime;
    } else {
      const baseStart = prevWasOff
        ? branchDayEntry?.startTime || legajo.scheduledStart || parsedBranch?.morningShift?.start || '08:30'
        : prev.startTime || branchDayEntry?.startTime || legajo.scheduledStart || '08:30';
      const baseEnd = prevWasOff
        ? branchDayEntry?.endTime || legajo.scheduledEnd || parsedBranch?.morningShift?.end || '17:30'
        : prev.endTime || branchDayEntry?.endTime || legajo.scheduledEnd || '17:30';

      nextStart = patch.startTime !== undefined ? patch.startTime : baseStart;
      nextEnd = patch.endTime !== undefined ? patch.endTime : baseEnd;

      const prevWasSplit = Boolean(!prevWasOff && prev.secondStartTime && prev.secondEndTime);
      nextSecondStart = prevWasOff
        ? branchDayEntry?.secondStartTime ?? legajo.scheduledSecondStart
        : prev.secondStartTime;
      nextSecondEnd = prevWasOff
        ? branchDayEntry?.secondEndTime ?? legajo.scheduledSecondEnd
        : prev.secondEndTime;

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
    }

    const nextIsHalf =
      patch.resetToBranchHours
        ? false
        : patch.isHalfDayOff !== undefined
          ? patch.isHalfDayOff
          : Boolean(prev.isHalfDayOff);

    const candidateEntry: RRHHScheduleEntry = {
      branch: chosenBranch,
      startTime: nextStart,
      endTime: nextEnd,
      secondStartTime: nextSecondStart,
      secondEndTime: nextSecondEnd,
      dailyHours: patch.resetToBranchHours
        ? undefined
        : patch.dailyHours !== undefined
          ? patch.dailyHours
          : prev.dailyHours,
      isOffDay: false,
      isHalfDayOff: nextIsHalf,
      francoHours: nextIsHalf ? (patch.francoHours ?? prev.francoHours ?? legajo.francoHours ?? 4) : undefined,
      francoPeriod: nextIsHalf ? (patch.francoPeriod ?? prev.francoPeriod ?? 'tarde') : undefined,
      note: patch.note !== undefined ? patch.note : prev.note,
    };

    const matchesBranch = entryMatchesBranchSchedule(candidateEntry, branchObj, dayKey);
    nextEntry = cleanEntry({
      ...candidateEntry,
      isCustom: patch.resetToBranchHours ? false : !matchesBranch,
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
 * Cambia la sucursal base asignada de un legajo y sincroniza automáticamente
 * los horarios base + los días laborales no personalizados (o que estaban en la sucursal anterior)
 * dentro de `weeklySchedule`, para que el cambio se refleje de inmediato en el calendario.
 */
export function changeLegajoAssignedBranch(
  legajo: RRHHEmployeeRecord,
  nextBranchName: string,
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const configured = getConfiguredBranchList(branches);
  const resolvedNext = resolveConfiguredBranchName(nextBranchName, configured, true);
  const bObj = findConfiguredBranch(resolvedNext, configured);

  if (!bObj) {
    return {
      ...legajo,
      assignedBranch: resolvedNext,
    };
  }

  const built = buildWeeklyScheduleFromBranch(bObj, 'full');
  const prevBaseResolved = resolveConfiguredBranchName(legajo.assignedBranch, configured, true);
  const currentWeekly = legajo.weeklySchedule || {};
  const hasExistingWeekly = Object.keys(currentWeekly).length > 0;

  let nextWeekly: Record<string, RRHHScheduleEntry>;
  if (!hasExistingWeekly) {
    nextWeekly = { ...built.weeklySchedule };
  } else {
    nextWeekly = {};
    WEEK_DAYS_ORDER.forEach((dayKey) => {
      const prevEntry = currentWeekly[dayKey];
      const branchDay = built.weeklySchedule[dayKey] || { branch: 'Franco', isOffDay: true };
      if (!prevEntry) {
        nextWeekly[dayKey] = { ...branchDay };
        return;
      }
      // Respetar días francos o medios francos configurados manualmente
      if (prevEntry.isOffDay || prevEntry.isHalfDayOff) {
        nextWeekly[dayKey] = cleanEntry(prevEntry);
        return;
      }
      // Respetar días con horario personalizado explícito o asignados a OTRA sucursal fija
      const prevDayBranch = resolveConfiguredBranchName(prevEntry.branch, configured, true);
      const belongsToOldBase =
        !prevDayBranch ||
        isRotativeBranch(prevDayBranch) ||
        prevDayBranch.toLowerCase() === prevBaseResolved.toLowerCase();

      if (prevEntry.isCustom && !belongsToOldBase) {
        nextWeekly[dayKey] = cleanEntry(prevEntry);
        return;
      }
      if (prevEntry.isCustom) {
        // Si tenía horario personalizado en el local anterior, actualiza el local pero mantiene su horario custom
        nextWeekly[dayKey] = cleanEntry({
          ...prevEntry,
          branch: bObj.name,
        });
        return;
      }
      // Día sincronizado con sucursal: actualiza a la nueva sucursal y su horario vigente
      nextWeekly[dayKey] = branchDay.isOffDay
        ? { branch: 'Franco', isOffDay: true }
        : cleanEntry({
            ...branchDay,
            branch: bObj.name,
            isCustom: false,
            note: prevEntry.note,
          });
    });
  }

  return {
    ...legajo,
    assignedBranch: bObj.name,
    scheduledStart: built.scheduledStart,
    scheduledEnd: built.scheduledEnd,
    scheduledSecondStart: built.scheduledSecondStart,
    scheduledSecondEnd: built.scheduledSecondEnd,
    dailyHours: built.dailyHours,
    weeklySchedule: nextWeekly,
    workDays: deriveWorkDaysFromWeeklySchedule(nextWeekly),
  };
}

/**
 * Actualiza el horario habitual del legajo (1er / 2do turno) y propaga el cambio a los días
 * hábiles (Lun–Vie) no personalizados de `weeklySchedule` para mantener Legajo y Calendario sincronizados.
 */
export function updateLegajoHabitualHours(
  legajo: RRHHEmployeeRecord,
  patch: {
    scheduledStart?: string;
    scheduledEnd?: string;
    scheduledSecondStart?: string | undefined;
    scheduledSecondEnd?: string | undefined;
    isSplitShift?: boolean;
  },
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const configured = getConfiguredBranchList(branches);
  const { isSplitShift, ...restPatch } = patch;
  const nextLegajo: RRHHEmployeeRecord = {
    ...legajo,
    ...restPatch,
    ...(isSplitShift === false
      ? { scheduledSecondStart: undefined, scheduledSecondEnd: undefined }
      : {}),
  };
  const fullWeekly = buildEditableWeeklySchedule(legajo, configured);
  const nextWeekly: Record<WeekDayKey, RRHHScheduleEntry> = { ...fullWeekly };
  const baseBranchResolved = resolveConfiguredBranchName(nextLegajo.assignedBranch, configured, true);

  (['Lun', 'Mar', 'Mié', 'Jue', 'Vie'] as const).forEach((dayKey) => {
    const curr = fullWeekly[dayKey];
    if (isEntryOffDay(curr) || curr.isHalfDayOff) return;
    const dayBranchName =
      curr.branch && curr.branch !== 'Franco'
        ? resolveConfiguredBranchName(curr.branch, configured, true)
        : baseBranchResolved;
    const dayBranchObj = findConfiguredBranch(dayBranchName, configured);
    const candidate: RRHHScheduleEntry = {
      ...curr,
      branch: dayBranchName,
      startTime: nextLegajo.scheduledStart || curr.startTime || '08:30',
      endTime: nextLegajo.scheduledEnd || curr.endTime || '17:30',
      secondStartTime: nextLegajo.scheduledSecondStart,
      secondEndTime: nextLegajo.scheduledSecondEnd,
      isOffDay: false,
    };
    const matchesBranch = entryMatchesBranchSchedule(candidate, dayBranchObj, dayKey);
    nextWeekly[dayKey] = cleanEntry({
      ...candidate,
      isCustom: !matchesBranch,
    });
  });

  return {
    ...nextLegajo,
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
  const configured = getConfiguredBranchList(branches);
  const fullWeekly = buildEditableWeeklySchedule(legajo, configured);
  const src = fullWeekly[sourceDay];
  const nextWeekly: Record<WeekDayKey, RRHHScheduleEntry> = { ...fullWeekly };

  targetDays.forEach((dayKey) => {
    const dayBranchObj = !isEntryOffDay(src)
      ? findConfiguredBranch(src.branch, configured)
      : undefined;
    const matchesBranch = !isEntryOffDay(src) && entryMatchesBranchSchedule(src, dayBranchObj, dayKey);
    nextWeekly[dayKey] = cleanEntry({
      ...src,
      isCustom: matchesBranch ? false : Boolean(src.isCustom ?? true),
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
    const targetBranch = curr.branch && curr.branch !== 'Franco' ? curr.branch : defaultBranchName;
    const targetBranchObj = findConfiguredBranch(targetBranch, configured);
    const candidate: RRHHScheduleEntry = {
      branch: targetBranch,
      startTime: legajo.scheduledStart || '08:30',
      endTime: legajo.scheduledEnd || '17:30',
      secondStartTime: legajo.scheduledSecondStart,
      secondEndTime: legajo.scheduledSecondEnd,
      isOffDay: false,
      note: curr.note,
    };
    const matchesBranch = entryMatchesBranchSchedule(candidate, targetBranchObj, dayKey);
    nextWeekly[dayKey] = cleanEntry({
      ...candidate,
      isCustom: !matchesBranch,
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
  const primaryDay = (['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const)
    .map((d) => weekly[d])
    .find(
      (e) =>
        Boolean(e) &&
        !isEntryOffDay(e) &&
        !e.isHalfDayOff &&
        Boolean(e.startTime) &&
        Boolean(e.endTime)
    );
  const fallbackDay =
    primaryDay ||
    WEEK_DAYS_ORDER.map((d) => weekly[d]).find(
      (e) => Boolean(e) && !isEntryOffDay(e) && Boolean(e.startTime) && Boolean(e.endTime)
    );

  return {
    ...legajo,
    ...(fallbackDay?.startTime && fallbackDay?.endTime
      ? {
          scheduledStart: fallbackDay.startTime,
          scheduledEnd: fallbackDay.endTime,
          scheduledSecondStart:
            fallbackDay.secondStartTime && fallbackDay.secondEndTime
              ? fallbackDay.secondStartTime
              : undefined,
          scheduledSecondEnd:
            fallbackDay.secondStartTime && fallbackDay.secondEndTime
              ? fallbackDay.secondEndTime
              : undefined,
        }
      : {}),
    weeklySchedule: weekly,
    workDays: deriveWorkDaysFromWeeklySchedule(weekly),
  };
}
