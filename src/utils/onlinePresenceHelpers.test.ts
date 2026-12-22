import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OnlinePresenceRecord,
  classifyPresenceCategory,
  filterActiveOnlinePresence,
  formatPresenceRelativeTime,
  resolvePresenceViewLabel,
  summarizeOnlinePresenceByCategory,
} from './onlinePresenceHelpers';

test('classifyPresenceCategory accurately distinguishes admin, encargado, sucursal, and colaborador', () => {
  assert.equal(classifyPresenceCategory({ role: 'admin', name: 'Joaquín' }).category, 'admin');
  assert.equal(
    classifyPresenceCategory({ role: 'employee', sellerRole: 'encargado', name: 'Jeremías' }).category,
    'encargado'
  );
  const suc = classifyPresenceCategory({
    role: 'employee',
    name: 'Sucursal Pampero Maipú',
    activeOperatorName: 'Agustín Abatte',
  });
  assert.equal(suc.category, 'sucursal');
  assert.ok(suc.roleLabel.includes('Agustín Abatte'));

  assert.equal(
    classifyPresenceCategory({ role: 'employee', name: 'Romina Geminian', email: 'romina@pampero.com' })
      .category,
    'colaborador'
  );
});

test('filterActiveOnlinePresence drops stale sessions and sorts by role priority', () => {
  const now = 1_700_000_000_000;
  const sample: OnlinePresenceRecord[] = [
    {
      sessionId: 's-stale',
      userName: 'Viejo',
      userEmail: 'viejo@pampero.com',
      category: 'admin',
      roleLabel: 'Administrador',
      activeView: 'hub',
      activeViewLabel: 'Hub Principal',
      lastSeenAt: new Date(now - 150_000).toISOString(),
      lastSeenMs: now - 150_000,
    },
    {
      sessionId: 's-colab',
      userName: 'Romina',
      userEmail: 'romina@pampero.com',
      category: 'colaborador',
      roleLabel: 'Colaborador',
      activeView: 'sales',
      activeViewLabel: 'Módulo Venta',
      lastSeenAt: new Date(now - 5_000).toISOString(),
      lastSeenMs: now - 5_000,
    },
    {
      sessionId: 's-admin',
      userName: 'Joaquín',
      userEmail: 'joaquin@pampero.com',
      category: 'admin',
      roleLabel: 'Administrador',
      activeView: 'admin',
      activeViewLabel: 'Panel de Control',
      lastSeenAt: new Date(now - 10_000).toISOString(),
      lastSeenMs: now - 10_000,
    },
    {
      sessionId: 's-suc',
      userName: 'Pampero Ciudad',
      userEmail: 'ciudad@pampero.com',
      category: 'sucursal',
      roleLabel: 'Sucursal (Dana)',
      activeView: 'sales',
      activeViewLabel: 'Módulo Venta',
      lastSeenAt: new Date(now - 12_000).toISOString(),
      lastSeenMs: now - 12_000,
    },
  ];

  const active = filterActiveOnlinePresence(sample, now);
  assert.equal(active.length, 3);
  assert.deepEqual(
    active.map((a) => a.category),
    ['admin', 'sucursal', 'colaborador']
  );

  const summary = summarizeOnlinePresenceByCategory(active);
  assert.equal(summary.total, 3);
  assert.equal(summary.admin, 1);
  assert.equal(summary.sucursal, 1);
  assert.equal(summary.colaborador, 1);
  assert.equal(summary.encargado, 0);
});

test('resolvePresenceViewLabel and formatPresenceRelativeTime return Spanish labels', () => {
  assert.equal(resolvePresenceViewLabel('sales'), 'Módulo Venta');
  assert.equal(resolvePresenceViewLabel('costs'), 'Módulo Costos');
  assert.equal(resolvePresenceViewLabel('finance'), 'Módulo Finanzas');
  assert.equal(resolvePresenceViewLabel('accounting'), 'Módulo Contabilidad');
  assert.equal(formatPresenceRelativeTime(100_000, 115_000), 'Activo ahora');
  assert.equal(formatPresenceRelativeTime(100_000, 165_000), 'Hace 1 min');
});
