import {
  BranchLocation,
  CRMTask,
  EmployeeAccount,
  RegisteredUser,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';
import { shouldGrantHeadquartersCrmScope } from './headquartersHelpers';
import { branchMatches, getConfiguredBranchList } from './rrhhBranches';
import {
  collectRealStaffAccounts,
  isBranchOrGenericAccountName,
  RealStaffAccountOption,
  resolveCanonicalBranchSellerLabel,
  resolveCanonicalSellerName,
} from './teamAccountsRules';

function isBranchAccountSessionPure(
  session?: UserSession | null,
  employees?: EmployeeAccount[]
): boolean {
  if (!session) return false;
  if (session.role === 'client' || session.role === 'admin') return false;
  if ((session as { type?: string }).type === 'admin') return false;
  const cleanEmail = String(session.email || '').toLowerCase().trim();
  if (cleanEmail.includes('joaquinnievass20')) return false;

  if (Array.isArray(employees) && employees.length > 0) {
    const matched = employees.find(
      (e) =>
        (session.id && e.id === session.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    );
    if (matched && typeof matched.isBranchAccount === 'boolean') {
      return matched.isBranchAccount;
    }
  }

  if (typeof session.isBranchAccount === 'boolean') {
    return session.isBranchAccount;
  }

  const nameTrim = String(session.name || '').trim();
  const sellerTrim = String(session.sellerName || '').trim();
  return (
    (Boolean(nameTrim) && isBranchOrGenericAccountName(nameTrim, employees)) ||
    (Boolean(sellerTrim) && isBranchOrGenericAccountName(sellerTrim, employees))
  );
}

export type TaskViewerTier = 'admin' | 'encargado' | 'branch_pc' | 'personal' | 'none';
export type TaskVisibilityTier =
  | 'admin_only'
  | 'encargado_and_admin'
  | 'personal_individual'
  | 'branch_operational';

export interface TaskViewerContext {
  viewerTier: TaskViewerTier;
  viewerBranch: string;
  viewerIsHeadquarters: boolean;
  canViewAllBranches: boolean;
  viewerEmail: string;
  viewerNames: string[];
  isOwnOnlyScope: boolean;
}

export interface TaskVisibilityParams {
  userSession?: UserSession | null;
  assignedBranch?: string;
  assignedSellerName?: string;
  crmScope?: 'all' | 'branch_only' | 'own_only';
  employees?: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
  staffAccounts?: RealStaffAccountOption[];
  branches?: BranchLocation[];
  configuredBranchNames?: string[];
}

function norm(raw?: string): string {
  return fixUtf8Encoding(String(raw || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllBranchesToken(raw?: string): boolean {
  const n = norm(raw);
  return (
    !n ||
    n === 'todas' ||
    n === 'todos' ||
    n === 'all' ||
    n === 'general' ||
    n === 'administracion central' ||
    n === 'gran mendoza'
  );
}

function isUnassignedToken(raw?: string): boolean {
  const n = norm(raw);
  return !n || n === '-' || n === 'sin asignar' || n === 'sin responsable' || n === 'ninguno';
}

function resolveConfiguredBranchNames(
  branches?: BranchLocation[],
  configuredBranchNames?: string[]
): string[] {
  if (Array.isArray(configuredBranchNames) && configuredBranchNames.length > 0) {
    return configuredBranchNames;
  }
  return getConfiguredBranchList(branches).map((b) => b.name);
}

function getEffectiveStaffAccounts(params: {
  employees?: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
  staffAccounts?: RealStaffAccountOption[];
}): RealStaffAccountOption[] {
  if (Array.isArray(params.staffAccounts) && params.staffAccounts.length > 0) {
    return params.staffAccounts;
  }
  return collectRealStaffAccounts(params.employees || [], params.registeredUsers || []);
}

interface StaffRoleDirectory {
  adminEmails: Set<string>;
  adminNames: Set<string>;
  encargadoEmails: Set<string>;
  encargadoNames: Set<string>;
  personalBranchByName: Map<string, string>;
  personalBranchByEmail: Map<string, string>;
  staffAccounts: RealStaffAccountOption[];
  configuredBranchNames: string[];
  employees: EmployeeAccount[];
}

function buildStaffRoleDirectory(params: {
  employees?: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
  staffAccounts?: RealStaffAccountOption[];
  branches?: BranchLocation[];
  configuredBranchNames?: string[];
}): StaffRoleDirectory {
  const employees = Array.isArray(params.employees) ? params.employees : [];
  const registeredUsers = Array.isArray(params.registeredUsers) ? params.registeredUsers : [];
  const staffAccounts = getEffectiveStaffAccounts(params);
  const configuredBranchNames = resolveConfiguredBranchNames(
    params.branches,
    params.configuredBranchNames
  );

  const adminEmails = new Set<string>([MASTER_ADMIN_EMAIL.toLowerCase()]);
  const adminNames = new Set<string>([
    'joaquin nievas',
    'administrador maestro',
    'administrador maestro joaquin nievas',
    'administrador',
    'admin',
  ]);
  const encargadoEmails = new Set<string>();
  const encargadoNames = new Set<string>();
  const personalBranchByName = new Map<string, string>();
  const personalBranchByEmail = new Map<string, string>();

  const registerAdmin = (name?: string, email?: string) => {
    const e = String(email || '').toLowerCase().trim();
    const n = norm(name);
    if (e) adminEmails.add(e);
    if (n) adminNames.add(n);
  };

  const registerEncargado = (name?: string, email?: string) => {
    const e = String(email || '').toLowerCase().trim();
    const n = norm(name);
    if (e && !adminEmails.has(e)) encargadoEmails.add(e);
    if (n && !adminNames.has(n)) encargadoNames.add(n);
  };

  const registerPersonalBranch = (name?: string, email?: string, branch?: string) => {
    const cleanBranch = fixUtf8Encoding(String(branch || '')).trim();
    if (!cleanBranch || isAllBranchesToken(cleanBranch)) return;
    const n = norm(name);
    const e = String(email || '').toLowerCase().trim();
    if (n && !personalBranchByName.has(n)) personalBranchByName.set(n, cleanBranch);
    if (e && !personalBranchByEmail.has(e)) personalBranchByEmail.set(e, cleanBranch);
  };

  staffAccounts.forEach((acc) => {
    if (acc.roleLabel === 'Administrador') {
      registerAdmin(acc.name, acc.email);
    } else if (acc.roleLabel === 'Encargado') {
      registerEncargado(acc.name, acc.email);
    } else {
      registerPersonalBranch(acc.name, acc.email, acc.branch);
    }
  });

  registeredUsers.forEach((u) => {
    if (!u || u.isBranchAccount) return;
    const isAdmin = u.role === 'admin' || u.type === 'admin' || u.sellerRole === 'admin';
    const isEncargado = !isAdmin && u.sellerRole === 'encargado';
    const names = [u.name, u.repName, u.username].filter(Boolean) as string[];
    if (isAdmin) {
      if (u.email) registerAdmin(undefined, u.email);
      names.forEach((nm) => registerAdmin(nm, u.email));
    } else if (isEncargado) {
      if (u.email) registerEncargado(undefined, u.email);
      names.forEach((nm) => registerEncargado(nm, u.email));
    } else {
      names.forEach((nm) => registerPersonalBranch(nm, u.email, u.branch));
    }
  });

  employees.forEach((emp) => {
    if (!emp || emp.isBranchAccount) return;
    const empRole = (emp as { role?: string }).role;
    const isAdmin = emp.sellerRole === 'admin' || empRole === 'admin';
    const isEncargado = !isAdmin && emp.sellerRole === 'encargado';
    const names = [emp.name, emp.sellerName].filter(Boolean) as string[];
    if (isAdmin) {
      if (emp.email) registerAdmin(undefined, emp.email);
      names.forEach((nm) => registerAdmin(nm, emp.email));
    } else if (isEncargado) {
      if (emp.email) registerEncargado(undefined, emp.email);
      names.forEach((nm) => registerEncargado(nm, emp.email));
    } else {
      names.forEach((nm) => registerPersonalBranch(nm, emp.email, emp.branch));
    }
  });

  return {
    adminEmails,
    adminNames,
    encargadoEmails,
    encargadoNames,
    personalBranchByName,
    personalBranchByEmail,
    staffAccounts,
    configuredBranchNames,
    employees,
  };
}

function classifyIdentity(
  rawName: string | undefined,
  rawEmail: string | undefined,
  dir: StaffRoleDirectory
): {
  kind: 'admin' | 'encargado' | 'branch' | 'personal' | 'unknown';
  branchName?: string;
} {
  const email = String(rawEmail || '').toLowerCase().trim();
  const cleanName = fixUtf8Encoding(String(rawName || '')).trim();
  const n = norm(cleanName);

  if (email && dir.adminEmails.has(email)) {
    return { kind: 'admin' };
  }
  if (n && dir.adminNames.has(n)) {
    return { kind: 'admin' };
  }

  if (email && dir.encargadoEmails.has(email)) {
    return { kind: 'encargado' };
  }
  if (n && dir.encargadoNames.has(n)) {
    return { kind: 'encargado' };
  }

  if (!cleanName || isUnassignedToken(cleanName)) {
    return { kind: 'unknown' };
  }

  // Check if name represents a branch / sucursal
  const matchedBranch = dir.configuredBranchNames.find((br) => branchMatches(cleanName, br));
  if (matchedBranch) {
    return { kind: 'branch', branchName: matchedBranch };
  }
  if (
    isBranchOrGenericAccountName(cleanName, dir.employees) ||
    resolveCanonicalBranchSellerLabel(cleanName, dir.configuredBranchNames) !== null
  ) {
    return { kind: 'branch', branchName: cleanName };
  }

  // Resolve nicknames / Dragonfish names against real staff accounts (e.g., "JOAQUIN" -> "Joaquín Nievas")
  const canonical = resolveCanonicalSellerName(cleanName, dir.staffAccounts, {
    fallback: '',
    configuredBranchNames: dir.configuredBranchNames,
    includeBranchLabels: true,
  });
  const canonicalNorm = norm(canonical);

  if (canonicalNorm && dir.adminNames.has(canonicalNorm)) {
    return { kind: 'admin' };
  }
  if (canonicalNorm && dir.encargadoNames.has(canonicalNorm)) {
    return { kind: 'encargado' };
  }

  const matchedCanonicalBranch = canonical
    ? dir.configuredBranchNames.find((br) => branchMatches(canonical, br))
    : undefined;
  if (matchedCanonicalBranch) {
    return { kind: 'branch', branchName: matchedCanonicalBranch };
  }

  const personalBranch =
    (email && dir.personalBranchByEmail.get(email)) ||
    (canonicalNorm && dir.personalBranchByName.get(canonicalNorm)) ||
    (n && dir.personalBranchByName.get(n)) ||
    undefined;

  return { kind: 'personal', branchName: personalBranch };
}

/**
 * Resuelve el nivel de acceso del usuario conectado para Tareas.
 * IMPORTANTE:
 * - Una PC compartida de sucursal (`isBranchAccount`) SIEMPRE es `branch_pc` para visibilidad
 *   de tareas, garantizando que las tareas privadas de Administradores y Encargados JAMÁS
 *   se muestren en la computadora compartida del local.
 */
export function resolveTaskViewerContext(params: TaskVisibilityParams): TaskViewerContext {
  const { userSession, assignedBranch, assignedSellerName, crmScope, branches } = params;
  const employees = Array.isArray(params.employees) ? params.employees : [];
  const registeredUsers = Array.isArray(params.registeredUsers) ? params.registeredUsers : [];

  if (!userSession) {
    return {
      viewerTier: 'none',
      viewerBranch: '',
      viewerIsHeadquarters: false,
      canViewAllBranches: false,
      viewerEmail: '',
      viewerNames: [],
      isOwnOnlyScope: false,
    };
  }

  const cleanEmail = String(userSession.email || '').toLowerCase().trim();
  const matchedEmp =
    employees.find(
      (e) =>
        (userSession.id && e.id === userSession.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    ) || null;
  const matchedUser =
    registeredUsers.find(
      (u) =>
        (userSession.id && u.id === userSession.id) ||
        (cleanEmail && String(u.email || '').toLowerCase().trim() === cleanEmail)
    ) || null;

  const isBranchPC =
    isBranchAccountSessionPure(userSession, employees) ||
    Boolean(matchedEmp?.isBranchAccount) ||
    Boolean(matchedUser?.isBranchAccount);

  const isAdminAccount =
    !isBranchPC &&
    (userSession.role === 'admin' ||
      (userSession as { type?: string }).type === 'admin' ||
      userSession.sellerRole === 'admin' ||
      cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase() ||
      matchedEmp?.sellerRole === 'admin' ||
      (matchedEmp as { role?: string } | null)?.role === 'admin' ||
      matchedUser?.role === 'admin' ||
      matchedUser?.type === 'admin' ||
      matchedUser?.sellerRole === 'admin');

  const isEncargadoAccount =
    !isBranchPC &&
    !isAdminAccount &&
    (userSession.sellerRole === 'encargado' ||
      matchedEmp?.sellerRole === 'encargado' ||
      matchedUser?.sellerRole === 'encargado');

  let viewerTier: TaskViewerTier = 'none';
  if (isAdminAccount) viewerTier = 'admin';
  else if (isEncargadoAccount) viewerTier = 'encargado';
  else if (isBranchPC) viewerTier = 'branch_pc';
  else if (userSession.role === 'employee') viewerTier = 'personal';

  const branchCandidates = [
    assignedBranch,
    userSession.branch,
    matchedEmp?.branch,
    matchedUser?.branch,
    isBranchPC
      ? matchedEmp?.name ||
        userSession.name ||
        userSession.sellerName ||
        userSession.clientData?.fullName ||
        ''
      : '',
  ]
    .map((b) => fixUtf8Encoding(String(b || '')).trim())
    .filter((b) => b && !isAllBranchesToken(b));

  const viewerBranch = branchCandidates[0] || '';

  const viewerIsHeadquarters =
    (viewerTier === 'branch_pc' || viewerTier === 'personal') &&
    shouldGrantHeadquartersCrmScope({
      userSession,
      employeeRecord: matchedEmp,
      assignedBranch: viewerBranch,
      branches,
    });

  const canViewAllBranches =
    viewerTier === 'admin' || viewerTier === 'encargado' || viewerIsHeadquarters;

  const staffAccounts = getEffectiveStaffAccounts(params);
  const rawViewerNames = [
    assignedSellerName,
    userSession.sellerName,
    userSession.name,
    userSession.clientData?.fullName,
    matchedEmp?.sellerName,
    matchedEmp?.name,
    matchedUser?.name,
    matchedUser?.repName,
  ]
    .map((x) => fixUtf8Encoding(String(x || '')).trim())
    .filter(Boolean);

  const GENERIC_VIEWER_TOKENS = new Set([
    'general',
    'sistema',
    'sin asignar',
    'todos',
    'todas',
    'personal pampero',
    'equipo pampero',
    'vendedor',
    'usuario',
  ]);

  const viewerNamesSet = new Set<string>();
  rawViewerNames.forEach((nm) => {
    const n = norm(nm);
    if (n && !GENERIC_VIEWER_TOKENS.has(n)) viewerNamesSet.add(n);
    const canon = resolveCanonicalSellerName(nm, staffAccounts, {
      fallback: '',
      includeBranchLabels: false,
    });
    const cn = norm(canon);
    if (cn && !GENERIC_VIEWER_TOKENS.has(cn)) viewerNamesSet.add(cn);
  });

  const isOwnOnlyScope =
    viewerTier === 'personal' &&
    !viewerIsHeadquarters &&
    (crmScope === 'own_only' ||
      userSession.crmScope === 'own_only' ||
      matchedEmp?.crmScope === 'own_only');

  return {
    viewerTier,
    viewerBranch,
    viewerIsHeadquarters,
    canViewAllBranches,
    viewerEmail: cleanEmail,
    viewerNames: Array.from(viewerNamesSet),
    isOwnOnlyScope,
  };
}

export interface TaskClassificationResult {
  tier: TaskVisibilityTier;
  branchTargets: string[];
  isAllBranchesOperational: boolean;
  assigneeNamesNormalized: string[];
}

/**
 * Clasifica una tarea en su nivel jerárquico de privacidad:
 * 1) `admin_only`: tareas asignadas exclusivamente a Administradores -> SOLO Administradores.
 * 2) `encargado_and_admin`: tareas asignadas a Encargados (o Admin + Encargados) -> SOLO Administradores y Encargados.
 * 3) `personal_individual`: tareas asignadas a colaborador(es) puntual(es) sin asignar una Sucursal ->
 *    SOLO el colaborador asignado, la sucursal (`Suc.`) a la que pertenece, Casa Central (`Suc.`), Encargados y Administradores
 *    (NO la ven otros compañeros de cuenta personal, ni siquiera de la misma sucursal).
 * 4) `branch_operational`: tareas asignadas a Sucursales ->
 *    Administradores, Encargados, Casa Central y la sucursal asociada / cuentas personales de esa sucursal.
 */
export function classifyTaskVisibility(
  task: CRMTask,
  params: Omit<TaskVisibilityParams, 'userSession' | 'assignedBranch' | 'assignedSellerName' | 'crmScope'> = {}
): TaskClassificationResult {
  const dir = buildStaffRoleDirectory(params);

  const rawAssignees = Array.from(
    new Set(
      [
        ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
        task.assignedTo || '',
      ]
        .map((x) => fixUtf8Encoding(String(x || '')).trim())
        .filter((x) => !isUnassignedToken(x))
    )
  );

  let hasAdmin = false;
  let hasEncargado = false;
  let hasBranch = false;
  let hasPersonal = false;
  const branchTargetsSet = new Set<string>();
  const assigneeNamesNormalized = new Set<string>();

  rawAssignees.forEach((raw, idx) => {
    const emailHint = rawAssignees.length === 1 || idx === 0 ? task.assignedToEmail : undefined;
    const classified = classifyIdentity(raw, emailHint, dir);

    const nRaw = norm(raw);
    if (nRaw) assigneeNamesNormalized.add(nRaw);
    const canon = resolveCanonicalSellerName(raw, dir.staffAccounts, {
      fallback: '',
      configuredBranchNames: dir.configuredBranchNames,
      includeBranchLabels: false,
    });
    const nCanon = norm(canon);
    if (nCanon) assigneeNamesNormalized.add(nCanon);

    if (classified.kind === 'admin') {
      hasAdmin = true;
    } else if (classified.kind === 'encargado') {
      hasEncargado = true;
    } else if (classified.kind === 'branch') {
      hasBranch = true;
      if (classified.branchName && !isAllBranchesToken(classified.branchName)) {
        branchTargetsSet.add(classified.branchName);
      }
    } else if (classified.kind === 'personal') {
      hasPersonal = true;
      if (classified.branchName && !isAllBranchesToken(classified.branchName)) {
        branchTargetsSet.add(classified.branchName);
      }
    }
  });

  // Fallback cuando la tarea no tiene `assignedTo` / `assignedToList` pero sí `assignedToEmail`
  if (rawAssignees.length === 0 && task.assignedToEmail) {
    const byEmail = classifyIdentity('', task.assignedToEmail, dir);
    if (byEmail.kind === 'admin') hasAdmin = true;
    else if (byEmail.kind === 'encargado') hasEncargado = true;
    else if (byEmail.kind === 'personal') {
      hasPersonal = true;
      if (byEmail.branchName) branchTargetsSet.add(byEmail.branchName);
    }
  }

  // Caso 1: Tarea con responsables exclusivamente Administradores -> SOLO ADMINISTRADORES
  if (hasAdmin && !hasEncargado && !hasBranch && !hasPersonal) {
    return {
      tier: 'admin_only',
      branchTargets: [],
      isAllBranchesOperational: false,
      assigneeNamesNormalized: Array.from(assigneeNamesNormalized),
    };
  }

  // Caso 2: Tarea con responsables Encargados (o Admin + Encargado) sin sucursal ni empleado regular -> SOLO ADMIN Y ENCARGADOS
  if (hasEncargado && !hasBranch && !hasPersonal) {
    return {
      tier: 'encargado_and_admin',
      branchTargets: [],
      isAllBranchesOperational: false,
      assigneeNamesNormalized: Array.from(assigneeNamesNormalized),
    };
  }

  // Caso 3: Tarea individual asignada a colaborador(es) específico(s) sin sucursal ->
  //         SOLO el/los asignados, su sucursal (`Suc.`), Casa Central (`Suc.`), Encargados y Administradores.
  if (hasPersonal && !hasBranch) {
    const rawTaskBranch = fixUtf8Encoding(String(task.branch || '')).trim();
    if (branchTargetsSet.size === 0 && rawTaskBranch && !isAllBranchesToken(rawTaskBranch)) {
      branchTargetsSet.add(rawTaskBranch);
    }
    return {
      tier: 'personal_individual',
      branchTargets: Array.from(branchTargetsSet),
      isAllBranchesOperational: false,
      assigneeNamesNormalized: Array.from(assigneeNamesNormalized),
    };
  }

  // Caso 4: Tarea legacy sin responsables explícitos -> inspeccionar creador si es ámbito personal
  if (!hasAdmin && !hasEncargado && !hasBranch && !hasPersonal) {
    const creator = classifyIdentity(task.createdBy, task.createdByEmail, dir);
    if (creator.kind === 'admin' && (task.taskScope === 'personal' || isAllBranchesToken(task.branch))) {
      return {
        tier: 'admin_only',
        branchTargets: [],
        isAllBranchesOperational: false,
        assigneeNamesNormalized: [],
      };
    }
    if (creator.kind === 'encargado' && (task.taskScope === 'personal' || isAllBranchesToken(task.branch))) {
      return {
        tier: 'encargado_and_admin',
        branchTargets: [],
        isAllBranchesOperational: false,
        assigneeNamesNormalized: [],
      };
    }
    if (creator.kind === 'personal' && task.taskScope === 'personal') {
      const creatorBranch =
        creator.branchName ||
        (task.branch && !isAllBranchesToken(task.branch) ? fixUtf8Encoding(task.branch).trim() : '');
      const creatorNorm = norm(task.createdBy);
      return {
        tier: 'personal_individual',
        branchTargets: creatorBranch ? [creatorBranch] : [],
        isAllBranchesOperational: false,
        assigneeNamesNormalized: creatorNorm ? [creatorNorm] : [],
      };
    }
  }

  // Caso 5: Tarea operativa de sucursal(es)
  if (Array.isArray(task.targetBranches)) {
    task.targetBranches.forEach((tb) => {
      const clean = fixUtf8Encoding(String(tb || '')).trim();
      if (clean && !isAllBranchesToken(clean)) {
        branchTargetsSet.add(clean);
      }
    });
  }

  const rawTaskBranch = fixUtf8Encoding(String(task.branch || '')).trim();
  const isMultiAll =
    rawTaskBranch.toLowerCase() === 'todas' &&
    (!Array.isArray(task.targetBranches) || task.targetBranches.length === 0);

  if (rawTaskBranch && !isAllBranchesToken(rawTaskBranch)) {
    if (!hasBranch || branchTargetsSet.size === 0) {
      branchTargetsSet.add(rawTaskBranch);
    }
  }

  return {
    tier: 'branch_operational',
    branchTargets: Array.from(branchTargetsSet),
    isAllBranchesOperational: isMultiAll,
    assigneeNamesNormalized: Array.from(assigneeNamesNormalized),
  };
}

/**
 * Regla única y estricta de visibilidad de tareas en toda la aplicación
 * (Kanban de Tareas, Calendario, Resumen CRM, Notificaciones del Hub y Tableros):
 *
 * 1. Tareas de Administradores (`admin_only`):
 *    -> SOLO Administradores. Ni Encargados, ni Casa Central, ni cuentas Suc., ni cuentas personales.
 * 2. Tareas de Encargados (`encargado_and_admin`):
 *    -> SOLO Administradores y Encargados. Ni Casa Central, ni cuentas Suc., ni cuentas personales.
 * 3. Tareas Individuales de Colaboradores (`personal_individual`):
 *    -> SOLO el colaborador asignado (y creador personal si corresponde), la cuenta de Sucursal (`Suc.`)
 *       a la que pertenece, Casa Central (`Suc.`), Encargados y Administradores.
 *    -> NUNCA visibles para otros compañeros de cuenta personal (ni siquiera de la misma sucursal o Casa Central).
 * 4. Tareas de Sucursales / Operativas (`branch_operational`):
 *    -> Administradores y Encargados ven todas las sucursales.
 *    -> Casa Central (por defecto Ciudad de Mendoza) ve todas las sucursales operativas (respetando Casa Central).
 *    -> Cuentas de Sucursal (`Suc. Maipú`, `Suc. Luján`, etc.) ven solo las de su propia sucursal.
 *    -> Cuentas Personales de empleados ven solo las de su sucursal asociada (y las asignadas directamente a ellos).
 */
export function canUserViewTask(task: CRMTask, params: TaskVisibilityParams): boolean {
  if (!task) return false;
  const viewer = resolveTaskViewerContext(params);
  if (viewer.viewerTier === 'none') return false;

  // 1. Administradores ven todas las tareas del sistema
  if (viewer.viewerTier === 'admin') return true;

  const classified = classifyTaskVisibility(task, params);

  // 2. Tareas de Administradores: ESTRICTAMENTE SOLO ADMINISTRADORES (sin excepciones ni bypass de Casa Central)
  if (classified.tier === 'admin_only') {
    return false;
  }

  // 3. Tareas de Encargados: ESTRICTAMENTE SOLO ADMINISTRADORES Y ENCARGADOS
  if (classified.tier === 'encargado_and_admin') {
    return viewer.viewerTier === 'encargado';
  }

  // Verificar si está asignada directamente a esta persona (solo aplica a cuentas personales)
  const isDirectlyAssignedToMe =
    viewer.viewerTier === 'personal' &&
    ((viewer.viewerEmail &&
      ((task.assignedToEmail || '').toLowerCase().trim() === viewer.viewerEmail ||
        (task.createdByEmail || '').toLowerCase().trim() === viewer.viewerEmail)) ||
      viewer.viewerNames.some((myName) => classified.assigneeNamesNormalized.includes(myName)));

  // 4. Tareas Individuales de Colaboradores:
  //    Solo las ve el colaborador asignado, la sucursal (`Suc.`) a la que pertenece, y de ahí para arriba
  //    (Casa Central PC -> Encargados -> Administradores). Nunca otros compañeros personales.
  if (classified.tier === 'personal_individual') {
    if (viewer.viewerTier === 'encargado') {
      return true;
    }
    if (viewer.viewerTier === 'branch_pc') {
      if (viewer.viewerIsHeadquarters) return true;
      if (!viewer.viewerBranch) return false;
      return classified.branchTargets.some((targetBr) =>
        branchMatches(targetBr, viewer.viewerBranch)
      );
    }
    // Cuenta personal regular: SOLO si es una de sus propias tareas individuales
    return isDirectlyAssignedToMe;
  }

  // 5. Tareas operativas / de sucursales:
  //    - Encargados ven todas las sucursales
  if (viewer.viewerTier === 'encargado') {
    return true;
  }

  //    - Casa Central (Suc. o cuenta asociada a Casa Central) ve todas las sucursales operativas
  if (viewer.viewerIsHeadquarters) {
    return true;
  }

  if (viewer.isOwnOnlyScope) {
    return isDirectlyAssignedToMe;
  }

  if (isDirectlyAssignedToMe) {
    return true;
  }

  //    - Cuentas de Sucursal (`Suc.`) y Cuentas Personales: SOLO tareas de su sucursal asociada
  if (!viewer.viewerBranch) {
    return classified.isAllBranchesOperational;
  }

  if (classified.isAllBranchesOperational) {
    return true;
  }

  return classified.branchTargets.some((targetBr) => branchMatches(targetBr, viewer.viewerBranch));
}

export function filterVisibleTasksForUser(
  tasks: CRMTask[],
  params: TaskVisibilityParams
): CRMTask[] {
  if (!Array.isArray(tasks) || tasks.length === 0) return [];
  const viewer = resolveTaskViewerContext(params);
  if (viewer.viewerTier === 'none') return [];
  if (viewer.viewerTier === 'admin') return tasks;
  return tasks.filter((task) => canUserViewTask(task, params));
}

export function getTaskVisibilityBadge(
  task: Pick<CRMTask, 'assignedTo' | 'assignedToList' | 'assignedToEmail' | 'createdBy' | 'createdByEmail' | 'branch' | 'targetBranches' | 'taskScope'>,
  params: Omit<TaskVisibilityParams, 'userSession' | 'assignedBranch' | 'assignedSellerName' | 'crmScope'> = {}
): {
  tier: TaskVisibilityTier;
  label: string;
  description: string;
} {
  const classified = classifyTaskVisibility(task as CRMTask, params);
  if (classified.tier === 'admin_only') {
    return {
      tier: 'admin_only',
      label: 'Solo Administradores',
      description: 'Visible únicamente para cuentas de Administrador.',
    };
  }
  if (classified.tier === 'encargado_and_admin') {
    return {
      tier: 'encargado_and_admin',
      label: 'Admin y Encargados',
      description: 'Visible únicamente para Administradores y Encargados.',
    };
  }
  if (classified.tier === 'personal_individual') {
    const branchText =
      classified.branchTargets.length > 0 ? classified.branchTargets.join(', ') : '';
    return {
      tier: 'personal_individual',
      label: branchText ? `Individual · ${branchText}` : 'Individual (Solo asignado)',
      description:
        'Visible únicamente para el colaborador asignado, su sucursal, Casa Central, Encargados y Administradores.',
    };
  }
  const branchText =
    classified.isAllBranchesOperational
      ? 'Todas las sucursales'
      : classified.branchTargets.length > 0
      ? classified.branchTargets.join(', ')
      : task.branch || 'Sucursal';
  return {
    tier: 'branch_operational',
    label: `Sucursal · ${branchText}`,
    description:
      'Visible para Administradores, Encargados, Casa Central y las cuentas asociadas a esa sucursal.',
  };
}

/**
 * Filtra las opciones del selector "Filtrar por responsable" para no mostrar
 * roles superiores a los que el usuario actual tiene permiso de ver.
 */
export function filterAssigneeOptionsForViewer(params: {
  staffAccounts: RealStaffAccountOption[];
  configuredBranchNames: string[];
  viewerContext: TaskViewerContext;
}): {
  staffOptions: RealStaffAccountOption[];
  branchOptions: string[];
} {
  const { staffAccounts, configuredBranchNames, viewerContext } = params;

  const staffOptions = (staffAccounts || []).filter((acc) => {
    if (viewerContext.viewerTier === 'admin') return true;
    if (acc.roleLabel === 'Administrador') return false;
    if (viewerContext.viewerTier === 'encargado') return true;
    if (acc.roleLabel === 'Encargado') return false;
    if (viewerContext.viewerIsHeadquarters) return true;
    if (!viewerContext.viewerBranch) return true;
    if (!acc.branch || isAllBranchesToken(acc.branch)) return true;
    return branchMatches(acc.branch, viewerContext.viewerBranch);
  });

  const branchOptions = (configuredBranchNames || []).filter((br) => {
    if (viewerContext.canViewAllBranches) return true;
    if (!viewerContext.viewerBranch) return false;
    return branchMatches(br, viewerContext.viewerBranch);
  });

  return { staffOptions, branchOptions };
}
