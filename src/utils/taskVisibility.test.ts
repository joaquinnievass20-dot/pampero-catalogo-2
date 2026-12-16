import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BranchLocation,
  CRMTask,
  EmployeeAccount,
  RegisteredUser,
  UserSession,
} from '../types';
import {
  canUserViewTask,
  classifyTaskVisibility,
  filterAssigneeOptionsForViewer,
  filterVisibleTasksForUser,
  getTaskVisibilityBadge,
  resolveTaskViewerContext,
} from './taskVisibility';
import { canCollaboratorModifyTask } from './taskResponsibles';
import { collectRealStaffAccounts } from './teamAccountsRules';

const defaultBranches: BranchLocation[] = [
  { id: 'br-ciudad', name: 'Pampero Ciudad de Mendoza', address: 'Av. San Martín', phone: '261-0001', isPrimary: true },
  { id: 'br-maipu', name: 'Pampero Maipú', address: 'Ozamis 123', phone: '261-0002', isPrimary: false },
  { id: 'br-lujan', name: 'Pampero Luján de Cuyo', address: 'San Martín 456', phone: '261-0003', isPrimary: false },
];

const maipuHqBranches: BranchLocation[] = [
  { id: 'br-ciudad', name: 'Pampero Ciudad de Mendoza', address: 'Av. San Martín', phone: '261-0001', isPrimary: false },
  { id: 'br-maipu', name: 'Pampero Maipú', address: 'Ozamis 123', phone: '261-0002', isPrimary: true },
  { id: 'br-lujan', name: 'Pampero Luján de Cuyo', address: 'San Martín 456', phone: '261-0003', isPrimary: false },
];

const baseEmpFields = {
  allowedTabs: ['crm', 'catalog'],
  createdAt: '2026-01-01T00:00:00.000Z',
  active: true,
};

const employees: EmployeeAccount[] = [
  {
    ...baseEmpFields,
    id: 'emp-admin-2',
    name: 'Jeremías Nievas',
    sellerName: 'Jeremías Nievas',
    email: 'jeremias@pampero.com',
    role: 'employee',
    sellerRole: 'admin',
    branch: 'Todas',
  },
  {
    ...baseEmpFields,
    id: 'emp-enc-1',
    name: 'Carolina Gómez',
    sellerName: 'Carolina Gómez',
    email: 'carolina@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Todas',
  },
  {
    ...baseEmpFields,
    id: 'emp-enc-2',
    name: 'Ramiro Angelino',
    sellerName: 'Ramiro Angelino',
    email: 'ramiro@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Pampero Maipú',
  },
  {
    ...baseEmpFields,
    id: 'emp-ciudad-1',
    name: 'Romina Geminian',
    sellerName: 'Romina Geminian',
    email: 'romina@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Ciudad de Mendoza',
  },
  {
    ...baseEmpFields,
    id: 'emp-maipu-1',
    name: 'Agustín Abatte',
    sellerName: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
  },
  {
    ...baseEmpFields,
    id: 'emp-lujan-1',
    name: 'Luz Bertolo',
    sellerName: 'Luz Bertolo',
    email: 'luz@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Luján de Cuyo',
  },
  {
    ...baseEmpFields,
    id: 'pc-ciudad',
    name: 'Suc. Ciudad',
    sellerName: 'Suc. Ciudad',
    email: 'ciudad@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Ciudad de Mendoza',
    isBranchAccount: true,
  },
  {
    ...baseEmpFields,
    id: 'pc-maipu',
    name: 'Suc. Maipú',
    sellerName: 'Suc. Maipú',
    email: 'maipu@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
    isBranchAccount: true,
  },
  {
    ...baseEmpFields,
    id: 'pc-lujan',
    name: 'Suc. Luján',
    sellerName: 'Suc. Luján',
    email: 'lujan@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Luján de Cuyo',
    isBranchAccount: true,
  },
];

const registeredUsers: RegisteredUser[] = [
  {
    id: 'admin-master',
    name: 'Joaquín Nievas',
    email: 'joaquinnievass20@gmail.com',
    phone: '261-0000',
    role: 'admin',
    type: 'admin',
    branch: 'Todas',
    createdAt: '2026-01-01T00:00:00.000Z',
    status: 'active',
  },
];

const sessions: Record<string, UserSession> = {
  masterAdmin: {
    id: 'admin-master',
    name: 'Joaquín Nievas',
    email: 'joaquinnievass20@gmail.com',
    role: 'admin',
    branch: 'Todas',
  },
  secondAdmin: {
    id: 'emp-admin-2',
    name: 'Jeremías Nievas',
    email: 'jeremias@pampero.com',
    role: 'employee',
    sellerRole: 'admin',
    branch: 'Todas',
  },
  encargado: {
    id: 'emp-enc-1',
    name: 'Carolina Gómez',
    email: 'carolina@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Todas',
  },
  encargado2: {
    id: 'emp-enc-2',
    name: 'Ramiro Angelino',
    email: 'ramiro@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
    branch: 'Pampero Maipú',
  },
  ciudadPersonal: {
    id: 'emp-ciudad-1',
    name: 'Romina Geminian',
    sellerName: 'Romina Geminian',
    email: 'romina@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Ciudad de Mendoza',
  },
  maipuPersonal: {
    id: 'emp-maipu-1',
    name: 'Agustín Abatte',
    sellerName: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
  },
  maipuOwnOnly: {
    id: 'emp-maipu-1',
    name: 'Agustín Abatte',
    sellerName: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
    crmScope: 'own_only',
  },
  lujanPersonal: {
    id: 'emp-lujan-1',
    name: 'Luz Bertolo',
    sellerName: 'Luz Bertolo',
    email: 'luz@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Luján de Cuyo',
  },
  ciudadPC: {
    id: 'pc-ciudad',
    name: 'Suc. Ciudad',
    sellerName: 'Suc. Ciudad',
    email: 'ciudad@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Ciudad de Mendoza',
    isBranchAccount: true,
  },
  maipuPC: {
    id: 'pc-maipu',
    name: 'Suc. Maipú',
    sellerName: 'Suc. Maipú',
    email: 'maipu@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
    isBranchAccount: true,
  },
  lujanPC: {
    id: 'pc-lujan',
    name: 'Suc. Luján',
    sellerName: 'Suc. Luján',
    email: 'lujan@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Luján de Cuyo',
    isBranchAccount: true,
  },
};

function makeTask(overrides: Partial<CRMTask>): CRMTask {
  return {
    id: overrides.id || 'task-1',
    title: overrides.title || 'Tarea de prueba',
    importance: overrides.importance || 'media',
    columnId: overrides.columnId || 'pendiente',
    assignedTo: overrides.assignedTo ?? '',
    assignedToList: overrides.assignedToList,
    assignedToEmail: overrides.assignedToEmail,
    branch: overrides.branch ?? 'Pampero Ciudad de Mendoza',
    targetBranches: overrides.targetBranches,
    taskScope: overrides.taskScope ?? 'local',
    createdBy: overrides.createdBy || 'Joaquín Nievas',
    createdByEmail: overrides.createdByEmail || 'joaquinnievass20@gmail.com',
    progressPercent: 0,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
  };
}

const baseDir = {
  employees,
  registeredUsers,
  branches: defaultBranches,
};

test('Admin tasks are visible ONLY to Administradores (never Encargados, Casa Central, Suc. PCs or personal accounts)', () => {
  const adminTaskWithDefaultBranch = makeTask({
    id: 't-admin-1',
    title: 'Negociación con bancos',
    assignedTo: 'Joaquín Nievas',
    assignedToList: ['Joaquín Nievas'],
    branch: 'Pampero Ciudad de Mendoza', // default modal branch must NOT leak this task!
    taskScope: 'local',
  });

  const adminTaskWithTodas = makeTask({
    id: 't-admin-2',
    title: 'Revisión societaria',
    assignedTo: 'Jeremías Nievas',
    assignedToList: ['Jeremías Nievas'],
    branch: 'Todas',
  });

  const adminTaskNickname = makeTask({
    id: 't-admin-3',
    title: 'Pendiente personal Joaquín',
    assignedTo: 'JOAQUIN',
    branch: 'Pampero Maipú',
  });

  const allAdminTasks = [adminTaskWithDefaultBranch, adminTaskWithTodas, adminTaskNickname];

  for (const t of allAdminTasks) {
    assert.equal(classifyTaskVisibility(t, baseDir).tier, 'admin_only', `Task ${t.id} must be admin_only`);
    assert.equal(getTaskVisibilityBadge(t, baseDir).label, 'Solo Administradores');

    // Admins see it
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.masterAdmin }), true);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.secondAdmin }), true);

    // Everyone else is strictly blocked — even with crmScope: 'all' or Casa Central!
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.encargado, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.encargado2, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.ciudadPC, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.ciudadPersonal, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.maipuPC }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.maipuPersonal }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.lujanPC }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.lujanPersonal }), false);

    // Even on a shared Branch PC with Admin unlocked as activeOperator label, PC session stays branch_pc!
    assert.equal(
      canUserViewTask(t, {
        ...baseDir,
        userSession: sessions.ciudadPC,
        assignedSellerName: 'Joaquín Nievas',
      }),
      false
    );
  }
});

test('Encargado tasks (and Admin+Encargado tasks) are visible ONLY to Administradores and Encargados', () => {
  const encargadoTask = makeTask({
    id: 't-enc-1',
    title: 'Evaluación de desempeño mensual',
    assignedTo: 'Carolina Gómez',
    assignedToList: ['Carolina Gómez'],
    branch: 'Pampero Ciudad de Mendoza',
  });

  const adminAndEncargadoTask = makeTask({
    id: 't-enc-2',
    title: 'Definir objetivos trimestrales',
    assignedTo: 'Joaquín Nievas',
    assignedToList: ['Joaquín Nievas', 'Ramiro Angelino'],
    branch: 'Todas',
  });

  for (const t of [encargadoTask, adminAndEncargadoTask]) {
    assert.equal(classifyTaskVisibility(t, baseDir).tier, 'encargado_and_admin');
    assert.equal(getTaskVisibilityBadge(t, baseDir).label, 'Admin y Encargados');

    // Admins & Encargados see it
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.masterAdmin }), true);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.secondAdmin }), true);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.encargado }), true);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.encargado2 }), true);

    // Casa Central, Suc. PCs, and Personal accounts are strictly blocked
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.ciudadPC, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.ciudadPersonal, crmScope: 'all' }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.maipuPC }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.maipuPersonal }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.lujanPC }), false);
    assert.equal(canUserViewTask(t, { ...baseDir, userSession: sessions.lujanPersonal }), false);
  }
});

test('Sucursal tasks are visible to Admin, Encargados, Casa Central (Ciudad), own Suc. PC, and personal accounts of that sucursal only', () => {
  const maipuTask = makeTask({
    id: 't-suc-maipu',
    title: 'Reponer stock de bombachas',
    assignedTo: 'Pampero Maipú',
    assignedToList: ['Pampero Maipú'],
    branch: 'Pampero Maipú',
  });

  assert.equal(classifyTaskVisibility(maipuTask, baseDir).tier, 'branch_operational');

  // Admin & Encargados -> YES
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.masterAdmin }), true);
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.encargado }), true);

  // Casa Central (Ciudad by default) -> YES
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.ciudadPC }), true);
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.ciudadPersonal }), true);

  // Associated sucursal (Maipú PC & Maipú personal) -> YES
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.maipuPC }), true);
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.maipuPersonal }), true);

  // Other non-HQ sucursal (Luján PC & Luján personal) -> NO
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.lujanPC }), false);
  assert.equal(canUserViewTask(maipuTask, { ...baseDir, userSession: sessions.lujanPersonal }), false);
});

test('Individual employee tasks (personal_individual) are visible ONLY to assigned employee, their branch PC, Casa Central PC, Encargados, and Admins (NEVER to teammates)', () => {
  const employeesWithTeammate: EmployeeAccount[] = [
    ...employees,
    {
      ...baseEmpFields,
      id: 'emp-maipu-2',
      name: 'Guadalupe González',
      sellerName: 'Guadalupe González',
      email: 'guadalupe@pampero.com',
      role: 'employee',
      sellerRole: 'vendedor',
      branch: 'Pampero Maipú',
    },
  ];
  const guadaSession: UserSession = {
    id: 'emp-maipu-2',
    name: 'Guadalupe González',
    sellerName: 'Guadalupe González',
    email: 'guadalupe@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
    branch: 'Pampero Maipú',
  };
  const dirWithTeammate = {
    employees: employeesWithTeammate,
    registeredUsers,
    branches: defaultBranches,
  };

  // Individual task assigned strictly to Agustín Abatte (Maipú), even if modal default branch was Ciudad
  const agustinIndividualTask = makeTask({
    id: 't-ind-agustin',
    title: 'Llamar cliente particular de Agustín',
    assignedTo: 'Agustín Abatte',
    assignedToList: ['Agustín Abatte'],
    branch: 'Pampero Ciudad de Mendoza',
    taskScope: 'local',
  });

  const cls = classifyTaskVisibility(agustinIndividualTask, dirWithTeammate);
  assert.equal(cls.tier, 'personal_individual');
  assert.deepEqual(cls.branchTargets, ['Pampero Maipú']);
  assert.equal(
    getTaskVisibilityBadge(agustinIndividualTask, dirWithTeammate).label,
    'Individual · Pampero Maipú'
  );

  // 1. Assigned individual employee -> YES
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.maipuPersonal }), true);
  // 2. Same-branch personal teammate (Guadalupe in Maipú) -> STRICTLY NO!
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: guadaSession }), false);
  // 3. Casa Central regular personal employee (Romina in Ciudad) -> STRICTLY NO!
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.ciudadPersonal }), false);
  // 4. Other branch personal employee (Luz in Luján) -> NO
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.lujanPersonal }), false);

  // 5. Own branch PC (Suc. Maipú) -> YES ("la ve la sucursal a la que pertenece")
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.maipuPC }), true);
  // 6. Casa Central PC (Suc. Ciudad) -> YES ("y así para arriba")
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.ciudadPC }), true);
  // 7. Other non-HQ branch PC (Suc. Luján) -> NO
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.lujanPC }), false);
  // 8. Encargados & Administradores -> YES ("y así para arriba")
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.encargado }), true);
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.encargado2 }), true);
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.masterAdmin }), true);
  assert.equal(canUserViewTask(agustinIndividualTask, { ...dirWithTeammate, userSession: sessions.secondAdmin }), true);

  // Teammate CANNOT modify Agustín's individual task, while Agustín and Suc. Maipú PC CAN
  const defaultBranchNames = defaultBranches.map((b) => b.name);
  assert.equal(
    canCollaboratorModifyTask({
      task: agustinIndividualTask,
      actorName: 'Guadalupe González',
      userSession: guadaSession,
      hasControlPermission: false,
      assignedBranch: 'Pampero Maipú',
      configuredBranchNames: defaultBranchNames,
      employees: employeesWithTeammate,
      registeredUsers,
      branches: defaultBranches,
    }),
    false
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: agustinIndividualTask,
      actorName: 'Agustín Abatte',
      userSession: sessions.maipuPersonal,
      hasControlPermission: false,
      assignedBranch: 'Pampero Maipú',
      configuredBranchNames: defaultBranchNames,
      employees: employeesWithTeammate,
      registeredUsers,
      branches: defaultBranches,
    }),
    true
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: agustinIndividualTask,
      actorName: 'Suc. Maipú',
      userSession: sessions.maipuPC,
      hasControlPermission: false,
      assignedBranch: 'Pampero Maipú',
      configuredBranchNames: defaultBranchNames,
      employees: employeesWithTeammate,
      registeredUsers,
      branches: defaultBranches,
    }),
    true
  );
});

test('Personal-scope task assigned to a Luján employee with default Ciudad branch is scoped to Luján, not Ciudad', () => {
  const lujanPersonalTask = makeTask({
    id: 't-pers-lujan',
    title: 'Llamar cliente Luján',
    assignedTo: 'Luz Bertolo',
    assignedToList: ['Luz Bertolo'],
    branch: 'Pampero Ciudad de Mendoza', // modal default branch
    taskScope: 'personal',
  });

  // Switch Casa Central to Maipú so Ciudad is non-HQ and should NOT see Luz's personal task
  const switchedDir = { employees, registeredUsers, branches: maipuHqBranches };

  assert.equal(classifyTaskVisibility(lujanPersonalTask, switchedDir).tier, 'personal_individual');
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.masterAdmin }), true);
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.encargado }), true);
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.maipuPC }), true); // Maipú PC is HQ
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.maipuPersonal }), false); // Personal employee in Maipú does NOT see Luz's individual task
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.lujanPC }), true);
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.lujanPersonal }), true);
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.ciudadPC }), false);
  assert.equal(canUserViewTask(lujanPersonalTask, { ...switchedDir, userSession: sessions.ciudadPersonal }), false);
});

test('Switching Casa Central in Panel de Control dynamically shifts cross-branch operational visibility while keeping Admin/Encargado tasks private', () => {
  const switchedDir = { employees, registeredUsers, branches: maipuHqBranches };
  const lujanTask = makeTask({
    id: 't-lujan',
    title: 'Ordenar vidriera Luján',
    assignedTo: 'Pampero Luján de Cuyo',
    assignedToList: ['Pampero Luján de Cuyo'],
    branch: 'Pampero Luján de Cuyo',
  });
  const adminTask = makeTask({
    id: 't-admin-secret',
    title: 'Auditoría fiscal',
    assignedTo: 'Joaquín Nievas',
    assignedToList: ['Joaquín Nievas'],
    branch: 'Pampero Maipú',
  });

  // Maipú is now Casa Central -> sees Luján operational task, NEVER sees Admin task
  assert.equal(canUserViewTask(lujanTask, { ...switchedDir, userSession: sessions.maipuPC }), true);
  assert.equal(canUserViewTask(lujanTask, { ...switchedDir, userSession: sessions.maipuPersonal }), true);
  assert.equal(canUserViewTask(adminTask, { ...switchedDir, userSession: sessions.maipuPC }), false);
  assert.equal(canUserViewTask(adminTask, { ...switchedDir, userSession: sessions.maipuPersonal }), false);

  // Ciudad is no longer Casa Central -> does NOT see Luján operational task
  assert.equal(canUserViewTask(lujanTask, { ...switchedDir, userSession: sessions.ciudadPC }), false);
  assert.equal(canUserViewTask(lujanTask, { ...switchedDir, userSession: sessions.ciudadPersonal }), false);
});

test('Personal employee with own_only scope sees only directly assigned tasks', () => {
  const assignedToAgustin = makeTask({
    id: 't-agustin',
    title: 'Seguimiento pedido Agustín',
    assignedTo: 'Agustín Abatte',
    assignedToList: ['Agustín Abatte'],
    branch: 'Pampero Maipú',
  });
  const generalMaipuTask = makeTask({
    id: 't-maipu-gen',
    title: 'Limpieza depósito Maipú',
    assignedTo: 'Pampero Maipú',
    assignedToList: ['Pampero Maipú'],
    branch: 'Pampero Maipú',
  });

  const filtered = filterVisibleTasksForUser([assignedToAgustin, generalMaipuTask], {
    ...baseDir,
    userSession: sessions.maipuOwnOnly,
    crmScope: 'own_only',
  });
  assert.deepEqual(filtered.map((t) => t.id), ['t-agustin']);
});

test('canCollaboratorModifyTask blocks Encargados from editing Admin tasks and blocks regular staff from Admin/Encargado tasks', () => {
  const adminTask = makeTask({
    id: 't-adm-mod',
    assignedTo: 'Joaquín Nievas',
    assignedToList: ['Joaquín Nievas'],
    branch: 'Pampero Ciudad de Mendoza',
  });
  const encTask = makeTask({
    id: 't-enc-mod',
    assignedTo: 'Carolina Gómez',
    assignedToList: ['Carolina Gómez'],
    branch: 'Pampero Maipú',
  });

  const defaultBranchNames = defaultBranches.map((b) => b.name);

  // Encargado with control permission CANNOT modify Admin task
  assert.equal(
    canCollaboratorModifyTask({
      task: adminTask,
      actorName: 'Carolina Gómez',
      userSession: sessions.encargado,
      hasControlPermission: true,
      configuredBranchNames: defaultBranchNames,
      employees,
      registeredUsers,
      branches: defaultBranches,
    }),
    false
  );

  // Admin CAN modify Admin & Encargado tasks
  assert.equal(
    canCollaboratorModifyTask({
      task: adminTask,
      actorName: 'Joaquín Nievas',
      userSession: sessions.masterAdmin,
      hasControlPermission: true,
      configuredBranchNames: defaultBranchNames,
      employees,
      registeredUsers,
      branches: defaultBranches,
    }),
    true
  );
  assert.equal(
    canCollaboratorModifyTask({
      task: encTask,
      actorName: 'Carolina Gómez',
      userSession: sessions.encargado,
      hasControlPermission: true,
      configuredBranchNames: defaultBranchNames,
      employees,
      registeredUsers,
      branches: defaultBranches,
    }),
    true
  );

  // Personal employee / Branch PC CANNOT modify Encargado task even if control flag were true
  assert.equal(
    canCollaboratorModifyTask({
      task: encTask,
      actorName: 'Agustín Abatte',
      userSession: sessions.maipuPersonal,
      hasControlPermission: true,
      configuredBranchNames: defaultBranchNames,
      employees,
      registeredUsers,
      branches: defaultBranches,
    }),
    false
  );
});

test('filterAssigneeOptionsForViewer hides higher-tier roles from lower-tier viewers', () => {
  const staffAccounts = collectRealStaffAccounts(employees, registeredUsers);
  const branchNames = defaultBranches.map((b) => b.name);

  const encViewer = resolveTaskViewerContext({ ...baseDir, userSession: sessions.encargado });
  const encOpts = filterAssigneeOptionsForViewer({
    staffAccounts,
    configuredBranchNames: branchNames,
    viewerContext: encViewer,
  });
  assert.equal(encOpts.staffOptions.some((a) => a.roleLabel === 'Administrador'), false);
  assert.equal(encOpts.staffOptions.some((a) => a.roleLabel === 'Encargado'), true);
  assert.equal(encOpts.branchOptions.length, 3);

  const maipuViewer = resolveTaskViewerContext({ ...baseDir, userSession: sessions.maipuPersonal });
  const maipuOpts = filterAssigneeOptionsForViewer({
    staffAccounts,
    configuredBranchNames: branchNames,
    viewerContext: maipuViewer,
  });
  assert.equal(maipuOpts.staffOptions.some((a) => a.roleLabel === 'Administrador'), false);
  assert.equal(maipuOpts.staffOptions.some((a) => a.roleLabel === 'Encargado'), false);
  assert.deepEqual(maipuOpts.branchOptions, ['Pampero Maipú']);
});
