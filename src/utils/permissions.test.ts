import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, UserSession } from '../types';
import {
  canManageRRHH,
  canManageRRHHSchedules,
  getEmployeePanelTabs,
  hasRRHHAccess,
  isEncargadoUser,
} from './permissions';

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
