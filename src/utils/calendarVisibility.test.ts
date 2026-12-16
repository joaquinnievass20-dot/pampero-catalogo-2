import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BranchLocation,
  CRMCalendarEvent,
  CRMOrder,
  EmployeeAccount,
  LeadVisit,
  UserSession,
} from '../types';
import {
  canViewCalendarCustomEvent,
  canViewCalendarOrder,
  canViewCalendarVisit,
  matchesCalendarBranchFilter,
  resolveCalendarAccessScope,
} from './calendarVisibility';

const DEFAULT_BRANCHES: BranchLocation[] = [
  {
    id: 'br-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'San Martín 1234',
    city: 'Ciudad de Mendoza',
    phone: '261-1111111',
    isPrimary: true,
  },
  {
    id: 'br-maipu',
    name: 'Pampero Maipú',
    address: 'Ozamis 500',
    city: 'Maipú',
    phone: '261-2222222',
    isPrimary: false,
  },
  {
    id: 'br-lujan',
    name: 'Pampero Luján de Cuyo',
    address: 'San Martín 800',
    city: 'Luján de Cuyo',
    phone: '261-3333333',
    isPrimary: false,
  },
];

const EMPLOYEES: EmployeeAccount[] = [
  {
    id: 'emp-admin2',
    name: 'Jeremias Nievas',
    email: 'jeremias@pampero.com',
    role: 'employee',
    sellerRole: 'admin',
    branch: 'Todas',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-encargado',
    name: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Pampero Ciudad de Mendoza',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-suc-ciudad',
    name: 'Suc. Ciudad',
    email: 'ciudad@pampero.com',
    role: 'employee',
    sellerRole: 'local',
    isBranchAccount: true,
    branch: 'Pampero Ciudad de Mendoza',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-ciudad-staff',
    name: 'Romina Geminian',
    email: 'romina@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    crmScope: 'branch_only',
    branch: 'Pampero Ciudad de Mendoza',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-suc-maipu',
    name: 'Suc. Maipú',
    email: 'maipu@pampero.com',
    role: 'employee',
    sellerRole: 'local',
    isBranchAccount: true,
    branch: 'Pampero Maipú',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-maipu-local',
    name: 'Carolina Gomez',
    email: 'carolina@pampero.com',
    role: 'employee',
    sellerRole: 'local',
    branch: 'Pampero Maipú',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-maipu-staff',
    name: 'Dana Fernandez',
    email: 'dana@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    crmScope: 'branch_only',
    branch: 'Pampero Maipú',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-maipu-own',
    name: 'Luz Bertolo',
    email: 'luz@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    crmScope: 'own_only',
    branch: 'Pampero Maipú',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-suc-lujan',
    name: 'Suc. Luján',
    email: 'lujan@pampero.com',
    role: 'employee',
    sellerRole: 'local',
    isBranchAccount: true,
    branch: 'Pampero Luján de Cuyo',
    active: true,
    allowedTabs: ['crm'],
    createdAt: '2026-01-01T00:00:00Z',
  },
];

describe('calendarVisibility — resolveCalendarAccessScope', () => {
  it('allows Master Admin and second Admin to view all branches', () => {
    const masterScope = resolveCalendarAccessScope({
      userSession: {
        id: 'master',
        name: 'Joaquin Nievas',
        email: 'joaquinnievass20@gmail.com',
        role: 'admin',
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(masterScope.canViewAllBranches, true);
    assert.equal(masterScope.isAdmin, true);
    assert.equal(masterScope.allowedBranchOptions.length, 3);

    const admin2Scope = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-admin2',
        name: 'Jeremias Nievas',
        email: 'jeremias@pampero.com',
        role: 'admin',
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(admin2Scope.canViewAllBranches, true);
    assert.equal(admin2Scope.isAdmin, true);
    assert.equal(admin2Scope.allowedBranchOptions.length, 3);
  });

  it('allows Encargado General to view all branches', () => {
    const scope = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-encargado',
        name: 'Agustín Abatte',
        email: 'agustin@pampero.com',
        role: 'employee',
        sellerRole: 'encargado',
        branch: 'Pampero Ciudad de Mendoza',
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(scope.canViewAllBranches, true);
    assert.equal(scope.isEncargado, true);
    assert.equal(scope.allowedBranchOptions.length, 3);
  });

  it('allows Casa Central (Ciudad PC and Ciudad staff) to view all branches by default', () => {
    const ciudadPc = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-suc-ciudad',
        name: 'Suc. Ciudad',
        email: 'ciudad@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        branch: 'Pampero Ciudad de Mendoza',
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(ciudadPc.canViewAllBranches, true);
    assert.equal(ciudadPc.isHeadquarters, true);
    assert.equal(ciudadPc.allowedBranchOptions.length, 3);

    const ciudadStaff = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-ciudad-staff',
        name: 'Romina Geminian',
        email: 'romina@pampero.com',
        role: 'employee',
        sellerRole: 'vendedor',
        crmScope: 'branch_only',
        branch: 'Pampero Ciudad de Mendoza',
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(ciudadStaff.canViewAllBranches, true);
    assert.equal(ciudadStaff.isHeadquarters, true);
    assert.equal(ciudadStaff.allowedBranchOptions.length, 3);
  });

  it('strictly locks Maipú accounts (Sucursal PC, local manager, branch_only, own_only) to Pampero Maipú', () => {
    const sessions: UserSession[] = [
      {
        id: 'emp-suc-maipu',
        name: 'Suc. Maipú',
        email: 'maipu@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        branch: 'Pampero Maipú',
      },
      {
        id: 'emp-maipu-local',
        name: 'Carolina Gomez',
        email: 'carolina@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        branch: 'Pampero Maipú',
      },
      {
        id: 'emp-maipu-staff',
        name: 'Dana Fernandez',
        email: 'dana@pampero.com',
        role: 'employee',
        sellerRole: 'vendedor',
        crmScope: 'branch_only',
        branch: 'Pampero Maipú',
      },
      {
        id: 'emp-maipu-own',
        name: 'Luz Bertolo',
        email: 'luz@pampero.com',
        role: 'employee',
        sellerRole: 'vendedor',
        crmScope: 'own_only',
        branch: 'Pampero Maipú',
      },
    ];

    for (const s of sessions) {
      const scope = resolveCalendarAccessScope({
        userSession: s,
        employees: EMPLOYEES,
        branches: DEFAULT_BRANCHES,
      });
      assert.equal(scope.canViewAllBranches, false, `Expected ${s.name} to be branch-locked`);
      assert.equal(scope.isHeadquarters, false, `Expected ${s.name} not to be HQ`);
      assert.equal(scope.lockedBranch, 'Pampero Maipú');
      assert.deepEqual(scope.allowedBranchOptions, ['Pampero Maipú']);
    }
  });

  it('strictly locks Luján PC even if session branch string is missing', () => {
    const scope = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-suc-lujan',
        name: 'Suc. Luján',
        email: 'lujan@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
      },
      employees: EMPLOYEES,
      branches: DEFAULT_BRANCHES,
    });
    assert.equal(scope.canViewAllBranches, false);
    assert.equal(scope.lockedBranch, 'Pampero Luján de Cuyo');
    assert.deepEqual(scope.allowedBranchOptions, ['Pampero Luján de Cuyo']);
  });

  it('dynamically updates calendar global access when Casa Central (isPrimary) changes to Maipú', () => {
    const maipuPrimaryBranches: BranchLocation[] = DEFAULT_BRANCHES.map((b) => ({
      ...b,
      isPrimary: b.id === 'br-maipu',
    }));

    const maipuPc = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-suc-maipu',
        name: 'Suc. Maipú',
        email: 'maipu@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        branch: 'Pampero Maipú',
      },
      employees: EMPLOYEES,
      branches: maipuPrimaryBranches,
    });
    assert.equal(maipuPc.canViewAllBranches, true);
    assert.equal(maipuPc.isHeadquarters, true);
    assert.equal(maipuPc.allowedBranchOptions.length, 3);

    const ciudadPc = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-suc-ciudad',
        name: 'Suc. Ciudad',
        email: 'ciudad@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        branch: 'Pampero Ciudad de Mendoza',
      },
      employees: EMPLOYEES,
      branches: maipuPrimaryBranches,
    });
    assert.equal(ciudadPc.canViewAllBranches, false);
    assert.equal(ciudadPc.isHeadquarters, false);
    assert.equal(ciudadPc.lockedBranch, 'Pampero Ciudad de Mendoza');
    assert.deepEqual(ciudadPc.allowedBranchOptions, ['Pampero Ciudad de Mendoza']);
  });
});

describe('calendarVisibility — visits, orders, custom events & branch filter', () => {
  const maipuLocalScope = resolveCalendarAccessScope({
    userSession: {
      id: 'emp-maipu-local',
      name: 'Carolina Gomez',
      email: 'carolina@pampero.com',
      role: 'employee',
      sellerRole: 'local',
      branch: 'Pampero Maipú',
    },
    employees: EMPLOYEES,
    branches: DEFAULT_BRANCHES,
  });

  const maipuOwnScope = resolveCalendarAccessScope({
    userSession: {
      id: 'emp-maipu-own',
      name: 'Luz Bertolo',
      email: 'luz@pampero.com',
      role: 'employee',
      sellerRole: 'vendedor',
      crmScope: 'own_only',
      branch: 'Pampero Maipú',
    },
    employees: EMPLOYEES,
    branches: DEFAULT_BRANCHES,
  });

  const lujanPcScope = resolveCalendarAccessScope({
    userSession: {
      id: 'emp-suc-lujan',
      name: 'Suc. Luján',
      email: 'lujan@pampero.com',
      role: 'employee',
      sellerRole: 'local',
      isBranchAccount: true,
      branch: 'Pampero Luján de Cuyo',
    },
    employees: EMPLOYEES,
    branches: DEFAULT_BRANCHES,
  });

  const ciudadHqScope = resolveCalendarAccessScope({
    userSession: {
      id: 'emp-suc-ciudad',
      name: 'Suc. Ciudad',
      email: 'ciudad@pampero.com',
      role: 'employee',
      sellerRole: 'local',
      isBranchAccount: true,
      branch: 'Pampero Ciudad de Mendoza',
    },
    employees: EMPLOYEES,
    branches: DEFAULT_BRANCHES,
  });

  it('hides other-branch and branchless visits/orders from Maipú & Luján, while allowing HQ', () => {
    const ciudadVisit = {
      id: 'v-ciudad',
      date: '2026-12-16',
      companyName: 'Bodega Ciudad',
      branch: 'Pampero Ciudad de Mendoza',
      seller: 'Romina Geminian',
    } as unknown as LeadVisit;
    const maipuVisitOwn = {
      id: 'v-maipu-luz',
      date: '2026-12-16',
      companyName: 'Finca Maipú',
      branch: 'Pampero Maipú',
      seller: 'Luz Bertolo',
    } as unknown as LeadVisit;
    const maipuVisitOther = {
      id: 'v-maipu-dana',
      date: '2026-12-16',
      companyName: 'Taller Maipú',
      branch: 'Pampero Maipú',
      seller: 'Dana Fernandez',
    } as unknown as LeadVisit;
    const noBranchVisit = {
      id: 'v-none',
      date: '2026-12-16',
      companyName: 'Sin Sucursal',
      branch: '',
      seller: 'Romina Geminian',
    } as unknown as LeadVisit;

    assert.equal(canViewCalendarVisit(ciudadVisit, maipuLocalScope), false);
    assert.equal(canViewCalendarVisit(ciudadVisit, lujanPcScope), false);
    assert.equal(canViewCalendarVisit(noBranchVisit, maipuLocalScope), false);
    assert.equal(canViewCalendarVisit(maipuVisitOwn, maipuLocalScope), true);
    assert.equal(canViewCalendarVisit(maipuVisitOther, maipuLocalScope), true);

    // own_only Maipú user sees only her own Maipú visits
    assert.equal(canViewCalendarVisit(maipuVisitOwn, maipuOwnScope), true);
    assert.equal(canViewCalendarVisit(maipuVisitOther, maipuOwnScope), false);
    assert.equal(canViewCalendarVisit(ciudadVisit, maipuOwnScope), false);

    // Ciudad (Casa Central) sees all locales
    assert.equal(canViewCalendarVisit(ciudadVisit, ciudadHqScope), true);
    assert.equal(canViewCalendarVisit(maipuVisitOwn, ciudadHqScope), true);

    const ciudadOrder = {
      id: 'o-ciudad',
      clientName: 'Empresa Ciudad',
      branch: 'Pampero Ciudad de Mendoza',
      seller: 'Romina Geminian',
    } as unknown as CRMOrder;
    const maipuOrder = {
      id: 'o-maipu',
      clientName: 'Empresa Maipú',
      branch: 'Pampero Maipú',
      seller: 'Luz Bertolo',
    } as unknown as CRMOrder;

    assert.equal(canViewCalendarOrder(ciudadOrder, maipuLocalScope), false);
    assert.equal(canViewCalendarOrder(ciudadOrder, lujanPcScope), false);
    assert.equal(canViewCalendarOrder(maipuOrder, maipuLocalScope), true);
    assert.equal(canViewCalendarOrder(maipuOrder, maipuOwnScope), true);
    assert.equal(canViewCalendarOrder(maipuOrder, ciudadHqScope), true);
    assert.equal(canViewCalendarOrder(ciudadOrder, ciudadHqScope), true);
  });

  it('blocks other-branch auto reminders (REM-VIS/REM-ORD/REM-INV) and branch events from Maipú & Luján', () => {
    const autoCiudadVisitReminder: CRMCalendarEvent = {
      id: 'REM-VIS-123',
      title: 'Seguimiento visita Bodega Ciudad',
      date: '2026-12-18',
      eventType: 'seguimiento',
      branch: 'Pampero Ciudad de Mendoza',
      visibilityType: 'all',
      createdBy: 'Sistema',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const ciudadBranchEvent: CRMCalendarEvent = {
      id: 'EVT-ciudad-1',
      title: 'Control stock Ciudad',
      date: '2026-12-18',
      eventType: 'otro',
      branch: 'Pampero Ciudad de Mendoza',
      visibilityType: 'branch',
      createdBy: 'Romina Geminian',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const invoiceDueAllBranches: CRMCalendarEvent = {
      id: 'REM-INV-999',
      title: 'Vencimiento Factura Proveedor',
      date: '2026-12-20',
      eventType: 'vencimiento',
      branch: 'Todas',
      visibilityType: 'all',
      createdBy: 'Sistema',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const companyWideManualEvent: CRMCalendarEvent = {
      id: 'EVT-general-1',
      title: 'Reunión general de fin de año',
      date: '2026-12-22',
      eventType: 'reunion',
      branch: 'Todas',
      visibilityType: 'all',
      createdBy: 'Joaquin Nievas',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    // Maipú local manager & Luján PC MUST NOT see Ciudad reminders, Ciudad branch events, or generic invoice reminders
    assert.equal(canViewCalendarCustomEvent(autoCiudadVisitReminder, maipuLocalScope), false);
    assert.equal(canViewCalendarCustomEvent(autoCiudadVisitReminder, lujanPcScope), false);
    assert.equal(canViewCalendarCustomEvent(ciudadBranchEvent, maipuLocalScope), false);
    assert.equal(canViewCalendarCustomEvent(ciudadBranchEvent, lujanPcScope), false);
    assert.equal(canViewCalendarCustomEvent(invoiceDueAllBranches, maipuLocalScope), false);
    assert.equal(canViewCalendarCustomEvent(invoiceDueAllBranches, lujanPcScope), false);

    // Company-wide manual event with branch='Todas' remains visible to all branches
    assert.equal(canViewCalendarCustomEvent(companyWideManualEvent, maipuLocalScope), true);
    assert.equal(canViewCalendarCustomEvent(companyWideManualEvent, lujanPcScope), true);

    // Casa Central (Ciudad) sees all of them
    assert.equal(canViewCalendarCustomEvent(autoCiudadVisitReminder, ciudadHqScope), true);
    assert.equal(canViewCalendarCustomEvent(ciudadBranchEvent, ciudadHqScope), true);
    assert.equal(canViewCalendarCustomEvent(invoiceDueAllBranches, ciudadHqScope), true);
  });

  it('enforces locked branch in matchesCalendarBranchFilter even when selectedBranchFilter is "todos"', () => {
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'visit', branch: 'Pampero Ciudad de Mendoza' },
        'todos',
        maipuLocalScope
      ),
      false
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'visit', branch: 'Pampero Maipú' },
        'todos',
        maipuLocalScope
      ),
      true
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'holiday', branch: 'Nacional' },
        'todos',
        maipuLocalScope
      ),
      true
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'holiday', branch: 'Mendoza' },
        'todos',
        maipuLocalScope
      ),
      true
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'holiday', branch: 'Pampero Ciudad de Mendoza' },
        'todos',
        maipuLocalScope
      ),
      false
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'holiday', branch: 'Pampero Maipú' },
        'todos',
        maipuLocalScope
      ),
      true
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'task', branch: 'Pampero Ciudad de Mendoza', targetBranches: ['Pampero Ciudad de Mendoza'] },
        'todos',
        maipuLocalScope
      ),
      false
    );
    assert.equal(
      matchesCalendarBranchFilter(
        { source: 'task', branch: 'Pampero Ciudad de Mendoza', targetBranches: ['Pampero Maipú'] },
        'todos',
        maipuLocalScope
      ),
      true
    );
  });

  it('locks Suc. Maipú via sellerName even if stale crmScope="all" is present, strips generic viewerNames, and blocks branchless REM-* or Luján events', () => {
    const staleMaipuEmployees: EmployeeAccount[] = [
      ...EMPLOYEES.filter((e) => e.id !== 'emp-suc-maipu'),
      {
        id: 'emp-suc-maipu',
        name: 'Suc. Maipú',
        email: 'maipu@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        crmScope: 'all', // stale misconfiguration must NOT unlock non-HQ branch PC
        branch: 'Pampero Maipú',
        active: true,
        allowedTabs: ['crm'],
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    const scope = resolveCalendarAccessScope({
      userSession: {
        id: 'emp-suc-maipu',
        sellerName: 'Suc. Maipú',
        email: 'maipu@pampero.com',
        role: 'employee',
        sellerRole: 'local',
        isBranchAccount: true,
        crmScope: 'all',
        branch: 'Pampero Maipú',
      } as unknown as UserSession,
      employees: staleMaipuEmployees,
      branches: DEFAULT_BRANCHES,
    });

    assert.equal(scope.canViewAllBranches, false);
    assert.equal(scope.lockedBranch, 'Pampero Maipú');
    assert.deepEqual(scope.allowedBranchOptions, ['Pampero Maipú']);
    assert.equal(scope.viewerNames.includes('general'), false);
    assert.equal(scope.viewerNames.includes('sistema'), false);

    const lujanReminder: CRMCalendarEvent = {
      id: 'REM-VIS-lujan-1',
      title: '[Recordatorio seguimiento] Cliente Luján',
      date: '2026-12-18',
      eventType: 'seguimiento',
      branch: 'Pampero Luján de Cuyo',
      visibilityType: 'all',
      createdBy: 'Suc. Maipú', // even if creator matched accidentally, another branch's event must stay blocked
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const branchlessReminder: CRMCalendarEvent = {
      id: 'REM-VIS-orphan',
      title: '[Recordatorio seguimiento] Sin sucursal',
      date: '2026-12-18',
      eventType: 'seguimiento',
      branch: '',
      visibilityType: 'all',
      createdBy: 'Sistema',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const maipuOwnReminder: CRMCalendarEvent = {
      id: 'REM-VIS-maipu-1',
      title: '[Recordatorio seguimiento] Cliente Maipú',
      date: '2026-12-18',
      eventType: 'seguimiento',
      branch: 'Pampero Maipú',
      visibilityType: 'branch',
      createdBy: 'Sistema',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    assert.equal(canViewCalendarCustomEvent(lujanReminder, scope), false);
    assert.equal(canViewCalendarCustomEvent(branchlessReminder, scope), false);
    assert.equal(canViewCalendarCustomEvent(maipuOwnReminder, scope), true);
  });
});

