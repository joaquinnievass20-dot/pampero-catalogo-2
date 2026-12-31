import React, { useState, useEffect, useMemo } from 'react';
import {
  CRMTask,
  CRMTaskAdvanceLog,
  CRMTaskBranchProgress,
  CRMTaskComment,
  CRMTaskEvidencePhoto,
  CRMTaskImportance,
  CRMTaskScheduleType,
  CRMTaskTag,
  CRMTaskTemplate,
  RegisteredUser,
  Seller,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  DEFAULT_TASK_COLUMNS,
  DEFAULT_TASK_TAGS,
  DEFAULT_TASK_TEMPLATES,
  KanbanColumnConfig,
  deleteCRMTask,
  recordAuditLog,
  saveCRMTask,
  subscribeToCRMTaskConfig,
  subscribeToCRMTasks,
  subscribeToFirestoreUsers,
  subscribeToKanbanColumns,
  uploadImageToStorage,
} from '../../services/firebase';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import { formatDateTime } from '../../utils/dateUtils';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { branchMatches, formatCompactBranchLabel } from '../../utils/rrhhBranches';
import {
  mergeTaskEvidencePhotos,
  resolvePhotoDisplayBranch,
  resolveTaskPhotoBranch,
} from '../../utils/taskPhotos';
import {
  useIndividualCollaborators,
  isBranchAccountSession,
  ensureBranchOperatorSession,
  requestBranchOperatorUnlock,
} from '../../utils/staffHelpers';
import { collectRealStaffAccounts, isBranchOrGenericAccountName } from '../../utils/teamAccountsRules';
import {
  appendTaskActivityEntry,
  canCollaboratorModifyTask,
  getSelectedBranchResponsibles,
  getTaskRegisteredByBranchList,
  isBranchResponsibleName,
  resolveDefaultTaskAssignees,
  sanitizeTaskSecondaryCollaborators,
} from '../../utils/taskResponsibles';
import {
  filterAssigneeOptionsForViewer,
  filterVisibleTasksForUser,
  getTaskVisibilityBadge,
  resolveTaskViewerContext,
} from '../../utils/taskVisibility';
import { CompactFilterBar, ActiveFilterChip } from './CompactFilterBar';
import { HistoryFolderBrowser } from './HistoryFolderBrowser';
import {
  buildTaskHistoryFolders,
  isTaskCompletedColumn,
  isTaskInHistory,
} from '../../utils/historyFolders';
import {
  isTaskBlocked,
  matchesTaskFilters,
  TaskBlockFilter,
  TaskDelayFilter,
  TaskProgressFilter,
} from '../../utils/crmFilterHelpers';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Building2,
  Calendar,
  CalendarClock,
  Camera,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Clock,
  Edit3,
  Eye,
  Filter,
  Flag,
  Image as ImageIcon,
  LayoutDashboard,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Tag,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
  ChevronDown,
} from 'lucide-react';
import { EditableZone } from '../shared/VisualEditorContext';

interface CRMTasksTabProps {
  userSession: UserSession | null;
  sellersList: Seller[];
  assignedBranch: string;
  assignedSellerName: string;
  activeStaffUser: string;
  activeOperatorName?: string;
  collaboratorOptions?: string[];
  isManager: boolean;
  canControlTasks?: boolean;
  crmScope: 'all' | 'branch_only' | 'own_only';
  isHeadquartersUser?: boolean;
  theme?: ThemeConfig;
  externalSubTab?: 'active' | 'history';
  onExternalSubTabChange?: (next: 'active' | 'history') => void;
}

const IMPORTANCE_META: Record<
  CRMTaskImportance,
  {
    weight: number;
    label: string;
    shortLabel: string;
    badgeClass: string;
    borderLeftColor: string;
    dotColor: string;
  }
> = {
  urgente: {
    weight: 4,
    label: 'Urgente (Máxima · Arriba)',
    shortLabel: 'Urgente',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    borderLeftColor: '#DC2626',
    dotColor: '#DC2626',
  },
  alta: {
    weight: 3,
    label: 'Alta',
    shortLabel: 'Alta',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-300',
    borderLeftColor: '#EA580C',
    dotColor: '#EA580C',
  },
  media: {
    weight: 2,
    label: 'Media',
    shortLabel: 'Media',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    borderLeftColor: '#D97706',
    dotColor: '#D97706',
  },
  baja: {
    weight: 1,
    label: 'Baja (Mínima · Abajo)',
    shortLabel: 'Baja',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    borderLeftColor: '#64748B',
    dotColor: '#64748B',
  },
};

const MONTHS_ES = [
  { num: 1, short: 'Ene', full: 'Enero' },
  { num: 2, short: 'Feb', full: 'Febrero' },
  { num: 3, short: 'Mar', full: 'Marzo' },
  { num: 4, short: 'Abr', full: 'Abril' },
  { num: 5, short: 'May', full: 'Mayo' },
  { num: 6, short: 'Jun', full: 'Junio' },
  { num: 7, short: 'Jul', full: 'Julio' },
  { num: 8, short: 'Ago', full: 'Agosto' },
  { num: 9, short: 'Sep', full: 'Septiembre' },
  { num: 10, short: 'Oct', full: 'Octubre' },
  { num: 11, short: 'Nov', full: 'Noviembre' },
  { num: 12, short: 'Dic', full: 'Diciembre' },
];

const WEEKDAYS_ES = [
  { num: 1, short: 'Lun', full: 'Lunes' },
  { num: 2, short: 'Mar', full: 'Martes' },
  { num: 3, short: 'Mié', full: 'Miércoles' },
  { num: 4, short: 'Jue', full: 'Jueves' },
  { num: 5, short: 'Vie', full: 'Viernes' },
  { num: 6, short: 'Sáb', full: 'Sábado' },
  { num: 0, short: 'Dom', full: 'Domingo' },
];

export function isTaskActiveForDate(task: CRMTask, refDate: Date = new Date()): boolean {
  const sType = task.scheduleType || 'immediate';
  if (sType === 'immediate') return true;
  const todayStr = refDate.toISOString().split('T')[0];
  const currentMonth = refDate.getMonth() + 1;
  const currentWeekday = refDate.getDay();

  if (sType === 'specific_date') {
    if (!task.activationDate) return true;
    return task.activationDate <= todayStr;
  }
  if (sType === 'periodic') {
    if (!task.activationDate) return true;
    return task.activationDate <= todayStr;
  }
  if (sType === 'weekdays') {
    const days = Array.isArray(task.recurrenceWeekdays) ? task.recurrenceWeekdays : [];
    if (days.length === 0) return true;
    if (task.activationDate && task.activationDate > todayStr) return false;
    return days.includes(currentWeekday);
  }
  if (sType === 'monthly') {
    const months = Array.isArray(task.activationMonths) ? task.activationMonths : [];
    if (months.length === 0) return true;
    return months.includes(currentMonth);
  }
  return true;
}

function getScheduleSummary(task: CRMTask): string | null {
  const sType = task.scheduleType || 'immediate';
  if (sType === 'immediate') return null;
  if (sType === 'specific_date') {
    return task.activationDate
      ? `Activa el ${task.activationDate.split('-').reverse().join('/')}`
      : 'Fecha programada';
  }
  if (sType === 'periodic') {
    const days = task.recurrenceDays || 7;
    return task.activationDate
      ? `Cada ${days}d (desde ${task.activationDate.split('-').reverse().join('/')})`
      : `Periódica (c/${days}d)`;
  }
  if (sType === 'weekdays') {
    const wds = (task.recurrenceWeekdays || [])
      .map((d) => WEEKDAYS_ES.find((x) => x.num === d)?.short)
      .filter(Boolean)
      .join(', ');
    return wds ? `Días: ${wds}` : 'Días de la semana';
  }
  if (sType === 'monthly') {
    const ms = (task.activationMonths || [])
      .map((m) => MONTHS_ES.find((x) => x.num === m)?.short)
      .filter(Boolean)
      .join(', ');
    return ms ? `Meses: ${ms}` : 'Mensual';
  }
  return null;
}

function getDeadlineStatus(dueDate?: string, dueTime?: string, isCompleted?: boolean) {
  if (!dueDate) {
    return { kind: 'none' as const, label: 'Sin plazo límite', badgeClass: 'bg-neutral-100 text-neutral-600 border-neutral-200' };
  }
  const timePart = dueTime && /^\d{2}:\d{2}$/.test(dueTime) ? dueTime : '23:59';
  const target = new Date(`${dueDate}T${timePart}:00`);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const dueDayStart = new Date(`${dueDate}T00:00:00`);
  const diffDays = Math.round((dueDayStart.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24));

  const formattedDate = `${dueDate.split('-').reverse().join('/')}${dueTime ? ` ${dueTime}` : ''}`;

  if (isCompleted) {
    return {
      kind: 'completed' as const,
      label: `Plazo: ${formattedDate}`,
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (target.getTime() < Date.now() || diffDays < 0) {
    return {
      kind: 'overdue' as const,
      label: diffDays < 0 ? `Vencida (${Math.abs(diffDays)}d) · ${formattedDate}` : `Vencida · ${formattedDate}`,
      badgeClass: 'bg-red-100 text-red-800 border-red-300',
    };
  }
  if (diffDays === 0) {
    return {
      kind: 'today' as const,
      label: `Vence hoy · ${formattedDate}`,
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    };
  }
  if (diffDays <= 2) {
    return {
      kind: 'soon' as const,
      label: `En ${diffDays}d · ${formattedDate}`,
      badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    };
  }
  return {
    kind: 'ok' as const,
    label: formattedDate,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  };
}

function sortTasksByImportance(list: CRMTask[]): CRMTask[] {
  return [...list].sort((a, b) => {
    const wa = IMPORTANCE_META[a.importance]?.weight ?? 2;
    const wb = IMPORTANCE_META[b.importance]?.weight ?? 2;
    if (wb !== wa) return wb - wa;

    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;

    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

async function compressImageToDataUrl(file: File, maxDim = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const ratio = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo de imagen.'));
    reader.readAsDataURL(file);
  });
}

export const CRMTasksTab: React.FC<CRMTasksTabProps> = ({
  userSession,
  sellersList,
  assignedBranch,
  assignedSellerName,
  activeStaffUser,
  activeOperatorName = '',
  collaboratorOptions: collaboratorOptionsProp,
  isManager,
  canControlTasks: canControlProp,
  crmScope,
  isHeadquartersUser = false,
  theme,
  externalSubTab,
  onExternalSubTabChange,
}) => {
  const {
    branches: configuredBranches,
    branchNames: configuredBranchNames,
    resolveBranch: resolveConfiguredBranch,
  } = useConfiguredBranches();
  const {
    collaborators: individualCollaborators,
    employees,
    legajos,
    activeOperator: hookActiveOperator,
  } = useIndividualCollaborators();
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>([]);
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const isBranchPC = isBranchAccountSession(userSession, employees);
  const resolvedActiveOperator = isBranchPC ? (activeOperatorName || hookActiveOperator || '').trim() : '';

  const showPermissionAlert = (msg: string) => {
    setPermissionNotice(msg);
    setTimeout(() => setPermissionNotice(null), 5000);
  };
  const [columns, setColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_tasks_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(sanitizeObjectEncoding);
        }
      }
    } catch {}
    return DEFAULT_TASK_COLUMNS.map(sanitizeObjectEncoding);
  });

  const [tasks, setTasks] = useState<CRMTask[]>([]);
  const [taskTags, setTaskTags] = useState<CRMTaskTag[]>(DEFAULT_TASK_TAGS);
  const [taskTemplates, setTaskTemplates] = useState<CRMTaskTemplate[]>(DEFAULT_TASK_TEMPLATES);
  const [returnTaskModal, setReturnTaskModal] = useState<{
    task: CRMTask;
    targetColId: string;
    prevColLabel: string;
    nextColLabel: string;
    verifiedActor: string;
    verifiedOperator?: string;
    reason: string;
  } | null>(null);

  const hasControlPermission = Boolean(
    userSession?.role === 'admin' ||
      isManager ||
      canControlProp ||
      userSession?.canControlTasks
  );

  useEffect(() => {
    const unsubCols = subscribeToKanbanColumns((data) => {
      if (Array.isArray(data.tasks) && data.tasks.length > 0) {
        setColumns(data.tasks.map(sanitizeObjectEncoding));
      }
    });
    const unsubTasks = subscribeToCRMTasks((fetched) => {
      setTasks(fetched.map(sanitizeObjectEncoding));
    });
    const unsubCfg = subscribeToCRMTaskConfig((cfg) => {
      if (Array.isArray(cfg.tags) && cfg.tags.length > 0) setTaskTags(cfg.tags);
      if (Array.isArray(cfg.templates)) setTaskTemplates(cfg.templates);
    });
    const unsubUsers = subscribeToFirestoreUsers((list) => {
      if (Array.isArray(list)) setRegisteredUsers(list);
    });
    return () => {
      unsubCols();
      unsubTasks();
      unsubCfg();
      unsubUsers();
    };
  }, []);

  // Únicamente cuentas reales y activas: Administradores, Encargados y Empleados
  const realStaffAccounts = useMemo(
    () => collectRealStaffAccounts(employees, registeredUsers),
    [employees, registeredUsers]
  );

  const teamMembers = useMemo(
    () => realStaffAccounts.map((acc) => acc.name),
    [realStaffAccounts]
  );

  const currentUserLabel = useMemo(() => {
    return (assignedSellerName || activeStaffUser || 'Personal Pampero').trim();
  }, [assignedSellerName, activeStaffUser]);

  const viewerContext = useMemo(
    () =>
      resolveTaskViewerContext({
        userSession,
        assignedBranch,
        assignedSellerName: currentUserLabel,
        crmScope,
        employees,
        registeredUsers,
        staffAccounts: realStaffAccounts,
        branches: configuredBranches,
        configuredBranchNames,
      }),
    [
      userSession,
      assignedBranch,
      currentUserLabel,
      crmScope,
      employees,
      registeredUsers,
      realStaffAccounts,
      configuredBranches,
      configuredBranchNames,
    ]
  );

  const canFilterAnyBranch = viewerContext.canViewAllBranches;

  const visibleAssigneeFilterOptions = useMemo(
    () =>
      filterAssigneeOptionsForViewer({
        staffAccounts: realStaffAccounts,
        configuredBranchNames,
        viewerContext,
      }),
    [realStaffAccounts, configuredBranchNames, viewerContext]
  );

  // Filtros
  const [assigneeFilter, setAssigneeFilter] = useState('todos');
  const [branchFilter, setBranchFilter] = useState(() => {
    if (!canFilterAnyBranch && assignedBranch && assignedBranch.toLowerCase() !== 'todas') {
      return resolveConfiguredBranch(assignedBranch, true);
    }
    return 'todos';
  });
  const prevCanFilterAnyBranchRef = React.useRef(canFilterAnyBranch);
  useEffect(() => {
    if (prevCanFilterAnyBranchRef.current !== canFilterAnyBranch) {
      prevCanFilterAnyBranchRef.current = canFilterAnyBranch;
      if (canFilterAnyBranch) {
        setBranchFilter('todos');
      } else if (assignedBranch && assignedBranch.toLowerCase() !== 'todas') {
        setBranchFilter(resolveConfiguredBranch(assignedBranch, true));
      }
    }
  }, [canFilterAnyBranch, assignedBranch, resolveConfiguredBranch]);
  const [importanceFilter, setImportanceFilter] = useState<'todas' | CRMTaskImportance>('todas');
  const [tagFilter, setTagFilter] = useState<string>('todas');
  const [delayFilter, setDelayFilter] = useState<TaskDelayFilter>('all');
  const [blockFilter, setBlockFilter] = useState<TaskBlockFilter>('all');
  const [progressFilter, setProgressFilter] = useState<TaskProgressFilter>('all');
  const [scheduleViewFilter, setScheduleViewFilter] = useState<'active' | 'scheduled' | 'all'>('active');
  const [onlyOverdueOrUrgent, setOnlyOverdueOrUrgent] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Drag & Drop
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  // Modal crear / editar tarea + ver ficha solo lectura + avances + comentarios + evidencias + programación
  const [showModal, setShowModal] = useState(false);
  const [editingTask, setEditingTask] = useState<CRMTask | null>(null);
  const [viewingTask, setViewingTask] = useState<CRMTask | null>(null);
  const [photoUploadBranch, setPhotoUploadBranch] = useState<string>('');
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    branchLabel?: string;
    uploadedBy?: string;
    createdAt?: string;
  } | null>(null);

  // Form states
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState('');
  const [importance, setImportance] = useState<CRMTaskImportance>('media');
  const [assignedToList, setAssignedToList] = useState<string[]>([]);
  const [secondaryCollaborators, setSecondaryCollaborators] = useState<string[]>([]);
  const [branch, setBranch] = useState(() =>
    assignedBranch && assignedBranch.toLowerCase() !== 'todas'
      ? resolveConfiguredBranch(assignedBranch, true)
      : configuredBranchNames[0] || 'Pampero Maipú'
  );
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [requiredAdvance, setRequiredAdvance] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [targetProgressPercent, setTargetProgressPercent] = useState(100);
  const [progressPercent, setProgressPercent] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  // Programación / Activación & Alcance / Multi-local
  const [scheduleType, setScheduleType] = useState<CRMTaskScheduleType>('immediate');
  const [activationDate, setActivationDate] = useState('');
  const [recurrenceDays, setRecurrenceDays] = useState(7);
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<number[]>([]);
  const [activationMonths, setActivationMonths] = useState<number[]>([]);
  const [taskScope, setTaskScope] = useState<'local' | 'personal'>('local');
  const [sendToMultiBranch, setSendToMultiBranch] = useState(false);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [multiBranchMode, setMultiBranchMode] = useState<'duplicate' | 'shared'>('shared');

  // Avances, Comentarios Inmutables & Fotos de Respaldo
  const [newAdvanceNote, setNewAdvanceNote] = useState('');
  const [advanceLogs, setAdvanceLogs] = useState<CRMTaskAdvanceLog[]>([]);
  const [comments, setComments] = useState<CRMTaskComment[]>([]);
  const [newCommentText, setNewCommentText] = useState('');
  const [evidencePhotos, setEvidencePhotos] = useState<CRMTaskEvidencePhoto[]>([]);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const [taskSubTabState, setTaskSubTabState] = useState<'active' | 'history'>(
    externalSubTab || 'active'
  );
  const [assigneeMenuOpen, setAssigneeMenuOpen] = useState(false);
  const [assigneeMenuSearch, setAssigneeMenuSearch] = useState('');
  const assigneeMenuRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalSubTab && externalSubTab !== taskSubTabState) {
      setTaskSubTabState(externalSubTab);
    }
  }, [externalSubTab]);

  useEffect(() => {
    if (!assigneeMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (assigneeMenuRef.current && !assigneeMenuRef.current.contains(e.target as Node)) {
        setAssigneeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAssigneeMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [assigneeMenuOpen]);

  const taskSubTab = taskSubTabState;
  const setTaskSubTab = (next: 'active' | 'history') => {
    setTaskSubTabState(next);
    if (onExternalSubTabChange) onExternalSubTabChange(next);
  };
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const showHistoryNotice = (msg: string) => {
    setHistoryNotice(msg);
    setTimeout(() => {
      setHistoryNotice((prev) => (prev === msg ? null : prev));
    }, 5000);
  };

  const lastColId = columns[columns.length - 1]?.id || 'completada';

  const getEffectiveColumnId = (t: CRMTask): string => {
    if (t.columnId && columns.some((c) => c.id === t.columnId)) return t.columnId;
    return columns[0]?.id || 'pendiente';
  };

  // Visibilidad estricta por rol, sucursal y Casa Central:
  // - Tareas de Administradores -> SOLO Administradores
  // - Tareas de Encargados -> SOLO Administradores y Encargados
  // - Tareas de Sucursal / Operativas -> Admin, Encargados, Casa Central (todas las sucursales) y sucursal/personal asociado
  const roleScopedTasks = useMemo(
    () =>
      filterVisibleTasksForUser(tasks, {
        userSession,
        assignedBranch,
        assignedSellerName: currentUserLabel,
        crmScope,
        employees,
        registeredUsers,
        staffAccounts: realStaffAccounts,
        branches: configuredBranches,
        configuredBranchNames,
      }),
    [
      tasks,
      userSession,
      assignedBranch,
      currentUserLabel,
      crmScope,
      employees,
      registeredUsers,
      realStaffAccounts,
      configuredBranches,
      configuredBranchNames,
    ]
  );

  const liveViewingTask = useMemo(() => {
    if (!viewingTask) return null;
    const found = roleScopedTasks.find((t) => t.id === viewingTask.id);
    if (found) return found;
    return tasks.some((t) => t.id === viewingTask.id) ? null : viewingTask;
  }, [viewingTask, roleScopedTasks, tasks]);

  const scheduledFutureCount = useMemo(
    () => roleScopedTasks.filter((t) => !isTaskActiveForDate(t)).length,
    [roleScopedTasks]
  );

  // Resumen por usuario para Encargado del Local / Controlador / Admin
  const managerOverview = useMemo(() => {
    const activeScoped = roleScopedTasks.filter((t) => isTaskActiveForDate(t));
    const total = activeScoped.length;
    const completed = activeScoped.filter((t) => getEffectiveColumnId(t) === lastColId).length;
    const avgProgress =
      total > 0
        ? Math.round(activeScoped.reduce((acc, t) => acc + (Number(t.progressPercent) || 0), 0) / total)
        : 0;
    const overdueCount = activeScoped.filter((t) => {
      const isComp = getEffectiveColumnId(t) === lastColId;
      return getDeadlineStatus(t.dueDate, t.dueTime, isComp).kind === 'overdue';
    }).length;
    const urgentCount = activeScoped.filter(
      (t) => t.importance === 'urgente' && getEffectiveColumnId(t) !== lastColId
    ).length;

    const byUserMap = new Map<
      string,
      { name: string; total: number; completed: number; avgProgress: number; overdue: number }
    >();
    activeScoped.forEach((t) => {
      const rawAssignees =
        Array.isArray(t.assignedToList) && t.assignedToList.length > 0
          ? t.assignedToList
          : [t.assignedTo || 'Sin asignar'];
      const secondaryList = getTaskRegisteredByBranchList(t);
      const nonBranchAssignees = rawAssignees
        .map((x) => fixUtf8Encoding(x || 'Sin asignar'))
        .filter((x) => !isBranchOrGenericAccountName(x, employees) && x.toLowerCase() !== 'sin asignar');
      const combinedIndividuals = Array.from(
        new Set([...nonBranchAssignees, ...secondaryList])
      );
      const whoList =
        combinedIndividuals.length > 0
          ? combinedIndividuals
          : rawAssignees.map((x) => fixUtf8Encoding(x || 'Sin asignar'));

      whoList.forEach((who) => {
        const prev = byUserMap.get(who) || { name: who, total: 0, completed: 0, avgProgress: 0, overdue: 0 };
        const isComp = getEffectiveColumnId(t) === lastColId;
        const isOv = getDeadlineStatus(t.dueDate, t.dueTime, isComp).kind === 'overdue';
        const nextTotal = prev.total + 1;
        const sumPct = prev.avgProgress * prev.total + (Number(t.progressPercent) || 0);
        byUserMap.set(who, {
          name: who,
          total: nextTotal,
          completed: prev.completed + (isComp ? 1 : 0),
          avgProgress: Math.round(sumPct / nextTotal),
          overdue: prev.overdue + (isOv ? 1 : 0),
        });
      });
    });

    return {
      total,
      completed,
      avgProgress,
      overdueCount,
      urgentCount,
      byUser: Array.from(byUserMap.values()).sort((a, b) => b.total - a.total),
    };
  }, [roleScopedTasks, lastColId, columns, employees]);

  // Filtros UI aplicados sobre roleScopedTasks
  const filteredTasks = useMemo(() => {
    return roleScopedTasks.filter((t) => {
      const activeNow = isTaskActiveForDate(t);
      if (scheduleViewFilter === 'active' && !activeNow) return false;
      if (scheduleViewFilter === 'scheduled' && activeNow) return false;

      const assignees = [
        t.assignedTo || '',
        ...(Array.isArray(t.assignedToList) ? t.assignedToList : []),
        t.secondaryCollaborator || '',
        ...(Array.isArray(t.secondaryCollaborators) ? t.secondaryCollaborators : []),
      ].map((x) => x.toLowerCase());

      const matchesAssignee =
        assigneeFilter === 'todos' || assignees.some((a) => a === assigneeFilter.toLowerCase());
      const matchesBranch =
        branchFilter === 'todos'
          ? true
          : branchFilter.toLowerCase() === 'todas'
            ? t.taskScope !== 'personal' &&
              (Boolean((t.branch || '').trim()) ||
                (Array.isArray(t.targetBranches) && t.targetBranches.length > 0))
            : branchMatches(t.branch, branchFilter) ||
              (Array.isArray(t.targetBranches) &&
                t.targetBranches.some((tb) => branchMatches(tb, branchFilter)));
      const matchesImportance =
        importanceFilter === 'todas' || t.importance === importanceFilter;
      const matchesTag =
        tagFilter === 'todas' ||
        (Array.isArray(t.tags) && t.tags.some((tg) => tg.toLowerCase() === tagFilter.toLowerCase()));

      const isComp = getEffectiveColumnId(t) === lastColId;
      const dl = getDeadlineStatus(t.dueDate, t.dueTime, isComp);
      if (onlyOverdueOrUrgent && dl.kind !== 'overdue' && t.importance !== 'urgente') {
        return false;
      }

      if (
        !matchesTaskFilters(t, {
          search: searchQuery,
          tag: tagFilter === 'todas' ? 'todos' : tagFilter,
          delay: delayFilter,
          blocked: blockFilter,
          progress: progressFilter,
          importance: importanceFilter,
        })
      ) {
        return false;
      }

      return matchesAssignee && matchesBranch && matchesImportance && matchesTag;
    });
  }, [
    roleScopedTasks,
    scheduleViewFilter,
    assigneeFilter,
    branchFilter,
    importanceFilter,
    tagFilter,
    delayFilter,
    blockFilter,
    progressFilter,
    onlyOverdueOrUrgent,
    searchQuery,
    lastColId,
    columns,
  ]);

  const activeFilteredTasks = useMemo(
    () => filteredTasks.filter((t) => !isTaskInHistory(t, lastColId)),
    [filteredTasks, lastColId]
  );

  const historyFilteredTasks = useMemo(
    () =>
      filteredTasks
        .filter((t) => isTaskInHistory(t, lastColId))
        .sort((a, b) => {
          const ta = new Date(a.archivedAt || a.updatedAt || a.createdAt || 0).getTime() || 0;
          const tb = new Date(b.archivedAt || b.updatedAt || b.createdAt || 0).getTime() || 0;
          return tb - ta;
        }),
    [filteredTasks, lastColId]
  );

  const taskHistoryFolders = useMemo(
    () => buildTaskHistoryFolders(historyFilteredTasks, configuredBranchNames, taskTags),
    [historyFilteredTasks, configuredBranchNames, taskTags]
  );

  const applyTemplateToForm = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = taskTemplates.find((x) => x.id === tplId);
    if (!tpl) return;
    setTitle(fixUtf8Encoding(tpl.title));
    setDescription(fixUtf8Encoding(tpl.description || ''));
    setImportance(tpl.defaultImportance || 'media');
    setSelectedTags(Array.isArray(tpl.defaultTags) ? tpl.defaultTags : []);
    if (tpl.defaultRequiredAdvance) setRequiredAdvance(fixUtf8Encoding(tpl.defaultRequiredAdvance));
    if (tpl.defaultTargetProgressPercent) setTargetProgressPercent(tpl.defaultTargetProgressPercent);
    if (tpl.defaultBranch && (userSession?.role === 'admin' || !assignedBranch || assignedBranch === 'Todas')) {
      setBranch(resolveConfiguredBranch(tpl.defaultBranch, true));
    }
    if (tpl.defaultScheduleType) {
      setScheduleType(tpl.defaultScheduleType);
    }
    if (Array.isArray(tpl.defaultRecurrenceWeekdays)) {
      setRecurrenceWeekdays(tpl.defaultRecurrenceWeekdays);
    }
    if (tpl.defaultRecurrenceDays) {
      setRecurrenceDays(tpl.defaultRecurrenceDays);
    }
  };

  const openNewModal = (defaultColId?: string) => {
    setEditingTask(null);
    setSelectedTemplateId('');
    setTitle('');
    setDescription('');
    setColumnId(defaultColId || columns[0]?.id || 'pendiente');
    setImportance('media');
    const defaultAssignees = resolveDefaultTaskAssignees({
      isBranchPC,
      resolvedActiveOperator,
      currentUserLabel,
      teamMembers,
    });
    setAssignedToList(defaultAssignees);
    setSecondaryCollaborators(isBranchPC && resolvedActiveOperator ? [resolvedActiveOperator] : []);
    setBranch(
      assignedBranch && assignedBranch.toLowerCase() !== 'todas'
        ? resolveConfiguredBranch(assignedBranch, true)
        : configuredBranchNames[0] || 'Pampero Ciudad de Mendoza'
    );
    setTaskScope('local');
    setSendToMultiBranch(false);
    setSelectedBranches(configuredBranchNames);
    setMultiBranchMode('shared');
    setDueDate('');
    setDueTime('');
    setRequiredAdvance('');
    setBlockReason('');
    setTargetProgressPercent(100);
    setProgressPercent(0);
    setSelectedTags([]);
    setScheduleType('immediate');
    setActivationDate('');
    setRecurrenceDays(7);
    setRecurrenceWeekdays([]);
    setActivationMonths([]);
    setNewAdvanceNote('');
    setAdvanceLogs([]);
    setComments([]);
    setNewCommentText('');
    setEvidencePhotos([]);
    setShowModal(true);
  };

  const openEditModal = (task: CRMTask) => {
    setEditingTask(task);
    setSelectedTemplateId(task.templateId || '');
    setTitle(fixUtf8Encoding(task.title || ''));
    setDescription(fixUtf8Encoding(task.description || ''));
    setColumnId(getEffectiveColumnId(task));
    setImportance(task.importance || 'media');
    const initialList = Array.from(
      new Set(
        [
          ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
          task.assignedTo,
        ]
          .map((x) => fixUtf8Encoding(String(x || '').trim()))
          .filter(Boolean)
      )
    );
    setAssignedToList(initialList);
    setSecondaryCollaborators(getTaskRegisteredByBranchList(task));
    setBranch(resolveConfiguredBranch(task.branch || assignedBranch || '', true));
    setTaskScope(task.taskScope || 'local');
    const hasMulti = Array.isArray(task.targetBranches) && task.targetBranches.length > 1;
    setSendToMultiBranch(hasMulti);
    setSelectedBranches(hasMulti ? task.targetBranches! : configuredBranchNames);
    setMultiBranchMode(task.multiBranchMode || 'shared');
    setDueDate(task.dueDate || '');
    setDueTime(task.dueTime || '');
    setRequiredAdvance(fixUtf8Encoding(task.requiredAdvance || ''));
    setBlockReason(fixUtf8Encoding(task.blockReason || ''));
    setTargetProgressPercent(task.targetProgressPercent ?? 100);
    setProgressPercent(Number(task.progressPercent) || 0);
    setSelectedTags(Array.isArray(task.tags) ? task.tags : []);
    setScheduleType(task.scheduleType || 'immediate');
    setActivationDate(task.activationDate || '');
    setRecurrenceDays(task.recurrenceDays || 7);
    setRecurrenceWeekdays(Array.isArray(task.recurrenceWeekdays) ? task.recurrenceWeekdays : []);
    setActivationMonths(Array.isArray(task.activationMonths) ? task.activationMonths : []);
    setNewAdvanceNote('');
    setAdvanceLogs(Array.isArray(task.advanceLogs) ? task.advanceLogs : []);
    setComments(Array.isArray(task.comments) ? task.comments : []);
    setNewCommentText('');
    setEvidencePhotos(Array.isArray(task.evidencePhotos) ? task.evidencePhotos : []);
    setShowModal(true);
  };

  const toggleResponsible = (personOrBranch: string) => {
    const clean = personOrBranch.trim();
    if (!clean) return;
    setAssignedToList((prev) => {
      const exists = prev.some((p) => p.toLowerCase() === clean.toLowerCase());
      let next: string[];
      if (exists) {
        next = prev.filter((p) => p.toLowerCase() !== clean.toLowerCase());
      } else {
        next = [...prev, clean];
      }
      // Si en nueva tarea eligió una sola sucursal responsable, sincronizar el campo Local / Sucursal
      if (!editingTask && !sendToMultiBranch) {
        const selectedBranchesInList = getSelectedBranchResponsibles(next, configuredBranchNames);
        if (selectedBranchesInList.length === 1) {
          setBranch(selectedBranchesInList[0]);
        }
      }
      return next;
    });
  };

  const handleAddAdvanceLogInline = async () => {
    const cleanNote = newAdvanceNote.trim();
    if (!cleanNote) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para registrar este avance.'
    );
    if (!auth.ok) return;
    const actor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;
    const entry: CRMTaskAdvanceLog = sanitizeObjectEncoding({
      id: `adv-${Date.now()}`,
      author: actor,
      authorRole: userSession?.role === 'admin' ? 'admin' : isManager ? 'local' : 'vendedor',
      note: cleanNote,
      progressPercent,
      createdAt: new Date().toISOString(),
    });
    setAdvanceLogs((prev) => [entry, ...prev]);
    setNewAdvanceNote('');
  };

  // Historial INMUTABLE de comentarios (solo agregar, nunca borrar)
  const handleAddImmutableComment = async () => {
    const cleanText = newCommentText.trim();
    if (!cleanText) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para publicar este comentario.'
    );
    if (!auth.ok) return;
    const actor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;
    const commentEntry: CRMTaskComment = sanitizeObjectEncoding({
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      author: actor,
      authorEmail: userSession?.email,
      authorRole: userSession?.role === 'admin' ? 'admin' : isManager ? 'local' : 'vendedor',
      text: cleanText,
      createdAt: new Date().toISOString(),
    });
    const nextComments = [...comments, commentEntry];
    setComments(nextComments);
    setNewCommentText('');

    // Si estamos editando una tarea existente, persistir el comentario al instante aunque no presione Guardar Cambios
    if (editingTask) {
      const existingGuaranteed = Array.isArray(editingTask.comments) ? editingTask.comments : [];
      const mergedMap = new Map<string, CRMTaskComment>();
      [...existingGuaranteed, ...nextComments].forEach((c) => mergedMap.set(c.id, c));
      const mergedComments = Array.from(mergedMap.values());
      const mergedBranchParticipants = sanitizeTaskSecondaryCollaborators({
        isNewTask: false,
        isBranchPC,
        verifiedOperator: auth.operatorName,
        currentSecondary: getTaskRegisteredByBranchList(editingTask),
      });
      const updatedTask: CRMTask = {
        ...editingTask,
        comments: mergedComments,
        secondaryCollaborator: mergedBranchParticipants.secondaryCollaborator,
        secondaryCollaborators: mergedBranchParticipants.secondaryCollaborators,
        activityLog: appendTaskActivityEntry(editingTask.activityLog, {
          actor: actor,
          viaBranchPC: isBranchPC,
          branch: editingTask.branch,
          action: 'comment',
          summary: `Agregó comentario: "${cleanText.slice(0, 70)}${cleanText.length > 70 ? '…' : ''}"`,
        }),
        updatedAt: new Date().toISOString(),
      };
      setEditingTask(updatedTask);
      if (mergedBranchParticipants.secondaryCollaborators) {
        setSecondaryCollaborators(mergedBranchParticipants.secondaryCollaborators);
      }
      setTasks((prev) => [updatedTask, ...prev.filter((t) => t.id !== updatedTask.id)]);
      await saveCRMTask(updatedTask).catch(() => {});
    }
  };

  const canUploadPhotosToTask = (task?: CRMTask | null): boolean => {
    if (!task) return true; // Al crear una tarea nueva
    return canCollaboratorModifyTask({
      task,
      actorName: (isBranchPC && resolvedActiveOperator) ? resolvedActiveOperator : currentUserLabel,
      userSession: userSession || undefined,
      hasControlPermission,
      assignedBranch,
      configuredBranchNames,
      employees,
      registeredUsers,
      branches: configuredBranches,
    });
  };

  // Subir fotos de respaldo (sube a Firebase Storage con nombre del local y persiste de inmediato en tareas existentes)
  const uploadTaskEvidenceFiles = async (
    files: FileList | null,
    targetTask?: CRMTask | null,
    explicitBranch?: string
  ) => {
    if (!files || files.length === 0) return;
    if (!canUploadPhotosToTask(targetTask ?? editingTask)) {
      showPermissionAlert('No tenés permisos para cargar fotos en esta tarea.');
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para cargar fotos de respaldo.'
    );
    if (!auth.ok) return;

    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;
    const effectiveTask = targetTask ?? editingTask;
    const isSharedTask = effectiveTask
      ? effectiveTask.multiBranchMode === 'shared'
      : taskScope === 'local' && multiBranchMode === 'shared' && selectedBranches.length > 1;
    const taskTargetBranches = effectiveTask
      ? (Array.isArray(effectiveTask.targetBranches) ? effectiveTask.targetBranches : [])
      : selectedBranches;
    const photoBranch = resolveTaskPhotoBranch({
      selectedPhotoBranch: explicitBranch || photoUploadBranch,
      userAssignedBranch: assignedBranch,
      taskBranch: effectiveTask ? effectiveTask.branch : branch,
      isSharedTask,
      targetBranches: taskTargetBranches,
      branches: configuredBranches,
    });

    setIsUploadingPhoto(true);
    try {
      const added: CRMTaskEvidencePhoto[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        let finalUrl = '';
        try {
          // Subir directamente a Firebase Storage para que nunca supere el límite de 1 MB de Firestore
          finalUrl = await uploadImageToStorage(f, 'crm_task_photos');
        } catch (storageErr) {
          console.warn('[CRM Tareas] Falló subida directa a Storage, intentando con imagen comprimida:', storageErr);
          const compressedDataUrl = await compressImageToDataUrl(f, 800, 0.68);
          try {
            finalUrl = await uploadImageToStorage(compressedDataUrl, 'crm_task_photos');
          } catch {
            // Último recurso muy liviano solo si Storage no está configurado
            finalUrl = await compressImageToDataUrl(f, 640, 0.52);
          }
        }
        added.push({
          id: `ev-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          url: finalUrl,
          caption: f.name,
          uploadedBy: verifiedActor,
          uploadedByEmail: userSession?.email,
          branch: photoBranch,
          createdAt: new Date().toISOString(),
        });
      }

      if (effectiveTask) {
        const latestInState = tasks.find((t) => t.id === effectiveTask.id) || effectiveTask;
        const mergedPhotos = mergeTaskEvidencePhotos(
          [
            ...(Array.isArray(latestInState.evidencePhotos) ? latestInState.evidencePhotos : []),
            ...(editingTask?.id === effectiveTask.id ? evidencePhotos : []),
          ],
          added
        );
        const nowIso = new Date().toISOString();
        const updatedTask: CRMTask = {
          ...latestInState,
          evidencePhotos: mergedPhotos,
          activityLog: appendTaskActivityEntry(latestInState.activityLog, {
            actor: verifiedActor,
            viaBranchPC: isBranchPC,
            branch: photoBranch,
            action: 'edited',
            summary: `Cargó ${added.length} foto${added.length === 1 ? '' : 's'} de respaldo (${formatCompactBranchLabel(photoBranch)})`,
            createdAt: nowIso,
          }),
          updatedAt: nowIso,
        };

        setTasks((prev) => [updatedTask, ...prev.filter((t) => t.id !== updatedTask.id)]);
        if (editingTask?.id === updatedTask.id) {
          setEditingTask(updatedTask);
          setEvidencePhotos(mergedPhotos);
        }
        if (viewingTask?.id === updatedTask.id) {
          setViewingTask(updatedTask);
        }

        const saveRes = await saveCRMTask(updatedTask);
        if (!saveRes.success) {
          showPermissionAlert(
            `Las fotos se cargaron localmente pero falló la sincronización en la nube: ${saveRes.error || 'reintentá en unos segundos'}.`
          );
        }
      } else {
        setEvidencePhotos((prev) => mergeTaskEvidencePhotos(prev, added));
      }
    } catch (err) {
      console.error('Error subiendo foto de respaldo:', err);
      showPermissionAlert('No se pudo procesar la foto seleccionada. Intentá con otra imagen.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleUploadEvidencePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    await uploadTaskEvidenceFiles(files, editingTask, photoUploadBranch);
    e.target.value = '';
  };

  const handleUploadEvidencePhotosFromViewer = async (
    e: React.ChangeEvent<HTMLInputElement>,
    task: CRMTask
  ) => {
    const files = e.target.files;
    await uploadTaskEvidenceFiles(files, task, photoUploadBranch);
    e.target.value = '';
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para guardar esta tarea.'
    );
    if (!auth.ok) return;

    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;

    if (
      editingTask &&
      !canCollaboratorModifyTask({
        task: editingTask,
        actorName: verifiedActor,
        userSession,
        hasControlPermission,
        assignedBranch,
        configuredBranchNames,
        employees,
        registeredUsers,
        branches: configuredBranches,
      })
    ) {
      showPermissionAlert(
        `Solo los responsables asignados y administradores pueden modificar esta tarea.`
      );
      return;
    }

    const chosenCol = columnId || columns[0]?.id || 'pendiente';
    const finalProgress = chosenCol === lastColId && progressPercent === 0 ? 100 : progressPercent;

    let nextLogs = [...advanceLogs];
    if (newAdvanceNote.trim()) {
      nextLogs = [
        sanitizeObjectEncoding({
          id: `adv-${Date.now()}`,
          author: verifiedActor,
          authorRole: userSession?.role === 'admin' ? 'admin' : isManager ? 'local' : 'vendedor',
          note: newAdvanceNote.trim(),
          progressPercent: finalProgress,
          createdAt: new Date().toISOString(),
        }),
        ...nextLogs,
      ];
    }

    // Preservar siempre los comentarios inmutables previos + nuevo comentario si escribió sin apretar botón
    const baseImmutable = Array.isArray(editingTask?.comments) ? editingTask.comments : [];
    const commentMap = new Map<string, CRMTaskComment>();
    [...baseImmutable, ...comments].forEach((c) => commentMap.set(c.id, c));
    if (newCommentText.trim()) {
      const inlineCmt: CRMTaskComment = sanitizeObjectEncoding({
        id: `cmt-${Date.now()}`,
        author: verifiedActor,
        authorEmail: userSession?.email,
        authorRole: userSession?.role === 'admin' ? 'admin' : isManager ? 'local' : 'vendedor',
        text: newCommentText.trim(),
        createdAt: new Date().toISOString(),
      });
      commentMap.set(inlineCmt.id, inlineCmt);
    }
    const finalComments = Array.from(commentMap.values());

    const canEditDeadlines = !editingTask || hasControlPermission;
    const effectiveDueDate = canEditDeadlines ? (dueDate || undefined) : editingTask?.dueDate;
    const effectiveDueTime = canEditDeadlines ? (dueTime || undefined) : editingTask?.dueTime;
    const effectiveRequiredAdvance = canEditDeadlines
      ? (requiredAdvance.trim() || undefined)
      : editingTask?.requiredAdvance;
    const effectiveTargetPct = canEditDeadlines
      ? Math.max(1, Math.min(100, Number(targetProgressPercent) || 100))
      : (editingTask?.targetProgressPercent ?? 100);

    if (assignedToList.length === 0) {
      showPermissionAlert('Seleccioná al menos un responsable (colaborador o sucursal) antes de guardar la tarea.');
      return;
    }
    const finalAssignees = [...assignedToList];
    const sanitizedSecondary = sanitizeTaskSecondaryCollaborators({
      isNewTask: !editingTask,
      isBranchPC,
      verifiedOperator: auth.operatorName,
      currentSecondary: secondaryCollaborators,
    });
    const basePct = Math.max(0, Math.min(100, Number(finalProgress) || 0));

    // Caso 1: Nueva tarea enviada a múltiples locales en modo DUPLICAR por local
    if (!editingTask && sendToMultiBranch && selectedBranches.length > 0 && multiBranchMode === 'duplicate') {
      const createdList: CRMTask[] = selectedBranches.map((br, idx) => {
        const resolvedBr = resolveConfiguredBranch(br, true);
        const dupHasBranchResp = getSelectedBranchResponsibles(finalAssignees, configuredBranchNames).length > 0;
        const dupAssignees = dupHasBranchResp
          ? [
              ...finalAssignees.filter((a) => !isBranchResponsibleName(a, configuredBranchNames)),
              resolvedBr,
            ]
          : finalAssignees;
        const item: CRMTask = sanitizeObjectEncoding({
          id: `TSK-${Date.now().toString().slice(-6)}-${idx + 1}`,
          title: title.trim(),
          description: description.trim() || undefined,
          columnId: chosenCol,
          importance,
          assignedTo: dupAssignees[0],
          assignedToList: dupAssignees,
          fixedBranchShiftResponsibles: undefined,
          fixedBranchShiftDate: undefined,
          secondaryCollaborator: sanitizedSecondary.secondaryCollaborator,
          secondaryCollaborators: sanitizedSecondary.secondaryCollaborators,
          activityLog: appendTaskActivityEntry([], {
            actor: verifiedActor,
            viaBranchPC: isBranchPC,
            branch: resolvedBr,
            action: 'created',
            summary: `Creó la tarea (${resolvedBr})`,
          }),
          createdBy: verifiedActor,
          createdByEmail: userSession?.email,
          branch: resolvedBr,
          taskScope,
          multiBranchMode: 'duplicate',
          dueDate: effectiveDueDate,
          dueTime: effectiveDueTime,
          requiredAdvance: effectiveRequiredAdvance,
          blockReason: blockReason.trim() || undefined,
          targetProgressPercent: effectiveTargetPct,
          progressPercent: basePct,
          tags: selectedTags,
          templateId: selectedTemplateId || undefined,
          advanceLogs: nextLogs,
          comments: finalComments,
          evidencePhotos,
          scheduleType,
          activationDate:
            scheduleType === 'specific_date' || scheduleType === 'periodic' || scheduleType === 'weekdays'
              ? (activationDate || undefined)
              : undefined,
          recurrenceDays: scheduleType === 'periodic' ? Math.max(1, Number(recurrenceDays) || 7) : undefined,
          recurrenceWeekdays: scheduleType === 'weekdays' ? recurrenceWeekdays : undefined,
          activationMonths: scheduleType === 'monthly' ? activationMonths : [],
          archivedToHistory: isTaskCompletedColumn(chosenCol, lastColId),
          archivedAt: isTaskCompletedColumn(chosenCol, lastColId) ? new Date().toISOString() : undefined,
          archivedBy: isTaskCompletedColumn(chosenCol, lastColId) ? verifiedActor : undefined,
          restoredFromHistory: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        item.isActivated = isTaskActiveForDate(item);
        return item;
      });

      setTasks((prev) => [...createdList, ...prev]);
      setShowModal(false);
      if (isTaskCompletedColumn(chosenCol, lastColId)) {
        showHistoryNotice(`Tareas "${title.trim()}" marcadas OK y archivadas en Historial Tareas.`);
      }
      try {
        await Promise.all(createdList.map((item) => saveCRMTask(item)));
        recordAuditLog({
          module: 'CRM / Tareas',
          action: 'Duplicar Tarea por Local',
          details: `Tarea "${title.trim()}" duplicada para ${selectedBranches.join(', ')}`,
          userEmail: userSession?.email,
          userName: verifiedActor,
          userRole: userSession?.role || 'employee',
        }).catch(() => {});
      } catch (err) {
        console.error('Error duplicando tareas por local:', err);
      }
      return;
    }

    // Caso 2: Misma tarea compartida con avance por local (o tarea simple)
    const isSharedMulti = sendToMultiBranch && selectedBranches.length > 0;
    const normalizedTargets = isSharedMulti
      ? selectedBranches.map((b) => resolveConfiguredBranch(b, true))
      : undefined;

    let branchProgressMap: Record<string, CRMTaskBranchProgress> | undefined = editingTask?.branchProgress
      ? { ...editingTask.branchProgress }
      : undefined;
    if (isSharedMulti && normalizedTargets) {
      const nextMap: Record<string, CRMTaskBranchProgress> = { ...(branchProgressMap || {}) };
      normalizedTargets.forEach((b) => {
        if (!nextMap[b]) {
          nextMap[b] = {
            progressPercent: basePct,
            completed: chosenCol === lastColId || basePct >= 100,
            updatedBy: verifiedActor,
            updatedAt: new Date().toISOString(),
          };
        }
      });
      branchProgressMap = nextMap;
    }

    const avgSharedPct =
      branchProgressMap && Object.keys(branchProgressMap).length > 0
        ? Math.round(
            Object.values(branchProgressMap).reduce((s, p) => s + (Number(p.progressPercent) || 0), 0) /
              Object.keys(branchProgressMap).length
          )
        : basePct;

    const chosenColTitle = columns.find((c) => c.id === chosenCol)?.title || chosenCol;
    const prevColTitle = editingTask
      ? columns.find((c) => c.id === getEffectiveColumnId(editingTask))?.title || editingTask.columnId
      : '';
    const editSummaryParts: string[] = [];
    if (editingTask) {
      if (getEffectiveColumnId(editingTask) !== chosenCol) {
        editSummaryParts.push(`etapa: ${prevColTitle} → ${chosenColTitle}`);
      }
      if ((Number(editingTask.progressPercent) || 0) !== (isSharedMulti ? avgSharedPct : basePct)) {
        editSummaryParts.push(`avance: ${isSharedMulti ? avgSharedPct : basePct}%`);
      }
      if (newAdvanceNote.trim()) {
        editSummaryParts.push('registró avance');
      }
      if (newCommentText.trim()) {
        editSummaryParts.push('agregó comentario');
      }
    }
    const nextActivityLog = appendTaskActivityEntry(editingTask?.activityLog, {
      actor: verifiedActor,
      viaBranchPC: isBranchPC,
      branch: isSharedMulti ? 'Todas' : resolveConfiguredBranch(branch, true),
      action: editingTask ? 'edited' : 'created',
      summary: editingTask
        ? editSummaryParts.length > 0
          ? `Modificó la tarea (${editSummaryParts.join(' · ')})`
          : 'Modificó datos de la tarea'
        : `Creó la tarea en ${chosenColTitle}`,
    });

    const draftTask: CRMTask = sanitizeObjectEncoding({
      id: editingTask ? editingTask.id : `TSK-${Date.now().toString().slice(-6)}`,
      title: title.trim(),
      description: description.trim() || undefined,
      columnId: chosenCol,
      importance,
      assignedTo: finalAssignees[0],
      assignedToList: finalAssignees,
      fixedBranchShiftResponsibles: undefined,
      fixedBranchShiftDate: undefined,
      secondaryCollaborator: sanitizedSecondary.secondaryCollaborator,
      secondaryCollaborators: sanitizedSecondary.secondaryCollaborators,
      activityLog: nextActivityLog,
      createdBy: editingTask ? editingTask.createdBy : verifiedActor,
      createdByEmail: editingTask ? editingTask.createdByEmail : userSession?.email,
      branch: isSharedMulti ? 'Todas' : resolveConfiguredBranch(branch, true),
      taskScope,
      targetBranches: normalizedTargets,
      multiBranchMode: isSharedMulti ? 'shared' : undefined,
      branchProgress: branchProgressMap,
      dueDate: effectiveDueDate,
      dueTime: effectiveDueTime,
      requiredAdvance: effectiveRequiredAdvance,
      blockReason: blockReason.trim() || undefined,
      targetProgressPercent: effectiveTargetPct,
      progressPercent: isSharedMulti ? avgSharedPct : basePct,
      tags: selectedTags,
      templateId: selectedTemplateId || undefined,
      advanceLogs: nextLogs,
      comments: finalComments,
      evidencePhotos: editingTask
        ? mergeTaskEvidencePhotos(
            tasks.find((t) => t.id === editingTask.id)?.evidencePhotos || editingTask.evidencePhotos || [],
            evidencePhotos
          )
        : evidencePhotos,
      scheduleType,
      activationDate:
        scheduleType === 'specific_date' || scheduleType === 'periodic' || scheduleType === 'weekdays'
          ? (activationDate || undefined)
          : undefined,
      recurrenceDays: scheduleType === 'periodic' ? Math.max(1, Number(recurrenceDays) || 7) : undefined,
      recurrenceWeekdays: scheduleType === 'weekdays' ? recurrenceWeekdays : undefined,
      activationMonths: scheduleType === 'monthly' ? activationMonths : [],
      archivedToHistory: isTaskCompletedColumn(chosenCol, lastColId),
      archivedAt: isTaskCompletedColumn(chosenCol, lastColId)
        ? editingTask?.archivedAt || new Date().toISOString()
        : undefined,
      archivedBy: isTaskCompletedColumn(chosenCol, lastColId)
        ? editingTask?.archivedBy || verifiedActor
        : undefined,
      restoredFromHistory: isTaskCompletedColumn(chosenCol, lastColId)
        ? false
        : editingTask?.restoredFromHistory,
      createdAt: editingTask ? editingTask.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    draftTask.isActivated = isTaskActiveForDate(draftTask);

    setTasks((prev) => [draftTask, ...prev.filter((t) => t.id !== draftTask.id)]);
    setShowModal(false);
    if (isTaskCompletedColumn(chosenCol, lastColId)) {
      showHistoryNotice(`Tarea "${draftTask.title}" marcada OK y archivada en Historial Tareas.`);
    }

    try {
      const saveRes = await saveCRMTask(draftTask);
      if (!saveRes.success) {
        showPermissionAlert(
          `Atención: hubo un error al sincronizar la tarea en la nube (${saveRes.error || 'verificá la conexión'}).`
        );
      }
      recordAuditLog({
        module: 'CRM / Tareas',
        action: editingTask ? 'Actualizar Tarea' : 'Crear Tarea',
        details: `Tarea "${draftTask.title}" (${IMPORTANCE_META[draftTask.importance].shortLabel}, ${draftTask.progressPercent}%) en "${chosenCol}"`,
        userEmail: userSession?.email,
        userName: verifiedActor,
        userRole: userSession?.role || 'employee',
      }).catch(() => {});
    } catch (err) {
      console.error('Error guardando tarea:', err);
    }
  };

  const handleUpdateSharedBranchProgress = async (
    task: CRMTask,
    targetBranch: string,
    pct: number,
    note?: string
  ) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para actualizar el avance de esta tarea.'
    );
    if (!auth.ok) return;
    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;

    if (
      !canCollaboratorModifyTask({
        task,
        actorName: verifiedActor,
        userSession,
        hasControlPermission,
        assignedBranch,
        configuredBranchNames,
        employees,
        registeredUsers,
        branches: configuredBranches,
      })
    ) {
      showPermissionAlert(
        `Solo los responsables asignados y administradores pueden actualizar el avance de esta tarea.`
      );
      return;
    }

    const cleanPct = Math.max(0, Math.min(100, Number(pct) || 0));
    const currentMap: Record<string, CRMTaskBranchProgress> = { ...(task.branchProgress || {}) };
    currentMap[targetBranch] = {
      progressPercent: cleanPct,
      note: note ?? currentMap[targetBranch]?.note,
      completed: cleanPct >= 100,
      updatedBy: verifiedActor,
      updatedAt: new Date().toISOString(),
    };
    const branchesList = task.targetBranches && task.targetBranches.length > 0 ? task.targetBranches : Object.keys(currentMap);
    const totalPct = branchesList.reduce((acc, b) => acc + (Number(currentMap[b]?.progressPercent) || 0), 0);
    const avgPct = branchesList.length > 0 ? Math.round(totalPct / branchesList.length) : cleanPct;
    const allCompleted = branchesList.length > 0 && branchesList.every((b) => (Number(currentMap[b]?.progressPercent) || 0) >= 100);

    const mergedBranchParticipants = sanitizeTaskSecondaryCollaborators({
      isNewTask: false,
      isBranchPC,
      verifiedOperator: auth.operatorName,
      currentSecondary: getTaskRegisteredByBranchList(task),
    });

    const nowIso = new Date().toISOString();
    const updated: CRMTask = sanitizeObjectEncoding({
      ...task,
      branchProgress: currentMap,
      progressPercent: avgPct,
      columnId: allCompleted ? lastColId : task.columnId,
      archivedToHistory: allCompleted ? true : task.archivedToHistory,
      archivedAt: allCompleted ? task.archivedAt || nowIso : task.archivedAt,
      archivedBy: allCompleted ? task.archivedBy || verifiedActor : task.archivedBy,
      restoredFromHistory: allCompleted ? false : task.restoredFromHistory,
      secondaryCollaborator: mergedBranchParticipants.secondaryCollaborator,
      secondaryCollaborators: mergedBranchParticipants.secondaryCollaborators,
      activityLog: appendTaskActivityEntry(task.activityLog, {
        actor: verifiedActor,
        viaBranchPC: isBranchPC,
        branch: targetBranch,
        action: 'progress',
        summary: allCompleted
          ? `Completó 100% en ${targetBranch} · Tarea OK archivada en Historial`
          : `Actualizó avance de ${targetBranch} al ${cleanPct}%`,
      }),
      updatedAt: nowIso,
    });
    setTasks((prev) => [updated, ...prev.filter((t) => t.id !== updated.id)]);
    if (viewingTask?.id === updated.id) setViewingTask(updated);
    if (allCompleted) {
      showHistoryNotice(`Tarea "${updated.title}" completada en todos los locales y archivada en Historial.`);
    }
    await saveCRMTask(updated).catch(() => {});
  };

  const executeMoveTask = async (
    task: CRMTask,
    targetColId: string,
    verifiedActor: string,
    verifiedOperator?: string,
    returnReason?: string
  ) => {
    const prevColId = getEffectiveColumnId(task);
    const prevIdx = columns.findIndex((c) => c.id === prevColId);
    const targetIdx = columns.findIndex((c) => c.id === targetColId);
    const isBackwardMove = prevIdx >= 0 && targetIdx >= 0 && targetIdx < prevIdx;
    const movingToHistory = isTaskCompletedColumn(targetColId, lastColId);
    const nextProgress =
      movingToHistory && task.progressPercent < 100 ? 100 : task.progressPercent;
    const prevColLabel = columns.find((c) => c.id === prevColId)?.label || task.columnId;
    const nextColLabel = columns.find((c) => c.id === targetColId)?.label || targetColId;
    const mergedBranchParticipants = sanitizeTaskSecondaryCollaborators({
      isNewTask: false,
      isBranchPC,
      verifiedOperator,
      currentSecondary: getTaskRegisteredByBranchList(task),
    });
    const nowIso = new Date().toISOString();
    const cleanReason = (returnReason || '').trim();
    const updated: CRMTask = sanitizeObjectEncoding({
      ...task,
      columnId: targetColId,
      progressPercent: nextProgress,
      archivedToHistory: movingToHistory,
      archivedAt: movingToHistory ? task.archivedAt || nowIso : undefined,
      archivedBy: movingToHistory ? verifiedActor : undefined,
      restoredFromHistory: movingToHistory ? false : task.restoredFromHistory,
      secondaryCollaborator: mergedBranchParticipants.secondaryCollaborator,
      secondaryCollaborators: mergedBranchParticipants.secondaryCollaborators,
      ...(isBackwardMove
        ? {
            lastReturnedAt: nowIso,
            lastReturnedBy: verifiedActor,
            lastReturnedFromColumn: prevColId,
            lastReturnedFromLabel: prevColLabel,
            lastReturnedToColumn: targetColId,
            lastReturnedToLabel: nextColLabel,
            lastReturnReason: cleanReason || undefined,
          }
        : movingToHistory
          ? {
              lastReturnedAt: undefined,
              lastReturnedBy: undefined,
              lastReturnedFromColumn: undefined,
              lastReturnedFromLabel: undefined,
              lastReturnedToColumn: undefined,
              lastReturnedToLabel: undefined,
              lastReturnReason: undefined,
            }
          : {}),
      activityLog: appendTaskActivityEntry(task.activityLog, {
        actor: verifiedActor,
        viaBranchPC: isBranchPC,
        branch: task.branch,
        action: 'moved',
        summary: movingToHistory
          ? `Marcó OK ("${nextColLabel}") y archivó en Historial`
          : isBackwardMove
            ? `Rechazó / devolvió de "${prevColLabel}" a "${nextColLabel}"${cleanReason ? ` · Motivo: ${cleanReason}` : ''}`
            : `Movió de "${prevColLabel}" a "${nextColLabel}"`,
      }),
      updatedAt: nowIso,
    });

    setTasks((prev) => [updated, ...prev.filter((t) => t.id !== updated.id)]);
    if (viewingTask?.id === updated.id) setViewingTask(updated);
    if (movingToHistory) {
      showHistoryNotice(`Tarea "${fixUtf8Encoding(updated.title)}" marcada OK y archivada en Historial Tareas.`);
    } else if (isBackwardMove) {
      showHistoryNotice(
        `Tarea "${fixUtf8Encoding(updated.title)}" devuelta a "${fixUtf8Encoding(nextColLabel)}". Se notificará a los responsables.`
      );
    }
    try {
      await saveCRMTask(updated);
      recordAuditLog({
        module: 'Gestión / Tareas',
        action: movingToHistory
          ? 'Completar y Archivar Tarea'
          : isBackwardMove
            ? 'Devolver / Rechazar Tarea'
            : 'Mover Tarea',
        details: isBackwardMove
          ? `Tarea "${updated.title}" devuelta de "${prevColLabel}" a "${nextColLabel}"${cleanReason ? ` (${cleanReason})` : ''}`
          : `Tarea "${updated.title}" movida a "${targetColId}" (${updated.progressPercent}%)`,
        userEmail: userSession?.email,
        userName: verifiedActor,
        userRole: userSession?.role || 'employee',
      }).catch(() => {});
    } catch (err) {
      console.error('Error moviendo tarea:', err);
    }
  };

  const handleMoveTask = async (task: CRMTask, targetColId: string) => {
    const prevColId = getEffectiveColumnId(task);
    if (prevColId === targetColId) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para mover esta tarea de etapa.'
    );
    if (!auth.ok) return;
    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;

    if (
      !canCollaboratorModifyTask({
        task,
        actorName: verifiedActor,
        userSession,
        hasControlPermission,
        assignedBranch,
        configuredBranchNames,
        employees,
        registeredUsers,
        branches: configuredBranches,
      })
    ) {
      showPermissionAlert(
        `Solo los responsables asignados y administradores pueden mover esta tarea.`
      );
      return;
    }

    const prevIdx = columns.findIndex((c) => c.id === prevColId);
    const targetIdx = columns.findIndex((c) => c.id === targetColId);
    const isBackwardMove = prevIdx >= 0 && targetIdx >= 0 && targetIdx < prevIdx;
    if (isBackwardMove) {
      const prevColLabel = columns.find((c) => c.id === prevColId)?.label || prevColId;
      const nextColLabel = columns.find((c) => c.id === targetColId)?.label || targetColId;
      setReturnTaskModal({
        task,
        targetColId,
        prevColLabel,
        nextColLabel,
        verifiedActor,
        verifiedOperator: auth.operatorName,
        reason: '',
      });
      return;
    }

    await executeMoveTask(task, targetColId, verifiedActor, auth.operatorName);
  };

  const handleRestoreTaskFromHistory = async (task: CRMTask) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para reabrir esta tarea al tablero activo.'
    );
    if (!auth.ok) return;
    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;

    if (
      !canCollaboratorModifyTask({
        task,
        actorName: verifiedActor,
        userSession,
        hasControlPermission,
        assignedBranch,
        configuredBranchNames,
        employees,
        registeredUsers,
        branches: configuredBranches,
      })
    ) {
      showPermissionAlert('Solo los responsables asignados y administradores pueden reabrir esta tarea.');
      return;
    }

    const targetCol = columns[Math.max(0, columns.length - 2)]?.id || 'en_revision';
    const targetLabel = columns.find((c) => c.id === targetCol)?.label || targetCol;
    const nowIso = new Date().toISOString();
    const restored: CRMTask = sanitizeObjectEncoding({
      ...task,
      columnId: targetCol,
      archivedToHistory: false,
      restoredFromHistory: true,
      activityLog: appendTaskActivityEntry(task.activityLog, {
        actor: verifiedActor,
        viaBranchPC: isBranchPC,
        branch: task.branch,
        action: 'moved',
        summary: `Reabrió desde Historial a "${targetLabel}"`,
      }),
      updatedAt: nowIso,
    });

    setTasks((prev) => [restored, ...prev.filter((t) => t.id !== restored.id)]);
    if (viewingTask?.id === restored.id) setViewingTask(restored);
    showHistoryNotice(`Tarea "${fixUtf8Encoding(restored.title)}" reabierta al Tablero Activo.`);
    try {
      await saveCRMTask(restored);
      recordAuditLog({
        module: 'Gestión / Tareas',
        action: 'Reabrir Tarea desde Historial',
        details: `Tarea "${restored.title}" restaurada desde Historial a "${targetLabel}".`,
        userEmail: userSession?.email,
        userName: verifiedActor,
        userRole: userSession?.role || 'employee',
      }).catch(() => {});
    } catch (err) {
      console.error('Error reabriendo tarea:', err);
    }
  };

  const handleDeleteTask = async (task: CRMTask) => {
    if (!confirm(`¿Eliminar la tarea "${task.title}"?`)) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para eliminar esta tarea.'
    );
    if (!auth.ok) return;
    const verifiedActor = (isBranchPC && auth.operatorName) ? auth.operatorName : currentUserLabel;

    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    try {
      await deleteCRMTask(task.id);
      recordAuditLog({
        module: 'CRM / Tareas',
        action: 'Eliminar Tarea',
        details: `Tarea "${task.title}" eliminada del tablero.`,
        userEmail: userSession?.email,
        userName: verifiedActor,
        userRole: userSession?.role || 'employee',
      }).catch(() => {});
    } catch (err) {
      console.error('Error eliminando tarea:', err);
    }
  };

  const handleDropOnColumn = async (targetColId: string) => {
    const taskId = draggedTaskId;
    setDraggedTaskId(null);
    setDragOverCol(null);
    if (!taskId) return;
    const t = tasks.find((item) => item.id === taskId);
    if (t && getEffectiveColumnId(t) !== targetColId) {
      await handleMoveTask(t, targetColId);
    }
  };

  const canModifyDeadlineAndGoal = !editingTask || hasControlPermission;

  const getTagColor = (tagName: string) => {
    return taskTags.find((x) => x.name.toLowerCase() === tagName.toLowerCase())?.color || '#475569';
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      {permissionNotice && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-[70] max-w-md bg-[#18231C] text-[#FDB813] border border-[#FDB813] px-4 py-3 rounded-xs shadow-2xl text-xs font-bold flex items-center gap-2"
        >
          <Lock className="w-4 h-4 shrink-0" />
          <span>{permissionNotice}</span>
        </div>
      )}
      {/* Barra Ejecutiva Unificada (Tablero/Historial · KPIs en línea · Filtro Responsable desplegable · Nueva Tarea) */}
      <EditableZone
        id="crm.tasks.commandBar"
        label="Barra de Comando de Tareas"
        defaultLabel={theme?.siteTexts?.crmTasksTitle || 'Tareas del Equipo'}
        className="bg-white border border-[#DCD4C9] rounded-xs px-3.5 py-2.5 shadow-2xs space-y-2.5"
      >
        {({ label: resolvedTasksTitle }) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Izquierda: Selector Tablero / Historial + Título limpio */}
              <div className="flex items-center gap-3 flex-wrap min-w-0">
                <div className="inline-flex items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  <button
                    type="button"
                    data-testid="tasks-subtab-active"
                    onClick={() => setTaskSubTab('active')}
                    className={`px-2.5 py-1 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      taskSubTab === 'active'
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : 'text-[#5C534A] hover:text-[#18231C]'
                    }`}
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    <span className="tabular-nums">Tablero ({activeFilteredTasks.length})</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tasks-subtab-history"
                    onClick={() => setTaskSubTab('history')}
                    className={`px-2.5 py-1 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      taskSubTab === 'history'
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : 'text-[#5C534A] hover:text-[#18231C]'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span className="tabular-nums">Historial ({historyFilteredTasks.length})</span>
                  </button>
                </div>

                {/* KPIs compactos en línea (clicable para filtrar Programadas o Vencidas sin cajas extra) */}
                {hasControlPermission && (
                  <div className="flex items-center gap-2 text-xs text-[#5C534A] flex-wrap tabular-nums">
                    <span>
                      <strong className="text-[#18231C]">{managerOverview.total}</strong> activas
                    </span>
                    <span aria-hidden="true" className="opacity-40">·</span>
                    <span>
                      <strong className="text-emerald-700">{managerOverview.completed}</strong> ok
                    </span>
                    <span aria-hidden="true" className="opacity-40">·</span>
                    <span>
                      Avance <strong className="text-[#18231C]">{managerOverview.avgProgress}%</strong>
                    </span>
                    {scheduledFutureCount > 0 && (
                      <>
                        <span aria-hidden="true" className="opacity-40">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setScheduleViewFilter(
                              scheduleViewFilter === 'scheduled' ? 'active' : 'scheduled'
                            )
                          }
                          className={`font-bold hover:underline cursor-pointer ${
                            scheduleViewFilter === 'scheduled'
                              ? 'text-[#18231C] underline'
                              : 'text-[#5C534A]'
                          }`}
                        >
                          Programadas: {scheduledFutureCount}
                        </button>
                      </>
                    )}
                    {managerOverview.overdueCount > 0 && (
                      <>
                        <span aria-hidden="true" className="opacity-40">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setDelayFilter(delayFilter === 'overdue' ? 'all' : 'overdue')
                          }
                          className={`font-black hover:underline cursor-pointer ${
                            delayFilter === 'overdue'
                              ? 'text-rose-800 underline'
                              : 'text-rose-700'
                          }`}
                          title="Filtrar tareas vencidas"
                        >
                          Vencidas: {managerOverview.overdueCount}
                        </button>
                      </>
                    )}
                  </div>
                )}
                {!hasControlPermission && (
                  <span className="text-xs font-bold text-[#5C534A]">{resolvedTasksTitle}</span>
                )}
              </div>

              {/* Derecha: Desplegable Inteligente de Responsable + 1 Acción Principal */}
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {hasControlPermission && managerOverview.byUser.length > 0 && (
                  <div className="relative" ref={assigneeMenuRef}>
                    <button
                      type="button"
                      onClick={() => setAssigneeMenuOpen((v) => !v)}
                      aria-expanded={assigneeMenuOpen}
                      className={`px-2.5 py-1.5 rounded-xs text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                        assigneeFilter !== 'todos'
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] border-[#DCD4C9]'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="max-w-[160px] truncate">
                        {assigneeFilter === 'todos'
                          ? `Responsable: Todos (${managerOverview.total})`
                          : assigneeFilter}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          assigneeMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {assigneeMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-72 bg-white border border-[#18231C] rounded-xs shadow-xl z-[110] overflow-hidden">
                        <div className="p-2 border-b border-[#ECE5DC] bg-[#FAF8F5]">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2 top-2" />
                            <input
                              type="text"
                              value={assigneeMenuSearch}
                              onChange={(e) => setAssigneeMenuSearch(e.target.value)}
                              placeholder="Buscar responsable..."
                              className="w-full pl-7 pr-2 py-1 text-xs bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                            />
                          </div>
                        </div>
                        <div className="max-h-64 overflow-y-auto divide-y divide-[#F3EFE8] text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setAssigneeFilter('todos');
                              setAssigneeMenuOpen(false);
                              setAssigneeMenuSearch('');
                            }}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[#FAF8F5] cursor-pointer ${
                              assigneeFilter === 'todos'
                                ? 'bg-[#18231C] text-[#FDB813] font-black'
                                : 'text-[#18231C] font-bold'
                            }`}
                          >
                            <span>Todos los responsables</span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {managerOverview.total}
                            </span>
                          </button>

                          {managerOverview.byUser
                            .filter((u) =>
                              u.name.toLowerCase().includes(assigneeMenuSearch.trim().toLowerCase())
                            )
                            .map((u) => {
                              const isSelected =
                                assigneeFilter.toLowerCase() === u.name.toLowerCase();
                              return (
                                <button
                                  key={u.name}
                                  type="button"
                                  onClick={() => {
                                    setAssigneeFilter(isSelected ? 'todos' : u.name);
                                    setAssigneeMenuOpen(false);
                                    setAssigneeMenuSearch('');
                                  }}
                                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-[#FAF8F5] cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#18231C] text-white'
                                      : 'text-[#18231C]'
                                  }`}
                                >
                                  <span className="font-bold truncate">{u.name}</span>
                                  <span className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] tabular-nums">
                                    <span className={isSelected ? 'text-[#FDB813]' : 'text-[#6F6860]'}>
                                      {u.completed}/{u.total} · {u.avgProgress}%
                                    </span>
                                    {u.overdue > 0 && (
                                      <span className="px-1 py-0.5 bg-rose-600 text-white font-black rounded-xs text-[9px]">
                                        {u.overdue}v
                                      </span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => openNewModal()}
                  className="px-3.5 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{theme?.siteTexts?.crmNewTaskBtnText || 'Nueva Tarea'}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </EditableZone>

      {historyNotice && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 px-3.5 py-2 rounded-xs text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{historyNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setHistoryNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Collapsible Filters Bar */}
      {(() => {
        const blockedTasksCount = roleScopedTasks.filter((t) => isTaskBlocked(t)).length;
        const taskChips: ActiveFilterChip[] = [];
        if (assigneeFilter !== 'todos') {
          taskChips.push({ key: 'assignee', label: `Resp.: ${assigneeFilter}`, onRemove: () => setAssigneeFilter('todos') });
        }
        if (tagFilter !== 'todas') {
          taskChips.push({ key: 'tag', label: `Etiqueta: ${tagFilter}`, onRemove: () => setTagFilter('todas') });
        }
        if (delayFilter !== 'all') {
          const dMap: Record<TaskDelayFilter, string> = {
            all: '',
            overdue: 'Con demora / Vencidas',
            due_today: 'Vencen hoy',
            due_3d: 'Próximos 3 días',
            no_due: 'Sin fecha límite',
          };
          taskChips.push({ key: 'delay', label: `Demora: ${dMap[delayFilter]}`, onRemove: () => setDelayFilter('all') });
        }
        if (blockFilter !== 'all') {
          taskChips.push({
            key: 'blocked',
            label: blockFilter === 'blocked' ? 'Solo bloqueadas' : 'Sin bloqueo',
            onRemove: () => setBlockFilter('all'),
          });
        }
        if (progressFilter !== 'all') {
          const pMap: Record<TaskProgressFilter, string> = {
            all: '',
            not_started: 'Sin iniciar (0%)',
            in_progress: 'En progreso (1–99%)',
            completed: 'Completadas (100%)',
          };
          taskChips.push({ key: 'progress', label: pMap[progressFilter], onRemove: () => setProgressFilter('all') });
        }
        if (importanceFilter !== 'todas') {
          taskChips.push({ key: 'imp', label: `Prioridad: ${importanceFilter}`, onRemove: () => setImportanceFilter('todas') });
        }
        if (onlyOverdueOrUrgent) {
          taskChips.push({ key: 'urgent', label: 'Urgentes / Vencidas', onRemove: () => setOnlyOverdueOrUrgent(false) });
        }
        if (scheduleViewFilter !== 'active') {
          taskChips.push({
            key: 'sched',
            label: scheduleViewFilter === 'scheduled' ? 'Programadas' : 'Activas + Programadas',
            onRemove: () => setScheduleViewFilter('active'),
          });
        }
        if (canFilterAnyBranch && branchFilter !== 'todos') {
          taskChips.push({
            key: 'branch',
            label: `Local: ${branchFilter === 'todas' ? 'Todos los locales' : formatCompactBranchLabel(branchFilter)}`,
            onRemove: () => setBranchFilter('todos'),
          });
        }

        const clearAllTaskFilters = () => {
          setSearchQuery('');
          setAssigneeFilter('todos');
          setTagFilter('todas');
          setDelayFilter('all');
          setBlockFilter('all');
          setProgressFilter('all');
          setImportanceFilter('todas');
          setOnlyOverdueOrUrgent(false);
          setScheduleViewFilter('active');
          if (canFilterAnyBranch) setBranchFilter('todos');
        };

        return (
          <CompactFilterBar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Buscar tarea, etiqueta, responsable o bloqueo..."
            activeChips={taskChips}
            onClearAll={clearAllTaskFilters}
            quickActions={
              <>
                {viewerContext.viewerIsHeadquarters && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase tracking-wider"
                    title="Casa Central: visualiza las tareas operativas de todas las sucursales (las tareas de Administradores y Encargados son privadas)"
                  >
                    <Star className="w-3 h-3 fill-[#FDB813] text-[#FDB813]" />
                    <span>Casa Central · Todas las sucursales</span>
                  </span>
                )}
                {canFilterAnyBranch && (
                  <select
                    aria-label="Filtrar tareas por sucursal"
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    className="px-2 py-1.5 text-xs font-bold rounded-xs border border-[#DCD4C9] bg-white text-[#18231C] cursor-pointer outline-none focus:border-[#18231C]"
                    title="Filtrar tareas por sucursal"
                  >
                    <option value="todos">Sucursal: Todas</option>
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {formatCompactBranchLabel(b)}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setDelayFilter((prev) => (prev === 'overdue' ? 'all' : 'overdue'))}
                  className={`px-2 py-1.5 text-xs font-bold rounded-xs border transition-colors cursor-pointer flex items-center gap-1 ${
                    delayFilter === 'overdue'
                      ? 'bg-red-100 border-red-300 text-red-800'
                      : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C]'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                  <span>Con demora ({managerOverview.overdueCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBlockFilter((prev) => (prev === 'blocked' ? 'all' : 'blocked'))}
                  className={`px-2 py-1.5 text-xs font-bold rounded-xs border transition-colors cursor-pointer flex items-center gap-1 ${
                    blockFilter === 'blocked'
                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                      : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C]'
                  }`}
                >
                  <Lock className="w-3 h-3 text-amber-700" />
                  <span>Bloqueadas ({blockedTasksCount})</span>
                </button>
              </>
            }
            rightActions={
              <span className="text-[10px] font-bold text-[#8C827A] uppercase tabular-nums px-1">
                {taskSubTab === 'history'
                  ? `${historyFilteredTasks.length} en historial`
                  : `${activeFilteredTasks.length} ${activeFilteredTasks.length === 1 ? 'activa' : 'activas'}`}
              </span>
            }
          >
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Etiqueta</label>
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="todas">Todas las etiquetas</option>
                {taskTags.map((tg) => (
                  <option key={tg.id} value={tg.name}>
                    {tg.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Demora / Plazo</label>
              <select
                value={delayFilter}
                onChange={(e) => setDelayFilter(e.target.value as TaskDelayFilter)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="all">Todos los plazos</option>
                <option value="overdue">Con demora / Vencidas</option>
                <option value="due_today">Vencen hoy</option>
                <option value="due_3d">Próximos 3 días</option>
                <option value="no_due">Sin fecha límite</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Bloqueo</label>
              <select
                value={blockFilter}
                onChange={(e) => setBlockFilter(e.target.value as TaskBlockFilter)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="all">Todas</option>
                <option value="blocked">Solo bloqueadas / trabadas</option>
                <option value="unblocked">Solo sin bloqueo</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Avance</label>
              <select
                value={progressFilter}
                onChange={(e) => setProgressFilter(e.target.value as TaskProgressFilter)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="all">Todo estado</option>
                <option value="not_started">Sin iniciar (0%)</option>
                <option value="in_progress">En progreso (1–99%)</option>
                <option value="completed">Completadas (100%)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Responsable</label>
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="todos">Todos los responsables</option>
                {visibleAssigneeFilterOptions.staffOptions.map((acc) => (
                  <option key={acc.email || acc.name} value={acc.name}>
                    {acc.name}
                  </option>
                ))}
                {visibleAssigneeFilterOptions.branchOptions.map((b) => (
                  <option key={`br-${b}`} value={b}>
                    Sucursal: {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Local / Sucursal</label>
              <select
                value={branchFilter}
                disabled={!canFilterAnyBranch}
                onChange={(e) => setBranchFilter(e.target.value)}
                className={`w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 font-medium text-[#18231C] ${
                  !canFilterAnyBranch
                    ? 'bg-neutral-100 cursor-not-allowed opacity-80'
                    : 'bg-white cursor-pointer'
                }`}
              >
                <option value="todos">Local: Todos</option>
                {configuredBranchNames.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="todas">Solo tareas de locales</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Importancia</label>
              <select
                value={importanceFilter}
                onChange={(e) => setImportanceFilter(e.target.value as any)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="todas">Todas</option>
                <option value="urgente">Urgente</option>
                <option value="alta">Alta</option>
                <option value="media">Media</option>
                <option value="baja">Baja</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Programación</label>
              <select
                value={scheduleViewFilter}
                onChange={(e) => setScheduleViewFilter(e.target.value as any)}
                className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
              >
                <option value="active">Activas ahora</option>
                <option value="scheduled">Programadas / Futuras ({scheduledFutureCount})</option>
                <option value="all">Ver Todas</option>
              </select>
            </div>
          </CompactFilterBar>
        );
      })()}

      {taskSubTab === 'history' ? (
        <HistoryFolderBrowser<CRMTask>
          testId="tasks-history-folders"
          title="Historial de Tareas Completadas (OK)"
          subtitle="Explorá las tareas finalizadas primero por carpeta de local y luego por carpeta de etiqueta."
          totalCount={historyFilteredTasks.length}
          itemLabelSingular="tarea"
          itemLabelPlural="tareas"
          topLevelKind="branch"
          subLevelKind="tag"
          topLevelLabelPlural="locales"
          subLevelLabelPlural="etiquetas"
          folders={taskHistoryFolders}
          allItems={historyFilteredTasks}
          emptyMessage="Todavía no hay tareas marcadas OK en el historial con los filtros actuales."
          renderItems={(items) => (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#DCD4C9] bg-[#FAF8F5] text-[10px] uppercase text-[#6F6860]">
                    <th className="py-2.5 px-3 font-bold">Fecha OK / Plazo</th>
                    <th className="py-2.5 px-3 font-bold">Tarea &amp; Etiquetas</th>
                    <th className="py-2.5 px-3 font-bold">Local / Responsables</th>
                    <th className="py-2.5 px-3 font-bold text-center">Respaldo</th>
                    <th className="py-2.5 px-3 font-bold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {items.map((task) => {
                    const imp = IMPORTANCE_META[task.importance] || IMPORTANCE_META.media;
                    const doneIso = task.archivedAt || task.updatedAt || task.createdAt;
                    const assignees = Array.from(
                      new Set(
                        [
                          ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
                          task.assignedTo,
                        ]
                          .map((x) => fixUtf8Encoding(String(x || '').trim()))
                          .filter(Boolean)
                      )
                    );
                    const commentCount = Array.isArray(task.comments) ? task.comments.length : 0;
                    const photoCount = Array.isArray(task.evidencePhotos) ? task.evidencePhotos.length : 0;
                    return (
                      <tr key={task.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-[#4A453F]">
                          <div className="text-emerald-700 font-bold">
                            OK: {doneIso ? String(doneIso).slice(0, 10) : '-'}
                          </div>
                          {task.dueDate && (
                            <div className="text-[10px] text-[#6F6860]">
                              Plazo: {task.dueDate.split('-').reverse().join('/')}
                            </div>
                          )}
                          {task.archivedBy && (
                            <div className="text-[10px] text-[#6F6860] font-sans">
                              Por: {fixUtf8Encoding(task.archivedBy)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 min-w-[230px]">
                          <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                            <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded-xs border ${imp.badgeClass}`}>
                              {imp.shortLabel}
                            </span>
                            {Array.isArray(task.tags) && task.tags.length > 0 ? (
                              task.tags.map((tg) => (
                                <span
                                  key={tg}
                                  className="text-[9px] font-bold px-1.5 py-0.2 rounded-xs text-white"
                                  style={{ backgroundColor: getTagColor(tg) }}
                                >
                                  {fixUtf8Encoding(tg)}
                                </span>
                              ))
                            ) : (
                              <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded-xs bg-neutral-100 text-neutral-600 border border-neutral-200">
                                Sin etiqueta
                              </span>
                            )}
                          </div>
                          <div className="font-bold text-[#18231C]">{fixUtf8Encoding(task.title)}</div>
                          {task.description && (
                            <div className="text-[10px] text-[#6F6860] line-clamp-1 max-w-[360px]">
                              {fixUtf8Encoding(task.description)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <div className="font-semibold text-[#18231C]">
                            {task.multiBranchMode === 'shared' && Array.isArray(task.targetBranches) && task.targetBranches.length > 1
                              ? `Multi-local (${task.targetBranches.map((b) => formatCompactBranchLabel(fixUtf8Encoding(b))).join(', ')})`
                              : fixUtf8Encoding(task.branch || 'Sin local')}
                          </div>
                          <div className="text-[#6F6860] truncate max-w-[240px]">
                            {assignees.join(', ') || 'Sin asignar'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap text-[10px] text-[#6F6860]">
                          <div className="inline-flex items-center gap-2">
                            <span className="font-mono font-bold text-emerald-700">
                              {Math.max(0, Math.min(100, Number(task.progressPercent) || 100))}%
                            </span>
                            {commentCount > 0 && (
                              <span className="inline-flex items-center gap-0.5" title="Comentarios">
                                <MessageSquare className="w-3 h-3" />
                                {commentCount}
                              </span>
                            )}
                            {photoCount > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700" title="Fotos de respaldo">
                                <Camera className="w-3 h-3" />
                                {photoCount}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingTask(task)}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Ver Ficha</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestoreTaskFromHistory(task)}
                              className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Reabrir tarea y devolverla al tablero activo"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reabrir</span>
                            </button>
                            {(hasControlPermission ||
                              (task.createdBy || '').toLowerCase() === currentUserLabel.toLowerCase()) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteTask(task)}
                                className="px-2 py-1 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 rounded-xs text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="Eliminar tarea definitivamente"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        />
      ) : (
      /* Kanban Board */
      <div className="flex-1 overflow-x-auto pb-4">
        <div
          className={`grid gap-4 w-full ${
            columns.length <= 4 ? 'min-w-[880px]' : 'min-w-[1150px]'
          }`}
          style={{
            gridTemplateColumns:
              columns.length <= 4
                ? `repeat(${columns.length}, minmax(0, 1fr))`
                : `repeat(${columns.length}, minmax(265px, 1fr))`,
          }}
        >
          {columns.map((col, colIdx) => {
            const isFinalColumn = colIdx === columns.length - 1 || isTaskCompletedColumn(col.id, lastColId);
            const rawColTasks = isFinalColumn
              ? []
              : activeFilteredTasks.filter((t) => getEffectiveColumnId(t) === col.id);
            const colTasks = sortTasksByImportance(rawColTasks);
            const isDragTarget = dragOverCol === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.id);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={() => handleDropOnColumn(col.id)}
                className={`rounded-sm border flex flex-col h-full min-h-[520px] transition-all min-w-0 ${
                  isDragTarget
                    ? 'border-[#18231C] bg-[#18231C]/5 shadow-sm'
                    : isFinalColumn
                      ? 'border-emerald-300/80 bg-emerald-50/25'
                      : 'border-[#DCD4C9] bg-[#ECE5DC]/35'
                }`}
              >
                {/* Uniform-Height Column Header */}
                <div className="h-[84px] px-3.5 py-2.5 border-b border-[#DCD4C9] bg-white rounded-t-sm flex flex-col justify-between shrink-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                        style={{ backgroundColor: col.color }}
                      />
                      <h4
                        title={fixUtf8Encoding(col.label)}
                        className="font-bold text-xs uppercase tracking-wider text-[#18231C] leading-tight line-clamp-2"
                      >
                        {fixUtf8Encoding(col.label)}
                      </h4>
                    </div>
                    <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[11px] font-mono font-bold tabular-nums shrink-0">
                      {isFinalColumn ? historyFilteredTasks.length : colTasks.length}
                    </span>
                  </div>
                  <p
                    title={col.description ? fixUtf8Encoding(col.description) : undefined}
                    className="text-[10px] text-[#6F6860] leading-snug line-clamp-2"
                  >
                    {isFinalColumn
                      ? 'Al soltar o completar acá, la tarea pasa directo al Historial por local y etiqueta.'
                      : col.description
                        ? fixUtf8Encoding(col.description)
                        : '\u00A0'}
                  </p>
                </div>

                <div className="p-2.5 flex-1 space-y-2.5 overflow-y-auto">
                  {isFinalColumn ? (
                    <div className="h-full min-h-[220px] border-2 border-dashed border-emerald-300 rounded-sm flex flex-col items-center justify-center text-center p-5 bg-white/75 space-y-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#18231C]">
                          Zona OK → Historial Automático
                        </p>
                        <p className="text-[11px] text-[#6F6860] leading-relaxed">
                          Arrastrá una tarea acá para archivarla en el Historial organizada por local y etiqueta.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTaskSubTab('history')}
                        className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold uppercase tracking-wider rounded-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Abrir Historial ({historyFilteredTasks.length})</span>
                      </button>
                    </div>
                  ) : colTasks.length === 0 ? (
                    <div className="h-32 border border-dashed border-[#DCD4C9] rounded-sm flex flex-col items-center justify-center text-center p-3 text-[#6F6860] bg-white/40">
                      <p className="text-[11px] font-medium">Sin tareas en esta etapa</p>
                      <button
                        type="button"
                        onClick={() => openNewModal(col.id)}
                        className="mt-1.5 text-[10px] text-[#18231C] hover:underline font-bold cursor-pointer"
                      >
                        + Agregar acá
                      </button>
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const imp = IMPORTANCE_META[task.importance] || IMPORTANCE_META.media;
                      const dl = getDeadlineStatus(task.dueDate, task.dueTime, isFinalColumn);
                      const pct = Math.max(0, Math.min(100, Number(task.progressPercent) || 0));
                      const targetPct = Math.max(1, Math.min(100, Number(task.targetProgressPercent) || 100));
                      const metTarget = pct >= targetPct;
                      const lastAdvance =
                        Array.isArray(task.advanceLogs) && task.advanceLogs.length > 0
                          ? task.advanceLogs[0]
                          : null;
                      const nextCol = colIdx < columns.length - 1 ? columns[colIdx + 1] : null;
                      const assignees = Array.from(
                        new Set(
                          [
                            ...(Array.isArray(task.assignedToList) ? task.assignedToList : []),
                            task.assignedTo,
                          ]
                            .map((x) => fixUtf8Encoding(String(x || '').trim()))
                            .filter(Boolean)
                        )
                      );
                      const scheduleLabel = getScheduleSummary(task);
                      const commentCount = Array.isArray(task.comments) ? task.comments.length : 0;
                      const photoCount = Array.isArray(task.evidencePhotos) ? task.evidencePhotos.length : 0;
                      const hasBlockReason = Boolean(task.blockReason && String(task.blockReason).trim());
                      const hasReturnAlert = Boolean(task.lastReturnedAt && !isFinalColumn);
                      const hasQuietDetails = Boolean(
                        task.requiredAdvance ||
                        scheduleLabel ||
                        lastAdvance ||
                        commentCount > 0 ||
                        photoCount > 0
                      );

                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(task.id)}
                          onClick={() => setViewingTask(task)}
                          style={{
                            backgroundColor:
                              hasBlockReason || dl.kind === 'overdue'
                                ? undefined
                                : theme?.crmCardBgColor || '#FFFFFF',
                            borderColor:
                              hasBlockReason || dl.kind === 'overdue'
                                ? undefined
                                : theme?.crmCardBorderColor || '#DCD4C9',
                            color: theme?.crmCardTextColor || '#18231C',
                          }}
                          className={`rounded-sm p-3 border shadow-2xs hover:border-[#18231C] hover:shadow-sm transition-all cursor-grab active:cursor-grabbing group space-y-2 select-none overflow-hidden ${
                            hasBlockReason
                              ? 'border-rose-400 bg-rose-50/35'
                              : dl.kind === 'overdue'
                                ? 'border-rose-300 bg-rose-50/15'
                                : 'bg-white border-[#DCD4C9]'
                          }`}
                        >
                          {/* Line 1: Priority dot + Branch */}
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
                            <span className="text-[10px] font-bold uppercase text-[#18231C] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: imp.dotColor }}
                              />
                              <span>{imp.shortLabel}</span>
                            </span>

                            {(() => {
                              const visBadge = getTaskVisibilityBadge(task, {
                                employees,
                                registeredUsers,
                                staffAccounts: realStaffAccounts,
                                branches: configuredBranches,
                                configuredBranchNames,
                              });
                              if (visBadge.tier === 'admin_only') {
                                return (
                                  <span
                                    title={visBadge.description}
                                    className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-[#18231C] border border-[#18231C] text-[#FDB813] inline-flex items-center gap-1 shrink-0"
                                  >
                                    <Lock className="w-2.5 h-2.5 shrink-0" />
                                    <span>Solo Admin</span>
                                  </span>
                                );
                              }
                              if (visBadge.tier === 'encargado_and_admin') {
                                return (
                                  <span
                                    title={visBadge.description}
                                    className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-emerald-950/10 border border-emerald-700/30 text-emerald-900 inline-flex items-center gap-1 shrink-0"
                                  >
                                    <Lock className="w-2.5 h-2.5 shrink-0" />
                                    <span>Admin y Enc.</span>
                                  </span>
                                );
                              }
                              if (visBadge.tier === 'personal_individual') {
                                return (
                                  <span
                                    title={visBadge.description}
                                    className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-sky-50 border border-sky-300 text-sky-900 inline-flex items-center gap-1 shrink-0"
                                  >
                                    <Lock className="w-2.5 h-2.5 shrink-0" />
                                    <span>Individual</span>
                                  </span>
                                );
                              }
                              return (
                                <span
                                  title={fixUtf8Encoding(task.branch || 'Maipú')}
                                  className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] text-[#6F6860] min-w-0 max-w-full truncate"
                                >
                                  {formatCompactBranchLabel(fixUtf8Encoding(task.branch || 'Maipú'))}
                                </span>
                              );
                            })()}
                          </div>

                          {/* Line 2: Title, Description & Quiet Tags */}
                          <div className="space-y-1">
                            <h5 className="font-bold text-xs text-[#18231C] leading-snug">
                              {fixUtf8Encoding(task.title)}
                            </h5>
                            {task.description && (
                              <p className="text-[11px] text-[#6F6860] line-clamp-2 leading-snug">
                                {fixUtf8Encoding(task.description)}
                              </p>
                            )}
                            {Array.isArray(task.tags) && task.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {task.tags.map((tg) => (
                                  <span
                                    key={tg}
                                    className="text-[10px] font-semibold bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] px-1.5 py-0.5 rounded-xs inline-flex items-center gap-1"
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: getTagColor(tg) }}
                                    />
                                    <span>{fixUtf8Encoding(tg)}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Bloqueo visible directamente en la tarjeta (igual que en Seguimiento/Visitas) */}
                          {hasBlockReason && (
                            <div className="px-2 py-1.5 bg-rose-100/90 border border-rose-300 rounded-xs flex items-start gap-1.5 text-[10px] text-rose-950">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                              <div className="min-w-0 leading-snug">
                                <span className="font-black uppercase tracking-wider text-rose-800 mr-1">
                                  Bloqueado:
                                </span>
                                <span className="font-semibold break-words">
                                  {fixUtf8Encoding(String(task.blockReason))}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Aviso de tarea devuelta / rechazada a una columna anterior */}
                          {hasReturnAlert && (
                            <div className="px-2 py-1.5 bg-amber-50 border border-amber-300 rounded-xs flex items-start gap-1.5 text-[10px] text-amber-950">
                              <RotateCcw className="w-3 h-3 text-amber-700 shrink-0 mt-0.5" />
                              <div className="min-w-0 leading-snug">
                                <span className="font-black uppercase tracking-wider text-amber-900 mr-1">
                                  Devuelta por {fixUtf8Encoding(task.lastReturnedBy || 'Equipo')}
                                </span>
                                {task.lastReturnedFromLabel && (
                                  <span className="text-amber-800">
                                    (desde {fixUtf8Encoding(task.lastReturnedFromLabel)})
                                  </span>
                                )}
                                {task.lastReturnReason && (
                                  <span className="block font-semibold text-amber-950 mt-0.5 break-words">
                                    Motivo: {fixUtf8Encoding(task.lastReturnReason)}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Line 3: Slim Progress + Deadline */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  metTarget || isFinalColumn ? 'text-emerald-700' : 'text-[#18231C]'
                                }`}
                              >
                                Avance: {pct}%{task.targetProgressPercent && task.targetProgressPercent < 100 ? ` / ${targetPct}%` : ''}
                              </span>
                              <span
                                className={`font-semibold inline-flex items-center gap-1 truncate ${
                                  dl.kind === 'overdue'
                                    ? 'text-rose-700'
                                    : dl.kind === 'soon'
                                    ? 'text-amber-800'
                                    : 'text-[#6F6860]'
                                }`}
                              >
                                <Calendar className="w-3 h-3 shrink-0" />
                                <span className="truncate">{dl.label}</span>
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-[#ECE5DC] rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  metTarget || isFinalColumn ? 'bg-emerald-600' : 'bg-[#18231C]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>

                          {/* Avance compartido por local (cuando es multi-local compartida) */}
                          {task.multiBranchMode === 'shared' && Array.isArray(task.targetBranches) && task.targetBranches.length > 0 && (
                            <div className="p-2 bg-indigo-50/50 border border-indigo-200 rounded-xs space-y-1" onClick={(e) => e.stopPropagation()}>
                              <span className="text-[9px] font-black uppercase text-indigo-900 block">
                                Avance por local:
                              </span>
                              {task.targetBranches.map((tb) => {
                                const bp = task.branchProgress?.[tb]?.progressPercent ?? 0;
                                return (
                                  <div key={tb} className="flex items-center justify-between gap-2 text-[10px]">
                                    <span className="truncate font-semibold text-[#18231C]" title={fixUtf8Encoding(tb)}>
                                      {formatCompactBranchLabel(fixUtf8Encoding(tb))}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <div className="w-12 h-1.5 bg-white border border-indigo-200 rounded-full overflow-hidden">
                                        <div
                                          className={`h-full ${bp >= 100 ? 'bg-emerald-600' : 'bg-indigo-600'}`}
                                          style={{ width: `${bp}%` }}
                                        />
                                      </div>
                                      <span className="font-mono font-bold w-7 text-right tabular-nums">{bp}%</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Line 4: Quiet Single-Box Detail Block (Meta, Programación, Último avance, Comentarios/Fotos) */}
                          {hasQuietDetails && (
                            <div className="bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs px-2.5 py-2 space-y-1 text-[11px] text-[#4A453F]">
                              {task.requiredAdvance && (
                                <p className="leading-snug line-clamp-2">
                                  <strong className="text-[#18231C]">Meta {targetPct}%:</strong>{' '}
                                  {fixUtf8Encoding(task.requiredAdvance)}
                                </p>
                              )}

                              {scheduleLabel && (
                                <div className="flex items-center gap-1 text-[#18231C] truncate">
                                  <Repeat className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  <span className="truncate">{scheduleLabel}</span>
                                </div>
                              )}

                              {lastAdvance && (
                                <p className="leading-snug line-clamp-2">
                                  <strong className="text-[#18231C]">
                                    {fixUtf8Encoding(lastAdvance.author)}:
                                  </strong>{' '}
                                  {fixUtf8Encoding(lastAdvance.note)}
                                </p>
                              )}

                              {(commentCount > 0 || photoCount > 0) && (
                                <div className="flex items-center gap-3 text-[10px] font-semibold text-[#6F6860] pt-0.5">
                                  {commentCount > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                      <MessageSquare className="w-3 h-3" />
                                      <span className="tabular-nums">{commentCount} com.</span>
                                    </span>
                                  )}
                                  {photoCount > 0 && (
                                    <span className="inline-flex items-center gap-1 text-emerald-700">
                                      <Camera className="w-3 h-3" />
                                      <span className="tabular-nums">{photoCount} fotos</span>
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Line 5: Unified Footer */}
                          <div className="pt-1.5 border-t border-[#ECE5DC] flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <Users className="w-3 h-3 text-[#6F6860] shrink-0" />
                              <span className="text-[10px] font-bold text-[#18231C] truncate">
                                {assignees.join(', ') || 'Sin asignar'}
                              </span>
                              {getTaskRegisteredByBranchList(task).map((sec) => (
                                <span
                                  key={sec}
                                  className="text-[9px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.2 rounded-xs truncate"
                                  title={`Intervino desde sucursal (creación / modificación): ${fixUtf8Encoding(sec)}`}
                                >
                                  Suc.: {fixUtf8Encoding(sec)}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViewingTask(task);
                                }}
                                className="px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs text-[#18231C] border border-[#DCD4C9] cursor-pointer flex items-center gap-1 text-[10px] font-bold transition-colors"
                                title="Ver ficha completa de la tarea"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Ficha</span>
                              </button>

                              {(hasControlPermission ||
                                (task.createdBy || '').toLowerCase() === currentUserLabel.toLowerCase()) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteTask(task);
                                  }}
                                  className="p-1 bg-[#FAF8F5] hover:bg-red-50 rounded-xs text-[#6F6860] hover:text-red-600 border border-[#DCD4C9] cursor-pointer transition-colors"
                                  title="Eliminar tarea"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}

                              {nextCol && !isTaskCompletedColumn(nextCol.id, lastColId) ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMoveTask(task, nextCol.id);
                                  }}
                                  className="px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer bg-[#18231C] hover:bg-black text-white"
                                  title={`Avanzar a ${fixUtf8Encoding(nextCol.label)}`}
                                >
                                  <span>{fixUtf8Encoding(nextCol.label.replace(/^\d+\.\s*/, '').split('/')[0].split(' ')[0])}</span>
                                  <ArrowRight className="w-2.5 h-2.5 text-[#FDB813]" />
                                </button>
                              ) : !nextCol ? (
                                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>Lista</span>
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Modal: Registrar / Editar Tarea */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <h4 className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-[#FDB813]" />
                  <span>{editingTask ? 'Detalle, Comentarios, Control y Fotos' : 'Registrar Nueva Tarea'}</span>
                </h4>
                {editingTask && (
                  <p className="text-[11px] text-[#DCD4C9]/80 mt-0.5">
                    Creada por <strong>{fixUtf8Encoding(editingTask.createdBy)}</strong> · {formatDateTime(editingTask.createdAt)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              {/* Desplegable de Tareas Preestablecidas */}
              {taskTemplates.length > 0 && (
                <div className="p-3 bg-amber-50/80 border border-amber-300 rounded-xs space-y-1.5">
                  <label className="block font-black text-[#18231C] uppercase text-[10px] tracking-wider flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Tarea Preestablecida (opcional — carga estructura base)</span>
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => applyTemplateToForm(e.target.value)}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xs bg-white font-semibold text-xs text-[#18231C] outline-none"
                  >
                    <option value="">-- Seleccionar tarea preestablecida o crear desde cero --</option>
                    {taskTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {fixUtf8Encoding(tpl.title)} ({IMPORTANCE_META[tpl.defaultImportance]?.shortLabel || 'Media'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Título & Descripción */}
              <div>
                <label className="block font-bold text-[#18231C] uppercase text-[11px] mb-1">
                  Título de la Tarea *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej: Armar pedido especial de camisas Grafa, Controlar stock Maipú..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F] font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1">Detalle / Descripción</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Instrucciones o contexto adicional de la tarea..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F] resize-none"
                />
              </div>

              {/* Etiquetas (Tags) */}
              <div>
                <label className="block font-bold text-[#18231C] uppercase text-[11px] mb-1.5 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#B9522F]" />
                  <span>Etiquetas (para clasificar y filtrar en el tablero)</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {taskTags.map((tg) => {
                    const active = selectedTags.some((x) => x.toLowerCase() === tg.name.toLowerCase());
                    return (
                      <button
                        key={tg.id}
                        type="button"
                        onClick={() =>
                          setSelectedTags((prev) =>
                            active
                              ? prev.filter((x) => x.toLowerCase() !== tg.name.toLowerCase())
                              : [...prev, tg.name]
                          )
                        }
                        style={active ? { backgroundColor: tg.color, borderColor: tg.color } : undefined}
                        className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border cursor-pointer transition-all ${
                          active ? 'text-white shadow-xs' : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:border-[#18231C]'
                        }`}
                      >
                        {fixUtf8Encoding(tg.name)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Importancia */}
              <div>
                <label className="block font-bold text-[#18231C] uppercase text-[11px] mb-1.5 flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5 text-[#B9522F]" />
                  <span>Nivel de Importancia *</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['urgente', 'alta', 'media', 'baja'] as CRMTaskImportance[]).map((lvl) => {
                    const meta = IMPORTANCE_META[lvl];
                    const active = importance === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setImportance(lvl)}
                        className={`px-2.5 py-2 rounded-xs border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                          active
                            ? 'bg-[#18231C] text-white border-[#18231C] shadow-xs'
                            : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.dotColor }}
                        />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Etapa, Alcance & Local / Multi-local */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Etapa / Columna</label>
                  <select
                    value={columnId}
                    onChange={(e) => setColumnId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                  >
                    {columns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {fixUtf8Encoding(c.label)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Tipo / Alcance</label>
                  <select
                    value={taskScope}
                    onChange={(e) => setTaskScope(e.target.value as 'local' | 'personal')}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                  >
                    <option value="local">De Local (Sucursal)</option>
                    <option value="personal">Tarea Personal</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Local / Sucursal</label>
                  <select
                    value={branch}
                    disabled={sendToMultiBranch || (isBranchPC && !hasControlPermission && Boolean(assignedBranch) && assignedBranch !== 'Todas')}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none disabled:bg-neutral-100"
                  >
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="Todas">Todas</option>
                  </select>
                </div>
              </div>

              {/* Envío a distintos locales: Duplicar por local o Compartida con avance por local */}
              {taskScope === 'local' && (
                <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-[#18231C] text-[11px]">
                    <input
                      type="checkbox"
                      checked={sendToMultiBranch}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSendToMultiBranch(checked);
                        if (checked && selectedBranches.length === 0) {
                          setSelectedBranches(configuredBranchNames);
                        }
                      }}
                      className="accent-[#18231C] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Enviar esta tarea a varios locales</span>
                  </label>

                  {sendToMultiBranch && (
                    <div className="space-y-2.5 pt-1 border-t border-[#DCD4C9]/70">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                          Seleccioná los locales destino:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {configuredBranchNames.map((b) => {
                            const active = selectedBranches.includes(b);
                            return (
                              <button
                                key={b}
                                type="button"
                                onClick={() =>
                                  setSelectedBranches((prev) =>
                                    active ? prev.filter((x) => x !== b) : [...prev, b]
                                  )
                                }
                                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border cursor-pointer ${
                                  active
                                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                                    : 'bg-white text-[#18231C] border-[#DCD4C9]'
                                }`}
                              >
                                {active ? '✓ ' : '+ '}
                                {b}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {!editingTask && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setMultiBranchMode('duplicate')}
                            className={`p-2 rounded-xs border text-left cursor-pointer transition-colors ${
                              multiBranchMode === 'duplicate'
                                ? 'bg-[#18231C] text-white border-[#18231C]'
                                : 'bg-white text-[#18231C] border-[#DCD4C9]'
                            }`}
                          >
                            <span className="font-bold text-[11px] block">Duplicar por local</span>
                            <span className={`text-[10px] ${multiBranchMode === 'duplicate' ? 'text-neutral-300' : 'text-[#6F6860]'}`}>
                              Crea una tarea independiente para cada local elegido.
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setMultiBranchMode('shared')}
                            className={`p-2 rounded-xs border text-left cursor-pointer transition-colors ${
                              multiBranchMode === 'shared'
                                ? 'bg-[#18231C] text-white border-[#18231C]'
                                : 'bg-white text-[#18231C] border-[#DCD4C9]'
                            }`}
                          >
                            <span className="font-bold text-[11px] block">Misma tarea con avance por local</span>
                            <span className={`text-[10px] ${multiBranchMode === 'shared' ? 'text-neutral-300' : 'text-[#6F6860]'}`}>
                              Todos los locales ven en vivo cómo avanza cada sucursal.
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Múltiples Responsables (Sucursales por turno diario + Equipo individual) */}
              <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#B9522F]" />
                      <span>Responsables Asignados ({assignedToList.length})</span>
                    </label>
                    {(() => {
                      const previewVis = getTaskVisibilityBadge(
                        {
                          assignedTo: assignedToList[0] || '',
                          assignedToList,
                          branch,
                          targetBranches: sendToMultiBranch ? selectedBranches : undefined,
                          taskScope,
                          createdBy: editingTask?.createdBy || currentUserLabel,
                          createdByEmail: editingTask?.createdByEmail || userSession?.email,
                        },
                        {
                          employees,
                          registeredUsers,
                          staffAccounts: realStaffAccounts,
                          branches: configuredBranches,
                          configuredBranchNames,
                        }
                      );
                      return (
                        <span
                          title={previewVis.description}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-bold border ${
                            previewVis.tier === 'admin_only'
                              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                              : previewVis.tier === 'encargado_and_admin'
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                              : previewVis.tier === 'personal_individual'
                              ? 'bg-sky-50 text-sky-900 border-sky-300'
                              : 'bg-white text-[#5C534A] border-[#DCD4C9]'
                          }`}
                        >
                          <Lock className="w-2.5 h-2.5 shrink-0" />
                          <span>Visibilidad: {previewVis.label}</span>
                        </span>
                      );
                    })()}
                  </div>
                  <span className="text-[10px] text-[#6F6860]">
                    Admin: solo Admin · Encargados: Admin y Encargados · Individual: asignado, su sucursal y superiores · Sucursales: sucursal y superiores
                  </span>
                </div>

                {/* Sucursales como Responsables (habilita a quienes trabajan en ese turno diario) */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6F6860] flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-[#B9522F]" />
                    <span>Sucursales (turno diario de RRHH)</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {configuredBranchNames.map((brName) => {
                      const active = assignedToList.some((x) => branchMatches(x, brName));
                      return (
                        <button
                          key={`resp-branch-${brName}`}
                          type="button"
                          onClick={() => toggleResponsible(brName)}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#B9522F] text-white border-[#B9522F]'
                              : 'bg-white text-[#18231C] border-[#DCD4C9] hover:border-[#B9522F]'
                          }`}
                        >
                          <span>
                            {active ? '✓ ' : '+ '}
                            {brName}
                          </span>
                          <span
                            className={`text-[9px] uppercase font-black px-1 py-0.2 rounded-xs ${
                              active ? 'bg-white/20 text-white' : 'bg-amber-50 text-amber-900'
                            }`}
                          >
                            Sucursal
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Equipo Individual */}
                <div className="space-y-1.5 pt-2 border-t border-[#DCD4C9]/70">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6F6860] block">
                    Colaboradores Individuales
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {realStaffAccounts.map((acc) => {
                      const active = assignedToList.some((x) => x.toLowerCase() === acc.name.toLowerCase());
                      return (
                        <button
                          key={acc.email || acc.name}
                          type="button"
                          onClick={() => toggleResponsible(acc.name)}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#18231C] text-white border-[#18231C]'
                              : 'bg-white text-[#18231C] border-[#DCD4C9] hover:border-[#B9522F]'
                          }`}
                        >
                          <span>
                            {active ? '✓ ' : '+ '}
                            {acc.name}
                          </span>
                          {acc.roleLabel !== 'Empleado' && (
                            <span
                              className={`text-[9px] uppercase font-black px-1 py-0.2 rounded-xs ${
                                active
                                  ? 'bg-[#FDB813] text-[#18231C]'
                                  : acc.roleLabel === 'Administrador'
                                  ? 'bg-amber-100 text-amber-950'
                                  : 'bg-emerald-50 text-emerald-900'
                              }`}
                            >
                              {acc.roleLabel === 'Administrador' ? 'Admin' : 'Enc.'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {assignedToList
                      .filter(
                        (p) =>
                          !teamMembers.some((m) => m.toLowerCase() === p.toLowerCase()) &&
                          !isBranchResponsibleName(p, configuredBranchNames)
                      )
                      .map((legacyPerson) => (
                        <button
                          key={legacyPerson}
                          type="button"
                          onClick={() => toggleResponsible(legacyPerson)}
                          title="Asignación anterior (clic para quitar)"
                          className="px-2.5 py-1 rounded-xs text-[11px] font-bold bg-neutral-700 text-white border border-neutral-700 cursor-pointer"
                        >
                          ✓ {legacyPerson} (anterior)
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              {/* Trazabilidad transparente: quiénes crearon, movieron o modificaron desde sucursal (inmutable) */}
              {(isBranchPC || secondaryCollaborators.length > 0 || (editingTask && Array.isArray(editingTask.activityLog) && editingTask.activityLog.length > 0)) && (
                <div className="p-3.5 bg-teal-50/50 border border-teal-200 rounded-xs space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-[11px] font-black uppercase tracking-wider text-teal-950 flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-teal-700" />
                      <span>
                        {isBranchPC && !editingTask
                          ? 'Se registrará desde sucursal por (colaborador validado)'
                          : 'Intervinieron desde sucursal (creación y modificaciones)'}
                      </span>
                    </label>
                    {isBranchPC && !editingTask && (
                      <button
                        type="button"
                        onClick={() =>
                          requestBranchOperatorUnlock({
                            reason: 'Ingresá tu contraseña personal para identificarte en esta tarea.',
                          }).then((verified) => {
                            if (verified) {
                              setSecondaryCollaborators([verified]);
                            }
                          })
                        }
                        className="text-[10px] font-bold text-teal-800 hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <Lock className="w-3 h-3" />
                        {resolvedActiveOperator ? 'Cambiar colaborador validado' : 'Validar con contraseña'}
                      </button>
                    )}
                  </div>

                  {isBranchPC && !editingTask ? (
                    <div className="px-3 py-2 bg-white border border-teal-200 rounded-xs text-xs font-semibold text-[#18231C] flex items-center justify-between">
                      <span>
                        {resolvedActiveOperator
                          ? `${resolvedActiveOperator} (validado con contraseña)`
                          : 'Se solicitará tu contraseña personal de colaborador al crear esta tarea'}
                      </span>
                      <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {editingTask?.createdBy && (
                        <p className="text-[11px] text-teal-950">
                          <strong>Creada por:</strong> {fixUtf8Encoding(editingTask.createdBy)}{' '}
                          <span className="text-teal-800/80">
                            ({formatDateTime(editingTask.createdAt)})
                          </span>
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {secondaryCollaborators.length > 0 ? (
                          secondaryCollaborators.map((person) => (
                            <span
                              key={person}
                              className="px-2.5 py-1 rounded-xs text-[11px] font-bold bg-teal-800 text-white border border-teal-800 inline-flex items-center gap-1.5"
                            >
                              <span>{person}</span>
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-teal-900/80">
                            Sin intervenciones registradas desde cuenta de sucursal
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-teal-900/80">
                        Registro automático e inmutable: se suma cada colaborador que crea, mueve o modifica la tarea desde una PC de sucursal.
                      </p>
                      {editingTask && Array.isArray(editingTask.activityLog) && editingTask.activityLog.length > 0 && (
                        <div className="pt-2 border-t border-teal-200/80 space-y-1 max-h-28 overflow-y-auto">
                          {editingTask.activityLog
                            .slice()
                            .reverse()
                            .map((act) => (
                              <div
                                key={act.id}
                                className="flex items-center justify-between gap-2 text-[10px] text-teal-950 bg-white/80 px-2 py-1 rounded-xs border border-teal-100"
                              >
                                <span className="truncate">
                                  <strong>{fixUtf8Encoding(act.actor)}</strong>
                                  {act.viaBranchPC ? ' (Sucursal)' : ''}: {fixUtf8Encoding(act.summary)}
                                </span>
                                <span className="text-[9px] text-teal-800/80 shrink-0">
                                  {formatDateTime(act.createdAt)}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Programación por Fecha, Período o Mes */}
              <div className="p-3.5 bg-indigo-50/50 border border-indigo-200 rounded-xs space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-indigo-950 flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Programación y Activación</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { id: 'immediate', label: 'Activar Ahora' },
                    { id: 'specific_date', label: 'Fecha Específica' },
                    { id: 'weekdays', label: 'Días de la semana' },
                    { id: 'periodic', label: 'Período (c/ X días)' },
                    { id: 'monthly', label: 'Mes(es) del Año' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScheduleType(opt.id as CRMTaskScheduleType)}
                      className={`px-2 py-1.5 rounded-xs text-[11px] font-bold border cursor-pointer ${
                        scheduleType === opt.id
                          ? 'bg-indigo-700 text-white border-indigo-700'
                          : 'bg-white text-indigo-950 border-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {scheduleType === 'specific_date' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-950 mb-1">Fecha de Activación</label>
                      <input
                        type="date"
                        value={activationDate}
                        onChange={(e) => setActivationDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xs outline-none"
                      />
                    </div>
                  </div>
                )}

                {scheduleType === 'weekdays' && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="block text-[11px] font-bold text-indigo-950">
                        Marcá en el calendario semanal qué días va esta tarea:
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold text-indigo-900">Desde:</span>
                        <input
                          type="date"
                          value={activationDate}
                          onChange={(e) => setActivationDate(e.target.value)}
                          className="px-2 py-1 text-[11px] bg-white border border-indigo-200 rounded-xs outline-none"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {WEEKDAYS_ES.map((day) => {
                        const active = recurrenceWeekdays.includes(day.num);
                        return (
                          <button
                            key={day.num}
                            type="button"
                            onClick={() =>
                              setRecurrenceWeekdays((prev) =>
                                active ? prev.filter((x) => x !== day.num) : [...prev, day.num]
                              )
                            }
                            className={`py-2 px-1 rounded-xs text-[11px] font-bold border text-center cursor-pointer transition-colors ${
                              active
                                ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                                : 'bg-white text-indigo-950 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {day.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {scheduleType === 'periodic' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-950 mb-1">A partir del día</label>
                      <input
                        type="date"
                        value={activationDate}
                        onChange={(e) => setActivationDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xs outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-950 mb-1">Repetir cada (días)</label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={recurrenceDays}
                        onChange={(e) => setRecurrenceDays(Number(e.target.value) || 7)}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xs outline-none font-bold"
                      />
                    </div>
                  </div>
                )}

                {scheduleType === 'monthly' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-[11px] font-bold text-indigo-950">
                      Meses en que se activa automáticamente:
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {MONTHS_ES.map((m) => {
                        const active = activationMonths.includes(m.num);
                        return (
                          <button
                            key={m.num}
                            type="button"
                            onClick={() =>
                              setActivationMonths((prev) =>
                                active ? prev.filter((x) => x !== m.num) : [...prev, m.num].sort((a, b) => a - b)
                              )
                            }
                            className={`px-2 py-1 rounded-xs text-[11px] font-bold border cursor-pointer ${
                              active
                                ? 'bg-indigo-700 text-white border-indigo-700'
                                : 'bg-white text-indigo-950 border-indigo-200'
                            }`}
                          >
                            {m.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Control del Encargado / Controlador: Tiempo Límite y Meta */}
              <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Tiempo Límite y Avance Requerido</span>
                  </span>
                  {canModifyDeadlineAndGoal ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-800 border border-emerald-200">
                      {hasControlPermission ? 'Editable por Controlador / Encargado' : 'Plazo inicial'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-xs bg-neutral-200 text-neutral-700 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Solo editable por Controlador / Encargado
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">Fecha Límite / Vencimiento</label>
                    <input
                      type="date"
                      value={dueDate}
                      disabled={!canModifyDeadlineAndGoal}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs bg-white outline-none disabled:bg-neutral-100 disabled:text-neutral-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">Hora Límite</label>
                    <input
                      type="time"
                      value={dueTime}
                      disabled={!canModifyDeadlineAndGoal}
                      onChange={(e) => setDueTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs bg-white outline-none disabled:bg-neutral-100 disabled:text-neutral-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">% Avance Requerido</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={targetProgressPercent}
                      disabled={!canModifyDeadlineAndGoal}
                      onChange={(e) => setTargetProgressPercent(Number(e.target.value) || 100)}
                      className="w-full px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold disabled:bg-neutral-100 disabled:text-neutral-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    Qué se necesita de avance / Entregable esperado
                  </label>
                  <input
                    type="text"
                    value={requiredAdvance}
                    disabled={!canModifyDeadlineAndGoal}
                    onChange={(e) => setRequiredAdvance(e.target.value)}
                    placeholder="Ej: Confirmar stock con depósito, adjuntar foto de muestra..."
                    className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#B9522F] disabled:bg-neutral-100 disabled:text-neutral-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-rose-800 mb-1 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>Motivo de bloqueo / traba (opcional — permite filtrar tareas bloqueadas)</span>
                  </label>
                  <input
                    type="text"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    placeholder="Dejar vacío si no está bloqueada. Ej: Esperando confirmación de proveedor..."
                    className="w-full px-3 py-1.5 border border-rose-200 rounded-xs bg-white outline-none focus:border-rose-500 text-xs"
                  />
                </div>
              </div>

              {/* Progreso Actual & Registro de Avances */}
              <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Avance Actual de la Tarea</span>
                  </label>
                  <span className="font-mono font-black text-sm text-[#B9522F]">{progressPercent}%</span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={progressPercent}
                  onChange={(e) => setProgressPercent(Number(e.target.value))}
                  className="w-full accent-[#B9522F] cursor-pointer"
                />

                <div className="space-y-1.5 pt-1">
                  <label className="block text-[11px] font-bold text-neutral-700">
                    Registrar Nuevo Avance / Novedad
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newAdvanceNote}
                      onChange={(e) => setNewAdvanceNote(e.target.value)}
                      placeholder="Escribí qué avanzaste o qué falta..."
                      className="flex-1 px-3 py-1.5 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                    />
                    <button
                      type="button"
                      onClick={handleAddAdvanceLogInline}
                      className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5 text-[#FDB813]" />
                      <span>Agregar Avance</span>
                    </button>
                  </div>
                </div>

                {advanceLogs.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[#ECE5DC] max-h-32 overflow-y-auto">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                      Historial de Avances ({advanceLogs.length})
                    </span>
                    {advanceLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2 bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs flex items-start justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[#18231C]">{fixUtf8Encoding(log.author)}</span>
                            <span className="text-[10px] text-[#8C827A] font-mono">{formatDateTime(log.createdAt)}</span>
                          </div>
                          <p className="text-[11px] text-neutral-700">{fixUtf8Encoding(log.note)}</p>
                        </div>
                        <span className="text-[10px] font-black font-mono px-1.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-emerald-700 shrink-0">
                          {log.progressPercent}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Historial INMUTABLE de Comentarios (nunca se pueden borrar) */}
              <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Historial Permanente de Comentarios ({comments.length})</span>
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-xs bg-neutral-200 text-neutral-700 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Registro inmutable (no se borra)
                  </span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    placeholder="Dejar un comentario u observación permanente..."
                    className="flex-1 px-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                  <button
                    type="button"
                    onClick={handleAddImmutableComment}
                    className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5 text-[#FDB813]" />
                    <span>Comentar</span>
                  </button>
                </div>

                {comments.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                    {comments.map((cmt) => (
                      <div key={cmt.id} className="p-2.5 bg-white border border-[#DCD4C9] rounded-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#18231C] text-[11px]">{fixUtf8Encoding(cmt.author)}</span>
                          <span className="text-[10px] text-[#8C827A] font-mono">{formatDateTime(cmt.createdAt)}</span>
                        </div>
                        <p className="text-[11px] text-neutral-800 whitespace-pre-wrap">{fixUtf8Encoding(cmt.text)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Respaldo Fotográfico (con etiqueta del local que la cargó) */}
              <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Fotos de Respaldo / Control ({evidencePhotos.length})</span>
                  </span>

                  {canUploadPhotosToTask(editingTask) ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      {(editingTask?.multiBranchMode === 'shared' ||
                        (taskScope === 'local' && multiBranchMode === 'shared' && selectedBranches.length > 1)) &&
                        canFilterAnyBranch && (
                          <select
                            aria-label="Local de la foto"
                            value={photoUploadBranch}
                            onChange={(e) => setPhotoUploadBranch(e.target.value)}
                            className="px-2 py-1.5 border border-[#DCD4C9] rounded-xs text-[11px] font-bold bg-[#FAF8F5] text-[#18231C]"
                            title="Indicá de qué local es la foto que vas a subir"
                          >
                            <option value="">
                              Local:{' '}
                              {formatCompactBranchLabel(
                                resolveTaskPhotoBranch({
                                  userAssignedBranch: assignedBranch,
                                  taskBranch: editingTask?.branch || branch,
                                  isSharedTask: true,
                                  targetBranches: editingTask?.targetBranches || selectedBranches,
                                  branches: configuredBranches,
                                })
                              )}
                            </option>
                            {(editingTask?.targetBranches?.length
                              ? editingTask.targetBranches
                              : selectedBranches.length > 0
                                ? selectedBranches
                                : configuredBranchNames
                            ).map((tb) => (
                              <option key={tb} value={tb}>
                                {formatCompactBranchLabel(tb)}
                              </option>
                            ))}
                            <option value="Administración">Administración</option>
                          </select>
                        )}
                      <label className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-[11px] font-bold rounded-xs cursor-pointer inline-flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-[#FDB813]" />
                        <span>{isUploadingPhoto ? 'Subiendo...' : 'Subir Foto de Respaldo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={isUploadingPhoto}
                          onChange={handleUploadEvidencePhotos}
                          className="hidden"
                        />
                      </label>
                    </div>
                  ) : (
                    <span className="text-[10px] text-[#6F6860] flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Solo los responsables o controladores pueden subir fotos
                    </span>
                  )}
                </div>

                {evidencePhotos.length === 0 ? (
                  <p className="text-[11px] text-[#6F6860] italic">
                    Aún no se cargaron fotos de respaldo para esta tarea.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {evidencePhotos.map((ph) => {
                      const branchBadge = resolvePhotoDisplayBranch(
                        ph,
                        editingTask || {
                          branch,
                          multiBranchMode:
                            taskScope === 'local' && multiBranchMode === 'shared' && selectedBranches.length > 1
                              ? 'shared'
                              : undefined,
                          targetBranches: selectedBranches,
                        },
                        employees,
                        configuredBranches
                      );
                      return (
                        <div
                          key={ph.id}
                          className="border border-[#DCD4C9] rounded-xs overflow-hidden bg-[#FAF8F5] flex flex-col"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                url: ph.url,
                                branchLabel: branchBadge,
                                uploadedBy: ph.uploadedBy,
                                createdAt: ph.createdAt,
                              })
                            }
                            className="h-24 w-full overflow-hidden bg-neutral-100 cursor-pointer relative group"
                          >
                            <img src={ph.url} alt={ph.caption || 'Respaldo'} className="w-full h-full object-cover" />
                            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-xs bg-[#18231C]/90 text-[#FDB813] text-[9px] font-black uppercase tracking-wider max-w-[90%] truncate shadow-xs">
                              {branchBadge}
                            </span>
                            <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold transition-opacity">
                              <ImageIcon className="w-4 h-4 mr-1" /> Ampliar
                            </span>
                          </button>
                          <div className="p-1.5 text-[10px] text-[#6F6860] space-y-0.5">
                            <span className="font-bold text-[#18231C] block truncate">{ph.uploadedBy}</span>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[9px] font-bold text-[#B9522F] truncate">
                                {branchBadge}
                              </span>
                              <span className="text-[9px] shrink-0">{formatDateTime(ph.createdAt)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between pt-3 border-t border-[#DCD4C9]">
                {editingTask &&
                (hasControlPermission ||
                  (editingTask.createdBy || '').toLowerCase() === currentUserLabel.toLowerCase()) ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteTask(editingTask);
                      setShowModal(false);
                    }}
                    className="px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
                  >
                    Eliminar Tarea
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-3 py-2 text-neutral-600 hover:text-black font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] font-bold uppercase tracking-wider rounded-xs transition-colors cursor-pointer shadow-xs"
                  >
                    {editingTask ? 'Guardar Cambios' : 'Registrar Tarea'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ver Ficha Completa (sincronizada en tiempo real con Firestore) */}
      {liveViewingTask && (() => {
        const viewingTask = liveViewingTask;
        const imp = IMPORTANCE_META[viewingTask.importance] || IMPORTANCE_META.media;
        const effectiveColId = getEffectiveColumnId(viewingTask);
        const colInfo = columns.find((c) => c.id === effectiveColId);
        const isFinal = columns.length > 0 && effectiveColId === columns[columns.length - 1].id;
        const dl = getDeadlineStatus(viewingTask.dueDate, viewingTask.dueTime, isFinal);
        const pct = Math.max(0, Math.min(100, Number(viewingTask.progressPercent) || 0));
        const targetPct = Math.max(1, Math.min(100, Number(viewingTask.targetProgressPercent) || 100));
        const assignees = Array.from(
          new Set(
            [
              ...(Array.isArray(viewingTask.assignedToList) ? viewingTask.assignedToList : []),
              viewingTask.assignedTo,
            ]
              .map((x) => fixUtf8Encoding(String(x || '').trim()))
              .filter(Boolean)
          )
        );
        const scheduleLabel = getScheduleSummary(viewingTask);
        const taskComments = Array.isArray(viewingTask.comments) ? viewingTask.comments : [];
        const taskAdvances = Array.isArray(viewingTask.advanceLogs) ? viewingTask.advanceLogs : [];
        const taskPhotos = Array.isArray(viewingTask.evidencePhotos) ? viewingTask.evidencePhotos : [];

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
              <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-xs border ${imp.badgeClass}`}>
                      {imp.shortLabel}
                    </span>
                    {colInfo && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-white/15 text-[#FDB813]">
                        {fixUtf8Encoding(colInfo.label)}
                      </span>
                    )}
                    <span className="text-[10px] uppercase font-bold text-[#DCD4C9]">
                      {fixUtf8Encoding(viewingTask.branch || 'Maipú')}
                    </span>
                  </div>
                  <h4 className="font-bold text-base tracking-wide mt-1">
                    {fixUtf8Encoding(viewingTask.title)}
                  </h4>
                  <p className="text-[11px] text-[#DCD4C9]/80 mt-0.5">
                    Creada por <strong>{fixUtf8Encoding(viewingTask.createdBy)}</strong> · {formatDateTime(viewingTask.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingTask(null)}
                  className="text-white/70 hover:text-white cursor-pointer p-1 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs overflow-y-auto">
                {/* Etiquetas */}
                {Array.isArray(viewingTask.tags) && viewingTask.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {viewingTask.tags.map((tg) => (
                      <span
                        key={tg}
                        style={{ backgroundColor: getTagColor(tg) }}
                        className="text-[10px] font-bold text-white px-2 py-0.5 rounded-xs"
                      >
                        {fixUtf8Encoding(tg)}
                      </span>
                    ))}
                  </div>
                )}

                {/* Descripción */}
                {viewingTask.description && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] block mb-1">
                      Detalle / Descripción
                    </span>
                    <p className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] whitespace-pre-wrap">
                      {fixUtf8Encoding(viewingTask.description)}
                    </p>
                  </div>
                )}

                {/* Meta & Plazo & Programación */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#FAF8F5] p-3 rounded-xs border border-[#DCD4C9]">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Responsables</span>
                    <span className="font-bold text-[#18231C]">
                      {assignees.join(', ') || 'Sin asignar'}
                    </span>
                    <span className="block text-[11px] text-[#6F6860] mt-1">
                      Creada por: <strong className="text-[#18231C]">{fixUtf8Encoding(viewingTask.createdBy || 'Sistema')}</strong>{' '}
                      ({formatDateTime(viewingTask.createdAt)})
                    </span>
                    {getTaskRegisteredByBranchList(viewingTask).length > 0 && (
                      <span className="block text-[11px] font-bold text-teal-800 mt-1">
                        Intervinieron desde sucursal:{' '}
                        {getTaskRegisteredByBranchList(viewingTask).join(', ')}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Fecha / Hora Límite</span>
                    <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-xs border mt-0.5 ${dl.badgeClass}`}>
                      <Calendar className="w-3 h-3" />
                      {dl.label}
                    </span>
                  </div>
                  {scheduleLabel && (
                    <div className="sm:col-span-2">
                      <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Programación</span>
                      <span className="text-[11px] font-bold text-indigo-800 inline-flex items-center gap-1">
                        <Repeat className="w-3 h-3" />
                        {scheduleLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Progreso & Avance requerido */}
                <div className="p-3 bg-white border border-[#DCD4C9] rounded-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-[#18231C]">
                      Avance Actual
                    </span>
                    <span className="font-mono font-black text-xs text-[#18231C]">
                      {pct}% / {targetPct}% requerido
                    </span>
                  </div>
                  <div className="w-full h-2 bg-neutral-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${pct >= targetPct || isFinal ? 'bg-emerald-600' : 'bg-[#B9522F]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {viewingTask.requiredAdvance && (
                    <p className="text-[11px] text-amber-950 bg-amber-50 border border-amber-200 p-2 rounded-xs">
                      <strong>Avance requerido:</strong> {fixUtf8Encoding(viewingTask.requiredAdvance)}
                    </p>
                  )}
                </div>

                {/* Avance individual por cada sucursal en tareas compartidas */}
                {viewingTask.multiBranchMode === 'shared' &&
                  Array.isArray(viewingTask.targetBranches) &&
                  viewingTask.targetBranches.length > 0 && (
                    <div className="p-3 bg-indigo-50/50 border border-indigo-200 rounded-xs space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase text-indigo-950">
                          Avance por Local (Tarea Compartida)
                        </span>
                        <span className="text-[10px] text-indigo-800">
                          Cada local actualiza su progreso en tiempo real
                        </span>
                      </div>
                      <div className="space-y-2">
                        {viewingTask.targetBranches.map((tb) => {
                          const entry = viewingTask.branchProgress?.[tb];
                          const bp = entry?.progressPercent ?? 0;
                          const canEditThisBranch =
                            userSession?.role === 'admin' ||
                            hasControlPermission ||
                            !assignedBranch ||
                            assignedBranch.toLowerCase() === 'todas' ||
                            branchMatches(tb, assignedBranch);

                          return (
                            <div key={tb} className="p-2 bg-white border border-indigo-200 rounded-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-xs text-[#18231C]">{tb}</span>
                                <span className={`font-mono font-black text-xs ${bp >= 100 ? 'text-emerald-700' : 'text-indigo-800'}`}>
                                  {bp}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={100}
                                step={5}
                                disabled={!canEditThisBranch}
                                value={bp}
                                onChange={(e) =>
                                  handleUpdateSharedBranchProgress(viewingTask, tb, Number(e.target.value))
                                }
                                className="w-full accent-indigo-700 cursor-pointer disabled:opacity-50"
                              />
                              {entry?.updatedBy && (
                                <span className="text-[9px] text-[#6F6860] block">
                                  Última act.: {entry.updatedBy}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Avances registrados */}
                {taskAdvances.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] block">
                      Historial de Avances ({taskAdvances.length})
                    </span>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {taskAdvances.map((adv) => (
                        <div key={adv.id} className="p-2 bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs text-[11px]">
                          <div className="flex justify-between font-bold text-[#18231C]">
                            <span>{fixUtf8Encoding(adv.author)} ({adv.progressPercent}%)</span>
                            <span className="text-[10px] text-[#8C827A]">{formatDateTime(adv.createdAt)}</span>
                          </div>
                          <p className="text-[#4A453F] mt-0.5">{fixUtf8Encoding(adv.note)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Comentarios inmutables */}
                {taskComments.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] flex items-center gap-1">
                      <MessageSquare className="w-3 h-3" />
                      Comentarios ({taskComments.length})
                    </span>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {taskComments.map((cmt) => (
                        <div key={cmt.id} className="p-2 bg-slate-50 border border-slate-200 rounded-xs text-[11px]">
                          <div className="flex justify-between font-bold text-[#18231C]">
                            <span>{fixUtf8Encoding(cmt.author)}</span>
                            <span className="text-[10px] text-[#8C827A]">{formatDateTime(cmt.createdAt)}</span>
                          </div>
                          <p className="text-[#4A453F] mt-0.5">{fixUtf8Encoding(cmt.text)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Historial transparente de modificaciones y actividad */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Historial de Modificaciones y Actividad
                    {Array.isArray(viewingTask.activityLog) && viewingTask.activityLog.length > 0
                      ? ` (${viewingTask.activityLog.length})`
                      : ''}
                  </span>
                  {Array.isArray(viewingTask.activityLog) && viewingTask.activityLog.length > 0 ? (
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {viewingTask.activityLog
                        .slice()
                        .reverse()
                        .map((act) => (
                          <div
                            key={act.id}
                            className="p-2 bg-teal-50/50 border border-teal-200/80 rounded-xs text-[11px] flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-[#18231C]">{fixUtf8Encoding(act.actor)}</span>
                              {act.viaBranchPC && (
                                <span className="ml-1.5 text-[9px] font-bold uppercase px-1.5 py-0.2 bg-teal-800 text-white rounded-xs">
                                  PC Sucursal
                                </span>
                              )}
                              <p className="text-[#4A453F] mt-0.5">{fixUtf8Encoding(act.summary)}</p>
                            </div>
                            <span className="text-[10px] text-[#8C827A] shrink-0">
                              {formatDateTime(act.createdAt)}
                            </span>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="p-2.5 bg-teal-50/40 border border-teal-200/70 rounded-xs text-[11px] text-[#4A453F] space-y-1">
                      <p>
                        <strong>Creación:</strong> {fixUtf8Encoding(viewingTask.createdBy || 'Sistema')} ·{' '}
                        {formatDateTime(viewingTask.createdAt)}
                      </p>
                      <p>
                        <strong>Última modificación:</strong> {formatDateTime(viewingTask.updatedAt)}
                      </p>
                      {getTaskRegisteredByBranchList(viewingTask).length > 0 && (
                        <p>
                          <strong>Intervinieron desde PC de sucursal:</strong>{' '}
                          {getTaskRegisteredByBranchList(viewingTask).join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Fotos de respaldo (visibles para todos con etiqueta de local en tareas compartidas + carga directa) */}
                <div className="space-y-2 pt-2 border-t border-[#ECE5DC]">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-[10px] font-bold uppercase text-[#8C827A] flex items-center gap-1">
                      <Camera className="w-3 h-3 text-[#B9522F]" />
                      Fotos de Respaldo ({taskPhotos.length})
                    </span>
                    {canUploadPhotosToTask(viewingTask) && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {viewingTask.multiBranchMode === 'shared' && canFilterAnyBranch && (
                          <select
                            aria-label="Local de la foto en tarea compartida"
                            value={photoUploadBranch}
                            onChange={(e) => setPhotoUploadBranch(e.target.value)}
                            className="px-2 py-1 border border-[#DCD4C9] rounded-xs text-[10px] font-bold bg-[#FAF8F5] text-[#18231C]"
                            title="Seleccioná qué local cargó esta foto"
                          >
                            <option value="">
                              Local:{' '}
                              {formatCompactBranchLabel(
                                resolveTaskPhotoBranch({
                                  userAssignedBranch: assignedBranch,
                                  taskBranch: viewingTask.branch,
                                  isSharedTask: true,
                                  targetBranches: viewingTask.targetBranches,
                                  branches: configuredBranches,
                                })
                              )}
                            </option>
                            {(viewingTask.targetBranches?.length
                              ? viewingTask.targetBranches
                              : configuredBranchNames
                            ).map((tb) => (
                              <option key={tb} value={tb}>
                                {formatCompactBranchLabel(tb)}
                              </option>
                            ))}
                            <option value="Administración">Administración</option>
                          </select>
                        )}
                        <label className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-white text-[10px] font-bold rounded-xs cursor-pointer inline-flex items-center gap-1">
                          <Camera className="w-3 h-3 text-[#FDB813]" />
                          <span>{isUploadingPhoto ? 'Subiendo...' : 'Agregar Foto'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={isUploadingPhoto}
                            onChange={(e) => handleUploadEvidencePhotosFromViewer(e, viewingTask)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {taskPhotos.length === 0 ? (
                    <p className="text-[11px] text-[#8C827A] italic">
                      Sin fotos cargadas todavía.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {taskPhotos.map((ph) => {
                        const branchBadge = resolvePhotoDisplayBranch(
                          ph,
                          viewingTask,
                          employees,
                          configuredBranches
                        );
                        return (
                          <div
                            key={ph.id}
                            className="border border-[#DCD4C9] rounded-xs overflow-hidden bg-[#FAF8F5] flex flex-col"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxPhoto({
                                  url: ph.url,
                                  branchLabel: branchBadge,
                                  uploadedBy: ph.uploadedBy,
                                  createdAt: ph.createdAt,
                                })
                              }
                              className="h-24 w-full overflow-hidden bg-neutral-100 cursor-pointer relative group"
                            >
                              <img
                                src={ph.url}
                                alt={ph.caption || 'Respaldo'}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-xs bg-[#18231C]/90 text-[#FDB813] text-[9px] font-black uppercase tracking-wider max-w-[92%] truncate shadow-xs">
                                {branchBadge}
                              </span>
                            </button>
                            <div className="px-2 py-1.5 text-[10px] text-[#6F6860] space-y-0.5 bg-white border-t border-[#ECE5DC]">
                              <div className="font-bold text-[#18231C] truncate">{ph.uploadedBy}</div>
                              <div className="flex items-center justify-between gap-1 text-[9px]">
                                <span className="font-bold text-[#B9522F] truncate">
                                  Local: {branchBadge}
                                </span>
                                <span className="shrink-0">{formatDateTime(ph.createdAt)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-[#DCD4C9] bg-[#FAF8F5] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingTask;
                      setViewingTask(null);
                      openEditModal(target);
                    }}
                    className="px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#FDB813]" />
                    <span>Editar Ficha / Gestionar</span>
                  </button>
                  {isTaskInHistory(viewingTask, lastColId) && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewingTask;
                        setViewingTask(null);
                        handleRestoreTaskFromHistory(target);
                      }}
                      className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reabrir al Tablero</span>
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewingTask(null)}
                  className="px-3 py-2 border border-[#DCD4C9] bg-white hover:bg-neutral-100 text-xs font-bold rounded-xs cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Lightbox para ampliar fotos de respaldo */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              className="absolute -top-3 -right-3 bg-white text-black rounded-full p-1.5 shadow-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={lightboxPhoto.url} alt="Foto de respaldo ampliada" className="max-h-[80vh] rounded-xs shadow-2xl" />
            {(lightboxPhoto.branchLabel || lightboxPhoto.uploadedBy) && (
              <div className="px-3 py-1.5 bg-[#18231C]/95 text-white rounded-xs text-xs flex items-center gap-2.5 flex-wrap justify-center">
                {lightboxPhoto.branchLabel && (
                  <span className="px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] font-black uppercase text-[10px]">
                    Local: {lightboxPhoto.branchLabel}
                  </span>
                )}
                {lightboxPhoto.uploadedBy && (
                  <span className="font-bold">Cargó: {lightboxPhoto.uploadedBy}</span>
                )}
                {lightboxPhoto.createdAt && (
                  <span className="text-neutral-300 text-[11px]">{formatDateTime(lightboxPhoto.createdAt)}</span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Motivo al rechazar o devolver tarea a una columna anterior */}
      {returnTaskModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setReturnTaskModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <RotateCcw className="w-4 h-4 text-[#FDB813] shrink-0" />
                <h4 className="text-xs font-black uppercase tracking-wider truncate">
                  Devolver / Rechazar Tarea
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setReturnTaskModal(null)}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <p className="text-[#4A453F] leading-snug">
                Vas a retroceder <strong className="text-[#18231C]">{fixUtf8Encoding(returnTaskModal.task.title)}</strong> de{' '}
                <strong className="text-[#B9522F]">"{fixUtf8Encoding(returnTaskModal.prevColLabel)}"</strong> a{' '}
                <strong className="text-[#18231C]">"{fixUtf8Encoding(returnTaskModal.nextColLabel)}"</strong>.
                Se enviará una notificación prioritaria a los responsables asignados.
              </p>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-[#5C534A] mb-1">
                  Motivo del rechazo o corrección (opcional)
                </label>
                <textarea
                  rows={2}
                  value={returnTaskModal.reason}
                  onChange={(e) =>
                    setReturnTaskModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                  }
                  placeholder="Ej: Faltan fotos de respaldo o corregir control de stock..."
                  className="w-full px-2.5 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
                <button
                  type="button"
                  onClick={() => setReturnTaskModal(null)}
                  className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#5C534A] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const modal = returnTaskModal;
                    setReturnTaskModal(null);
                    await executeMoveTask(
                      modal.task,
                      modal.targetColId,
                      modal.verifiedActor,
                      modal.verifiedOperator,
                      modal.reason
                    );
                  }}
                  className="px-3.5 py-1.5 bg-[#B9522F] hover:bg-[#9E3E1E] text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Confirmar devolución</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
