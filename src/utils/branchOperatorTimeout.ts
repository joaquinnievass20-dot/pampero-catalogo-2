export const BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY = 'pampero_branch_operator_timeout_sec';
export const OPERATOR_TIMEOUT_CHANGED_EVENT = 'pampero-operator-timeout-changed';

export const DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS = 30;
export const MIN_OPERATOR_IDLE_TIMEOUT_SECONDS = 10;
export const MAX_OPERATOR_IDLE_TIMEOUT_SECONDS = 600;

export const OPERATOR_IDLE_TIMEOUT_PRESETS: ReadonlyArray<{ seconds: number; label: string }> = [
  { seconds: 15, label: '15 seg' },
  { seconds: 30, label: '30 seg' },
  { seconds: 45, label: '45 seg' },
  { seconds: 60, label: '1 min' },
  { seconds: 90, label: '1 min 30' },
  { seconds: 120, label: '2 min' },
  { seconds: 300, label: '5 min' },
];

export function clampOperatorIdleTimeoutSeconds(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
  if (!Number.isFinite(num) || num <= 0) {
    return DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS;
  }
  const rounded = Math.round(num);
  if (rounded < MIN_OPERATOR_IDLE_TIMEOUT_SECONDS) return MIN_OPERATOR_IDLE_TIMEOUT_SECONDS;
  if (rounded > MAX_OPERATOR_IDLE_TIMEOUT_SECONDS) return MAX_OPERATOR_IDLE_TIMEOUT_SECONDS;
  return rounded;
}

export function formatOperatorIdleTimeoutLabel(secondsInput: number): string {
  const sec = clampOperatorIdleTimeoutSeconds(secondsInput);
  if (sec < 60) {
    return `${sec} segundos`;
  }
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem === 0) {
    return mins === 1 ? '1 minuto' : `${mins} minutos`;
  }
  return `${mins} min ${rem} seg`;
}

export function formatOperatorIdleTimeoutShort(secondsInput: number): string {
  const sec = clampOperatorIdleTimeoutSeconds(secondsInput);
  if (sec < 60) {
    return `${sec} seg`;
  }
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem === 0) {
    return `${mins} min`;
  }
  return `${mins}m ${rem}s`;
}

export function getOperatorIdleTimeoutSeconds(): number {
  if (typeof window === 'undefined') return DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS;
  try {
    const raw = localStorage.getItem(BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS;
    return clampOperatorIdleTimeoutSeconds(raw);
  } catch {
    return DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS;
  }
}

export function getOperatorIdleTimeoutMs(): number {
  return getOperatorIdleTimeoutSeconds() * 1000;
}

export function setLocalOperatorIdleTimeoutSeconds(seconds: number): number {
  const clean = clampOperatorIdleTimeoutSeconds(seconds);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(BRANCH_OPERATOR_TIMEOUT_STORAGE_KEY, String(clean));
      window.dispatchEvent(new CustomEvent<number>(OPERATOR_TIMEOUT_CHANGED_EVENT, { detail: clean }));
    } catch {
      // ignore storage quota errors
    }
  }
  return clean;
}
