import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDefaultTaskAssignees } from './taskResponsibles';

const teamMembers = ['Joaquín Nievas', 'Camila', 'Lucas', 'Valentina'];

test('resolveDefaultTaskAssignees NEVER falls back to teamMembers[0] (Joaquín Nievas) on branch PC without active operator', () => {
  const result = resolveDefaultTaskAssignees({
    isBranchPC: true,
    resolvedActiveOperator: '',
    currentUserLabel: 'Pampero Maipú',
    teamMembers,
  });
  assert.deepEqual(result, []);
});

test('resolveDefaultTaskAssignees NEVER falls back to teamMembers[0] when user label is not in teamMembers', () => {
  const result = resolveDefaultTaskAssignees({
    isBranchPC: false,
    resolvedActiveOperator: '',
    currentUserLabel: 'Personal Pampero',
    teamMembers,
  });
  assert.deepEqual(result, []);
});

test('resolveDefaultTaskAssignees pre-selects only the unlocked operator on branch PC', () => {
  const result = resolveDefaultTaskAssignees({
    isBranchPC: true,
    resolvedActiveOperator: 'Camila',
    currentUserLabel: 'Pampero Ciudad de Mendoza',
    teamMembers,
  });
  assert.deepEqual(result, ['Camila']);
});

test('resolveDefaultTaskAssignees pre-selects logged-in individual collaborator or admin only when exact match', () => {
  assert.deepEqual(
    resolveDefaultTaskAssignees({
      isBranchPC: false,
      currentUserLabel: 'Lucas',
      teamMembers,
    }),
    ['Lucas']
  );
  assert.deepEqual(
    resolveDefaultTaskAssignees({
      isBranchPC: false,
      currentUserLabel: 'Joaquín Nievas',
      teamMembers,
    }),
    ['Joaquín Nievas']
  );
});
