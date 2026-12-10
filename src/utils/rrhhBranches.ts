import { BranchLocation, EmployeeAccount, RRHHEmployeeRecord, RRHHScheduleEntry, UserSession } from '../types';

export const DEFAULT_UNIFIED_BRANCH_NAMES = [
  'Pampero Ciudad de Mendoza',
  'Pampero Luján de Cuyo',
  'Pampero Maipú',
] as const;

const FALLBACK_BRANCHES: BranchLocation[] = [
  {
    id: 'mza-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'San Martín 477',
    zone: 'Ciudad de Mendoza',
    phone: '261 527-6713',
    openingHours: 'Lunes a Viernes 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30',
  },
  {
    id: 'mza-lujan',
    name: 'Pampero Luján de Cuyo',
    address: 'Patricios 384',
    zone: 'Luján de Cuyo',
    phone: '261 527-6713',
    openingHours: 'Lunes a Viernes 08:30 a 12:30 y 16:30 a 20:30, Sábados 09:00 a 13:00',
  },
  {
    id: 'mza-maipu',
    name: 'Pampero Maipú',
    address: 'Pescara 250',
    zone: 'Maipú',
    phone: '261 527-6713',
    openingHours: 'Lunes a Viernes 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30',
  },
];

function stripAccents(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function normalizeBranchKey(raw?: string): string {
  return stripAccents(raw || '')
    .replace(/pampero/g, '')
    .replace(/\bde\s+mendoza\b/g, '')
    .replace(/\bde\s+cuyo\b/g, '')
    .replace(/\bgran\s+mendoza\b/g, '')
    .replace(/\bsucursal\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function branchMatches(recordBranch?: string, targetBranch?: string): boolean {
  const target = (targetBranch || '').trim();
  if (!target || ['todas', 'todos', 'all'].includes(target.toLowerCase())) return true;
  const a = normalizeBranchKey(recordBranch);
  const b = normalizeBranchKey(target);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function normalizeKnownCase(rawName: string): string {
  const key = normalizeBranchKey(rawName);
  if (key === 'maipu') return 'Pampero Maipú';
  if (key === 'ciudad' || key === 'mendoza' || key === 'capital') return 'Pampero Ciudad de Mendoza';
  if (key === 'lujan') return 'Pampero Luján de Cuyo';
  return rawName.trim();
}

/**
 * Devuelve una etiqueta corta y clara para mostrar en badges de tarjetas Kanban
 * sin repetir el prefijo "Pampero " cuando ya estamos dentro del sistema Pampero.
 */
export function formatCompactBranchLabel(rawName?: string, fallback = 'Maipú'): string {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return fallback;
  const withoutBrand = trimmed
    .replace(/^(?:pampero\s*[-–·]?\s*)+/i, '')
    .replace(/^(?:suc(?:ursal)?\.?\s*)+/i, '')
    .trim();
  return withoutBrand || trimmed;
}

export function getConfiguredBranchList(branches?: BranchLocation[]): BranchLocation[] {
  const source = Array.isArray(branches) && branches.length > 0 ? branches : FALLBACK_BRANCHES;
  const seen = new Set<string>();
  const unique: BranchLocation[] = [];

  source.forEach((b) => {
    const rawName = (b.name || (b as any).branchName || b.zone || '').trim();
    if (!rawName) return;
    const cleanName = normalizeKnownCase(rawName);
    const key = normalizeBranchKey(cleanName) || stripAccents(cleanName);
    if (seen.has(key)) return;
    seen.add(key);
    unique.push({ ...b, name: cleanName });
  });

  return unique.length > 0 ? unique : FALLBACK_BRANCHES;
}

export function getConfiguredBranchNames(branches?: BranchLocation[]): string[] {
  return getConfiguredBranchList(branches).map((b) => b.name);
}

export function isRotativeBranch(raw?: string): boolean {
  const norm = stripAccents(raw || '');
  return (
    !norm ||
    norm === 'rotativo' ||
    norm === 'sin local fijo' ||
    norm === 'sin asignar' ||
    norm === 'segun horarios rrhh'
  );
}

/**
 * Mapea nombres heredados ('Maipú', 'Ciudad', 'Luján', 'PAMPERO MAIPU') al nombre exacto cargado en Sucursales
 * sin duplicar sucursales en listas ni leyendas.
 */
export function resolveConfiguredBranchName(
  rawName: string | undefined,
  branches?: BranchLocation[],
  allowTodas = true
): string {
  const list = getConfiguredBranchList(branches);
  const trimmed = (rawName || '').trim();
  if (!trimmed) return allowTodas ? 'Rotativo' : list[0]?.name || 'Pampero Maipú';

  const norm = stripAccents(trimmed);
  if (norm === 'franco' || norm === 'vacaciones') return trimmed;
  if (norm === 'rotativo' || norm === 'sin local fijo') {
    return allowTodas ? 'Rotativo' : list[0]?.name || 'Pampero Maipú';
  }
  if (norm === 'todas' || norm === 'todos') {
    return allowTodas ? 'Todas' : list[0]?.name || 'Pampero Maipú';
  }

  // 1. Coincidencia exacta ignorando mayúsculas/acentos
  const exact = list.find((b) => stripAccents(b.name) === norm);
  if (exact) return exact.name;

  // 2. Coincidencia por clave normalizada de sucursal
  const rawKey = normalizeBranchKey(trimmed);
  if (rawKey) {
    const byKey = list.find((b) => {
      const bKey = normalizeBranchKey(b.name) || normalizeBranchKey(b.zone || b.city);
      return bKey === rawKey || bKey.includes(rawKey) || rawKey.includes(bKey);
    });
    if (byKey) return byKey.name;
  }

  // 3. Coincidencia por palabra clave o inclusión (ej: "Maipú" -> "Pampero Maipú")
  const tokens = norm
    .replace(/^pampero\s+/i, '')
    .split(/\s+/)
    .filter((t) => t.length >= 4);

  const partial = list.find((b) => {
    const bNorm = stripAccents(b.name);
    const zNorm = stripAccents(b.zone || b.city || '');
    if (bNorm.includes(norm) || norm.includes(bNorm)) return true;
    return tokens.some((tok) => bNorm.includes(tok) || zNorm.includes(tok));
  });

  if (partial) return partial.name;
  return trimmed;
}

export function findConfiguredBranch(
  branchName: string | undefined,
  branches?: BranchLocation[]
): BranchLocation | undefined {
  const list = getConfiguredBranchList(branches);
  const resolved = resolveConfiguredBranchName(branchName, list, true);
  return list.find((b) => stripAccents(b.name) === stripAccents(resolved));
}

export interface ParsedBranchSchedule {
  rawText: string;
  openDays: string[]; // ej: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
  morningShift?: { start: string; end: string };
  afternoonShift?: { start: string; end: string };
  fullShift: { start: string; end: string };
  saturdayShift?: { start: string; end: string };
  sundayShift?: { start: string; end: string };
}

function padHHMM(h: string, m: string): string {
  return `${String(Number(h)).padStart(2, '0')}:${String(Number(m)).padStart(2, '0')}`;
}

function extractTimeRanges(text: string): Array<{ start: string; end: string }> {
  const ranges: Array<{ start: string; end: string }> = [];
  const regex = /(\d{1,2})[:.](\d{2})\s*(?:a|hasta|-|–)\s*(\d{1,2})[:.](\d{2})/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    ranges.push({
      start: padHHMM(match[1], match[2]),
      end: padHHMM(match[3], match[4]),
    });
  }
  return ranges;
}

export function parseBranchOpeningHours(branch?: BranchLocation): ParsedBranchSchedule {
  const rawText =
    branch?.openingHours?.trim() ||
    branch?.hours?.trim() ||
    'Lunes a Viernes de 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30';

  const norm = stripAccents(rawText);
  const openDays: string[] = [];

  if (norm.includes('lunes a sabado')) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb');
  } else if (norm.includes('lunes a domingo')) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom');
  } else {
    if (norm.includes('lunes') || norm.includes('lun')) openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie');
    if (norm.includes('sabado') || norm.includes('sab')) {
      if (!openDays.includes('Sáb')) openDays.push('Sáb');
    }
    if (norm.includes('domingo') && !norm.includes('cerrado')) {
      if (!openDays.includes('Dom')) openDays.push('Dom');
    }
  }
  if (openDays.length === 0) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb');
  }

  // Separar parte de semana vs sábado
  const satSplit = rawText.split(/s[aá]bados?/i);
  const weekdayPart = satSplit[0] || rawText;
  const satPart = satSplit[1] || '';

  const weekdayRanges = extractTimeRanges(weekdayPart);
  const satRanges = extractTimeRanges(satPart);

  let morningShift: { start: string; end: string } | undefined;
  let afternoonShift: { start: string; end: string } | undefined;
  let fullShift = { start: '08:30', end: '20:30' };

  if (weekdayRanges.length >= 2) {
    morningShift = weekdayRanges[0];
    afternoonShift = weekdayRanges[1];
    fullShift = {
      start: weekdayRanges[0].start,
      end: weekdayRanges[weekdayRanges.length - 1].end,
    };
  } else if (weekdayRanges.length === 1) {
    morningShift = weekdayRanges[0];
    fullShift = weekdayRanges[0];
  }

  const saturdayShift =
    satRanges.length > 0
      ? { start: satRanges[0].start, end: satRanges[satRanges.length - 1].end }
      : openDays.includes('Sáb')
        ? { start: '09:00', end: '13:30' }
        : undefined;

  return {
    rawText,
    openDays,
    morningShift,
    afternoonShift,
    fullShift,
    saturdayShift,
  };
}

export function buildWeeklyScheduleFromBranch(
  branch: BranchLocation,
  mode: 'full' | 'morning' | 'afternoon' = 'full'
): {
  weeklySchedule: Record<string, RRHHScheduleEntry>;
  workDays: string[];
  scheduledStart: string;
  scheduledEnd: string;
} {
  const parsed = parseBranchOpeningHours(branch);
  const weekdayShift =
    mode === 'morning' && parsed.morningShift
      ? parsed.morningShift
      : mode === 'afternoon' && parsed.afternoonShift
        ? parsed.afternoonShift
        : parsed.fullShift;

  const weeklySchedule: Record<string, RRHHScheduleEntry> = {};
  const allDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  allDays.forEach((d) => {
    if (!parsed.openDays.includes(d)) {
      weeklySchedule[d] = { branch: 'Franco', isOffDay: true };
    } else if (d === 'Sáb' && parsed.saturdayShift) {
      weeklySchedule[d] = {
        branch: branch.name,
        startTime: parsed.saturdayShift.start,
        endTime: parsed.saturdayShift.end,
        isOffDay: false,
      };
    } else {
      weeklySchedule[d] = {
        branch: branch.name,
        startTime: weekdayShift.start,
        endTime: weekdayShift.end,
        isOffDay: false,
      };
    }
  });

  return {
    weeklySchedule,
    workDays: parsed.openDays,
    scheduledStart: weekdayShift.start,
    scheduledEnd: weekdayShift.end,
  };
}

export function normalizeLegajoBranch(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[]
): RRHHEmployeeRecord {
  const resolvedBase = resolveConfiguredBranchName(legajo.assignedBranch, branches, true);
  return {
    ...legajo,
    assignedBranch: resolvedBase,
  };
}

/**
 * Resuelve la sucursal concreta a la que pertenece una Cuenta Sucursal ("Suc. Maipú", "Suc. Ciudad", etc.).
 */
export function resolveBranchSessionLocation(
  session: UserSession | null | undefined,
  employees: EmployeeAccount[] = [],
  branches?: BranchLocation[]
): string {
  if (!session) return '';
  const list = getConfiguredBranchList(branches);
  const cleanEmail = String(session.email || '').toLowerCase().trim();
  const matched = employees.find(
    (e) =>
      (session.id && e.id === session.id) ||
      (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
  );

  const candidates = [
    matched?.branch,
    session.branch,
    matched?.name,
    session.name,
    session.clientData?.fullName,
    session.email,
  ].filter(Boolean) as string[];

  for (const cand of candidates) {
    if (isRotativeBranch(cand) || stripAccents(cand) === 'todas' || stripAccents(cand) === 'todos') {
      continue;
    }
    const resolved = resolveConfiguredBranchName(cand, list, false);
    const hit = list.find((b) => stripAccents(b.name) === stripAccents(resolved));
    if (hit) return hit.name;
    const normCand = stripAccents(cand);
    if (normCand.includes('maip')) return normalizeKnownCase('Maipú');
    if (normCand.includes('luj')) return normalizeKnownCase('Luján');
    if (normCand.includes('ciudad') || normCand.includes('capital') || normCand.includes('centro')) {
      return normalizeKnownCase('Ciudad');
    }
  }

  return '';
}

export interface ScheduledBranchCollaboratorOption {
  name: string;
  shiftLabel?: string;
  source: 'override' | 'weekly' | 'default' | 'admin';
  roleLabel?: string;
}

const WEEKDAY_KEYS_LOCAL = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

/**
 * Cruza los colaboradores activos con los horarios de RRHH para una sucursal y fecha dadas.
 * Devuelve:
 * - scheduledAtBranch: quienes tienen turno asignado hoy en esa sucursal (excepción por fecha, plantilla semanal o base fija no rotativa).
 * - adminsAndManagers: administradores y encargados generales (siempre autorizados en cualquier local).
 * - otherCollaborators: resto del equipo (disponible para reemplazos / cambios de turno).
 */
export function getBranchScheduledCollaborators(params: {
  branchName: string;
  dateStr: string;
  employees: EmployeeAccount[];
  legajos: RRHHEmployeeRecord[];
  allCollaborators: string[];
  branches?: BranchLocation[];
}): {
  scheduledAtBranch: ScheduledBranchCollaboratorOption[];
  adminsAndManagers: ScheduledBranchCollaboratorOption[];
  otherCollaborators: string[];
} {
  const { branchName, dateStr, employees, legajos, allCollaborators, branches } = params;
  const list = getConfiguredBranchList(branches);
  const dt = new Date(`${dateStr}T12:00:00`);
  const dayKey = isNaN(dt.getTime()) ? 'Lun' : WEEKDAY_KEYS_LOCAL[dt.getDay()];

  const normPerson = (s?: string) => stripAccents(s || '').replace(/\s+/g, ' ');

  const findEmp = (name: string) => {
    const n = normPerson(name);
    return employees.find(
      (e) =>
        !e.isBranchAccount &&
        (normPerson(e.name) === n || normPerson(e.sellerName) === n || normPerson(e.email) === n)
    );
  };

  const findLegajo = (name: string, emp?: EmployeeAccount) => {
    const n = normPerson(name);
    const empEmail = emp ? normPerson(emp.email) : '';
    return legajos.find(
      (l) =>
        (emp?.id && (l.employeeId === emp.id || l.id === emp.id)) ||
        (empEmail && normPerson(l.email) === empEmail) ||
        normPerson(l.fullName) === n ||
        normPerson(l.name) === n
    );
  };

  const scheduledAtBranch: ScheduledBranchCollaboratorOption[] = [];
  const adminsAndManagers: ScheduledBranchCollaboratorOption[] = [];
  const otherCollaborators: string[] = [];
  const used = new Set<string>();

  allCollaborators.forEach((collabName) => {
    const key = normPerson(collabName);
    if (!key || used.has(key)) return;
    used.add(key);

    const emp = findEmp(collabName);
    const legajo = findLegajo(collabName, emp);

    const isAdminOrGeneralManager = Boolean(
      key.includes('joaquin nievas') ||
        emp?.sellerRole === 'admin' ||
        emp?.sellerRole === 'encargado' ||
        stripAccents(emp?.email || '') === 'joaquinnievass20@gmail.com'
    );

    // 1. Verificar vacaciones activas en RRHH
    const onVacation = Boolean(
      legajo?.vacations?.some(
        (v) =>
          v.status !== 'finalizada' &&
          v.status !== 'cancelada' &&
          v.startDate <= dateStr &&
          v.endDate >= dateStr
      )
    );

    if (onVacation) {
      if (isAdminOrGeneralManager) {
        adminsAndManagers.push({ name: collabName, source: 'admin', roleLabel: 'Admin / Encargado' });
      } else {
        otherCollaborators.push(collabName);
      }
      return;
    }

    // 2. Excepción por fecha exacta en RRHH
    const dateOverride = legajo?.dateSchedules?.[dateStr];
    if (dateOverride) {
      const resolvedB = resolveConfiguredBranchName(dateOverride.branch, list, true);
      const isOff = Boolean(dateOverride.isOffDay) || stripAccents(resolvedB) === 'franco';
      if (!isOff && branchName && branchMatches(resolvedB, branchName)) {
        const shiftLabel =
          dateOverride.startTime && dateOverride.endTime
            ? `${dateOverride.startTime}–${dateOverride.endTime}`
            : undefined;
        scheduledAtBranch.push({ name: collabName, shiftLabel, source: 'override' });
        return;
      }
      if (isAdminOrGeneralManager) {
        adminsAndManagers.push({ name: collabName, source: 'admin', roleLabel: 'Admin / Encargado' });
      } else {
        otherCollaborators.push(collabName);
      }
      return;
    }

    // 3. Plantilla semanal en RRHH
    const weeklyEntry = legajo?.weeklySchedule?.[dayKey];
    if (weeklyEntry) {
      const resolvedB = resolveConfiguredBranchName(weeklyEntry.branch, list, true);
      const isOff = Boolean(weeklyEntry.isOffDay) || stripAccents(resolvedB) === 'franco';
      if (!isOff && branchName && branchMatches(resolvedB, branchName)) {
        const shiftLabel =
          weeklyEntry.startTime && weeklyEntry.endTime
            ? `${weeklyEntry.startTime}–${weeklyEntry.endTime}`
            : undefined;
        scheduledAtBranch.push({ name: collabName, shiftLabel, source: 'weekly' });
        return;
      }
      if (isAdminOrGeneralManager) {
        adminsAndManagers.push({ name: collabName, source: 'admin', roleLabel: 'Admin / Encargado' });
      } else {
        otherCollaborators.push(collabName);
      }
      return;
    }

    // 4. Si es Admin o Encargado General, siempre autorizado
    if (isAdminOrGeneralManager) {
      adminsAndManagers.push({
        name: collabName,
        source: 'admin',
        roleLabel: emp?.sellerRole === 'encargado' ? 'Encargado General' : 'Administrador',
      });
      return;
    }

    // 5. Fallback: solo si tiene un local fijo (NO Rotativo y NO Todas) y hoy es día laboral
    const rawAssigned = legajo?.assignedBranch || emp?.branch || '';
    const isFixedBranch =
      Boolean(rawAssigned) &&
      !isRotativeBranch(rawAssigned) &&
      stripAccents(rawAssigned) !== 'todas' &&
      stripAccents(rawAssigned) !== 'todos';

    if (isFixedBranch && branchName && branchMatches(rawAssigned, branchName)) {
      const workDays =
        legajo?.workDays && legajo.workDays.length > 0
          ? legajo.workDays
          : ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      if (workDays.includes(dayKey)) {
        const shiftLabel =
          legajo?.scheduledStart && legajo?.scheduledEnd
            ? `${legajo.scheduledStart}–${legajo.scheduledEnd}`
            : undefined;
        scheduledAtBranch.push({ name: collabName, shiftLabel, source: 'default' });
        return;
      }
    }

    otherCollaborators.push(collabName);
  });

  return { scheduledAtBranch, adminsAndManagers, otherCollaborators };
}
