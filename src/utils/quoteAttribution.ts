import { BranchLocation, EmployeeAccount, PriceQuoteRecord, UserSession } from '../types';
import { isBranchOrGenericAccountName } from './teamAccountsRules';
import {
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
}): string[] {
  const { collaborators, employees, userSession, activeOperator, branches = [] } = params;
  const map = new Map<string, string>();

  const pushIfPersonal = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    if (isBranchOrGenericQuoteSeller(clean, employees, branches)) return;
    const key = stripAccents(clean);
    if (!map.has(key)) map.set(key, clean.toUpperCase());
  };

  collaborators.forEach(pushIfPersonal);
  employees.forEach((emp) => {
    if (emp.active === false || emp.isBranchAccount) return;
    pushIfPersonal(emp.name);
    if (emp.sellerName) pushIfPersonal(emp.sellerName);
  });
  if (activeOperator) pushIfPersonal(activeOperator);
  if (userSession?.name) pushIfPersonal(userSession.name);
  if (userSession?.clientData?.fullName) pushIfPersonal(userSession.clientData.fullName);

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
