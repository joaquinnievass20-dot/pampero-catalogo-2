import { BranchLocation, EmployeeAccount, UserSession } from '../types';
import { branchMatches, getConfiguredBranchList, normalizeBranchKey } from './rrhhBranches';

export const DEFAULT_HEADQUARTERS_BRANCH_NAME = 'Pampero Ciudad de Mendoza';

/**
 * Resuelve cuál sucursal actúa como Casa Central.
 * Prioridad:
 * 1) La sucursal explícitamente marcada con `isPrimary === true`.
 * 2) Por defecto, la sucursal de Ciudad de Mendoza ("Pampero Ciudad de Mendoza").
 * 3) Primera sucursal configurada si Ciudad no existiera.
 */
export function resolveHeadquartersBranch(branches?: BranchLocation[]): BranchLocation {
  const list = getConfiguredBranchList(branches);
  const explicit = list.find((b) => Boolean(b.isPrimary));
  if (explicit) return explicit;
  const ciudad = list.find((b) => {
    const key = normalizeBranchKey(b.name || b.zone || '');
    return key === 'ciudad' || key === 'mendoza' || key === 'capital' || key.includes('ciudad');
  });
  return ciudad || list[0];
}

export function resolveHeadquartersBranchName(branches?: BranchLocation[]): string {
  return resolveHeadquartersBranch(branches)?.name || DEFAULT_HEADQUARTERS_BRANCH_NAME;
}

/**
 * Verifica si un nombre de sucursal (o etiqueta de cuenta de sucursal) corresponde a la Casa Central actual.
 */
export function isHeadquartersBranch(
  branchName: string | undefined | null,
  branches?: BranchLocation[]
): boolean {
  const raw = String(branchName || '').trim();
  if (!raw) return false;
  const hq = resolveHeadquartersBranch(branches);
  if (!hq) return false;
  return branchMatches(raw, hq.name) || (hq.zone ? branchMatches(raw, hq.zone) : false);
}

/**
 * Marca una única sucursal como Casa Central (mutuamente excluyente: quita `isPrimary` del resto).
 */
export function setHeadquartersBranch(
  branches: BranchLocation[],
  targetBranchIdOrName: string
): BranchLocation[] {
  const cleanTarget = String(targetBranchIdOrName || '').trim();
  if (!Array.isArray(branches) || branches.length === 0 || !cleanTarget) {
    return branches || [];
  }

  let matched = false;
  const updated = branches.map((b) => {
    const isTarget =
      b.id === cleanTarget ||
      b.name.toLowerCase() === cleanTarget.toLowerCase() ||
      branchMatches(b.name, cleanTarget);
    if (isTarget && !matched) {
      matched = true;
      return { ...b, isPrimary: true };
    }
    return { ...b, isPrimary: false };
  });

  return matched ? updated : branches;
}

/**
 * Determina si una sesión de colaborador/sucursal pertenece a la Casa Central activa
 * y por lo tanto debe recibir acceso global (`all`) a Seguimientos y Visitas del CRM.
 */
export function shouldGrantHeadquartersCrmScope(params: {
  userSession?: UserSession | null;
  employeeRecord?: EmployeeAccount | null;
  assignedBranch?: string;
  branches?: BranchLocation[];
}): boolean {
  const { userSession, employeeRecord, assignedBranch, branches } = params;
  if (!userSession) return false;
  if (userSession.role === 'admin') return true;
  if (userSession.role !== 'employee') return false;

  const candidates = [
    assignedBranch,
    employeeRecord?.branch,
    userSession.branch,
    employeeRecord?.isBranchAccount || userSession.isBranchAccount ? employeeRecord?.name : '',
    employeeRecord?.isBranchAccount || userSession.isBranchAccount ? userSession.name : '',
    employeeRecord?.isBranchAccount || userSession.isBranchAccount ? userSession.email : '',
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    if (isHeadquartersBranch(candidate, branches)) {
      return true;
    }
    // Soporte para nombres tipo "Suc. Ciudad" o emails tipo "ciudad@pampero..."
    const normalized = candidate
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/@.*$/, '')
      .replace(/[._-]+/g, ' ');
    if (isHeadquartersBranch(normalized, branches)) {
      return true;
    }
  }
  return false;
}
