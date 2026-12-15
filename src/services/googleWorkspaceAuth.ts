import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  Auth,
} from 'firebase/auth';
import workspaceFirebaseConfig from '../../firebase-applet-config.json';

export const DEFAULT_BACKUP_DRIVE_EMAIL = 'datos.pamperogranmendoza@gmail.com';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

const WORKSPACE_APP_NAME = 'google-workspace-oauth';

let workspaceApp: FirebaseApp | null = null;
let workspaceAuth: Auth | null = null;
let isSigningIn = false;
// Access token is cached strictly in memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

function getWorkspaceAuth(): Auth {
  if (workspaceAuth) return workspaceAuth;
  const existing = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
  workspaceApp = existing || initializeApp(workspaceFirebaseConfig, WORKSPACE_APP_NAME);
  workspaceAuth = getAuth(workspaceApp);
  return workspaceAuth;
}

function buildProvider(loginHintEmail?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  GOOGLE_WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({
    prompt: 'select_account',
    ...(loginHintEmail ? { login_hint: loginHintEmail.trim() } : {}),
  });
  return provider;
}

export const initGoogleWorkspaceAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthSignedOut?: (signedInUserWithoutToken?: User | null) => void
) => {
  const auth = getWorkspaceAuth();
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthSignedOut?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthSignedOut?.(null);
    }
  });
};

export const signInGoogleWorkspace = async (
  loginHintEmail: string = DEFAULT_BACKUP_DRIVE_EMAIL
): Promise<{ user: User; accessToken: string }> => {
  const auth = getWorkspaceAuth();
  const provider = buildProvider(loginHintEmail);
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No se obtuvo el permiso de acceso de Google Drive y Google Sheets.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleWorkspaceAccessToken = (): string | null => cachedAccessToken;

export const clearGoogleWorkspaceToken = (): void => {
  cachedAccessToken = null;
};

export const GOOGLE_WORKSPACE_PROJECT_ID = workspaceFirebaseConfig.projectId;

export interface ParsedGoogleWorkspaceAuthError {
  code: string;
  title: string;
  detail: string;
  actionUrl?: string;
  actionLabel?: string;
  copyValue?: string;
  copyLabel?: string;
}

export function parseGoogleWorkspaceAuthError(
  err: any,
  currentHostname?: string
): ParsedGoogleWorkspaceAuthError {
  const code = String(err?.code || '').trim();
  const message = String(err?.message || '').trim();
  const combined = `${code} ${message}`.toLowerCase();
  const host =
    currentHostname ||
    (typeof window !== 'undefined' ? window.location.hostname : '');
  const projectId = GOOGLE_WORKSPACE_PROJECT_ID;

  if (combined.includes('unauthorized-domain')) {
    return {
      code: code || 'auth/unauthorized-domain',
      title: `Este dominio (${host || 'actual'}) todavía no está autorizado en Google/Firebase`,
      detail: `Agregá "${host || 'tu dominio'}" en Firebase Console → Proyecto "${projectId}" → Authentication → Settings → Authorized domains, y luego volvé a intentar.`,
      actionUrl: `https://console.firebase.google.com/project/${projectId}/authentication/settings`,
      actionLabel: 'Abrir Dominios Autorizados en Firebase',
      copyValue: host || undefined,
      copyLabel: host ? `Copiar "${host}"` : undefined,
    };
  }

  if (combined.includes('popup-blocked')) {
    return {
      code: code || 'auth/popup-blocked',
      title: 'El navegador bloqueó la ventana emergente de Google',
      detail:
        'Habilitá las ventanas emergentes (pop-ups) en el ícono de la barra de direcciones para este sitio y volvé a tocar "Conectar con Google Drive".',
    };
  }

  if (
    combined.includes('popup-closed-by-user') ||
    combined.includes('cancelled-popup-request')
  ) {
    return {
      code: code || 'auth/popup-closed-by-user',
      title: 'La ventana de inicio de sesión se cerró antes de terminar',
      detail: `Si Google te mostró "Acceso bloqueado" o "App en prueba", sumá ${DEFAULT_BACKUP_DRIVE_EMAIL} en Google Cloud → Público / Usuarios de prueba del proyecto "${projectId}".`,
      actionUrl: `https://console.cloud.google.com/auth/audience?project=${projectId}`,
      actionLabel: 'Abrir Usuarios de Prueba en Google Cloud',
    };
  }

  if (combined.includes('operation-not-allowed')) {
    return {
      code: code || 'auth/operation-not-allowed',
      title: 'El proveedor Google está deshabilitado en Firebase',
      detail: `Activá "Google" dentro de Firebase Console → Proyecto "${projectId}" → Authentication → Sign-in method.`,
      actionUrl: `https://console.firebase.google.com/project/${projectId}/authentication/providers`,
      actionLabel: 'Abrir Proveedores en Firebase',
    };
  }

  return {
    code: code || 'auth/unknown',
    title: 'No se pudo completar el inicio de sesión con Google',
    detail: message
      ? `Detalle técnico (${code || 'error'}): ${message}`
      : 'Verificá que las ventanas emergentes estén permitidas y que el dominio esté autorizado en Firebase.',
  };
}

export const disconnectGoogleWorkspace = async (): Promise<void> => {
  cachedAccessToken = null;
  try {
    const auth = getWorkspaceAuth();
    await auth.signOut();
  } catch (err) {
    console.warn('[GOOGLE WORKSPACE] Sign out warning:', err);
  }
};
