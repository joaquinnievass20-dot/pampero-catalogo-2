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

export type TeamAccountMember = RealStaffAccountOption;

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

function cleanToken(token: string): string {
  return token.replace(/[^a-z0-9]/g, '');
}

/**
 * Formatea una sucursal configurada (ej. "Pampero Luján de Cuyo") a etiqueta compacta
 * para selectores/tablas comerciales ("Suc. Luján de Cuyo", "Suc. Ciudad", "Suc. Maipú").
 */
export function formatCompactBranchSellerLabel(branchName?: string): string {
  const clean = fixUtf8Encoding(String(branchName || '')).trim();
  const norm = normKey(clean);
  if (!norm) return '';
  if (norm.includes('lujan')) return 'Suc. Luján de Cuyo';
  if (norm.includes('ciudad') || norm.includes('centro')) return 'Suc. Ciudad';
  if (norm.includes('maipu')) return 'Suc. Maipú';
  const stripped = clean
    .replace(/^(pampero|suc\.?|sucursal|local|ventas|operador)\s+/i, '')
    .trim();
  return stripped ? `Suc. ${stripped}` : clean;
}

/**
 * Si el texto corresponde a una cuenta de sucursal o cuenta genérica/legacy de sucursal
 * (ej. "SUC. CIUDAD", "Operador Ciudad Mendoza", "Ventas Ciudad", "Ventas Luján",
 * "Operador Luján de Cuyo", "Suc. Maipú"), lo unifica a su etiqueta canónica ("Suc. Ciudad",
 * "Suc. Luján de Cuyo", "Suc. Maipú"). Si no es sucursal, devuelve null.
 */
export function resolveCanonicalBranchSellerLabel(
  rawName?: string,
  configuredBranchNames: string[] = []
): string | null {
  const norm = normKey(rawName);
  if (!norm) return null;

  const looksLikeBranch =
    norm.startsWith('suc.') ||
    norm.startsWith('suc ') ||
    norm.startsWith('sucursal') ||
    norm.startsWith('local ') ||
    norm.startsWith('ventas ') ||
    norm.startsWith('operador ') ||
    norm.startsWith('caja ') ||
    norm.startsWith('pampero ') ||
    norm.includes('suc. ') ||
    norm.includes('sucursal ') ||
    norm.includes('ventas pampero') ||
    norm.includes('ventas lujan') ||
    norm.includes('ventas ciudad') ||
    norm.includes('ventas maipu') ||
    norm.includes('operador ciudad') ||
    norm.includes('operador lujan') ||
    norm.includes('operador maipu') ||
    norm === 'ciudad' ||
    norm === 'maipu' ||
    norm === 'lujan' ||
    norm === 'lujan de cuyo';

  if (!looksLikeBranch) return null;

  if (norm.includes('lujan')) return 'Suc. Luján de Cuyo';
  if (norm.includes('ciudad') || norm.includes('centro')) return 'Suc. Ciudad';
  if (norm.includes('maipu')) return 'Suc. Maipú';

  for (const br of configuredBranchNames) {
    const brNorm = normKey(br);
    const brShort = normKey(br.replace(/^pampero\s+/i, ''));
    if (brNorm && (norm === brNorm || (brShort && norm.includes(brShort)))) {
      return formatCompactBranchSellerLabel(br);
    }
  }

  return formatCompactBranchSellerLabel(rawName);
}

/**
 * Resuelve un nombre de vendedor/colaborador proveniente de Dragonfish, Excel, ventas históricas,
 * CRM o cotizaciones contra las cuentas personales reales y activas.
 * Ejemplos:
 * - "ROMINA G" -> "Romina Geminian"
 * - "AGUSTIN ABATTE" / "AGUSTIN" / "Agustin" -> "Agustín Abatte"
 * - "GUADALUPE" / "Guada" / "Guadalupe Gonzalez" -> "Guadalupe Gonzalez"
 * - "Itatí" / "ITATI" -> "Itatí Diaz"
 * - "LUZ" -> "Luz Bertolo"
 * - "SUC. CIUDAD" / "Operador Ciudad Mendoza" / "Ventas Ciudad" -> "Suc. Ciudad" (si includeBranchLabels !== false)
 */
export function resolveCanonicalSellerName(
  rawName: string | undefined,
  staffAccounts: RealStaffAccountOption[] = [],
  options?: {
    fallback?: string;
    configuredBranchNames?: string[];
    includeBranchLabels?: boolean;
  }
): string {
  const fallback = options?.fallback ?? '';
  const includeBranchLabels = options?.includeBranchLabels !== false;
  const clean = fixUtf8Encoding(String(rawName || '')).replace(/\s+/g, ' ').trim();
  const norm = normKey(clean);

  if (!norm || norm === '-' || norm === 'sin asignar' || norm === 'sin vendedor') {
    return fallback;
  }
  if (norm === 'general') {
    return 'General';
  }

  // 1. Cuentas de sucursal o legacy de sucursal ("Operador Ciudad Mendoza", "Ventas Luján", "SUC. CIUDAD")
  const branchLabel = resolveCanonicalBranchSellerLabel(clean, options?.configuredBranchNames);
  if (branchLabel) {
    return includeBranchLabels ? branchLabel : fallback || 'General';
  }
  if (isBranchOrGenericAccountName(clean)) {
    return fallback || 'General';
  }

  const activeStaff = (staffAccounts || []).filter((s) => s && s.name);
  if (activeStaff.length === 0) {
    return clean;
  }

  const staffIndexed = activeStaff.map((s) => {
    const n = normKey(s.name);
    const tokens = n.split(' ').map(cleanToken).filter(Boolean);
    const emailNorm = String(s.email || '').toLowerCase().trim();
    const emailLocal = emailNorm.includes('@') ? cleanToken(emailNorm.split('@')[0]) : '';
    return {
      name: s.name,
      norm: n,
      tokens,
      emailNorm,
      emailLocal,
    };
  });

  // 2a. Coincidencia exacta por nombre completo o email (sin tildes ni mayúsculas)
  const exactHit = staffIndexed.find(
    (s) => s.norm === norm || (s.emailNorm && s.emailNorm === norm)
  );
  if (exactHit) return exactHit.name;

  const rawTokens = norm.split(' ').map(cleanToken).filter(Boolean);
  if (rawTokens.length === 0) return fallback || clean;

  // 2b. Coincidencia por Nombre + Inicial/Prefijo de Apellido (ej. "ROMINA G" -> "Romina Geminian")
  if (rawTokens.length >= 2) {
    const [rawFirst, rawSecond] = rawTokens;
    const twoTokenMatches = staffIndexed.filter((s) => {
      if (s.tokens.length < 2) return false;
      const [stFirst, ...stRest] = s.tokens;
      const firstMatches =
        stFirst === rawFirst ||
        (rawFirst.length >= 4 && stFirst.startsWith(rawFirst)) ||
        (stFirst.length >= 4 && rawFirst.startsWith(stFirst));
      if (!firstMatches) return false;
      return stRest.some(
        (part) =>
          part === rawSecond ||
          (rawSecond.length >= 1 && part.startsWith(rawSecond)) ||
          (part.length >= 2 && rawSecond.startsWith(part))
      );
    });
    if (twoTokenMatches.length === 1) {
      return twoTokenMatches[0].name;
    }

    // También soportar formato invertido "APELLIDO NOMBRE" (ej. "ABATTE AGUSTIN")
    const reversedMatches = staffIndexed.filter((s) => {
      if (s.tokens.length < 2) return false;
      const [stFirst, ...stRest] = s.tokens;
      return (
        stRest.some((part) => part === rawFirst || (rawFirst.length >= 4 && part.startsWith(rawFirst))) &&
        (stFirst === rawSecond || (rawSecond.length >= 3 && stFirst.startsWith(rawSecond)))
      );
    });
    if (reversedMatches.length === 1) {
      return reversedMatches[0].name;
    }
  }

  // 2c. Coincidencia única por primer nombre exacto (ej. "AGUSTIN" -> "Agustín Abatte", sin confundir con "Agustina")
  if (rawTokens.length === 1) {
    const single = rawTokens[0];
    const exactFirstMatches = staffIndexed.filter((s) => s.tokens[0] === single);
    if (exactFirstMatches.length === 1) {
      return exactFirstMatches[0].name;
    }

    // 2d. Coincidencia única por apodo/prefijo de nombre (ej. "Guada" -> "Guadalupe Gonzalez", "Romi" -> "Romina Geminian")
    if (single.length >= 4) {
      const prefixFirstMatches = staffIndexed.filter((s) => s.tokens[0]?.startsWith(single));
      if (prefixFirstMatches.length === 1) {
        return prefixFirstMatches[0].name;
      }
    }

    // 2e. Coincidencia única por apellido exacto (ej. "ABATTE" -> "Agustín Abatte")
    if (single.length >= 4) {
      const exactLastMatches = staffIndexed.filter((s) =>
        s.tokens.slice(1).some((part) => part === single)
      );
      if (exactLastMatches.length === 1) {
        return exactLastMatches[0].name;
      }
    }

    // 2f. Coincidencia por prefijo de email si es único
    if (single.length >= 4) {
      const emailMatches = staffIndexed.filter((s) => s.emailLocal === single);
      if (emailMatches.length === 1) {
        return emailMatches[0].name;
      }
    }
  }

  return clean;
}

/**
 * Construye la lista limpia y sincronizada de opciones de vendedores para selectores/filtros:
 * - Solo cuentas personales reales y activas (Admins, Encargados y Empleados).
 * - Opcionalmente agrega las sucursales configuradas en formato canónico ("Suc. Ciudad",
 *   "Suc. Luján de Cuyo", "Suc. Maipú").
 * - NUNCA incluye cuentas fantasma ("Ventas Ciudad", "Operador Ciudad Mendoza", "Operador Luján de Cuyo", etc.)
 *   ni apodos duplicados ("Guada", "Itatí", "Carolina").
 */
export function buildSyncedSellerFilterOptions(params: {
  staffAccounts: RealStaffAccountOption[];
  configuredBranchNames?: string[];
  includeBranches?: boolean;
}): string[] {
  const { staffAccounts, configuredBranchNames = [], includeBranches = true } = params;
  const seen = new Set<string>();
  const personal: string[] = [];

  (staffAccounts || []).forEach((s) => {
    const clean = fixUtf8Encoding(String(s?.name || '')).trim();
    const k = normKey(clean);
    if (!k || seen.has(k)) return;
    if (isBranchOrGenericAccountName(clean)) return;
    seen.add(k);
    personal.push(clean);
  });

  personal.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

  if (!includeBranches) {
    return personal;
  }

  const branchSource =
    configuredBranchNames.length > 0
      ? configuredBranchNames
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];

  const branchLabels: string[] = [];
  branchSource.forEach((b) => {
    const label = formatCompactBranchSellerLabel(b);
    const k = normKey(label);
    if (k && !seen.has(k)) {
      seen.add(k);
      branchLabels.push(label);
    }
  });
  branchLabels.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

  return [...personal, ...branchLabels];
}

/**
 * Compara un vendedor guardado en un registro (ej. "AGUSTIN", "Guada", "SUC. CIUDAD",
 * "Ventas Luján") contra el vendedor seleccionado en un filtro sincronizado
 * (ej. "Agustín Abatte", "Guadalupe Gonzalez", "Suc. Ciudad", "Suc. Luján de Cuyo").
 */
export function sellerMatchesFilter(
  rawSeller: string | undefined,
  selectedFilter: string,
  staffAccounts: RealStaffAccountOption[],
  configuredBranchNames: string[] = []
): boolean {
  const filterNorm = normKey(selectedFilter);
  if (!filterNorm || filterNorm === 'todos' || filterNorm === 'todas') return true;

  const canonicalRow = resolveCanonicalSellerName(rawSeller, staffAccounts, {
    fallback: '',
    configuredBranchNames,
    includeBranchLabels: true,
  });
  const canonicalFilter = resolveCanonicalSellerName(selectedFilter, staffAccounts, {
    fallback: selectedFilter,
    configuredBranchNames,
    includeBranchLabels: true,
  });

  const rowKey = normKey(canonicalRow);
  const targetKey = normKey(canonicalFilter);
  if (!rowKey || !targetKey) return false;
  return rowKey === targetKey;
}

const LEGACY_GHOST_OPERATOR_EMAILS = new Set<string>([
  'ventas.ciudad@pampero.com.ar',
  'ventas.lujan@pampero.com.ar',
  'ventas.maipu@pampero.com.ar',
  'ventas@pamperomaipu.com.ar',
  'operador.ciudad@pampero.com.ar',
  'operador.lujan@pampero.com.ar',
  'operador.maipu@pampero.com.ar',
  'ventas.ciudad@pampero.com',
  'ventas.lujan@pampero.com',
  'operador.ciudad@pampero.com',
  'operador.lujan@pampero.com',
]);

const LEGACY_GHOST_OPERATOR_NAMES = new Set<string>([
  'operador ciudad mendoza',
  'operador lujan de cuyo',
  'operador maipu',
  'operador ciudad',
  'operador lujan',
  'ventas ciudad',
  'ventas lujan',
  'ventas maipu',
]);

/**
 * Detecta cuentas fantasma heredadas de semillas viejas (ej. "Operador Ciudad Mendoza" /
 * ventas.ciudad@pampero.com.ar, "Operador Luján de Cuyo" / ventas.lujan@pampero.com.ar)
 * que ya no existen en el equipo real y no deben mostrarse en Permisos ni en Notificaciones.
 */
export function isLegacyGhostOperatorAccount(
  account?: Partial<Pick<EmployeeAccount, 'id' | 'name' | 'sellerName' | 'email' | 'isBranchAccount'>> | null
): boolean {
  if (!account) return false;
  const email = String(account.email || '').toLowerCase().trim();
  if (email && email === MASTER_ADMIN_EMAIL.toLowerCase()) return false;
  if (email && LEGACY_GHOST_OPERATOR_EMAILS.has(email)) {
    return true;
  }

  const nameNorm = normKey(account.name || account.sellerName);
  if (nameNorm && LEGACY_GHOST_OPERATOR_NAMES.has(nameNorm) && !account.isBranchAccount) {
    return true;
  }

  return false;
}

/**
 * Filtra cuentas fantasma legacy de una lista de empleados.
 */
export function filterOutLegacyGhostEmployees(employees: EmployeeAccount[] = []): EmployeeAccount[] {
  return (employees || []).filter((emp) => !isLegacyGhostOperatorAccount(emp));
}

export interface AdminPermissionAccountItem {
  id: string;
  name: string;
  email: string;
  branch?: string;
  isMaster: boolean;
  sourceUser?: RegisteredUser;
  sourceEmployee?: EmployeeAccount;
}

/**
 * Recopila todas las cuentas reales con rol Administrador (ej. Joaquín Nievas, Gustavo Nievas, etc.)
 * combinando `registeredUsers` y `employees`, para que siempre aparezcan en Permisos & Roles.
 */
export function collectAdminAccountsForPermissions(
  registeredUsers: RegisteredUser[] = [],
  employees: EmployeeAccount[] = []
): AdminPermissionAccountItem[] {
  const byEmail = new Map<string, AdminPermissionAccountItem>();
  const byName = new Map<string, string>();

  const upsert = (item: AdminPermissionAccountItem) => {
    const cleanEmail = String(item.email || '').toLowerCase().trim();
    const cleanName = fixUtf8Encoding(String(item.name || '')).trim();
    const isMaster = cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase();
    const displayName = isMaster
      ? 'Joaquín Nievas'
      : cleanName.replace(/^Administrador Maestro\s+/i, '').trim() || cleanEmail.split('@')[0] || 'Administrador';
    const normName = normKey(displayName);
    const key = cleanEmail || `name:${normName}`;
    if (!key) return;

    const existingKey = (cleanEmail && byEmail.has(cleanEmail) ? cleanEmail : '') || byName.get(normName) || '';
    if (existingKey) {
      const prev = byEmail.get(existingKey)!;
      const merged: AdminPermissionAccountItem = {
        id: prev.id || item.id,
        name: isMaster ? 'Joaquín Nievas' : prev.name || displayName,
        email: prev.email || cleanEmail,
        branch: prev.branch || item.branch,
        isMaster: prev.isMaster || isMaster,
        sourceUser: prev.sourceUser || item.sourceUser,
        sourceEmployee: prev.sourceEmployee || item.sourceEmployee,
      };
      byEmail.set(existingKey, merged);
      if (merged.email && existingKey !== merged.email) {
        byEmail.delete(existingKey);
        byEmail.set(merged.email, merged);
        byName.set(normKey(merged.name), merged.email);
      }
      return;
    }

    const entry: AdminPermissionAccountItem = {
      id: item.id || (isMaster ? 'admin-master' : `admin-${key}`),
      name: displayName,
      email: cleanEmail,
      branch: item.branch ? fixUtf8Encoding(item.branch) : 'Todas',
      isMaster,
      sourceUser: item.sourceUser,
      sourceEmployee: item.sourceEmployee,
    };
    byEmail.set(key, entry);
    if (normName) byName.set(normName, key);
  };

  // 1. Master Admin siempre presente
  upsert({
    id: 'admin-master',
    name: 'Joaquín Nievas',
    email: MASTER_ADMIN_EMAIL,
    branch: 'Todas',
    isMaster: true,
  });

  // 2. Admins en registeredUsers (ej. Gustavo Nievas y otros administradores)
  (registeredUsers || []).forEach((u) => {
    if (!u) return;
    if (u.status === 'suspended' || (u as { active?: boolean }).active === false) return;
    if (isLegacyGhostOperatorAccount(u)) return;
    const isAdmin = u.role === 'admin' || u.type === 'admin' || u.sellerRole === 'admin';
    if (!isAdmin) return;
    upsert({
      id: u.id,
      name: u.name || u.repName || u.username || u.email,
      email: u.email,
      branch: u.branch || 'Todas',
      isMaster: String(u.email || '').toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase(),
      sourceUser: u,
    });
  });

  // 3. Admins en employees (por si existiera un registro espejo)
  (employees || []).forEach((emp) => {
    if (!emp || emp.active === false) return;
    if (isLegacyGhostOperatorAccount(emp)) return;
    const empRole = (emp as { role?: string }).role;
    const isAdmin = emp.sellerRole === 'admin' || empRole === 'admin';
    if (!isAdmin) return;
    upsert({
      id: emp.id,
      name: emp.sellerName || emp.name || emp.email,
      email: emp.email,
      branch: emp.branch || 'Todas',
      isMaster: String(emp.email || '').toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase(),
      sourceEmployee: emp,
    });
  });

  return Array.from(byEmail.values()).sort((a, b) => {
    if (a.isMaster && !b.isMaster) return -1;
    if (!a.isMaster && b.isMaster) return 1;
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  });
}


