import {
  EmployeeAccount,
  RegisteredUser,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';
import { isBranchAccountName, resolveActorDisplayName } from './staffHelpers';
import { toSalesDisplayDate } from './salesHelpers';
import {
  applyWithdrawalEdit,
  applyWithdrawalReassignRecipient,
  applyWithdrawalRevertToPending,
  canUserConfirmWithdrawalCore,
  canUserDeleteWithdrawal,
  canUserEditWithdrawalCore,
  canUserManageDeliveredWithdrawalCore,
  getActorWithdrawalRoleLabel,
  getCurrentActorEmail,
  getWithdrawalStatus,
  hasWithdrawalBeenEdited,
  isWithdrawalAdmin,
  isWithdrawalAssignedToActor,
  isWithdrawalEncargado,
  resolveDefaultWithdrawalRecipientCore,
} from './withdrawalRules';

export {
  applyWithdrawalEdit,
  applyWithdrawalReassignRecipient,
  applyWithdrawalRevertToPending,
  canUserDeleteWithdrawal,
  getActorWithdrawalRoleLabel,
  getCurrentActorEmail,
  getWithdrawalStatus,
  hasWithdrawalBeenEdited,
  isWithdrawalAdmin,
  isWithdrawalEncargado,
};
export type { ApplyWithdrawalEditParams, ApplyWithdrawalEditResult } from './withdrawalRules';

export interface WithdrawalApproverOption {
  name: string;
  email: string;
  roleLabel: string;
  branch?: string;
}

const normText = (str?: string): string =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function getWithdrawalApprovers(
  employees: EmployeeAccount[],
  registeredUsers: RegisteredUser[] = []
): WithdrawalApproverOption[] {
  const byKey = new Map<string, WithdrawalApproverOption>();
  const nameToKey = new Map<string, string>();

  const upsertApprover = (candidate: {
    rawName?: string;
    rawEmail?: string;
    isAdmin: boolean;
    branch?: string;
  }) => {
    const cleanEmail = String(candidate.rawEmail || '').toLowerCase().trim();
    const rawName = fixUtf8Encoding(candidate.rawName || '').trim();
    const cleanName =
      cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase()
        ? 'Joaquín Nievas'
        : rawName.replace(/^Administrador Maestro\s+/i, '').trim() ||
          (cleanEmail ? cleanEmail.split('@')[0] : '');

    if (!cleanName) return;
    if (isBranchAccountName(cleanName, employees)) return;

    const normName = normText(cleanName);
    const existingKey =
      (cleanEmail && byKey.has(`email:${cleanEmail}`) ? `email:${cleanEmail}` : '') ||
      nameToKey.get(normName) ||
      '';

    if (existingKey) {
      const prev = byKey.get(existingKey)!;
      const merged: WithdrawalApproverOption = {
        name: prev.name || cleanName,
        email: prev.email || cleanEmail,
        roleLabel:
          prev.roleLabel === 'Administrador' || candidate.isAdmin
            ? 'Administrador'
            : 'Encargado',
        branch: prev.branch || (candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined),
      };
      byKey.set(existingKey, merged);
      if (merged.email) {
        const emailKey = `email:${merged.email}`;
        if (emailKey !== existingKey) {
          byKey.delete(existingKey);
          byKey.set(emailKey, merged);
          nameToKey.set(normText(merged.name), emailKey);
        }
      }
      return;
    }

    const key = cleanEmail ? `email:${cleanEmail}` : `name:${normName}`;
    const entry: WithdrawalApproverOption = {
      name: cleanName,
      email: cleanEmail,
      roleLabel: candidate.isAdmin ? 'Administrador' : 'Encargado',
      branch: candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined,
    };
    byKey.set(key, entry);
    nameToKey.set(normName, key);
  };

  // 1. Administrador Maestro siempre disponible
  upsertApprover({
    rawName: 'Joaquín Nievas',
    rawEmail: MASTER_ADMIN_EMAIL,
    isAdmin: true,
  });

  // 2. Todas las cuentas de Administrador o Encargado registradas en usuarios/users
  (registeredUsers || []).forEach((u) => {
    if (!u) return;
    if (u.status === 'suspended' || (u as { active?: boolean }).active === false) return;
    if (u.isBranchAccount) return;
    const isAdmin =
      u.role === 'admin' ||
      u.type === 'admin' ||
      u.sellerRole === 'admin';
    const isEncargado = u.sellerRole === 'encargado';
    if (!isAdmin && !isEncargado) return;
    upsertApprover({
      rawName: u.name || u.repName || u.username || u.email,
      rawEmail: u.email,
      isAdmin,
      branch: u.branch,
    });
  });

  // 3. Cuentas con rol Admin o Encargado en colección empleados
  (employees || []).forEach((emp) => {
    if (!emp || emp.active === false) return;
    if (emp.isBranchAccount) return;
    const empRole = (emp as { role?: string }).role;
    const isAdmin = emp.sellerRole === 'admin' || empRole === 'admin';
    const isEncargado = emp.sellerRole === 'encargado';
    if (!isAdmin && !isEncargado) return;
    upsertApprover({
      rawName: emp.sellerName || emp.name || emp.email,
      rawEmail: emp.email,
      isAdmin,
      branch: emp.branch,
    });
  });

  // Ordenar: Joaquín primero, luego Administradores alfabéticamente, luego Encargados alfabéticamente
  return Array.from(byKey.values()).sort((a, b) => {
    const aMaster = a.email === MASTER_ADMIN_EMAIL.toLowerCase();
    const bMaster = b.email === MASTER_ADMIN_EMAIL.toLowerCase();
    if (aMaster && !bMaster) return -1;
    if (!aMaster && bMaster) return 1;
    if (a.roleLabel !== b.roleLabel) {
      return a.roleLabel === 'Administrador' ? -1 : 1;
    }
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  });
}

export function isWithdrawalAssignedToUser(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  const resolvedName = resolveActorDisplayName(session, activeOperator, employees);
  return isWithdrawalAssignedToActor(w, session, activeOperator, employees, resolvedName);
}

export function canUserConfirmWithdrawal(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  const resolvedName = resolveActorDisplayName(session, activeOperator, employees);
  return canUserConfirmWithdrawalCore(w, session, activeOperator, employees, resolvedName);
}

export function canUserEditWithdrawal(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  const resolvedName = resolveActorDisplayName(session, activeOperator, employees);
  return canUserEditWithdrawalCore(w, session, activeOperator, employees, resolvedName);
}

export function canUserManageDeliveredWithdrawal(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  const resolvedName = resolveActorDisplayName(session, activeOperator, employees);
  return canUserManageDeliveredWithdrawalCore(w, session, activeOperator, employees, resolvedName);
}

export function resolveDefaultWithdrawalRecipient(
  approvers: WithdrawalApproverOption[],
  session: UserSession | null | undefined,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): string {
  if (!session) return '';
  const resolvedName = resolveActorDisplayName(session, activeOperator, employees);
  return resolveDefaultWithdrawalRecipientCore(
    approvers,
    session,
    activeOperator,
    employees,
    resolvedName
  );
}

export function getPendingWithdrawalsForUser(
  withdrawals: SalesCashWithdrawalRecord[],
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): SalesCashWithdrawalRecord[] {
  if (!session) return [];
  return (withdrawals || []).filter((w) =>
    isWithdrawalAssignedToUser(w, session, activeOperator, employees)
  );
}

export function buildDeliveredWithdrawals(
  selected: SalesCashWithdrawalRecord[],
  recipient: WithdrawalApproverOption,
  deliveredBy: string
): SalesCashWithdrawalRecord[] {
  const now = new Date();
  const iso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const fecha = toSalesDisplayDate(todayIso);
  const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const batchId = `ENT-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  return selected.map((w) => ({
    ...w,
    status: 'entregado',
    handoverBatchId: batchId,
    responsible: recipient.name,
    deliveredTo: recipient.name,
    deliveredToEmail: recipient.email || '',
    deliveredBy,
    deliveredAtIso: iso,
    deliveredFecha: fecha,
    deliveredHora: hora,
    updatedAt: iso,
  }));
}

export function buildConfirmedWithdrawals(
  items: SalesCashWithdrawalRecord[],
  confirmedBy: string,
  confirmedByEmail: string,
  note?: string
): SalesCashWithdrawalRecord[] {
  const now = new Date();
  const iso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const fecha = toSalesDisplayDate(todayIso);
  const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return items.map((w) => ({
    ...w,
    status: 'confirmado',
    confirmedBy,
    confirmedByEmail,
    confirmedAtIso: iso,
    confirmedFecha: fecha,
    confirmedHora: hora,
    confirmationNote: note?.trim() || w.confirmationNote || '',
    updatedAt: iso,
  }));
}
