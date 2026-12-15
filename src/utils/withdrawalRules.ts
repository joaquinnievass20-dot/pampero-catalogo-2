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

const normalizePersonName = (str?: string): string =>
  normText(str)
    .replace(/^(?:administrador\s+maestro|administradora?|encargad[oa]\s+general|encargad[oa])\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const isLikelyBranchSession = (
  session: UserSession | null | undefined,
  employees: EmployeeAccount[]
): boolean => {
  if (!session) return false;
  if (session.isBranchAccount) return true;
  const email = String(session.email || '').toLowerCase().trim();
  const matched = (employees || []).find(
    (e) =>
      (session.id && e.id === session.id) ||
      (email && String(e.email || '').toLowerCase().trim() === email)
  );
  if (matched?.isBranchAccount) return true;
  const n = normText(session.name || session.clientData?.fullName || '');
  return /^suc(?:\.|ursal)?\s+/.test(n);
};

export function getCurrentActorEmail(
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): string {
  if (!session) return '';
  if (activeOperator) {
    const opNorm = normalizePersonName(activeOperator);
    const matched = (employees || []).find(
      (e) =>
        !e.isBranchAccount &&
        (normalizePersonName(e.sellerName) === opNorm ||
          normalizePersonName(e.name) === opNorm ||
          normText(e.email) === opNorm)
    );
    if (matched?.email) return matched.email.toLowerCase().trim();
    if (opNorm === 'joaquin nievas') return MASTER_ADMIN_EMAIL.toLowerCase();
    // En cuenta sucursal con operador validado, nunca devolver el email genérico de la sucursal
    if (isLikelyBranchSession(session, employees)) return '';
  }
  if (isLikelyBranchSession(session, employees)) return '';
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
      (e) => normalizePersonName(e.sellerName || e.name) === normalizePersonName(activeOperator)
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
      (e) => normalizePersonName(e.sellerName || e.name) === normalizePersonName(activeOperator)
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

  const isBranch = isLikelyBranchSession(session, employees);
  // En una PC de sucursal sin colaborador validado con contraseña, nadie puede confirmar todavía
  if (isBranch && !activeOperator) return false;

  const targetEmail = String(w.deliveredToEmail || '').toLowerCase().trim();
  const targetRawName = w.deliveredTo || (!w.deliveredBy ? w.responsible : '');
  const targetName = normalizePersonName(targetRawName);

  // Construir el conjunto de nombres y emails que pertenecen inequívocamente al actor actual
  const actorNames = new Set<string>();
  const actorEmails = new Set<string>();

  const pushName = (raw?: string) => {
    const n = normalizePersonName(raw);
    if (n && !/^suc(?:\.|ursal)?\s+/.test(n)) actorNames.add(n);
  };
  const pushEmail = (raw?: string) => {
    const e = String(raw || '').toLowerCase().trim();
    if (e) actorEmails.add(e);
  };

  if (activeOperator) {
    pushName(activeOperator);
    pushName(resolvedActorName);
    const opNorm = normalizePersonName(activeOperator);
    if (opNorm === 'joaquin nievas') pushEmail(MASTER_ADMIN_EMAIL);
    (employees || []).forEach((emp) => {
      if (emp.isBranchAccount) return;
      if (
        normalizePersonName(emp.sellerName) === opNorm ||
        normalizePersonName(emp.name) === opNorm
      ) {
        pushName(emp.name);
        pushName(emp.sellerName);
        pushEmail(emp.email);
      }
    });
  } else {
    pushName(resolvedActorName);
    pushName(session.name);
    pushName(session.clientData?.fullName);
    const sessEmail = String(session.email || '').toLowerCase().trim();
    pushEmail(sessEmail);
    if (sessEmail === MASTER_ADMIN_EMAIL.toLowerCase()) {
      pushName('Joaquín Nievas');
    }
    (employees || []).forEach((emp) => {
      if (emp.isBranchAccount) return;
      const empEmail = String(emp.email || '').toLowerCase().trim();
      const empMatchesEmail = Boolean(sessEmail && empEmail && empEmail === sessEmail);
      const empMatchesId = Boolean(session.id && emp.id === session.id);
      const empMatchesName =
        actorNames.has(normalizePersonName(emp.name)) ||
        actorNames.has(normalizePersonName(emp.sellerName));
      if (empMatchesEmail || empMatchesId || empMatchesName) {
        pushName(emp.name);
        pushName(emp.sellerName);
        pushEmail(emp.email);
      }
    });
  }

  const resolvedEmail = getCurrentActorEmail(session, activeOperator, employees);
  pushEmail(resolvedEmail);

  // 1. Coincidencia exacta por email verificado del actor
  if (targetEmail && actorEmails.has(targetEmail)) {
    return true;
  }

  // 2. Coincidencia exacta por nombre completo normalizado (resuelve casos donde un admin/encargado
  // tiene dos emails distintos entre usuarios y empleados, o valida desde PC de sucursal sin email cargado).
  // Exige coincidencia de nombre completo exacto para no confundir familiares (ej: Joaquín vs Gustavo Nievas).
  if (targetName && actorNames.has(targetName)) {
    return true;
  }

  return false;
}

/**
 * Regla estricta de confirmación de retiros:
 * ÚNICAMENTE puede confirmar la persona a la que se le entregó el efectivo (deliveredTo / deliveredToEmail).
 * Ni quien entrega, ni otros administradores o encargados pueden confirmar por otra persona.
 */
export function canUserConfirmWithdrawalCore(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;
  return isWithdrawalAssignedToActor(w, session, activeOperator, employees, resolvedActorName);
}

/**
 * Reglas de edición de retiros (siempre con historial inmutable):
 * - 'pendiente_entrega': el local antes de entregarlo, Encargado o Administrador.
 * - 'entregado': únicamente la persona receptora asignada que revisa y confirma.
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

export interface ApproverIdentityOption {
  name: string;
  email: string;
  roleLabel: string;
  branch?: string;
}

/**
 * Resuelve el valor inicial seguro del selector "Entregar a:":
 * - Si el actor actual autenticado es un Administrador o Encargado presente en `approvers`,
 *   preselecciona al PROPIO actor (ej: Gustavo Nievas -> Gustavo Nievas), nunca a otra persona.
 * - Si es una cuenta de sucursal o colaborador de local (no aprobador), devuelve "" para
 *   obligar a elegir explícitamente quién retira el dinero y evitar entregas accidentales al primero de la lista.
 */
export function resolveDefaultWithdrawalRecipientCore(
  approvers: ApproverIdentityOption[],
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): string {
  if (!session || !Array.isArray(approvers) || approvers.length === 0) return '';
  if (isLikelyBranchSession(session, employees) && !activeOperator) return '';

  const actorEmails = new Set<string>();
  const actorNames = new Set<string>();

  const pushEmail = (raw?: string) => {
    const e = String(raw || '').toLowerCase().trim();
    if (e) actorEmails.add(e);
  };
  const pushName = (raw?: string) => {
    const n = normalizePersonName(raw);
    if (n && !/^suc(?:\.|ursal)?\s+/.test(n)) actorNames.add(n);
  };

  pushEmail(getCurrentActorEmail(session, activeOperator, employees));
  if (activeOperator) {
    pushName(activeOperator);
    pushName(resolvedActorName);
    const opNorm = normalizePersonName(activeOperator);
    if (opNorm === 'joaquin nievas') pushEmail(MASTER_ADMIN_EMAIL);
    (employees || []).forEach((emp) => {
      if (emp.isBranchAccount) return;
      if (
        normalizePersonName(emp.sellerName) === opNorm ||
        normalizePersonName(emp.name) === opNorm
      ) {
        pushEmail(emp.email);
        pushName(emp.name);
        pushName(emp.sellerName);
      }
    });
  } else {
    pushEmail(session.email);
    pushName(resolvedActorName);
    pushName(session.name);
    pushName(session.clientData?.fullName);
    if (String(session.email || '').toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase()) {
      pushName('Joaquín Nievas');
    }
  }

  const matched = approvers.find((opt) => {
    const optEmail = String(opt.email || '').toLowerCase().trim();
    const optName = normalizePersonName(opt.name);
    if (optEmail && actorEmails.has(optEmail)) return true;
    if (optName && actorNames.has(optName)) return true;
    return false;
  });

  return matched ? matched.email || matched.name : '';
}

/**
 * Permite corregir una entrega mal asignada (reasignar receptor o devolver a Pendiente en local)
 * únicamente mientras el retiro sigue en estado 'entregado' (sin confirmar todavía).
 * Habilitado para: Administradores, el receptor actualmente asignado, o quien registró esa entrega.
 */
export function canUserManageDeliveredWithdrawalCore(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[],
  resolvedActorName?: string
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;
  if (isLikelyBranchSession(session, employees) && !activeOperator) return false;

  if (isWithdrawalAdmin(session, activeOperator, employees)) return true;
  if (isWithdrawalAssignedToActor(w, session, activeOperator, employees, resolvedActorName)) {
    return true;
  }

  const deliveredByNorm = normalizePersonName(w.deliveredBy);
  if (!deliveredByNorm) return false;
  const actorNorms = [
    normalizePersonName(activeOperator || ''),
    normalizePersonName(resolvedActorName || ''),
    !isLikelyBranchSession(session, employees) ? normalizePersonName(session.name) : '',
  ].filter(Boolean);

  return actorNorms.includes(deliveredByNorm);
}

export function applyWithdrawalReassignRecipient(
  items: SalesCashWithdrawalRecord[],
  newRecipient: ApproverIdentityOption,
  params: {
    actorName: string;
    actorRole: CashWithdrawalEditorRole;
    reason?: string;
    now?: Date;
  }
): SalesCashWithdrawalRecord[] {
  const now = params.now || new Date();
  const iso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const editedFecha = toSalesDisplayDate(todayIso);
  const editedHora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const extraReason = String(params.reason || '').trim();

  return items.map((w) => {
    const prevRecipient = w.deliveredTo || 'Sin receptor';
    const amt = Number(w.amount) || 0;
    const reasonText = extraReason
      ? `Reasignación de receptor: ${prevRecipient} → ${newRecipient.name} (${extraReason})`
      : `Reasignación de receptor: ${prevRecipient} → ${newRecipient.name}`;

    const entry: CashWithdrawalEditEntry = {
      id: `ed-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      previousAmount: amt,
      newAmount: amt,
      reason: reasonText,
      editedBy: params.actorName || 'Usuario',
      editedByRole: params.actorRole,
      stage: 'entregado',
      editedAtIso: iso,
      editedFecha,
      editedHora,
    };

    return {
      ...w,
      status: 'entregado',
      responsible: newRecipient.name,
      deliveredTo: newRecipient.name,
      deliveredToEmail: newRecipient.email || '',
      editHistory: [...(Array.isArray(w.editHistory) ? w.editHistory : []), entry],
      updatedAt: iso,
    };
  });
}

export function applyWithdrawalRevertToPending(
  items: SalesCashWithdrawalRecord[],
  params: {
    actorName: string;
    actorRole: CashWithdrawalEditorRole;
    reason?: string;
    now?: Date;
  }
): SalesCashWithdrawalRecord[] {
  const now = params.now || new Date();
  const iso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const editedFecha = toSalesDisplayDate(todayIso);
  const editedHora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const extraReason = String(params.reason || '').trim();

  return items.map((w) => {
    const prevRecipient = w.deliveredTo || 'Sin receptor';
    const amt = Number(w.amount) || 0;
    const reasonText = extraReason
      ? `Entrega devuelta a Pendiente en local (antes entregado a ${prevRecipient}): ${extraReason}`
      : `Entrega devuelta a Pendiente en local (antes entregado a ${prevRecipient})`;

    const entry: CashWithdrawalEditEntry = {
      id: `ed-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      previousAmount: amt,
      newAmount: amt,
      reason: reasonText,
      editedBy: params.actorName || 'Usuario',
      editedByRole: params.actorRole,
      stage: 'entregado',
      editedAtIso: iso,
      editedFecha,
      editedHora,
    };

    return {
      ...w,
      status: 'pendiente_entrega',
      responsible: w.createdBy || w.responsible,
      handoverBatchId: '',
      deliveredTo: '',
      deliveredToEmail: '',
      deliveredBy: '',
      deliveredAtIso: '',
      deliveredFecha: '',
      deliveredHora: '',
      editHistory: [...(Array.isArray(w.editHistory) ? w.editHistory : []), entry],
      updatedAt: iso,
    };
  });
}

