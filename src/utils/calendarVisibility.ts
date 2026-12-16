import {
  BranchLocation,
  CRMCalendarEvent,
  CRMOrder,
  EmployeeAccount,
  LeadVisit,
  RegisteredUser,
  UserSession,
} from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import { shouldGrantHeadquartersCrmScope } from './headquartersHelpers';
import { branchMatches, getConfiguredBranchList, resolveConfiguredBranchName } from './rrhhBranches';
import { resolveTaskViewerContext } from './taskVisibility';

export interface CalendarAccessScope {
  canViewAllBranches: boolean;
  isAdmin: boolean;
  isEncargado: boolean;
  isHeadquarters: boolean;
  isBranchPC: boolean;
  isOwnOnly: boolean;
  lockedBranch: string;
  allowedBranchOptions: string[];
  viewerEmail: string;
  viewerNames: string[];
}

export interface ResolveCalendarAccessParams {
  userSession?: UserSession | null;
  assignedBranch?: string;
  assignedSellerName?: string;
  activeStaffUser?: string;
  crmScope?: 'all' | 'branch_only' | 'own_only';
  isHeadquartersUser?: boolean;
  employees?: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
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

/**
 * Resuelve el alcance exacto de sucursales para el Calendario de Gestión,
 * respetando exactamente la misma regla que el resto de Gestión:
 * - Administradores: ven todos los locales.
 * - Encargados Generales (`sellerRole === 'encargado'`): ven todos los locales.
 * - Casa Central (por defecto Ciudad de Mendoza, o la sucursal con `isPrimary === true`): ve todos los locales.
 * - Maipú, Luján y cualquier otro local NO Casa Central (cuentas de sucursal, encargados de local `local` o cuentas personales):
 *   QUEDAN BLOQUEADOS EXCLUSIVAMENTE a su propia sucursal (nunca ven los demás locales ni "Todos los locales").
 */
export function resolveCalendarAccessScope(
  params: ResolveCalendarAccessParams
): CalendarAccessScope {
  const {
    userSession,
    assignedBranch,
    assignedSellerName,
    activeStaffUser,
    crmScope,
    isHeadquartersUser,
    employees = [],
    registeredUsers = [],
    branches,
    configuredBranchNames,
  } = params;

  const configuredList = getConfiguredBranchList(branches);
  const allBranchNames =
    Array.isArray(configuredBranchNames) && configuredBranchNames.length > 0
      ? configuredBranchNames
      : configuredList.map((b) => b.name);

  if (!userSession) {
    return {
      canViewAllBranches: false,
      isAdmin: false,
      isEncargado: false,
      isHeadquarters: false,
      isBranchPC: false,
      isOwnOnly: false,
      lockedBranch: '',
      allowedBranchOptions: [],
      viewerEmail: '',
      viewerNames: [],
    };
  }

  const viewerCtx = resolveTaskViewerContext({
    userSession,
    assignedBranch,
    assignedSellerName: assignedSellerName || activeStaffUser,
    crmScope,
    employees,
    registeredUsers,
    branches: configuredList,
    configuredBranchNames: allBranchNames,
  });

  const cleanEmail = viewerCtx.viewerEmail;
  const matchedEmp =
    employees.find(
      (e) =>
        (userSession.id && e.id === userSession.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    ) || null;

  const isAdmin = viewerCtx.viewerTier === 'admin';
  const isEncargado = viewerCtx.viewerTier === 'encargado';
  const isBranchPC = viewerCtx.viewerTier === 'branch_pc';

  const resolvedBranchRaw = viewerCtx.viewerBranch
    ? resolveConfiguredBranchName(viewerCtx.viewerBranch, configuredList, false)
    : '';
  const lockedBranch =
    resolvedBranchRaw && !isAllBranchesToken(resolvedBranchRaw) ? resolvedBranchRaw : '';

  const isHeadquarters =
    !isAdmin &&
    (Boolean(isHeadquartersUser) ||
      viewerCtx.viewerIsHeadquarters ||
      shouldGrantHeadquartersCrmScope({
        userSession,
        employeeRecord: matchedEmp,
        assignedBranch: lockedBranch,
        branches: configuredList,
      }));

  // Solo permite acceso global a otros locales si es Admin, Encargado General, Casa Central,
  // o un usuario personal SIN sucursal concreta asignada que tenga explícitamente crmScope === 'all'.
  // Nunca otorga acceso global a cuentas de sucursal (`Suc. Maipú`, `Suc. Luján`) ni a usuarios de locales NO Casa Central.
  const hasExplicitGlobalScope =
    !isBranchPC &&
    !lockedBranch &&
    (userSession.crmScope === 'all' ||
      matchedEmp?.crmScope === 'all' ||
      crmScope === 'all');

  const canViewAllBranches =
    isAdmin || isEncargado || isHeadquarters || hasExplicitGlobalScope;

  const isOwnOnly =
    !canViewAllBranches &&
    !isBranchPC &&
    (crmScope === 'own_only' ||
      userSession.crmScope === 'own_only' ||
      matchedEmp?.crmScope === 'own_only');

  const GENERIC_TOKENS = new Set([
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
  const viewerNamesSet = new Set<string>(
    viewerCtx.viewerNames.filter((nm) => nm && !GENERIC_TOKENS.has(nm))
  );
  if (activeStaffUser) {
    const n = norm(activeStaffUser);
    if (n && !GENERIC_TOKENS.has(n)) viewerNamesSet.add(n);
  }
  if (assignedSellerName) {
    const n = norm(assignedSellerName);
    if (n && !GENERIC_TOKENS.has(n)) viewerNamesSet.add(n);
  }

  const allowedBranchOptions = canViewAllBranches
    ? allBranchNames
    : lockedBranch
    ? [lockedBranch]
    : [];

  return {
    canViewAllBranches,
    isAdmin,
    isEncargado,
    isHeadquarters,
    isBranchPC,
    isOwnOnly,
    lockedBranch,
    allowedBranchOptions,
    viewerEmail: cleanEmail,
    viewerNames: Array.from(viewerNamesSet),
  };
}

function matchesSellerIdentity(
  sellerRaw: string | undefined,
  secondaryRaw: string | undefined,
  scope: CalendarAccessScope
): boolean {
  const s1 = norm(sellerRaw);
  const s2 = norm(secondaryRaw);
  return scope.viewerNames.some((nm) => (s1 && s1 === nm) || (s2 && s2 === nm));
}

export function canViewCalendarVisit(visit: LeadVisit, scope: CalendarAccessScope): boolean {
  if (!visit) return false;
  if (scope.canViewAllBranches) return true;
  if (scope.lockedBranch) {
    if (!visit.branch || !branchMatches(visit.branch, scope.lockedBranch)) {
      return false;
    }
  }
  if (scope.isOwnOnly) {
    return matchesSellerIdentity(visit.seller, visit.secondaryCollaborator, scope);
  }
  return true;
}

export function canViewCalendarOrder(order: CRMOrder, scope: CalendarAccessScope): boolean {
  if (!order) return false;
  if (scope.canViewAllBranches) return true;
  if (scope.lockedBranch) {
    if (!order.branch || !branchMatches(order.branch, scope.lockedBranch)) {
      return false;
    }
  }
  if (scope.isOwnOnly) {
    return matchesSellerIdentity(order.seller, order.secondaryCollaborator, scope);
  }
  return true;
}

export function canViewCalendarCustomEvent(
  ev: CRMCalendarEvent,
  scope: CalendarAccessScope
): boolean {
  if (!ev) return false;
  if (scope.isAdmin) return true;

  const evBranch = fixUtf8Encoding(String(ev.branch || '')).trim();
  const evBranchIsAll = isAllBranchesToken(evBranch);

  // Para locales NO Casa Central, bloquear siempre cualquier evento perteneciente a otro local concreto
  if (!scope.canViewAllBranches && !evBranchIsAll) {
    if (!scope.lockedBranch || !branchMatches(evBranch, scope.lockedBranch)) {
      return false;
    }
  }

  const creatorName = norm(ev.createdBy);
  const creatorEmail = String(ev.createdByEmail || '').toLowerCase().trim();
  const isCreator =
    (Boolean(creatorEmail) && creatorEmail === scope.viewerEmail) ||
    (Boolean(creatorName) && scope.viewerNames.includes(creatorName));

  if (isCreator) return true;

  if (ev.visibilityType === 'custom') {
    const allowedList = Array.isArray(ev.visibleToUsers) ? ev.visibleToUsers : [];
    return allowedList.some((u) => {
      const nu = norm(u);
      const eu = String(u || '').toLowerCase().trim();
      return (eu && eu === scope.viewerEmail) || (nu && scope.viewerNames.includes(nu));
    });
  }

  if (scope.canViewAllBranches) {
    return true;
  }

  if (ev.visibilityType === 'branch') {
    if (!scope.lockedBranch || !evBranch || evBranchIsAll) return false;
    return branchMatches(evBranch, scope.lockedBranch);
  }

  // visibilityType === 'all' (incluye recordatorios automáticos REM-VIS, REM-ORD, REM-INV y manuales)
  if (evBranchIsAll) {
    const evId = String(ev.id || '');
    if (evId.startsWith('REM-')) {
      return false;
    }
    return true;
  }

  if (!scope.lockedBranch) return false;
  return branchMatches(evBranch, scope.lockedBranch);
}

export function matchesCalendarBranchFilter(
  entry: {
    source: 'task' | 'visit' | 'order' | 'custom' | 'holiday';
    branch?: string;
    targetBranches?: string[];
  },
  selectedBranchFilter: string,
  scope: CalendarAccessScope
): boolean {
  const effectiveBranch = scope.canViewAllBranches
    ? selectedBranchFilter
    : scope.lockedBranch || selectedBranchFilter;

  if (!effectiveBranch || effectiveBranch === 'todos') {
    return true;
  }

  const b = fixUtf8Encoding(String(entry.branch || '')).trim();
  const bLow = norm(b);

  if (entry.source === 'holiday') {
    if (bLow === 'nacional' || bLow === 'mendoza') return true;
    return Boolean(b) && branchMatches(b, effectiveBranch);
  }

  if (entry.source === 'task') {
    if (bLow === 'todas') return true;
    if (b && branchMatches(b, effectiveBranch)) return true;
    if (
      Array.isArray(entry.targetBranches) &&
      entry.targetBranches.some((tb) => branchMatches(tb, effectiveBranch))
    ) {
      return true;
    }
    return false;
  }

  if (entry.source === 'custom') {
    if (bLow === 'todas') return true;
    return Boolean(b) && branchMatches(b, effectiveBranch);
  }

  // Visits & Orders must strictly belong to effectiveBranch
  return Boolean(b) && branchMatches(b, effectiveBranch);
}
