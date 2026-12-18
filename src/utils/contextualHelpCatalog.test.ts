import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTEXTUAL_HELP_GUIDES,
  HelpModuleKey,
  HelpNavPermissions,
  canNavigateToHelpTarget,
  filterGuideForRole,
  getModuleGuides,
  resolveHelpGuide,
} from './contextualHelpCatalog';

const ALL_MODULES: HelpModuleKey[] = [
  'hub',
  'sales',
  'crm',
  'costs',
  'pricing',
  'rrhh',
  'dashboards',
  'contacts',
  'chat',
  'admin',
];

const ALL_SALES_TABS = [
  'carga_publico',
  'carga_empresas',
  'carga_no_venta',
  'control_cierres',
  'cuenta_corriente',
  'base_general',
  'base_no_ventas',
  'liq_colaborador',
];

test('every one of the 10 internal modules resolves to a dedicated guide with steps and connections', () => {
  for (const mod of ALL_MODULES) {
    const guide = resolveHelpGuide(mod);
    assert.equal(guide.module, mod, `expected guide.module === ${mod}`);
    assert.ok(guide.screenTitle.length > 0);
    assert.ok(guide.flowSteps.length > 0, `expected flowSteps for ${mod}`);
    assert.ok(guide.buttons.length > 0, `expected buttons for ${mod}`);
    assert.ok(guide.connections.length > 0, `expected connections for ${mod}`);
    assert.ok(guide.spotlightSteps.length > 0, `expected spotlightSteps for ${mod}`);
  }
});

test('all 8 Ventas sub-tabs resolve to their exact dedicated sub-guide', () => {
  for (const subTab of ALL_SALES_TABS) {
    const guide = resolveHelpGuide('sales', subTab);
    assert.equal(guide.module, 'sales');
    assert.equal(guide.subTab, subTab, `expected exact sales subTab guide for ${subTab}`);
  }
});

test('unknown or aliased sub-tabs fall back gracefully without crashing', () => {
  const crmBoard = resolveHelpGuide('crm', 'board');
  assert.equal(crmBoard.module, 'crm');
  assert.equal(crmBoard.subTab, 'overview');

  const adminUnknown = resolveHelpGuide('admin', 'some_unlisted_tab');
  assert.equal(adminUnknown.module, 'admin');
  assert.equal(adminUnknown.id, 'admin:main');

  const adminCostCats = resolveHelpGuide('admin', 'cost_categories');
  assert.equal(adminCostCats.id, 'admin:cost_categories');
});

test('filterGuideForRole hides admin-only items for branch staff and renumbers flow steps cleanly', () => {
  const baseGeneralRaw = resolveHelpGuide('sales', 'base_general');
  const staffVersion = filterGuideForRole(baseGeneralRaw, false);
  const adminVersion = filterGuideForRole(baseGeneralRaw, true);

  // Admin sees Detectar Duplicados; branch staff does not
  assert.ok(adminVersion.buttons.some((b) => b.id === 'bg-dups'));
  assert.ok(!staffVersion.buttons.some((b) => b.id === 'bg-dups'));

  // Renumbered cleanly starting from 1 with no gaps
  staffVersion.flowSteps.forEach((step, idx) => {
    assert.equal(step.stepNumber, idx + 1);
  });

  // Hub hides Editar button and Panel de Control connection for non-admin
  const hubStaff = filterGuideForRole(resolveHelpGuide('hub'), false);
  assert.ok(!hubStaff.buttons.some((b) => b.id === 'hub-edit'));
  assert.ok(!hubStaff.connections.some((c) => c.navigateTo.module === 'admin'));
});

test('getModuleGuides returns all 8 sub-guides for sales', () => {
  const guides = getModuleGuides('sales', true);
  assert.equal(guides.length, 8);
});

test('canNavigateToHelpTarget enforces permission flags accurately', () => {
  const restricted: HelpNavPermissions = {
    canSeeSales: true,
    canSeeCRM: true,
    canSeeCosts: false,
    canSeePricing: false,
    canSeeRRHH: true,
    canSeeDashboards: false,
    canSeeContacts: true,
    canSeeAdmin: false,
    canSeeChat: true,
  };

  assert.equal(canNavigateToHelpTarget({ module: 'hub' }, restricted), true);
  assert.equal(canNavigateToHelpTarget({ module: 'sales', subTab: 'base_general' }, restricted), true);
  assert.equal(canNavigateToHelpTarget({ module: 'costs', subTab: 'petty_cash' }, restricted), false);
  assert.equal(canNavigateToHelpTarget({ module: 'admin', subTab: 'cost_categories' }, restricted), false);
});

test('all guide IDs are unique across the entire catalog', () => {
  const ids = CONTEXTUAL_HELP_GUIDES.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
});
