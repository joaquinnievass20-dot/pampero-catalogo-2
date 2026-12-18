import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoFloorPettyCashMovement,
  buildAutoWithdrawalRecord,
  calculateAutoWithdrawalForClosing,
  computeBranchPettyCashBalance,
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
  resolveBranchCashFloor,
} from './autoWithdrawalHelpers';
import { PettyCashMovement } from '../types';

test('normalizeBranchCashFloorConfig & resolveBranchCashFloor normalize accents and prefixes', () => {
  const cfg = normalizeBranchCashFloorConfig({
    autoWithdrawalEnabled: true,
    floorsByBranch: {
      'Pampero Ciudad': 50000,
      'Luján de Cuyo': 35000,
      'Pampero Maipú': 40000,
    },
  });

  assert.equal(resolveBranchCashFloor(cfg, 'CIUDAD'), 50000);
  assert.equal(resolveBranchCashFloor(cfg, 'Pampero Luján'), 35000);
  assert.equal(resolveBranchCashFloor(cfg, 'MAIPU'), 40000);
  assert.equal(resolveBranchCashFloor(cfg, 'Otra Sucursal'), 0);
  assert.equal(resolveBranchCashFloor(DEFAULT_BRANCH_CASH_FLOOR_CONFIG, 'CIUDAD'), 0);
});

test('computeBranchPettyCashBalance sums ingresos minus egresos matching normalized branch', () => {
  const moves: PettyCashMovement[] = [
    {
      id: 'm1',
      branch: 'Pampero Ciudad',
      date: '2026-12-10',
      movementType: 'ingreso',
      category: 'Reposición de Caja',
      concept: 'Fondo inicial',
      amount: 50000,
      responsible: 'Admin',
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'm2',
      branch: 'CIUDAD',
      date: '2026-12-11',
      movementType: 'egreso',
      category: 'Limpieza',
      concept: 'Lavandina',
      amount: 12000,
      responsible: 'Romina',
      createdAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
    {
      id: 'm3',
      branch: 'MAIPU',
      date: '2026-12-11',
      movementType: 'ingreso',
      category: 'Reposición de Caja',
      concept: 'Fondo Maipú',
      amount: 30000,
      responsible: 'Admin',
      createdAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
  ];

  assert.equal(computeBranchPettyCashBalance(moves, 'CIUDAD'), 38000);
  assert.equal(computeBranchPettyCashBalance(moves, 'Pampero Maipú'), 30000);
  assert.equal(computeBranchPettyCashBalance(moves, 'LUJAN DE CUYO'), 0);
});

test('calculateAutoWithdrawalForClosing handles full multi-day floor lifecycle accurately', () => {
  // Day 1: Branch starts with $0 petty cash, floor $50.000, closing efectivo $180.000
  const d1 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 180000,
    currentPettyCashBalance: 0,
    floorAmount: 50000,
  });
  assert.equal(d1.shouldCreateWithdrawal, true);
  assert.equal(d1.autoWithdrawalAmount, 130000);
  assert.equal(d1.pettyCashDelta, 50000);
  assert.equal(d1.projectedPettyCashBalance, 50000);

  // Day 2: Petty cash already at $50.000, closing efectivo $200.000 -> withdraws full $200.000
  const d2 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 200000,
    currentPettyCashBalance: 50000,
    floorAmount: 50000,
  });
  assert.equal(d2.shouldCreateWithdrawal, true);
  assert.equal(d2.autoWithdrawalAmount, 200000);
  assert.equal(d2.pettyCashDelta, 0);
  assert.equal(d2.projectedPettyCashBalance, 50000);

  // Day 3: Branch spent $12.000 -> balance $38.000, closing efectivo $95.000
  // Retains $12.000 to restore $50.000 floor, withdraws $83.000
  const d3 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 95000,
    currentPettyCashBalance: 38000,
    floorAmount: 50000,
  });
  assert.equal(d3.shouldCreateWithdrawal, true);
  assert.equal(d3.autoWithdrawalAmount, 83000);
  assert.equal(d3.pettyCashDelta, 12000);
  assert.equal(d3.projectedPettyCashBalance, 50000);

  // Day 4: Low cash sales ($15.000) with balance $20.000 < floor $50.000 -> $0 withdrawal, retains all $15.000
  const d4 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 15000,
    currentPettyCashBalance: 20000,
    floorAmount: 50000,
  });
  assert.equal(d4.shouldCreateWithdrawal, false);
  assert.equal(d4.autoWithdrawalAmount, 0);
  assert.equal(d4.pettyCashDelta, 15000);
  assert.equal(d4.projectedPettyCashBalance, 35000);

  // Day 5: Balance above floor ($65.000), closing efectivo $40.000 -> withdraws $55.000, egreso delta -$15.000
  const d5 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 40000,
    currentPettyCashBalance: 65000,
    floorAmount: 50000,
  });
  assert.equal(d5.shouldCreateWithdrawal, true);
  assert.equal(d5.autoWithdrawalAmount, 55000);
  assert.equal(d5.pettyCashDelta, -15000);
  assert.equal(d5.projectedPettyCashBalance, 50000);
});

test('calculateAutoWithdrawalForClosing respects $0 efectivo, $0 floor, and disabled toggle', () => {
  const noCash = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 0,
    currentPettyCashBalance: 60000,
    floorAmount: 30000,
  });
  assert.equal(noCash.shouldCreateWithdrawal, false);
  assert.equal(noCash.autoWithdrawalAmount, 0);
  assert.equal(noCash.pettyCashDelta, 0);

  const zeroFloor = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 75000,
    currentPettyCashBalance: 20000,
    floorAmount: 0,
  });
  assert.equal(zeroFloor.shouldCreateWithdrawal, true);
  assert.equal(zeroFloor.autoWithdrawalAmount, 75000);
  assert.equal(zeroFloor.pettyCashDelta, 0);

  const disabled = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 75000,
    currentPettyCashBalance: 50000,
    floorAmount: 30000,
    autoWithdrawalEnabled: false,
  });
  assert.equal(disabled.shouldCreateWithdrawal, false);
  assert.equal(disabled.autoWithdrawalAmount, 0);
});

test('buildAutoWithdrawalRecord and buildAutoFloorPettyCashMovement produce pending handover & sync records', () => {
  const fixedNow = new Date('2026-12-18T19:30:00.000Z');
  const rec = buildAutoWithdrawalRecord({
    batchId: 'pub-2026-12-18-ciudad',
    branch: 'Pampero Ciudad',
    dateIso: '2026-12-18',
    amount: 83000,
    actorName: 'Romina Geminian',
    floorAmount: 50000,
    closingEfectivo: 95000,
    now: fixedNow,
  });

  assert.equal(rec.id, 'ret-auto-pub-2026-12-18-ciudad');
  assert.equal(rec.local, 'CIUDAD');
  assert.equal(rec.amount, 83000);
  assert.equal(rec.status, 'pendiente_entrega');
  assert.equal(rec.isAutoGenerated, true);
  assert.equal(rec.configuredCashFloor, 50000);
  assert.equal(rec.closingBatchId, 'pub-2026-12-18-ciudad');

  const pcIngreso = buildAutoFloorPettyCashMovement({
    batchId: 'pub-2026-12-18-ciudad',
    branchDisplayName: 'Ciudad',
    dateIso: '2026-12-18',
    delta: 12000,
    actorName: 'Romina Geminian',
    floorAmount: 50000,
    now: fixedNow,
  });
  assert.ok(pcIngreso);
  assert.equal(pcIngreso!.movementType, 'ingreso');
  assert.equal(pcIngreso!.amount, 12000);

  const pcZero = buildAutoFloorPettyCashMovement({
    batchId: 'pub-2026-12-18-ciudad',
    branchDisplayName: 'Ciudad',
    dateIso: '2026-12-18',
    delta: 0,
    actorName: 'Romina Geminian',
    floorAmount: 50000,
    now: fixedNow,
  });
  assert.equal(pcZero, null);
});
