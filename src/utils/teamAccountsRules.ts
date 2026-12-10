import { EmployeeAccount, RegisteredUser } from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';

export type StaffAccountRoleLabel = 'Administrador' | 'Encargado' | 'Empleado';

export interface RealStaffAccountOption {
  name: string;
  email: string;
  roleLabel: StaffAccountRoleLabel;
  branch?: string;
}

const ROLE_ORDER: Record<StaffAccountRoleLabel, number> = {
  Administrador: 0,
  Encargado: 1,
  Empleado: 2,
};

function normKey(str?: string): string {
  return fixUtf8Encoding(String(str || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isBranchOrGenericAccountName(
  rawName?: string,
  employees?: EmployeeAccount[]
): boolean {
  const norm = normKey(rawName);
  if (!norm) return true;
  if (
    norm === 'sin asignar' ||
    norm === 'todas' ||
    norm === 'todos' ||
    norm === 'general' ||
    norm === 'personal pampero'
  ) {
    return true;
  }

  if (Array.isArray(employees)) {
    const matched = employees.find(
      (e) =>
        normKey(e.name) === norm ||
        normKey(e.sellerName) === norm ||
        normKey(e.email) === norm
    );
    if (matched?.isBranchAccount) return true;
  }

  return (
    norm.startsWith('suc.') ||
    norm.startsWith('suc ') ||
    norm.startsWith('sucursal') ||
    norm.startsWith('local ') ||
    norm.startsWith('ventas ') ||
    norm.startsWith('operador ') ||
    norm.startsWith('caja ') ||
    norm === 'pampero maipu' ||
    norm === 'pampero ciudad' ||
    norm === 'pampero ciudad de mendoza' ||
    norm === 'pampero lujan' ||
    norm === 'pampero lujan de cuyo' ||
    norm.includes('suc. ') ||
    norm.includes('sucursal ') ||
    norm.includes('ventas pampero') ||
    norm.includes('ventas lujan') ||
    norm.includes('ventas ciudad') ||
    norm.includes('ventas maipu') ||
    norm.includes('operador ciudad') ||
    norm.includes('operador lujan') ||
    norm.includes('operador maipu')
  );
}

/**
 * Devuelve ÚNICAMENTE cuentas reales y activas de Empleados, Encargados y Administradores.
 * Excluye cuentas de sucursal/PC (Ventas Luján, Operador Ciudad, etc.), clientes,
 * cuentas suspendidas/inactivas y nombres históricos sueltos que no tienen cuenta real.
 */
export function collectRealStaffAccounts(
  employees: EmployeeAccount[] = [],
  registeredUsers: RegisteredUser[] = []
): RealStaffAccountOption[] {
  const byKey = new Map<string, RealStaffAccountOption>();
  const nameToKey = new Map<string, string>();

  const upsert = (candidate: {
    rawName?: string;
    rawEmail?: string;
    roleLabel: StaffAccountRoleLabel;
    branch?: string;
  }) => {
    const cleanEmail = String(candidate.rawEmail || '').toLowerCase().trim();
    const rawName = fixUtf8Encoding(String(candidate.rawName || '')).trim();
    const isMaster = cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase();

    const cleanName = isMaster
      ? 'Joaquín Nievas'
      : rawName.replace(/^Administrador Maestro\s+/i, '').trim() ||
        (cleanEmail ? cleanEmail.split('@')[0] : '');

    if (!cleanName) return;
    if (!isMaster && isBranchOrGenericAccountName(cleanName, employees)) return;

    const normName = normKey(cleanName);
    if (!normName) return;

    const existingKey =
      (cleanEmail && byKey.has(`email:${cleanEmail}`) ? `email:${cleanEmail}` : '') ||
      nameToKey.get(normName) ||
      '';

    if (existingKey) {
      const prev = byKey.get(existingKey)!;
      const bestRole =
        ROLE_ORDER[candidate.roleLabel] < ROLE_ORDER[prev.roleLabel]
          ? candidate.roleLabel
          : prev.roleLabel;
      const merged: RealStaffAccountOption = {
        name: isMaster ? 'Joaquín Nievas' : prev.name || cleanName,
        email: prev.email || cleanEmail,
        roleLabel: bestRole,
        branch: prev.branch || (candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined),
      };
      byKey.set(existingKey, merged);
      if (merged.email) {
        const emailKey = `email:${merged.email}`;
        if (emailKey !== existingKey) {
          byKey.delete(existingKey);
          byKey.set(emailKey, merged);
          nameToKey.set(normKey(merged.name), emailKey);
        }
      }
      return;
    }

    const key = cleanEmail ? `email:${cleanEmail}` : `name:${normName}`;
    const entry: RealStaffAccountOption = {
      name: cleanName,
      email: cleanEmail,
      roleLabel: candidate.roleLabel,
      branch: candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined,
    };
    byKey.set(key, entry);
    nameToKey.set(normName, key);
  };

  // 1. Administrador Maestro siempre presente
  upsert({
    rawName: 'Joaquín Nievas',
    rawEmail: MASTER_ADMIN_EMAIL,
    roleLabel: 'Administrador',
  });

  // 2. Cuentas activas de Administradores, Encargados y Empleados en usuarios registrados
  (registeredUsers || []).forEach((u) => {
    if (!u) return;
    if (u.status === 'suspended' || (u as { active?: boolean }).active === false) return;
    if (u.isBranchAccount) return;

    const isAdmin =
      u.role === 'admin' ||
      u.type === 'admin' ||
      u.sellerRole === 'admin';
    const isEncargado = u.sellerRole === 'encargado';
    const isEmployee =
      u.role === 'employee' ||
      u.type === 'empleado' ||
      u.type === 'vendedor' ||
      (u.type as string) === 'employee' ||
      u.sellerRole === 'vendedor';

    if (!isAdmin && !isEncargado && !isEmployee) return;

    const roleLabel: StaffAccountRoleLabel = isAdmin
      ? 'Administrador'
      : isEncargado
      ? 'Encargado'
      : 'Empleado';

    upsert({
      rawName: u.name || u.repName || u.username || u.email,
      rawEmail: u.email,
      roleLabel,
      branch: u.branch,
    });
  });

  // 3. Cuentas activas de empleados / encargados / admins en colección employees
  (employees || []).forEach((emp) => {
    if (!emp || emp.active === false) return;
    if (emp.isBranchAccount) return;
    const empName = emp.sellerName || emp.name || emp.email;
    if (isBranchOrGenericAccountName(empName, employees)) return;

    const empRole = (emp as { role?: string }).role;
    const isAdmin = emp.sellerRole === 'admin' || empRole === 'admin';
    const isEncargado = emp.sellerRole === 'encargado';

    const roleLabel: StaffAccountRoleLabel = isAdmin
      ? 'Administrador'
      : isEncargado
      ? 'Encargado'
      : 'Empleado';

    upsert({
      rawName: empName,
      rawEmail: emp.email,
      roleLabel,
      branch: emp.branch,
    });
  });

  return Array.from(byKey.values()).sort((a, b) => {
    const aMaster = a.email === MASTER_ADMIN_EMAIL.toLowerCase();
    const bMaster = b.email === MASTER_ADMIN_EMAIL.toLowerCase();
    if (aMaster && !bMaster) return -1;
    if (!aMaster && bMaster) return 1;
    if (ROLE_ORDER[a.roleLabel] !== ROLE_ORDER[b.roleLabel]) {
      return ROLE_ORDER[a.roleLabel] - ROLE_ORDER[b.roleLabel];
    }
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  });
}
