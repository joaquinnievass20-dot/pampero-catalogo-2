import test from 'node:test';
import assert from 'node:assert/strict';
import { CRMTask, EmployeeAccount, RRHHEmployeeRecord } from '../types';
import {
  appendTaskActivityEntry,
  canCollaboratorModifyTask,
  getTaskRegisteredByBranchList,
  resolveBranchShiftCollaboratorsForDate,
  resolveFixedBranchShiftSnapshot,
  sanitizeTaskSecondaryCollaborators,
} from './taskResponsibles';

const CONFIGURED_BRANCHES = [
  'Pampero Ciudad de Mendoza',
  'Pampero Luján de Cuyo',
  'Pampero Maipú',
];

const EMPLOYEES: EmployeeAccount[] = [
  {
    id: 'emp-romina',
    name: 'Romina Geminian',
    email: 'romina@pampero.com',
    password: '123',
    role: 'employee',
    branch: 'Pampero Maipú',
    allowedTabs: ['crm'],
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    sellerRole: 'vendedor',
  },
  {
    id: 'emp-luz',
    name: 'Luz Bertolo',
    email: 'luz@pampero.com',
    password: '123',
    role: 'employee',
    branch: 'Pampero Maipú',
    allowedTabs: ['crm'],
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    sellerRole: 'vendedor',
  },
  {
    id: 'emp-camila',
    name: 'Camila Sosa',
    email: 'camila@pampero.com',
    password: '123',
    role: 'employee',
    branch: 'Pampero Ciudad de Mendoza',
    allowedTabs: ['crm'],
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    sellerRole: 'vendedor',
  },
];

// Viernes 2026-12-11: Romina y Luz en Maipú; Camila en Ciudad.
// Sábado 2026-12-12: rotación — solo Camila en Maipú; Romina en Ciudad.
const LEGAJOS: RRHHEmployeeRecord[] = [
  {
    id: 'leg-romina',
    employeeId: 'emp-romina',
    fullName: 'Romina Geminian',
    email: 'romina@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '09:00',
    scheduledEnd: '17:00',
    vacations: [],
    dateSchedules: {
      '2026-12-11': { branch: 'Pampero Maipú', startTime: '09:00', endTime: '17:00' },
      '2026-12-12': { branch: 'Pampero Ciudad de Mendoza', startTime: '09:00', endTime: '13:00' },
    },
  },
  {
    id: 'leg-luz',
    employeeId: 'emp-luz',
    fullName: 'Luz Bertolo',
    email: 'luz@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '13:00',
    scheduledEnd: '20:30',
    vacations: [],
    dateSchedules: {
      '2026-12-11': { branch: 'Pampero Maipú', startTime: '13:00', endTime: '20:30' },
      '2026-12-12': { branch: 'Franco', isOffDay: true },
    },
  },
  {
    id: 'leg-camila',
    employeeId: 'emp-camila',
    fullName: 'Camila Sosa',
    email: 'camila@pampero.com',
    assignedBranch: 'Pampero Ciudad de Mendoza',
    scheduledStart: '09:00',
    scheduledEnd: '17:00',
    vacations: [],
    dateSchedules: {
      '2026-12-11': { branch: 'Pampero Ciudad de Mendoza', startTime: '09:00', endTime: '17:00' },
      '2026-12-12': { branch: 'Pampero Maipú', startTime: '09:00', endTime: '13:00' },
    },
  },
];

const ALL_COLLABS = ['Romina Geminian', 'Luz Bertolo', 'Camila Sosa'];

test('resolveBranchShiftCollaboratorsForDate varies by daily shift before task creation', () => {
  const friday = resolveBranchShiftCollaboratorsForDate({
    selectedAssignees: ['Pampero Maipú'],
    configuredBranchNames: CONFIGURED_BRANCHES,
    dateStr: '2026-12-11',
    employees: EMPLOYEES,
    legajos: LEGAJOS,
    allCollaborators: ALL_COLLABS,
  });
  assert.deepEqual(friday.selectedBranchNames, ['Pampero Maipú']);
  assert.deepEqual(friday.resolvedShiftCollaborators, ['Romina Geminian', 'Luz Bertolo']);

  const saturday = resolveBranchShiftCollaboratorsForDate({
    selectedAssignees: ['Pampero Maipú'],
    configuredBranchNames: CONFIGURED_BRANCHES,
    dateStr: '2026-12-12',
    employees: EMPLOYEES,
    legajos: LEGAJOS,
    allCollaborators: ALL_COLLABS,
  });
  assert.deepEqual(saturday.resolvedShiftCollaborators, ['Camila Sosa']);
});

test('resolveFixedBranchShiftSnapshot freezes shift responsibles upon creation and keeps them fixed after shift rotation', () => {
  // Created on Friday 2026-12-11 for Pampero Maipú
  const createdSnap = resolveFixedBranchShiftSnapshot({
    existingTask: null,
    finalAssignees: ['Pampero Maipú'],
    configuredBranchNames: CONFIGURED_BRANCHES,
    targetDateStr: '2026-12-11',
    employees: EMPLOYEES,
    legajos: LEGAJOS,
    allCollaborators: ALL_COLLABS,
  });
  assert.deepEqual(createdSnap.fixedBranchShiftResponsibles, ['Romina Geminian', 'Luz Bertolo']);
  assert.equal(createdSnap.fixedBranchShiftDate, '2026-12-11');

  const savedTask: CRMTask = {
    id: 'TSK-1',
    title: 'Control de stock',
    columnId: 'pendiente',
    importance: 'media',
    assignedTo: 'Pampero Maipú',
    assignedToList: ['Pampero Maipú'],
    fixedBranchShiftResponsibles: createdSnap.fixedBranchShiftResponsibles,
    fixedBranchShiftDate: createdSnap.fixedBranchShiftDate,
    createdBy: 'Joaquín Nievas',
    branch: 'Pampero Maipú',
    progressPercent: 0,
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
  };

  // Edited on Saturday 2026-12-12 after shifts rotated: MUST remain fixed to Friday's team!
  const editedSnap = resolveFixedBranchShiftSnapshot({
    existingTask: savedTask,
    finalAssignees: ['Pampero Maipú'],
    configuredBranchNames: CONFIGURED_BRANCHES,
    targetDateStr: '2026-12-12',
    employees: EMPLOYEES,
    legajos: LEGAJOS,
    allCollaborators: ALL_COLLABS,
  });
  assert.deepEqual(editedSnap.fixedBranchShiftResponsibles, ['Romina Geminian', 'Luz Bertolo']);
  assert.equal(editedSnap.fixedBranchShiftDate, '2026-12-11');
});

test('canCollaboratorModifyTask grants modification to frozen branch shift collaborators and blocks unrelated users', () => {
  const branchTask: CRMTask = {
    id: 'TSK-2',
    title: 'Orden de vidriera',
    columnId: 'pendiente',
    importance: 'alta',
    assignedTo: 'Pampero Maipú',
    assignedToList: ['Pampero Maipú'],
    fixedBranchShiftResponsibles: ['Romina Geminian', 'Luz Bertolo'],
    fixedBranchShiftDate: '2026-12-11',
    createdBy: 'Joaquín Nievas',
    branch: 'Pampero Maipú',
    progressPercent: 0,
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
  };

  assert.equal(
    canCollaboratorModifyTask({
      task: branchTask,
      actorName: 'Romina Geminian',
      hasControlPermission: false,
      configuredBranchNames: CONFIGURED_BRANCHES,
    }),
    true
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: branchTask,
      actorName: 'Luz Bertolo',
      hasControlPermission: false,
      configuredBranchNames: CONFIGURED_BRANCHES,
    }),
    true
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: branchTask,
      actorName: 'Camila Sosa',
      hasControlPermission: false,
      configuredBranchNames: CONFIGURED_BRANCHES,
    }),
    false
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: branchTask,
      actorName: 'Camila Sosa',
      hasControlPermission: true,
      configuredBranchNames: CONFIGURED_BRANCHES,
    }),
    true
  );
});

test('sanitizeTaskSecondaryCollaborators avoids phantom operators on creation and transparently records every real branch modifier', () => {
  // Created from branch PC by Romina even if stale pre-filled state had Luz/Camila -> ONLY Romina
  const onNewBranch = sanitizeTaskSecondaryCollaborators({
    isNewTask: true,
    isBranchPC: true,
    verifiedOperator: 'Romina Geminian',
    currentSecondary: ['Luz Bertolo', 'Camila Sosa'],
  });
  assert.equal(onNewBranch.secondaryCollaborator, 'Romina Geminian');
  assert.deepEqual(onNewBranch.secondaryCollaborators, ['Romina Geminian']);

  // Created from admin account -> empty
  const onNewAdmin = sanitizeTaskSecondaryCollaborators({
    isNewTask: true,
    isBranchPC: false,
    verifiedOperator: '',
    currentSecondary: [],
  });
  assert.equal(onNewAdmin.secondaryCollaborator, undefined);
  assert.equal(onNewAdmin.secondaryCollaborators, undefined);

  // Edited/moved later from branch PC by Luz -> preserves Romina AND transparently records Luz
  const onEditByAnother = sanitizeTaskSecondaryCollaborators({
    isNewTask: false,
    isBranchPC: true,
    verifiedOperator: 'Luz Bertolo',
    currentSecondary: ['Romina Geminian'],
  });
  assert.equal(onEditByAnother.secondaryCollaborator, 'Luz Bertolo');
  assert.deepEqual(onEditByAnother.secondaryCollaborators, ['Romina Geminian', 'Luz Bertolo']);

  // Edited from admin account (non-branch PC) -> preserves previous branch participants intact
  const onEditByAdmin = sanitizeTaskSecondaryCollaborators({
    isNewTask: false,
    isBranchPC: false,
    verifiedOperator: '',
    currentSecondary: ['Romina Geminian', 'Luz Bertolo'],
  });
  assert.deepEqual(onEditByAdmin.secondaryCollaborators, ['Romina Geminian', 'Luz Bertolo']);
});

test('getTaskRegisteredByBranchList preserves all participants transparently without hiding history, and appendTaskActivityEntry appends immutably', () => {
  assert.deepEqual(
    getTaskRegisteredByBranchList({
      secondaryCollaborator: 'Camila Sosa',
      secondaryCollaborators: ['Camila Sosa', 'Luz Bertolo', 'Romina Geminian', 'Luz Bertolo'],
    }),
    ['Camila Sosa', 'Luz Bertolo', 'Romina Geminian']
  );

  const log1 = appendTaskActivityEntry([], {
    actor: 'Romina Geminian',
    viaBranchPC: true,
    branch: 'Pampero Maipú',
    action: 'created',
    summary: 'Creó la tarea',
    createdAt: '2026-12-11T10:00:00.000Z',
  });
  const log2 = appendTaskActivityEntry(log1, {
    actor: 'Luz Bertolo',
    viaBranchPC: true,
    branch: 'Pampero Maipú',
    action: 'moved',
    summary: 'Movió a En Curso',
    createdAt: '2026-12-11T11:30:00.000Z',
  });
  assert.equal(log2.length, 2);
  assert.equal(log2[0].actor, 'Romina Geminian');
  assert.equal(log2[1].actor, 'Luz Bertolo');
  assert.equal(log2[1].action, 'moved');
});
