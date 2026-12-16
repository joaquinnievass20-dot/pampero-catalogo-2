import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, RegisteredUser } from '../types';
import {
  buildSyncedSellerFilterOptions,
  collectRealStaffAccounts,
  isBranchOrGenericAccountName,
  resolveCanonicalSellerName,
  sellerMatchesFilter,
  TeamAccountMember,
} from './teamAccountsRules';

test('excludes branch accounts, ghost/generic names, suspended users, and clients while keeping active staff and admins', () => {
  const employees: EmployeeAccount[] = [
    {
      id: 'emp-1',
      name: 'Ventas Luján',
      sellerName: 'Ventas Luján',
      email: 'lujan@pampero.com',
      role: 'employee',
      allowedTabs: [],
      createdAt: '2026-01-01',
      isBranchAccount: true,
      active: true,
    },
    {
      id: 'emp-2',
      name: 'Operador Ciudad Mendoza',
      sellerName: 'Operador Ciudad Mendoza',
      email: 'ciudad@pampero.com',
      role: 'employee',
      allowedTabs: [],
      createdAt: '2026-01-01',
      isBranchAccount: false, // Even if flag is missing, name check catches it
      active: true,
    },
    {
      id: 'emp-3',
      name: 'Guadalupe González',
      sellerName: 'Guadalupe González',
      email: 'guadalupe@pampero.com',
      role: 'employee',
      sellerRole: 'vendedor',
      allowedTabs: [],
      createdAt: '2026-01-01',
      active: true,
    },
    {
      id: 'emp-4',
      name: 'Luz Bertolo',
      sellerName: 'Luz Bertolo',
      email: 'luz@pampero.com',
      role: 'employee',
      sellerRole: 'encargado',
      allowedTabs: [],
      createdAt: '2026-01-01',
      active: true,
    },
    {
      id: 'emp-inactive',
      name: 'Itatí',
      sellerName: 'Itatí',
      email: 'itati@pampero.com',
      role: 'employee',
      allowedTabs: [],
      createdAt: '2026-01-01',
      active: false,
    },
  ];

  const registeredUsers: RegisteredUser[] = [
    {
      id: 'u-gustavo',
      name: 'Gustavo Nievas',
      email: 'gustavo@pampero.com',
      phone: '',
      type: 'admin',
      role: 'admin',
      createdAt: '2026-01-01',
      status: 'active',
    },
    {
      id: 'u-client',
      name: 'Cliente Empresa SA',
      email: 'compras@empresa.com',
      phone: '',
      type: 'empresa',
      role: 'client',
      createdAt: '2026-01-01',
      status: 'active',
    },
    {
      id: 'u-suspended',
      name: 'Carlonia',
      email: 'carlonia@pampero.com',
      phone: '',
      type: 'empleado',
      role: 'employee',
      createdAt: '2026-01-01',
      status: 'suspended',
    },
  ];

  const result = collectRealStaffAccounts(employees, registeredUsers);
  const names = result.map((r) => r.name);

  // Must include Master Admin Joaquín Nievas, Admin Gustavo Nievas, Encargado Luz, Empleado Guadalupe
  assert.deepEqual(names, [
    'Joaquín Nievas',
    'Gustavo Nievas',
    'Luz Bertolo',
    'Guadalupe González',
  ]);
  assert.equal(result[0].roleLabel, 'Administrador');
  assert.equal(result[1].roleLabel, 'Administrador');
  assert.equal(result[2].roleLabel, 'Encargado');
  assert.equal(result[3].roleLabel, 'Empleado');
});

test('branch account name detector catches all reported branch/operator labels', () => {
  assert.equal(isBranchOrGenericAccountName('Ventas Luján'), true);
  assert.equal(isBranchOrGenericAccountName('Ventas Ciudad'), true);
  assert.equal(isBranchOrGenericAccountName('Operador Ciudad Mendoza'), true);
  assert.equal(isBranchOrGenericAccountName('Operador Luján de Cuyo'), true);
  assert.equal(isBranchOrGenericAccountName('Suc. Maipú'), true);
  assert.equal(isBranchOrGenericAccountName('Joaquín Nievas'), false);
  assert.equal(isBranchOrGenericAccountName('Gustavo Nievas'), false);
});

test('resolveCanonicalSellerName unifies Dragonfish names, nicknames, and branch labels against real personal accounts', () => {
  const staff: TeamAccountMember[] = [
    { name: 'Agustín Abatte', email: 'agustin@pampero.com', roleLabel: 'Empleado' },
    { name: 'Agustina Fredes', email: 'agustina@pampero.com', roleLabel: 'Empleado' },
    { name: 'Guadalupe Gonzalez', email: 'guada@pampero.com', roleLabel: 'Empleado' },
    { name: 'Itatí Diaz', email: 'itati@pampero.com', roleLabel: 'Empleado' },
    { name: 'Luz Bertolo', email: 'luz@pampero.com', roleLabel: 'Encargado' },
    { name: 'Romina Geminian', email: 'romina@pampero.com', roleLabel: 'Empleado' },
  ];
  const branches = ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];

  // Dragonfish Foto 1 names
  assert.equal(resolveCanonicalSellerName('ROMINA G', staff, { includeBranchLabels: false }), 'Romina Geminian');
  assert.equal(resolveCanonicalSellerName('AGUSTIN ABATTE', staff, { includeBranchLabels: false }), 'Agustín Abatte');

  // Foto 2 & 3 variants merge cleanly without Agustín/Agustina collision
  assert.equal(resolveCanonicalSellerName('AGUSTIN', staff), 'Agustín Abatte');
  assert.equal(resolveCanonicalSellerName('Agustin', staff), 'Agustín Abatte');
  assert.equal(resolveCanonicalSellerName('AGUSTINA', staff), 'Agustina Fredes');
  assert.equal(resolveCanonicalSellerName('GUADALUPE', staff), 'Guadalupe Gonzalez');
  assert.equal(resolveCanonicalSellerName('Guada', staff), 'Guadalupe Gonzalez');
  assert.equal(resolveCanonicalSellerName('Itatí', staff), 'Itatí Diaz');
  assert.equal(resolveCanonicalSellerName('LUZ', staff), 'Luz Bertolo');
  assert.equal(resolveCanonicalSellerName('General', staff), 'General');

  // Canonical branch labels
  assert.equal(
    resolveCanonicalSellerName('SUC. CIUDAD', staff, { configuredBranchNames: branches, includeBranchLabels: true }),
    'Suc. Ciudad'
  );
  assert.equal(
    resolveCanonicalSellerName('Operador Luján de Cuyo', staff, { configuredBranchNames: branches, includeBranchLabels: true }),
    'Suc. Luján de Cuyo'
  );
  assert.equal(
    resolveCanonicalSellerName('Ventas Maipú', staff, { configuredBranchNames: branches, includeBranchLabels: true }),
    'Suc. Maipú'
  );
});

test('buildSyncedSellerFilterOptions excludes ghost accounts, merges nicknames, and always includes Suc. Luján de Cuyo', () => {
  const staff: TeamAccountMember[] = [
    { name: 'Agustín Abatte', email: 'agustin@pampero.com', roleLabel: 'Empleado' },
    { name: 'Guadalupe Gonzalez', email: 'guada@pampero.com', roleLabel: 'Empleado' },
    { name: 'Romina Geminian', email: 'romina@pampero.com', roleLabel: 'Empleado' },
  ];
  const branches = ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];

  const options = buildSyncedSellerFilterOptions({
    staffAccounts: staff,
    configuredBranchNames: branches,
    includeBranches: true,
  });

  assert.deepEqual(options, [
    'Agustín Abatte',
    'Guadalupe Gonzalez',
    'Romina Geminian',
    'Suc. Ciudad',
    'Suc. Luján de Cuyo',
    'Suc. Maipú',
  ]);
  assert.equal(options.includes('Ventas Ciudad'), false);
  assert.equal(options.includes('Operador Luján de Cuyo'), false);

  // sellerMatchesFilter matches legacy aliases & branch names against the canonical filter option
  assert.equal(sellerMatchesFilter('AGUSTIN', 'Agustín Abatte', staff, branches), true);
  assert.equal(sellerMatchesFilter('Guada', 'Guadalupe Gonzalez', staff, branches), true);
  assert.equal(sellerMatchesFilter('SUC. CIUDAD', 'Suc. Ciudad', staff, branches), true);
  assert.equal(sellerMatchesFilter('Ventas Luján', 'Suc. Luján de Cuyo', staff, branches), true);
  assert.equal(sellerMatchesFilter('AGUSTIN', 'Romina Geminian', staff, branches), false);
});
