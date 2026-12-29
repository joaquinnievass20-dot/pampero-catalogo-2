import {
  BranchLocation,
  CRMTask,
  LeadVisit,
  PriceQuoteRecord,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  SalesGeneralRow,
  SalesNoVentaRecord,
} from '../types';
import type { KanbanColumnConfig } from '../services/firebase';
import { branchMatches, resolveConfiguredBranchName } from './rrhhBranches';
import { fixUtf8Encoding } from './encodingUtils';
import { normalizeSalesLocal } from './salesHelpers';
import {
  normalizeCheckInWithSchedule,
  parseTimeToMinutesSafe,
  resolvePeriodAwareDaySchedule,
} from './rrhhClockEvaluator';

export type RRHHShiftCategory = 'cortado' | 'corrido' | 'manana' | 'tarde' | 'sin_horario';
export type RRHHShiftFilter = 'todos' | RRHHShiftCategory;

export interface RRHHNormalizedCheckIn extends RRHHCheckInRecord {
  isUnscheduled?: boolean;
  shiftBlock?: 1 | 2;
  isSplitShift?: boolean;
}

export interface CollaboratorBranchSplit {
  branch: string;
  days: number;
  hoursWorked: number;
  salesAmount: number;
  directSalesAmount: number;
  branchShiftSalesAmount: number;
  ticketsCount: number;
  noVentasCount: number;
  tasksExecuted: number;
}

export interface DailyShiftAnalyticsRow {
  id: string;
  dateIso: string;
  employeeKey: string;
  employeeName: string;
  branch: string;
  shiftCategory: RRHHShiftCategory;
  scheduleLabel: string;
  isScheduled: boolean;
  scheduledHours: number;
  workedHours: number;
  effectiveHours: number;
  attendanceStatus: 'on_time' | 'late' | 'early_exit' | 'wrong_branch' | 'unscheduled' | 'no_punch';
  lateMinutes: number;
  earlyLeaveMinutes: number;
  punchesCount: number;
  salesAmount: number;
  directSalesAmount: number;
  directTicketsCount: number;
  sharedSalonSalesAmount: number;
  branchShiftSalesAmount: number;
  branchShiftTicketsCount: number;
  ticketsCount: number;
  unitsCount: number;
  noVentasCount: number;
  conversionPct: number | null;
  tasksExecutedCount: number;
  tasksCompletedCount: number;
  taskActionsCount: number;
  taskTitles: string[];
}

export interface CollaboratorAnalyticsRow {
  employeeKey: string;
  employeeName: string;
  assignedBranch: string;
  isRotative: boolean;
  branchesWorked: string[];
  branchBreakdown: CollaboratorBranchSplit[];
  dominantShift: RRHHShiftCategory;
  daysWorked: number;
  scheduledDays: number;
  scheduledHours: number;
  workedHours: number;
  effectiveHours: number;
  // Attendance (synced with schedule periods & split shift)
  evaluatedEntries: number;
  onTimeEntries: number;
  lateEntries: number;
  lateMinutesTotal: number;
  wrongBranchEntries: number;
  earlyExits: number;
  unscheduledPunches: number;
  punctualityPct: number | null;
  // Commercial & Operational in shift
  salesAmount: number;
  directSalesAmount: number;
  directTicketsCount: number;
  sharedSalonSalesAmount: number;
  branchShiftSalesAmount: number;
  branchShiftTicketsCount: number;
  directShareOfBranchShiftPct: number | null;
  ticketsCount: number;
  unitsCount: number;
  avgTicket: number;
  salesPerHour: number;
  noVentasCount: number;
  conversionPct: number | null;
  tasksExecutedCount: number;
  tasksCompletedCount: number;
  tasksPendingCount: number;
  taskActionsCount: number;
  avgTaskResolutionHours: number | null;
  resolvedTasksWithDurationCount: number;
  quotesCount: number;
  quotesApprovedCount: number;
  quotesTotalAmount: number;
  quotesApprovalPct: number | null;
  visitsCount: number;
}

export interface ShiftCategorySummaryRow {
  shiftCategory: RRHHShiftCategory;
  label: string;
  shiftsCount: number;
  workedHours: number;
  salesAmount: number;
  ticketsCount: number;
  salesPerHour: number;
  noVentasCount: number;
  conversionPct: number | null;
  tasksExecutedCount: number;
  tasksCompletedCount: number;
}

export interface BranchProductivitySummaryRow {
  branch: string;
  hoursWorked: number;
  salesAmount: number;
  ticketsCount: number;
  salesPerHour: number;
  noVentasCount: number;
  conversionPct: number | null;
  tasksExecutedCount: number;
  punctualityPct: number | null;
}

export interface NoVentaReasonSummaryRow {
  reason: string;
  count: number;
  pct: number;
}

export interface RRHHAnalyticsSummary {
  totalCheckIns: number;
  evaluatedEntriesCount: number;
  unscheduledPunchesCount: number;
  onTimeCount: number;
  lateCount: number;
  wrongBranchCount: number;
  earlyExitCount: number;
  avgLateMinutes: number;
  punctualityPct: number | null;
  totalWorkedHours: number;
  totalScheduledHours: number;
  totalSalesAmount: number;
  totalDirectSalesAmount: number;
  totalSharedSalonSalesAmount: number;
  totalBranchShiftSalesAmount: number;
  totalTicketsCount: number;
  totalUnitsCount: number;
  globalSalesPerHour: number;
  totalNoVentasCount: number;
  globalConversionPct: number | null;
  totalTasksExecuted: number;
  totalTasksCompleted: number;
  totalTaskActions: number;
  avgTaskResolutionHours: number | null;
  totalQuotesCount: number;
  totalQuotesApprovedCount: number;
  totalQuotesAmount: number;
  totalVisitsCount: number;
}

export interface RRHHPerformanceAnalyticsResult {
  summary: RRHHAnalyticsSummary;
  normalizedCheckIns: RRHHNormalizedCheckIn[];
  collaborators: CollaboratorAnalyticsRow[];
  dailyShifts: DailyShiftAnalyticsRow[];
  byShiftCategory: ShiftCategorySummaryRow[];
  byBranch: BranchProductivitySummaryRow[];
  topNoVentaReasons: NoVentaReasonSummaryRow[];
  coverageDays: string[];
  coverageMatrix: Array<{ branch: string; counts: number[] }>;
}

export interface BuildRRHHPerformanceAnalyticsParams {
  legajos: RRHHEmployeeRecord[];
  checkIns: RRHHCheckInRecord[];
  salesRows: SalesGeneralRow[];
  noVentas: SalesNoVentaRecord[];
  tasks: CRMTask[];
  priceQuotes?: PriceQuoteRecord[];
  leadVisits?: LeadVisit[];
  taskColumns?: KanbanColumnConfig[];
  branches: BranchLocation[];
  rrhhConfig?: RRHHModuleConfig | null;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  branchFilter?: string; // 'todas' | branch name
  employeeFilter?: string; // 'todos' | employeeKey or name
  shiftFilter?: RRHHShiftFilter;
}

export function formatDurationHoursEs(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours < 0) return '—';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `${mins} min`;
  }
  if (hours < 48) {
    return `${hours.toFixed(1).replace('.', ',')} hs`;
  }
  const days = hours / 24;
  return `${days.toFixed(1).replace('.', ',')} días`;
}

export const SHIFT_CATEGORY_LABELS: Record<RRHHShiftCategory, string> = {
  cortado: 'Horario Cortado',
  corrido: 'Horario Corrido',
  manana: 'Turno Mañana',
  tarde: 'Turno Tarde',
  sin_horario: 'Sin Horario Cargado',
};

export const normPersonName = (raw?: string): string =>
  fixUtf8Encoding(String(raw || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function personNameMatches(candidate?: string, target?: string): boolean {
  const a = normPersonName(candidate);
  const b = normPersonName(target);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a === 'general' || b === 'general' || a === 'salon' || b === 'salon') return false;

  const aTokens = a.split(' ').filter((t) => t.length >= 2);
  const bTokens = b.split(' ').filter((t) => t.length >= 2);
  if (aTokens.length === 0 || bTokens.length === 0) return false;

  // Si ambos tienen nombre y apellido, deben coincidir primer nombre y apellido (evita confundir dos Juan)
  if (aTokens.length >= 2 && bTokens.length >= 2) {
    const aFirst = aTokens[0];
    const bFirst = bTokens[0];
    const aLast = aTokens[aTokens.length - 1];
    const bLast = bTokens[bTokens.length - 1];
    if (aFirst === bFirst && aLast === bLast) return true;
    // Uno está contenido totalmente en los tokens del otro (ej: "gustavo sanchez" vs "gustavo ariel sanchez")
    const shorter = aTokens.length <= bTokens.length ? aTokens : bTokens;
    const longerSet = new Set(aTokens.length <= bTokens.length ? bTokens : aTokens);
    if (shorter.every((t) => longerSet.has(t))) return true;
    return false;
  }

  // Si uno es un solo token (ej: vendedor cargado como "GUSTAVO" en Excel vs legajo "Gustavo Sanchez")
  const single = aTokens.length === 1 ? aTokens[0] : bTokens[0];
  const multi = aTokens.length === 1 ? bTokens : aTokens;
  if (single.length < 3) return false;
  return multi[0] === single || multi[multi.length - 1] === single;
}

function isGeneralSellerLabel(raw?: string): boolean {
  const n = normPersonName(raw);
  return !n || n === 'general' || n === 'salon' || n === 'caja' || n === 'sin asignar' || n === 'local';
}

function parseIsoTimeToMinutes(isoOrTime?: string): number | null {
  if (!isoOrTime) return null;
  const trimmed = isoOrTime.trim();
  if (/^\d{1,2}:\d{2}/.test(trimmed)) {
    return parseTimeToMinutesSafe(trimmed);
  }
  const tIdx = trimmed.indexOf('T');
  if (tIdx >= 0) {
    const dt = new Date(trimmed);
    if (!isNaN(dt.getTime())) {
      return dt.getHours() * 60 + dt.getMinutes();
    }
    const hhmm = trimmed.slice(tIdx + 1, tIdx + 6);
    return parseTimeToMinutesSafe(hhmm);
  }
  return null;
}

function enumerateDateRange(dateFrom: string, dateTo: string): string[] {
  if (!dateFrom || !dateTo) return [];
  const start = dateFrom <= dateTo ? dateFrom : dateTo;
  const end = dateFrom <= dateTo ? dateTo : dateFrom;
  const dStart = new Date(`${start}T12:00:00`);
  const dEnd = new Date(`${end}T12:00:00`);
  if (isNaN(dStart.getTime()) || isNaN(dEnd.getTime())) return [];

  const result: string[] = [];
  const cur = new Date(dStart.getTime());
  let guard = 0;
  while (cur.getTime() <= dEnd.getTime() && guard < 370) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
    guard += 1;
  }
  return result;
}

interface TimeWindow {
  startMin: number;
  endMin: number;
}

function classifyShiftCategory(windows: TimeWindow[], isScheduled: boolean): RRHHShiftCategory {
  if (!isScheduled || windows.length === 0) return 'sin_horario';
  if (windows.length >= 2) return 'cortado';
  const w = windows[0];
  const dur = Math.max(0, w.endMin - w.startMin);
  if (dur >= 360) return 'corrido';
  if (w.endMin <= 14 * 60 + 30) return 'manana';
  if (w.startMin >= 13 * 60) return 'tarde';
  return 'corrido';
}

function formatWindowsLabel(windows: TimeWindow[], isScheduled: boolean): string {
  if (!isScheduled || windows.length === 0) return 'Sin horario cargado';
  const fmt = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  return windows.map((w) => `${fmt(w.startMin)}-${fmt(w.endMin)}`).join(' / ');
}

function isMinuteWithinWindows(mins: number | null, windows: TimeWindow[], bufferMinutes = 45): boolean {
  if (mins === null || windows.length === 0) return true;
  return windows.some((w) => mins >= w.startMin - bufferMinutes && mins <= w.endMin + bufferMinutes);
}

function computeWorkedHoursFromPunches(punches: RRHHNormalizedCheckIn[]): {
  hours: number;
  windows: TimeWindow[];
} {
  const entries: number[] = [];
  const exits: number[] = [];
  punches.forEach((p) => {
    const m = parseTimeToMinutesSafe(p.timeStr);
    if (m === null) return;
    if (p.type === 'exit') exits.push(m);
    else entries.push(m);
  });
  entries.sort((a, b) => a - b);
  exits.sort((a, b) => a - b);

  let totalMins = 0;
  const windows: TimeWindow[] = [];
  const pairs = Math.min(entries.length, exits.length);
  for (let i = 0; i < pairs; i++) {
    const diff = exits[i] - entries[i];
    if (diff > 10 && diff < 16 * 60) {
      totalMins += diff;
      windows.push({ startMin: entries[i], endMin: exits[i] });
    }
  }
  return { hours: totalMins / 60, windows };
}

function isFinalTaskCol(colId?: string, taskColumns?: KanbanColumnConfig[]): boolean {
  const norm = normPersonName(colId);
  if (
    norm.includes('complet') ||
    norm.includes('finaliz') ||
    norm.includes('hech') ||
    norm.includes('cerrad') ||
    norm === 'done'
  ) {
    return true;
  }
  if (Array.isArray(taskColumns) && taskColumns.length > 0) {
    const last = taskColumns[taskColumns.length - 1];
    if (last && last.id === colId) return true;
  }
  return false;
}

function parseFlexibleIsoMs(raw?: string, preferUtcSuffix = false): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const normalized = !hasTz && preferUtcSuffix && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? `${s}Z` : s;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

function computeTaskResolutionHours(
  task: CRMTask,
  taskColumns: KanbanColumnConfig[]
): number | null {
  const startRaw = task.createdAt || '';
  const startHasUtc = /Z$/i.test(startRaw.trim());
  const startMs = parseFlexibleIsoMs(startRaw, false);
  if (startMs === null) return null;

  const candidateEnds: string[] = [];
  (task.activityLog || []).forEach((act) => {
    if (!act?.createdAt) return;
    const summaryNorm = normPersonName(act.summary);
    if (
      act.action === 'moved' &&
      (summaryNorm.includes('complet') ||
        summaryNorm.includes('finaliz') ||
        summaryNorm.includes('hech') ||
        summaryNorm.includes('100'))
    ) {
      candidateEnds.push(act.createdAt);
    }
  });
  (task.advanceLogs || []).forEach((adv) => {
    if (adv?.createdAt && Number(adv.progressPercent || 0) >= 100) {
      candidateEnds.push(adv.createdAt);
    }
  });

  const isDone = isFinalTaskCol(task.columnId, taskColumns) || Number(task.progressPercent || 0) >= 100;
  if (candidateEnds.length === 0 && isDone) {
    if (task.archivedAt) candidateEnds.push(task.archivedAt);
    if (task.updatedAt) candidateEnds.push(task.updatedAt);
  }
  if (candidateEnds.length === 0) return null;

  let bestEndMs: number | null = null;
  for (const raw of candidateEnds) {
    let ms = parseFlexibleIsoMs(raw, startHasUtc);
    if (ms !== null && ms < startMs && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw.trim())) {
      const alt = parseFlexibleIsoMs(raw, !startHasUtc);
      if (alt !== null && alt >= startMs) ms = alt;
    }
    if (ms !== null && ms >= startMs) {
      if (bestEndMs === null || ms > bestEndMs) bestEndMs = ms;
    }
  }

  if (bestEndMs === null) return null;
  const hours = (bestEndMs - startMs) / 3_600_000;
  if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 365) return null;
  return Math.round(hours * 100) / 100;
}

export function buildRRHHPerformanceAnalytics(
  params: BuildRRHHPerformanceAnalyticsParams
): RRHHPerformanceAnalyticsResult {
  const {
    legajos,
    checkIns,
    salesRows,
    noVentas,
    tasks,
    priceQuotes = [],
    leadVisits = [],
    taskColumns = [],
    branches,
    rrhhConfig = null,
    dateFrom,
    dateTo,
    branchFilter = 'todas',
    employeeFilter = 'todos',
    shiftFilter = 'todos',
  } = params;

  const cleanFrom = dateFrom <= dateTo ? dateFrom : dateTo;
  const cleanTo = dateFrom <= dateTo ? dateTo : dateFrom;
  const toleranceMinutes = Number(rrhhConfig?.lateToleranceMinutes ?? 10);
  const datesInRange = enumerateDateRange(cleanFrom, cleanTo);

  // 1. Re-evaluar TODOS los fichajes en rango contra el horario vigente de cada período (y horario cortado)
  const inRangeRawCheckIns = checkIns.filter((c) => {
    const d = c.dateStr || (c.timestamp || '').slice(0, 10);
    return Boolean(d) && d >= cleanFrom && d <= cleanTo;
  });

  const normalizedAllInRange: RRHHNormalizedCheckIn[] = inRangeRawCheckIns.map((c) =>
    normalizeCheckInWithSchedule(c, legajos, branches, toleranceMinutes, inRangeRawCheckIns)
  );

  // 2. Construir catálogo de colaboradores conocidos (legajos + fichajes sin legajo)
  interface CollabIdentity {
    key: string;
    name: string;
    email: string;
    assignedBranch: string;
    isRotative: boolean;
    legajo?: RRHHEmployeeRecord;
  }

  const collabMap = new Map<string, CollabIdentity>();

  legajos.forEach((leg) => {
    const name = fixUtf8Encoding(leg.fullName || leg.name || '').trim();
    const key = normPersonName(name);
    if (!key) return;
    const rawAssigned = fixUtf8Encoding(leg.assignedBranch || 'Rotativo').trim();
    const isRotative =
      !rawAssigned ||
      rawAssigned.toLowerCase() === 'rotativo' ||
      rawAssigned.toLowerCase() === 'todas' ||
      rawAssigned.toLowerCase() === 'sin local fijo';
    collabMap.set(key, {
      key,
      name,
      email: (leg.email || '').toLowerCase().trim(),
      assignedBranch: isRotative
        ? 'Rotativo'
        : resolveConfiguredBranchName(rawAssigned, branches, true),
      isRotative,
      legajo: leg,
    });
  });

  normalizedAllInRange.forEach((chk) => {
    const name = fixUtf8Encoding(chk.employeeName || '').trim();
    const key = normPersonName(name);
    if (!key) return;
    // Verificar si coincide con un legajo existente por email o nombre
    const existing = Array.from(collabMap.values()).find(
      (c) =>
        c.key === key ||
        (chk.employeeEmail && c.email && c.email === chk.employeeEmail.toLowerCase().trim()) ||
        personNameMatches(name, c.name)
    );
    if (!existing) {
      collabMap.set(key, {
        key,
        name,
        email: (chk.employeeEmail || '').toLowerCase().trim(),
        assignedBranch: resolveConfiguredBranchName(chk.branch || 'Sin sucursal', branches, true),
        isRotative: false,
      });
    }
  });

  const allCollabs = Array.from(collabMap.values());

  // Helper para encontrar la identidad de colaborador dado un nombre/email libre
  const resolveCollabByNameOrEmail = (rawName?: string, rawEmail?: string): CollabIdentity | null => {
    const emailNorm = (rawEmail || '').toLowerCase().trim();
    if (emailNorm) {
      const byEmail = allCollabs.find((c) => c.email && c.email === emailNorm);
      if (byEmail) return byEmail;
    }
    if (!rawName || isGeneralSellerLabel(rawName)) return null;
    const exact = collabMap.get(normPersonName(rawName));
    if (exact) return exact;
    const matches = allCollabs.filter((c) => personNameMatches(rawName, c.name));
    if (matches.length === 1) return matches[0];
    return null;
  };

  // Agrupar fichajes por (employeeKey, dateIso)
  const punchesByCollabDay = new Map<string, RRHHNormalizedCheckIn[]>();
  normalizedAllInRange.forEach((chk) => {
    const d = chk.dateStr || (chk.timestamp || '').slice(0, 10);
    if (!d) return;
    const collab = resolveCollabByNameOrEmail(chk.employeeName, chk.employeeEmail);
    const key = collab ? collab.key : normPersonName(chk.employeeName);
    if (!key) return;
    const mapKey = `${key}::${d}`;
    const arr = punchesByCollabDay.get(mapKey) || [];
    arr.push(chk);
    punchesByCollabDay.set(mapKey, arr);
  });

  // Filtrar ventas y no-ventas al rango de fechas primero
  const rangeSales = salesRows.filter((r) => Boolean(r.dateIso) && r.dateIso >= cleanFrom && r.dateIso <= cleanTo);
  const rangeNoVentas = noVentas.filter((nv) => Boolean(nv.dateIso) && nv.dateIso >= cleanFrom && nv.dateIso <= cleanTo);

  // 3. Construir todos los turnos día x colaborador dentro del rango (antes de filtrar por empleado/turno para permitir reparto equitativo de ventas "General" en salón)
  interface InternalDayShift {
    id: string;
    dateIso: string;
    collab: CollabIdentity;
    branch: string;
    branchNorm: string;
    windows: TimeWindow[];
    isScheduled: boolean;
    shiftCategory: RRHHShiftCategory;
    scheduleLabel: string;
    scheduledHours: number;
    workedHours: number;
    effectiveHours: number;
    punches: RRHHNormalizedCheckIn[];
    attendanceStatus: DailyShiftAnalyticsRow['attendanceStatus'];
    lateMinutes: number;
    earlyLeaveMinutes: number;
    salesAmount: number;
    directSalesAmount: number;
    directInvoiceSet: Set<string>;
    sharedSalonSalesAmount: number;
    branchShiftSalesAmount: number;
    branchShiftInvoiceSet: Set<string>;
    invoiceSet: Set<string>;
    unitsCount: number;
    noVentasCount: number;
    noVentaReasons: Record<string, number>;
    tasksExecutedSet: Set<string>;
    tasksCompletedSet: Set<string>;
    taskDurationsMap: Map<string, number>;
    taskTitlesMap: Map<string, string>;
    taskActionsCount: number;
  }

  const dayShiftMap = new Map<string, InternalDayShift>();
  const shiftsByDateBranch = new Map<string, InternalDayShift[]>();

  const registerDayShift = (shift: InternalDayShift) => {
    const key = `${shift.collab.key}::${shift.dateIso}`;
    dayShiftMap.set(key, shift);
    const dbKey = `${shift.dateIso}::${shift.branchNorm}`;
    const arr = shiftsByDateBranch.get(dbKey) || [];
    arr.push(shift);
    shiftsByDateBranch.set(dbKey, arr);
  };

  allCollabs.forEach((collab) => {
    datesInRange.forEach((dateIso) => {
      const punches = punchesByCollabDay.get(`${collab.key}::${dateIso}`) || [];
      const daySchedule = collab.legajo
        ? resolvePeriodAwareDaySchedule(collab.legajo, dateIso, branches)
        : null;

      const isScheduled =
        Boolean(daySchedule) &&
        daySchedule!.source !== 'unscheduled' &&
        daySchedule!.source !== 'vacation' &&
        !daySchedule!.entry.isOffDay &&
        daySchedule!.entry.branch !== 'Franco' &&
        daySchedule!.entry.branch !== 'Sin horario';

      const scheduledWindows: TimeWindow[] = [];
      let scheduledHours = 0;
      if (isScheduled && daySchedule) {
        const s1 = parseTimeToMinutesSafe(daySchedule.entry.startTime);
        const e1 = parseTimeToMinutesSafe(daySchedule.entry.endTime);
        if (s1 !== null && e1 !== null && e1 > s1) {
          scheduledWindows.push({ startMin: s1, endMin: e1 });
          scheduledHours += (e1 - s1) / 60;
        }
        const s2 = parseTimeToMinutesSafe(daySchedule.entry.secondStartTime);
        const e2 = parseTimeToMinutesSafe(daySchedule.entry.secondEndTime);
        if (s2 !== null && e2 !== null && e2 > s2) {
          scheduledWindows.push({ startMin: s2, endMin: e2 });
          scheduledHours += (e2 - s2) / 60;
        }
      }

      const punchCalc = computeWorkedHoursFromPunches(punches);
      const workedHours = punchCalc.hours;

      // Solo creamos turno si estuvo programado O si fichó ese día
      if (!isScheduled && punches.length === 0) return;

      // Sucursal real del día: priorizar fichaje GPS (cubre rotaciones de último momento), luego horario asignado
      const rawDayBranch =
        punches.find((p) => p.type !== 'exit')?.branch ||
        punches[0]?.branch ||
        (isScheduled ? daySchedule?.entry.branch : '') ||
        collab.assignedBranch ||
        'Sin sucursal';
      const resolvedBranch =
        rawDayBranch && rawDayBranch !== 'Rotativo'
          ? resolveConfiguredBranchName(rawDayBranch, branches, true)
          : 'Rotativo';

      const effectiveWindows =
        scheduledWindows.length > 0 ? scheduledWindows : punchCalc.windows;
      const shiftCategory = classifyShiftCategory(scheduledWindows, isScheduled);
      const scheduleLabel = isScheduled
        ? formatWindowsLabel(scheduledWindows, true)
        : punchCalc.windows.length > 0
          ? `Fichado ${formatWindowsLabel(punchCalc.windows, true)}`
          : 'Sin horario cargado';

      // Estado de asistencia del día (ya normalizado contra período y cortado)
      const evaluatedEntries = punches.filter((p) => p.type !== 'exit' && !p.isUnscheduled);
      const evaluatedExits = punches.filter((p) => p.type === 'exit' && !p.isUnscheduled);
      const lateMinutes = evaluatedEntries.reduce((acc, p) => acc + (Number(p.lateMinutes) || 0), 0);
      const earlyLeaveMinutes = evaluatedExits.reduce(
        (acc, p) => acc + (Number(p.earlyLeaveMinutes) || 0),
        0
      );

      let attendanceStatus: DailyShiftAnalyticsRow['attendanceStatus'] = 'no_punch';
      if (punches.length === 0) {
        attendanceStatus = 'no_punch';
      } else if (punches.every((p) => p.isUnscheduled)) {
        attendanceStatus = 'unscheduled';
      } else if (punches.some((p) => !p.isUnscheduled && p.status === 'wrong_branch')) {
        attendanceStatus = 'wrong_branch';
      } else if (evaluatedEntries.some((p) => p.status === 'late')) {
        attendanceStatus = 'late';
      } else if (evaluatedExits.some((p) => p.status === 'early_exit')) {
        attendanceStatus = 'early_exit';
      } else {
        attendanceStatus = 'on_time';
      }

      registerDayShift({
        id: `${collab.key}::${dateIso}`,
        dateIso,
        collab,
        branch: resolvedBranch,
        branchNorm: normalizeSalesLocal(resolvedBranch),
        windows: effectiveWindows,
        isScheduled,
        shiftCategory,
        scheduleLabel,
        scheduledHours,
        workedHours,
        effectiveHours: workedHours > 0 ? workedHours : scheduledHours,
        punches,
        attendanceStatus,
        lateMinutes,
        earlyLeaveMinutes,
        salesAmount: 0,
        directSalesAmount: 0,
        directInvoiceSet: new Set<string>(),
        sharedSalonSalesAmount: 0,
        branchShiftSalesAmount: 0,
        branchShiftInvoiceSet: new Set<string>(),
        invoiceSet: new Set<string>(),
        unitsCount: 0,
        noVentasCount: 0,
        noVentaReasons: {},
        tasksExecutedSet: new Set<string>(),
        tasksCompletedSet: new Set<string>(),
        taskDurationsMap: new Map<string, number>(),
        taskTitlesMap: new Map<string, string>(),
        taskActionsCount: 0,
      });
    });
  });

  // Helper: garantizar un registro día-turno cuando un colaborador vendió/cargó No Venta/ejecutó tarea sin horario cargado ni fichaje
  const getOrCreateAdHocShift = (
    collab: CollabIdentity,
    dateIso: string,
    rawBranch?: string
  ): InternalDayShift => {
    const key = `${collab.key}::${dateIso}`;
    const existing = dayShiftMap.get(key);
    if (existing) return existing;
    const resolvedBranch = rawBranch
      ? resolveConfiguredBranchName(rawBranch, branches, true)
      : collab.assignedBranch || 'Sin sucursal';
    const created: InternalDayShift = {
      id: key,
      dateIso,
      collab,
      branch: resolvedBranch,
      branchNorm: normalizeSalesLocal(resolvedBranch),
      windows: [],
      isScheduled: false,
      shiftCategory: 'sin_horario',
      scheduleLabel: 'Sin horario cargado',
      scheduledHours: 0,
      workedHours: 0,
      effectiveHours: 0,
      punches: [],
      attendanceStatus: 'unscheduled',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      salesAmount: 0,
      directSalesAmount: 0,
      directInvoiceSet: new Set<string>(),
      sharedSalonSalesAmount: 0,
      branchShiftSalesAmount: 0,
      branchShiftInvoiceSet: new Set<string>(),
      invoiceSet: new Set<string>(),
      unitsCount: 0,
      noVentasCount: 0,
      noVentaReasons: {},
      tasksExecutedSet: new Set<string>(),
      tasksCompletedSet: new Set<string>(),
      taskDurationsMap: new Map<string, number>(),
      taskTitlesMap: new Map<string, string>(),
      taskActionsCount: 0,
    };
    registerDayShift(created);
    return created;
  };

  // 4. Cruzar VENTAS con cada turno/colaborador (respetando horario, ventas propias vs ventas totales del local en su turno)
  rangeSales.forEach((row) => {
    const dateIso = row.dateIso;
    const amt = Number(row.total) || 0;
    const units = Number(row.cantidad) || 0;
    const invoiceKey = (row.factura || row.id || '').trim();
    const saleMins = parseIsoTimeToMinutes(row.hora);
    const saleBranchNorm = normalizeSalesLocal(row.local);

    // 4A. Ventas totales del local durante los turnos activos en esa sucursal y horario
    const branchShifts = shiftsByDateBranch.get(`${dateIso}::${saleBranchNorm}`) || [];
    const scheduledOrPunchedShifts = branchShifts.filter((s) => s.windows.length > 0);
    const activeBranchShifts = scheduledOrPunchedShifts.filter((s) =>
      isMinuteWithinWindows(saleMins, s.windows, 15)
    );
    const branchCreditedIds = new Set<string>();
    activeBranchShifts.forEach((s) => {
      s.branchShiftSalesAmount += amt;
      if (invoiceKey) s.branchShiftInvoiceSet.add(invoiceKey);
      branchCreditedIds.add(s.id);
    });

    // 4B. Venta directa (atribuida nominalmente a un vendedor)
    const directCollab = resolveCollabByNameOrEmail(row.vendedor);
    if (directCollab) {
      const shift = getOrCreateAdHocShift(directCollab, dateIso, row.local);
      shift.salesAmount += amt;
      shift.directSalesAmount += amt;
      shift.unitsCount += units;
      if (invoiceKey) {
        shift.invoiceSet.add(invoiceKey);
        shift.directInvoiceSet.add(invoiceKey);
      }
      // Garantizar que sus ventas propias siempre sumen al total del local en su turno (aunque la factura no tuviera hora o fuera ad-hoc)
      if (!branchCreditedIds.has(shift.id)) {
        shift.branchShiftSalesAmount += amt;
        if (invoiceKey) shift.branchShiftInvoiceSet.add(invoiceKey);
      }
      return;
    }

    // 4C. Venta de salón "General" -> cruzar por sucursal + franja horaria exacta con quienes estaban de turno
    if (isGeneralSellerLabel(row.vendedor)) {
      const activeAtHour = branchShifts.filter((s) =>
        isMinuteWithinWindows(saleMins, s.windows, 30)
      );
      const recipients = activeAtHour.length > 0 ? activeAtHour : branchShifts;
      if (recipients.length > 0) {
        const shareAmt = amt / recipients.length;
        const shareUnits = units / recipients.length;
        recipients.forEach((s) => {
          s.salesAmount += shareAmt;
          s.sharedSalonSalesAmount += shareAmt;
          s.unitsCount += shareUnits;
          if (invoiceKey) s.invoiceSet.add(invoiceKey);
          if (!branchCreditedIds.has(s.id)) {
            s.branchShiftSalesAmount += amt;
            if (invoiceKey) s.branchShiftInvoiceSet.add(invoiceKey);
          }
        });
      }
    }
  });

  // 5. Cruzar NO VENTAS con cada turno/colaborador
  rangeNoVentas.forEach((nv) => {
    const dateIso = nv.dateIso;
    const nvMins = parseIsoTimeToMinutes(nv.hora);
    const nvBranchNorm = normalizeSalesLocal(nv.local);
    const reason = fixUtf8Encoding(nv.razon || 'Sin motivo especificado').trim() || 'Sin motivo';

    const directCollab =
      resolveCollabByNameOrEmail(nv.vendedor) || resolveCollabByNameOrEmail(nv.createdBy);
    if (directCollab) {
      const shift = getOrCreateAdHocShift(directCollab, dateIso, nv.local);
      shift.noVentasCount += 1;
      shift.noVentaReasons[reason] = (shift.noVentaReasons[reason] || 0) + 1;
      return;
    }

    if (isGeneralSellerLabel(nv.vendedor)) {
      const branchShifts = shiftsByDateBranch.get(`${dateIso}::${nvBranchNorm}`) || [];
      const activeAtHour = branchShifts.filter((s) =>
        isMinuteWithinWindows(nvMins, s.windows, 30)
      );
      if (activeAtHour.length === 1) {
        const s = activeAtHour[0];
        s.noVentasCount += 1;
        s.noVentaReasons[reason] = (s.noVentaReasons[reason] || 0) + 1;
      }
    }
  });

  // 6. Cruzar TAREAS EJECUTADAS (activityLog, advanceLogs, tareas completadas y demora de resolución)
  const pendingTasksByCollabKey = new Map<string, Set<string>>();

  tasks.forEach((task) => {
    const taskTitle = fixUtf8Encoding(task.title || 'Tarea').trim();
    const isTaskDone =
      isFinalTaskCol(task.columnId, taskColumns) || Number(task.progressPercent || 0) >= 100;
    const resolutionHours = computeTaskResolutionHours(task, taskColumns);

    // Contar tareas abiertas/pendientes actualmente asignadas (respetando filtro de sucursal si aplica)
    if (!isTaskDone && !task.archivedToHistory) {
      const taskMatchesBranch =
        branchFilter === 'todas' || !task.branch || branchMatches(task.branch, branchFilter);
      if (taskMatchesBranch) {
        const assignees = Array.from(
          new Set(
            [
              task.assignedTo,
              ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
            ].filter(Boolean)
          )
        );
        assignees.forEach((person) => {
          const collab = resolveCollabByNameOrEmail(person);
          if (!collab) return;
          const set = pendingTasksByCollabKey.get(collab.key) || new Set<string>();
          set.add(task.id);
          pendingTasksByCollabKey.set(collab.key, set);
        });
      }
    }

    let matchedFromLogInRange = false;

    // 6A. Historial de actividad (movimientos, avances, progreso, comentarios)
    (task.activityLog || []).forEach((act) => {
      if (!act?.createdAt) return;
      const d = act.createdAt.slice(0, 10);
      if (d < cleanFrom || d > cleanTo) return;
      const collab = resolveCollabByNameOrEmail(act.actor);
      if (!collab) return;

      const shift = getOrCreateAdHocShift(collab, d, act.branch || task.branch);
      const actMins = parseIsoTimeToMinutes(act.createdAt);
      if (shift.windows.length === 0 || isMinuteWithinWindows(actMins, shift.windows, 90)) {
        matchedFromLogInRange = true;
        shift.tasksExecutedSet.add(task.id);
        shift.taskTitlesMap.set(task.id, taskTitle);
        shift.taskActionsCount += 1;
        const summaryNorm = normPersonName(act.summary);
        if (
          act.action === 'moved' &&
          (summaryNorm.includes('complet') ||
            summaryNorm.includes('finaliz') ||
            summaryNorm.includes('hech') ||
            summaryNorm.includes('100'))
        ) {
          shift.tasksCompletedSet.add(task.id);
          if (resolutionHours !== null) shift.taskDurationsMap.set(task.id, resolutionHours);
        }
      }
    });

    // 6B. Logs de avance explícitos
    (task.advanceLogs || []).forEach((adv) => {
      if (!adv?.createdAt) return;
      const d = adv.createdAt.slice(0, 10);
      if (d < cleanFrom || d > cleanTo) return;
      const collab = resolveCollabByNameOrEmail(adv.author);
      if (!collab) return;
      const shift = getOrCreateAdHocShift(collab, d, task.branch);
      matchedFromLogInRange = true;
      shift.tasksExecutedSet.add(task.id);
      shift.taskTitlesMap.set(task.id, taskTitle);
      shift.taskActionsCount += 1;
      if (Number(adv.progressPercent || 0) >= 100) {
        shift.tasksCompletedSet.add(task.id);
        if (resolutionHours !== null) shift.taskDurationsMap.set(task.id, resolutionHours);
      }
    });

    // 6C. Fallback si una tarea se completó en el rango sin activityLog detallado
    if (isTaskDone) {
      const doneDate = (task.updatedAt || task.archivedAt || '').slice(0, 10);
      if (doneDate && doneDate >= cleanFrom && doneDate <= cleanTo) {
        const assignees = Array.from(
          new Set(
            [
              task.assignedTo,
              ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
            ].filter(Boolean)
          )
        );
        assignees.forEach((person) => {
          const collab = resolveCollabByNameOrEmail(person);
          if (!collab) return;
          const shift = getOrCreateAdHocShift(collab, doneDate, task.branch);
          if (!matchedFromLogInRange || !shift.tasksCompletedSet.has(task.id)) {
            shift.tasksExecutedSet.add(task.id);
            shift.tasksCompletedSet.add(task.id);
            shift.taskTitlesMap.set(task.id, taskTitle);
            if (resolutionHours !== null) shift.taskDurationsMap.set(task.id, resolutionHours);
            if (!matchedFromLogInRange) shift.taskActionsCount += 1;
          }
        });
      }
    }
  });

  // 7. Aplicar filtros de sucursal, colaborador y turno sobre los turnos generados
  const empFilterNorm =
    employeeFilter && employeeFilter !== 'todos' ? normPersonName(employeeFilter) : '';

  const filteredInternalShifts = Array.from(dayShiftMap.values()).filter((s) => {
    if (branchFilter !== 'todas' && !branchMatches(s.branch, branchFilter)) return false;
    if (empFilterNorm && s.collab.key !== empFilterNorm && !personNameMatches(s.collab.name, employeeFilter)) {
      return false;
    }
    if (shiftFilter !== 'todos' && s.shiftCategory !== shiftFilter) return false;
    return true;
  });

  // Filtrar también normalizedCheckIns para la tabla/detalle
  const filteredNormalizedCheckIns = normalizedAllInRange.filter((c) => {
    if (branchFilter !== 'todas' && !branchMatches(c.branch, branchFilter)) return false;
    if (empFilterNorm && !personNameMatches(c.employeeName, employeeFilter)) return false;
    if (shiftFilter !== 'todos') {
      const collab = resolveCollabByNameOrEmail(c.employeeName, c.employeeEmail);
      const d = c.dateStr || (c.timestamp || '').slice(0, 10);
      const shift = collab ? dayShiftMap.get(`${collab.key}::${d}`) : undefined;
      if (!shift || shift.shiftCategory !== shiftFilter) return false;
    }
    return true;
  });

  // 8. Mapear DailyShiftAnalyticsRow (ordenado por fecha descendente)
  const dailyShifts: DailyShiftAnalyticsRow[] = filteredInternalShifts
    .map((s) => {
      const tickets = s.invoiceSet.size;
      const denom = tickets + s.noVentasCount;
      return {
        id: s.id,
        dateIso: s.dateIso,
        employeeKey: s.collab.key,
        employeeName: s.collab.name,
        branch: s.branch,
        shiftCategory: s.shiftCategory,
        scheduleLabel: s.scheduleLabel,
        isScheduled: s.isScheduled,
        scheduledHours: Math.round(s.scheduledHours * 100) / 100,
        workedHours: Math.round(s.workedHours * 100) / 100,
        effectiveHours: Math.round(s.effectiveHours * 100) / 100,
        attendanceStatus: s.attendanceStatus,
        lateMinutes: s.lateMinutes,
        earlyLeaveMinutes: s.earlyLeaveMinutes,
        punchesCount: s.punches.length,
        salesAmount: Math.round(s.salesAmount * 100) / 100,
        directSalesAmount: Math.round(s.directSalesAmount * 100) / 100,
        directTicketsCount: s.directInvoiceSet.size,
        sharedSalonSalesAmount: Math.round(s.sharedSalonSalesAmount * 100) / 100,
        branchShiftSalesAmount: Math.round(s.branchShiftSalesAmount * 100) / 100,
        branchShiftTicketsCount: s.branchShiftInvoiceSet.size,
        ticketsCount: tickets,
        unitsCount: Math.round(s.unitsCount * 10) / 10,
        noVentasCount: s.noVentasCount,
        conversionPct: denom > 0 ? Math.round((tickets / denom) * 1000) / 10 : null,
        tasksExecutedCount: s.tasksExecutedSet.size,
        tasksCompletedCount: s.tasksCompletedSet.size,
        taskActionsCount: s.taskActionsCount,
        taskTitles: Array.from(s.taskTitlesMap.values()),
      };
    })
    .sort((a, b) => {
      const cmp = b.dateIso.localeCompare(a.dateIso);
      if (cmp !== 0) return cmp;
      return a.employeeName.localeCompare(b.employeeName);
    });

  // 8B. Cruzar COTIZACIONES y VISITAS COMERCIALES en el período por colaborador
  const quotesByCollab = new Map<
    string,
    { count: number; approved: number; amount: number; ids: Set<string> }
  >();
  const globalQuoteIds = new Set<string>();
  let globalQuotesCount = 0;
  let globalQuotesApprovedCount = 0;
  let globalQuotesAmount = 0;

  priceQuotes.forEach((q) => {
    const qDate = (q.dateIso || q.createdAt || '').slice(0, 10);
    if (!qDate || qDate < cleanFrom || qDate > cleanTo) return;
    if (branchFilter !== 'todas' && q.branch && !branchMatches(q.branch, branchFilter)) return;

    const rawActors =
      Array.isArray(q.quotedByCollaborators) && q.quotedByCollaborators.length > 0
        ? q.quotedByCollaborators
        : [q.createdBySeller, q.createdBy].filter(Boolean);

    const matchedCollabs = new Map<string, CollabIdentity>();
    rawActors.forEach((actor) => {
      const c = resolveCollabByNameOrEmail(actor);
      if (c) matchedCollabs.set(c.key, c);
    });

    const isApproved = q.status === 'aprobada' || q.status === 'crm_enviada';
    const qTotal = Number(q.total) || 0;

    let anyPassedEmployeeFilter = false;
    matchedCollabs.forEach((c) => {
      if (empFilterNorm && c.key !== empFilterNorm && !personNameMatches(c.name, employeeFilter)) {
        return;
      }
      anyPassedEmployeeFilter = true;
      const cur = quotesByCollab.get(c.key) || {
        count: 0,
        approved: 0,
        amount: 0,
        ids: new Set<string>(),
      };
      if (!cur.ids.has(q.id)) {
        cur.ids.add(q.id);
        cur.count += 1;
        if (isApproved) cur.approved += 1;
        cur.amount += qTotal;
        quotesByCollab.set(c.key, cur);
      }
    });

    if (
      !globalQuoteIds.has(q.id) &&
      (!empFilterNorm || anyPassedEmployeeFilter)
    ) {
      globalQuoteIds.add(q.id);
      globalQuotesCount += 1;
      if (isApproved) globalQuotesApprovedCount += 1;
      globalQuotesAmount += qTotal;
    }
  });

  const visitsByCollab = new Map<string, Set<string>>();
  const globalVisitIds = new Set<string>();
  leadVisits.forEach((v) => {
    const vDate = (v.date || v.createdAt || '').slice(0, 10);
    if (!vDate || vDate < cleanFrom || vDate > cleanTo) return;
    if (branchFilter !== 'todas' && v.branch && !branchMatches(v.branch, branchFilter)) return;

    const actors = [v.seller, v.secondaryCollaborator].filter(Boolean);
    let anyPassed = false;
    actors.forEach((actor) => {
      const c = resolveCollabByNameOrEmail(actor);
      if (!c) return;
      if (empFilterNorm && c.key !== empFilterNorm && !personNameMatches(c.name, employeeFilter)) {
        return;
      }
      anyPassed = true;
      const set = visitsByCollab.get(c.key) || new Set<string>();
      set.add(v.id);
      visitsByCollab.set(c.key, set);
    });
    if (!empFilterNorm || anyPassed) {
      globalVisitIds.add(v.id);
    }
  });

  // 9. Agregar por Colaborador (con desglose por local para rotativos)
  const collabAggMap = new Map<
    string,
    {
      collab: CollabIdentity;
      shifts: InternalDayShift[];
      branchMap: Map<string, CollaboratorBranchSplit>;
      shiftTypeCount: Map<RRHHShiftCategory, number>;
      tasksExecutedSet: Set<string>;
      tasksCompletedSet: Set<string>;
      taskDurationsMap: Map<string, number>;
    }
  >();

  const ensureCollabAgg = (collab: CollabIdentity) => {
    let agg = collabAggMap.get(collab.key);
    if (!agg) {
      agg = {
        collab,
        shifts: [],
        branchMap: new Map<string, CollaboratorBranchSplit>(),
        shiftTypeCount: new Map<RRHHShiftCategory, number>(),
        tasksExecutedSet: new Set<string>(),
        tasksCompletedSet: new Set<string>(),
        taskDurationsMap: new Map<string, number>(),
      };
      collabAggMap.set(collab.key, agg);
    }
    return agg;
  };

  filteredInternalShifts.forEach((s) => {
    const agg = ensureCollabAgg(s.collab);
    agg.shifts.push(s);
    agg.shiftTypeCount.set(s.shiftCategory, (agg.shiftTypeCount.get(s.shiftCategory) || 0) + 1);
    s.tasksExecutedSet.forEach((tid) => agg.tasksExecutedSet.add(tid));
    s.tasksCompletedSet.forEach((tid) => agg.tasksCompletedSet.add(tid));
    s.taskDurationsMap.forEach((hrs, tid) => agg.taskDurationsMap.set(tid, hrs));

    const bSplit = agg.branchMap.get(s.branch) || {
      branch: s.branch,
      days: 0,
      hoursWorked: 0,
      salesAmount: 0,
      directSalesAmount: 0,
      branchShiftSalesAmount: 0,
      ticketsCount: 0,
      noVentasCount: 0,
      tasksExecuted: 0,
    };
    bSplit.days += 1;
    bSplit.hoursWorked += s.workedHours > 0 ? s.workedHours : s.scheduledHours;
    bSplit.salesAmount += s.salesAmount;
    bSplit.directSalesAmount += s.directSalesAmount;
    bSplit.branchShiftSalesAmount += s.branchShiftSalesAmount;
    bSplit.ticketsCount += s.invoiceSet.size;
    bSplit.noVentasCount += s.noVentasCount;
    bSplit.tasksExecuted += s.tasksExecutedSet.size;
    agg.branchMap.set(s.branch, bSplit);
  });

  // Asegurar que colaboradores con cotizaciones o visitas en el período aparezcan incluso si no ficharon (cuando shiftFilter === 'todos')
  if (shiftFilter === 'todos') {
    const extraKeys = new Set<string>([
      ...Array.from(quotesByCollab.keys()),
      ...Array.from(visitsByCollab.keys()),
    ]);
    extraKeys.forEach((ck) => {
      if (collabAggMap.has(ck)) return;
      const c = collabMap.get(ck);
      if (!c) return;
      if (empFilterNorm && c.key !== empFilterNorm && !personNameMatches(c.name, employeeFilter)) {
        return;
      }
      ensureCollabAgg(c);
    });
  }

  const allGlobalTaskDurations = new Map<string, number>();

  const collaborators: CollaboratorAnalyticsRow[] = Array.from(collabAggMap.values())
    .map((agg) => {
      let scheduledDays = 0;
      let daysWorked = 0;
      let scheduledHours = 0;
      let workedHours = 0;
      let evaluatedEntries = 0;
      let onTimeEntries = 0;
      let lateEntries = 0;
      let lateMinutesTotal = 0;
      let wrongBranchEntries = 0;
      let earlyExits = 0;
      let unscheduledPunches = 0;
      let salesAmount = 0;
      let directSalesAmount = 0;
      let directTicketsCount = 0;
      let sharedSalonSalesAmount = 0;
      let branchShiftSalesAmount = 0;
      let branchShiftTicketsCount = 0;
      let ticketsCount = 0;
      let unitsCount = 0;
      let noVentasCount = 0;
      let taskActionsCount = 0;

      agg.shifts.forEach((s) => {
        if (s.isScheduled) scheduledDays += 1;
        if (s.punches.length > 0 || s.salesAmount > 0 || s.noVentasCount > 0 || s.taskActionsCount > 0) {
          daysWorked += 1;
        }
        scheduledHours += s.scheduledHours;
        workedHours += s.workedHours;
        salesAmount += s.salesAmount;
        directSalesAmount += s.directSalesAmount;
        directTicketsCount += s.directInvoiceSet.size;
        sharedSalonSalesAmount += s.sharedSalonSalesAmount;
        branchShiftSalesAmount += s.branchShiftSalesAmount;
        branchShiftTicketsCount += s.branchShiftInvoiceSet.size;
        ticketsCount += s.invoiceSet.size;
        unitsCount += s.unitsCount;
        noVentasCount += s.noVentasCount;
        taskActionsCount += s.taskActionsCount;

        s.punches.forEach((p) => {
          if (p.isUnscheduled) {
            unscheduledPunches += 1;
            return;
          }
          if (p.type === 'exit') {
            if (p.status === 'early_exit') earlyExits += 1;
          } else {
            evaluatedEntries += 1;
            if (p.status === 'on_time') onTimeEntries += 1;
            else if (p.status === 'late') {
              lateEntries += 1;
              lateMinutesTotal += Number(p.lateMinutes) || 0;
            } else if (p.status === 'wrong_branch') {
              wrongBranchEntries += 1;
            }
          }
        });
      });

      const effectiveHours = workedHours > 0 ? workedHours : scheduledHours;
      const denomConv = ticketsCount + noVentasCount;
      const branchesWorked = Array.from(agg.branchMap.keys()).filter((b) => b !== 'Rotativo');
      const branchBreakdown = Array.from(agg.branchMap.values())
        .map((b) => ({
          ...b,
          hoursWorked: Math.round(b.hoursWorked * 10) / 10,
          salesAmount: Math.round(b.salesAmount * 100) / 100,
          directSalesAmount: Math.round(b.directSalesAmount * 100) / 100,
          branchShiftSalesAmount: Math.round(b.branchShiftSalesAmount * 100) / 100,
        }))
        .sort((a, b) => b.salesAmount - a.salesAmount || b.days - a.days);

      let dominantShift: RRHHShiftCategory = 'sin_horario';
      let maxShiftCount = -1;
      agg.shiftTypeCount.forEach((cnt, cat) => {
        if (cnt > maxShiftCount) {
          maxShiftCount = cnt;
          dominantShift = cat;
        }
      });

      const durations = Array.from(agg.taskDurationsMap.values());
      agg.taskDurationsMap.forEach((hrs, tid) => allGlobalTaskDurations.set(tid, hrs));
      const avgTaskResolutionHours =
        durations.length > 0
          ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
          : null;

      const qStat = quotesByCollab.get(agg.collab.key);
      const quotesCount = qStat?.count || 0;
      const quotesApprovedCount = qStat?.approved || 0;
      const quotesTotalAmount = Math.round((qStat?.amount || 0) * 100) / 100;
      const quotesApprovalPct =
        quotesCount > 0 ? Math.round((quotesApprovedCount / quotesCount) * 1000) / 10 : null;
      const visitsCount = visitsByCollab.get(agg.collab.key)?.size || 0;
      const tasksPendingCount = pendingTasksByCollabKey.get(agg.collab.key)?.size || 0;
      const directShareOfBranchShiftPct =
        branchShiftSalesAmount > 0
          ? Math.min(100, Math.round((directSalesAmount / branchShiftSalesAmount) * 1000) / 10)
          : null;

      return {
        employeeKey: agg.collab.key,
        employeeName: agg.collab.name,
        assignedBranch: agg.collab.assignedBranch,
        isRotative: agg.collab.isRotative || branchesWorked.length > 1,
        branchesWorked,
        branchBreakdown,
        dominantShift,
        daysWorked,
        scheduledDays,
        scheduledHours: Math.round(scheduledHours * 10) / 10,
        workedHours: Math.round(workedHours * 10) / 10,
        effectiveHours: Math.round(effectiveHours * 10) / 10,
        evaluatedEntries,
        onTimeEntries,
        lateEntries,
        lateMinutesTotal,
        wrongBranchEntries,
        earlyExits,
        unscheduledPunches,
        punctualityPct:
          evaluatedEntries > 0 ? Math.round((onTimeEntries / evaluatedEntries) * 1000) / 10 : null,
        salesAmount: Math.round(salesAmount * 100) / 100,
        directSalesAmount: Math.round(directSalesAmount * 100) / 100,
        directTicketsCount,
        sharedSalonSalesAmount: Math.round(sharedSalonSalesAmount * 100) / 100,
        branchShiftSalesAmount: Math.round(branchShiftSalesAmount * 100) / 100,
        branchShiftTicketsCount,
        directShareOfBranchShiftPct,
        ticketsCount,
        unitsCount: Math.round(unitsCount * 10) / 10,
        avgTicket: ticketsCount > 0 ? Math.round(salesAmount / ticketsCount) : 0,
        salesPerHour: effectiveHours > 0 ? Math.round(salesAmount / effectiveHours) : 0,
        noVentasCount,
        conversionPct: denomConv > 0 ? Math.round((ticketsCount / denomConv) * 1000) / 10 : null,
        tasksExecutedCount: agg.tasksExecutedSet.size,
        tasksCompletedCount: agg.tasksCompletedSet.size,
        tasksPendingCount,
        taskActionsCount,
        avgTaskResolutionHours,
        resolvedTasksWithDurationCount: durations.length,
        quotesCount,
        quotesApprovedCount,
        quotesTotalAmount,
        quotesApprovalPct,
        visitsCount,
      };
    })
    .sort(
      (a, b) =>
        b.salesAmount - a.salesAmount ||
        b.quotesCount - a.quotesCount ||
        b.workedHours - a.workedHours ||
        a.employeeName.localeCompare(b.employeeName)
    );

  // 10. Resumen por Tipo de Turno (Cortado vs Corrido vs Mañana vs Tarde)
  const shiftCatAgg = new Map<
    RRHHShiftCategory,
    {
      shiftsCount: number;
      workedHours: number;
      salesAmount: number;
      ticketsCount: number;
      noVentasCount: number;
      tasksExecutedCount: number;
      tasksCompletedCount: number;
    }
  >();

  filteredInternalShifts.forEach((s) => {
    const cur = shiftCatAgg.get(s.shiftCategory) || {
      shiftsCount: 0,
      workedHours: 0,
      salesAmount: 0,
      ticketsCount: 0,
      noVentasCount: 0,
      tasksExecutedCount: 0,
      tasksCompletedCount: 0,
    };
    cur.shiftsCount += 1;
    cur.workedHours += s.workedHours > 0 ? s.workedHours : s.scheduledHours;
    cur.salesAmount += s.salesAmount;
    cur.ticketsCount += s.invoiceSet.size;
    cur.noVentasCount += s.noVentasCount;
    cur.tasksExecutedCount += s.tasksExecutedSet.size;
    cur.tasksCompletedCount += s.tasksCompletedSet.size;
    shiftCatAgg.set(s.shiftCategory, cur);
  });

  const shiftOrder: RRHHShiftCategory[] = ['cortado', 'corrido', 'manana', 'tarde', 'sin_horario'];
  const byShiftCategory: ShiftCategorySummaryRow[] = shiftOrder
    .filter((cat) => shiftCatAgg.has(cat))
    .map((cat) => {
      const v = shiftCatAgg.get(cat)!;
      const denom = v.ticketsCount + v.noVentasCount;
      return {
        shiftCategory: cat,
        label: SHIFT_CATEGORY_LABELS[cat],
        shiftsCount: v.shiftsCount,
        workedHours: Math.round(v.workedHours * 10) / 10,
        salesAmount: Math.round(v.salesAmount * 100) / 100,
        ticketsCount: v.ticketsCount,
        salesPerHour: v.workedHours > 0 ? Math.round(v.salesAmount / v.workedHours) : 0,
        noVentasCount: v.noVentasCount,
        conversionPct: denom > 0 ? Math.round((v.ticketsCount / denom) * 1000) / 10 : null,
        tasksExecutedCount: v.tasksExecutedCount,
        tasksCompletedCount: v.tasksCompletedCount,
      };
    });

  // 11. Resumen por Sucursal
  const branchAggMap = new Map<
    string,
    {
      branch: string;
      hoursWorked: number;
      salesAmount: number;
      ticketsCount: number;
      noVentasCount: number;
      tasksExecutedCount: number;
      evaluatedEntries: number;
      onTimeEntries: number;
    }
  >();

  filteredInternalShifts.forEach((s) => {
    const bName = s.branch || 'Sin sucursal';
    const cur = branchAggMap.get(bName) || {
      branch: bName,
      hoursWorked: 0,
      salesAmount: 0,
      ticketsCount: 0,
      noVentasCount: 0,
      tasksExecutedCount: 0,
      evaluatedEntries: 0,
      onTimeEntries: 0,
    };
    cur.hoursWorked += s.workedHours > 0 ? s.workedHours : s.scheduledHours;
    cur.salesAmount += s.salesAmount;
    cur.ticketsCount += s.invoiceSet.size;
    cur.noVentasCount += s.noVentasCount;
    cur.tasksExecutedCount += s.tasksExecutedSet.size;
    s.punches.forEach((p) => {
      if (p.isUnscheduled || p.type === 'exit') return;
      cur.evaluatedEntries += 1;
      if (p.status === 'on_time') cur.onTimeEntries += 1;
    });
    branchAggMap.set(bName, cur);
  });

  const byBranch: BranchProductivitySummaryRow[] = Array.from(branchAggMap.values())
    .map((b) => {
      const denom = b.ticketsCount + b.noVentasCount;
      return {
        branch: b.branch,
        hoursWorked: Math.round(b.hoursWorked * 10) / 10,
        salesAmount: Math.round(b.salesAmount * 100) / 100,
        ticketsCount: b.ticketsCount,
        salesPerHour: b.hoursWorked > 0 ? Math.round(b.salesAmount / b.hoursWorked) : 0,
        noVentasCount: b.noVentasCount,
        conversionPct: denom > 0 ? Math.round((b.ticketsCount / denom) * 1000) / 10 : null,
        tasksExecutedCount: b.tasksExecutedCount,
        punctualityPct:
          b.evaluatedEntries > 0 ? Math.round((b.onTimeEntries / b.evaluatedEntries) * 1000) / 10 : null,
      };
    })
    .sort((a, b) => b.salesPerHour - a.salesPerHour || b.salesAmount - a.salesAmount);

  // 12. Top motivos de No Venta en los turnos filtrados
  const reasonTotals = new Map<string, number>();
  let totalFilteredNoVentas = 0;
  filteredInternalShifts.forEach((s) => {
    Object.entries(s.noVentaReasons).forEach(([reason, count]) => {
      reasonTotals.set(reason, (reasonTotals.get(reason) || 0) + count);
      totalFilteredNoVentas += count;
    });
  });

  const topNoVentaReasons: NoVentaReasonSummaryRow[] = Array.from(reasonTotals.entries())
    .map(([reason, count]) => ({
      reason,
      count,
      pct: totalFilteredNoVentas > 0 ? Math.round((count / totalFilteredNoVentas) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  // 13. KPI Summary global (sincronizado — sin contaminar con fichajes sin horario ni salidas del mediodía)
  let evaluatedEntriesCount = 0;
  let unscheduledPunchesCount = 0;
  let onTimeCount = 0;
  let lateCount = 0;
  let wrongBranchCount = 0;
  let earlyExitCount = 0;
  let totalLateMins = 0;

  filteredNormalizedCheckIns.forEach((c) => {
    if (c.isUnscheduled) {
      unscheduledPunchesCount += 1;
      return;
    }
    if (c.type === 'exit') {
      if (c.status === 'early_exit') earlyExitCount += 1;
    } else {
      evaluatedEntriesCount += 1;
      if (c.status === 'on_time') onTimeCount += 1;
      else if (c.status === 'late') {
        lateCount += 1;
        totalLateMins += Number(c.lateMinutes) || 0;
      } else if (c.status === 'wrong_branch') {
        wrongBranchCount += 1;
      }
    }
  });

  const totalWorkedHours = filteredInternalShifts.reduce((acc, s) => acc + s.workedHours, 0);
  const totalScheduledHours = filteredInternalShifts.reduce((acc, s) => acc + s.scheduledHours, 0);
  const totalEffectiveHours = totalWorkedHours > 0 ? totalWorkedHours : totalScheduledHours;
  const totalSalesAmount = filteredInternalShifts.reduce((acc, s) => acc + s.salesAmount, 0);
  const totalDirectSalesAmount = filteredInternalShifts.reduce(
    (acc, s) => acc + s.directSalesAmount,
    0
  );
  const totalSharedSalonSalesAmount = filteredInternalShifts.reduce(
    (acc, s) => acc + s.sharedSalonSalesAmount,
    0
  );
  const totalBranchShiftSalesAmount = filteredInternalShifts.reduce(
    (acc, s) => acc + s.branchShiftSalesAmount,
    0
  );
  const totalTicketsCount = filteredInternalShifts.reduce((acc, s) => acc + s.invoiceSet.size, 0);
  const totalUnitsCount = filteredInternalShifts.reduce((acc, s) => acc + s.unitsCount, 0);
  const totalTasksExecuted = filteredInternalShifts.reduce((acc, s) => acc + s.tasksExecutedSet.size, 0);
  const totalTasksCompleted = filteredInternalShifts.reduce((acc, s) => acc + s.tasksCompletedSet.size, 0);
  const totalTaskActions = filteredInternalShifts.reduce((acc, s) => acc + s.taskActionsCount, 0);
  const globalDenom = totalTicketsCount + totalFilteredNoVentas;
  const globalDurationsArr = Array.from(allGlobalTaskDurations.values());
  const avgTaskResolutionHours =
    globalDurationsArr.length > 0
      ? Math.round(
          (globalDurationsArr.reduce((a, b) => a + b, 0) / globalDurationsArr.length) * 10
        ) / 10
      : null;

  const summary: RRHHAnalyticsSummary = {
    totalCheckIns: filteredNormalizedCheckIns.length,
    evaluatedEntriesCount,
    unscheduledPunchesCount,
    onTimeCount,
    lateCount,
    wrongBranchCount,
    earlyExitCount,
    avgLateMinutes: lateCount > 0 ? Math.round(totalLateMins / lateCount) : 0,
    punctualityPct:
      evaluatedEntriesCount > 0 ? Math.round((onTimeCount / evaluatedEntriesCount) * 1000) / 10 : null,
    totalWorkedHours: Math.round(totalWorkedHours * 10) / 10,
    totalScheduledHours: Math.round(totalScheduledHours * 10) / 10,
    totalSalesAmount: Math.round(totalSalesAmount * 100) / 100,
    totalDirectSalesAmount: Math.round(totalDirectSalesAmount * 100) / 100,
    totalSharedSalonSalesAmount: Math.round(totalSharedSalonSalesAmount * 100) / 100,
    totalBranchShiftSalesAmount: Math.round(totalBranchShiftSalesAmount * 100) / 100,
    totalTicketsCount,
    totalUnitsCount: Math.round(totalUnitsCount * 10) / 10,
    globalSalesPerHour: totalEffectiveHours > 0 ? Math.round(totalSalesAmount / totalEffectiveHours) : 0,
    totalNoVentasCount: totalFilteredNoVentas,
    globalConversionPct: globalDenom > 0 ? Math.round((totalTicketsCount / globalDenom) * 1000) / 10 : null,
    totalTasksExecuted,
    totalTasksCompleted,
    totalTaskActions,
    avgTaskResolutionHours,
    totalQuotesCount: globalQuotesCount,
    totalQuotesApprovedCount: globalQuotesApprovedCount,
    totalQuotesAmount: Math.round(globalQuotesAmount * 100) / 100,
    totalVisitsCount: globalVisitIds.size,
  };

  // 14. Mapa de cobertura semanal sincronizado con el período seleccionado (promedio de personas programadas por día de semana en [dateFrom..dateTo])
  const coverageDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const dayNamesByGetDay = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const branchListNames =
    branches.length > 0
      ? Array.from(new Set(branches.map((b) => fixUtf8Encoding(b.name || '').trim()).filter(Boolean)))
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];

  // Usar una semana representativa dentro del período (los últimos 7 días dentro del rango o la primera semana del rango)
  const sampleDateByDayKey = new Map<string, string>();
  datesInRange.forEach((d) => {
    const dt = new Date(`${d}T12:00:00`);
    if (isNaN(dt.getTime())) return;
    const dk = dayNamesByGetDay[dt.getDay()];
    if (!sampleDateByDayKey.has(dk)) {
      sampleDateByDayKey.set(dk, d);
    }
  });

  const coverageMatrix = branchListNames.map((bName) => {
    const counts = coverageDays.map((dayKey) => {
      const sampleDate = sampleDateByDayKey.get(dayKey);
      if (!sampleDate) return 0;
      return legajos.filter((leg) => {
        if ((leg as { status?: string }).status === 'inactivo') return false;
        const res = resolvePeriodAwareDaySchedule(leg, sampleDate, branches);
        if (
          res.source === 'unscheduled' ||
          res.source === 'vacation' ||
          res.entry.isOffDay ||
          res.entry.branch === 'Franco' ||
          res.entry.branch === 'Sin horario'
        ) {
          return false;
        }
        return branchMatches(res.entry.branch, bName);
      }).length;
    });
    return { branch: bName, counts };
  });

  return {
    summary,
    normalizedCheckIns: filteredNormalizedCheckIns,
    collaborators,
    dailyShifts,
    byShiftCategory,
    byBranch,
    topNoVentaReasons,
    coverageDays,
    coverageMatrix,
  };
}
