import {
  CashWithdrawalEditEntry,
  CashWithdrawalEditorRole,
  CashWithdrawalStatus,
  EmployeeAccount,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { toSalesDisplayDate } from './salesHelpers';

const normText = (str?: string): string =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function getWithdrawalStatus(w: SalesCashWithdrawalRecord): CashWithdrawalStatus {
  if (w.status === 'pendiente_entrega' || w.status === 'entregado' || w.status === 'confirmado') {
    return w.status;
  }
  if (w.confirmedAtIso || w.confirmedBy || w.signatureDataUrl) {
    return 'confirmado';
  }
  if (w.deliveredAtIso || w.deliveredTo) {
    return 'entregado';
  }
  return 'pendiente_entrega';
}

export function getCurrentActorEmail(
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): string {
  if (!session) return '';
  if (activeOperator) {
    const matched = (employees || []).find(
      (e) => normText(e.sellerName || e.name) === normText(activeOperator)
    );
    if (matched?.email) return matched.email.toLowerCase().trim();
  }
  return String(session.email || '').toLowerCase().trim();
}

export function isWithdrawalAdmin(
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  const email = String(session.email || '').toLowerCase().trim();
  if (email === MASTER_ADMIN_EMAIL.toLowerCase()) return true;
  if (session.role === 'admin' || (session as { type?: string }).type === 'admin') return true;
  if (session.sellerRole === 'admin' && !session.isBranchAccount) return true;

  if (activeOperator) {
    const opEmp = (employees || []).find(
      (e) => normText(e.sellerName || e.name) === normText(activeOperator)
    );
    if (opEmp && !opEmp.isBranchAccount && opEmp.sellerRole === 'admin') return true;
  }
  return false;
}

export function isWithdrawalEncargado(
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  if (activeOperator) {
    const opEmp = (employees || []).find(
      (e) => normText(e.sellerName || e.name) === normText(activeOperator)
    );
    if (opEmp && !opEmp.isBranchAccount && opEmp.sellerRole === 'encargado') return true;
  }
  if (!session.isBranchAccount && session.sellerRole === 'encargado') return true;
  const email = String(session.email || '').toLowerCase().trim();
  if (email) {
    const matched = (employees || []).find(
      (e) => !e.isBranchAccount && String(e.email || '').toLowerCase().trim() === email
    );
    if (matched?.sellerRole === 'encargado') return true;
  }
  return false;
}

export function getActorWithdrawalRoleLabel(
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): CashWithdrawalEditorRole {
  if (isWithdrawalAdmin(session, activeOperator, employees)) return 'Administrador';
  if (isWithdrawalEncargado(session, activeOperator, employees)) return 'Encargado';
  return 'Local';
}

export function isWithdrawalAssignedToActor(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;

  const actorName = normText(resolvedActorName || activeOperator || session.name || '');
  const actorEmail = getCurrentActorEmail(session, activeOperator, employees);
  const targetEmail = String(w.deliveredToEmail || '').toLowerCase().trim();
  const targetName = normText(w.deliveredTo || w.responsible);

  if (targetEmail && actorEmail && targetEmail === actorEmail) return true;
  if (
    targetName &&
    actorName &&
    (targetName === actorName || targetName.includes(actorName) || actorName.includes(targetName))
  ) {
    return true;
  }
  return false;
}

export function canUserConfirmWithdrawalCore(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;
  if (isWithdrawalAssignedToActor(w, session, activeOperator, employees, resolvedActorName)) {
    return true;
  }
  if (isWithdrawalAdmin(session, activeOperator, employees)) return true;
  return false;
}

/**
 * Reglas de edición de retiros (siempre con historial inmutable):
 * - 'pendiente_entrega': el local antes de entregarlo, Encargado o Administrador.
 * - 'entregado': únicamente quien lo revisa/confirma (receptor asignado o Administrador).
 * - 'confirmado': únicamente Administrador (por auditoría).
 */
export function canUserEditWithdrawalCore(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): boolean {
  if (!session) return false;
  const st = getWithdrawalStatus(w);
  if (st === 'pendiente_entrega') return true;
  if (st === 'entregado') {
    return canUserConfirmWithdrawalCore(w, session, activeOperator, employees, resolvedActorName);
  }
  return isWithdrawalAdmin(session, activeOperator, employees);
}

/**
 * Ningún colaborador ni cuenta de local puede eliminar retiros cargados.
 * Solo Administradores pueden eliminar un registro en caso excepcional.
 */
export function canUserDeleteWithdrawal(
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  return isWithdrawalAdmin(session, activeOperator, employees);
}

export function hasWithdrawalBeenEdited(w: SalesCashWithdrawalRecord): boolean {
  if (Array.isArray(w.editHistory) && w.editHistory.length > 0) return true;
  return typeof w.originalAmount === 'number' && w.originalAmount !== Number(w.amount);
}

export interface ApplyWithdrawalEditParams {
  newAmount: number;
  newConcept?: string;
  reason: string;
  editedBy: string;
  editedByRole: CashWithdrawalEditorRole;
  now?: Date;
}

export interface ApplyWithdrawalEditResult {
  ok: boolean;
  error?: string;
  record?: SalesCashWithdrawalRecord;
  entry?: CashWithdrawalEditEntry;
}

export function applyWithdrawalEdit(
  w: SalesCashWithdrawalRecord,
  params: ApplyWithdrawalEditParams
): ApplyWithdrawalEditResult {
  const parsedAmount = Number(params.newAmount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { ok: false, error: 'Ingresá un monto válido mayor a $0.' };
  }

  const cleanReason = String(params.reason || '').trim();
  if (cleanReason.length < 3) {
    return { ok: false, error: 'Ingresá el motivo de la corrección (mínimo 3 caracteres).' };
  }

  const cleanConcept =
    params.newConcept !== undefined ? String(params.newConcept).trim() || w.concept : w.concept;
  const amountChanged = Number(w.amount) !== parsedAmount;
  const conceptChanged = cleanConcept !== w.concept;

  if (!amountChanged && !conceptChanged) {
    return { ok: false, error: 'No realizaste cambios en el monto ni en el motivo del retiro.' };
  }

  const now = params.now || new Date();
  const iso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const editedFecha = toSalesDisplayDate(todayIso);
  const editedHora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const entry: CashWithdrawalEditEntry = {
    id: `ed-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    previousAmount: Number(w.amount) || 0,
    newAmount: parsedAmount,
    ...(conceptChanged ? { previousConcept: w.concept, newConcept: cleanConcept } : {}),
    reason: cleanReason,
    editedBy: params.editedBy || 'Usuario',
    editedByRole: params.editedByRole,
    stage: getWithdrawalStatus(w),
    editedAtIso: iso,
    editedFecha,
    editedHora,
  };

  const originalAmount =
    typeof w.originalAmount === 'number' && Number.isFinite(w.originalAmount)
      ? w.originalAmount
      : Number(w.amount) || 0;

  const updated: SalesCashWithdrawalRecord = {
    ...w,
    amount: parsedAmount,
    concept: cleanConcept,
    originalAmount,
    editHistory: [...(Array.isArray(w.editHistory) ? w.editHistory : []), entry],
    updatedAt: iso,
  };

  return { ok: true, record: updated, entry };
}
