import { BranchLocation, CRMTask, CRMTaskEvidencePhoto, EmployeeAccount } from '../types';
import {
  formatCompactBranchLabel,
  isRotativeBranch,
  resolveConfiguredBranchName,
} from './rrhhBranches';

function stripAccents(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isConcreteBranch(raw?: string): boolean {
  const norm = stripAccents(raw || '');
  return Boolean(norm && !isRotativeBranch(norm) && norm !== 'todas' && norm !== 'todos');
}

/**
 * Determina el local / sucursal responsable de una foto cargada en una tarea.
 * En tareas compartidas prioriza la sucursal explícitamente seleccionada o la sucursal del usuario/PC.
 */
export function resolveTaskPhotoBranch(params: {
  selectedPhotoBranch?: string;
  userAssignedBranch?: string;
  taskBranch?: string;
  isSharedTask?: boolean;
  targetBranches?: string[];
  branches?: BranchLocation[];
}): string {
  const {
    selectedPhotoBranch,
    userAssignedBranch,
    taskBranch,
    isSharedTask,
    targetBranches = [],
    branches,
  } = params;

  if (selectedPhotoBranch && selectedPhotoBranch.trim()) {
    const clean = selectedPhotoBranch.trim();
    if (stripAccents(clean) === 'administracion' || stripAccents(clean) === 'administracion / general') {
      return 'Administración';
    }
    return resolveConfiguredBranchName(clean, branches, true);
  }

  if (isConcreteBranch(userAssignedBranch)) {
    return resolveConfiguredBranchName(userAssignedBranch, branches, false);
  }

  if (!isSharedTask && isConcreteBranch(taskBranch)) {
    return resolveConfiguredBranchName(taskBranch, branches, false);
  }

  if (isSharedTask && targetBranches.length === 1 && isConcreteBranch(targetBranches[0])) {
    return resolveConfiguredBranchName(targetBranches[0], branches, false);
  }

  return 'Administración';
}

/**
 * Resuelve la etiqueta de local a mostrar en una tarjeta de foto (soporta fotos nuevas con `photo.branch`
 * y fotos anteriores inferidas por empleado o por la sucursal única de la tarea).
 */
export function resolvePhotoDisplayBranch(
  photo: CRMTaskEvidencePhoto,
  task?: Pick<CRMTask, 'branch' | 'multiBranchMode' | 'targetBranches'> | null,
  employees: EmployeeAccount[] = [],
  branches?: BranchLocation[]
): string {
  if (photo.branch && photo.branch.trim()) {
    const norm = stripAccents(photo.branch);
    if (norm.includes('administracion') || norm === 'general') {
      return 'Administración';
    }
    return formatCompactBranchLabel(resolveConfiguredBranchName(photo.branch, branches, true));
  }

  // Intentar inferir desde el perfil del empleado que subió la foto
  const emailNorm = stripAccents(photo.uploadedByEmail || '');
  const nameNorm = stripAccents(photo.uploadedBy || '');
  const matchedEmp = employees.find(
    (e) =>
      (emailNorm && stripAccents(e.email) === emailNorm) ||
      (nameNorm &&
        (stripAccents(e.name) === nameNorm || stripAccents(e.sellerName || '') === nameNorm))
  );
  if (matchedEmp && isConcreteBranch(matchedEmp.branch)) {
    return formatCompactBranchLabel(resolveConfiguredBranchName(matchedEmp.branch, branches, false));
  }

  // En tareas de una sola sucursal, usar la sucursal de la tarea
  if (task && task.multiBranchMode !== 'shared' && isConcreteBranch(task.branch)) {
    return formatCompactBranchLabel(resolveConfiguredBranchName(task.branch, branches, false));
  }

  return 'Sin local';
}

/**
 * Fusiona fotos de respaldo por `id` sin pisar fotos cargadas en paralelo desde otro local.
 */
export function mergeTaskEvidencePhotos(
  existing: CRMTaskEvidencePhoto[] = [],
  incoming: CRMTaskEvidencePhoto[] = []
): CRMTaskEvidencePhoto[] {
  const map = new Map<string, CRMTaskEvidencePhoto>();
  [...existing, ...incoming].forEach((ph) => {
    if (!ph || !ph.id || !ph.url) return;
    map.set(ph.id, ph);
  });
  return Array.from(map.values());
}
