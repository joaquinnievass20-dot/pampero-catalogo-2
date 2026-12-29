import {
  BranchLocation,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  RRHHScheduleEntry,
  RRHHSchedulePeriod,
} from '../types';
import {
  branchMatches,
  findConfiguredBranch,
  getConfiguredBranchList,
  normalizeScheduleEntryWithBranch,
  parseBranchOpeningHours,
  resolveConfiguredBranchName,
} from './rrhhBranches';

export const RRHH_WEEKDAY_KEYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

export function parseTimeToMinutesSafe(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const parts = hhmm.trim().split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function getMonthDateBounds(year: number, monthZeroBased: number): {
  startDate: string;
  endDate: string;
  monthKey: string;
  label: string;
} {
  const mm = String(monthZeroBased + 1).padStart(2, '0');
  const lastDay = new Date(year, monthZeroBased + 1, 0).getDate();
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
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
    monthKey: `${year}-${mm}`,
    label: `${MONTH_NAMES[monthZeroBased] || mm} ${year}`,
  };
}

export function getMonthBoundsFromIso(monthIso: string): {
  startDate: string;
  endDate: string;
  monthKey: string;
  label: string;
} {
  const match = /^(\d{4})-(\d{2})/.exec((monthIso || '').trim());
  if (!match) {
    const now = new Date();
    return getMonthDateBounds(now.getFullYear(), now.getMonth());
  }
  const y = Number(match[1]);
  const m = Math.max(1, Math.min(12, Number(match[2]))) - 1;
  return getMonthDateBounds(y, m);
}

/**
 * Busca el período de horarios aplicable para una fecha YYYY-MM-DD.
 * Si hay superposición entre períodos, prioriza el período más acotado (rango más corto)
 * y en empate el actualizado más recientemente.
 */
export function findMatchingSchedulePeriod(
  legajo: RRHHEmployeeRecord | undefined | null,
  dateStr: string
): RRHHSchedulePeriod | null {
  const periods = legajo?.schedulePeriods;
  if (!Array.isArray(periods) || periods.length === 0 || !dateStr) return null;

  const matches = periods.filter(
    (p) => Boolean(p?.startDate) && Boolean(p?.endDate) && p.startDate <= dateStr && dateStr <= p.endDate
  );
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  const spanDays = (p: RRHHSchedulePeriod): number => {
    const a = new Date(`${p.startDate}T00:00:00`).getTime();
    const b = new Date(`${p.endDate}T00:00:00`).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 99999;
    return Math.max(0, Math.round((b - a) / (24 * 60 * 60 * 1000)));
  };

  return [...matches].sort((a, b) => {
    const spanDiff = spanDays(a) - spanDays(b);
    if (spanDiff !== 0) return spanDiff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  })[0];
}

/**
 * Determina la fecha mínima desde la cual aplica un horario legacy (`weeklySchedule`)
 * cuando el legajo todavía no tiene `schedulePeriods` explícitos.
 * Evita que horarios cargados este mes se apliquen retroactivamente a meses pasados.
 */
export function resolveLegacyScheduleEffectiveFrom(
  legajo: RRHHEmployeeRecord | undefined | null
): string | null {
  if (!legajo) return null;
  if (legajo.scheduleEffectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(legajo.scheduleEffectiveFrom)) {
    return legajo.scheduleEffectiveFrom;
  }
  // Si el legajo tiene updatedAt válido (p. ej. recién se cargaron sus horarios este mes),
  // su vigencia legacy arranca desde el día 1 de ese mes (no retroactivo a meses previos).
  if (legajo.updatedAt && /^\d{4}-\d{2}/.test(legajo.updatedAt)) {
    return `${legajo.updatedAt.slice(0, 7)}-01`;
  }
  return null;
}

/**
 * Crea o actualiza un período de horarios en el legajo sin alterar otros meses/períodos.
 */
export function upsertLegajoSchedulePeriod(
  legajo: RRHHEmployeeRecord,
  periodInput: {
    id?: string;
    label?: string;
    startDate: string;
    endDate: string;
    weeklySchedule: Record<string, RRHHScheduleEntry>;
    assignedBranch?: string;
    dailyHours?: number;
    francoHours?: number;
    updatedBy?: string;
  }
): RRHHEmployeeRecord {
  const existing = Array.isArray(legajo.schedulePeriods) ? [...legajo.schedulePeriods] : [];
  const nowIso = new Date().toISOString();
  const cleanStart = periodInput.startDate <= periodInput.endDate ? periodInput.startDate : periodInput.endDate;
  const cleanEnd = periodInput.startDate <= periodInput.endDate ? periodInput.endDate : periodInput.startDate;

  const targetIdx = existing.findIndex(
    (p) =>
      (periodInput.id && p.id === periodInput.id) ||
      (p.startDate === cleanStart && p.endDate === cleanEnd)
  );

  const nextPeriod: RRHHSchedulePeriod = {
    id:
      targetIdx >= 0
        ? existing[targetIdx].id
        : periodInput.id || `per-${cleanStart}-${cleanEnd}-${Date.now().toString(36).slice(-4)}`,
    label: periodInput.label || `${cleanStart} a ${cleanEnd}`,
    startDate: cleanStart,
    endDate: cleanEnd,
    weeklySchedule: { ...periodInput.weeklySchedule },
    assignedBranch: periodInput.assignedBranch ?? legajo.assignedBranch,
    dailyHours: periodInput.dailyHours ?? legajo.dailyHours,
    francoHours: periodInput.francoHours ?? legajo.francoHours,
    updatedAt: nowIso,
    updatedBy: periodInput.updatedBy,
  };

  if (targetIdx >= 0) {
    existing[targetIdx] = nextPeriod;
  } else {
    existing.push(nextPeriod);
  }

  existing.sort((a, b) => a.startDate.localeCompare(b.startDate));

  // Sincronizar weeklySchedule base únicamente si este período es el más reciente
  const isLatest = existing[existing.length - 1]?.id === nextPeriod.id;
  const nextWorkDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].filter((d) => {
    const e = nextPeriod.weeklySchedule[d];
    return e && !e.isOffDay && e.branch !== 'Franco';
  });

  return {
    ...legajo,
    schedulePeriods: existing,
    ...(isLatest
      ? {
          weeklySchedule: { ...nextPeriod.weeklySchedule },
          workDays: nextWorkDays.length > 0 ? nextWorkDays : legajo.workDays,
          scheduleEffectiveFrom: existing[0]?.startDate || cleanStart,
        }
      : {}),
    updatedAt: nowIso,
    ...(periodInput.updatedBy ? { updatedBy: periodInput.updatedBy } : {}),
  };
}

export function deleteLegajoSchedulePeriod(
  legajo: RRHHEmployeeRecord,
  periodId: string
): RRHHEmployeeRecord {
  const nextPeriods = (legajo.schedulePeriods || []).filter((p) => p.id !== periodId);
  return {
    ...legajo,
    schedulePeriods: nextPeriods,
    updatedAt: new Date().toISOString(),
  };
}

export interface ResolvedDayScheduleResult {
  entry: RRHHScheduleEntry;
  source: 'vacation' | 'override' | 'period' | 'weekly' | 'default' | 'unscheduled';
  vacationNote?: string;
  periodId?: string;
  periodLabel?: string;
}

/**
 * Resuelve el horario vigente de un colaborador para una fecha específica `YYYY-MM-DD`,
 * respetando estrictamente la vigencia por mes/período (NO retroactivo).
 */
export function resolvePeriodAwareDaySchedule(
  legajo: RRHHEmployeeRecord | undefined | null,
  dateStr: string,
  branches?: BranchLocation[]
): ResolvedDayScheduleResult {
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
  const dayKey = isNaN(dt.getTime()) ? 'Lun' : RRHH_WEEKDAY_KEYS[dt.getDay()];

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

  // 2. Excepción puntual por fecha exacta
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

  // 3. Períodos de horario explícitos (schedulePeriods)
  const hasExplicitPeriods = Array.isArray(legajo?.schedulePeriods) && legajo!.schedulePeriods!.length > 0;
  if (hasExplicitPeriods) {
    const matchedPeriod = findMatchingSchedulePeriod(legajo, dateStr);
    if (!matchedPeriod) {
      return {
        entry: {
          date: dateStr,
          branch: 'Sin horario',
          isOffDay: true,
        },
        source: 'unscheduled',
      };
    }

    const periodDayEntry = matchedPeriod.weeklySchedule?.[dayKey];
    if (periodDayEntry) {
      const resolvedB = resolveConfiguredBranchName(periodDayEntry.branch, configuredBranches, true);
      const periodBranchObj = findConfiguredBranch(resolvedB, configuredBranches);
      const normalized = normalizeScheduleEntryWithBranch(
        {
          ...periodDayEntry,
          branch: resolvedB,
          date: dateStr,
          isOffDay: periodDayEntry.isOffDay || resolvedB === 'Franco',
        },
        periodBranchObj,
        dayKey
      );
      return {
        entry: normalized,
        source: 'period',
        periodId: matchedPeriod.id,
        periodLabel: matchedPeriod.label,
      };
    }

    return {
      entry: {
        date: dateStr,
        branch: 'Franco',
        isOffDay: true,
      },
      source: 'period',
      periodId: matchedPeriod.id,
      periodLabel: matchedPeriod.label,
    };
  }

  // 4. Legajo sin schedulePeriods explícitos: verificar fecha de vigencia para evitar retroactividad
  const legacyEffectiveFrom = resolveLegacyScheduleEffectiveFrom(legajo);
  if (legacyEffectiveFrom && dateStr < legacyEffectiveFrom) {
    return {
      entry: {
        date: dateStr,
        branch: 'Sin horario',
        isOffDay: true,
      },
      source: 'unscheduled',
    };
  }

  // 5. Plantilla por día de semana legacy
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

  // 6. Fallback a días laborales + horarios de sucursal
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

export interface ClockEvaluationResult {
  status: RRHHCheckInRecord['status'];
  expectedBranch: string;
  expectedStart: string;
  expectedEnd: string;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  shiftBlock: 1 | 2;
  isSplitShift: boolean;
  isUnscheduled: boolean;
}

/**
 * Evalúa un fichaje de entrada o salida respetando:
 * 1) Horario vigente en ese período (si no había horario cargado ese mes, no marca tardanza falsa).
 * 2) Horario cortado (Turno 1 mañana y Turno 2 tarde):
 *    - La salida del mediodía se compara contra `endTime` (fin del 1er turno), NO contra `secondEndTime`!
 *    - La entrada de la tarde se compara contra `secondStartTime` (inicio del 2do turno), NO contra `startTime`!
 * 3) Comparación canónica de sucursal (`branchMatches`) para no marcar falso "otro local".
 */
export function evaluateCheckInAgainstSchedule(params: {
  mode: 'entry' | 'exit';
  actualTimeStr: string;
  actualBranch: string;
  daySchedule: ResolvedDayScheduleResult;
  fallbackBranch?: string;
  fallbackStart?: string;
  fallbackEnd?: string;
  toleranceMinutes?: number;
  sameDayPunches?: Array<{ type?: 'entry' | 'exit'; timeStr: string }>;
}): ClockEvaluationResult {
  const {
    mode,
    actualTimeStr,
    actualBranch,
    daySchedule,
    fallbackBranch = '',
    fallbackStart = '08:30',
    fallbackEnd = '17:30',
    toleranceMinutes = 10,
    sameDayPunches = [],
  } = params;

  const actualMins = parseTimeToMinutesSafe(actualTimeStr);
  const entry = daySchedule.entry;

  // Sin horario cargado en ese período, franco o vacaciones -> no inventar tardanzas ni salidas anticipadas
  if (
    daySchedule.source === 'unscheduled' ||
    daySchedule.source === 'vacation' ||
    entry.isOffDay ||
    entry.branch === 'Franco' ||
    entry.branch === 'Sin horario'
  ) {
    return {
      status: 'on_time',
      expectedBranch: actualBranch || fallbackBranch,
      expectedStart: entry.startTime || '',
      expectedEnd: entry.endTime || '',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      shiftBlock: 1,
      isSplitShift: false,
      isUnscheduled: true,
    };
  }

  const expectedBranch =
    entry.branch && entry.branch !== 'Rotativo' && entry.branch !== 'Todas'
      ? entry.branch
      : fallbackBranch || actualBranch;

  const b1StartStr = entry.startTime || fallbackStart || '08:30';
  const b1EndStr = entry.endTime || fallbackEnd || '17:30';
  const b2StartStr = entry.secondStartTime || '';
  const b2EndStr = entry.secondEndTime || '';

  const b1Start = parseTimeToMinutesSafe(b1StartStr);
  const b1End = parseTimeToMinutesSafe(b1EndStr);
  const b2Start = parseTimeToMinutesSafe(b2StartStr);
  const b2End = parseTimeToMinutesSafe(b2EndStr);

  const isSplitShift =
    b1Start !== null &&
    b1End !== null &&
    b2Start !== null &&
    b2End !== null &&
    b2Start > b1End;

  const isWrongBranch =
    Boolean(expectedBranch) &&
    expectedBranch !== 'Todas' &&
    expectedBranch !== 'Rotativo' &&
    Boolean(actualBranch) &&
    !branchMatches(actualBranch, expectedBranch);

  let shiftBlock: 1 | 2 = 1;
  let targetStartStr = b1StartStr;
  let targetEndStr = b1EndStr;

  if (isSplitShift && actualMins !== null && b1Start !== null && b1End !== null && b2Start !== null && b2End !== null) {
    const midBreak = Math.round((b1End + b2Start) / 2);

    if (mode === 'entry') {
      // Si ingresa después del punto medio del receso (ej. 14:45 en 13:00-16:30), corresponde al 2do turno
      if (actualMins >= midBreak) {
        shiftBlock = 2;
        targetStartStr = b2StartStr;
        targetEndStr = b2EndStr;
      } else {
        shiftBlock = 1;
        targetStartStr = b1StartStr;
        targetEndStr = b1EndStr;
      }
    } else {
      // Salida en horario cortado:
      // 1) Si existe una entrada del 2do turno previa a esta salida en el mismo día -> es salida del 2do turno.
      const hasAfternoonEntryBefore = sameDayPunches.some((p) => {
        if ((p.type || 'entry') !== 'entry') return false;
        const m = parseTimeToMinutesSafe(p.timeStr);
        return m !== null && m >= midBreak && m <= actualMins;
      });

      if (hasAfternoonEntryBefore) {
        shiftBlock = 2;
        targetStartStr = b2StartStr;
        targetEndStr = b2EndStr;
      } else if (actualMins <= b2Start) {
        // Cualquier salida antes o al inicio del 2do turno (ej. 12:55, 13:00, 13:20) pertenece al 1er turno!
        shiftBlock = 1;
        targetStartStr = b1StartStr;
        targetEndStr = b1EndStr;
      } else {
        // Si no había entrada tarde registrada pero sale pasadas las 16:30, comparar proximidad
        const distToBlock1End = Math.abs(actualMins - b1End);
        const distToBlock2End = Math.abs(actualMins - b2End);
        if (distToBlock2End < distToBlock1End) {
          shiftBlock = 2;
          targetStartStr = b2StartStr;
          targetEndStr = b2EndStr;
        } else {
          shiftBlock = 1;
          targetStartStr = b1StartStr;
          targetEndStr = b1EndStr;
        }
      }
    }
  }

  let status: RRHHCheckInRecord['status'] = 'on_time';
  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;

  if (mode === 'entry') {
    const targetStartMins = parseTimeToMinutesSafe(targetStartStr);
    const diff = actualMins !== null && targetStartMins !== null ? actualMins - targetStartMins : 0;
    lateMinutes = diff > 0 ? diff : 0;
    if (isWrongBranch) {
      status = 'wrong_branch';
    } else if (diff > toleranceMinutes) {
      status = 'late';
    }
  } else {
    const targetEndMins = parseTimeToMinutesSafe(targetEndStr);
    const earlyDiff = actualMins !== null && targetEndMins !== null ? targetEndMins - actualMins : 0;
    earlyLeaveMinutes = earlyDiff > 0 ? earlyDiff : 0;
    if (isWrongBranch) {
      status = 'wrong_branch';
    } else if (earlyDiff > toleranceMinutes) {
      status = 'early_exit';
    }
  }

  return {
    status,
    expectedBranch,
    expectedStart: targetStartStr,
    expectedEnd: targetEndStr,
    lateMinutes,
    earlyLeaveMinutes,
    shiftBlock,
    isSplitShift,
    isUnscheduled: false,
  };
}

const normEmpKey = (s?: string): string =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export function findLegajoForCheckIn(
  chk: RRHHCheckInRecord,
  legajos: RRHHEmployeeRecord[]
): RRHHEmployeeRecord | undefined {
  const email = (chk.employeeEmail || '').toLowerCase().trim();
  const id = (chk.employeeId || '').trim();
  const nameKey = normEmpKey(chk.employeeName);

  return (
    legajos.find((l) => id && (l.employeeId === id || l.id === id)) ||
    legajos.find((l) => email && (l.email || '').toLowerCase().trim() === email) ||
    legajos.find(
      (l) =>
        nameKey &&
        (normEmpKey(l.fullName) === nameKey || normEmpKey(l.name) === nameKey)
    )
  );
}

/**
 * Re-evalúa dinámicamente un fichaje existente contra el horario vigente de ese día/período
 * y las reglas corregidas de horario cortado. Así, tanto registros históricos como nuevos
 * muestran puntualidad real en RRHHView, AdminRRHHTab y RRHHDashboardTab.
 */
export function normalizeCheckInWithSchedule(
  chk: RRHHCheckInRecord,
  legajos: RRHHEmployeeRecord[],
  branches: BranchLocation[],
  toleranceMinutes = 10,
  allCheckIns?: RRHHCheckInRecord[]
): RRHHCheckInRecord & { isUnscheduled?: boolean; shiftBlock?: 1 | 2; isSplitShift?: boolean } {
  const legajo = findLegajoForCheckIn(chk, legajos);
  if (!legajo || !chk.dateStr || !chk.timeStr) {
    return chk;
  }

  const daySchedule = resolvePeriodAwareDaySchedule(legajo, chk.dateStr, branches);
  const sameDayPunches = (allCheckIns || []).filter(
    (other) =>
      other.dateStr === chk.dateStr &&
      ((chk.employeeId && other.employeeId === chk.employeeId) ||
        (chk.employeeEmail &&
          other.employeeEmail &&
          other.employeeEmail.toLowerCase() === chk.employeeEmail.toLowerCase()) ||
        normEmpKey(other.employeeName) === normEmpKey(chk.employeeName))
  );

  const evalRes = evaluateCheckInAgainstSchedule({
    mode: chk.type === 'exit' ? 'exit' : 'entry',
    actualTimeStr: chk.timeStr,
    actualBranch: chk.branch,
    daySchedule,
    fallbackBranch: legajo.assignedBranch,
    fallbackStart: legajo.scheduledStart,
    fallbackEnd: legajo.scheduledEnd,
    toleranceMinutes,
    sameDayPunches,
  });

  return {
    ...chk,
    expectedBranch: evalRes.expectedBranch || chk.expectedBranch,
    expectedStart: evalRes.expectedStart || chk.expectedStart,
    expectedEnd: evalRes.expectedEnd || chk.expectedEnd,
    status: evalRes.status,
    lateMinutes: chk.type === 'exit' ? undefined : evalRes.lateMinutes,
    earlyLeaveMinutes: chk.type === 'exit' ? evalRes.earlyLeaveMinutes : undefined,
    isUnscheduled: evalRes.isUnscheduled,
    shiftBlock: evalRes.shiftBlock,
    isSplitShift: evalRes.isSplitShift,
  };
}
