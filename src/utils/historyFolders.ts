import { CRMTask, CRMTaskTag } from '../types';
import { branchMatches } from './rrhhBranches';
import { fixUtf8Encoding } from './encodingUtils';

const MONTHS_ES_FULL = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const UNASSIGNED_BRANCH_LABEL = 'Sin local asignado';
export const MULTI_BRANCH_LABEL = 'Todas / Multi-sucursal';
export const UNTAGGED_LABEL = 'Sin etiqueta';
export const NO_DATE_KEY = 'sin-fecha';
export const NO_DATE_LABEL = 'Sin fecha registrada';
export const REJECTED_HISTORY_FOLDER_KEY = '__rechazados__';
export const REJECTED_HISTORY_FOLDER_LABEL = 'Rechazados';

export interface HistoryMonthBucket {
  key: string; // 'YYYY-MM' or 'sin-fecha'
  label: string; // e.g. 'Diciembre 2026'
  sortKey: string; // lexicographically sortable descending
}

export interface HistorySubFolder<T> {
  key: string;
  label: string;
  color?: string;
  count: number;
  totalUnits?: number;
  totalAmount?: number;
  latestDateIso?: string;
  items: T[];
}

export interface HistoryTopFolder<T> {
  key: string;
  label: string;
  tone?: 'default' | 'rejected';
  emptySubMessage?: string;
  count: number; // Exact unique count of items in this top-level folder
  totalUnits?: number;
  totalAmount?: number;
  latestDateIso?: string;
  subFolders: HistorySubFolder<T>[];
}

/**
 * Determines whether a task column represents the final "OK / Completada" stage.
 */
export function isTaskCompletedColumn(columnId?: string, lastColId = 'completada'): boolean {
  const normCol = String(columnId || '').trim().toLowerCase();
  const normLast = String(lastColId || 'completada').trim().toLowerCase();
  if (!normCol) return false;
  if (normCol === normLast) return true;
  return (
    normCol === 'completada' ||
    normCol === 'completadas' ||
    normCol === 'finalizada' ||
    normCol === 'ok' ||
    normCol === 'hecha' ||
    normCol === 'terminada'
  );
}

/**
 * Determines whether a task belongs in "Historial de Tareas" (already OK / completed or explicitly archived).
 */
export function isTaskInHistory(task: CRMTask, lastColId = 'completada'): boolean {
  if (task.archivedToHistory === true) return true;
  if (isTaskCompletedColumn(task.columnId, lastColId)) return true;
  return false;
}

/**
 * Normalizes a raw branch string against configured branches so variations like
 * "Maipú", "Suc. Maipú" and "Pampero Maipú" merge into the same folder.
 */
export function resolveCanonicalHistoryBranch(
  rawBranch: string | undefined | null,
  configuredBranchNames: string[],
  targetBranches?: string[]
): string {
  const cleanTargets = Array.isArray(targetBranches)
    ? Array.from(
        new Set(
          targetBranches
            .map((b) => fixUtf8Encoding(String(b || '').trim()))
            .filter(Boolean)
            .map((b) => {
              const matched = configuredBranchNames.find((cb) => branchMatches(cb, b));
              return matched || b;
            })
        )
      )
    : [];

  if (cleanTargets.length > 1) {
    return MULTI_BRANCH_LABEL;
  }
  if (cleanTargets.length === 1) {
    return cleanTargets[0];
  }

  const raw = fixUtf8Encoding(String(rawBranch || '').trim());
  if (!raw) return UNASSIGNED_BRANCH_LABEL;

  const lower = raw.toLowerCase();
  if (
    lower === 'todas' ||
    lower === 'todos' ||
    lower === 'todos los locales' ||
    lower === 'todas las sucursales' ||
    lower === 'general' ||
    lower === 'multi-sucursal'
  ) {
    return MULTI_BRANCH_LABEL;
  }

  const matched = configuredBranchNames.find((cb) => branchMatches(cb, raw));
  return matched || raw;
}

/**
 * Extracts a YYYY-MM bucket and Spanish month label ("Diciembre 2026") from
 * ISO timestamps, YYYY-MM-DD strings, or DD/MM/YYYY strings.
 */
export function resolveHistoryMonthBucket(rawDate?: string | null): HistoryMonthBucket {
  const s = String(rawDate || '').trim();
  if (!s) {
    return { key: NO_DATE_KEY, label: NO_DATE_LABEL, sortKey: '0000-00' };
  }

  // ISO / YYYY-MM-DD / YYYY-MM
  const isoMatch = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      const mm = String(month).padStart(2, '0');
      const key = `${year}-${mm}`;
      return {
        key,
        label: `${MONTHS_ES_FULL[month - 1]} ${year}`,
        sortKey: key,
      };
    }
  }

  // DD/MM/YYYY
  const dmyMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      const mm = String(month).padStart(2, '0');
      const key = `${year}-${mm}`;
      return {
        key,
        label: `${MONTHS_ES_FULL[month - 1]} ${year}`,
        sortKey: key,
      };
    }
  }

  // Fallback to Date parser
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getUTCFullYear();
    const month = parsed.getUTCMonth() + 1;
    if (year >= 1990 && year <= 2100) {
      const mm = String(month).padStart(2, '0');
      const key = `${year}-${mm}`;
      return {
        key,
        label: `${MONTHS_ES_FULL[month - 1]} ${year}`,
        sortKey: key,
      };
    }
  }

  return { key: NO_DATE_KEY, label: NO_DATE_LABEL, sortKey: '0000-00' };
}

function getBranchSortRank(branchLabel: string, configuredBranchNames: string[]): number {
  const idx = configuredBranchNames.findIndex((cb) => branchMatches(cb, branchLabel));
  if (idx >= 0) return idx;
  if (branchLabel === MULTI_BRANCH_LABEL) return 900;
  if (branchLabel === UNASSIGNED_BRANCH_LABEL) return 999;
  return 500;
}

function getTimestamp(iso?: string): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Builds the 2-level folder structure for Historial de Tareas:
 * Level 1: Carpetas por Local
 * Level 2: Carpetas por Etiqueta
 */
export function buildTaskHistoryFolders(
  tasks: CRMTask[],
  configuredBranchNames: string[],
  tagMetaList: CRMTaskTag[] = []
): HistoryTopFolder<CRMTask>[] {
  const tagColorByName = new Map<string, string>();
  tagMetaList.forEach((tg) => {
    const clean = fixUtf8Encoding(String(tg.name || '').trim()).toLowerCase();
    if (clean && tg.color) tagColorByName.set(clean, tg.color);
  });

  const branchGroups = new Map<
    string,
    {
      label: string;
      uniqueTasks: Map<string, CRMTask>;
      tagMap: Map<string, { label: string; color?: string; items: CRMTask[] }>;
      latestDateIso: string;
    }
  >();

  const sortedInput = [...tasks].sort((a, b) => {
    const ta = getTimestamp(a.archivedAt || a.updatedAt || a.createdAt);
    const tb = getTimestamp(b.archivedAt || b.updatedAt || b.createdAt);
    return tb - ta;
  });

  for (const task of sortedInput) {
    const branchLabel = resolveCanonicalHistoryBranch(
      task.branch,
      configuredBranchNames,
      task.targetBranches
    );
    const branchKey = branchLabel.toLowerCase();
    const taskDateIso = task.archivedAt || task.updatedAt || task.createdAt || '';

    let branchBucket = branchGroups.get(branchKey);
    if (!branchBucket) {
      branchBucket = {
        label: branchLabel,
        uniqueTasks: new Map(),
        tagMap: new Map(),
        latestDateIso: taskDateIso,
      };
      branchGroups.set(branchKey, branchBucket);
    }

    branchBucket.uniqueTasks.set(task.id, task);
    if (getTimestamp(taskDateIso) > getTimestamp(branchBucket.latestDateIso)) {
      branchBucket.latestDateIso = taskDateIso;
    }

    const rawTags = Array.isArray(task.tags)
      ? Array.from(
          new Set(
            task.tags
              .map((tg) => fixUtf8Encoding(String(tg || '').trim()))
              .filter(Boolean)
          )
        )
      : [];

    const effectiveTags = rawTags.length > 0 ? rawTags : [UNTAGGED_LABEL];

    for (const tagLabel of effectiveTags) {
      const tagKey = tagLabel.toLowerCase();
      let tagBucket = branchBucket.tagMap.get(tagKey);
      if (!tagBucket) {
        tagBucket = {
          label: tagLabel,
          color: tagLabel === UNTAGGED_LABEL ? '#94A3B8' : tagColorByName.get(tagKey) || '#475569',
          items: [],
        };
        branchBucket.tagMap.set(tagKey, tagBucket);
      }
      tagBucket.items.push(task);
    }
  }

  return Array.from(branchGroups.entries())
    .map(([branchKey, group]) => {
      const subFolders: HistorySubFolder<CRMTask>[] = Array.from(group.tagMap.entries())
        .map(([tagKey, tg]) => ({
          key: tagKey,
          label: tg.label,
          color: tg.color,
          count: tg.items.length,
          latestDateIso: tg.items[0]?.archivedAt || tg.items[0]?.updatedAt || tg.items[0]?.createdAt,
          items: tg.items,
        }))
        .sort((a, b) => {
          if (a.label === UNTAGGED_LABEL && b.label !== UNTAGGED_LABEL) return 1;
          if (b.label === UNTAGGED_LABEL && a.label !== UNTAGGED_LABEL) return -1;
          if (b.count !== a.count) return b.count - a.count;
          return a.label.localeCompare(b.label, 'es');
        });

      return {
        key: branchKey,
        label: group.label,
        count: group.uniqueTasks.size,
        latestDateIso: group.latestDateIso,
        subFolders,
      };
    })
    .sort((a, b) => {
      const rankDiff =
        getBranchSortRank(a.label, configuredBranchNames) -
        getBranchSortRank(b.label, configuredBranchNames);
      if (rankDiff !== 0) return rankDiff;
      return a.label.localeCompare(b.label, 'es');
    });
}

/**
 * Builds the 2-level folder structure for Historial de Seguimientos & Historial de Visitas:
 * Level 1: Carpetas por Fecha (Mes y Año, más reciente primero)
 * Level 2: Carpetas por Local
 */
export function buildDateBranchHistoryFolders<T>(
  items: T[],
  options: {
    configuredBranchNames: string[];
    getDateIso: (item: T) => string | undefined | null;
    getBranch: (item: T) => string | undefined | null;
    getUnits?: (item: T) => number;
    getAmount?: (item: T) => number;
    isRejected?: (item: T) => boolean;
    rejectedFolderLabel?: string;
    alwaysShowRejectedFolder?: boolean;
    rejectedEmptyMessage?: string;
  }
): HistoryTopFolder<T>[] {
  const {
    configuredBranchNames,
    getDateIso,
    getBranch,
    getUnits,
    getAmount,
    isRejected,
    rejectedFolderLabel = REJECTED_HISTORY_FOLDER_LABEL,
    alwaysShowRejectedFolder = false,
    rejectedEmptyMessage,
  } = options;

  const sortedInput = [...items].sort((a, b) => {
    const ta = getTimestamp(getDateIso(a) || undefined);
    const tb = getTimestamp(getDateIso(b) || undefined);
    return tb - ta;
  });

  const rejectedItems: T[] = [];
  const regularItems: T[] = [];

  for (const item of sortedInput) {
    if (isRejected && isRejected(item)) {
      rejectedItems.push(item);
    } else {
      regularItems.push(item);
    }
  }

  const dateGroups = new Map<
    string,
    {
      bucket: HistoryMonthBucket;
      count: number;
      totalUnits: number;
      totalAmount: number;
      latestDateIso: string;
      branchMap: Map<
        string,
        {
          label: string;
          totalUnits: number;
          totalAmount: number;
          latestDateIso: string;
          items: T[];
        }
      >;
    }
  >();

  for (const item of regularItems) {
    const rawDate = String(getDateIso(item) || '').trim();
    const monthBucket = resolveHistoryMonthBucket(rawDate);
    const branchLabel = resolveCanonicalHistoryBranch(getBranch(item), configuredBranchNames);
    const branchKey = branchLabel.toLowerCase();
    const units = getUnits ? Number(getUnits(item)) || 0 : 0;
    const amount = getAmount ? Number(getAmount(item)) || 0 : 0;

    let dateGroup = dateGroups.get(monthBucket.key);
    if (!dateGroup) {
      dateGroup = {
        bucket: monthBucket,
        count: 0,
        totalUnits: 0,
        totalAmount: 0,
        latestDateIso: rawDate,
        branchMap: new Map(),
      };
      dateGroups.set(monthBucket.key, dateGroup);
    }

    dateGroup.count += 1;
    dateGroup.totalUnits += units;
    dateGroup.totalAmount += amount;
    if (getTimestamp(rawDate) > getTimestamp(dateGroup.latestDateIso)) {
      dateGroup.latestDateIso = rawDate;
    }

    let branchBucket = dateGroup.branchMap.get(branchKey);
    if (!branchBucket) {
      branchBucket = {
        label: branchLabel,
        totalUnits: 0,
        totalAmount: 0,
        latestDateIso: rawDate,
        items: [],
      };
      dateGroup.branchMap.set(branchKey, branchBucket);
    }

    branchBucket.items.push(item);
    branchBucket.totalUnits += units;
    branchBucket.totalAmount += amount;
    if (getTimestamp(rawDate) > getTimestamp(branchBucket.latestDateIso)) {
      branchBucket.latestDateIso = rawDate;
    }
  }

  const regularFolders: HistoryTopFolder<T>[] = Array.from(dateGroups.values())
    .sort((a, b) => b.bucket.sortKey.localeCompare(a.bucket.sortKey))
    .map((dateGroup) => {
      const subFolders: HistorySubFolder<T>[] = Array.from(dateGroup.branchMap.entries())
        .map(([branchKey, br]) => ({
          key: branchKey,
          label: br.label,
          count: br.items.length,
          totalUnits: getUnits ? br.totalUnits : undefined,
          totalAmount: getAmount ? br.totalAmount : undefined,
          latestDateIso: br.latestDateIso || undefined,
          items: br.items,
        }))
        .sort((a, b) => {
          const rankDiff =
            getBranchSortRank(a.label, configuredBranchNames) -
            getBranchSortRank(b.label, configuredBranchNames);
          if (rankDiff !== 0) return rankDiff;
          return a.label.localeCompare(b.label, 'es');
        });

      return {
        key: dateGroup.bucket.key,
        label: dateGroup.bucket.label,
        tone: 'default' as const,
        count: dateGroup.count,
        totalUnits: getUnits ? dateGroup.totalUnits : undefined,
        totalAmount: getAmount ? dateGroup.totalAmount : undefined,
        latestDateIso: dateGroup.latestDateIso || undefined,
        subFolders,
      };
    });

  if (isRejected && (alwaysShowRejectedFolder || rejectedItems.length > 0)) {
    const rejectedBranchMap = new Map<
      string,
      {
        label: string;
        totalUnits: number;
        totalAmount: number;
        latestDateIso: string;
        items: T[];
      }
    >();

    let rejectedUnits = 0;
    let rejectedAmount = 0;
    let latestRejectedDate = '';

    for (const item of rejectedItems) {
      const rawDate = String(getDateIso(item) || '').trim();
      const branchLabel = resolveCanonicalHistoryBranch(getBranch(item), configuredBranchNames);
      const branchKey = branchLabel.toLowerCase();
      const units = getUnits ? Number(getUnits(item)) || 0 : 0;
      const amount = getAmount ? Number(getAmount(item)) || 0 : 0;

      rejectedUnits += units;
      rejectedAmount += amount;
      if (getTimestamp(rawDate) > getTimestamp(latestRejectedDate)) {
        latestRejectedDate = rawDate;
      }

      let branchBucket = rejectedBranchMap.get(branchKey);
      if (!branchBucket) {
        branchBucket = {
          label: branchLabel,
          totalUnits: 0,
          totalAmount: 0,
          latestDateIso: rawDate,
          items: [],
        };
        rejectedBranchMap.set(branchKey, branchBucket);
      }

      branchBucket.items.push(item);
      branchBucket.totalUnits += units;
      branchBucket.totalAmount += amount;
      if (getTimestamp(rawDate) > getTimestamp(branchBucket.latestDateIso)) {
        branchBucket.latestDateIso = rawDate;
      }
    }

    const rejectedSubFolders: HistorySubFolder<T>[] = Array.from(rejectedBranchMap.entries())
      .map(([branchKey, br]) => ({
        key: branchKey,
        label: br.label,
        count: br.items.length,
        totalUnits: getUnits ? br.totalUnits : undefined,
        totalAmount: getAmount ? br.totalAmount : undefined,
        latestDateIso: br.latestDateIso || undefined,
        items: br.items,
      }))
      .sort((a, b) => {
        const rankDiff =
          getBranchSortRank(a.label, configuredBranchNames) -
          getBranchSortRank(b.label, configuredBranchNames);
        if (rankDiff !== 0) return rankDiff;
        return a.label.localeCompare(b.label, 'es');
      });

    const rejectedFolder: HistoryTopFolder<T> = {
      key: REJECTED_HISTORY_FOLDER_KEY,
      label: rejectedFolderLabel,
      tone: 'rejected',
      emptySubMessage: rejectedEmptyMessage,
      count: rejectedItems.length,
      totalUnits: getUnits ? rejectedUnits : undefined,
      totalAmount: getAmount ? rejectedAmount : undefined,
      latestDateIso: latestRejectedDate || undefined,
      subFolders: rejectedSubFolders,
    };

    return [rejectedFolder, ...regularFolders];
  }

  return regularFolders;
}
