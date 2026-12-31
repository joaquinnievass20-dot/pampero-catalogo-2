import {
  BranchLocation,
  EmployeeAccount,
  RRHHEmployeeRecord,
  RRHHScheduleEntry,
  RRHHSchedulePeriod,
  RRHHVacationEntry,
} from '../types';
import {
  buildWeeklyScheduleFromBranch,
  calcHHMMDurationMinutes,
  findConfiguredBranch,
  getConfiguredBranchList,
  parseBranchOpeningHours,
  resolveConfiguredBranchName,
} from './rrhhBranches';

export const DEFAULT_HALF_DAY_FRANCO_HOURS = 4;
const DEFAULT_WORK_DAYS_LIST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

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
  score += (rec.schedulePeriods || []).length * 6;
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

function mergeSchedulePeriods(
  primary: RRHHSchedulePeriod[] = [],
  secondary: RRHHSchedulePeriod[] = []
): RRHHSchedulePeriod[] | undefined {
  const combined = [...(secondary || []), ...(primary || [])].filter(
    (p) => Boolean(p?.startDate) && Boolean(p?.endDate)
  );
  if (combined.length === 0) return undefined;

  const byRange = new Map<string, RRHHSchedulePeriod>();
  combined.forEach((p) => {
    const key = `${p.startDate}|${p.endDate}`;
    const existing = byRange.get(key);
    if (!existing) {
      byRange.set(key, p);
      return;
    }
    const existingTs = existing.updatedAt ? Date.parse(existing.updatedAt) : 0;
    const nextTs = p.updatedAt ? Date.parse(p.updatedAt) : 0;
    if (nextTs >= existingTs) {
      byRange.set(key, p);
    }
  });

  return Array.from(byRange.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function resolveEarliestEffectiveFrom(a?: string, b?: string): string | undefined {
  const validA = a && /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : undefined;
  const validB = b && /^\d{4}-\d{2}-\d{2}$/.test(b) ? b : undefined;
  if (validA && validB) return validA <= validB ? validA : validB;
  return validA || validB;
}

function mergeTwoLegajos(
  primary: RRHHEmployeeRecord,
  secondary: RRHHEmployeeRecord
): RRHHEmployeeRecord {
  const keepPrimary = scoreRecordRichness(primary) >= scoreRecordRichness(secondary);
  const winner = keepPrimary ? primary : secondary;
  const loser = keepPrimary ? secondary : primary;
  const mergedPeriods = mergeSchedulePeriods(winner.schedulePeriods, loser.schedulePeriods);
  const mergedEffectiveFrom = resolveEarliestEffectiveFrom(
    winner.scheduleEffectiveFrom,
    loser.scheduleEffectiveFrom
  );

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
    ...(mergedEffectiveFrom ? { scheduleEffectiveFrom: mergedEffectiveFrom } : {}),
    ...(mergedPeriods ? { schedulePeriods: mergedPeriods } : {}),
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
  cells: ReadonlyArray<{ dateStr: string; inCurrentMonth?: boolean }>,
  weekIndex: number,
  includeSunday = false
): string[] {
  const start = weekIndex * 7;
  const slice = cells.slice(start, start + 7);
  if (slice.length === 0) return [];
  const filtered = includeSunday ? slice : slice.slice(0, 6);
  const inMonthOnly = filtered.filter((c) => c.inCurrentMonth !== false);
  return inMonthOnly.map((c) => c.dateStr);
}

/**
 * Construye el plantel canónico y deduplicado de RRHH combinando cuentas activas individuales
 * (`employees`) y legajos guardados en Firestore (`legajos`), resolviendo sucursales reales
 * y excluyendo cuentas genéricas de sucursal o usuarios inactivos.
 */
export function buildCanonicalRRHHRoster(
  legajos: RRHHEmployeeRecord[],
  employees: EmployeeAccount[],
  branches?: BranchLocation[]
): RRHHEmployeeRecord[] {
  const configuredBranches = getConfiguredBranchList(branches);
  const defaultBranchName = configuredBranches[0]?.name || 'Pampero Maipú';
  const result: RRHHEmployeeRecord[] = [];
  const matchedLegajoIds = new Set<string>();

  const branchAccountKeys = new Set<string>();
  (employees || []).forEach((emp) => {
    if (emp.isBranchAccount) {
      if (emp.id) branchAccountKeys.add(emp.id);
      const em = normalizeKey(emp.email);
      if (em) branchAccountKeys.add(em);
      const nm = normalizeKey(emp.name);
      if (nm) branchAccountKeys.add(nm);
    }
  });

  // Primero deduplicamos los legajos guardados para evitar elegir un duplicado viejo al cruzar con employees
  const cleanSavedLegajos = deduplicateRRHHRoster(legajos || [], employees);

  (employees || []).forEach((emp) => {
    if (emp.active === false || emp.isBranchAccount) return;
    const cleanEmail = normalizeKey(emp.email);
    const cleanName = normalizeKey(emp.name);
    const existing = cleanSavedLegajos.find(
      (l) =>
        (l.employeeId && l.employeeId === emp.id) ||
        (cleanEmail && normalizeKey(l.email) === cleanEmail) ||
        (!cleanEmail && cleanName && normalizeKey(l.fullName || l.name) === cleanName)
    );

    const rawBranch = existing?.assignedBranch || emp.branch || 'Rotativo';
    const resolvedBranch = resolveConfiguredBranchName(rawBranch, configuredBranches, true);
    const branchObj = findConfiguredBranch(resolvedBranch, configuredBranches);
    const parsedBranch = branchObj ? parseBranchOpeningHours(branchObj) : null;
    const builtDefault = branchObj ? buildWeeklyScheduleFromBranch(branchObj, 'full') : null;

    if (existing) {
      matchedLegajoIds.add(existing.id);
      result.push({
        ...existing,
        employeeId: existing.employeeId || emp.id,
        fullName: existing.fullName || emp.name,
        email: existing.email || emp.email,
        assignedBranch: resolvedBranch,
        scheduledStart: existing.scheduledStart || builtDefault?.scheduledStart || '08:30',
        scheduledEnd: existing.scheduledEnd || builtDefault?.scheduledEnd || '17:30',
        scheduledSecondStart:
          existing.scheduledSecondStart ??
          (!existing.scheduledStart ? builtDefault?.scheduledSecondStart : undefined),
        scheduledSecondEnd:
          existing.scheduledSecondEnd ??
          (!existing.scheduledEnd ? builtDefault?.scheduledEnd : undefined),
        dailyHours: existing.dailyHours,
        francoHours: existing.francoHours ?? DEFAULT_HALF_DAY_FRANCO_HOURS,
        workDays:
          Array.isArray(existing.workDays) && existing.workDays.length > 0
            ? existing.workDays
            : parsedBranch?.openDays || DEFAULT_WORK_DAYS_LIST,
        customFieldValues: existing.customFieldValues || {},
        weeklySchedule:
          existing.weeklySchedule && Object.keys(existing.weeklySchedule).length > 0
            ? existing.weeklySchedule
            : builtDefault?.weeklySchedule || {},
        dateSchedules: existing.dateSchedules || {},
        vacations: Array.isArray(existing.vacations) ? existing.vacations : [],
      });
    } else {
      const initialBranchForNew =
        emp.branch && !/^(todas|todos|all)$/i.test(emp.branch.trim())
          ? resolvedBranch
          : 'Rotativo';
      result.push({
        id: `legajo-${emp.id}`,
        employeeId: emp.id,
        fullName: emp.name,
        email: emp.email,
        assignedBranch: initialBranchForNew || 'Rotativo',
        scheduledStart: builtDefault?.scheduledStart || '08:30',
        scheduledEnd: builtDefault?.scheduledEnd || '17:30',
        scheduledSecondStart: builtDefault?.scheduledSecondStart,
        scheduledSecondEnd: builtDefault?.scheduledSecondEnd,
        dailyHours: builtDefault?.dailyHours,
        francoHours: DEFAULT_HALF_DAY_FRANCO_HOURS,
        workDays: parsedBranch?.openDays || DEFAULT_WORK_DAYS_LIST,
        position:
          emp.sellerRole === 'encargado'
            ? 'Encargado General'
            : emp.sellerRole === 'local'
              ? 'Encargado de Local'
              : 'Vendedor / Operador',
        customFieldValues: {},
        weeklySchedule: builtDefault?.weeklySchedule || {},
        dateSchedules: {},
        vacations: [],
      });
    }
  });

  cleanSavedLegajos.forEach((l) => {
    if (matchedLegajoIds.has(l.id)) return;
    const lEmail = normalizeKey(l.email);
    const lName = normalizeKey(l.fullName || l.name);
    if (
      (l.employeeId && branchAccountKeys.has(l.employeeId)) ||
      (lEmail && branchAccountKeys.has(lEmail)) ||
      (lName && branchAccountKeys.has(lName)) ||
      /^(suc\.|sucursal|ventas\s+(ciudad|maip|luj)|operador\s+(ciudad|maip|luj))/i.test(lName)
    ) {
      return;
    }
    const resolvedBranch = resolveConfiguredBranchName(
      l.assignedBranch,
      configuredBranches,
      true
    );
    const branchObj = findConfiguredBranch(resolvedBranch, configuredBranches);
    const builtDefault = branchObj ? buildWeeklyScheduleFromBranch(branchObj, 'full') : null;
    result.push({
      ...l,
      assignedBranch: resolvedBranch,
      francoHours: l.francoHours ?? DEFAULT_HALF_DAY_FRANCO_HOURS,
      vacations: Array.isArray(l.vacations) ? l.vacations : [],
      customFieldValues: l.customFieldValues || {},
      weeklySchedule:
        l.weeklySchedule && Object.keys(l.weeklySchedule).length > 0
          ? l.weeklySchedule
          : builtDefault?.weeklySchedule || {},
      dateSchedules: l.dateSchedules || {},
      workDays:
        Array.isArray(l.workDays) && l.workDays.length > 0
          ? l.workDays
          : builtDefault?.workDays || DEFAULT_WORK_DAYS_LIST,
    });
  });

  return deduplicateRRHHRoster(result, employees);
}

/**
 * Convierte todos los legajos individuales a `assignedBranch: 'Rotativo'`
 * preservando 100% de sus períodos mensuales (`schedulePeriods`), plantilla semanal,
 * excepciones por fecha (`dateSchedules`) y vacaciones.
 * Si un legajo tenía sucursal fija pero todavía no tenía `weeklySchedule` materializado,
 * lo materializa antes de pasar a Rotativo para no perder ningún turno vigente.
 */
export function convertLegajosToRotative(
  legajos: RRHHEmployeeRecord[],
  branches?: BranchLocation[]
): { updated: RRHHEmployeeRecord[]; changedLegajos: RRHHEmployeeRecord[] } {
  const configuredBranches = getConfiguredBranchList(branches);
  const changedLegajos: RRHHEmployeeRecord[] = [];

  const updated = (legajos || []).map((rec) => {
    const currentAssigned = String(rec.assignedBranch || '').trim();
    if (currentAssigned.toLowerCase() === 'rotativo') {
      return rec;
    }

    let nextWeekly = rec.weeklySchedule || {};
    if (Object.keys(nextWeekly).length === 0 && currentAssigned) {
      const oldBranchObj = findConfiguredBranch(currentAssigned, configuredBranches);
      if (oldBranchObj) {
        nextWeekly = buildWeeklyScheduleFromBranch(oldBranchObj, 'full').weeklySchedule;
      }
    }

    const nextRec: RRHHEmployeeRecord = {
      ...rec,
      assignedBranch: 'Rotativo',
      weeklySchedule: nextWeekly,
      updatedAt: new Date().toISOString(),
    };
    changedLegajos.push(nextRec);
    return nextRec;
  });

  return { updated, changedLegajos };
}

/**
 * Convierte cuentas personales de colaboradores (`!isBranchAccount`) a `branch: 'Rotativo'`
 * sin modificar jamás las cuentas compartidas de PC de sucursal (`isBranchAccount === true`).
 */
export function convertIndividualEmployeesToRotative(
  employees: EmployeeAccount[]
): { updated: EmployeeAccount[]; changedEmployees: EmployeeAccount[] } {
  const changedEmployees: EmployeeAccount[] = [];

  const updated = (employees || []).map((emp) => {
    if (!emp || emp.active === false || emp.isBranchAccount) return emp;
    if (String(emp.branch || '').trim().toLowerCase() === 'rotativo') return emp;
    const nextEmp: EmployeeAccount = {
      ...emp,
      branch: 'Rotativo',
    };
    changedEmployees.push(nextEmp);
    return nextEmp;
  });

  return { updated, changedEmployees };
}


