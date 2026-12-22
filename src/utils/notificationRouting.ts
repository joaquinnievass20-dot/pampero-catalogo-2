import {
  EmployeeAccount,
  NotificationRoutingConfig,
  NotificationTypeKey,
  RegisteredUser,
  UserSession,
} from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';
import { DEFAULT_MONITORED_COST_SECTORS } from './pricingFormulaHelpers';
import { isLegacyGhostOperatorAccount } from './teamAccountsRules';

export type NotificationCategoryKey =
  | 'precios_finanzas'
  | 'comercial'
  | 'gestion'
  | 'equipo';

export type NotificationDefaultAudience =
  | 'admins'
  | 'admins_and_encargados'
  | 'all_staff';

export type NotificationAccountRole =
  | 'admin'
  | 'encargado'
  | 'local'
  | 'vendedor'
  | 'sucursal';

export interface NotificationCatalogEntry {
  key: NotificationTypeKey;
  label: string;
  shortLabel: string;
  category: NotificationCategoryKey;
  categoryLabel: string;
  description: string;
  defaultAudience: NotificationDefaultAudience;
  defaultAudienceLabel: string;
  priority: 'critical' | 'milestone' | 'routine';
}

export interface NotificationAssignableAccount {
  accountKey: string; // normalized email or fallback id
  id: string;
  name: string;
  email: string;
  role: NotificationAccountRole;
  roleLabel: string;
  branch?: string;
  isMaster?: boolean;
  isBranchAccount?: boolean;
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategoryKey, string> = {
  precios_finanzas: 'Precios, Costos & Caja',
  comercial: 'Comercial & Cotizaciones',
  gestion: 'Gestión & Pedidos',
  equipo: 'Equipo, Tareas & Chat',
};

export const NOTIFICATION_CATALOG: NotificationCatalogEntry[] = [
  {
    key: 'stale_prices',
    label: 'Costos / Precios sin actualizar (+X días)',
    shortLabel: 'Costos venc.',
    category: 'precios_finanzas',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.precios_finanzas,
    description:
      'Avisa cuando un rubro acumula artículos cuyo costo lleva más de los días configurados sin modificarse.',
    defaultAudience: 'admins',
    defaultAudienceLabel: 'Solo Administradores',
    priority: 'critical',
  },
  {
    key: 'cash_withdrawals',
    label: 'Retiros de efectivo por confirmar',
    shortLabel: 'Retiros caja',
    category: 'precios_finanzas',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.precios_finanzas,
    description:
      'Notifica cuando un local entrega un retiro de efectivo y falta confirmar la recepción firmada.',
    defaultAudience: 'admins_and_encargados',
    defaultAudienceLabel: 'Admins y Encargados',
    priority: 'critical',
  },
  {
    key: 'cash_closings',
    label: 'Resúmenes comparativos de cierres de caja',
    shortLabel: 'Cierres caja',
    category: 'precios_finanzas',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.precios_finanzas,
    description:
      'Muestra el resumen diario de cada sucursal y consolidado comparando contra el cierre anterior.',
    defaultAudience: 'admins_and_encargados',
    defaultAudienceLabel: 'Admins y Encargados',
    priority: 'milestone',
  },
  {
    key: 'quote_approvals',
    label: 'Cotizaciones esperando aprobación',
    shortLabel: 'Aprobar cot.',
    category: 'comercial',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.comercial,
    description:
      'Alerta cuando un vendedor envía una cotización que requiere control antes de entregarse al cliente.',
    defaultAudience: 'admins_and_encargados',
    defaultAudienceLabel: 'Admins y Encargados',
    priority: 'critical',
  },
  {
    key: 'new_quotes',
    label: 'Nuevas cotizaciones ingresadas',
    shortLabel: 'Nuevas cot.',
    category: 'comercial',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.comercial,
    description:
      'Avisa cuando ingresa una cotización nueva desde el catálogo web o Gestión.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'routine',
  },
  {
    key: 'stale_orders',
    label: 'Pedidos / cotizaciones estancadas (+X días)',
    shortLabel: 'Estancados',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Marca pedidos sin movimiento durante más días que el umbral configurado para reactivar al cliente.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'critical',
  },
  {
    key: 'blocked_orders',
    label: 'Pedidos bloqueados o rechazados por cliente',
    shortLabel: 'Bloqueados',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Informa de inmediato cuando un pedido se traba por falta de stock/seña o un cliente rechaza la propuesta.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'critical',
  },
  {
    key: 'arrived_at_branch',
    label: 'Pedidos llegados al local (listos para retirar)',
    shortLabel: 'En local',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Hito clave cuando la mercadería ya arribó a la sucursal y puede coordinarse la entrega.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'milestone',
  },
  {
    key: 'completed_orders',
    label: 'Pedidos completados / entregados recientes',
    shortLabel: 'Completados',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Muestra los pedidos entregados y finalizados en los últimos 3 días.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'milestone',
  },
  {
    key: 'order_reminders',
    label: 'Recordatorios de seguimiento vencidos / hoy',
    shortLabel: 'Recordat.',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Dispara aviso cuando vence la fecha de seguimiento programada en una ficha de cliente o empresa.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'critical',
  },
  {
    key: 'missing_order_amounts',
    label: 'Pedidos aprobados / seña 50%+ sin monto ($0)',
    shortLabel: 'Sin monto',
    category: 'gestion',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.gestion,
    description:
      'Alerta cuando un pedido avanzó a Aprobado / Seña 50% en adelante pero todavía tiene importe en $0.',
    defaultAudience: 'admins_and_encargados',
    defaultAudienceLabel: 'Admins y Encargados',
    priority: 'critical',
  },
  {
    key: 'tasks_overdue',
    label: 'Tareas internas vencidas, de hoy o completadas',
    shortLabel: 'Tareas',
    category: 'equipo',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.equipo,
    description:
      'Alertas del tablero de tareas internas respetando la privacidad de cada sucursal y responsable.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'critical',
  },
  {
    key: 'internal_chat',
    label: 'Mensajes sin leer del Chat Interno',
    shortLabel: 'Chat',
    category: 'equipo',
    categoryLabel: NOTIFICATION_CATEGORY_LABELS.equipo,
    description:
      'Muestra en la campanita los mensajes directos o grupales pendientes de lectura.',
    defaultAudience: 'all_staff',
    defaultAudienceLabel: 'Todo el equipo',
    priority: 'critical',
  },
];

export const ALL_NOTIFICATION_TYPE_KEYS: NotificationTypeKey[] = NOTIFICATION_CATALOG.map(
  (n) => n.key
);

export const DEFAULT_NOTIFICATION_ROUTING_CONFIG: NotificationRoutingConfig = {
  globalEnabled: {
    stale_prices: true,
    cash_withdrawals: true,
    cash_closings: true,
    quote_approvals: true,
    new_quotes: true,
    stale_orders: true,
    blocked_orders: true,
    arrived_at_branch: true,
    completed_orders: true,
    order_reminders: true,
    missing_order_amounts: true,
    tasks_overdue: true,
    internal_chat: true,
  },
  accountOverrides: {},
  staleQuoteDays: 7,
  stalePriceDays: 60,
  stalePriceSectors: [...DEFAULT_MONITORED_COST_SECTORS],
};

export function normalizeAccountKey(email?: string, fallbackId?: string): string {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (cleanEmail) return cleanEmail;
  return String(fallbackId || '').toLowerCase().trim();
}

export function normalizeNotificationRoutingConfig(
  raw?: Partial<NotificationRoutingConfig> | null
): NotificationRoutingConfig {
  const globalEnabled: Partial<Record<NotificationTypeKey, boolean>> = {
    ...DEFAULT_NOTIFICATION_ROUTING_CONFIG.globalEnabled,
    ...(raw?.globalEnabled || {}),
  };

  const accountOverrides: Record<string, Partial<Record<NotificationTypeKey, boolean>>> = {};
  if (raw?.accountOverrides && typeof raw.accountOverrides === 'object') {
    Object.entries(raw.accountOverrides).forEach(([k, val]) => {
      const nk = normalizeAccountKey(k);
      if (nk && val && typeof val === 'object') {
        accountOverrides[nk] = { ...val };
      }
    });
  }

  const staleQuoteDays = Math.max(1, Number(raw?.staleQuoteDays) || DEFAULT_NOTIFICATION_ROUTING_CONFIG.staleQuoteDays);
  const stalePriceDays = Math.max(1, Number(raw?.stalePriceDays) || DEFAULT_NOTIFICATION_ROUTING_CONFIG.stalePriceDays);
  const stalePriceSectors =
    Array.isArray(raw?.stalePriceSectors) && raw.stalePriceSectors.length > 0
      ? raw.stalePriceSectors
      : [...DEFAULT_MONITORED_COST_SECTORS];

  return {
    globalEnabled,
    accountOverrides,
    staleQuoteDays,
    stalePriceDays,
    stalePriceSectors,
    updatedAt: raw?.updatedAt,
    updatedBy: raw?.updatedBy,
  };
}

export function getDefaultNotificationEnabledForRole(
  typeKey: NotificationTypeKey,
  role: NotificationAccountRole
): boolean {
  const entry = NOTIFICATION_CATALOG.find((c) => c.key === typeKey);
  if (!entry) return false;

  if (entry.defaultAudience === 'all_staff') return true;
  if (entry.defaultAudience === 'admins') return role === 'admin';
  if (entry.defaultAudience === 'admins_and_encargados') {
    return role === 'admin' || role === 'encargado' || role === 'local';
  }
  return false;
}

const ROLE_SORT_ORDER: Record<NotificationAccountRole, number> = {
  admin: 0,
  encargado: 1,
  local: 2,
  vendedor: 3,
  sucursal: 4,
};

const ROLE_LABELS: Record<NotificationAccountRole, string> = {
  admin: 'Administrador',
  encargado: 'Encargado General',
  local: 'Encargado de Local',
  vendedor: 'Vendedor / Colaborador',
  sucursal: 'Cuenta Sucursal',
};

/**
 * Recopila todas las cuentas reales del equipo que pueden recibir notificaciones:
 * Administradores (Joaquín Nievas, Gustavo Nievas, etc.), Encargados, Vendedores y Cuentas Sucursal reales.
 * Excluye clientes y cuentas fantasma heredadas ("Operador Ciudad Mendoza", "Operador Luján de Cuyo", etc.).
 */
export function collectAssignableNotificationAccounts(
  employees: EmployeeAccount[] = [],
  registeredUsers: RegisteredUser[] = []
): NotificationAssignableAccount[] {
  const byKey = new Map<string, NotificationAssignableAccount>();

  const upsert = (candidate: {
    id?: string;
    name?: string;
    email?: string;
    role: NotificationAccountRole;
    branch?: string;
    isBranchAccount?: boolean;
  }) => {
    const cleanEmail = String(candidate.email || '').toLowerCase().trim();
    const isMaster = cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase();
    const rawName = fixUtf8Encoding(String(candidate.name || '')).trim();
    const cleanName = isMaster
      ? 'Joaquín Nievas'
      : rawName.replace(/^Administrador Maestro\s+/i, '').trim() ||
        (cleanEmail ? cleanEmail.split('@')[0] : '');

    if (!cleanName) return;
    if (
      !isMaster &&
      isLegacyGhostOperatorAccount({
        id: candidate.id,
        name: cleanName,
        email: cleanEmail,
        isBranchAccount: candidate.isBranchAccount,
      })
    ) {
      return;
    }

    const accountKey = normalizeAccountKey(cleanEmail, candidate.id || cleanName);
    if (!accountKey) return;

    const existing = byKey.get(accountKey);
    if (existing) {
      const betterRole =
        ROLE_SORT_ORDER[candidate.role] < ROLE_SORT_ORDER[existing.role]
          ? candidate.role
          : existing.role;
      byKey.set(accountKey, {
        ...existing,
        name: isMaster ? 'Joaquín Nievas' : existing.name || cleanName,
        email: existing.email || cleanEmail,
        role: betterRole,
        roleLabel: ROLE_LABELS[betterRole],
        branch: existing.branch || (candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined),
        isMaster: existing.isMaster || isMaster,
        isBranchAccount: existing.isBranchAccount || candidate.isBranchAccount,
      });
      return;
    }

    byKey.set(accountKey, {
      accountKey,
      id: candidate.id || accountKey,
      name: cleanName,
      email: cleanEmail,
      role: candidate.role,
      roleLabel: ROLE_LABELS[candidate.role],
      branch: candidate.branch ? fixUtf8Encoding(candidate.branch) : undefined,
      isMaster,
      isBranchAccount: candidate.isBranchAccount,
    });
  };

  // 1. Administrador Maestro siempre presente
  upsert({
    id: 'admin-master',
    name: 'Joaquín Nievas',
    email: MASTER_ADMIN_EMAIL,
    role: 'admin',
    branch: 'Todas',
  });

  // 2. Usuarios registrados internos (Administradores como Gustavo Nievas, Encargados, Empleados)
  (registeredUsers || []).forEach((u) => {
    if (!u) return;
    if (u.status === 'suspended' || (u as { active?: boolean }).active === false) return;
    if (isLegacyGhostOperatorAccount(u)) return;

    const isAdmin = u.role === 'admin' || u.type === 'admin' || u.sellerRole === 'admin';
    const isInternal =
      isAdmin ||
      u.role === 'employee' ||
      u.type === 'empleado' ||
      u.type === 'vendedor' ||
      (u.type as string) === 'employee' ||
      u.sellerRole === 'encargado' ||
      u.sellerRole === 'local' ||
      u.sellerRole === 'vendedor';

    if (!isInternal) return;

    const role: NotificationAccountRole = isAdmin
      ? 'admin'
      : u.isBranchAccount
        ? 'sucursal'
        : u.sellerRole === 'encargado'
          ? 'encargado'
          : u.sellerRole === 'local'
            ? 'local'
            : 'vendedor';

    upsert({
      id: u.id,
      name: u.name || u.repName || u.username || u.email,
      email: u.email,
      role,
      branch: u.branch,
      isBranchAccount: u.isBranchAccount,
    });
  });

  // 3. Cuentas de empleados activas
  (employees || []).forEach((emp) => {
    if (!emp || emp.active === false) return;
    if (isLegacyGhostOperatorAccount(emp)) return;

    const empRole = (emp as { role?: string }).role;
    const isAdmin = emp.sellerRole === 'admin' || empRole === 'admin';
    const role: NotificationAccountRole = isAdmin
      ? 'admin'
      : emp.isBranchAccount
        ? 'sucursal'
        : emp.sellerRole === 'encargado'
          ? 'encargado'
          : emp.sellerRole === 'local'
            ? 'local'
            : 'vendedor';

    upsert({
      id: emp.id,
      name: emp.sellerName || emp.name || emp.email,
      email: emp.email,
      role,
      branch: emp.branch,
      isBranchAccount: emp.isBranchAccount,
    });
  });

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isMaster && !b.isMaster) return -1;
    if (!a.isMaster && b.isMaster) return 1;
    if (ROLE_SORT_ORDER[a.role] !== ROLE_SORT_ORDER[b.role]) {
      return ROLE_SORT_ORDER[a.role] - ROLE_SORT_ORDER[b.role];
    }
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  });
}

/**
 * Resuelve si una cuenta específica debe recibir una notificación dada según:
 * 1) Interruptor global del tipo de notificación (si es false, nadie la recibe).
 * 2) Override explícito configurado para esa cuenta en Panel de Control -> Notificaciones.
 * 3) Regla por defecto según el rol de la cuenta.
 */
export function isNotificationEnabledForAccount(
  typeKey: NotificationTypeKey,
  account: Pick<NotificationAssignableAccount, 'accountKey' | 'email' | 'id' | 'role'>,
  routingConfig?: NotificationRoutingConfig | null
): boolean {
  const cfg = normalizeNotificationRoutingConfig(routingConfig);
  if (cfg.globalEnabled[typeKey] === false) {
    return false;
  }

  const key = normalizeAccountKey(account.email || account.accountKey, account.id);
  const overrideVal = cfg.accountOverrides[key]?.[typeKey];
  if (typeof overrideVal === 'boolean') {
    return overrideVal;
  }

  return getDefaultNotificationEnabledForRole(typeKey, account.role);
}

/**
 * Verifica si existe un override manual (distinto de undefined) para esa cuenta y notificación.
 */
export function hasExplicitNotificationOverride(
  typeKey: NotificationTypeKey,
  accountKey: string,
  routingConfig?: NotificationRoutingConfig | null
): boolean {
  if (!routingConfig?.accountOverrides) return false;
  const nk = normalizeAccountKey(accountKey);
  return typeof routingConfig.accountOverrides[nk]?.[typeKey] === 'boolean';
}

export function resolveSessionAccountRole(
  userSession: UserSession | null | undefined,
  employees: EmployeeAccount[] = [],
  registeredUsers: RegisteredUser[] = []
): NotificationAccountRole {
  if (!userSession) return 'vendedor';
  const email = String(userSession.email || '').toLowerCase().trim();
  const isAdmin =
    email === MASTER_ADMIN_EMAIL.toLowerCase() ||
    userSession.role === 'admin' ||
    (userSession as { type?: string }).type === 'admin' ||
    userSession.sellerRole === 'admin';
  if (isAdmin) return 'admin';

  const matchedUser = (registeredUsers || []).find(
    (u) => email && String(u.email || '').toLowerCase().trim() === email
  );
  if (matchedUser && (matchedUser.role === 'admin' || matchedUser.type === 'admin' || matchedUser.sellerRole === 'admin')) {
    return 'admin';
  }

  const matchedEmp = (employees || []).find(
    (e) =>
      (email && String(e.email || '').toLowerCase().trim() === email) ||
      (userSession.id && e.id === userSession.id)
  );
  if (matchedEmp?.isBranchAccount || userSession.isBranchAccount) return 'sucursal';
  const sellerRole = matchedEmp?.sellerRole || userSession.sellerRole;
  if (sellerRole === 'encargado') return 'encargado';
  if (sellerRole === 'local') return 'local';
  return 'vendedor';
}

/**
 * Función principal usada en runtime (HubView / buildHubNotifications / CRM) para decidir
 * si la sesión activa recibe un tipo de notificación.
 */
export function shouldSessionReceiveNotification(
  typeKey: NotificationTypeKey,
  userSession: UserSession | null | undefined,
  routingConfig?: NotificationRoutingConfig | null,
  employees: EmployeeAccount[] = [],
  registeredUsers: RegisteredUser[] = []
): boolean {
  if (!userSession) return false;
  const role = resolveSessionAccountRole(userSession, employees, registeredUsers);
  const accountKey = normalizeAccountKey(userSession.email, userSession.id || userSession.name);
  return isNotificationEnabledForAccount(
    typeKey,
    {
      accountKey,
      email: userSession.email || '',
      id: userSession.id || accountKey,
      role,
    },
    routingConfig
  );
}

/**
 * Devuelve la lista de cuentas que actualmente reciben un tipo de notificación.
 */
export function getRecipientsForNotification(
  typeKey: NotificationTypeKey,
  accounts: NotificationAssignableAccount[],
  routingConfig?: NotificationRoutingConfig | null
): NotificationAssignableAccount[] {
  return (accounts || []).filter((acc) =>
    isNotificationEnabledForAccount(typeKey, acc, routingConfig)
  );
}
