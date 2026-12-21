import { CRMOrder, LeadVisit } from '../types';

export type RejectionFilterMode = 'todos' | 'activos' | 'rechazados';

export interface RejectionValidationResult {
  valid: boolean;
  reason: string;
  error?: string;
}

export function validateRejectionReason(rawReason: string): RejectionValidationResult {
  const cleaned = (rawReason || '').trim();
  if (!cleaned) {
    return {
      valid: false,
      reason: '',
      error: 'Ingresá el detalle del motivo de rechazo antes de confirmar.',
    };
  }
  if (cleaned.length < 4) {
    return {
      valid: false,
      reason: cleaned,
      error: 'El detalle del rechazo debe tener al menos 4 caracteres.',
    };
  }
  return { valid: true, reason: cleaned };
}

export function isOrderRejected(order: Partial<CRMOrder> | null | undefined): boolean {
  if (!order) return false;
  if (order.rejected === true) return true;
  const legacy = String(order.clientApprovalStatus || '').toLowerCase();
  return legacy === 'rechazada' || legacy === 'rejected';
}

export function getOrderRejectionReason(order: Partial<CRMOrder> | null | undefined): string {
  if (!order) return '';
  return (order.rejectionReason || order.clientRejectionReason || '').trim();
}

export function isVisitRejected(visit: Partial<LeadVisit> | null | undefined): boolean {
  if (!visit) return false;
  return visit.rejected === true;
}

export function getVisitRejectionReason(visit: Partial<LeadVisit> | null | undefined): string {
  if (!visit) return '';
  return (visit.rejectionReason || '').trim();
}

export function applyOrderRejectionState(
  order: CRMOrder,
  rawReason: string,
  actorName: string,
  nowIso: string = new Date().toISOString()
): CRMOrder {
  const check = validateRejectionReason(rawReason);
  if (!check.valid) {
    throw new Error(check.error || 'Motivo de rechazo inválido.');
  }
  return {
    ...order,
    rejected: true,
    rejectionReason: check.reason,
    rejectedAt: nowIso,
    rejectedBy: actorName || 'Usuario',
    clientApprovalStatus: 'rechazada',
    clientRejectionReason: check.reason,
    clientRejectionDate: nowIso,
    updatedAt: nowIso,
  };
}

export function clearOrderRejectionState(
  order: CRMOrder,
  nowIso: string = new Date().toISOString()
): CRMOrder {
  return {
    ...order,
    rejected: false,
    rejectionReason: undefined,
    rejectedAt: undefined,
    rejectedBy: undefined,
    clientApprovalStatus:
      order.clientApprovalStatus === 'rechazada' ? 'pendiente' : order.clientApprovalStatus,
    clientRejectionReason: undefined,
    clientRejectionDate: undefined,
    updatedAt: nowIso,
  };
}

export function applyVisitRejectionState(
  visit: LeadVisit,
  rawReason: string,
  actorName: string,
  nowIso: string = new Date().toISOString()
): LeadVisit {
  const check = validateRejectionReason(rawReason);
  if (!check.valid) {
    throw new Error(check.error || 'Motivo de rechazo inválido.');
  }
  return {
    ...visit,
    rejected: true,
    rejectionReason: check.reason,
    rejectedAt: nowIso,
    rejectedBy: actorName || 'Usuario',
    updatedAt: nowIso,
  };
}

export function clearVisitRejectionState(
  visit: LeadVisit,
  nowIso: string = new Date().toISOString()
): LeadVisit {
  return {
    ...visit,
    rejected: false,
    rejectionReason: undefined,
    rejectedAt: undefined,
    rejectedBy: undefined,
    updatedAt: nowIso,
  };
}

export function matchesRejectionFilter(
  isRejected: boolean,
  mode: RejectionFilterMode
): boolean {
  if (mode === 'rechazados') return isRejected;
  if (mode === 'activos') return !isRejected;
  return true;
}

export function isOrderInHistory(
  order: Partial<CRMOrder> | null | undefined,
  isDeliveredArchiveColumn: boolean
): boolean {
  if (!order) return false;
  return Boolean(order.archivedToHistory) || isDeliveredArchiveColumn || isOrderRejected(order);
}

export function isOrderActiveOnBoard(
  order: Partial<CRMOrder> | null | undefined,
  isDeliveredArchiveColumn: boolean
): boolean {
  if (!order) return false;
  return !isOrderInHistory(order, isDeliveredArchiveColumn);
}

export function isVisitInHistory(visit: Partial<LeadVisit> | null | undefined): boolean {
  if (!visit) return false;
  return Boolean(visit.archivedToHistory) || isVisitRejected(visit);
}

export function isVisitActiveOnBoard(visit: Partial<LeadVisit> | null | undefined): boolean {
  if (!visit) return false;
  return !isVisitInHistory(visit);
}

