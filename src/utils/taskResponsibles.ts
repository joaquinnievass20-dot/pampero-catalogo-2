import {
  BranchLocation,
  CRMTask,
  EmployeeAccount,
  RRHHEmployeeRecord,
  UserSession,
} from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import {
  branchMatches,
  getBranchScheduledCollaborators,
  resolveConfiguredBranchName,
} from './rrhhBranches';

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
export function resolveFixedBranchShiftSnapshot(params: {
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
  const {
    existingTask,
    finalAssignees,
    configuredBranchNames,
    branches,
    targetDateStr,
    employees,
    legajos,
    allCollaborators,
  } = params;

  const nextSelectedBranches = getSelectedBranchResponsibles(
    finalAssignees,
    configuredBranchNames
  );

  // Si no quedó ninguna sucursal seleccionada como responsable, limpiar snapshot
  if (nextSelectedBranches.length === 0) {
    return {
      fixedBranchShiftResponsibles: undefined,
      fixedBranchShiftDate: undefined,
    };
  }

  // Si la tarea YA existe y ya tenía responsables de turno fijados al crear,
  // y las sucursales responsables no cambiaron, MANTENER FIJO sin recalcular por rotación.
  if (existingTask) {
    const prevAssignees = Array.isArray(existingTask.assignedToList) && existingTask.assignedToList.length > 0
      ? existingTask.assignedToList
      : [existingTask.assignedTo || ''];
    const prevBranches = getSelectedBranchResponsibles(prevAssignees, configuredBranchNames);
    const sameBranches =
      prevBranches.length === nextSelectedBranches.length &&
      prevBranches.every((pb) => nextSelectedBranches.some((nb) => branchMatches(pb, nb)));

    if (sameBranches && Array.isArray(existingTask.fixedBranchShiftResponsibles)) {
      return {
        fixedBranchShiftResponsibles: existingTask.fixedBranchShiftResponsibles,
        fixedBranchShiftDate: existingTask.fixedBranchShiftDate,
      };
    }
  }

  // Nueva tarea (o sucursal responsable recién agregada): calcular y congelar snapshot
  const resolved = resolveBranchShiftCollaboratorsForDate({
    selectedAssignees: nextSelectedBranches,
    configuredBranchNames,
    branches,
    dateStr: targetDateStr,
    employees,
    legajos,
    allCollaborators,
  });

  return {
    fixedBranchShiftResponsibles: resolved.resolvedShiftCollaborators,
    fixedBranchShiftDate: targetDateStr,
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
}): boolean {
  const {
    task,
    actorName,
    userSession,
    hasControlPermission,
    assignedBranch,
    configuredBranchNames,
  } = params;

  if (hasControlPermission || userSession?.role === 'admin') return true;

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
  if (actorNorm && rawAssignees.some((a) => normText(a) === actorNorm)) {
    return true;
  }

  // Coincidencia con el snapshot FIJO de turno diario de la sucursal
  const fixedShift = Array.isArray(task.fixedBranchShiftResponsibles)
    ? task.fixedBranchShiftResponsibles
    : [];
  if (actorNorm && fixedShift.some((p) => normText(p) === actorNorm)) {
    return true;
  }

  // Tareas asignadas a una sucursal que no tenían snapshot de turno cargado en RRHH
  const branchResponsibles = getSelectedBranchResponsibles(rawAssignees, configuredBranchNames);
  if (branchResponsibles.length > 0 && fixedShift.length === 0) {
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

