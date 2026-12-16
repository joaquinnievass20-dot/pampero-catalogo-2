import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCollaboratorModifyTask,
  resolveDefaultTaskAssignees,
  resolveFixedBranchShiftSnapshot,
} from './taskResponsibles';
import { CRMTask } from '../types';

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

test('Turno diario fijo is disabled: resolveFixedBranchShiftSnapshot returns undefined and canCollaboratorModifyTask ignores legacy fixedBranchShiftResponsibles', () => {
  const configuredBranches = ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];
  const snap = resolveFixedBranchShiftSnapshot({
    existingTask: null,
    finalAssignees: ['Suc. Ciudad'],
    configuredBranchNames: configuredBranches,
    targetDateStr: '2026-12-15',
    employees: [],
    legajos: [],
    allCollaborators: ['Romina Geminian', 'Luz Bertolo'],
  });
  assert.equal(snap.fixedBranchShiftResponsibles, undefined);
  assert.equal(snap.fixedBranchShiftDate, undefined);

  const legacyTask: CRMTask = {
    id: 'TSK-1',
    title: 'Control de pedidos',
    columnId: 'pendiente',
    importance: 'alta',
    assignedTo: 'Suc. Ciudad',
    assignedToList: ['Suc. Ciudad'],
    fixedBranchShiftResponsibles: ['Operador Ciudad Mendoza', 'Ventas Ciudad'],
    fixedBranchShiftDate: '2026-12-11',
    branch: 'Pampero Ciudad de Mendoza',
    progressPercent: 0,
    createdBy: 'Luz Bertolo',
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
  };

  // A collaborator in Ciudad can modify the branch-assigned task even though legacy fixedBranchShiftResponsibles was non-empty
  assert.equal(
    canCollaboratorModifyTask({
      task: legacyTask,
      actorName: 'Romina Geminian',
      hasControlPermission: false,
      assignedBranch: 'Pampero Ciudad de Mendoza',
      configuredBranchNames: configuredBranches,
    }),
    true
  );

  // Someone from another branch listed only in legacy fixedBranchShiftResponsibles is NOT granted access
  assert.equal(
    canCollaboratorModifyTask({
      task: legacyTask,
      actorName: 'Operador Ciudad Mendoza',
      hasControlPermission: false,
      assignedBranch: 'Pampero Maipú',
      configuredBranchNames: configuredBranches,
    }),
    false
  );
});
