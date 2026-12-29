import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRMOrder,
  CRMTask,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../types';
import {
  buildHubNotifications,
  isArrivedAtBranchColumn,
  isCompletedOrderColumn,
} from './hubNotifications';

const adminSession: UserSession = {
  id: 'admin-master',
  name: 'Joaquín Nievas',
  email: 'joaquinnievass20@gmail.com',
  role: 'admin',
};

const sellerSession: UserSession = {
  id: 'emp-1',
  name: 'Lucas Pérez',
  email: 'lucas@pampero.com',
  role: 'employee',
  sellerRole: 'vendedor',
  branch: 'Pampero Maipú',
};

const sampleColumns = [
  { id: 'cotizacion', label: '1. Cotización', color: '#666', order: 0 },
  { id: 'en_local', label: '5. En local / Listo para retirar', color: '#0d9488', order: 4 },
  { id: 'entregado', label: '6. Entregado / Completado', color: '#10b981', order: 5 },
];

const now = new Date('2026-12-11T12:00:00.000Z');

const sampleOrders: CRMOrder[] = [
  {
    id: 'ord-new',
    orderNumber: 'P-100',
    clientName: 'Constructora Nueva SA',
    clientType: 'empresa',
    date: '2026-12-10T12:00:00.000Z',
    updatedAt: '2026-12-10T12:00:00.000Z',
    status: 'cotizacion',
    columnId: 'cotizacion',
    branch: 'Pampero Maipú',
    seller: 'Lucas Pérez',
    totalUnits: 12,
    totalEstimated: 0,
    items: [],
  },
  {
    id: 'ord-delayed',
    orderNumber: 'P-101',
    clientName: 'Bodega Demorada',
    clientType: 'empresa',
    date: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-02T12:00:00.000Z',
    status: 'cotizacion',
    columnId: 'cotizacion',
    branch: 'Pampero Maipú',
    seller: 'Lucas Pérez',
    totalUnits: 20,
    totalEstimated: 0,
    items: [],
  },
  {
    id: 'ord-arrived',
    orderNumber: 'P-102',
    clientName: 'Transporte Sur',
    clientType: 'empresa',
    date: '2026-12-05T12:00:00.000Z',
    updatedAt: '2026-12-10T15:00:00.000Z',
    status: 'listo',
    columnId: 'en_local',
    branch: 'Pampero Luján de Cuyo',
    seller: 'Sofía Gómez',
    totalUnits: 15,
    totalEstimated: 0,
    items: [],
  },
  {
    id: 'ord-done',
    orderNumber: 'P-103',
    clientName: 'Finca del Sol',
    clientType: 'empresa',
    date: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-10T18:00:00.000Z',
    status: 'entregado',
    columnId: 'entregado',
    branch: 'Pampero Ciudad de Mendoza',
    seller: 'Sofía Gómez',
    totalUnits: 8,
    totalEstimated: 0,
    items: [],
  },
];

const sampleTasks: CRMTask[] = [
  {
    id: 'task-today',
    title: 'Llamar a proveedor',
    importance: 'media',
    columnId: 'pendiente',
    dueDate: '2026-12-11',
    branch: 'Pampero Maipú',
    assignedTo: 'Lucas Pérez',
    createdBy: 'Joaquín Nievas',
    progressPercent: 0,
    createdAt: '2026-12-10T12:00:00.000Z',
    updatedAt: '2026-12-10T12:00:00.000Z',
  },
  {
    id: 'task-overdue',
    title: 'Revisar entrega urgente',
    importance: 'alta',
    columnId: 'pendiente',
    dueDate: '2026-12-08',
    branch: 'Pampero Maipú',
    assignedTo: 'Lucas Pérez',
    createdBy: 'Joaquín Nievas',
    progressPercent: 0,
    createdAt: '2026-12-05T12:00:00.000Z',
    updatedAt: '2026-12-05T12:00:00.000Z',
  },
];

const sampleWithdrawal: SalesCashWithdrawalRecord = {
  id: 'ret-99',
  dateIso: '2026-12-11',
  fecha: '11/12/2026',
  hora: '10:30',
  local: 'Pampero Maipú',
  amount: 240000,
  responsible: 'Lucas Pérez',
  concept: 'Cierre de caja turno mañana',
  status: 'entregado',
  deliveredBy: 'Lucas Pérez',
  deliveredTo: 'Joaquín Nievas',
  deliveredToEmail: 'joaquinnievass20@gmail.com',
  createdBy: 'Lucas Pérez',
  createdAt: '2026-12-11T10:30:00.000Z',
  updatedAt: '2026-12-11T10:30:00.000Z',
};

test('column classifiers recognize arrived-at-branch and completed stages', () => {
  assert.equal(isArrivedAtBranchColumn('en_local', 'En local'), true);
  assert.equal(isArrivedAtBranchColumn('col-5', 'Listo para retirar en sucursal'), true);
  assert.equal(isArrivedAtBranchColumn('cotizacion', 'Cotización'), false);

  assert.equal(isCompletedOrderColumn('entregado', 'Entregado'), true);
  assert.equal(isCompletedOrderColumn('col-9', 'Pedido completado'), true);
  assert.equal(isCompletedOrderColumn('en_local', 'En local'), false);
});

test('smart admin mode surfaces withdrawals, delayed, arrived-at-branch, completed & overdue tasks while filtering routine noise', () => {
  const res = buildHubNotifications({
    userSession: adminSession,
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [sampleWithdrawal],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: sampleOrders,
    crmTasks: sampleTasks,
    companyColumns: sampleColumns,
    canSeeCRM: true,
    canSeePricing: true,
    isQuoteApprover: true,
    adminManagementMode: 'smart',
    staleDays: 4,
    now,
  });

  // Retiro aparece primero
  assert.equal(res.items[0].group, 'retiros');
  assert.equal(res.items[0].badgeText, 'Confirmar retiro');

  const ids = res.items.map((i) => i.id);
  assert.ok(ids.some((id) => id.includes('ord-delayed')), 'delayed order must be included');
  assert.ok(ids.some((id) => id.includes('ord-arrived')), 'arrived-at-branch order must be included');
  assert.ok(ids.some((id) => id.includes('ord-done')), 'recent completed order must be included');
  assert.ok(ids.some((id) => id.includes('task-overdue')), 'overdue task must be included');

  // Ruido rutinario filtrado (nueva cotización + tarea para hoy)
  assert.ok(!ids.some((id) => id.includes('hub-crm-new-ord-new')), 'new routine quote should be filtered in smart mode');
  assert.ok(!ids.some((id) => id.includes('task-today')), 'due-today routine task should be filtered in smart mode');
  assert.equal(res.filteredOutRoutineCount, 2);
});

test('admin all mode shows routine items too and non-admin sees their own branch routine items', () => {
  const adminAll = buildHubNotifications({
    userSession: adminSession,
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: sampleOrders,
    crmTasks: sampleTasks,
    companyColumns: sampleColumns,
    canSeeCRM: true,
    canSeePricing: true,
    isQuoteApprover: true,
    adminManagementMode: 'all',
    staleDays: 4,
    now,
  });
  assert.equal(adminAll.filteredOutRoutineCount, 0);
  assert.ok(adminAll.items.some((i) => i.id === 'hub-crm-new-ord-new'));
  assert.ok(adminAll.items.some((i) => i.id.includes('task-today')));

  const sellerRes = buildHubNotifications({
    userSession: sellerSession,
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: sampleOrders,
    crmTasks: sampleTasks,
    companyColumns: sampleColumns,
    canSeeCRM: true,
    canSeePricing: false,
    isQuoteApprover: false,
    adminManagementMode: 'smart',
    staleDays: 4,
    now,
  });
  // Seller solo ve su sucursal (Maipú), incluyendo nueva cotización y tarea de hoy
  assert.equal(sellerRes.filteredOutRoutineCount, 0);
  assert.ok(sellerRes.items.some((i) => i.id === 'hub-crm-new-ord-new'));
  assert.ok(!sellerRes.items.some((i) => i.id.includes('ord-arrived')));
});

test('Hub notifications strictly hide Admin and Encargado tasks from unauthorized roles', () => {
  const employees = [
    {
      id: 'enc-1',
      name: 'Carolina Gómez',
      sellerName: 'Carolina Gómez',
      email: 'carolina@pampero.com',
      role: 'employee' as const,
      sellerRole: 'encargado' as const,
      branch: 'Pampero Maipú',
      allowedTabs: ['crm'],
      createdAt: '2026-01-01T00:00:00.000Z',
      active: true,
    },
    {
      id: 'emp-1',
      name: 'Lucas Pérez',
      sellerName: 'Lucas Pérez',
      email: 'lucas@pampero.com',
      role: 'employee' as const,
      sellerRole: 'vendedor' as const,
      branch: 'Pampero Maipú',
      allowedTabs: ['crm'],
      createdAt: '2026-01-01T00:00:00.000Z',
      active: true,
    },
  ];

  const privateTasks: CRMTask[] = [
    {
      id: 'task-admin-private',
      title: 'Balance confidencial',
      importance: 'alta',
      columnId: 'pendiente',
      dueDate: '2026-12-08',
      branch: 'Pampero Maipú',
      assignedTo: 'Joaquín Nievas',
      assignedToList: ['Joaquín Nievas'],
      createdBy: 'Joaquín Nievas',
      createdByEmail: 'joaquinnievass20@gmail.com',
      progressPercent: 0,
      createdAt: '2026-12-05T12:00:00.000Z',
      updatedAt: '2026-12-05T12:00:00.000Z',
    },
    {
      id: 'task-encargado-private',
      title: 'Planilla de encargados',
      importance: 'alta',
      columnId: 'pendiente',
      dueDate: '2026-12-08',
      branch: 'Pampero Maipú',
      assignedTo: 'Carolina Gómez',
      assignedToList: ['Carolina Gómez'],
      createdBy: 'Carolina Gómez',
      createdByEmail: 'carolina@pampero.com',
      progressPercent: 0,
      createdAt: '2026-12-05T12:00:00.000Z',
      updatedAt: '2026-12-05T12:00:00.000Z',
    },
  ];

  const encargadoSession: UserSession = {
    id: 'enc-1',
    name: 'Carolina Gómez',
    email: 'carolina@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Pampero Maipú',
  };

  const base = {
    activeOperator: null,
    employees,
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [],
    crmTasks: privateTasks,
    companyColumns: sampleColumns,
    canSeeCRM: true,
    canSeePricing: false,
    isQuoteApprover: false,
    adminManagementMode: 'all' as const,
    staleDays: 4,
    now,
  };

  const adminNotifs = buildHubNotifications({ ...base, userSession: adminSession });
  assert.ok(adminNotifs.items.some((i) => i.id.includes('task-admin-private')));
  assert.ok(adminNotifs.items.some((i) => i.id.includes('task-encargado-private')));

  const encNotifs = buildHubNotifications({ ...base, userSession: encargadoSession });
  assert.ok(!encNotifs.items.some((i) => i.id.includes('task-admin-private')));
  assert.ok(encNotifs.items.some((i) => i.id.includes('task-encargado-private')));

  const sellerNotifs = buildHubNotifications({ ...base, userSession: sellerSession });
  assert.ok(!sellerNotifs.items.some((i) => i.id.includes('task-admin-private')));
  assert.ok(!sellerNotifs.items.some((i) => i.id.includes('task-encargado-private')));
});

test('Hub stale-price notifications appear ONLY for Admin and respect stalePriceAlertDays config', () => {
  const staleItems = [
    {
      id: 'p1',
      code: 'CAL-1',
      name: 'Botín',
      sector: '5-CALZADO',
      sectorCode: 5,
      costo: 40000,
      publico: 80000,
      lista: 90000,
      lista1: 97200,
      empresa: 70000,
      empSinIva: 58000,
      mayorSinIva: 50000,
      useAutoFormula: true,
      costUpdatedAt: '2026-07-01T00:00:00.000Z', // >120d before 2026-12-11
      updatedAt: '2026-07-01T00:00:00.000Z',
    },
  ];

  const base = {
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [],
    crmTasks: [],
    companyColumns: sampleColumns,
    priceItems: staleItems,
    pricingConfig: {
      stalePriceAlertEnabled: true,
      stalePriceAlertDays: 45,
      stalePriceAlertSectors: ['5-CALZADO'],
    } as any,
    canSeeCRM: false,
    canSeePricing: true,
    isQuoteApprover: false,
    now,
  };

  const adminRes = buildHubNotifications({ ...base, userSession: adminSession });
  const priceAlert = adminRes.items.find((i) => i.group === 'precios');
  assert.ok(priceAlert, 'Admin must see stale price alert');
  assert.equal(priceAlert?.actionType, 'open_admin_prices');
  assert.ok(priceAlert?.badgeText.includes('+45d'));

  const sellerRes = buildHubNotifications({ ...base, userSession: sellerSession });
  assert.equal(
    sellerRes.items.some((i) => i.group === 'precios'),
    false,
    'Non-admin must NOT see stale price alerts'
  );
});

test('Hub notifications surface returned and blocked tasks and deduplicate blocked+delayed orders', () => {
  const blockedAndStaleOrder: CRMOrder = {
    id: 'ord-blocked-stale',
    orderNumber: 'P-200',
    clientName: 'Metalúrgica Cuyo',
    clientType: 'empresa',
    date: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-25T12:00:00.000Z', // >15d stale AND blocked
    status: 'cotizacion',
    columnId: 'cotizacion',
    branch: 'Pampero Maipú',
    seller: 'Lucas Pérez',
    totalUnits: 10,
    totalEstimated: 0,
    items: [],
    blockReason: 'Falta confirmación de talles',
  };

  const returnedAndBlockedTasks: CRMTask[] = [
    {
      id: 'task-ret-1',
      title: 'Armar pedido especial',
      importance: 'alta',
      columnId: 'pendiente',
      dueDate: '2026-12-08', // also overdue -> must not duplicate overdue alert
      branch: 'Pampero Maipú',
      assignedTo: 'Lucas Pérez',
      createdBy: 'Joaquín Nievas',
      progressPercent: 40,
      createdAt: '2026-12-05T12:00:00.000Z',
      updatedAt: '2026-12-10T15:00:00.000Z',
      lastReturnedAt: '2026-12-10T15:00:00.000Z',
      lastReturnedBy: 'Joaquín Nievas',
      lastReturnedFromColumn: 'en_progreso',
      lastReturnedFromLabel: 'En progreso',
      lastReturnedToColumn: 'pendiente',
      lastReturnedToLabel: 'Pendiente',
      lastReturnReason: 'Faltó adjuntar foto de respaldo',
    },
    {
      id: 'task-blk-1',
      title: 'Control de stock botines',
      importance: 'media',
      columnId: 'en_progreso',
      dueDate: '2026-12-15',
      branch: 'Pampero Maipú',
      assignedTo: 'Lucas Pérez',
      createdBy: 'Joaquín Nievas',
      progressPercent: 20,
      blockReason: 'Sin acceso al depósito',
      createdAt: '2026-12-09T12:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ];

  const res = buildHubNotifications({
    userSession: sellerSession,
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [blockedAndStaleOrder],
    crmTasks: returnedAndBlockedTasks,
    companyColumns: sampleColumns,
    canSeeCRM: true,
    canSeePricing: false,
    isQuoteApprover: false,
    adminManagementMode: 'smart',
    staleDays: 4,
    now,
  });

  const ids = res.items.map((i) => i.id);
  // Blocked + stale order emits blocked alert ONLY (no duplicate delayed alert)
  assert.ok(ids.some((id) => id.includes('hub-crm-blocked-ord-blocked-stale')));
  assert.ok(!ids.some((id) => id.includes('hub-crm-delayed-ord-blocked-stale')));

  // Returned task emits 'Tarea devuelta' and suppresses duplicate overdue alert
  const returnedItem = res.items.find((i) => i.id.includes('hub-task-returned-task-ret-1'));
  assert.ok(returnedItem, 'Returned task must emit critical notification');
  assert.equal(returnedItem?.badgeText, 'Tarea devuelta');
  assert.ok(returnedItem?.subtitle.includes('Faltó adjuntar foto de respaldo'));
  assert.ok(!ids.some((id) => id.includes('hub-task-overdue-task-ret-1')));

  // Blocked task emits 'Bloqueada'
  const blockedTaskItem = res.items.find((i) => i.id.includes('hub-task-blocked-task-blk-1'));
  assert.ok(blockedTaskItem, 'Blocked task must emit critical notification');
  assert.equal(blockedTaskItem?.badgeText, 'Bloqueada');
  assert.ok(blockedTaskItem?.subtitle.includes('Sin acceso al depósito'));
});



