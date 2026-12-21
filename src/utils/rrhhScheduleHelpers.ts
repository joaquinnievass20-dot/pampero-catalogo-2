import {
  BranchLocation,
  EmployeeAccount,
  RRHHEmployeeRecord,
  RRHHScheduleEntry,
  RRHHVacationEntry,
} from '../types';
import {
  calcHHMMDurationMinutes,
  findConfiguredBranch,
  parseBranchOpeningHours,
} from './rrhhBranches';

export const DEFAULT_HALF_DAY_FRANCO_HOURS = 4;

function normalizeKey(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreRecordRichness(rec: RRHHEmployeeRecord): number {
  let score = 0;
  if (rec.employeeId) score += 20;
  if (rec.email && rec.email.includes('@')) score += 15;
  if (rec.updatedAt) {
    const ts = Date.parse(rec.updatedAt);
    if (!Number.isNaN(ts)) score += Math.min(50, Math.floor(ts / 1e11));
  }
  score += Object.keys(rec.dateSchedules || {}).length * 3;
  score += Object.keys(rec.weeklySchedule || {}).length;
  score += (rec.vacations || []).length * 4;
  if (rec.dniOrCuil) score += 2;
  if (rec.phone) score += 2;
  if (rec.francoHours && rec.francoHours > 0) score += 2;
  return score;
}

function mergeVacations(
  a: RRHHVacationEntry[] = [],
  b: RRHHVacationEntry[] = []
): RRHHVacationEntry[] {
  const seen = new Set<string>();
  const out: RRHHVacationEntry[] = [];
  [...a, ...b].forEach((v) => {
    const k = `${v.startDate}|${v.endDate}|${v.status}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(v);
  });
  return out;
}

function mergeTwoLegajos(
  primary: RRHHEmployeeRecord,
  secondary: RRHHEmployeeRecord
): RRHHEmployeeRecord {
  const keepPrimary = scoreRecordRichness(primary) >= scoreRecordRichness(secondary);
  const winner = keepPrimary ? primary : secondary;
  const loser = keepPrimary ? secondary : primary;

  return {
    ...loser,
    ...winner,
    id: winner.id,
    employeeId: winner.employeeId || loser.employeeId,
    fullName: winner.fullName || loser.fullName,
    email: winner.email || loser.email,
    assignedBranch: winner.assignedBranch || loser.assignedBranch,
    dailyHours: winner.dailyHours ?? loser.dailyHours,
    francoHours: winner.francoHours ?? loser.francoHours,
    customFieldValues: {
      ...(loser.customFieldValues || {}),
      ...(winner.customFieldValues || {}),
    },
    weeklySchedule: {
      ...(loser.weeklySchedule || {}),
      ...(winner.weeklySchedule || {}),
    },
    dateSchedules: {
      ...(loser.dateSchedules || {}),
      ...(winner.dateSchedules || {}),
    },
    vacations: mergeVacations(winner.vacations, loser.vacations),
  };
}

/**
 * Deduplica el plantel de RRHH para evitar que un mismo colaborador aparezca varias veces
 * en el mismo día del calendario (ej. múltiples legajos legacy para la misma persona por email,
 * employeeId o nombre completo normalizado). También excluye colaboradores inactivos si se pasa `employees`.
 */
export function deduplicateRRHHRoster(
  records: RRHHEmployeeRecord[],
  employees?: EmployeeAccount[]
): RRHHEmployeeRecord[] {
  const inactiveIds = new Set<string>();
  const inactiveEmails = new Set<string>();
  const inactiveNames = new Set<string>();

  if (Array.isArray(employees)) {
    employees.forEach((emp) => {
      if (emp.active === false) {
        if (emp.id) inactiveIds.add(emp.id);
        const em = normalizeKey(emp.email);
        if (em) inactiveEmails.add(em);
        const nm = normalizeKey(emp.name);
        if (nm) inactiveNames.add(nm);
      }
    });
  }

  const deduped: RRHHEmployeeRecord[] = [];
  const indexByEmpId = new Map<string, number>();
  const indexByEmail = new Map<string, number>();
  const indexByName = new Map<string, number>();

  (records || []).forEach((rec) => {
    if (!rec) return;
    const cleanName = normalizeKey(rec.fullName || rec.name);
    const cleanEmail = normalizeKey(rec.email);
    const empId = String(rec.employeeId || '').trim();

    if (!cleanName && !cleanEmail) return;
    if (
      (empId && inactiveIds.has(empId)) ||
      (cleanEmail && inactiveEmails.has(cleanEmail)) ||
      (!cleanEmail && cleanName && inactiveNames.has(cleanName))
    ) {
      return;
    }

    let existingIdx: number | undefined;
    if (empId && indexByEmpId.has(empId)) {
      existingIdx = indexByEmpId.get(empId);
    } else if (cleanEmail && indexByEmail.has(cleanEmail)) {
      existingIdx = indexByEmail.get(cleanEmail);
    } else if (cleanName && indexByName.has(cleanName)) {
      existingIdx = indexByName.get(cleanName);
    }

    if (existingIdx !== undefined) {
      const merged = mergeTwoLegajos(deduped[existingIdx], rec);
      deduped[existingIdx] = merged;
      if (merged.employeeId) indexByEmpId.set(merged.employeeId, existingIdx);
      const mEmail = normalizeKey(merged.email);
      if (mEmail) indexByEmail.set(mEmail, existingIdx);
      const mName = normalizeKey(merged.fullName || merged.name);
      if (mName) indexByName.set(mName, existingIdx);
      return;
    }

    const nextIdx = deduped.length;
    deduped.push(rec);
    if (empId) indexByEmpId.set(empId, nextIdx);
    if (cleanEmail) indexByEmail.set(cleanEmail, nextIdx);
    if (cleanName) indexByName.set(cleanName, nextIdx);
  });

  return deduped.sort((a, b) =>
    (a.fullName || '').localeCompare(b.fullName || '', 'es', { sensitivity: 'base' })
  );
}

/**
 * Formatea un nombre corto para las celdas del calendario de equipo.
 * Si dos personas distintas comparten el mismo primer nombre (ej. "Agustina López" y "Agustina Ruiz"),
 * muestra la inicial del apellido ("Agustina L." / "Agustina R.") para que no parezcan duplicados.
 */
export function formatCalendarShortName(
  rec: RRHHEmployeeRecord,
  roster: RRHHEmployeeRecord[]
): string {
  const full = String(rec.fullName || rec.name || '').trim();
  if (!full) return 'Colaborador';
  const parts = full.split(/\s+/).filter(Boolean);
  const first = parts[0] || full;
  const firstNorm = normalizeKey(first);

  const sameFirstCount = (roster || []).filter((other) => {
    const oParts = String(other.fullName || other.name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return normalizeKey(oParts[0]) === firstNorm;
  }).length;

  if (sameFirstCount > 1 && parts.length > 1) {
    const secondInitial = parts[1].charAt(0).toUpperCase();
    return `${first} ${secondInitial}.`;
  }
  return first;
}

/**
 * Devuelve la cantidad de horas de franco aplicables para una entrada o colaborador.
 * Por defecto es 4 hs (medio día), ya que no se trabajan domingos y los francos son medios días.
 */
export function resolveEffectiveFrancoHours(
  entry?: Pick<RRHHScheduleEntry, 'francoHours' | 'isHalfDayOff' | 'isOffDay' | 'francoPeriod'> | null,
  legajo?: Pick<RRHHEmployeeRecord, 'francoHours' | 'dailyHours'> | null
): number {
  if (typeof entry?.francoHours === 'number' && Number.isFinite(entry.francoHours) && entry.francoHours > 0) {
    return Math.round(entry.francoHours * 10) / 10;
  }
  if (typeof legajo?.francoHours === 'number' && Number.isFinite(legajo.francoHours) && legajo.francoHours > 0) {
    return Math.round(legajo.francoHours * 10) / 10;
  }
  return DEFAULT_HALF_DAY_FRANCO_HOURS;
}

/**
 * Construye una entrada de calendario para Medio Franco (Mañana / Tarde / Por Horas) o Franco Completo.
 */
export function buildFrancoScheduleEntry(params: {
  branchName: string;
  branches?: BranchLocation[];
  period: 'manana' | 'tarde' | 'completo' | 'custom';
  francoHours: number;
  baseStart?: string;
  baseEnd?: string;
  baseSecondStart?: string;
  baseSecondEnd?: string;
  baseDailyHours?: number;
  dateStr?: string;
}): RRHHScheduleEntry {
  const safeFrancoHours =
    Number.isFinite(params.francoHours) && params.francoHours > 0
      ? Math.min(16, Math.round(params.francoHours * 10) / 10)
      : DEFAULT_HALF_DAY_FRANCO_HOURS;

  if (params.period === 'completo') {
    return {
      ...(params.dateStr ? { date: params.dateStr } : {}),
      branch: 'Franco',
      isOffDay: true,
      isHalfDayOff: false,
      francoPeriod: 'completo',
      francoHours: safeFrancoHours,
      isCustom: true,
    };
  }

  const branchObj = findConfiguredBranch(params.branchName, params.branches);
  const parsed = branchObj ? parseBranchOpeningHours(branchObj) : null;
  const resolvedBranch = branchObj?.name || params.branchName || 'Pampero Maipú';

  if (params.period === 'manana') {
    // Franco por la mañana -> trabaja turno tarde
    const aftStart =
      params.baseSecondStart || parsed?.afternoonShift?.start || '16:30';
    const aftEnd =
      params.baseSecondEnd || parsed?.afternoonShift?.end || '20:30';
    const workedHours = Math.max(
      0.5,
      Math.round((calcHHMMDurationMinutes(aftStart, aftEnd) / 60) * 10) / 10 || 4
    );
    return {
      ...(params.dateStr ? { date: params.dateStr } : {}),
      branch: resolvedBranch,
      startTime: aftStart,
      endTime: aftEnd,
      dailyHours: workedHours,
      isOffDay: false,
      isHalfDayOff: true,
      francoPeriod: 'manana',
      francoHours: safeFrancoHours,
      isCustom: true,
    };
  }

  if (params.period === 'tarde') {
    // Franco por la tarde -> trabaja turno mañana
    const mornStart = params.baseStart || parsed?.morningShift?.start || '08:30';
    const mornEnd =
      (params.baseSecondStart ? params.baseEnd : undefined) ||
      parsed?.morningShift?.end ||
      '13:00';
    const workedHours = Math.max(
      0.5,
      Math.round((calcHHMMDurationMinutes(mornStart, mornEnd) / 60) * 10) / 10 || 4
    );
    return {
      ...(params.dateStr ? { date: params.dateStr } : {}),
      branch: resolvedBranch,
      startTime: mornStart,
      endTime: mornEnd,
      dailyHours: workedHours,
      isOffDay: false,
      isHalfDayOff: true,
      francoPeriod: 'tarde',
      francoHours: safeFrancoHours,
      isCustom: true,
    };
  }

  // period === 'custom': descuenta `francoHours` de la jornada habitual
  const fullDayHours =
    params.baseDailyHours && params.baseDailyHours > 0
      ? params.baseDailyHours
      : parsed?.effectiveWeekdayHours || 8;
  const remainingWorkHours = Math.max(0, Math.round((fullDayHours - safeFrancoHours) * 10) / 10);

  if (remainingWorkHours <= 0) {
    return {
      ...(params.dateStr ? { date: params.dateStr } : {}),
      branch: 'Franco',
      isOffDay: true,
      isHalfDayOff: false,
      francoPeriod: 'completo',
      francoHours: safeFrancoHours,
      isCustom: true,
    };
  }

  return {
    ...(params.dateStr ? { date: params.dateStr } : {}),
    branch: resolvedBranch,
    startTime: params.baseStart || parsed?.morningShift?.start || '08:30',
    endTime: params.baseEnd || parsed?.morningShift?.end || '13:00',
    dailyHours: remainingWorkHours,
    isOffDay: false,
    isHalfDayOff: true,
    francoPeriod: 'custom',
    francoHours: safeFrancoHours,
    isCustom: true,
  };
}

/**
 * Etiqueta legible del estado de franco de una entrada (para celdas, tooltips y cobertura del día).
 */
export function formatFrancoBadgeLabel(
  entry: RRHHScheduleEntry,
  legajo?: Pick<RRHHEmployeeRecord, 'francoHours' | 'dailyHours'> | null
): string | null {
  if (entry.isHalfDayOff && !entry.isOffDay) {
    const hrs = resolveEffectiveFrancoHours(entry, legajo);
    const hrsStr = Number.isInteger(hrs) ? String(hrs) : String(hrs).replace('.', ',');
    if (entry.francoPeriod === 'manana') return `½ Franco Mñn (${hrsStr}h)`;
    if (entry.francoPeriod === 'tarde') return `½ Franco Tde (${hrsStr}h)`;
    return `Franco ${hrsStr}h`;
  }
  if (entry.isOffDay || String(entry.branch || '').toLowerCase() === 'franco') {
    if (entry.francoHours && entry.francoHours > 0) {
      const hrsStr = Number.isInteger(entry.francoHours)
        ? String(entry.francoHours)
        : String(entry.francoHours).replace('.', ',');
      return `Franco (${hrsStr}h)`;
    }
    return 'Franco';
  }
  return null;
}

/**
 * Aplica la misma entrada de turno o franco a múltiples fechas seleccionadas (ej. toda una semana o un grupo de días)
 * en una sola operación inmutable.
 */
export function applyScheduleEntryToDates(
  legajo: RRHHEmployeeRecord,
  dates: readonly string[],
  entryTemplate: RRHHScheduleEntry
): RRHHEmployeeRecord {
  const nextOverrides: Record<string, RRHHScheduleEntry> = {
    ...(legajo.dateSchedules || {}),
  };
  dates.forEach((dateStr) => {
    const clean = String(dateStr || '').trim();
    if (!clean) return;
    nextOverrides[clean] = {
      ...entryTemplate,
      date: clean,
      isCustom: true,
    };
  });
  return {
    ...legajo,
    dateSchedules: nextOverrides,
  };
}

/**
 * Extrae las fechas de una fila semanal (0..5) de una grilla mensual de 7 columnas (Lun..Dom).
 * Por defecto excluye domingos (`includeSunday = false`) porque el comercio trabaja de Lunes a Sábado.
 */
export function getWeekDatesFromCells(
  cells: ReadonlyArray<{ dateStr: string }>,
  weekIndex: number,
  includeSunday = false
): string[] {
  const start = weekIndex * 7;
  const slice = cells.slice(start, start + 7);
  if (slice.length === 0) return [];
  const filtered = includeSunday ? slice : slice.slice(0, 6);
  return filtered.map((c) => c.dateStr);
}
