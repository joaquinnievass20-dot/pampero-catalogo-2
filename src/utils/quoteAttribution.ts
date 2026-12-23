import { BranchLocation, EmployeeAccount, PriceQuoteRecord, UserSession } from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { isBranchOrGenericAccountName } from './teamAccountsRules';
import {
  branchMatches,
  formatCompactBranchLabel,
  isRotativeBranch,
  normalizeBranchKey,
  resolveConfiguredBranchName,
} from './rrhhBranches';

function stripAccents(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isAllBranchesToken(raw?: string): boolean {
  const n = stripAccents(String(raw || ''));
  return (
    !n ||
    n === 'todas' ||
    n === 'todos' ||
    n === 'all' ||
    n === 'general' ||
    n === 'administracion central' ||
    n === 'gran mendoza' ||
    isRotativeBranch(raw)
  );
}

export interface QuoteBranchScope {
  canViewAllBranches: boolean;
  lockedBranch: string;
}

/**
 * Resuelve el alcance de sucursal estricto para el Cotizador (Historial, Control, selector de Sucursal
 * y opciones de colaboradores / fichas de Gestión):
 * - Cuentas de Sucursal (`isBranchAccount` o genéricas de local) -> SIEMPRE bloqueadas a su local.
 * - Colaboradores con cuenta personal asignada a una sucursal fija (y sin rol Admin/Encargado ni crmScope='all')
 *   -> SIEMPRE bloqueados a su sucursal.
 * - Administradores, Encargados (cuentas personales) y personal rotativo / multi-sucursal -> pueden ver todas.
 */
export function resolveQuoteBranchScope(params: {
  userSession?: UserSession | null;
  employees?: EmployeeAccount[];
  branches?: BranchLocation[];
}): QuoteBranchScope {
  const { userSession, employees = [], branches = [] } = params;
  if (!userSession) {
    return { canViewAllBranches: false, lockedBranch: '' };
  }

  const cleanEmail = String(userSession.email || '').toLowerCase().trim();
  const matchedEmp =
    employees.find(
      (e) =>
        (userSession.id && e.id === userSession.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    ) || null;

  const isMasterAdmin = cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase();
  const isExplicitAdminRole =
    userSession.role === 'admin' ||
    (userSession as { type?: string }).type === 'admin' ||
    isMasterAdmin;

  const isBranchPC =
    !isExplicitAdminRole &&
    (typeof matchedEmp?.isBranchAccount === 'boolean'
      ? matchedEmp.isBranchAccount
      : typeof userSession.isBranchAccount === 'boolean'
        ? userSession.isBranchAccount
        : isBranchOrGenericAccountName(userSession.name || '', employees) ||
          isBranchOrGenericAccountName(userSession.sellerName || '', employees));

  const candidateBranchRaw = [
    userSession.branch,
    matchedEmp?.branch,
    isBranchPC ? matchedEmp?.name || userSession.name || userSession.sellerName || '' : '',
  ]
    .map((b) => String(b || '').trim())
    .find((b) => b && !isAllBranchesToken(b));

  const resolvedLockedBranch = candidateBranchRaw
    ? resolveConfiguredBranchName(candidateBranchRaw, branches, false)
    : '';

  // Una PC compartida de sucursal SIEMPRE queda aislada a su propia sucursal
  if (isBranchPC) {
    return {
      canViewAllBranches: false,
      lockedBranch: resolvedLockedBranch,
    };
  }

  const isPersonalAdminOrEncargado =
    isExplicitAdminRole ||
    userSession.sellerRole === 'admin' ||
    userSession.sellerRole === 'encargado' ||
    matchedEmp?.sellerRole === 'admin' ||
    matchedEmp?.sellerRole === 'encargado';

  if (isPersonalAdminOrEncargado) {
    return { canViewAllBranches: true, lockedBranch: '' };
  }

  const effectiveCrmScope = userSession.crmScope || matchedEmp?.crmScope;
  if (effectiveCrmScope === 'all') {
    return { canViewAllBranches: true, lockedBranch: '' };
  }

  // Si la cuenta personal no tiene una sucursal fija (ej. Rotativo / Todas), puede operar todas
  if (!resolvedLockedBranch) {
    return { canViewAllBranches: true, lockedBranch: '' };
  }

  return {
    canViewAllBranches: false,
    lockedBranch: resolvedLockedBranch,
  };
}

/**
 * Filtra cotizaciones respetando el aislamiento estricto por sucursal.
 */
export function filterQuotesByBranchScope(
  quotes: PriceQuoteRecord[],
  scope: QuoteBranchScope
): PriceQuoteRecord[] {
  if (!Array.isArray(quotes)) return [];
  if (scope.canViewAllBranches) return quotes;
  if (!scope.lockedBranch) return [];
  return quotes.filter(
    (q) => Boolean(q?.branch) && branchMatches(String(q.branch || ''), scope.lockedBranch)
  );
}

export function isBranchOrGenericQuoteSeller(
  rawName: string | undefined,
  employees: EmployeeAccount[] = [],
  branches: BranchLocation[] = []
): boolean {
  const clean = String(rawName || '').trim();
  if (!clean) return true;
  if (isBranchOrGenericAccountName(clean)) return true;

  const norm = stripAccents(clean);
  if (
    norm === 'administracion' ||
    norm === 'admin' ||
    norm === 'general' ||
    norm === 'sin asignar' ||
    norm === 'personal pampero' ||
    norm === 'pampero'
  ) {
    return true;
  }

  // Verificar si coincide con una cuenta marcada como Cuenta Sucursal
  const matchedBranchAcc = employees.find(
    (e) =>
      e.isBranchAccount &&
      (stripAccents(e.name) === norm ||
        stripAccents(e.sellerName || '') === norm ||
        stripAccents(e.email) === norm)
  );
  if (matchedBranchAcc) return true;

  // Verificar si es literalmente el nombre de una sucursal (ej. "Maipú", "Pampero Ciudad de Mendoza")
  const normKey = normalizeBranchKey(clean);
  if (
    normKey &&
    branches.some((b) => {
      const bKey = normalizeBranchKey(b.name);
      return bKey && (bKey === normKey || stripAccents(b.name) === norm);
    })
  ) {
    return true;
  }

  return false;
}

export function parseQuoteCollaboratorList(
  quote: Pick<PriceQuoteRecord, 'quotedByCollaborators' | 'createdBySeller'>,
  employees: EmployeeAccount[] = [],
  branches: BranchLocation[] = []
): string[] {
  const rawList =
    Array.isArray(quote.quotedByCollaborators) && quote.quotedByCollaborators.length > 0
      ? quote.quotedByCollaborators
      : String(quote.createdBySeller || '')
          .split(/\s*(?:\/|,|\+|&|\by\b)\s*/i)
          .map((s) => s.trim())
          .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];

  rawList.forEach((entry) => {
    const clean = String(entry || '').trim();
    if (!clean) return;
    if (isBranchOrGenericQuoteSeller(clean, employees, branches)) return;
    const key = stripAccents(clean);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean.toUpperCase());
  });

  return result;
}

export function formatQuoteCollaboratorsLabel(collaborators: string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  collaborators.forEach((name) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return;
    const key = stripAccents(trimmed);
    if (seen.has(key)) return;
    seen.add(key);
    clean.push(trimmed.toUpperCase());
  });
  return clean.join(' / ');
}

export function buildPersonalQuoteSellerOptions(params: {
  collaborators: string[];
  employees: EmployeeAccount[];
  userSession?: UserSession | null;
  activeOperator?: string;
  branches?: BranchLocation[];
  lockedBranch?: string;
}): string[] {
  const {
    collaborators,
    employees,
    userSession,
    activeOperator,
    branches = [],
    lockedBranch = '',
  } = params;
  const map = new Map<string, string>();
  const hasBranchLock = Boolean(lockedBranch && !isAllBranchesToken(lockedBranch));

  const employeeFitsLockedBranch = (emp: EmployeeAccount): boolean => {
    if (!hasBranchLock) return true;
    const empBranch = String(emp.branch || '').trim();
    if (!empBranch || isAllBranchesToken(empBranch)) return true;
    return branchMatches(empBranch, lockedBranch);
  };

  // Mapa rápido para saber si un nombre de colaborador pertenece a otra sucursal distinta de lockedBranch
  const employeeByNormName = new Map<string, EmployeeAccount>();
  employees.forEach((emp) => {
    if (emp.active === false || emp.isBranchAccount) return;
    const n1 = stripAccents(emp.name);
    if (n1) employeeByNormName.set(n1, emp);
    const n2 = stripAccents(emp.sellerName || '');
    if (n2) employeeByNormName.set(n2, emp);
  });

  const pushIfPersonal = (raw?: string, bypassBranchCheck = false) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    if (isBranchOrGenericQuoteSeller(clean, employees, branches)) return;
    const key = stripAccents(clean);
    if (hasBranchLock && !bypassBranchCheck) {
      const matched = employeeByNormName.get(key);
      if (matched && !employeeFitsLockedBranch(matched)) return;
    }
    if (!map.has(key)) map.set(key, clean.toUpperCase());
  };

  collaborators.forEach((name) => pushIfPersonal(name, false));
  employees.forEach((emp) => {
    if (emp.active === false || emp.isBranchAccount) return;
    if (!employeeFitsLockedBranch(emp)) return;
    pushIfPersonal(emp.name, true);
    if (emp.sellerName) pushIfPersonal(emp.sellerName, true);
  });
  if (activeOperator) pushIfPersonal(activeOperator, true);
  if (userSession?.name) pushIfPersonal(userSession.name, true);
  if (userSession?.clientData?.fullName) pushIfPersonal(userSession.clientData.fullName, true);

  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

export function validateQuoteAttribution(params: {
  branch?: string;
  quotedByCollaborators?: string[];
  createdBySeller?: string;
  employees?: EmployeeAccount[];
  branches?: BranchLocation[];
}): {
  valid: boolean;
  error?: string;
  cleanBranch: string;
  cleanCollaborators: string[];
  createdBySeller: string;
} {
  const {
    branch,
    quotedByCollaborators,
    createdBySeller,
    employees = [],
    branches = [],
  } = params;

  const rawBranch = String(branch || '').trim();
  const branchNorm = stripAccents(rawBranch);
  const validBranch =
    Boolean(rawBranch) &&
    !isRotativeBranch(rawBranch) &&
    branchNorm !== 'todas' &&
    branchNorm !== 'todos';

  const cleanBranch = validBranch
    ? resolveConfiguredBranchName(rawBranch, branches, false)
    : '';

  const cleanCollaborators = parseQuoteCollaboratorList(
    { quotedByCollaborators, createdBySeller: createdBySeller || '' },
    employees,
    branches
  );
  const formattedSeller = formatQuoteCollaboratorsLabel(cleanCollaborators);

  if (!cleanBranch) {
    return {
      valid: false,
      error: 'Seleccioná la Sucursal desde donde se emite la cotización.',
      cleanBranch: '',
      cleanCollaborators,
      createdBySeller: formattedSeller,
    };
  }

  if (cleanCollaborators.length === 0) {
    return {
      valid: false,
      error:
        'Agregá al menos una cuenta personal que cotiza (no se permite guardar solo con la cuenta genérica de la sucursal).',
      cleanBranch,
      cleanCollaborators: [],
      createdBySeller: '',
    };
  }

  return {
    valid: true,
    cleanBranch,
    cleanCollaborators,
    createdBySeller: formattedSeller,
  };
}

export function formatQuoteBranchBadge(branch?: string): string {
  const clean = String(branch || '').trim();
  if (!clean) return '';
  return formatCompactBranchLabel(clean, '');
}
