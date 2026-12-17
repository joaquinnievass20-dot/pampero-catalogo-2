import { CRMTask, CRMTaskImportance, ThemeConfig, UIElementOverride } from '../types';

export const PAMPERO_SWATCHES = [
  { label: 'Carbón Pampero', hex: '#18231C' },
  { label: 'Dorado Pampero', hex: '#FDB813' },
  { label: 'Hueso Cálido', hex: '#FAF8F5' },
  { label: 'Arena Fondo', hex: '#F5F2EC' },
  { label: 'Blanco Puro', hex: '#FFFFFF' },
  { label: 'Borde Piedra', hex: '#DCD4C9' },
  { label: 'Bosque Oscuro', hex: '#24362B' },
  { label: 'Azul Ejecutivo', hex: '#1E3A5F' },
  { label: 'Verde OK', hex: '#166534' },
  { label: 'Bordó Alerta', hex: '#991B1B' },
] as const;

export const resolveOrderedIds = (
  defaultIds: readonly string[],
  customOrder?: readonly string[]
): string[] => {
  if (!customOrder || customOrder.length === 0) {
    return [...defaultIds];
  }
  const validSet = new Set(defaultIds);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const id of customOrder) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of defaultIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
};

export const moveItemInOrder = (
  defaultIds: readonly string[],
  customOrder: readonly string[] | undefined,
  itemId: string,
  direction: 'up' | 'down'
): string[] => {
  const ordered = resolveOrderedIds(defaultIds, customOrder);
  const idx = ordered.indexOf(itemId);
  if (idx < 0) return ordered;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= ordered.length) return ordered;
  const next = [...ordered];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
};

export const reorderItemByDrag = (
  defaultIds: readonly string[],
  customOrder: readonly string[] | undefined,
  draggedId: string,
  targetId: string
): string[] => {
  if (!draggedId || !targetId || draggedId === targetId) {
    return resolveOrderedIds(defaultIds, customOrder);
  }
  const ordered = resolveOrderedIds(defaultIds, customOrder);
  const fromIdx = ordered.indexOf(draggedId);
  const toIdx = ordered.indexOf(targetId);
  if (fromIdx < 0 || toIdx < 0) return ordered;
  const next = [...ordered];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
};

export const patchThemeElementOverride = (
  theme: ThemeConfig,
  elementId: string,
  patch: Partial<UIElementOverride>
): ThemeConfig => {
  const existing = theme.uiElementOverrides?.[elementId] || {};
  const merged: UIElementOverride = { ...existing, ...patch };
  // Limpiar claves vacías para mantener el documento de Firestore liviano
  (Object.keys(merged) as Array<keyof UIElementOverride>).forEach((key) => {
    const val = merged[key];
    if (val === undefined || val === '' || val === false) {
      delete merged[key];
    }
  });
  const nextOverrides = { ...(theme.uiElementOverrides || {}) };
  if (Object.keys(merged).length === 0) {
    delete nextOverrides[elementId];
  } else {
    nextOverrides[elementId] = merged;
  }
  return {
    ...theme,
    uiElementOverrides: nextOverrides,
  };
};

export const resetThemeElementOverride = (
  theme: ThemeConfig,
  elementId: string
): ThemeConfig => {
  if (!theme.uiElementOverrides?.[elementId]) return theme;
  const nextOverrides = { ...theme.uiElementOverrides };
  delete nextOverrides[elementId];
  return {
    ...theme,
    uiElementOverrides: nextOverrides,
  };
};

export const updateThemeLayoutOrder = (
  theme: ThemeConfig,
  containerId: string,
  nextOrder: string[]
): ThemeConfig => ({
  ...theme,
  layoutBlockOrder: {
    ...(theme.layoutBlockOrder || {}),
    [containerId]: nextOrder,
  },
});

export const resetAllVisualEditorOverrides = (theme: ThemeConfig): ThemeConfig => {
  const next: ThemeConfig = {
    ...theme,
    uiElementOverrides: {},
    layoutBlockOrder: {},
    navItemOrder: {},
    hiddenNavItems: {},
  };
  return next;
};

export interface BuildQuickTaskInput {
  title: string;
  description?: string;
  branch: string;
  assignees: string[];
  importance: CRMTaskImportance;
  dueDate?: string;
  dueTime?: string;
  tags?: string[];
  templateId?: string;
  createdBy: string;
  createdByEmail?: string;
  originModule?: string;
  now?: Date;
}

export const buildQuickTaskRecord = (input: BuildQuickTaskInput): CRMTask => {
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const cleanTitle = input.title.trim();
  const cleanAssignees = input.assignees.map((a) => a.trim()).filter(Boolean);
  const primaryAssignee = cleanAssignees[0] || input.branch || 'Sin asignar';
  const cleanTags = Array.from(
    new Set((input.tags || []).map((t) => t.trim()).filter(Boolean))
  );
  const originSuffix = input.originModule
    ? ` (cargada rápido desde ${input.originModule})`
    : '';

  return {
    id: `task-quick-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    description: (input.description || '').trim(),
    columnId: 'pendiente',
    importance: input.importance || 'media',
    assignedTo: primaryAssignee,
    assignedToList: cleanAssignees.length > 0 ? cleanAssignees : [primaryAssignee],
    createdBy: input.createdBy || 'Equipo Pampero',
    ...(input.createdByEmail ? { createdByEmail: input.createdByEmail } : {}),
    branch: input.branch || 'Pampero Maipú',
    taskScope: 'local',
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    ...(input.dueTime ? { dueTime: input.dueTime } : {}),
    progressPercent: 0,
    targetProgressPercent: 100,
    tags: cleanTags,
    ...(input.templateId ? { templateId: input.templateId } : {}),
    isActivated: true,
    archivedToHistory: false,
    activityLog: [
      {
        id: `act-${now.getTime()}`,
        actor: input.createdBy || 'Equipo Pampero',
        branch: input.branch || 'Pampero Maipú',
        action: 'created',
        summary: `Creó tarea rápida "${cleanTitle}"${originSuffix}`,
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};
