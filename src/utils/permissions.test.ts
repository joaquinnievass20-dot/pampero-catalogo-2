import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_COSTS_TAB_KEYS,
  ALL_CRM_STANDARD_TAB_KEYS,
  ALL_DASHBOARD_SECTION_KEYS,
  ALL_FINANCE_TAB_KEYS,
  ALL_PRICING_TAB_KEYS,
  ALL_SALES_TAB_KEYS,
  NON_MASTER_PANEL_TAB_KEYS,
  buildFullAdminPermissionsSnapshot,
  canManageRRHH,
  getCostsAllowedTabs,
  getCrmAllowedTabs,
  getDashboardsAllowedSections,
  getEmployeePanelTabs,
  getFinanceAllowedTabs,
  getPricingAllowedTabs,
  getSalesAllowedTabs,
  hasAccountingAccess,
  hasAdminPanelAccess,
  hasContactsAccess,
  hasCostsAccess,
  hasCRMAccess,
  hasDashboardsAccess,
  hasFinanceAccess,
  hasPricingAccess,
  hasRRHHAccess,
  hasSalesAccess,
  isCustomRestrictedAdmin,
  isMasterAdminUserSession,
} from './permissions';
import type { UserSession } from '../types';

test('Master Admin Joaquín Nievas ALWAYS keeps full access including security even if customPermissionsConfigured is set', () => {
  const master: UserSession = {
    id: 'admin-master',
    role: 'admin',
    email: 'joaquinnievass20@gmail.com',
    customPermissionsConfigured: true,
    allowedTabs: [],
    crmTabs: [],
    costsTabs: [],
    costsTabsConfigured: true,
    financeTabs: [],
    financeTabsConfigured: true,
    salesTabs: [],
    salesTabsConfigured: true,
    pricingTabs: [],
    pricingTabsConfigured: true,
    dashboardSections: [],
    dashboardsConfigured: true,
    panelTabsConfigured: true,
    rrhhConfigured: true,
    canManageRRHH: false,
  };

  assert.equal(isMasterAdminUserSession(master), true);
  assert.equal(isCustomRestrictedAdmin(master), false);
  assert.equal(hasAdminPanelAccess(master), true);
  assert.equal(getEmployeePanelTabs(master).includes('security'), true);
  assert.equal(hasCRMAccess(master), true);
  assert.deepEqual(getCrmAllowedTabs(master), ALL_CRM_STANDARD_TAB_KEYS);
  assert.equal(hasRRHHAccess(master), true);
  assert.equal(canManageRRHH(master), true);
  assert.equal(hasCostsAccess(master), true);
  assert.equal(hasFinanceAccess(master), true);
  assert.equal(hasAccountingAccess(master), true);
  assert.equal(hasContactsAccess(master), true);
  assert.equal(hasSalesAccess(master), true);
  assert.equal(hasPricingAccess(master), true);
  assert.equal(hasDashboardsAccess(master), true);
});

test('Uncustomized non-master Admin (e.g. Gustavo Nievas) keeps full access by default except master-only tabs', () => {
  const gustavo: UserSession = {
    id: 'admin-gustavo',
    role: 'admin',
    email: 'gustavo@pamperomaipu.com.ar',
  };

  assert.equal(isMasterAdminUserSession(gustavo), false);
  assert.equal(isCustomRestrictedAdmin(gustavo), false);
  assert.equal(hasAdminPanelAccess(gustavo), true);
  assert.deepEqual(getEmployeePanelTabs(gustavo), NON_MASTER_PANEL_TAB_KEYS);
  assert.equal(getEmployeePanelTabs(gustavo).includes('security'), false);
  assert.deepEqual(getCrmAllowedTabs(gustavo), ALL_CRM_STANDARD_TAB_KEYS);
  assert.deepEqual(getSalesAllowedTabs(gustavo), ALL_SALES_TAB_KEYS);
  assert.deepEqual(getPricingAllowedTabs(gustavo), ALL_PRICING_TAB_KEYS);
  assert.deepEqual(getCostsAllowedTabs(gustavo), ALL_COSTS_TAB_KEYS);
  assert.deepEqual(getFinanceAllowedTabs(gustavo), ALL_FINANCE_TAB_KEYS);
  assert.deepEqual(getDashboardsAllowedSections(gustavo), ALL_DASHBOARD_SECTION_KEYS);
  assert.equal(hasAccountingAccess(gustavo), true);
  assert.equal(hasContactsAccess(gustavo), true);
  assert.equal(hasRRHHAccess(gustavo), true);
  assert.equal(canManageRRHH(gustavo), true);
});

test('Custom-restricted non-master Admin enforces granular module, sub-tab, and Panel de Control restrictions', () => {
  const fullSnap = buildFullAdminPermissionsSnapshot();
  const restrictedGustavo: UserSession = {
    id: 'admin-gustavo',
    role: 'admin',
    email: 'gustavo@pamperomaipu.com.ar',
    ...fullSnap,
    // Remove Contabilidad, RRHH, and restrict Ventas, Finanzas, CRM, and Panel de Control
    allowedTabs: [
      'crm',
      'costs',
      'finance',
      'sales',
      'pricing',
      'dashboards',
      'products',
      'prices',
    ],
    crmTabs: ['board', 'tasks'],
    salesTabs: ['carga_publico', 'bases'],
    financeTabs: ['overview', 'cc_clients'],
    dashboardSections: ['resumen', 'ventas'],
    canManageRRHH: false,
    canControlTasks: false,
  };

  assert.equal(isCustomRestrictedAdmin(restrictedGustavo), true);

  // Kept modules & sub-tabs
  assert.equal(hasCRMAccess(restrictedGustavo), true);
  assert.deepEqual(getCrmAllowedTabs(restrictedGustavo), ['board', 'tasks']);
  assert.equal(hasSalesAccess(restrictedGustavo), true);
  assert.deepEqual(getSalesAllowedTabs(restrictedGustavo), ['carga_publico', 'bases']);
  assert.equal(hasFinanceAccess(restrictedGustavo), true);
  assert.deepEqual(getFinanceAllowedTabs(restrictedGustavo), ['overview', 'cc_clients']);
  assert.equal(hasDashboardsAccess(restrictedGustavo), true);
  assert.deepEqual(getDashboardsAllowedSections(restrictedGustavo), ['resumen', 'ventas']);
  assert.equal(hasAdminPanelAccess(restrictedGustavo), true);
  assert.deepEqual(getEmployeePanelTabs(restrictedGustavo), ['products', 'prices']);

  // Removed modules
  assert.equal(hasAccountingAccess(restrictedGustavo), false);
  assert.equal(hasContactsAccess(restrictedGustavo), false);
  assert.equal(hasRRHHAccess(restrictedGustavo), false);
  assert.equal(canManageRRHH(restrictedGustavo), false);
});

test('Removing all Panel de Control tabs from a custom Admin hides Panel de Control completely', () => {
  const fullSnap = buildFullAdminPermissionsSnapshot();
  const noPanelAdmin: UserSession = {
    id: 'admin-jere',
    role: 'admin',
    email: 'jerenievas18@gmail.com',
    ...fullSnap,
    allowedTabs: ['crm', 'sales', 'pricing'],
    panelTabsConfigured: true,
  };

  assert.deepEqual(getEmployeePanelTabs(noPanelAdmin), []);
  assert.equal(hasAdminPanelAccess(noPanelAdmin), false);
});
