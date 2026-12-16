import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CRMTask, CRMTaskTag } from '../types';
import {
  buildDateBranchHistoryFolders,
  buildTaskHistoryFolders,
  isTaskCompletedColumn,
  isTaskInHistory,
  MULTI_BRANCH_LABEL,
  NO_DATE_KEY,
  NO_DATE_LABEL,
  resolveCanonicalHistoryBranch,
  resolveHistoryMonthBucket,
  UNASSIGNED_BRANCH_LABEL,
  UNTAGGED_LABEL,
} from './historyFolders';

const CONFIGURED_BRANCHES = [
  'Pampero Ciudad de Mendoza',
  'Pampero Maipú',
  'Pampero Luján de Cuyo',
];

const SAMPLE_TAGS: CRMTaskTag[] = [
  { id: 't1', name: 'Stock', color: '#2563EB' },
  { id: 't2', name: 'Control de pedidos', color: '#D97706' },
  { id: 't3', name: 'Salón', color: '#10B981' },
];

function makeTask(overrides: Partial<CRMTask>): CRMTask {
  return {
    id: `TSK-${Math.random().toString(36).slice(2, 7)}`,
    title: 'Tarea de prueba',
    columnId: 'completada',
    importance: 'media',
    assignedTo: 'Romina Geminian',
    createdBy: 'Joaquín Nievas',
    branch: 'Pampero Ciudad de Mendoza',
    progressPercent: 100,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-10T15:00:00.000Z',
    ...overrides,
  };
}

describe('historyFolders — task completion & archiving classification', () => {
  it('identifies completed/OK columns and archived tasks reliably', () => {
    assert.equal(isTaskCompletedColumn('completada', 'completada'), true);
    assert.equal(isTaskCompletedColumn('OK', 'completada'), true);
    assert.equal(isTaskCompletedColumn('custom_done', 'custom_done'), true);
    assert.equal(isTaskCompletedColumn('en_progreso', 'completada'), false);

    assert.equal(isTaskInHistory(makeTask({ columnId: 'completada' }), 'completada'), true);
    assert.equal(
      isTaskInHistory(makeTask({ columnId: 'en_progreso', archivedToHistory: true }), 'completada'),
      true
    );
    assert.equal(
      isTaskInHistory(makeTask({ columnId: 'en_progreso', archivedToHistory: false }), 'completada'),
      false
    );
  });

  it('normalizes branch variations into canonical configured branch folders', () => {
    assert.equal(resolveCanonicalHistoryBranch('Maipú', CONFIGURED_BRANCHES), 'Pampero Maipú');
    assert.equal(resolveCanonicalHistoryBranch('Suc. Luján', CONFIGURED_BRANCHES), 'Pampero Luján de Cuyo');
    assert.equal(resolveCanonicalHistoryBranch('Ciudad', CONFIGURED_BRANCHES), 'Pampero Ciudad de Mendoza');
    assert.equal(resolveCanonicalHistoryBranch('Todas', CONFIGURED_BRANCHES), MULTI_BRANCH_LABEL);
    assert.equal(resolveCanonicalHistoryBranch('', CONFIGURED_BRANCHES), UNASSIGNED_BRANCH_LABEL);
    assert.equal(
      resolveCanonicalHistoryBranch('Pampero Ciudad de Mendoza', CONFIGURED_BRANCHES, [
        'Pampero Ciudad de Mendoza',
        'Pampero Maipú',
      ]),
      MULTI_BRANCH_LABEL
    );
  });
});

describe('historyFolders — buildTaskHistoryFolders (Local -> Etiquetas)', () => {
  it('groups archived tasks by Local first and then by Etiqueta, preserving exact unique branch counts', () => {
    const tasks: CRMTask[] = [
      makeTask({
        id: 'T1',
        title: 'Reposición remeras',
        branch: 'Maipú',
        tags: ['Stock', 'Salón'],
        archivedAt: '2026-12-14T10:00:00.000Z',
      }),
      makeTask({
        id: 'T2',
        title: 'Control de remitos',
        branch: 'Pampero Maipú',
        tags: ['Control de pedidos'],
        archivedAt: '2026-12-15T10:00:00.000Z',
      }),
      makeTask({
        id: 'T3',
        title: 'Orden vidriera',
        branch: 'Pampero Ciudad de Mendoza',
        tags: [],
        archivedAt: '2026-12-12T10:00:00.000Z',
      }),
      makeTask({
        id: 'T4',
        title: 'Inventario general',
        branch: 'Todas',
        targetBranches: ['Pampero Ciudad de Mendoza', 'Pampero Maipú'],
        tags: ['Stock'],
        archivedAt: '2026-12-16T09:00:00.000Z',
      }),
    ];

    const folders = buildTaskHistoryFolders(tasks, CONFIGURED_BRANCHES, SAMPLE_TAGS);

    // Configured branches appear first in canonical order, then Multi-sucursal
    assert.deepEqual(
      folders.map((f) => f.label),
      ['Pampero Ciudad de Mendoza', 'Pampero Maipú', MULTI_BRANCH_LABEL]
    );

    const maipuFolder = folders.find((f) => f.label === 'Pampero Maipú')!;
    // Unique tasks in Maipú = 2 (T1 + T2), even though T1 has 2 tags
    assert.equal(maipuFolder.count, 2);
    assert.deepEqual(
      maipuFolder.subFolders.map((sf) => sf.label).sort(),
      ['Control de pedidos', 'Salón', 'Stock']
    );
    const stockSub = maipuFolder.subFolders.find((sf) => sf.label === 'Stock')!;
    assert.equal(stockSub.color, '#2563EB');
    assert.equal(stockSub.count, 1);
    assert.equal(stockSub.items[0].id, 'T1');

    const ciudadFolder = folders.find((f) => f.label === 'Pampero Ciudad de Mendoza')!;
    assert.equal(ciudadFolder.count, 1);
    assert.equal(ciudadFolder.subFolders[0].label, UNTAGGED_LABEL);
  });
});

describe('historyFolders — buildDateBranchHistoryFolders (Fecha -> Local)', () => {
  it('parses ISO, YYYY-MM-DD, DD/MM/YYYY, and missing dates into Spanish month buckets', () => {
    assert.deepEqual(resolveHistoryMonthBucket('2026-12-16T14:00:00.000Z'), {
      key: '2026-12',
      label: 'Diciembre 2026',
      sortKey: '2026-12',
    });
    assert.deepEqual(resolveHistoryMonthBucket('05/11/2026'), {
      key: '2026-11',
      label: 'Noviembre 2026',
      sortKey: '2026-11',
    });
    assert.deepEqual(resolveHistoryMonthBucket(''), {
      key: NO_DATE_KEY,
      label: NO_DATE_LABEL,
      sortKey: '0000-00',
    });
  });

  it('groups seguimientos/visitas by Fecha (newest first) and then by Local (canonical order) with totals', () => {
    const records = [
      { id: 'O1', date: '2026-11-20', branch: 'Maipú', units: 20, amount: 500000 },
      { id: 'O2', date: '2026-12-05', branch: 'Suc. Luján', units: 10, amount: 250000 },
      { id: 'O3', date: '2026-12-15', branch: 'Pampero Ciudad de Mendoza', units: 30, amount: 900000 },
      { id: 'O4', date: '2026-12-10', branch: 'Pampero Maipú', units: 15, amount: 400000 },
      { id: 'O5', date: '2026-12-14', branch: 'Maipú', units: 5, amount: 100000 },
    ];

    const folders = buildDateBranchHistoryFolders(records, {
      configuredBranchNames: CONFIGURED_BRANCHES,
      getDateIso: (r) => r.date,
      getBranch: (r) => r.branch,
      getUnits: (r) => r.units,
      getAmount: (r) => r.amount,
    });

    // Newest month first
    assert.deepEqual(
      folders.map((f) => f.label),
      ['Diciembre 2026', 'Noviembre 2026']
    );

    const decFolder = folders[0];
    assert.equal(decFolder.count, 4);
    assert.equal(decFolder.totalUnits, 60);
    assert.equal(decFolder.totalAmount, 1650000);

    // Branches inside Diciembre 2026 ordered canonically: Ciudad, Maipú, Luján
    assert.deepEqual(
      decFolder.subFolders.map((sf) => sf.label),
      ['Pampero Ciudad de Mendoza', 'Pampero Maipú', 'Pampero Luján de Cuyo']
    );

    const decMaipu = decFolder.subFolders[1];
    assert.equal(decMaipu.count, 2);
    assert.equal(decMaipu.totalUnits, 20);
    assert.equal(decMaipu.totalAmount, 500000);
    // Items inside subfolder sorted newest date first
    assert.deepEqual(
      decMaipu.items.map((x) => x.id),
      ['O5', 'O4']
    );
  });
});
