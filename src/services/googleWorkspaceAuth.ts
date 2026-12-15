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

export const disconnectGoogleWorkspace = async (): Promise<void> => {
  cachedAccessToken = null;
  try {
    const auth = getWorkspaceAuth();
    await auth.signOut();
  } catch (err) {
    console.warn('[GOOGLE WORKSPACE] Sign out warning:', err);
  }
};
