import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickTaskRecord,
  moveItemInOrder,
  patchThemeElementOverride,
  reorderItemByDrag,
  resetAllVisualEditorOverrides,
  resetThemeElementOverride,
  resolveOrderedIds,
} from './visualEditorRules';
import { ThemeConfig } from '../types';

const baseTheme = {
  primaryColor: '#18231C',
  accentColor: '#FDB813',
  secondaryColor: '#DCD4C9',
  fontFamily: 'Montserrat',
  brandTagline: 'Pampero Gran Mendoza',
  whatsappNumber: '5492615276713',
  instagramHandle: '@pamperogranmendoza',
  emailContact: 'info@pampero.com',
} as ThemeConfig;

test('resolveOrderedIds, moveItemInOrder, and reorderItemByDrag handle custom order, new blocks, and drag-and-drop cleanly', () => {
  const defaults = ['kpis', 'toolbar', 'board'];
  assert.deepEqual(resolveOrderedIds(defaults, undefined), ['kpis', 'toolbar', 'board']);
  // Preserves custom order and appends new default blocks while ignoring removed ones
  assert.deepEqual(resolveOrderedIds(defaults, ['board', 'removed_legacy', 'kpis']), [
    'board',
    'kpis',
    'toolbar',
  ]);

  const movedUp = moveItemInOrder(defaults, undefined, 'board', 'up');
  assert.deepEqual(movedUp, ['kpis', 'board', 'toolbar']);

  const movedDown = moveItemInOrder(defaults, movedUp, 'kpis', 'down');
  assert.deepEqual(movedDown, ['board', 'kpis', 'toolbar']);

  const dragged = reorderItemByDrag(defaults, movedDown, 'toolbar', 'board');
  assert.deepEqual(dragged, ['toolbar', 'board', 'kpis']);
});

test('patchThemeElementOverride, resetThemeElementOverride, and resetAllVisualEditorOverrides manage overrides cleanly', () => {
  const t1 = patchThemeElementOverride(baseTheme, 'crm.tasks.toolbar', {
    bgColor: '#18231C',
    textColor: '#FFFFFF',
    label: 'Barra de Tareas',
    hidden: false,
  });

  assert.equal(t1.uiElementOverrides?.['crm.tasks.toolbar']?.bgColor, '#18231C');
  assert.equal(t1.uiElementOverrides?.['crm.tasks.toolbar']?.hidden, undefined);

  const t2 = patchThemeElementOverride(t1, 'crm.tasks.kpis', { hidden: true });
  assert.equal(t2.uiElementOverrides?.['crm.tasks.kpis']?.hidden, true);

  const t3 = resetThemeElementOverride(t2, 'crm.tasks.toolbar');
  assert.equal(t3.uiElementOverrides?.['crm.tasks.toolbar'], undefined);
  assert.equal(t3.uiElementOverrides?.['crm.tasks.kpis']?.hidden, true);

  const t4 = resetAllVisualEditorOverrides(t3);
  assert.deepEqual(t4.uiElementOverrides, {});
  assert.deepEqual(t4.layoutBlockOrder, {});
});

test('buildQuickTaskRecord creates a valid CRMTask ready for Firebase with activity log and assignees', () => {
  const task = buildQuickTaskRecord({
    title: 'Controlar stock bombacha beige',
    description: 'Faltan talles 42 y 44',
    branch: 'Pampero Ciudad',
    assignees: ['Romina Geminian', 'Agustín Abatte'],
    importance: 'alta',
    dueDate: '2026-12-20',
    tags: ['Stock', 'Salón', 'Stock'],
    createdBy: 'Joaquín Nievas',
    originModule: 'Ventas',
    now: new Date('2026-12-17T15:00:00.000Z'),
  });

  assert.equal(task.columnId, 'pendiente');
  assert.equal(task.assignedTo, 'Romina Geminian');
  assert.deepEqual(task.assignedToList, ['Romina Geminian', 'Agustín Abatte']);
  assert.deepEqual(task.tags, ['Stock', 'Salón']);
  assert.equal(task.branch, 'Pampero Ciudad');
  assert.equal(task.importance, 'alta');
  assert.equal(task.dueDate, '2026-12-20');
  assert.equal(task.activityLog?.length, 1);
  assert.ok(task.activityLog?.[0].summary.includes('Ventas'));
});

test('sidebar menu namespaces support independent drag reordering, custom labels, and hiding across modules', () => {
  const crmDefaults = ['nav.crm.0.visits', 'nav.crm.0.board', 'nav.crm.0.tasks', 'nav.crm.0.suppliers'];
  const reorderedCrm = reorderItemByDrag(crmDefaults, undefined, 'nav.crm.0.tasks', 'nav.crm.0.visits');
  assert.deepEqual(reorderedCrm, [
    'nav.crm.0.tasks',
    'nav.crm.0.visits',
    'nav.crm.0.board',
    'nav.crm.0.suppliers',
  ]);

  const themed = patchThemeElementOverride(
    patchThemeElementOverride(baseTheme, 'nav.sales.0.cuenta_corriente', {
      label: 'Cta. Corriente VIP',
      accentColor: '#FDB813',
    }),
    'nav.pricing.main.cotizador.sub.history',
    { hidden: true }
  );

  assert.equal(themed.uiElementOverrides?.['nav.sales.0.cuenta_corriente']?.label, 'Cta. Corriente VIP');
  assert.equal(themed.uiElementOverrides?.['nav.pricing.main.cotizador.sub.history']?.hidden, true);
});

