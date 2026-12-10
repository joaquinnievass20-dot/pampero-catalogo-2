import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, RegisteredUser } from '../types';
import { collectRealStaffAccounts, isBranchOrGenericAccountName } from './teamAccountsRules';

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
