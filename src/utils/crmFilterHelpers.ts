import { CRMOrder, CRMTask, LeadVisit } from '../types';
import { branchMatches } from './rrhhBranches';

export type TaskDelayFilter = 'all' | 'overdue' | 'due_today' | 'due_3d' | 'no_due';
export type TaskBlockFilter = 'all' | 'blocked' | 'unblocked';
export type TaskProgressFilter = 'all' | 'not_started' | 'in_progress' | 'completed';

export interface TaskFilterCriteria {
  search: string;
  tag: string; // 'todos' or tag name
  delay: TaskDelayFilter;
  blocked: TaskBlockFilter;
  progress: TaskProgressFilter;
  importance: string; // 'todas' | 'urgente' | 'alta' | 'media' | 'baja'
  todayIso?: string;
}

export type OrderDelayFilter = 'all' | 'delayed_7d' | 'stale_7d' | 'reminder_due';
export type OrderBlockFilter = 'all' | 'blocked' | 'unblocked';
export type OrderQuoteFilter = 'all' | 'with_quote' | 'without_quote' | 'client_approved' | 'with_shortages';

export interface OrderFilterCriteria {
  search: string;
  tag: string; // 'todos' | prepTag | custom tag
  delay: OrderDelayFilter;
  blocked: OrderBlockFilter;
  stage: string; // 'todas' | columnId
  quoteState: OrderQuoteFilter;
  clientType: string; // 'todos' | 'empresa' | 'consumidor_final'
  nowMs?: number;
  todayIso?: string;
}

export type VisitDelayFilter = 'all' | 'stale_7d' | 'reminder_due' | 'upcoming_next_step';
export type VisitBlockFilter = 'all' | 'blocked' | 'unblocked';
export type VisitContactFilter = 'all' | 'with_phone' | 'missing_phone' | 'with_location';

export interface VisitFilterCriteria {
  search: string;
  tag: string; // 'todos' | tag name
  delay: VisitDelayFilter;
  blocked: VisitBlockFilter;
  stage: string; // 'todas' | columnId
  contact: VisitContactFilter;
  nowMs?: number;
  todayIso?: string;
}

function getTodayIso(override?: string): string {
  if (override) return override.slice(0, 10);
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function daysSinceIso(isoOrDate: string | undefined, nowMs: number): number {
  if (!isoOrDate) return 0;
  const ts = new Date(isoOrDate).getTime();
  if (!Number.isFinite(ts)) return 0;
  return Math.floor((nowMs - ts) / (1000 * 60 * 60 * 24));
}

export function isTaskBlocked(task: CRMTask): boolean {
  if ((task.blockReason || '').trim().length > 0) return true;
  const col = String(task.columnId || '').toLowerCase();
  if (col.includes('bloq') || col.includes('trab') || col.includes('paus')) return true;
  if (
    Array.isArray(task.tags) &&
    task.tags.some((t) => {
      const k = String(t || '').toLowerCase();
      return k.includes('bloq') || k.includes('trab');
    })
  ) {
    return true;
  }
  return false;
}

export function isTaskOverdue(task: CRMTask, todayIso?: string): boolean {
  if (!task.dueDate) return false;
  if (Number(task.progressPercent || 0) >= 100) return false;
  return String(task.dueDate).slice(0, 10) < getTodayIso(todayIso);
}

export function matchesTaskFilters(task: CRMTask, criteria: TaskFilterCriteria): boolean {
  const today = getTodayIso(criteria.todayIso);

  if (criteria.importance && criteria.importance !== 'todas' && task.importance !== criteria.importance) {
    return false;
  }

  if (criteria.tag && criteria.tag !== 'todos') {
    const wanted = criteria.tag.toLowerCase();
    const tags = Array.isArray(task.tags) ? task.tags : [];
    if (!tags.some((t) => String(t || '').toLowerCase() === wanted)) {
      return false;
    }
  }

  const blocked = isTaskBlocked(task);
  if (criteria.blocked === 'blocked' && !blocked) return false;
  if (criteria.blocked === 'unblocked' && blocked) return false;

  const pct = Number(task.progressPercent || 0);
  if (criteria.progress === 'not_started' && pct > 0) return false;
  if (criteria.progress === 'in_progress' && (pct <= 0 || pct >= 100)) return false;
  if (criteria.progress === 'completed' && pct < 100) return false;

  const due = task.dueDate ? String(task.dueDate).slice(0, 10) : '';
  if (criteria.delay === 'overdue') {
    if (!due || due >= today || pct >= 100) return false;
  } else if (criteria.delay === 'due_today') {
    if (due !== today || pct >= 100) return false;
  } else if (criteria.delay === 'due_3d') {
    const maxIso = addDaysIso(today, 3);
    if (!due || due < today || due > maxIso || pct >= 100) return false;
  } else if (criteria.delay === 'no_due') {
    if (due) return false;
  }

  if (criteria.search.trim()) {
    const q = criteria.search.trim().toLowerCase();
    const hay = [
      task.title,
      task.description,
      task.assignedTo,
      ...(task.assignedToList || []),
      ...(task.tags || []),
      task.blockReason,
      task.branch,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }

  return true;
}

export function getOrderAllTags(order: CRMOrder): string[] {
  const out = new Set<string>();
  if (Array.isArray(order.tags)) {
    order.tags.forEach((t) => {
      const clean = String(t || '').trim();
      if (clean) out.add(clean);
    });
  }
  if (Array.isArray(order.prepTags)) {
    order.prepTags.forEach((p) => {
      if (p === 'en_taller') out.add('En Taller');
      else if (p === 'en_bordados') out.add('En Bordados');
      else if (p === 'esperando_pedido') out.add('Esperando Pedido');
    });
  }
  return Array.from(out);
}

export function matchesOrderFilters(
  order: CRMOrder,
  criteria: OrderFilterCriteria,
  resolvedColumnId: string,
  hasPendingShortages = false
): boolean {
  const nowMs = criteria.nowMs ?? Date.now();
  const today = getTodayIso(criteria.todayIso);

  if (criteria.clientType && criteria.clientType !== 'todos' && order.clientType !== criteria.clientType) {
    return false;
  }

  if (criteria.stage && criteria.stage !== 'todas') {
    if (resolvedColumnId.toLowerCase() !== criteria.stage.toLowerCase()) return false;
  }

  const isBlocked = Boolean((order.blockReason || '').trim());
  if (criteria.blocked === 'blocked' && !isBlocked) return false;
  if (criteria.blocked === 'unblocked' && isBlocked) return false;

  if (criteria.tag && criteria.tag !== 'todos') {
    const wanted = criteria.tag.toLowerCase();
    const orderTags = getOrderAllTags(order).map((t) => t.toLowerCase());
    const rawPrep = (order.prepTags || []).map((p) => String(p).toLowerCase());
    if (!orderTags.includes(wanted) && !rawPrep.includes(wanted)) {
      return false;
    }
  }

  const daysOld = daysSinceIso(order.date, nowMs);
  const daysWithoutMove = daysSinceIso(order.updatedAt || order.date, nowMs);
  const colNorm = resolvedColumnId.toLowerCase();
  const isDelayed = daysOld > 7 && (colNorm.includes('cotiz') || colNorm.includes('sena') || colNorm.includes('seña'));
  const reminderDue = Boolean(order.reminderDate && String(order.reminderDate).slice(0, 10) <= today);

  if (criteria.delay === 'delayed_7d' && !isDelayed) return false;
  if (criteria.delay === 'stale_7d' && daysWithoutMove < 7) return false;
  if (criteria.delay === 'reminder_due' && !reminderDue) return false;

  const hasQuote = Boolean(order.quoteId || order.quotePdfUrl);
  const approved = order.clientApprovalStatus === 'aprobada' || order.clientApprovalStatus === 'approved';
  if (criteria.quoteState === 'with_quote' && !hasQuote) return false;
  if (criteria.quoteState === 'without_quote' && hasQuote) return false;
  if (criteria.quoteState === 'client_approved' && !approved) return false;
  if (criteria.quoteState === 'with_shortages' && !hasPendingShortages) return false;

  if (criteria.search.trim()) {
    const q = criteria.search.trim().toLowerCase();
    const hay = [
      order.clientName,
      order.trackingCode,
      order.orderNumber,
      order.companyLocation,
      order.seller,
      order.secondaryCollaborator,
      order.blockReason,
      order.observations,
      ...getOrderAllTags(order),
      order.id,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }

  return true;
}

export function matchesVisitFilters(
  visit: LeadVisit,
  criteria: VisitFilterCriteria,
  resolvedColumnId: string
): boolean {
  const nowMs = criteria.nowMs ?? Date.now();
  const today = getTodayIso(criteria.todayIso);

  if (criteria.stage && criteria.stage !== 'todas') {
    if (resolvedColumnId.toLowerCase() !== criteria.stage.toLowerCase()) return false;
  }

  const isBlocked = Boolean((visit.blockReason || '').trim());
  if (criteria.blocked === 'blocked' && !isBlocked) return false;
  if (criteria.blocked === 'unblocked' && isBlocked) return false;

  if (criteria.tag && criteria.tag !== 'todos') {
    const wanted = criteria.tag.toLowerCase();
    const tags = Array.isArray(visit.tags) ? visit.tags : [];
    if (!tags.some((t) => String(t || '').toLowerCase() === wanted)) {
      return false;
    }
  }

  const daysStale = daysSinceIso(visit.updatedAt || visit.date, nowMs);
  const reminderIso = visit.reminderDate ? String(visit.reminderDate).slice(0, 10) : '';
  const nextStepIso = visit.nextStepDate ? String(visit.nextStepDate).slice(0, 10) : '';
  const reminderDue = Boolean((reminderIso && reminderIso <= today) || (nextStepIso && nextStepIso <= today));
  const upcomingNextStep = Boolean(
    (reminderIso && reminderIso > today && reminderIso <= addDaysIso(today, 7)) ||
      (nextStepIso && nextStepIso > today && nextStepIso <= addDaysIso(today, 7))
  );

  if (criteria.delay === 'stale_7d' && daysStale < 7) return false;
  if (criteria.delay === 'reminder_due' && !reminderDue) return false;
  if (criteria.delay === 'upcoming_next_step' && !upcomingNextStep) return false;

  const hasPhone = Boolean((visit.phone || '').replace(/\D/g, '').length >= 6);
  const hasLocation = Boolean((visit.companyLocation || '').trim() || (visit.locationUrl || '').trim());
  if (criteria.contact === 'with_phone' && !hasPhone) return false;
  if (criteria.contact === 'missing_phone' && hasPhone) return false;
  if (criteria.contact === 'with_location' && !hasLocation) return false;

  if (criteria.search.trim()) {
    const q = criteria.search.trim().toLowerCase();
    const hay = [
      visit.companyName,
      visit.contactName,
      visit.trackingCode,
      visit.phone,
      visit.email,
      visit.seller,
      visit.secondaryCollaborator,
      visit.companyLocation,
      visit.objective,
      visit.nextStep,
      visit.notes,
      visit.blockReason,
      ...(visit.tags || []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }

  return true;
}

export function branchMatchesFilter(recordBranch: string | undefined, selectedBranch: string): boolean {
  if (!selectedBranch || selectedBranch === 'todos' || selectedBranch === 'todas') return true;
  return branchMatches(recordBranch, selectedBranch);
}
