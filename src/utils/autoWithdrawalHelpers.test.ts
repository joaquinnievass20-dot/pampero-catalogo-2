import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoFloorPettyCashMovement,
  buildAutoWithdrawalRecord,
  buildRoundingSurplusAdjustmentMovement,
  calculateAutoWithdrawalForClosing,
  computeBranchPettyCashBalance,
  computeBranchRoundingSurplus,
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
  resolveBranchCashFloor,
  ROUNDING_ADJUSTMENT_CATEGORY,
  ROUNDING_SURPLUS_CATEGORY,
} from './autoWithdrawalHelpers';
import { PettyCashMovement } from '../types';

test('normalizeBranchCashFloorConfig & resolveBranchCashFloor normalize accents, prefixes and rounding defaults', () => {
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
  assert.equal(cfg.roundWithdrawalsToThousands, true);
  assert.equal(cfg.roundingStep, 1000);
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

test('User exact example ($50.680 -> separar $50.000, $680 a caja) and multi-day exact sumatoria with floor > $0', () => {
  const floor = 30000;
  let pettyCashBalance = 30000; // Caja arranca cubierta en el fondo fijo
  let totalClosingEfectivo = 0;
  let totalWithdrawals = 0;

  // Día 1: cierre en efectivo $50.680 -> separar $50.000 y $680 quedan en caja
  const d1 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 50680,
    currentPettyCashBalance: pettyCashBalance,
    floorAmount: floor,
  });
  assert.equal(d1.shouldCreateWithdrawal, true);
  assert.equal(d1.rawWithdrawalAmount, 50680);
  assert.equal(d1.autoWithdrawalAmount, 50000);
  assert.equal(d1.roundingRemainder, 680);
  assert.equal(d1.pettyCashDelta, 680);
  assert.equal(d1.projectedPettyCashBalance, 30680);
  assert.equal(d1.projectedRoundingSurplus, 680);
  assert.equal(d1.closingEfectivo, d1.autoWithdrawalAmount + d1.pettyCashDelta);

  pettyCashBalance = d1.projectedPettyCashBalance;
  totalClosingEfectivo += d1.closingEfectivo;
  totalWithdrawals += d1.autoWithdrawalAmount;

  // Día 2: cierre en efectivo $40.500 -> $40.500 + $680 acumulados = $41.180 -> separar $41.000, quedan $180 en caja
  const d2 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 40500,
    currentPettyCashBalance: pettyCashBalance,
    floorAmount: floor,
  });
  assert.equal(d2.rawWithdrawalAmount, 41180);
  assert.equal(d2.autoWithdrawalAmount, 41000);
  assert.equal(d2.roundingRemainder, 180);
  assert.equal(d2.pettyCashDelta, -500);
  assert.equal(d2.projectedPettyCashBalance, 30180);
  assert.equal(d2.projectedRoundingSurplus, 180);
  assert.equal(d2.closingEfectivo, d2.autoWithdrawalAmount + d2.pettyCashDelta);

  pettyCashBalance = d2.projectedPettyCashBalance;
  totalClosingEfectivo += d2.closingEfectivo;
  totalWithdrawals += d2.autoWithdrawalAmount;

  // Día 3: cierre chico de $700 -> $700 + $180 = $880 (< $1.000) -> no se separa retiro ($0), quedan $880 en caja
  const d3 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 700,
    currentPettyCashBalance: pettyCashBalance,
    floorAmount: floor,
  });
  assert.equal(d3.shouldCreateWithdrawal, false);
  assert.equal(d3.autoWithdrawalAmount, 0);
  assert.equal(d3.roundingRemainder, 880);
  assert.equal(d3.pettyCashDelta, 700);
  assert.equal(d3.projectedPettyCashBalance, 30880);
  assert.equal(d3.projectedRoundingSurplus, 880);

  pettyCashBalance = d3.projectedPettyCashBalance;
  totalClosingEfectivo += d3.closingEfectivo;
  totalWithdrawals += d3.autoWithdrawalAmount;

  // Día 4: cierre de $20.120 -> $20.120 + $880 = $21.000 exactos -> separar $21.000, sobrante vuelve a $0!
  const d4 = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 20120,
    currentPettyCashBalance: pettyCashBalance,
    floorAmount: floor,
  });
  assert.equal(d4.autoWithdrawalAmount, 21000);
  assert.equal(d4.roundingRemainder, 0);
  assert.equal(d4.pettyCashDelta, -880);
  assert.equal(d4.projectedPettyCashBalance, 30000);
  assert.equal(d4.projectedRoundingSurplus, 0);

  pettyCashBalance = d4.projectedPettyCashBalance;
  totalClosingEfectivo += d4.closingEfectivo;
  totalWithdrawals += d4.autoWithdrawalAmount;

  // INVARIANTE DE SUMATORIA: Efectivo total === Retiros totales + Variación neta en Caja Chica
  assert.equal(totalClosingEfectivo, totalWithdrawals + (pettyCashBalance - 30000));
});

test('Zero floor ($0) with rounding enabled isolates rounding surplus from manual petty cash and reconciles exactly', () => {
  const movements: PettyCashMovement[] = [
    {
      id: 'm-manual',
      branch: 'Maipú',
      date: '2026-12-01',
      movementType: 'ingreso',
      category: 'Reposición de Caja',
      concept: 'Fondo manual gastos varios',
      amount: 20000,
      responsible: 'Admin',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
  ];

  // Día 1: $50.680 cierre en Maipú con piso $0 -> separa $50.000, +$680 a caja como Redondeo / Sobrante de Cierre
  const surplusBeforeD1 = computeBranchRoundingSurplus(movements, 'MAIPU', 0);
  assert.equal(surplusBeforeD1, 0);

  const d1 = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 50680,
    currentPettyCashBalance: computeBranchPettyCashBalance(movements, 'MAIPU'),
    floorAmount: 0,
    currentRoundingSurplus: surplusBeforeD1,
  });
  assert.equal(d1.autoWithdrawalAmount, 50000);
  assert.equal(d1.roundingRemainder, 680);
  assert.equal(d1.pettyCashDelta, 680);
  assert.equal(d1.projectedPettyCashBalance, 20680);
  assert.equal(d1.projectedRoundingSurplus, 680);

  const pcD1 = buildAutoFloorPettyCashMovement({
    batchId: 'b1',
    branchDisplayName: 'Maipú',
    dateIso: '2026-12-18',
    delta: d1.pettyCashDelta,
    actorName: 'Vendedor',
    floorAmount: 0,
    roundingRemainder: d1.roundingRemainder,
    roundingStep: d1.roundingStep,
  });
  assert.ok(pcD1);
  assert.equal(pcD1!.category, ROUNDING_SURPLUS_CATEGORY);
  assert.equal(pcD1!.movementType, 'ingreso');
  assert.equal(pcD1!.amount, 680);
  movements.push(pcD1!);

  // Día 2: $40.500 -> +$680 sobrante previo = $41.180 -> separa $41.000, quedan $180
  const surplusBeforeD2 = computeBranchRoundingSurplus(movements, 'MAIPU', 0);
  assert.equal(surplusBeforeD2, 680);

  const d2 = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 40500,
    currentPettyCashBalance: computeBranchPettyCashBalance(movements, 'MAIPU'),
    floorAmount: 0,
    currentRoundingSurplus: surplusBeforeD2,
  });
  assert.equal(d2.autoWithdrawalAmount, 41000);
  assert.equal(d2.roundingRemainder, 180);
  assert.equal(d2.pettyCashDelta, -500);
  assert.equal(d2.projectedPettyCashBalance, 20180);
  assert.equal(d2.projectedRoundingSurplus, 180);

  const pcD2 = buildAutoFloorPettyCashMovement({
    batchId: 'b2',
    branchDisplayName: 'Maipú',
    dateIso: '2026-12-19',
    delta: d2.pettyCashDelta,
    actorName: 'Vendedor',
    floorAmount: 0,
    roundingRemainder: d2.roundingRemainder,
    roundingStep: d2.roundingStep,
  });
  assert.ok(pcD2);
  assert.equal(pcD2!.category, ROUNDING_SURPLUS_CATEGORY);
  assert.equal(pcD2!.movementType, 'egreso');
  assert.equal(pcD2!.amount, 500);
  movements.push(pcD2!);

  // Verifica que el fondo manual de $20.000 sigue intacto + $180 de sobrante
  assert.equal(computeBranchRoundingSurplus(movements, 'MAIPU', 0), 180);
  assert.equal(computeBranchPettyCashBalance(movements, 'MAIPU'), 20180);
});

test('Manual surplus adjustment updates branch surplus transparently and feeds next closing', () => {
  const movements: PettyCashMovement[] = [
    {
      id: 'm-init',
      branch: 'Ciudad',
      date: '2026-12-18',
      movementType: 'ingreso',
      category: ROUNDING_SURPLUS_CATEGORY,
      concept: 'Sobrante cierre',
      amount: 680,
      responsible: 'Romina',
      createdAt: '2026-12-18T20:00:00Z',
      updatedAt: '2026-12-18T20:00:00Z',
    },
  ];

  // Encargado cuenta la caja física y solo hay $500 en lugar de $680 -> ajusta -$180
  const adjDown = buildRoundingSurplusAdjustmentMovement({
    branchDisplayName: 'Ciudad',
    dateIso: '2026-12-19',
    currentSurplus: 680,
    targetSurplus: 500,
    reason: 'Faltaron $180 de vuelto chico en arqueo',
    actorName: 'Joaquín Nievas',
    floorAmount: 0,
  });
  assert.ok(adjDown);
  assert.equal(adjDown!.category, ROUNDING_ADJUSTMENT_CATEGORY);
  assert.equal(adjDown!.movementType, 'egreso');
  assert.equal(adjDown!.amount, 180);
  movements.push(adjDown!);

  assert.equal(computeBranchRoundingSurplus(movements, 'CIUDAD', 0), 500);

  // Al día siguiente el cierre trae $10.500 -> $10.500 + $500 ajustados = $11.000 exactos!
  const next = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 10500,
    currentPettyCashBalance: computeBranchPettyCashBalance(movements, 'CIUDAD'),
    floorAmount: 0,
    currentRoundingSurplus: computeBranchRoundingSurplus(movements, 'CIUDAD', 0),
  });
  assert.equal(next.autoWithdrawalAmount, 11000);
  assert.equal(next.roundingRemainder, 0);
  assert.equal(next.pettyCashDelta, -500);
  assert.equal(next.projectedRoundingSurplus, 0);

  // Ajuste sin diferencia devuelve null
  const noOp = buildRoundingSurplusAdjustmentMovement({
    branchDisplayName: 'Ciudad',
    dateIso: '2026-12-19',
    currentSurplus: 500,
    targetSurplus: 500,
    reason: 'Sin cambio',
    actorName: 'Joaquín Nievas',
  });
  assert.equal(noOp, null);
});

test('calculateAutoWithdrawalForClosing preserves unrounded behavior when roundWithdrawalsToThousands is false', () => {
  const exactZeroFloor = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 50680,
    currentPettyCashBalance: 20000,
    floorAmount: 0,
    roundWithdrawalsToThousands: false,
  });
  assert.equal(exactZeroFloor.autoWithdrawalAmount, 50680);
  assert.equal(exactZeroFloor.roundingRemainder, 0);
  assert.equal(exactZeroFloor.pettyCashDelta, 0);

  const exactWithFloor = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 50680,
    currentPettyCashBalance: 30000,
    floorAmount: 30000,
    roundWithdrawalsToThousands: false,
  });
  assert.equal(exactWithFloor.autoWithdrawalAmount, 50680);
  assert.equal(exactWithFloor.roundingRemainder, 0);
  assert.equal(exactWithFloor.pettyCashDelta, 0);
});

test('calculateAutoWithdrawalForClosing respects floor replenishment + rounding combined & disabled toggle', () => {
  // Fondo $30.000, saldo actual $25.000 (faltan $5.000), cierre $10.680 -> disponible $35.680, excedente bruto $5.680
  // Retiro redondo $5.000, quedan $5.680 en caja ($5.000 de reposición + $680 sobrante de redondeo -> saldo $30.680)
  const combined = calculateAutoWithdrawalForClosing({
    branch: 'CIUDAD',
    closingEfectivo: 10680,
    currentPettyCashBalance: 25000,
    floorAmount: 30000,
  });
  assert.equal(combined.rawWithdrawalAmount, 5680);
  assert.equal(combined.autoWithdrawalAmount, 5000);
  assert.equal(combined.roundingRemainder, 680);
  assert.equal(combined.pettyCashDelta, 5680);
  assert.equal(combined.projectedPettyCashBalance, 30680);
  assert.equal(combined.projectedRoundingSurplus, 680);

  const disabled = calculateAutoWithdrawalForClosing({
    branch: 'MAIPU',
    closingEfectivo: 75680,
    currentPettyCashBalance: 50000,
    floorAmount: 30000,
    autoWithdrawalEnabled: false,
  });
  assert.equal(disabled.shouldCreateWithdrawal, false);
  assert.equal(disabled.autoWithdrawalAmount, 0);
});

test('buildAutoWithdrawalRecord stores rounding audit fields cleanly', () => {
  const fixedNow = new Date('2026-12-18T19:30:00.000Z');
  const rec = buildAutoWithdrawalRecord({
    batchId: 'pub-2026-12-18-ciudad',
    branch: 'Pampero Ciudad',
    dateIso: '2026-12-18',
    amount: 50000,
    actorName: 'Romina Geminian',
    floorAmount: 30000,
    closingEfectivo: 50680,
    rawCalculatedAmount: 50680,
    roundingRemainderToCaja: 680,
    roundingStepApplied: 1000,
    now: fixedNow,
  });

  assert.equal(rec.id, 'ret-auto-pub-2026-12-18-ciudad');
  assert.equal(rec.local, 'CIUDAD');
  assert.equal(rec.amount, 50000);
  assert.equal(rec.rawCalculatedAmount, 50680);
  assert.equal(rec.roundingRemainderToCaja, 680);
  assert.equal(rec.roundingStepApplied, 1000);
  assert.equal(rec.status, 'pendiente_entrega');
  assert.equal(rec.isAutoGenerated, true);
  assert.match(rec.concept, /\$\s*680/);
});
