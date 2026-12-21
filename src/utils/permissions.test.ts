import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, UserSession } from '../types';
import {
  ALL_DASHBOARD_SECTION_KEYS,
  canManageRRHH,
  canManageRRHHSchedules,
  getDashboardsAllowedSections,
  getEmployeePanelTabs,
  getSalesAllowedTabs,
  hasContactsAccess,
  hasCRMAccess,
  hasDashboardsAccess,
  hasRRHHAccess,
  isEncargadoUser,
  resolveEmployeeDashboardSections,
  resolveEmployeeRRHHAccess,
  resolveEmployeeSalesTabs,
  SALES_OPERATOR_DEFAULT_TABS,
} from './permissions';
import { isSalesBaseAdmin } from './salesBaseMaintenance';

const employeesFixture: EmployeeAccount[] = [
  {
    id: 'emp-enc-1',
    name: 'Sofía Encargada',
    email: 'sofia@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Ciudad',
    sellerRole: 'encargado',
    allowedTabs: ['crm', 'pricing'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-vend-1',
    name: 'Lucas Vendedor',
    email: 'lucas@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Ciudad',
    sellerRole: 'vendedor',
    allowedTabs: ['crm', 'pricing'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-branch-1',
    name: 'Sucursal Ciudad',
    email: 'ciudad@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Ciudad',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['crm', 'pricing', 'rrhh'],
    createdAt: '2026-01-01T00:00:00Z',
  },
];

test('Encargado role can manage collaborator schedules in RRHH without becoming full admin', () => {
  const encargadoSession: UserSession = {
    id: 'emp-enc-1',
    email: 'sofia@pampero.com',
    role: 'employee',
    branch: 'Pampero Ciudad',
    sellerRole: 'encargado',
    allowedTabs: ['crm', 'pricing'],
  };

  assert.equal(isEncargadoUser(encargadoSession, undefined, employeesFixture), true);
  assert.equal(canManageRRHHSchedules(encargadoSession, undefined, employeesFixture), true);
  assert.equal(hasRRHHAccess(encargadoSession), true);
  // Encargado sigue sin ser admin maestro ni tener pestaña de seguridad
  assert.equal(canManageRRHH(encargadoSession), false);
  assert.deepEqual(getEmployeePanelTabs(encargadoSession), []);

  // When Admin explicitly revokes RRHH via Panel de Control (rrhhConfigured: true), even encargado loses RRHH access
  const revokedEncargado: UserSession = {
    ...encargadoSession,
    rrhhConfigured: true,
    allowedTabs: ['crm'],
  };
  assert.equal(hasRRHHAccess(revokedEncargado), false);
  assert.equal(
    resolveEmployeeRRHHAccess({
      allowedTabs: ['crm'],
      sellerRole: 'encargado',
      rrhhConfigured: true,
    }),
    false
  );
});

test('Shared branch PC account grants schedule editing only when unlocked by an Encargado', () => {
  const branchSession: UserSession = {
    id: 'emp-branch-1',
    email: 'ciudad@pampero.com',
    role: 'employee',
    branch: 'Pampero Ciudad',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['crm', 'pricing', 'rrhh'],
  };

  assert.equal(canManageRRHHSchedules(branchSession, 'Lucas Vendedor', employeesFixture), false);
  assert.equal(canManageRRHHSchedules(branchSession, 'Sofía Encargada', employeesFixture), true);
});

test('Regular vendedor cannot manage team schedules while admin always can', () => {
  const vendedorSession: UserSession = {
    id: 'emp-vend-1',
    email: 'lucas@pampero.com',
    role: 'employee',
    branch: 'Pampero Ciudad',
    sellerRole: 'vendedor',
    allowedTabs: ['crm', 'pricing'],
  };
  const adminSession: UserSession = {
    id: 'admin-1',
    email: 'admin@pampero.com',
    role: 'admin',
  };

  assert.equal(canManageRRHHSchedules(vendedorSession, undefined, employeesFixture), false);
  assert.equal(canManageRRHHSchedules(adminSession, undefined, employeesFixture), true);
});

test('Panel de Control has full authority over Base_General (bases) for branches while keeping it strictly read-only for non-admins', () => {
  assert.ok(SALES_OPERATOR_DEFAULT_TABS.includes('bases'));

  // When Admin explicitly removes 'bases' in Panel de Control, branch does NOT get it forced back!
  const branchWithoutBases: UserSession = {
    id: 'emp-branch-sales',
    email: 'maipu@pampero.com',
    role: 'employee',
    branch: 'Pampero Maipú',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['crm', 'sales'],
    salesTabsConfigured: true,
    salesTabs: ['carga_publico', 'carga_empresas', 'carga_no_venta'],
  };

  assert.deepEqual(getSalesAllowedTabs(branchWithoutBases), [
    'carga_publico',
    'carga_empresas',
    'carga_no_venta',
  ]);
  assert.deepEqual(
    resolveEmployeeSalesTabs({
      allowedTabs: ['crm', 'sales'],
      salesTabsConfigured: true,
      salesTabs: ['carga_publico', 'carga_empresas', 'carga_no_venta'],
    }),
    ['carga_publico', 'carga_empresas', 'carga_no_venta']
  );

  // When Admin explicitly enables 'bases' in Panel de Control, branch sees Base_General in read-only mode
  const branchWithBases: UserSession = {
    ...branchWithoutBases,
    salesTabs: ['carga_publico', 'bases'],
  };
  assert.deepEqual(getSalesAllowedTabs(branchWithBases), ['carga_publico', 'bases']);
  assert.equal(isSalesBaseAdmin(branchWithBases), false);

  // Only Joaquín Nievas (master admin) can edit/import/delete/reconcile in Ventas & Cuenta Corriente
  assert.equal(
    isSalesBaseAdmin({
      id: 'emp-enc-1',
      email: 'sofia@pampero.com',
      role: 'employee',
      sellerRole: 'encargado',
    }),
    false
  );
  assert.equal(
    isSalesBaseAdmin({
      id: 'admin-1',
      email: 'admin@pampero.com',
      role: 'admin',
    }),
    false
  );
  assert.equal(
    isSalesBaseAdmin({
      id: 'admin-master',
      email: 'joaquinnievass20@gmail.com',
      role: 'admin',
    }),
    true
  );
});

test('Centro de Tableros does not auto-leak to employees and respects granular Panel de Control permissions', () => {
  const branchWithCrmAndPricing: UserSession = {
    id: 'emp-branch-2',
    email: 'lujan@pampero.com',
    role: 'employee',
    branch: 'Pampero Luján',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['crm', 'pricing', 'sales'],
    salesTabsConfigured: true,
    salesTabs: ['carga_publico', 'carga_no_venta'],
  };

  // Must NOT auto-leak dashboards just because they have CRM or Pricing!
  assert.deepEqual(getDashboardsAllowedSections(branchWithCrmAndPricing), []);
  assert.equal(hasDashboardsAccess(branchWithCrmAndPricing), false);

  // Admin explicitly grants specific dashboard sections in Panel de Control
  const withGranularDashboards: UserSession = {
    ...branchWithCrmAndPricing,
    allowedTabs: ['crm', 'pricing', 'sales', 'dashboards'],
    dashboardsConfigured: true,
    dashboardSections: ['resumen', 'ventas'],
  };
  assert.deepEqual(getDashboardsAllowedSections(withGranularDashboards), ['resumen', 'ventas']);
  assert.equal(hasDashboardsAccess(withGranularDashboards), true);
  assert.deepEqual(
    resolveEmployeeDashboardSections({
      allowedTabs: ['dashboards'],
      dashboardsConfigured: true,
      dashboardSections: ['resumen', 'ventas'],
    }),
    ['resumen', 'ventas']
  );

  // Admin gets all dashboard sections
  const adminSession: UserSession = {
    id: 'admin-1',
    email: 'admin@pampero.com',
    role: 'admin',
  };
  assert.deepEqual(getDashboardsAllowedSections(adminSession), ALL_DASHBOARD_SECTION_KEYS);
});

test('Contactos and CRM permissions strictly enforce Panel de Control allowedTabs', () => {
  const noContactsBranch: UserSession = {
    id: 'emp-branch-3',
    email: 'ciudad@pampero.com',
    role: 'employee',
    isBranchAccount: true,
    allowedTabs: ['sales'],
  };
  assert.equal(hasContactsAccess(noContactsBranch), false);
  assert.equal(hasCRMAccess(noContactsBranch), false);

  const grantedContactsEmp: UserSession = {
    ...noContactsBranch,
    allowedTabs: ['sales', 'contacts', 'crm'],
    contactsConfigured: true,
  };
  assert.equal(hasContactsAccess(grantedContactsEmp), true);
  assert.equal(hasCRMAccess(grantedContactsEmp), true);

  // Admin always has Contactos & CRM
  const adminSession: UserSession = { id: 'a1', email: 'admin@pampero.com', role: 'admin' };
  assert.equal(hasContactsAccess(adminSession), true);
  assert.equal(hasCRMAccess(adminSession), true);
});
