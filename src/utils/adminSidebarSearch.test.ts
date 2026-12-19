import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAdminSidebarCategories } from './adminSidebarSearch';

const SAMPLE_CATEGORIES = [
  {
    id: 'finance',
    title: 'Finanzas & Costos',
    tabs: [
      { key: 'prices', label: 'Precios & Descuentos' },
      { key: 'cost_categories', label: 'Caja Chica & Costos' },
    ],
  },
  {
    id: 'site_config',
    title: 'Configuración del Sitio',
    tabs: [
      { key: 'theme', label: 'Logo & Estilos Visuales' },
      { key: 'notifications', label: 'Notificaciones' },
    ],
  },
  {
    id: 'users_security',
    title: 'Usuarios & Seguridad',
    tabs: [
      { key: 'permissions', label: 'Permisos & Roles' },
      { key: 'security', label: 'Seguridad & 2FA' },
    ],
  },
  {
    id: 'audit_analytics',
    title: 'Auditoría & Analítica',
    tabs: [
      { key: 'audit_logs', label: 'Registro de Auditoría' },
      { key: 'analytics', label: 'Métricas & Estadísticas' },
    ],
  },
  {
    id: 'system_updates_group',
    title: 'Sistema & Novedades',
    tabs: [{ key: 'system_updates', label: 'Actualizaciones & Novedades' }],
  },
];

test('matches accent-insensitive labels and Spanish keywords/synonyms', () => {
  const byRetiros = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'retiros');
  assert.equal(byRetiros.length, 1);
  assert.equal(byRetiros[0].tabs[0].key, 'cost_categories');
  assert.equal(byRetiros[0].tabs[0].matchedKeyword, 'retiros');

  const byHerradura = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'herradura');
  assert.equal(byHerradura.length, 1);
  assert.equal(byHerradura[0].tabs[0].key, 'theme');
  assert.equal(byHerradura[0].tabs[0].matchedKeyword, 'herradura');

  const byAuditoria = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'auditoria');
  assert.equal(byAuditoria.length, 1);
  assert.equal(byAuditoria[0].tabs[0].key, 'audit_logs');
  assert.equal(byAuditoria[0].tabs[0].matchedKeyword, undefined);

  const byEnLinea = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'en linea');
  assert.equal(byEnLinea.length, 1);
  assert.equal(byEnLinea[0].tabs[0].key, 'audit_logs');
  assert.equal(byEnLinea[0].tabs[0].matchedKeyword, 'en linea');
});

test('supports multi-word AND queries and finds Actualizaciones', () => {
  const byFondoFijo = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'fondo fijo');
  assert.equal(byFondoFijo.length, 1);
  assert.equal(byFondoFijo[0].tabs[0].key, 'cost_categories');

  const byManual = filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'actualizacion manual');
  assert.equal(byManual.length, 1);
  assert.equal(byManual[0].tabs[0].key, 'system_updates');
});

test('returns empty array when nothing matches and full list on empty query', () => {
  assert.deepEqual(filterAdminSidebarCategories(SAMPLE_CATEGORIES, 'zzzz-inexistente'), []);
  assert.equal(filterAdminSidebarCategories(SAMPLE_CATEGORIES, '   ').length, SAMPLE_CATEGORIES.length);
});
