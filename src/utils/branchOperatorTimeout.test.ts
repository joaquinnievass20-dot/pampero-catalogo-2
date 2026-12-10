import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS,
  MAX_OPERATOR_IDLE_TIMEOUT_SECONDS,
  MIN_OPERATOR_IDLE_TIMEOUT_SECONDS,
  clampOperatorIdleTimeoutSeconds,
  formatOperatorIdleTimeoutLabel,
  formatOperatorIdleTimeoutShort,
} from './branchOperatorTimeout';
import { formatCompactBranchLabel } from './rrhhBranches';

test('default operator idle timeout is 30 seconds (faster than previous 2 min)', () => {
  assert.equal(DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS, 30);
});

test('clampOperatorIdleTimeoutSeconds enforces bounds and fallback', () => {
  assert.equal(clampOperatorIdleTimeoutSeconds(undefined), DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(''), DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(NaN), DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(0), DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(-15), DEFAULT_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(5), MIN_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds(9999), MAX_OPERATOR_IDLE_TIMEOUT_SECONDS);
  assert.equal(clampOperatorIdleTimeoutSeconds('45'), 45);
  assert.equal(clampOperatorIdleTimeoutSeconds(45.6), 46);
});

test('formatOperatorIdleTimeoutLabel and Short render Spanish human labels', () => {
  assert.equal(formatOperatorIdleTimeoutLabel(30), '30 segundos');
  assert.equal(formatOperatorIdleTimeoutLabel(45), '45 segundos');
  assert.equal(formatOperatorIdleTimeoutLabel(60), '1 minuto');
  assert.equal(formatOperatorIdleTimeoutLabel(90), '1 min 30 seg');
  assert.equal(formatOperatorIdleTimeoutLabel(120), '2 minutos');

  assert.equal(formatOperatorIdleTimeoutShort(30), '30 seg');
  assert.equal(formatOperatorIdleTimeoutShort(60), '1 min');
  assert.equal(formatOperatorIdleTimeoutShort(90), '1m 30s');
  assert.equal(formatOperatorIdleTimeoutShort(120), '2 min');
});

test('formatCompactBranchLabel strips redundant Pampero prefix cleanly', () => {
  assert.equal(formatCompactBranchLabel('Pampero Ciudad de Mendoza'), 'Ciudad de Mendoza');
  assert.equal(formatCompactBranchLabel('PAMPERO CIUDAD DE MENDOZA'), 'CIUDAD DE MENDOZA');
  assert.equal(formatCompactBranchLabel('Pampero Luján de Cuyo'), 'Luján de Cuyo');
  assert.equal(formatCompactBranchLabel('Pampero Maipú'), 'Maipú');
  assert.equal(formatCompactBranchLabel('Todas'), 'Todas');
  assert.equal(formatCompactBranchLabel('Depósito Central'), 'Depósito Central');
  assert.equal(formatCompactBranchLabel(''), 'Maipú');
});
