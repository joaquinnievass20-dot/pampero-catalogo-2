import {
  CashWithdrawalStatus,
  EmployeeAccount,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';
import { resolveActorDisplayName } from './staffHelpers';
import { toSalesDisplayDate } from './salesHelpers';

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

export function getWithdrawalApprovers(employees: EmployeeAccount[]): WithdrawalApproverOption[] {
  const list: WithdrawalApproverOption[] = [
    {
      name: 'Joaquín Nievas',
      email: MASTER_ADMIN_EMAIL.toLowerCase(),
      roleLabel: 'Administrador',
    },
  ];
  const seenEmails = new Set<string>([MASTER_ADMIN_EMAIL.toLowerCase()]);
  const seenNames = new Set<string>([normText('Joaquín Nievas')]);

  (employees || []).forEach((emp) => {
    if (emp.active === false) return;
    if (emp.sellerRole !== 'admin' && emp.sellerRole !== 'encargado') return;
    const rawName = fixUtf8Encoding(emp.sellerName || emp.name || '').trim();
    const cleanName = rawName.replace(/^Administrador Maestro\s+/i, '').trim();
    const cleanEmail = String(emp.email || '').toLowerCase().trim();
    if (!cleanName) return;
    if ((cleanEmail && seenEmails.has(cleanEmail)) || seenNames.has(normText(cleanName))) return;
    if (cleanEmail) seenEmails.add(cleanEmail);
    seenNames.add(normText(cleanName));
    list.push({
      name: cleanName,
      email: cleanEmail,
      roleLabel: emp.sellerRole === 'admin' ? 'Administrador' : 'Encargado',
      branch: emp.branch ? fixUtf8Encoding(emp.branch) : undefined,
    });
  });

  return list;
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

export function isWithdrawalAssignedToUser(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;

  const actorName = normText(resolveActorDisplayName(session, activeOperator, employees));
  const actorEmail = getCurrentActorEmail(session, activeOperator, employees);
  const targetEmail = String(w.deliveredToEmail || '').toLowerCase().trim();
  const targetName = normText(w.deliveredTo || w.responsible);

  if (targetEmail && actorEmail && targetEmail === actorEmail) return true;
  if (targetName && actorName && (targetName === actorName || targetName.includes(actorName) || actorName.includes(targetName))) {
    return true;
  }
  return false;
}

export function canUserConfirmWithdrawal(
  w: SalesCashWithdrawalRecord,
  session: UserSession | null,
  activeOperator: string | null,
  employees: EmployeeAccount[]
): boolean {
  if (!session) return false;
  if (getWithdrawalStatus(w) !== 'entregado') return false;
  if (isWithdrawalAssignedToUser(w, session, activeOperator, employees)) return true;

  // Master admin or admin role can also confirm if acting on behalf
  const email = String(session.email || '').toLowerCase().trim();
  if (session.role === 'admin' || email === MASTER_ADMIN_EMAIL.toLowerCase()) return true;

  // Active unlocked branch operator with admin role
  if (activeOperator) {
    const opEmp = (employees || []).find(
      (e) => normText(e.sellerName || e.name) === normText(activeOperator)
    );
    if (opEmp?.sellerRole === 'admin') return true;
  }
  return false;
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
