import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, SalesCashWithdrawalRecord, UserSession } from '../types';
import {
  applyWithdrawalEdit,
  canUserConfirmWithdrawalCore,
  canUserDeleteWithdrawal,
  canUserEditWithdrawalCore as canUserEditWithdrawal,
  getActorWithdrawalRoleLabel,
  hasWithdrawalBeenEdited,
} from './withdrawalRules';

const baseWithdrawal = (
  overrides: Partial<SalesCashWithdrawalRecord> = {}
): SalesCashWithdrawalRecord => ({
  id: 'ret-1',
  dateIso: '2026-12-10',
  fecha: '10/12/2026',
  hora: '14:00',
  local: 'CIUDAD',
  amount: 150000,
  responsible: 'Lucas Pérez',
  concept: 'Retiro de caja principal',
  status: 'pendiente_entrega',
  createdBy: 'Lucas Pérez',
  createdAt: '2026-12-10T17:00:00.000Z',
  updatedAt: '2026-12-10T17:00:00.000Z',
  ...overrides,
});

const employees: EmployeeAccount[] = [
  {
    id: 'emp-seller',
    name: 'Lucas Pérez',
    sellerName: 'Lucas Pérez',
    email: 'lucas@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'vendedor',
    branch: 'Ciudad de Mendoza',
    active: true,
  },
  {
    id: 'emp-enc',
    name: 'Sofía Gómez',
    sellerName: 'Sofía Gómez',
    email: 'sofia@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'encargado',
    branch: 'Ciudad de Mendoza',
    active: true,
  },
  {
    id: 'emp-admin',
    name: 'Martín Ruiz',
    sellerName: 'Martín Ruiz',
    email: 'martin@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'admin',
    branch: 'Ciudad de Mendoza',
    active: true,
  },
  {
    id: 'emp-gustavo',
    name: 'Gustavo Nievas',
    sellerName: 'Gustavo Nievas',
    email: 'gustavo@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'admin',
    branch: 'Todas',
    active: true,
  },
  {
    id: 'emp-jeremias',
    name: 'Jeremías Nievas',
    sellerName: 'Jeremías Nievas',
    email: 'jeremias@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'admin',
    branch: 'Todas',
    active: true,
  },
  {
    id: 'emp-carolina',
    name: 'Carolina Gómez',
    sellerName: 'Carolina Gómez',
    email: 'carolina@pampero.com',
    role: 'employee',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01',
    sellerRole: 'encargado',
    branch: 'Todas',
    active: true,
  },
];

const branchSession: UserSession = {
  id: 'suc-ciudad',
  name: 'Suc. Ciudad',
  email: 'ciudad@pampero.com',
  role: 'employee',
  isBranchAccount: true,
};

const encargadoSession: UserSession = {
  id: 'emp-enc',
  name: 'Sofía Gómez',
  email: 'sofia@pampero.com',
  role: 'employee',
  sellerRole: 'encargado',
};

const adminSession: UserSession = {
  id: 'master',
  name: 'Joaquín Nievas',
  email: 'joaquinnievass20@gmail.com',
  role: 'admin',
};

const gustavoSession: UserSession = {
  id: 'emp-gustavo',
  name: 'Gustavo Nievas',
  email: 'gustavo@pampero.com',
  role: 'admin',
  sellerRole: 'admin',
};

const jeremiasSession: UserSession = {
  id: 'emp-jeremias',
  name: 'Jeremías Nievas',
  email: 'jeremias@pampero.com',
  role: 'admin',
  sellerRole: 'admin',
};

const carolinaSession: UserSession = {
  id: 'emp-carolina',
  name: 'Carolina Gómez',
  email: 'carolina@pampero.com',
  role: 'employee',
  sellerRole: 'encargado',
};

test('delete permission is strictly admin-only (branch staff and encargados cannot delete)', () => {
  assert.equal(canUserDeleteWithdrawal(branchSession, 'Lucas Pérez', employees), false);
  assert.equal(canUserDeleteWithdrawal(encargadoSession, null, employees), false);
  assert.equal(canUserDeleteWithdrawal(branchSession, 'Sofía Gómez', employees), false);
  assert.equal(canUserDeleteWithdrawal(adminSession, null, employees), true);
  assert.equal(canUserDeleteWithdrawal(branchSession, 'Martín Ruiz', employees), true);
});

test('confirmation is strictly restricted to the recipient (deliveredTo), blocking other admins, encargados, and deliverer', () => {
  const deliveredToJoaquin = baseWithdrawal({
    status: 'entregado',
    createdBy: 'Lucas Pérez',
    deliveredBy: 'Lucas Pérez',
    deliveredTo: 'Joaquín Nievas',
    deliveredToEmail: 'joaquinnievass20@gmail.com',
  });

  // Solo Joaquín Nievas puede confirmarlo
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, adminSession, null, employees), true);
  assert.equal(
    canUserConfirmWithdrawalCore(deliveredToJoaquin, adminSession, null, employees, 'Administrador Maestro Joaquín Nievas'),
    true
  );

  // Ni Gustavo Nievas, ni Jeremías Nievas, ni Carolina Gómez, ni quien lo entregó pueden confirmarlo
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, gustavoSession, null, employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, jeremiasSession, null, employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, carolinaSession, null, employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, branchSession, 'Lucas Pérez', employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToJoaquin, branchSession, 'Gustavo Nievas', employees), false);

  // Y si se le entregó a Gustavo Nievas, ni Joaquín Nievas (master admin) puede confirmarlo por él
  const deliveredToGustavo = baseWithdrawal({
    status: 'entregado',
    deliveredBy: 'Lucas Pérez',
    deliveredTo: 'Gustavo Nievas',
    deliveredToEmail: 'gustavo@pampero.com',
  });
  assert.equal(canUserConfirmWithdrawalCore(deliveredToGustavo, gustavoSession, null, employees), true);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToGustavo, adminSession, null, employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredToGustavo, jeremiasSession, null, employees), false);

  // Registro legado sin deliveredToEmail: coincide solo por nombre completo exacto (no por apellido compartido)
  const legacyDeliveredToJoaquin = baseWithdrawal({
    status: 'entregado',
    deliveredBy: 'Lucas Pérez',
    deliveredTo: 'Joaquín Nievas',
    deliveredToEmail: '',
  });
  assert.equal(canUserConfirmWithdrawalCore(legacyDeliveredToJoaquin, adminSession, null, employees), true);
  assert.equal(canUserConfirmWithdrawalCore(legacyDeliveredToJoaquin, gustavoSession, null, employees), false);
});

test('recipient matching succeeds across alternate email and branch PC unlock, but blocks unvalidated branch PC', () => {
  // Caso real: al entregar, el dropdown tomó un email distinto (ej. de registeredUsers) al session.email de empleados
  const deliveredWithAltEmail = baseWithdrawal({
    status: 'entregado',
    deliveredBy: 'Lucas Pérez',
    deliveredTo: 'Carolina Gómez',
    deliveredToEmail: 'carolina.personal@gmail.com',
  });
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, carolinaSession, null, employees), true);
  // Otros admins siguen estrictamente bloqueados
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, adminSession, null, employees), false);
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, gustavoSession, null, employees), false);

  // Caso real: el receptor se valida desde la PC de sucursal (branchSession + activeOperator)
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, branchSession, 'Carolina Gómez', employees), true);
  // PC de sucursal SIN operador validado nunca puede confirmar aunque coincida algo en session
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, branchSession, null, employees), false);
  // PC de sucursal validada con el entregador NO puede confirmar
  assert.equal(canUserConfirmWithdrawalCore(deliveredWithAltEmail, branchSession, 'Lucas Pérez', employees), false);
});

test('edit permissions follow stage rules: local can edit only before delivery, assigned recipient during entregado, admin on confirmado', () => {
  const pending = baseWithdrawal({ status: 'pendiente_entrega' });
  const deliveredToSofia = baseWithdrawal({
    status: 'entregado',
    deliveredBy: 'Lucas Pérez',
    deliveredTo: 'Sofía Gómez',
    deliveredToEmail: 'sofia@pampero.com',
  });
  const confirmed = baseWithdrawal({
    status: 'confirmado',
    deliveredTo: 'Sofía Gómez',
    deliveredToEmail: 'sofia@pampero.com',
    confirmedBy: 'Sofía Gómez',
  });

  // Pendiente en local: local, encargado y admin pueden editar (siempre con historial)
  assert.equal(canUserEditWithdrawal(pending, branchSession, 'Lucas Pérez', employees), true);
  assert.equal(canUserEditWithdrawal(pending, encargadoSession, null, employees), true);
  assert.equal(canUserEditWithdrawal(pending, adminSession, null, employees), true);

  // Entregado: únicamente el receptor asignado (Sofía) puede revisar/corregir antes de confirmar
  assert.equal(canUserEditWithdrawal(deliveredToSofia, branchSession, 'Lucas Pérez', employees), false);
  assert.equal(canUserEditWithdrawal(deliveredToSofia, encargadoSession, null, employees), true);
  assert.equal(canUserEditWithdrawal(deliveredToSofia, adminSession, null, employees), false);

  // Confirmado: solo Admin puede corregir por auditoría
  assert.equal(canUserEditWithdrawal(confirmed, branchSession, 'Lucas Pérez', employees), false);
  assert.equal(canUserEditWithdrawal(confirmed, encargadoSession, null, employees), false);
  assert.equal(canUserEditWithdrawal(confirmed, adminSession, null, employees), true);
});

test('applyWithdrawalEdit preserves originalAmount across multiple edits and appends immutable audit trail', () => {
  const initial = baseWithdrawal({ amount: 150000, status: 'pendiente_entrega' });
  assert.equal(hasWithdrawalBeenEdited(initial), false);

  // 1ra edición por el local antes de entregar
  const firstEdit = applyWithdrawalEdit(initial, {
    newAmount: 15500,
    reason: 'Error de tipeo al cargar',
    editedBy: 'Lucas Pérez',
    editedByRole: getActorWithdrawalRoleLabel(branchSession, 'Lucas Pérez', employees),
    now: new Date('2026-12-10T18:10:00.000Z'),
  });
  assert.equal(firstEdit.ok, true);
  assert.ok(firstEdit.record);
  assert.equal(firstEdit.record.amount, 15500);
  assert.equal(firstEdit.record.originalAmount, 150000);
  assert.equal(firstEdit.record.editHistory?.length, 1);
  assert.equal(firstEdit.record.editHistory?.[0].editedByRole, 'Local');
  assert.equal(firstEdit.record.editHistory?.[0].stage, 'pendiente_entrega');
  assert.equal(hasWithdrawalBeenEdited(firstEdit.record), true);

  // 2da edición por el Admin al revisar tras la entrega
  const deliveredVersion: SalesCashWithdrawalRecord = {
    ...firstEdit.record,
    status: 'entregado',
    deliveredTo: 'Joaquín Nievas',
  };
  const secondEdit = applyWithdrawalEdit(deliveredVersion, {
    newAmount: 15000,
    reason: 'Diferencia en conteo de sobre',
    editedBy: 'Joaquín Nievas',
    editedByRole: getActorWithdrawalRoleLabel(adminSession, null, employees),
    now: new Date('2026-12-10T19:00:00.000Z'),
  });
  assert.equal(secondEdit.ok, true);
  assert.ok(secondEdit.record);
  assert.equal(secondEdit.record.amount, 15000);
  // originalAmount MUST remain 150000 (very first loaded amount)
  assert.equal(secondEdit.record.originalAmount, 150000);
  assert.equal(secondEdit.record.editHistory?.length, 2);
  assert.equal(secondEdit.record.editHistory?.[1].previousAmount, 15500);
  assert.equal(secondEdit.record.editHistory?.[1].newAmount, 15000);
  assert.equal(secondEdit.record.editHistory?.[1].editedByRole, 'Administrador');
  assert.equal(secondEdit.record.editHistory?.[1].stage, 'entregado');
});

test('applyWithdrawalEdit rejects invalid amount, missing reason, or unchanged values', () => {
  const initial = baseWithdrawal({ amount: 50000 });

  const zeroAmt = applyWithdrawalEdit(initial, {
    newAmount: 0,
    reason: 'Error de tipeo',
    editedBy: 'Lucas Pérez',
    editedByRole: 'Local',
  });
  assert.equal(zeroAmt.ok, false);

  const shortReason = applyWithdrawalEdit(initial, {
    newAmount: 45000,
    reason: 'ok',
    editedBy: 'Lucas Pérez',
    editedByRole: 'Local',
  });
  assert.equal(shortReason.ok, false);

  const unchanged = applyWithdrawalEdit(initial, {
    newAmount: 50000,
    reason: 'Error de tipeo',
    editedBy: 'Lucas Pérez',
    editedByRole: 'Local',
  });
  assert.equal(unchanged.ok, false);
});
