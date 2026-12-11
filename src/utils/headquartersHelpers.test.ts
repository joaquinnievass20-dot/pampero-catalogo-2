import test from 'node:test';
import assert from 'node:assert/strict';
import { BranchLocation, EmployeeAccount, UserSession } from '../types';
import {
  isHeadquartersBranch,
  resolveHeadquartersBranch,
  setHeadquartersBranch,
  shouldGrantHeadquartersCrmScope,
} from './headquartersHelpers';

const sampleBranches: BranchLocation[] = [
  { id: 'mza-maipu', name: 'Pampero Maipú', address: 'Pescara 250', zone: 'Maipú', phone: '261' },
  { id: 'mza-ciudad', name: 'Pampero Ciudad de Mendoza', address: 'San Martín 477', zone: 'Ciudad de Mendoza', phone: '261' },
  { id: 'mza-lujan', name: 'Pampero Luján de Cuyo', address: 'Patricios 384', zone: 'Luján de Cuyo', phone: '261' },
];

test('resolveHeadquartersBranch defaults to Pampero Ciudad de Mendoza when none is marked isPrimary', () => {
  const hq = resolveHeadquartersBranch(sampleBranches);
  assert.equal(hq.name, 'Pampero Ciudad de Mendoza');
  assert.equal(isHeadquartersBranch('Ciudad', sampleBranches), true);
  assert.equal(isHeadquartersBranch('Suc. Ciudad', sampleBranches), true);
  assert.equal(isHeadquartersBranch('Maipú', sampleBranches), false);
});

test('setHeadquartersBranch enforces mutual exclusivity on isPrimary', () => {
  const updated = setHeadquartersBranch(sampleBranches, 'mza-maipu');
  assert.equal(updated.filter((b) => b.isPrimary).length, 1);
  assert.equal(resolveHeadquartersBranch(updated).name, 'Pampero Maipú');
  assert.equal(isHeadquartersBranch('Maipú', updated), true);
  assert.equal(isHeadquartersBranch('Ciudad', updated), false);
});

test('shouldGrantHeadquartersCrmScope grants global scope to Suc. Ciudad by default and follows config changes', () => {
  const ciudadUser: UserSession = {
    id: 'emp-ciudad',
    email: 'ciudad@pampero.com.ar',
    name: 'Suc. Ciudad',
    role: 'employee',
    branch: 'Pampero Ciudad de Mendoza',
    isBranchAccount: true,
  };
  const maipuUser: UserSession = {
    id: 'emp-maipu',
    email: 'maipu@pampero.com.ar',
    name: 'Suc. Maipú',
    role: 'employee',
    branch: 'Pampero Maipú',
    isBranchAccount: true,
  };
  const empRecord: EmployeeAccount = {
    id: 'emp-ciudad',
    email: 'ciudad@pampero.com.ar',
    name: 'Suc. Ciudad',
    branch: 'Pampero Ciudad de Mendoza',
    isBranchAccount: true,
    role: 'employee',
    allowedTabs: ['crm'],
    active: true,
    createdAt: '2026-01-01',
  };

  assert.equal(
    shouldGrantHeadquartersCrmScope({
      userSession: ciudadUser,
      employeeRecord: empRecord,
      assignedBranch: 'Pampero Ciudad de Mendoza',
      branches: sampleBranches,
    }),
    true
  );

  assert.equal(
    shouldGrantHeadquartersCrmScope({
      userSession: maipuUser,
      assignedBranch: 'Pampero Maipú',
      branches: sampleBranches,
    }),
    false
  );

  // If admin switches Casa Central to Maipú, Maipú gets global scope and Ciudad becomes branch-scoped
  const maipuAsHq = setHeadquartersBranch(sampleBranches, 'mza-maipu');
  assert.equal(
    shouldGrantHeadquartersCrmScope({
      userSession: maipuUser,
      assignedBranch: 'Pampero Maipú',
      branches: maipuAsHq,
    }),
    true
  );
  assert.equal(
    shouldGrantHeadquartersCrmScope({
      userSession: ciudadUser,
      employeeRecord: empRecord,
      assignedBranch: 'Pampero Ciudad de Mendoza',
      branches: maipuAsHq,
    }),
    false
  );
});
