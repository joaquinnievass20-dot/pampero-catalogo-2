import { RegisteredUser } from '../types';

export const MASTER_ADMIN_EMAIL = 'joaquinnievass20@gmail.com';
export const MASTER_ADMIN_PASSWORD = 'Jn05022000';
export const MASTER_ADMIN_ROLE = 'admin' as const;

export const MASTER_ADMIN_USER: RegisteredUser = {
  id: 'admin-master',
  type: 'admin',
  role: 'admin',
  name: 'Joaquín Nievas',
  repName: 'Administración Pampero Gran Mendoza',
  email: 'joaquinnievass20@gmail.com',
  phone: '2614980000',
  cuitOrDni: '30-11223344-9',
  address: 'Av. San Martín 1234',
  city: 'Gran Mendoza',
  createdAt: '2026-01-01',
  status: 'active',
  pricingTier: 'Corporativo / Mayorista',
  notes: 'Cuenta administradora maestra del sistema Pampero Gran Mendoza.',
};

const stripStoredPasswords = (u: RegisteredUser): RegisteredUser => {
  const { password: _pw, initialPassword: _ipw, ...safe } = u as RegisteredUser & {
    password?: string;
    initialPassword?: string;
  };
  return safe;
};

/**
 * Ensures the Master Admin profile is registered without storing plaintext credentials in localStorage.
 */
export function ensureMasterAdminInitialized(): RegisteredUser[] {
  // 1. Clean legacy plaintext passwords from pampero_admin_credentials
  try {
    const credsStr = localStorage.getItem('pampero_admin_credentials');
    let creds: any = {};
    if (credsStr) {
      try {
        creds = JSON.parse(credsStr);
      } catch {
        creds = {};
      }
    }

    const legacyEmail = String(creds?.email || '').toLowerCase().trim();
    const cleanEmail =
      !legacyEmail || legacyEmail === 'admin@pampero.com' || legacyEmail === 'admin@pampero.com.ar'
        ? MASTER_ADMIN_EMAIL
        : creds.email;

    if (!credsStr || creds.password || legacyEmail !== cleanEmail.toLowerCase()) {
      localStorage.setItem(
        'pampero_admin_credentials',
        JSON.stringify({
          email: cleanEmail,
          role: MASTER_ADMIN_ROLE,
          updatedAt: new Date().toISOString(),
        })
      );
    }
  } catch (e) {
    console.warn('[AUTH INIT] Could not update pampero_admin_credentials:', e);
  }

  // 2. Ensure pampero_registered_users contains the Master Admin (without passwords)
  let users: RegisteredUser[] = [];
  try {
    const stored = localStorage.getItem('pampero_registered_users');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        users = parsed;
      }
    }
  } catch {
    users = [];
  }

  // Filter out any legacy admin@pampero.com entries
  users = users
    .filter(
      (u) =>
        u.email?.toLowerCase().trim() !== 'admin@pampero.com' &&
        u.email?.toLowerCase().trim() !== 'admin@pampero.com.ar'
    )
    .map(stripStoredPasswords);

  // Check if joaquinnievass20@gmail.com exists
  const hasMasterAdmin = users.some(
    (u) => u.email?.toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase()
  );

  if (!hasMasterAdmin) {
    users = [MASTER_ADMIN_USER, ...users];
  } else {
    users = users.map((u) => {
      if (u.email?.toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase()) {
        return {
          ...u,
          name: 'Joaquín Nievas',
          type: 'admin',
          role: 'admin',
          status: 'active',
        };
      }
      return u;
    });
  }

  try {
    localStorage.setItem('pampero_registered_users', JSON.stringify(users));
  } catch {}

  return users;
}
