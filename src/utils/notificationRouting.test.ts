import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EmployeeAccount,
  NotificationRoutingConfig,
  PriceListItem,
  RegisteredUser,
  UserSession,
} from '../types';
import {
  collectAssignableNotificationAccounts,
  DEFAULT_NOTIFICATION_ROUTING_CONFIG,
  getRecipientsForNotification,
  isNotificationEnabledForAccount,
  NOTIFICATION_CATALOG,
  shouldSessionReceiveNotification,
} from './notificationRouting';
import {
  collectAdminAccountsForPermissions,
  filterOutLegacyGhostEmployees,
  isLegacyGhostOperatorAccount,
} from './teamAccountsRules';
import { buildHubNotifications } from './hubNotifications';

const SAMPLE_EMPLOYEES: EmployeeAccount[] = [
  {
    id: 'ghost-ciudad',
    role: 'employee',
    name: 'Operador Ciudad Mendoza',
    sellerName: 'Operador Ciudad Mendoza',
    email: 'ventas.ciudad@pampero.com.ar',
    branch: 'Pampero Ciudad de Mendoza',
    sellerRole: 'vendedor',
    allowedTabs: ['crm'],
    createdAt: '2025-01-01T00:00:00Z',
    active: true,
  },
  {
    id: 'ghost-lujan',
    role: 'employee',
    name: 'Operador Luján de Cuyo',
    sellerName: 'Operador Luján de Cuyo',
    email: 'ventas.lujan@pampero.com.ar',
    branch: 'Pampero Luján de Cuyo',
    sellerRole: 'vendedor',
    allowedTabs: ['crm'],
    createdAt: '2025-01-01T00:00:00Z',
    active: true,
  },
  {
    id: 'emp-encargado',
    role: 'employee',
    name: 'Romina Geminian',
    sellerName: 'Romina Geminian',
    email: 'romina@pampero.com',
    branch: 'Todas',
    sellerRole: 'encargado',
    allowedTabs: ['crm', 'pricing'],
    createdAt: '2025-01-01T00:00:00Z',
    active: true,
  },
  {
    id: 'emp-vendedor',
    role: 'employee',
    name: 'Agustín Abatte',
    sellerName: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    branch: 'Pampero Maipú',
    sellerRole: 'vendedor',
    allowedTabs: ['crm'],
    createdAt: '2025-01-01T00:00:00Z',
    active: true,
  },
];

const SAMPLE_REGISTERED_USERS: RegisteredUser[] = [
  {
    id: 'admin-gustavo',
    name: 'Gustavo Nievas',
    email: 'gustavonievas@pampero.com',
    phone: '',
    role: 'admin',
    type: 'admin',
    branch: 'Todas',
    status: 'active',
    createdAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'client-1',
    name: 'Empresa Externa SA',
    email: 'compras@externa.com',
    phone: '',
    role: 'client',
    type: 'empresa',
    status: 'active',
    createdAt: '2025-01-01T00:00:00Z',
  },
];

test('isLegacyGhostOperatorAccount detects and filters Operador Ciudad Mendoza and Operador Luján de Cuyo', () => {
  assert.equal(isLegacyGhostOperatorAccount(SAMPLE_EMPLOYEES[0]), true);
  assert.equal(isLegacyGhostOperatorAccount(SAMPLE_EMPLOYEES[1]), true);
  assert.equal(isLegacyGhostOperatorAccount(SAMPLE_EMPLOYEES[2]), false);
  assert.equal(isLegacyGhostOperatorAccount(SAMPLE_EMPLOYEES[3]), false);

  const filtered = filterOutLegacyGhostEmployees(SAMPLE_EMPLOYEES);
  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((e) => e.email),
    ['romina@pampero.com', 'agustin@pampero.com']
  );
});

test('collectAdminAccountsForPermissions includes Master Admin Joaquín Nievas and Gustavo Nievas', () => {
  const admins = collectAdminAccountsForPermissions(SAMPLE_REGISTERED_USERS, SAMPLE_EMPLOYEES);
  assert.equal(admins.length, 2);
  assert.equal(admins[0].email, 'joaquinnievass20@gmail.com');
  assert.equal(admins[0].isMaster, true);
  assert.equal(admins[1].name, 'Gustavo Nievas');
  assert.equal(admins[1].email, 'gustavonievas@pampero.com');
  assert.equal(admins[1].isMaster, false);
});

test('collectAssignableNotificationAccounts includes admins and real staff, excluding ghosts and external clients', () => {
  const accounts = collectAssignableNotificationAccounts(SAMPLE_EMPLOYEES, SAMPLE_REGISTERED_USERS);
  const emails = accounts.map((a) => a.email);
  assert.deepEqual(emails, [
    'joaquinnievass20@gmail.com',
    'gustavonievas@pampero.com',
    'romina@pampero.com',
    'agustin@pampero.com',
  ]);
  assert.equal(accounts.some((a) => a.email.includes('ventas.ciudad')), false);
  assert.equal(accounts.some((a) => a.email.includes('ventas.lujan')), false);
  assert.equal(accounts.some((a) => a.email === 'compras@externa.com'), false);
});

test('notification catalog has 13 distinct types and resolves defaults + overrides + global switch', () => {
  assert.equal(NOTIFICATION_CATALOG.length, 13);
  const accounts = collectAssignableNotificationAccounts(SAMPLE_EMPLOYEES, SAMPLE_REGISTERED_USERS);

  // Default: stale_prices goes only to Admins (Joaquín & Gustavo)
  const defaultStaleRecipients = getRecipientsForNotification(
    'stale_prices',
    accounts,
    DEFAULT_NOTIFICATION_ROUTING_CONFIG
  );
  assert.deepEqual(
    defaultStaleRecipients.map((r) => r.name),
    ['Joaquín Nievas', 'Gustavo Nievas']
  );

  // Custom override: enable stale_prices for Romina (Encargado) and disable for Gustavo (Admin)
  const customConfig: NotificationRoutingConfig = {
    ...DEFAULT_NOTIFICATION_ROUTING_CONFIG,
    accountOverrides: {
      'romina@pampero.com': { stale_prices: true },
      'gustavonievas@pampero.com': { stale_prices: false },
    },
  };
  const customRecipients = getRecipientsForNotification('stale_prices', accounts, customConfig);
  assert.deepEqual(
    customRecipients.map((r) => r.name),
    ['Joaquín Nievas', 'Romina Geminian']
  );

  // Global disable overrides everything
  const disabledGlobal: NotificationRoutingConfig = {
    ...customConfig,
    globalEnabled: {
      ...customConfig.globalEnabled,
      stale_prices: false,
    },
  };
  assert.equal(
    isNotificationEnabledForAccount('stale_prices', accounts[0], disabledGlobal),
    false
  );
  assert.equal(
    getRecipientsForNotification('stale_prices', accounts, disabledGlobal).length,
    0
  );
});

test('buildHubNotifications respects per-account notificationRouting overrides for stale_prices', () => {
  const staleItem: PriceListItem = {
    id: 'item-1',
    sector: '1-INDUSTRIA',
    code: 'IND-01',
    name: 'Pantalón Grafa 70',
    costo: 18000,
    costUpdatedAt: '2026-01-01T10:00:00Z',
  } as PriceListItem;

  const customRouting: NotificationRoutingConfig = {
    ...DEFAULT_NOTIFICATION_ROUTING_CONFIG,
    stalePriceDays: 30,
    accountOverrides: {
      'romina@pampero.com': { stale_prices: true },
      'gustavonievas@pampero.com': { stale_prices: false },
    },
  };

  const rominaSession: UserSession = {
    role: 'employee',
    name: 'Romina Geminian',
    email: 'romina@pampero.com',
    sellerRole: 'encargado',
  };
  const gustavoSession: UserSession = {
    role: 'admin',
    name: 'Gustavo Nievas',
    email: 'gustavonievas@pampero.com',
  };

  assert.equal(
    shouldSessionReceiveNotification(
      'stale_prices',
      rominaSession,
      customRouting,
      SAMPLE_EMPLOYEES,
      SAMPLE_REGISTERED_USERS
    ),
    true
  );

  const rominaResult = buildHubNotifications({
    userSession: rominaSession,
    activeOperator: null,
    employees: SAMPLE_EMPLOYEES,
    registeredUsers: SAMPLE_REGISTERED_USERS,
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [],
    crmTasks: [],
    companyColumns: [],
    priceItems: [staleItem],
    notificationRouting: customRouting,
    canSeeCRM: false,
    canSeePricing: true,
    isQuoteApprover: true,
    now: new Date('2026-04-01T12:00:00Z'),
  });
  assert.equal(
    rominaResult.items.some((i) => i.group === 'precios'),
    true
  );

  const gustavoResult = buildHubNotifications({
    userSession: gustavoSession,
    activeOperator: null,
    employees: SAMPLE_EMPLOYEES,
    registeredUsers: SAMPLE_REGISTERED_USERS,
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [],
    crmTasks: [],
    companyColumns: [],
    priceItems: [staleItem],
    notificationRouting: customRouting,
    canSeeCRM: false,
    canSeePricing: true,
    isQuoteApprover: true,
    now: new Date('2026-04-01T12:00:00Z'),
  });
  assert.equal(
    gustavoResult.items.some((i) => i.group === 'precios'),
    false
  );
});
