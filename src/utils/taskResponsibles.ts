import {
  BranchLocation,
  CRMTask,
  EmployeeAccount,
  RegisteredUser,
  RRHHEmployeeRecord,
  UserSession,
} from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import {
  branchMatches,
  getBranchScheduledCollaborators,
  resolveConfiguredBranchName,
} from './rrhhBranches';
import { classifyTaskVisibility, resolveTaskViewerContext } from './taskVisibility';

function normText(raw?: string): string {
  return fixUtf8Encoding(String(raw || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function getTodayLocalIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isBranchResponsibleName(
  name: string,
  configuredBranchNames: string[]
): boolean {
  const clean = fixUtf8Encoding(String(name || '')).trim();
  if (!clean) return false;
  return configuredBranchNames.some((br) => branchMatches(clean, br));
}

export function getSelectedBranchResponsibles(
  assignedToList: string[],
  configuredBranchNames: string[]
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  assignedToList.forEach((entry) => {
    const clean = fixUtf8Encoding(String(entry || '')).trim();
    if (!clean) return;
    const matched = configuredBranchNames.find((br) => branchMatches(clean, br));
    if (matched) {
      const key = normText(matched);
      if (!seen.has(key)) {
        seen.add(key);
        result.push(matched);
      }
    }
  });
  return result;
}

export interface BranchShiftResolutionResult {
  dateStr: string;
  selectedBranchNames: string[];
  resolvedShiftCollaborators: string[];
  byBranch: Array<{
    branchName: string;
    collaborators: Array<{ name: string; shiftLabel?: string }>;
  }>;
}

/**
 * Resuelve qué colaboradores trabajan en el turno diario de RRHH para las sucursales
 * elegidas como responsables en una fecha dada (variable antes de crear la tarea).
 */
export function resolveBranchShiftCollaboratorsForDate(params: {
  selectedAssignees: string[];
  configuredBranchNames: string[];
  branches?: BranchLocation[];
  dateStr: string;
  employees: EmployeeAccount[];
  legajos: RRHHEmployeeRecord[];
  allCollaborators: string[];
}): BranchShiftResolutionResult {
  const {
    selectedAssignees,
    configuredBranchNames,
    branches,
    dateStr,
    employees,
    legajos,
    allCollaborators,
  } = params;

  const selectedBranchNames = getSelectedBranchResponsibles(
    selectedAssignees,
    configuredBranchNames
  );

  const byBranch: BranchShiftResolutionResult['byBranch'] = [];
  const combined: string[] = [];
  const seenNorm = new Set<string>();

  selectedBranchNames.forEach((branchName) => {
    const resolved = getBranchScheduledCollaborators({
      branchName,
      dateStr,
      employees,
      legajos,
      allCollaborators,
      branches,
    });

    const collabs = resolved.scheduledAtBranch.map((c) => ({
      name: fixUtf8Encoding(c.name).trim(),
      shiftLabel: c.shiftLabel,
    }));

    byBranch.push({ branchName, collaborators: collabs });

    collabs.forEach((c) => {
      const k = normText(c.name);
      if (k && !seenNorm.has(k)) {
        seenNorm.add(k);
        combined.push(c.name);
      }
    });
  });

  return {
    dateStr,
    selectedBranchNames,
    resolvedShiftCollaborators: combined,
    byBranch,
  };
}

/**
 * Construye o preserva el snapshot FIJO de responsables del turno diario:
 * - Al CREAR una tarea (!existingTask): congela los colaboradores de turno diario
 *   de la(s) sucursal(es) elegidas como responsables.
 * - Al EDITAR una tarea existente (existingTask): conserva el snapshot fijo que se
 *   guardó al crearla (NUNCA muta automáticamente cuando rotan los turnos en RRHH),
 *   salvo que se haya quitado por completo la sucursal de responsables o se hayan
 *   agregado nuevas sucursales explícitamente.
 */
export function resolveFixedBranchShiftSnapshot(_params: {
  existingTask: CRMTask | null;
  finalAssignees: string[];
  configuredBranchNames: string[];
  branches?: BranchLocation[];
  targetDateStr: string;
  employees: EmployeeAccount[];
  legajos: RRHHEmployeeRecord[];
  allCollaborators: string[];
}): {
  fixedBranchShiftResponsibles?: string[];
  fixedBranchShiftDate?: string;
} {
  // Desactivado: ya no se fijan ni agregan responsables automáticos por turno diario RRHH en las tareas.
  return {
    fixedBranchShiftResponsibles: undefined,
    fixedBranchShiftDate: undefined,
  };
}

/**
 * Registra de forma transparente e inmutable a quienes realmente crearon o modificaron
 * una tarea desde una cuenta de sucursal:
 * - Al CREAR una tarea nueva: guarda ÚNICAMENTE al colaborador validado al momento de guardar
 *   (nunca arrastra ni mezcla a un operador anterior que quedó abierto en la PC sin guardar).
 * - Al MODIFICAR / MOVER / ACTUALIZAR una tarea existente: preserva TODOS los colaboradores
 *   previos (nunca oculta ni borra historial) y agrega al colaborador validado actual si
 *   efectivamente ejecutó una acción desde la PC de sucursal.
 */
export function sanitizeTaskSecondaryCollaborators(params: {
  isNewTask: boolean;
  isBranchPC: boolean;
  verifiedOperator?: string;
  currentSecondary: string[];
}): {
  secondaryCollaborator?: string;
  secondaryCollaborators?: string[];
} {
  const { isNewTask, isBranchPC, verifiedOperator, currentSecondary } = params;
  const cleanVerified = fixUtf8Encoding(String(verifiedOperator || '')).trim();

  if (isNewTask) {
    if (isBranchPC && cleanVerified) {
      return {
        secondaryCollaborator: cleanVerified,
        secondaryCollaborators: [cleanVerified],
      };
    }
    return {
      secondaryCollaborator: undefined,
      secondaryCollaborators: undefined,
    };
  }

  const seen = new Set<string>();
  const merged: string[] = [];

  const pushUnique = (raw?: string) => {
    const clean = fixUtf8Encoding(String(raw || '')).trim();
    const key = normText(clean);
    if (key && !seen.has(key)) {
      seen.add(key);
      merged.push(clean);
    }
  };

  (currentSecondary || []).forEach(pushUnique);
  if (isBranchPC && cleanVerified) {
    pushUnique(cleanVerified);
  }

  if (merged.length === 0) {
    return {
      secondaryCollaborator: undefined,
      secondaryCollaborators: undefined,
    };
  }

  return {
    secondaryCollaborator: merged[merged.length - 1],
    secondaryCollaborators: merged,
  };
}

/**
 * Devuelve TODOS los colaboradores que intervinieron en la tarea desde cuenta de sucursal,
 * deduplicados y sin ocultar ningún registro.
 */
export function getTaskRegisteredByBranchList(
  task: Pick<CRMTask, 'secondaryCollaborator' | 'secondaryCollaborators'>
): string[] {
  const raw =
    Array.isArray(task.secondaryCollaborators) && task.secondaryCollaborators.length > 0
      ? task.secondaryCollaborators
      : task.secondaryCollaborator
        ? [task.secondaryCollaborator]
        : [];
  const seen = new Set<string>();
  const deduped: string[] = [];
  raw.forEach((item) => {
    const clean = fixUtf8Encoding(String(item || '')).trim();
    const k = normText(clean);
    if (k && !seen.has(k)) {
      seen.add(k);
      deduped.push(clean);
    }
  });
  return deduped;
}

/**
 * Agrega un evento inmutable al historial transparente de modificaciones de una tarea.
 */
export function appendTaskActivityEntry(
  existingLog: CRMTask['activityLog'],
  entry: Omit<NonNullable<CRMTask['activityLog']>[number], 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  }
): NonNullable<CRMTask['activityLog']> {
  const prev = Array.isArray(existingLog) ? existingLog : [];
  const nextEntry = {
    id: entry.id || `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actor: fixUtf8Encoding(String(entry.actor || '')).trim() || 'Sistema',
    viaBranchPC: entry.viaBranchPC,
    branch: entry.branch ? fixUtf8Encoding(String(entry.branch)).trim() : undefined,
    action: entry.action,
    summary: fixUtf8Encoding(String(entry.summary || '')).trim(),
    createdAt: entry.createdAt || new Date().toISOString(),
  };
  return [...prev, nextEntry];
}

/**
 * Determina si un colaborador puede modificar/mover una tarea:
 * - Admin, Encargado o Controlador: siempre puede.
 * - Creador de la tarea: siempre puede.
 * - Cualquiera listado en `assignedToList` / `assignedTo`: puede.
 * - Cualquiera listado en `fixedBranchShiftResponsibles` (snapshot fijo del turno diario): puede.
 * - Si la tarea tiene una sucursal como responsable PERO no tenía snapshot (tareas viejas o sin horarios cargados ese día):
 *   cualquier colaborador operando en esa sucursal puede modificarla.
 */
export function canCollaboratorModifyTask(params: {
  task: CRMTask;
  actorName: string;
  userSession?: UserSession | null;
  hasControlPermission: boolean;
  assignedBranch?: string;
  configuredBranchNames: string[];
  employees?: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
  branches?: BranchLocation[];
}): boolean {
  const {
    task,
    actorName,
    userSession,
    hasControlPermission,
    assignedBranch,
    configuredBranchNames,
    employees,
    registeredUsers,
    branches,
  } = params;

  const viewer = resolveTaskViewerContext({
    userSession,
    assignedBranch,
    assignedSellerName: actorName,
    employees,
    registeredUsers,
    branches,
    configuredBranchNames,
  });

  if (viewer.viewerTier === 'admin' || userSession?.role === 'admin') return true;

  const taskVis = classifyTaskVisibility(task, {
    employees,
    registeredUsers,
    branches,
    configuredBranchNames,
  });
  if (taskVis.tier === 'admin_only') return false;
  if (taskVis.tier === 'encargado_and_admin' && viewer.viewerTier !== 'encargado') {
    return false;
  }

  if (viewer.viewerTier === 'encargado' && hasControlPermission) return true;

  const actorNorm = normText(actorName);
  const myEmail = (userSession?.email || '').toLowerCase().trim();

  if (myEmail && (task.createdByEmail || '').toLowerCase().trim() === myEmail) {
    return true;
  }
  if (actorNorm && normText(task.createdBy) === actorNorm) {
    return true;
  }

  const rawAssignees = Array.from(
    new Set(
      [
        ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
        task.assignedTo || '',
      ]
        .map((x) => fixUtf8Encoding(String(x || '')).trim())
        .filter(Boolean)
    )
  );

  // Coincidencia directa por nombre individual
  if (
    actorNorm &&
    (rawAssignees.some((a) => normText(a) === actorNorm) ||
      taskVis.assigneeNamesNormalized.includes(actorNorm))
  ) {
    return true;
  }

  // Tareas individuales: además del asignado, las puede gestionar su Sucursal (PC), Casa Central (PC), Encargados y Admins
  if (taskVis.tier === 'personal_individual') {
    if (viewer.viewerTier === 'encargado') return true;
    if (viewer.viewerTier === 'branch_pc') {
      if (viewer.viewerIsHeadquarters) return true;
      if (
        viewer.viewerBranch &&
        taskVis.branchTargets.some((br) => branchMatches(br, viewer.viewerBranch))
      ) {
        return true;
      }
    }
    return false;
  }

  if (hasControlPermission) return true;

  // Tareas asignadas a una sucursal: puede modificarla cualquier colaborador de esa sucursal
  const branchResponsibles = getSelectedBranchResponsibles(rawAssignees, configuredBranchNames);
  if (branchResponsibles.length > 0) {
    if (!assignedBranch || assignedBranch.toLowerCase() === 'todas') return true;
    const resolvedMyBranch = resolveConfiguredBranchName(assignedBranch, undefined, true);
    if (branchResponsibles.some((br) => branchMatches(br, resolvedMyBranch))) {
      return true;
    }
  }

  // Si no tenía responsables asignados de ningún tipo, permitir
  if (rawAssignees.length === 0) return true;

  return false;
}

/**
 * Resuelve los responsables preseleccionados al abrir el formulario de Nueva Tarea.
 * REGLA ESTRICTA: NUNCA hace fallback a `teamMembers[0]` (que suele ser el Administrador Maestro
 * "Joaquín Nievas"). Solo preselecciona a la persona si coincide explícitamente con el operador
 * activo desbloqueado o el usuario individual logueado. En PCs de sucursal sin operador
 * desbloqueado, devuelve `[]` para que el usuario elija deliberadamente a quién asignar la tarea.
 */
export function resolveDefaultTaskAssignees(params: {
  isBranchPC: boolean;
  resolvedActiveOperator?: string;
  currentUserLabel?: string;
  teamMembers: string[];
}): string[] {
  const { isBranchPC, resolvedActiveOperator, currentUserLabel, teamMembers } = params;
  const members = Array.isArray(teamMembers) ? teamMembers : [];

  if (isBranchPC) {
    const op = String(resolvedActiveOperator || '').trim();
    if (!op) return [];
    const matchedOp = members.find((m) => m.toLowerCase() === op.toLowerCase());
    return matchedOp ? [matchedOp] : [];
  }

  const label = String(currentUserLabel || '').trim();
  if (!label) return [];
  const matchedUser = members.find((m) => m.toLowerCase() === label.toLowerCase());
  return matchedUser ? [matchedUser] : [];
}

