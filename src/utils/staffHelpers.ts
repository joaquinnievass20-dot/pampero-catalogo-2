import { useEffect, useMemo, useState } from 'react';
import { EmployeeAccount, RegisteredUser, RRHHEmployeeRecord, Seller, UserSession } from '../types';
import {
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  subscribeToRRHHLegajos,
} from '../services/firebase';
import { fixUtf8Encoding } from './encodingUtils';
import {
  collectRealStaffAccounts,
  isBranchOrGenericAccountName,
  RealStaffAccountOption,
} from './teamAccountsRules';
import {
  BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY,
  DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS,
  OPERATOR_TIMEOUT_CHANGED_EVENT,
  getOperatorIdleTimeoutMs,
  getOperatorIdleTimeoutSeconds,
} from './branchOperatorTimeout';

export const ACTIVE_OPERATOR_STORAGE_KEY = 'pampero_active_pc_operator';
export const ACTIVE_OPERATOR_LAST_ACTIVITY_KEY = 'pampero_active_pc_operator_last_active';
export const OPERATOR_IDLE_TIMEOUT_MS = DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS * 1000;
export const OPERATOR_CHANGED_EVENT = 'pampero-operator-changed';
export const OPERATOR_AUTH_REQUEST_EVENT = 'pampero-operator-auth-request';
export const OPERATOR_EXPIRED_EVENT = 'pampero-operator-expired';

export {
  BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY,
  DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS,
  OPERATOR_TIMEOUT_CHANGED_EVENT,
  getOperatorIdleTimeoutMs,
  getOperatorIdleTimeoutSeconds,
};

export interface OperatorAuthRequestDetail {
  preferredCollaborator?: string;
  reason?: string;
  resolve: (verifiedName: string | null) => void;
}

function normalizePersonKey(raw?: string): string {
  return fixUtf8Encoding(String(raw || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isBranchAccountName(name?: string, employees?: EmployeeAccount[]): boolean {
  const clean = fixUtf8Encoding(String(name || '')).trim();
  const norm = normalizePersonKey(clean);
  if (!norm) return false;
  if (norm === 'sin asignar' || norm === 'todas' || norm === 'todos') return false;
  if (norm.includes('administrador') || norm.includes('joaquin')) return false;

  if (Array.isArray(employees)) {
    const matched = employees.find(
      (e) =>
        normalizePersonKey(e.name) === norm ||
        normalizePersonKey(e.sellerName) === norm ||
        normalizePersonKey(e.email) === norm
    );
    if (matched) {
      return Boolean(matched.isBranchAccount);
    }
  }

  return (
    norm.startsWith('suc.') ||
    norm.startsWith('suc ') ||
    norm.startsWith('sucursal') ||
    norm.startsWith('local ') ||
    norm.startsWith('ventas ') ||
    norm.startsWith('operador ') ||
    norm === 'pampero maipu' ||
    norm === 'pampero ciudad de mendoza' ||
    norm === 'pampero lujan de cuyo' ||
    norm.includes('suc. ') ||
    norm.includes('sucursal ') ||
    norm.includes('ventas pampero') ||
    norm.includes('operador ciudad') ||
    norm.includes('operador lujan') ||
    norm.includes('operador maipu')
  );
}

export function isBranchAccountSession(session?: UserSession | null, employees?: EmployeeAccount[]): boolean {
  if (!session) return false;
  if (session.role === 'client' || session.role === 'admin') return false;
  if ((session as { type?: string }).type === 'admin') return false;
  const cleanEmail = (session.email || '').toLowerCase().trim();
  if (cleanEmail.includes('joaquinnievass20')) return false;

  if (Array.isArray(employees) && employees.length > 0) {
    const matched = employees.find(
      (e) =>
        (session.id && e.id === session.id) ||
        (cleanEmail && (e.email || '').toLowerCase().trim() === cleanEmail)
    );
    if (matched && typeof matched.isBranchAccount === 'boolean') {
      return matched.isBranchAccount;
    }
  }

  return Boolean(session.isBranchAccount);
}

export function getActiveOperatorLastActivity(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(ACTIVE_OPERATOR_LAST_ACTIVITY_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function getActivePcOperator(): string {
  if (typeof window === 'undefined') return '';
  try {
    return fixUtf8Encoding(localStorage.getItem(ACTIVE_OPERATOR_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function isActivePcOperatorValid(): boolean {
  const current = getActivePcOperator();
  if (!current) return false;
  const last = getActiveOperatorLastActivity();
  if (!last) return false;
  return Date.now() - last < getOperatorIdleTimeoutMs();
}

export function getRemainingOperatorSeconds(): number {
  const current = getActivePcOperator();
  if (!current) return 0;
  const last = getActiveOperatorLastActivity();
  if (!last) return 0;
  const remainingMs = getOperatorIdleTimeoutMs() - (Date.now() - last);
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export function useBranchOperatorIdleTimeoutSeconds(): number {
  const [seconds, setSeconds] = useState<number>(() => getOperatorIdleTimeoutSeconds());

  useEffect(() => {
    const sync = () => {
      setSeconds(getOperatorIdleTimeoutSeconds());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener(OPERATOR_TIMEOUT_CHANGED_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(OPERATOR_TIMEOUT_CHANGED_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return seconds;
}

export function touchActivePcOperatorActivity(): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getActivePcOperator();
    if (!current) return;
    localStorage.setItem(ACTIVE_OPERATOR_LAST_ACTIVITY_KEY, String(Date.now()));
  } catch {}
}

export function setActivePcOperator(name: string): void {
  if (typeof window === 'undefined') return;
  const clean = fixUtf8Encoding(String(name || '')).trim();
  try {
    if (clean) {
      localStorage.setItem(ACTIVE_OPERATOR_STORAGE_KEY, clean);
      localStorage.setItem(ACTIVE_OPERATOR_LAST_ACTIVITY_KEY, String(Date.now()));
    } else {
      localStorage.removeItem(ACTIVE_OPERATOR_STORAGE_KEY);
      localStorage.removeItem(ACTIVE_OPERATOR_LAST_ACTIVITY_KEY);
    }
    window.dispatchEvent(new CustomEvent(OPERATOR_CHANGED_EVENT, { detail: clean }));
  } catch {}
}

export function requestBranchOperatorUnlock(options?: {
  preferredCollaborator?: string;
  reason?: string;
}): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const safeResolve = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const detail: OperatorAuthRequestDetail = {
      preferredCollaborator: options?.preferredCollaborator,
      reason: options?.reason,
      resolve: safeResolve,
    };
    window.dispatchEvent(new CustomEvent<OperatorAuthRequestDetail>(OPERATOR_AUTH_REQUEST_EVENT, { detail }));
  });
}

export async function ensureBranchOperatorSession(
  session?: UserSession | null,
  employees?: EmployeeAccount[],
  reason?: string
): Promise<{ ok: boolean; operatorName: string }> {
  const staffList = Array.isArray(employees) && employees.length > 0 ? employees : getStoredEmployeesSnapshot();
  if (!isBranchAccountSession(session, staffList)) {
    return { ok: true, operatorName: '' };
  }

  if (isActivePcOperatorValid()) {
    touchActivePcOperatorActivity();
    return { ok: true, operatorName: getActivePcOperator() };
  }

  if (getActivePcOperator()) {
    setActivePcOperator('');
  }

  const verified = await requestBranchOperatorUnlock({
    reason: reason || 'Ingresá tu contraseña de colaborador para registrar este movimiento en la cuenta de sucursal.',
  });

  if (verified) {
    return { ok: true, operatorName: verified };
  }
  return { ok: false, operatorName: '' };
}

export function getStoredEmployeesSnapshot(): EmployeeAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('pampero_employees');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getStoredLegajosSnapshot(): RRHHEmployeeRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('pampero_rrhh_records');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getStoredRegisteredUsersSnapshot(): RegisteredUser[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('pampero_registered_users');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function collectIndividualCollaborators(
  employees: EmployeeAccount[] = [],
  legajos: RRHHEmployeeRecord[] = [],
  _sellers: Seller[] = [],
  registeredUsers: RegisteredUser[] = []
): string[] {
  const realAccounts = collectRealStaffAccounts(employees, registeredUsers);
  if (realAccounts.length > 0) {
    return realAccounts.map((a) => a.name);
  }

  const byNorm = new Map<string, string>();
  const addCandidate = (raw?: string) => {
    const clean = fixUtf8Encoding(String(raw || '')).trim();
    if (!clean) return;
    if (isBranchAccountName(clean, employees) || isBranchOrGenericAccountName(clean, employees)) return;
    const norm = normalizePersonKey(clean);
    if (!norm || norm === 'sin asignar' || norm === 'todas' || norm === 'todos') return;
    if (!byNorm.has(norm)) {
      byNorm.set(norm, clean);
    }
  };

  legajos.forEach((l) => addCandidate(l.fullName || l.name));
  employees.forEach((e) => {
    if (e.active === false) return;
    if (e.isBranchAccount) return;
    addCandidate(e.name);
  });

  return Array.from(byNorm.values()).sort((a, b) =>
    a.localeCompare(b, 'es', { sensitivity: 'base' })
  );
}

/**
 * Suscripción en tiempo real a las cuentas personales activas (Administradores, Encargados y Empleados)
 * unificadas desde Firestore ('empleados' y 'usuarios_registrados').
 */
export function useRealStaffAccounts(): {
  staffAccounts: RealStaffAccountOption[];
  employees: EmployeeAccount[];
  registeredUsers: RegisteredUser[];
} {
  const [employees, setEmployees] = useState<EmployeeAccount[]>(getStoredEmployeesSnapshot);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>(
    getStoredRegisteredUsersSnapshot
  );

  useEffect(() => {
    const unsubEmp = subscribeToFirestoreEmployees((list) => {
      if (Array.isArray(list)) {
        setEmployees(list);
      }
    });
    const unsubUsers = subscribeToFirestoreUsers((list) => {
      if (Array.isArray(list)) {
        setRegisteredUsers(list);
      }
    });
    return () => {
      unsubEmp();
      unsubUsers();
    };
  }, []);

  const staffAccounts = useMemo(
    () => collectRealStaffAccounts(employees, registeredUsers),
    [employees, registeredUsers]
  );

  return { staffAccounts, employees, registeredUsers };
}

export function useIndividualCollaborators(options?: { trackCountdown?: boolean }) {
  const trackCountdown = Boolean(options?.trackCountdown);
  const [employees, setEmployees] = useState<EmployeeAccount[]>(getStoredEmployeesSnapshot);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>(
    getStoredRegisteredUsersSnapshot
  );
  const [legajos, setLegajos] = useState<RRHHEmployeeRecord[]>(getStoredLegajosSnapshot);
  const [activeOperator, setOperatorState] = useState<string>(() =>
    isActivePcOperatorValid() ? getActivePcOperator() : ''
  );
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    trackCountdown ? getRemainingOperatorSeconds() : 0
  );

  useEffect(() => {
    const unsubEmp = subscribeToFirestoreEmployees((list) => {
      if (Array.isArray(list)) {
        setEmployees(list);
      }
    });
    const unsubUsers = subscribeToFirestoreUsers((list) => {
      if (Array.isArray(list)) {
        setRegisteredUsers(list);
      }
    });
    const unsubLeg = subscribeToRRHHLegajos((list) => {
      if (Array.isArray(list)) {
        setLegajos(list);
      }
    });

    const syncOperatorState = () => {
      const valid = isActivePcOperatorValid();
      const nextOp = valid ? getActivePcOperator() : '';
      setOperatorState((prev) => (prev === nextOp ? prev : nextOp));
      if (trackCountdown) {
        const nextRem = valid ? getRemainingOperatorSeconds() : 0;
        setRemainingSeconds((prev) => (prev === nextRem ? prev : nextRem));
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === ACTIVE_OPERATOR_STORAGE_KEY ||
        e.key === ACTIVE_OPERATOR_LAST_ACTIVITY_KEY ||
        e.key === BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY
      ) {
        syncOperatorState();
      }
    };

    window.addEventListener(OPERATOR_CHANGED_EVENT, syncOperatorState);
    window.addEventListener(OPERATOR_EXPIRED_EVENT, syncOperatorState);
    window.addEventListener(OPERATOR_TIMEOUT_CHANGED_EVENT, syncOperatorState);
    window.addEventListener('storage', onStorage);

    return () => {
      unsubEmp();
      unsubUsers();
      unsubLeg();
      window.removeEventListener(OPERATOR_CHANGED_EVENT, syncOperatorState);
      window.removeEventListener(OPERATOR_EXPIRED_EVENT, syncOperatorState);
      window.removeEventListener(OPERATOR_TIMEOUT_CHANGED_EVENT, syncOperatorState);
      window.removeEventListener('storage', onStorage);
    };
  }, [trackCountdown]);

  // Solo iniciar el intervalo de 1 segundo en los componentes que muestran el reloj regresivo
  // y únicamente mientras exista un colaborador desbloqueado activo.
  useEffect(() => {
    if (!trackCountdown || !activeOperator) {
      setRemainingSeconds((prev) => (prev === 0 ? prev : 0));
      return;
    }

    const updateTick = () => {
      const current = getActivePcOperator();
      if (!current) {
        setRemainingSeconds((prev) => (prev === 0 ? prev : 0));
        setOperatorState((prev) => (prev === '' ? prev : ''));
        return;
      }
      const rem = getRemainingOperatorSeconds();
      setRemainingSeconds((prev) => (prev === rem ? prev : rem));
      if (rem <= 0) {
        setOperatorState((prev) => (prev === '' ? prev : ''));
      }
    };

    updateTick();
    const ticker = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(ticker);
  }, [trackCountdown, activeOperator]);

  const staffAccounts = useMemo(
    () => collectRealStaffAccounts(employees, registeredUsers),
    [employees, registeredUsers]
  );

  const collaborators = useMemo(
    () => collectIndividualCollaborators(employees, legajos, [], registeredUsers),
    [employees, legajos, registeredUsers]
  );

  const updateActiveOperator = (name: string) => {
    setActivePcOperator(name);
    const clean = fixUtf8Encoding(String(name || '')).trim();
    setOperatorState(clean);
    if (trackCountdown) {
      setRemainingSeconds(clean ? getOperatorIdleTimeoutSeconds() : 0);
    }
  };

  const lockOperatorNow = () => {
    setActivePcOperator('');
    setOperatorState('');
    setRemainingSeconds(0);
  };

  return {
    collaborators,
    staffAccounts,
    employees,
    registeredUsers,
    legajos,
    activeOperator,
    remainingSeconds,
    isOperatorActive: trackCountdown
      ? Boolean(activeOperator) && remainingSeconds > 0
      : Boolean(activeOperator),
    setActiveOperator: updateActiveOperator,
    lockOperatorNow,
  };
}

/**
 * Resuelve de manera uniforme el nombre real de la cuenta / colaborador activo
 * en todos los módulos (respetando colaborador validado en cuentas de sucursal).
 */
export function resolveActorDisplayName(
  session?: UserSession | null,
  activePcOperator?: string,
  employees?: EmployeeAccount[]
): string {
  const cleanActive = fixUtf8Encoding(String(activePcOperator || '')).trim();
  const staffList = Array.isArray(employees) && employees.length > 0 ? employees : getStoredEmployeesSnapshot();

  if (session && isBranchAccountSession(session, staffList) && cleanActive) {
    return cleanActive;
  }

  if (!session) {
    return cleanActive || 'Colaborador';
  }

  const cleanEmail = String(session.email || '').toLowerCase().trim();
  if (session.role === 'employee' && staffList.length > 0) {
    const matched = staffList.find(
      (e) =>
        (session.id && e.id === session.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    );
    if (matched) {
      const empName = fixUtf8Encoding(String(matched.name || matched.sellerName || '')).trim();
      if (empName && !matched.isBranchAccount) {
        return empName;
      }
    }
  }

  const rawDirect = fixUtf8Encoding(
    String(
      session.clientData?.fullName ||
        session.name ||
        session.sellerName ||
        ''
    )
  ).trim();
  const direct = rawDirect.replace(/^Administrador Maestro\s+/i, '').trim();

  if (cleanEmail === 'joaquinnievass20@gmail.com') {
    return direct && !/^administrador maestro$/i.test(direct) ? direct : 'Joaquín Nievas';
  }

  if (direct && !/^administrador maestro$/i.test(direct)) return direct;

  if (session.role === 'admin') {
    return 'Joaquín Nievas';
  }

  const fromEmail = cleanEmail ? cleanEmail.split('@')[0] : '';
  return fixUtf8Encoding(fromEmail || 'Colaborador');
}

