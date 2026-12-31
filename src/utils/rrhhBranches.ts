import { BranchHoursPeriod, BranchLocation, EmployeeAccount, RRHHEmployeeRecord, RRHHScheduleEntry, UserSession } from '../types';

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
    isPrimary: true,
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

function shiftIsoDateDays(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (isNaN(dt.getTime())) return dateStr;
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function getTodayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Resuelve el texto de horarios de apertura vigente de una sucursal para una fecha específica (`YYYY-MM-DD`).
 * Si la sucursal tiene historial (`openingHoursHistory`), devuelve el horario que regía en esa fecha,
 * evitando que un cambio futuro o actual altere retroactivamente meses/días anteriores.
 */
export function resolveBranchOpeningHoursForDate(
  branch?: BranchLocation | null,
  dateStr?: string
): string {
  if (!branch) return '';
  const fallback = (branch.openingHours || branch.hours || '').trim();
  const history = Array.isArray(branch.openingHoursHistory)
    ? branch.openingHoursHistory.filter((p) => Boolean(p?.effectiveFrom && p?.openingHours?.trim()))
    : [];
  if (history.length === 0) return fallback;

  const targetDate =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getTodayIsoLocal();

  const sorted = [...history].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const matching = sorted.filter(
    (p) => p.effectiveFrom <= targetDate && (!p.effectiveTo || targetDate <= p.effectiveTo)
  );
  if (matching.length > 0) {
    return matching[matching.length - 1].openingHours.trim();
  }

  // Si la fecha consultada es anterior al primer registro de historial, usar el más antiguo
  if (targetDate < sorted[0].effectiveFrom) {
    return sorted[0].openingHours.trim();
  }
  // Si es posterior a todos los rangos cerrados, usar el último
  return sorted[sorted.length - 1].openingHours.trim() || fallback;
}

/**
 * Devuelve una copia de la sucursal con `openingHours` / `hours` resuelto para la fecha indicada.
 */
export function resolveBranchForDate(
  branch?: BranchLocation | null,
  dateStr?: string
): BranchLocation | undefined {
  if (!branch) return undefined;
  const resolvedHours = resolveBranchOpeningHoursForDate(branch, dateStr);
  const currentHours = (branch.openingHours || branch.hours || '').trim();
  if (!resolvedHours || resolvedHours === currentHours) return branch;
  return {
    ...branch,
    openingHours: resolvedHours,
    hours: resolvedHours,
  };
}

/**
 * Registra un cambio de horario de sucursal SOLO desde `effectiveFromDate` en adelante.
 * - Congela el horario anterior para todas las fechas `< effectiveFromDate` (jamás retroactivo).
 * - Si `effectiveFromDate <= todayIso`, actualiza `branch.openingHours` inmediatamente.
 * - Si `effectiveFromDate > todayIso` (ej: desde el 1° del mes que viene), conserva `branch.openingHours`
 *   con el horario vigente hoy y guarda el nuevo horario programado en `openingHoursHistory`.
 */
export function upsertBranchOpeningHoursHistory(
  branch: BranchLocation,
  newOpeningHours: string,
  effectiveFromDate: string,
  todayIso: string = getTodayIsoLocal()
): BranchLocation {
  const cleanNew = (newOpeningHours || '').trim();
  const prevDisplay = (branch.openingHours || branch.hours || '').trim();
  const effectiveFrom =
    effectiveFromDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveFromDate)
      ? effectiveFromDate
      : todayIso;

  if (!cleanNew) return branch;

  const existingHistory: BranchHoursPeriod[] = Array.isArray(branch.openingHoursHistory)
    ? branch.openingHoursHistory
        .filter((p) => Boolean(p?.effectiveFrom && p?.openingHours?.trim()))
        .map((p) => ({ ...p }))
    : [];

  // Si aún no había historial, congelamos el horario anterior desde el origen histórico
  if (existingHistory.length === 0 && prevDisplay) {
    existingHistory.push({
      id: 'bh-initial',
      effectiveFrom: '2000-01-01',
      openingHours: prevDisplay,
    });
  }

  const dayBefore = shiftIsoDateDays(effectiveFrom, -1);
  const preservedPast: BranchHoursPeriod[] = [];

  existingHistory
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
    .forEach((p) => {
      if (p.effectiveFrom >= effectiveFrom) {
        // Reemplazado por el nuevo cambio desde effectiveFrom en adelante
        return;
      }
      if (!p.effectiveTo || p.effectiveTo >= effectiveFrom) {
        preservedPast.push({
          ...p,
          effectiveTo: dayBefore,
        });
      } else {
        preservedPast.push(p);
      }
    });

  const nextPeriod: BranchHoursPeriod = {
    id: `bh-${effectiveFrom}`,
    effectiveFrom,
    openingHours: cleanNew,
    updatedAt: new Date().toISOString(),
  };

  const nextHistory = [...preservedPast, nextPeriod].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom)
  );

  const activeTodayHours =
    effectiveFrom <= todayIso
      ? cleanNew
      : resolveBranchOpeningHoursForDate(
          { ...branch, openingHoursHistory: nextHistory },
          todayIso
        ) || prevDisplay || cleanNew;

  return {
    ...branch,
    openingHours: activeTodayHours,
    hours: activeTodayHours,
    openingHoursHistory: nextHistory,
  };
}

/**
 * Devuelve el próximo cambio de horario programado a futuro (`effectiveFrom > todayIso`), si existe.
 */
export function getUpcomingBranchHoursChange(
  branch?: BranchLocation | null,
  todayIso: string = getTodayIsoLocal()
): BranchHoursPeriod | null {
  if (!branch || !Array.isArray(branch.openingHoursHistory)) return null;
  const future = branch.openingHoursHistory
    .filter((p) => Boolean(p?.effectiveFrom && p?.openingHours?.trim()) && p.effectiveFrom > todayIso)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return future[0] || null;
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
  saturdaySecondShift?: { start: string; end: string };
  sundayShift?: { start: string; end: string };
  isSplitShift: boolean;
  isSaturdaySplitShift: boolean;
  effectiveWeekdayMinutes: number;
  effectiveWeekdayHours: number;
  effectiveSaturdayMinutes: number;
  effectiveSaturdayHours: number;
}

function padHHMM(h: string, m: string): string {
  return `${String(Number(h)).padStart(2, '0')}:${String(Number(m)).padStart(2, '0')}`;
}

export function parseHHMMToMinutesSafe(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [hStr, mStr] = hhmm.trim().split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function calcHHMMDurationMinutes(start?: string, end?: string): number {
  const s = parseHHMMToMinutesSafe(start);
  const e = parseHHMMToMinutesSafe(end);
  if (s === null || e === null) return 0;
  const diff = e - s;
  return diff > 0 ? diff : 0;
}

const roundHours = (minutes: number): number => Math.round((minutes / 60) * 100) / 100;

export function formatHoursLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 hs';
  const hrs = Math.round((minutes / 60) * 10) / 10;
  const text = Number.isInteger(hrs) ? String(hrs) : String(hrs).replace('.', ',');
  return `${text} hs`;
}

function extractTimeRanges(text: string): Array<{ start: string; end: string }> {
  const ranges: Array<{ start: string; end: string }> = [];
  const regex =
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?\.?)?\s*(?:a|al|hasta|-|–)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?\.?)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const sh = Number(match[1]);
    const sm = match[2] ? Number(match[2]) : 0;
    const eh = Number(match[3]);
    const em = match[4] ? Number(match[4]) : 0;
    if (
      !Number.isFinite(sh) ||
      !Number.isFinite(sm) ||
      !Number.isFinite(eh) ||
      !Number.isFinite(em) ||
      sh < 0 ||
      sh > 23 ||
      eh < 0 ||
      eh > 23 ||
      sm < 0 ||
      sm > 59 ||
      em < 0 ||
      em > 59
    ) {
      continue;
    }
    if (eh * 60 + em <= sh * 60 + sm) continue;
    ranges.push({
      start: padHHMM(String(sh), String(sm)),
      end: padHHMM(String(eh), String(em)),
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

  const sabClosed = /s[aá]b(?:ados?|\.)?\s*(?:cerrado|no\s+abre|sin\s+atenci[oó]n)/i.test(rawText);
  const domClosed = /dom(?:ingos?|\.)?\s*(?:cerrado|no\s+abre|sin\s+atenci[oó]n)/i.test(rawText);

  if (norm.includes('lunes a sabado') || norm.includes('lun a sab')) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb');
  } else if (norm.includes('lunes a domingo') || norm.includes('lun a dom')) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom');
  } else {
    if (norm.includes('lunes') || norm.includes('lun')) openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie');
    if ((norm.includes('sabado') || norm.includes('sab')) && !sabClosed) {
      if (!openDays.includes('Sáb')) openDays.push('Sáb');
    }
    if ((norm.includes('domingo') || norm.includes('dom')) && !domClosed && !norm.includes('cerrado')) {
      if (!openDays.includes('Dom')) openDays.push('Dom');
    }
  }
  if (openDays.length === 0) {
    openDays.push('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb');
  }

  // Separar cláusula independiente de Sábados SOLO cuando no forma parte de "Lunes a Sábados ..."
  let weekdayPart = rawText;
  let satPart = '';
  const separateSatRegex = /(?:[,;|/·—–-]\s*|\.\s+|\s+y\s+)(s[aá]b(?:ados?|\.)?\b[\s\S]*)$/i;
  const separateSatMatch = separateSatRegex.exec(rawText);
  if (separateSatMatch && typeof separateSatMatch.index === 'number') {
    const candidateWeekday = rawText.slice(0, separateSatMatch.index).trim();
    const candidateSat = separateSatMatch[1].trim();
    if (extractTimeRanges(candidateWeekday).length > 0 && (extractTimeRanges(candidateSat).length > 0 || sabClosed)) {
      weekdayPart = candidateWeekday;
      satPart = sabClosed ? '' : candidateSat;
    }
  } else if (!/lunes?\s+(?:a|al|-|–)\s+s[aá]b/i.test(rawText)) {
    // Fallback para textos sin coma tipo "Lun a Vie 08:30 a 13:00 Sábados 09:00 a 13:00"
    const fallbackMatch = /\bs[aá]b(?:ados?|\.)?\b/i.exec(rawText);
    if (fallbackMatch && typeof fallbackMatch.index === 'number' && fallbackMatch.index > 0) {
      const candidateWeekday = rawText.slice(0, fallbackMatch.index).trim();
      const candidateSat = rawText.slice(fallbackMatch.index).trim();
      if (extractTimeRanges(candidateWeekday).length > 0 && (extractTimeRanges(candidateSat).length > 0 || sabClosed)) {
        weekdayPart = candidateWeekday;
        satPart = sabClosed ? '' : candidateSat;
      }
    }
  }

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

  const morningEndMin = parseHHMMToMinutesSafe(morningShift?.end);
  const afternoonStartMin = parseHHMMToMinutesSafe(afternoonShift?.start);
  const isSplitShift = Boolean(
    morningShift &&
      afternoonShift &&
      morningEndMin !== null &&
      afternoonStartMin !== null &&
      afternoonStartMin > morningEndMin
  );

  const effectiveWeekdayMinutes = isSplitShift
    ? calcHHMMDurationMinutes(morningShift?.start, morningShift?.end) +
      calcHHMMDurationMinutes(afternoonShift?.start, afternoonShift?.end)
    : calcHHMMDurationMinutes(fullShift.start, fullShift.end);

  let saturdayShift: { start: string; end: string } | undefined;
  let saturdaySecondShift: { start: string; end: string } | undefined;

  if (!sabClosed && satRanges.length >= 2) {
    const s1End = parseHHMMToMinutesSafe(satRanges[0].end);
    const s2Start = parseHHMMToMinutesSafe(satRanges[1].start);
    if (s1End !== null && s2Start !== null && s2Start > s1End) {
      saturdayShift = satRanges[0];
      saturdaySecondShift = satRanges[1];
    } else {
      saturdayShift = { start: satRanges[0].start, end: satRanges[satRanges.length - 1].end };
    }
  } else if (!sabClosed && satRanges.length === 1) {
    saturdayShift = satRanges[0];
  } else if (!sabClosed && openDays.includes('Sáb')) {
    if (norm.includes('lunes a sabado') || norm.includes('lun a sab')) {
      // Mismo horario que lunes a viernes (incluyendo horario cortado)
      if (isSplitShift && morningShift && afternoonShift) {
        saturdayShift = morningShift;
        saturdaySecondShift = afternoonShift;
      } else {
        saturdayShift = fullShift;
      }
    } else {
      saturdayShift = { start: '09:00', end: '13:30' };
    }
  }

  const isSaturdaySplitShift = Boolean(saturdayShift && saturdaySecondShift);
  const effectiveSaturdayMinutes =
    calcHHMMDurationMinutes(saturdayShift?.start, saturdayShift?.end) +
    calcHHMMDurationMinutes(saturdaySecondShift?.start, saturdaySecondShift?.end);

  return {
    rawText,
    openDays,
    morningShift,
    afternoonShift,
    fullShift,
    saturdayShift,
    saturdaySecondShift,
    isSplitShift,
    isSaturdaySplitShift,
    effectiveWeekdayMinutes,
    effectiveWeekdayHours: roundHours(effectiveWeekdayMinutes),
    effectiveSaturdayMinutes,
    effectiveSaturdayHours: roundHours(effectiveSaturdayMinutes),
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
  scheduledSecondStart?: string;
  scheduledSecondEnd?: string;
  dailyHours: number;
} {
  const parsed = parseBranchOpeningHours(branch);
  const useSplitFull =
    mode === 'full' && parsed.isSplitShift && Boolean(parsed.morningShift && parsed.afternoonShift);

  const primaryShift = useSplitFull
    ? parsed.morningShift!
    : mode === 'morning' && parsed.morningShift
      ? parsed.morningShift
      : mode === 'afternoon' && parsed.afternoonShift
        ? parsed.afternoonShift
        : parsed.fullShift;

  const secondShift = useSplitFull ? parsed.afternoonShift : undefined;

  const effectiveWeekdayMins =
    calcHHMMDurationMinutes(primaryShift.start, primaryShift.end) +
    calcHHMMDurationMinutes(secondShift?.start, secondShift?.end);

  const weeklySchedule: Record<string, RRHHScheduleEntry> = {};
  const allDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  allDays.forEach((d) => {
    if (!parsed.openDays.includes(d)) {
      weeklySchedule[d] = { branch: 'Franco', isOffDay: true };
    } else if (d === 'Sáb' && parsed.saturdayShift) {
      const useSatSplit =
        mode === 'full' && parsed.isSaturdaySplitShift && Boolean(parsed.saturdaySecondShift);
      const satFirst =
        mode === 'afternoon' && parsed.saturdaySecondShift
          ? parsed.saturdaySecondShift
          : parsed.saturdayShift;
      const satSecond = useSatSplit ? parsed.saturdaySecondShift : undefined;
      weeklySchedule[d] = {
        branch: branch.name,
        startTime: satFirst.start,
        endTime: satFirst.end,
        ...(satSecond
          ? { secondStartTime: satSecond.start, secondEndTime: satSecond.end }
          : {}),
        isOffDay: false,
      };
    } else {
      weeklySchedule[d] = {
        branch: branch.name,
        startTime: primaryShift.start,
        endTime: primaryShift.end,
        ...(secondShift
          ? { secondStartTime: secondShift.start, secondEndTime: secondShift.end }
          : {}),
        isOffDay: false,
      };
    }
  });

  return {
    weeklySchedule,
    workDays: parsed.openDays,
    scheduledStart: primaryShift.start,
    scheduledEnd: primaryShift.end,
    ...(secondShift
      ? { scheduledSecondStart: secondShift.start, scheduledSecondEnd: secondShift.end }
      : {}),
    dailyHours: roundHours(effectiveWeekdayMins) || 8,
  };
}

/**
 * Devuelve la entrada estándar de horario de una sucursal para un día de semana concreto ('Lun'..'Dom').
 */
export function getBranchScheduleEntryForDay(
  branch: BranchLocation,
  dayKey: string
): RRHHScheduleEntry {
  const built = buildWeeklyScheduleFromBranch(branch, 'full');
  return (
    built.weeklySchedule[dayKey] || {
      branch: branch.name,
      startTime: built.scheduledStart,
      endTime: built.scheduledEnd,
      ...(built.scheduledSecondStart && built.scheduledSecondEnd
        ? {
            secondStartTime: built.scheduledSecondStart,
            secondEndTime: built.scheduledSecondEnd,
          }
        : {}),
      isOffDay: false,
    }
  );
}

/**
 * Indica si una entrada de horario coincide exactamente con el horario vigente de su sucursal
 * para ese día de la semana (sin horas personalizadas, medio franco ni override de horas diarias).
 */
export function entryMatchesBranchSchedule(
  entry: RRHHScheduleEntry,
  branch: BranchLocation | undefined,
  dayKey: string
): boolean {
  if (!branch) return false;
  if (entry.isHalfDayOff || (typeof entry.dailyHours === 'number' && entry.dailyHours > 0)) {
    return false;
  }
  const branchEntry = getBranchScheduleEntryForDay(branch, dayKey);
  if (branchEntry.isOffDay) {
    return Boolean(entry.isOffDay || stripAccents(entry.branch || '') === 'franco');
  }
  if (entry.isOffDay || stripAccents(entry.branch || '') === 'franco') {
    return false;
  }
  return (
    (entry.startTime || '') === (branchEntry.startTime || '') &&
    (entry.endTime || '') === (branchEntry.endTime || '') &&
    (entry.secondStartTime || '') === (branchEntry.secondStartTime || '') &&
    (entry.secondEndTime || '') === (branchEntry.secondEndTime || '')
  );
}

/**
 * Sincroniza un turno en tiempo real con el horario vigente configurado en Sucursales
 * cuando la entrada NO fue personalizada explícitamente (`!entry.isCustom`).
 * Así, cualquier cambio en Panel de Control → Sucursales se refleja al instante
 * en Calendario RRHH, Fichajes, Mi Legajo y Calendario de Gestión.
 */
export function normalizeScheduleEntryWithBranch(
  entry: RRHHScheduleEntry,
  branch?: BranchLocation,
  dayKey?: string,
  referenceDateIso?: string
): RRHHScheduleEntry {
  const bNorm = stripAccents(entry.branch || '');
  if (entry.isOffDay || bNorm === 'franco' || bNorm === 'vacaciones') {
    return entry;
  }
  // Si el día fue personalizado explícitamente o es medio franco, respetar tal cual
  if (entry.isCustom || entry.isHalfDayOff) return entry;
  if (!branch) return entry;

  const effectiveDate = referenceDateIso || entry.date;
  const dateAwareBranch = effectiveDate ? resolveBranchForDate(branch, effectiveDate) : branch;
  if (!dateAwareBranch) return entry;

  const effectiveDayKey = dayKey || 'Lun';
  const branchDay = getBranchScheduleEntryForDay(dateAwareBranch, effectiveDayKey);

  // Si la sucursal tiene horario vigente para ese día/fecha, usarlo como fuente única de verdad
  if (!branchDay.isOffDay && branchDay.startTime && branchDay.endTime) {
    const next: RRHHScheduleEntry = {
      ...entry,
      branch: dateAwareBranch.name,
      startTime: branchDay.startTime,
      endTime: branchDay.endTime,
      isOffDay: false,
    };
    if (branchDay.secondStartTime && branchDay.secondEndTime) {
      next.secondStartTime = branchDay.secondStartTime;
      next.secondEndTime = branchDay.secondEndTime;
    } else {
      delete next.secondStartTime;
      delete next.secondEndTime;
    }
    return next;
  }

  return entry;
}

/**
 * Calcula los minutos efectivos trabajados de una entrada de calendario,
 * respetando:
 * 1) Horario cortado (suma 1er turno + 2do turno sin contar la siesta cerrada).
 * 2) Override puntual `entry.dailyHours` si existe.
 * 3) `legajoDailyHours` (horas diarias configuradas por colaborador), manteniendo
 *    correctamente los sábados/medias jornadas cuando el local abre menos horas.
 */
export function calcScheduleEntryMinutes(
  entry: RRHHScheduleEntry,
  branch?: BranchLocation,
  legajoDailyHours?: number,
  dayKey?: string
): number {
  const bNorm = stripAccents(entry.branch || '');
  if (entry.isOffDay || bNorm === 'franco' || bNorm === 'vacaciones') return 0;

  if (typeof entry.dailyHours === 'number' && Number.isFinite(entry.dailyHours) && entry.dailyHours > 0) {
    return Math.round(entry.dailyHours * 60);
  }

  const normalized = normalizeScheduleEntryWithBranch(entry, branch, dayKey);
  const actualMinutes =
    calcHHMMDurationMinutes(normalized.startTime, normalized.endTime) +
    calcHHMMDurationMinutes(normalized.secondStartTime, normalized.secondEndTime);

  // Si es medio franco / franco parcial por horas, respetar las horas efectivamente trabajadas
  if (entry.isHalfDayOff) {
    if (actualMinutes > 0) return actualMinutes;
    const baseHours =
      typeof legajoDailyHours === 'number' && Number.isFinite(legajoDailyHours) && legajoDailyHours > 0
        ? legajoDailyHours
        : 8;
    const fHours =
      typeof entry.francoHours === 'number' && Number.isFinite(entry.francoHours) && entry.francoHours > 0
        ? entry.francoHours
        : 4;
    return Math.max(0, Math.round((baseHours - fHours) * 60));
  }

  // Cuando el día tiene un horario personalizado en el legajo, usar las horas reales de ese turno
  if (entry.isCustom && actualMinutes > 0) {
    return actualMinutes;
  }

  if (typeof legajoDailyHours === 'number' && Number.isFinite(legajoDailyHours) && legajoDailyHours > 0) {
    const targetMins = Math.round(legajoDailyHours * 60);
    // Si es media jornada (ej. Sábado 09:00-13:00 = 4 hs o un turno de mañana de 4 hs),
    // no inflamos el sábado a 8 hs: tomamos el menor entre el turno real y las horas diarias.
    if (actualMinutes > 0 && actualMinutes < targetMins) {
      return actualMinutes;
    }
    return targetMins;
  }

  return actualMinutes;
}

export function formatScheduleEntryTimeRange(
  entry: RRHHScheduleEntry,
  branch?: BranchLocation,
  dayKey?: string
): string {
  const bNorm = stripAccents(entry.branch || '');
  if (entry.isOffDay || bNorm === 'franco' || bNorm === 'vacaciones') return '';
  const norm = normalizeScheduleEntryWithBranch(entry, branch, dayKey);
  if (!norm.startTime || !norm.endTime) return '';
  if (norm.secondStartTime && norm.secondEndTime) {
    return `${norm.startTime}–${norm.endTime} y ${norm.secondStartTime}–${norm.secondEndTime}`;
  }
  return `${norm.startTime}–${norm.endTime}`;
}

export function formatLegajoBaseScheduleSummary(
  legajo: RRHHEmployeeRecord,
  branches?: BranchLocation[],
  referenceDateIso?: string
): {
  rangeLabel: string;
  hoursLabel: string;
  effectiveDailyHours: number;
  isSplit: boolean;
  branchName: string;
  periodLabel?: string;
} {
  const configured = getConfiguredBranchList(branches);
  const now = new Date();
  const refDate =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
      ? referenceDateIso
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')}`;

  // Buscar el período activo para refDate (priorizando rango más acotado si se superponen)
  const periods = Array.isArray(legajo.schedulePeriods) ? legajo.schedulePeriods : [];
  const matchingPeriods = periods
    .filter((p) => Boolean(p?.startDate) && Boolean(p?.endDate) && p.startDate <= refDate && refDate <= p.endDate)
    .sort((a, b) => {
      const spanA =
        new Date(`${a.endDate}T00:00:00`).getTime() - new Date(`${a.startDate}T00:00:00`).getTime();
      const spanB =
        new Date(`${b.endDate}T00:00:00`).getTime() - new Date(`${b.startDate}T00:00:00`).getTime();
      if (spanA !== spanB) return spanA - spanB;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  const activePeriod = matchingPeriods[0] || null;

  const sourceWeekly = activePeriod?.weeklySchedule || legajo.weeklySchedule;
  const preferredDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
  let sampleDayKey: string = 'Lun';
  let chosenEntry: RRHHScheduleEntry | null = null;

  if (sourceWeekly) {
    for (const d of preferredDays) {
      const e = sourceWeekly[d];
      if (e && !e.isOffDay && stripAccents(e.branch || '') !== 'franco' && !e.isHalfDayOff && e.startTime && e.endTime) {
        chosenEntry = e;
        sampleDayKey = d;
        break;
      }
    }
    if (!chosenEntry) {
      for (const d of preferredDays) {
        const e = sourceWeekly[d];
        if (e && !e.isOffDay && stripAccents(e.branch || '') !== 'franco' && e.startTime && e.endTime) {
          chosenEntry = e;
          sampleDayKey = d;
          break;
        }
      }
    }
  }

  const effectiveBranchName =
    chosenEntry?.branch || activePeriod?.assignedBranch || legajo.assignedBranch || '';
  const rawBranchObj = findConfiguredBranch(effectiveBranchName, configured);
  const branchObj = resolveBranchForDate(rawBranchObj, refDate);

  const rawEntry: RRHHScheduleEntry = chosenEntry
    ? { ...chosenEntry, isOffDay: false }
    : {
        branch: effectiveBranchName,
        startTime: legajo.scheduledStart,
        endTime: legajo.scheduledEnd,
        secondStartTime: legajo.scheduledSecondStart,
        secondEndTime: legajo.scheduledSecondEnd,
        isOffDay: false,
      };

  // Preservar horarios manuales guardados en el legajo o período: nunca pisarlos con el horario del local
  const hasExplicitTimes = Boolean(rawEntry.startTime && rawEntry.endTime);
  const preserveCustom =
    Boolean(rawEntry.isCustom) ||
    Boolean(rawEntry.isHalfDayOff) ||
    (hasExplicitTimes && !entryMatchesBranchSchedule(rawEntry, branchObj, sampleDayKey));

  const sampleEntry: RRHHScheduleEntry = preserveCustom
    ? { ...rawEntry, isCustom: true }
    : rawEntry;

  const normalized = normalizeScheduleEntryWithBranch(sampleEntry, branchObj, sampleDayKey);
  const mins = calcScheduleEntryMinutes(
    normalized,
    branchObj,
    normalized.isCustom ? undefined : activePeriod?.dailyHours ?? legajo.dailyHours,
    sampleDayKey
  );
  const rangeLabel = formatScheduleEntryTimeRange(normalized, branchObj, sampleDayKey) || '08:30–17:30';
  return {
    rangeLabel,
    hoursLabel: formatHoursLabel(mins),
    effectiveDailyHours: roundHours(mins),
    isSplit: Boolean(normalized.secondStartTime && normalized.secondEndTime),
    branchName: effectiveBranchName,
    periodLabel: activePeriod?.label,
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

const ALL_SYNC_DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

/**
 * Sincroniza los horarios base y la plantilla semanal de un legajo de RRHH
 * con los horarios de apertura actuales de las sucursales del Panel de Control.
 * Respeta días francos/vacaciones y excepciones puntuales por fecha.
 */
export function syncLegajoScheduleWithBranchHours(
  legajo: RRHHEmployeeRecord,
  branches: BranchLocation[],
  targetBranchName?: string,
  options?: { forceOverwriteCustom?: boolean; referenceDateIso?: string }
): { updated: RRHHEmployeeRecord; changed: boolean } {
  const forceOverwriteCustom = Boolean(options?.forceOverwriteCustom);
  const refDate = options?.referenceDateIso;
  const configured = getConfiguredBranchList(branches).map(
    (b) => (refDate ? resolveBranchForDate(b, refDate) || b : b)
  );
  const resolvedBase = resolveConfiguredBranchName(legajo.assignedBranch, configured, true);
  const baseIsConcrete =
    Boolean(resolvedBase) &&
    !isRotativeBranch(resolvedBase) &&
    stripAccents(resolvedBase) !== 'todas' &&
    stripAccents(resolvedBase) !== 'todos';

  const next: RRHHEmployeeRecord = {
    ...legajo,
    assignedBranch: resolvedBase,
    weeklySchedule: { ...(legajo.weeklySchedule || {}) },
  };

  const hasAnyCustomDay =
    !forceOverwriteCustom &&
    Object.values(legajo.weeklySchedule || {}).some((entry) => Boolean(entry?.isCustom));

  let changed = resolvedBase !== legajo.assignedBranch;

  const baseMatchesTarget =
    baseIsConcrete && (!targetBranchName || branchMatches(resolvedBase, targetBranchName));

  if (baseMatchesTarget) {
    const baseBranchObj = findConfiguredBranch(resolvedBase, configured);
    if (baseBranchObj) {
      const built = buildWeeklyScheduleFromBranch(baseBranchObj, 'full');
      const nextWorkDays = hasAnyCustomDay ? next.workDays : built.workDays;
      if (
        next.scheduledStart !== built.scheduledStart ||
        next.scheduledEnd !== built.scheduledEnd ||
        (next.scheduledSecondStart || undefined) !== built.scheduledSecondStart ||
        (next.scheduledSecondEnd || undefined) !== built.scheduledSecondEnd ||
        next.dailyHours !== built.dailyHours ||
        JSON.stringify(next.workDays || []) !== JSON.stringify(nextWorkDays || [])
      ) {
        next.scheduledStart = built.scheduledStart;
        next.scheduledEnd = built.scheduledEnd;
        next.scheduledSecondStart = built.scheduledSecondStart;
        next.scheduledSecondEnd = built.scheduledSecondEnd;
        next.dailyHours = built.dailyHours;
        next.workDays = nextWorkDays;
        changed = true;
      }

      // Si el legajo aún no tenía plantilla semanal guardada, la inicializamos desde la sucursal
      if (Object.keys(next.weeklySchedule || {}).length === 0) {
        next.weeklySchedule = { ...built.weeklySchedule };
        changed = true;
      }
    }
  }

  // Sincronizar cada día laboral de la plantilla semanal con el horario actual de su sucursal
  // (respetando días marcados como personalizados `isCustom` salvo que se fuerce explícitamente)
  const currentWeekly = next.weeklySchedule || {};
  const syncedWeekly: Record<string, RRHHScheduleEntry> = { ...currentWeekly };

  ALL_SYNC_DAYS.forEach((dayKey) => {
    const entry = currentWeekly[dayKey];
    if (!entry) return;
    if (!forceOverwriteCustom && entry.isCustom) return;
    const bNorm = stripAccents(entry.branch || '');
    if (entry.isOffDay || bNorm === 'franco' || bNorm === 'vacaciones') return;

    const resolvedDayBranch = resolveConfiguredBranchName(entry.branch, configured, true);
    if (targetBranchName && !branchMatches(resolvedDayBranch, targetBranchName)) return;

    const dayBranchObj = findConfiguredBranch(resolvedDayBranch, configured);
    if (!dayBranchObj) return;

    const dayBuilt = buildWeeklyScheduleFromBranch(dayBranchObj, 'full').weeklySchedule[dayKey];
    if (!dayBuilt) return;

    const nextEntry: RRHHScheduleEntry = dayBuilt.isOffDay
      ? { branch: 'Franco', isOffDay: true }
      : {
          branch: dayBranchObj.name,
          startTime: dayBuilt.startTime,
          endTime: dayBuilt.endTime,
          ...(dayBuilt.secondStartTime && dayBuilt.secondEndTime
            ? {
                secondStartTime: dayBuilt.secondStartTime,
                secondEndTime: dayBuilt.secondEndTime,
              }
            : {}),
          isOffDay: false,
          ...(entry.note ? { note: entry.note } : {}),
        };

    const prevSig = JSON.stringify({
      branch: entry.branch,
      startTime: entry.startTime,
      endTime: entry.endTime,
      secondStartTime: entry.secondStartTime || null,
      secondEndTime: entry.secondEndTime || null,
      isOffDay: Boolean(entry.isOffDay),
    });
    const nextSig = JSON.stringify({
      branch: nextEntry.branch,
      startTime: nextEntry.startTime,
      endTime: nextEntry.endTime,
      secondStartTime: nextEntry.secondStartTime || null,
      secondEndTime: nextEntry.secondEndTime || null,
      isOffDay: Boolean(nextEntry.isOffDay),
    });

    if (prevSig !== nextSig) {
      syncedWeekly[dayKey] = nextEntry;
      changed = true;
    }
  });

  next.weeklySchedule = syncedWeekly;
  return { updated: next, changed };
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
        const bObj = resolveBranchForDate(findConfiguredBranch(resolvedB, list), dateStr);
        const shiftLabel =
          formatScheduleEntryTimeRange({ ...dateOverride, branch: resolvedB, date: dateStr }, bObj, dayKey) || undefined;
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

    // 3. Período mensual vigente (`schedulePeriods`) o plantilla semanal en RRHH
    const matchedPeriod = (legajo?.schedulePeriods || [])
      .filter((p) => p && p.startDate <= dateStr && p.endDate >= dateStr)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
    const weeklyEntry = matchedPeriod
      ? matchedPeriod.weeklySchedule?.[dayKey]
      : legajo?.weeklySchedule?.[dayKey];
    if (weeklyEntry) {
      const resolvedB = resolveConfiguredBranchName(weeklyEntry.branch, list, true);
      const isOff = Boolean(weeklyEntry.isOffDay) || stripAccents(resolvedB) === 'franco';
      if (!isOff && branchName && branchMatches(resolvedB, branchName)) {
        const bObj = resolveBranchForDate(findConfiguredBranch(resolvedB, list), dateStr);
        const shiftLabel =
          formatScheduleEntryTimeRange({ ...weeklyEntry, branch: resolvedB, date: dateStr }, bObj, dayKey) || undefined;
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
        const bObj = findConfiguredBranch(rawAssigned, list);
        const shiftLabel =
          formatScheduleEntryTimeRange(
            {
              branch: rawAssigned,
              startTime: legajo?.scheduledStart,
              endTime: legajo?.scheduledEnd,
              secondStartTime: legajo?.scheduledSecondStart,
              secondEndTime: legajo?.scheduledSecondEnd,
            },
            bObj,
            dayKey
          ) || undefined;
        scheduledAtBranch.push({ name: collabName, shiftLabel, source: 'default' });
        return;
      }
    }

    otherCollaborators.push(collabName);
  });

  return { scheduledAtBranch, adminsAndManagers, otherCollaborators };
}
