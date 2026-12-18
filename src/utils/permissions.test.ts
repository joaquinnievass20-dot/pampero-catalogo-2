import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, UserSession } from '../types';
import {
  canManageRRHH,
  canManageRRHHSchedules,
  getEmployeePanelTabs,
  getSalesAllowedTabs,
  hasRRHHAccess,
  isEncargadoUser,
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

test('Branch accounts with Sales access automatically get Base_General in read-only mode', () => {
  assert.ok(SALES_OPERATOR_DEFAULT_TABS.includes('bases'));

  const legacyBranchSession: UserSession = {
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

  const allowed = getSalesAllowedTabs(legacyBranchSession);
  assert.deepEqual(allowed, ['carga_publico', 'carga_empresas', 'carga_no_venta', 'bases']);

  const resolvedFromEmp = resolveEmployeeSalesTabs({
    allowedTabs: ['crm', 'sales'],
    isBranchAccount: true,
    sellerRole: 'local',
    salesTabsConfigured: true,
    salesTabs: ['carga_publico', 'carga_empresas', 'carga_no_venta'],
  });
  assert.deepEqual(resolvedFromEmp, ['carga_publico', 'carga_empresas', 'carga_no_venta', 'bases']);

  // Branch without Sales access stays empty
  const branchWithoutSales: UserSession = {
    id: 'emp-branch-nosales',
    email: 'nosales@pampero.com',
    role: 'employee',
    branch: 'Pampero Maipú',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['crm'],
    salesTabsConfigured: true,
    salesTabs: [],
  };
  assert.deepEqual(getSalesAllowedTabs(branchWithoutSales), []);

  // Non-branch seller with explicit restricted sales tabs does NOT unexpectedly receive bases
  const restrictedSeller: UserSession = {
    id: 'emp-seller-restricted',
    email: 'vendedor@pampero.com',
    role: 'employee',
    branch: 'Pampero Ciudad',
    sellerRole: 'vendedor',
    allowedTabs: ['sales'],
    salesTabsConfigured: true,
    salesTabs: ['carga_publico'],
  };
  assert.deepEqual(getSalesAllowedTabs(restrictedSeller), ['carga_publico']);

  // Strictly read-only: only admin can edit/import/delete in Base_General
  assert.equal(isSalesBaseAdmin(legacyBranchSession), false);
  assert.equal(isSalesBaseAdmin(restrictedSeller), false);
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
    true
  );
});
