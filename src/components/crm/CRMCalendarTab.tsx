import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarHolidayItem,
  CalendarModuleConfig,
  CRMCalendarEvent,
  CRMCalendarEventType,
  CRMOrder,
  CRMTask,
  LeadVisit,
  Promotion,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  Seller,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  DEFAULT_ARGENTINA_MENDOZA_DATES,
  DEFAULT_CALENDAR_MODULE_CONFIG,
  getScopeBadgeMeta,
  resolveHolidayDateForYear,
} from '../../data/calendarDatesData';
import {
  DEFAULT_RRHH_CONFIG,
  deleteCRMCalendarEvent,
  saveCRMCalendarEvent,
  saveCRMTask,
  subscribeToCalendarConfig,
  subscribeToCRMCalendarEvents,
  subscribeToCRMTasks,
  subscribeToRRHHConfig,
  subscribeToRRHHLegajos,
} from '../../services/firebase';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  branchMatches,
  calcScheduleEntryMinutes,
  findConfiguredBranch,
  formatCompactBranchLabel,
  formatHoursLabel,
  formatScheduleEntryTimeRange,
} from '../../utils/rrhhBranches';
import {
  buildCanonicalRRHHRoster,
  formatCalendarShortName,
  formatFrancoBadgeLabel,
} from '../../utils/rrhhScheduleHelpers';
import { getBranchColor, resolveDayScheduleEntry } from '../rrhh/RRHHScheduleCalendar';
import { useIndividualCollaborators } from '../../utils/staffHelpers';
import { classifyTaskVisibility, filterVisibleTasksForUser } from '../../utils/taskVisibility';
import {
  canViewCalendarCustomEvent,
  canViewCalendarOrder,
  canViewCalendarVisit,
  matchesCalendarBranchFilter,
  resolveCalendarAccessScope,
} from '../../utils/calendarVisibility';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Globe,
  Lock,
  MapPin,
  Plus,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';

interface CRMCalendarTabProps {
  userSession: UserSession | null;
  sellersList: Seller[];
  assignedBranch: string;
  assignedSellerName: string;
  activeStaffUser: string;
  isManager: boolean;
  crmScope?: 'all' | 'branch_only' | 'own_only';
  isHeadquartersUser?: boolean;
  orders: CRMOrder[];
  visits: LeadVisit[];
  theme?: ThemeConfig;
  onNavigateTab?: (tab: 'overview' | 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers') => void;
  onOpenOrder?: (order: CRMOrder) => void;
}

type CalendarViewMode = 'month' | 'week' | 'agenda';
type CalendarCategoryKey = 'all' | 'due' | 'commercial' | 'work';

interface UnifiedCalendarEntry {
  uid: string;
  source: 'task' | 'visit' | 'order' | 'custom' | 'holiday';
  category: 'due' | 'commercial' | 'work' | 'holiday';
  eventType: CRMCalendarEventType;
  date: string; // YYYY-MM-DD
  time?: string;
  title: string;
  subtitle?: string;
  typeLabel: string;
  branch?: string;
  targetBranches?: string[];
  responsible?: string;
  isDueDate?: boolean;
  isCompleted?: boolean;
  isOverdue?: boolean;
  visibilityLabel?: string;
  rawCustomEvent?: CRMCalendarEvent;
  rawTask?: CRMTask;
  rawVisit?: LeadVisit;
  rawOrder?: CRMOrder;
  rawHoliday?: CalendarHolidayItem;
  linkedPromoTitle?: string;
  linkedPromoActive?: boolean;
  locationText?: string;
  locationUrl?: string;
}

const MONTH_NAMES_ES = [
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

const WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const WEEKDAYS_FULL = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

const toIsoDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const toIsoDateOnly = (raw?: string): string | null => {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10);
  const slashMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) return `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toIsoDate(parsed);
};

const addDaysIso = (dateStr: string, days: number): string => {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
};

const formatReadableDate = (dateStr: string, todayStr: string): string => {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  const base = `${WEEKDAYS_FULL[dt.getDay()]} ${dt.getDate()} de ${MONTH_NAMES_ES[dt.getMonth()].toLowerCase()}`;
  if (dateStr === todayStr) return `Hoy · ${base}`;
  if (dateStr === addDaysIso(todayStr, 1)) return `Mañana · ${base}`;
  if (dateStr === addDaysIso(todayStr, -1)) return `Ayer · ${base}`;
  return base;
};

const formatShortDate = (dateStr: string): string => {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return `${dt.getDate()} ${MONTH_NAMES_ES[dt.getMonth()].slice(0, 3).toLowerCase()}`;
};

const getMondayOfWeek = (d: Date): Date => {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = (day + 6) % 7;
  copy.setDate(copy.getDate() - diff);
  return copy;
};

const normalizeStr = (s?: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const CATEGORY_STYLES: Record<
  'due' | 'commercial' | 'work' | 'holiday',
  { dot: string; chip: string; labelText: string }
> = {
  due: {
    dot: 'bg-red-600',
    chip: 'bg-red-50 text-red-900 border-red-200 hover:bg-red-100',
    labelText: 'text-red-700',
  },
  commercial: {
    dot: 'bg-blue-600',
    chip: 'bg-blue-50 text-blue-900 border-blue-200 hover:bg-blue-100',
    labelText: 'text-blue-700',
  },
  work: {
    dot: 'bg-[#18231C]',
    chip: 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]',
    labelText: 'text-[#18231C]',
  },
  holiday: {
    dot: 'bg-amber-500',
    chip: 'bg-amber-50/80 text-amber-900 border-amber-200/80 hover:bg-amber-100',
    labelText: 'text-amber-800',
  },
};

export const CRMCalendarTab: React.FC<CRMCalendarTabProps> = ({
  userSession,
  sellersList,
  assignedBranch,
  assignedSellerName,
  activeStaffUser,
  isManager,
  crmScope = 'branch_only' as const,
  isHeadquartersUser = false,
  orders,
  visits,
  theme,
  onNavigateTab,
  onOpenOrder,
}) => {
  const st = theme?.siteTexts || theme?.screenTexts;
  const todayStr = useMemo(() => toIsoDate(new Date()), []);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });

  const [categoryFilter, setCategoryFilter] = useState<CalendarCategoryKey>('all');
  const [showHolidays, setShowHolidays] = useState<boolean>(true);
  const [showRRHHShifts, setShowRRHHShifts] = useState<boolean>(true);
  const [showCompleted, setShowCompleted] = useState<boolean>(false);
  const {
    branches: configuredBranches,
    branchNames: configuredBranchNames,
    resolveBranch: resolveConfiguredBranch,
  } = useConfiguredBranches();
  const {
    employees: allStaffEmployees,
    registeredUsers,
    staffAccounts,
  } = useIndividualCollaborators();

  const calendarScope = useMemo(
    () =>
      resolveCalendarAccessScope({
        userSession,
        assignedBranch,
        assignedSellerName,
        activeStaffUser,
        crmScope,
        isHeadquartersUser,
        employees: allStaffEmployees,
        registeredUsers,
        branches: configuredBranches,
        configuredBranchNames,
      }),
    [
      userSession,
      assignedBranch,
      assignedSellerName,
      activeStaffUser,
      crmScope,
      isHeadquartersUser,
      allStaffEmployees,
      registeredUsers,
      configuredBranches,
      configuredBranchNames,
    ]
  );

  const [branchFilter, setBranchFilter] = useState<string>(() => {
    if (!calendarScope.canViewAllBranches && calendarScope.lockedBranch) {
      return calendarScope.lockedBranch;
    }
    return 'todos';
  });
  const prevCanViewAllRef = React.useRef(calendarScope.canViewAllBranches);
  useEffect(() => {
    if (!calendarScope.canViewAllBranches) {
      prevCanViewAllRef.current = false;
      if (calendarScope.lockedBranch && branchFilter !== calendarScope.lockedBranch) {
        setBranchFilter(calendarScope.lockedBranch);
      }
    } else if (!prevCanViewAllRef.current) {
      prevCanViewAllRef.current = true;
      setBranchFilter('todos');
    }
  }, [calendarScope.canViewAllBranches, calendarScope.lockedBranch, branchFilter]);
  const [searchQuery, setSearchQuery] = useState('');

  // Data from Firestore
  const [tasks, setTasks] = useState<CRMTask[]>([]);
  const [customEvents, setCustomEvents] = useState<CRMCalendarEvent[]>([]);
  const [holidays, setHolidays] = useState<CalendarHolidayItem[]>(DEFAULT_ARGENTINA_MENDOZA_DATES);
  const [calendarConfig, setCalendarConfig] = useState<CalendarModuleConfig>(DEFAULT_CALENDAR_MODULE_CONFIG);
  const [rrhhLegajos, setRrhhLegajos] = useState<RRHHEmployeeRecord[]>([]);
  const [rrhhConfig, setRrhhConfig] = useState<RRHHModuleConfig>(DEFAULT_RRHH_CONFIG);

  // Floating Modals (NO permanent sidebar!)
  const [activeEventUid, setActiveEventUid] = useState<string | null>(null);
  const [activeDayModal, setActiveDayModal] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isUpdatingItem, setIsUpdatingItem] = useState(false);

  // Create / Edit Event Modal State
  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CRMCalendarEvent | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventDate, setEventDate] = useState(todayStr);
  const [eventTime, setEventTime] = useState('');
  const [eventType, setEventType] = useState<CRMCalendarEventType>('vencimiento');
  const [eventBranch, setEventBranch] = useState(
    () => resolveConfiguredBranch(assignedBranch || '', true) || configuredBranchNames[0] || 'Todas'
  );
  const [visibilityType, setVisibilityType] = useState<'all' | 'branch' | 'custom'>('all');
  const [visibleToUsers, setVisibleToUsers] = useState<string[]>([]);
  const [showCustomUsersPicker, setShowCustomUsersPicker] = useState(false);
  const [isSavingEvent, setIsSavingEvent] = useState(false);

  useEffect(() => {
    const unsubTasks = subscribeToCRMTasks((fetched) => {
      setTasks(Array.isArray(fetched) ? fetched.map(sanitizeObjectEncoding) : []);
    });
    const unsubEvents = subscribeToCRMCalendarEvents((fetched) => {
      setCustomEvents(Array.isArray(fetched) ? fetched.map(sanitizeObjectEncoding) : []);
    });
    const unsubCalCfg = subscribeToCalendarConfig((cfgData) => {
      if (Array.isArray(cfgData.holidays) && cfgData.holidays.length > 0) {
        setHolidays(cfgData.holidays);
      }
      if (cfgData.config) {
        setCalendarConfig({ ...DEFAULT_CALENDAR_MODULE_CONFIG, ...cfgData.config });
      }
    });
    const unsubRRHH = subscribeToRRHHLegajos((list) => {
      setRrhhLegajos(Array.isArray(list) ? list : []);
    });
    const unsubRRHHConfig = subscribeToRRHHConfig((cfg) => {
      setRrhhConfig(cfg);
    });
    return () => {
      unsubTasks();
      unsubEvents();
      unsubCalCfg();
      unsubRRHH();
      unsubRRHHConfig();
    };
  }, []);

  const teamMembers = useMemo(() => {
    const map = new Map<string, { name: string; email?: string; branch?: string }>();
    (sellersList || []).forEach((s) => {
      if (s?.name) {
        map.set(normalizeStr(s.name), {
          name: fixUtf8Encoding(s.name),
          email: (s as any).email,
          branch: s.branch,
        });
      }
    });
    try {
      const localEmps: any[] = JSON.parse(localStorage.getItem('pampero_employees') || '[]');
      localEmps.forEach((emp) => {
        const nm = emp.sellerName || emp.name || emp.email?.split('@')[0];
        if (nm) {
          const key = normalizeStr(nm);
          const existing = map.get(key);
          map.set(key, {
            name: fixUtf8Encoding(nm),
            email: emp.email || existing?.email,
            branch: emp.branch || existing?.branch,
          });
        }
      });
    } catch {}
    return Array.from(map.values());
  }, [sellersList]);

  const currentUserIdentifiers = useMemo(() => {
    const ids = new Set<string>();
    if (userSession?.email) ids.add(normalizeStr(userSession.email));
    if (activeStaffUser) ids.add(normalizeStr(activeStaffUser));
    if (assignedSellerName) ids.add(normalizeStr(assignedSellerName));
    if (userSession?.clientData?.fullName) ids.add(normalizeStr(userSession.clientData.fullName));
    return ids;
  }, [userSession, activeStaffUser, assignedSellerName]);

  const canSeeCustomEvent = (ev: CRMCalendarEvent): boolean =>
    canViewCalendarCustomEvent(ev, calendarScope);

  // Consolidate all real, actionable operational entries + optional holidays
  const allEntries: UnifiedCalendarEntry[] = useMemo(() => {
    const list: UnifiedCalendarEntry[] = [];
    const viewedYear = anchorDate.getFullYear();
    const viewedMonth = anchorDate.getMonth();
    const daysInViewedMonth = new Date(viewedYear, viewedMonth + 1, 0).getDate();

    // 1. Tareas (con regla estricta de privacidad por rol, sucursal y Casa Central)
    const visibleTasks = filterVisibleTasksForUser(tasks, {
      userSession,
      assignedBranch,
      assignedSellerName: assignedSellerName || activeStaffUser,
      crmScope: crmScope as 'all' | 'branch_only' | 'own_only',
      employees: allStaffEmployees,
      registeredUsers,
      staffAccounts,
      branches: configuredBranches,
      configuredBranchNames,
    });

    visibleTasks.forEach((task) => {
      const taskClass = classifyTaskVisibility(task, {
        employees: allStaffEmployees,
        registeredUsers,
        staffAccounts,
        branches: configuredBranches,
        configuredBranchNames,
      });
      const effectiveTaskBranch =
        taskClass.tier === 'personal_individual' && taskClass.branchTargets.length > 0
          ? taskClass.branchTargets[0]
          : task.branch;
      const effectiveTargetBranches =
        taskClass.branchTargets.length > 0 ? taskClass.branchTargets : task.targetBranches;

      const respDisplay =
        Array.isArray(task.assignedToList) && task.assignedToList.length > 0
          ? task.assignedToList.join(', ')
          : task.assignedTo;

      const due = toIsoDateOnly(task.dueDate);
      const isDone =
        task.columnId === 'completado' ||
        task.columnId === 'completada' ||
        Number(task.progressPercent || 0) >= 100;

      if (due) {
        const taskOverdue = !isDone && due < todayStr;
        list.push({
          uid: `task-due-${task.id}`,
          source: 'task',
          category: isDone ? 'work' : taskOverdue || task.importance === 'alta' ? 'due' : 'work',
          eventType: 'vencimiento',
          date: due,
          time: task.dueTime,
          title: fixUtf8Encoding(task.title),
          subtitle: task.description ? fixUtf8Encoding(task.description) : undefined,
          typeLabel: isDone ? 'Tarea completada' : taskOverdue ? 'Tarea vencida' : 'Vencimiento de tarea',
          branch: effectiveTaskBranch,
          targetBranches: effectiveTargetBranches,
          responsible: fixUtf8Encoding(respDisplay),
          isDueDate: true,
          isCompleted: isDone,
          isOverdue: taskOverdue,
          rawTask: task,
        });
      }

      const act = toIsoDateOnly(task.activationDate);
      if (act && act !== due && task.scheduleType === 'specific_date') {
        list.push({
          uid: `task-act-${task.id}-${act}`,
          source: 'task',
          category: 'work',
          eventType: 'tarea',
          date: act,
          title: fixUtf8Encoding(task.title),
          subtitle: task.description ? fixUtf8Encoding(task.description) : undefined,
          typeLabel: 'Inicio de tarea programada',
          branch: effectiveTaskBranch,
          targetBranches: effectiveTargetBranches,
          responsible: fixUtf8Encoding(respDisplay),
          isCompleted: isDone,
          rawTask: task,
        });
      }

      // Weekly recurring tasks: only show from today onward in viewed month to avoid past clutter
      if (
        task.scheduleType === 'weekdays' &&
        Array.isArray(task.recurrenceWeekdays) &&
        task.recurrenceWeekdays.length > 0 &&
        !isDone
      ) {
        for (let dNum = 1; dNum <= daysInViewedMonth; dNum++) {
          const dt = new Date(viewedYear, viewedMonth, dNum);
          if (task.recurrenceWeekdays.includes(dt.getDay())) {
            const iso = toIsoDate(dt);
            if (iso >= todayStr && iso !== due) {
              list.push({
                uid: `task-wd-${task.id}-${iso}`,
                source: 'task',
                category: 'work',
                eventType: 'tarea',
                date: iso,
                time: task.dueTime,
                title: fixUtf8Encoding(task.title),
                subtitle: task.description ? fixUtf8Encoding(task.description) : undefined,
                typeLabel: 'Tarea semanal',
                branch: effectiveTaskBranch,
                targetBranches: effectiveTargetBranches,
                responsible: fixUtf8Encoding(respDisplay),
                rawTask: task,
              });
            }
          }
        }
      }
    });

    // 2. Visitas Comerciales (solo fecha de visita y próximo paso real)
    (visits || []).forEach((visit) => {
      if (!canViewCalendarVisit(visit, calendarScope)) return;

      const nextDate = toIsoDateOnly(visit.nextStepDate);
      const visitDate = toIsoDateOnly(visit.date);
      const isClosed = visit.status === 'cerrada' || Boolean(visit.archivedToHistory);

      if (nextDate) {
        const nextIsOverdue = nextDate < todayStr && !isClosed;
        list.push({
          uid: `visit-next-${visit.id}-${nextDate}`,
          source: 'visit',
          category: nextIsOverdue ? 'due' : 'commercial',
          eventType: 'visita',
          date: nextDate,
          title: fixUtf8Encoding(visit.companyName),
          subtitle: fixUtf8Encoding(visit.nextStep || visit.objective || 'Próximo paso comercial'),
          typeLabel: nextIsOverdue ? 'Próximo paso vencido' : 'Próximo paso visita',
          branch: visit.branch,
          responsible: fixUtf8Encoding(visit.seller || 'Sin asignar'),
          isDueDate: true,
          isCompleted: isClosed,
          isOverdue: nextIsOverdue,
          rawVisit: visit,
          locationText: visit.companyLocation,
          locationUrl: visit.locationUrl,
        });
      }

      if (visitDate && visitDate !== nextDate) {
        list.push({
          uid: `visit-main-${visit.id}-${visitDate}`,
          source: 'visit',
          category: 'commercial',
          eventType: 'visita',
          date: visitDate,
          title: fixUtf8Encoding(visit.companyName),
          subtitle: fixUtf8Encoding(visit.objective || 'Visita comercial'),
          typeLabel: 'Visita comercial',
          branch: visit.branch,
          responsible: fixUtf8Encoding(visit.seller || 'Sin asignar'),
          isCompleted: isClosed,
          rawVisit: visit,
          locationText: visit.companyLocation,
          locationUrl: visit.locationUrl,
        });
      }
    });

    // 3. Seguimiento Empresas (solo entregas estimadas reales, sin ruido de fecha de alta)
    (orders || []).forEach((order) => {
      if (order.status === 'entregado' || order.status === 'cancelado') return;
      if (!canViewCalendarOrder(order, calendarScope)) return;

      const estDeliveryIso = toIsoDateOnly((order as any).estimatedDeliveryDate);
      if (!estDeliveryIso) return; // Don't spam calendar with creation dates when no delivery date exists

      const isDelayed = estDeliveryIso < todayStr;
      list.push({
        uid: `order-${order.id}`,
        source: 'order',
        category: isDelayed ? 'due' : 'commercial',
        eventType: 'seguimiento',
        date: estDeliveryIso,
        title: `${fixUtf8Encoding(order.clientName)}${order.trackingCode ? ` · ${order.trackingCode}` : ''}`,
        subtitle: `${order.totalUnits || 0} prendas · Estado: ${fixUtf8Encoding(order.columnId || order.status)}`,
        typeLabel: isDelayed ? 'Entrega demorada' : 'Entrega estimada',
        branch: order.branch,
        responsible: fixUtf8Encoding(order.seller || 'Sin asignar'),
        isDueDate: true,
        isOverdue: isDelayed,
        rawOrder: order,
        locationText: order.companyLocation,
        locationUrl: order.locationUrl,
      });
    });

    // 4. Eventos y Recordatorios (incluye vencimientos de facturas sincronizados)
    customEvents.forEach((ev) => {
      if (!canSeeCustomEvent(ev)) return;
      const dateIso = toIsoDateOnly(ev.date);
      if (!dateIso) return;

      const isInvoiceDue = ev.id.startsWith('REM-INV-');
      const isCommercialEvent =
        ev.id.startsWith('REM-VIS-') ||
        ev.id.startsWith('REM-ORD-') ||
        ev.eventType === 'seguimiento' ||
        ev.eventType === 'visita';
      const isDue = ev.eventType === 'vencimiento' || isInvoiceDue;
      const isOverdueCustom = !ev.completed && dateIso < todayStr && isDue;

      const visibilityLabel =
        ev.visibilityType === 'all'
          ? 'Todo el equipo'
          : ev.visibilityType === 'branch'
          ? `Solo ${ev.branch || 'local'}`
          : ev.visibleToUsers && ev.visibleToUsers.length > 0
          ? `Privado (${ev.visibleToUsers.length})`
          : 'Solo yo';

      const typeLabel = isInvoiceDue
        ? isOverdueCustom
          ? 'Factura vencida'
          : 'Vencimiento de factura'
        : isDue
        ? isOverdueCustom
          ? 'Vencimiento atrasado'
          : 'Vencimiento'
        : ev.eventType === 'reunion'
        ? 'Reunión'
        : isCommercialEvent
        ? 'Seguimiento comercial'
        : 'Recordatorio';

      list.push({
        uid: `custom-${ev.id}`,
        source: 'custom',
        category: ev.completed
          ? 'work'
          : isDue || isOverdueCustom
          ? 'due'
          : isCommercialEvent
          ? 'commercial'
          : 'work',
        eventType: ev.eventType,
        date: dateIso,
        time: ev.time,
        title: fixUtf8Encoding(ev.title),
        subtitle: ev.description ? fixUtf8Encoding(ev.description) : undefined,
        typeLabel,
        branch: ev.branch,
        responsible: fixUtf8Encoding(ev.createdBy),
        isDueDate: isDue,
        isCompleted: Boolean(ev.completed),
        isOverdue: isOverdueCustom,
        visibilityLabel,
        rawCustomEvent: ev,
      });
    });

    // 5. Feriados (solo para los años que toca la vista actual)
    const candidateYears = Array.from(new Set([viewedYear - 1, viewedYear, viewedYear + 1]));
    let promosCache: Promotion[] = [];
    try {
      const pRaw = localStorage.getItem('pampero_catalog_promotions');
      if (pRaw) {
        const parsedP = JSON.parse(pRaw);
        if (Array.isArray(parsedP)) promosCache = parsedP;
      }
    } catch {}

    holidays.forEach((h) => {
      if (!h.active) return;
      if (h.scope === 'argentina' && !calendarConfig.showArgentinaHolidays) return;
      if (h.scope === 'mendoza' && !calendarConfig.showMendozaHolidays) return;
      if ((h.scope === 'ciudad' || h.scope === 'maipu' || h.scope === 'lujan') && !calendarConfig.showLocalHolidays) {
        return;
      }
      if (h.scope === 'comercial' && !calendarConfig.showCommercialDates) return;

      const meta = getScopeBadgeMeta(h.scope);
      const linkedPromo = promosCache.find((p) => p.id === h.linkedPromotionId || p.linkedHolidayId === h.id);

      candidateYears.forEach((yr) => {
        const resolvedDate = resolveHolidayDateForYear(h, yr);
        if (!resolvedDate) return;
        list.push({
          uid: `holiday-${h.id}-${resolvedDate}`,
          source: 'holiday',
          category: 'holiday',
          eventType: 'otro',
          date: resolvedDate,
          title: fixUtf8Encoding(h.title),
          subtitle: h.description ? fixUtf8Encoding(h.description) : undefined,
          typeLabel: meta.label,
          branch:
            h.scope === 'ciudad'
              ? 'Ciudad'
              : h.scope === 'maipu'
              ? 'Maipú'
              : h.scope === 'lujan'
              ? 'Luján'
              : h.scope === 'mendoza'
              ? 'Mendoza'
              : 'Nacional',
          rawHoliday: h,
          linkedPromoTitle: linkedPromo ? fixUtf8Encoding(linkedPromo.title) : undefined,
          linkedPromoActive: linkedPromo?.active,
        });
      });
    });

    return list;
  }, [
    tasks,
    visits,
    orders,
    customEvents,
    holidays,
    calendarConfig,
    anchorDate,
    userSession,
    crmScope,
    assignedBranch,
    assignedSellerName,
    activeStaffUser,
    allStaffEmployees,
    registeredUsers,
    staffAccounts,
    configuredBranches,
    configuredBranchNames,
    todayStr,
    calendarScope,
  ]);

  // Base branch + search + completed filter (used for counts & views)
  const baseFiltered = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allEntries.filter((item) => {
      if (!showCompleted && item.isCompleted) return false;
      if (!matchesCalendarBranchFilter(item, branchFilter, calendarScope)) {
        return false;
      }
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.subtitle || '').toLowerCase().includes(q) &&
        !(item.responsible || '').toLowerCase().includes(q) &&
        !(item.branch || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allEntries, showCompleted, branchFilter, calendarScope, searchQuery]);

  // Compute visible date range for accurate counts (no 3-year holiday inflation!)
  const visibleDateRange = useMemo(() => {
    if (viewMode === 'week') {
      const mon = getMondayOfWeek(anchorDate);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      return { start: toIsoDate(mon), end: toIsoDate(sun) };
    }
    if (viewMode === 'agenda') {
      return { start: '0000-01-01', end: addDaysIso(todayStr, 14) };
    }
    const y = anchorDate.getFullYear();
    const m = anchorDate.getMonth();
    return {
      start: toIsoDate(new Date(y, m, 1)),
      end: toIsoDate(new Date(y, m + 1, 0)),
    };
  }, [viewMode, anchorDate, todayStr]);

  // Operational entries in visible period (excluding holidays from main counters)
  const visibleOperationalCounts = useMemo(() => {
    let all = 0;
    let due = 0;
    let commercial = 0;
    let work = 0;
    let overdueTotal = 0;

    baseFiltered.forEach((item) => {
      if (item.source === 'holiday') return;
      if (item.isOverdue && !item.isCompleted) overdueTotal += 1;
      if (item.date >= visibleDateRange.start && item.date <= visibleDateRange.end) {
        all += 1;
        if (item.category === 'due') due += 1;
        else if (item.category === 'commercial') commercial += 1;
        else work += 1;
      }
    });

    return { all, due, commercial, work, overdueTotal };
  }, [baseFiltered, visibleDateRange]);

  const filteredEntries = useMemo(() => {
    return baseFiltered.filter((item) => {
      if (item.source === 'holiday') return showHolidays;
      if (categoryFilter === 'all') return true;
      return item.category === categoryFilter;
    });
  }, [baseFiltered, categoryFilter, showHolidays]);

  // Group by date: operational events separate from holidays so holidays never crowd real work
  const byDate = useMemo(() => {
    const ops = new Map<string, UnifiedCalendarEntry[]>();
    const hols = new Map<string, UnifiedCalendarEntry[]>();
    filteredEntries.forEach((entry) => {
      const target = entry.source === 'holiday' ? hols : ops;
      const arr = target.get(entry.date) || [];
      arr.push(entry);
      target.set(entry.date, arr);
    });
    ops.forEach((arr) =>
      arr.sort((a, b) => {
        if (Boolean(a.isOverdue) !== Boolean(b.isOverdue)) return a.isOverdue ? -1 : 1;
        return (a.time || '99:99').localeCompare(b.time || '99:99');
      })
    );
    return { ops, hols };
  }, [filteredEntries]);

  // Month grid cells
  const monthCells = useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const totalDays = lastDay.getDate();

    const cells: Array<{ dateStr: string; dayNum: number; inCurrentMonth: boolean }> = [];
    const prevLast = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevLast - i);
      cells.push({ dateStr: toIsoDate(d), dayNum: d.getDate(), inCurrentMonth: false });
    }
    for (let day = 1; day <= totalDays; day++) {
      cells.push({
        dateStr: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        dayNum: day,
        inCurrentMonth: true,
      });
    }
    let nextDay = 1;
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month + 1, nextDay++);
      cells.push({ dateStr: toIsoDate(d), dayNum: d.getDate(), inCurrentMonth: false });
    }
    return cells;
  }, [anchorDate]);

  // Week grid days (Lun - Dom)
  const weekDays = useMemo(() => {
    const mon = getMondayOfWeek(anchorDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      return {
        dateStr: toIsoDate(d),
        dayNum: d.getDate(),
        weekdayLabel: WEEKDAYS_SHORT[i],
        monthShort: MONTH_NAMES_ES[d.getMonth()].slice(0, 3),
      };
    });
  }, [anchorDate]);

  // Plantel RRHH canónico (sincronizado con Sucursales Mendoza y Legajos RRHH)
  const rrhhRoster = useMemo(
    () => buildCanonicalRRHHRoster(rrhhLegajos, allStaffEmployees, configuredBranches),
    [rrhhLegajos, allStaffEmployees, configuredBranches]
  );

  // Turnos RRHH resueltos únicamente para las fechas visibles del mes/semana/modal actual
  const rrhhByDate = useMemo(() => {
    type RRHHDayShiftItem = {
      id: string;
      fullName: string;
      shortName: string;
      branch: string;
      branchLabel: string;
      color: string;
      timeRange: string;
      hoursLabel: string;
      isOffDay: boolean;
      isHalfDayOff: boolean;
      isVacation: boolean;
      francoBadge: string | null;
      source: 'vacation' | 'override' | 'period' | 'weekly' | 'default' | 'unscheduled';
    };

    const map = new Map<string, RRHHDayShiftItem[]>();
    if (!showRRHHShifts || rrhhRoster.length === 0) return map;

    const visibleDateSet = new Set<string>();
    monthCells.forEach((c) => visibleDateSet.add(c.dateStr));
    weekDays.forEach((d) => visibleDateSet.add(d.dateStr));
    if (activeDayModal) visibleDateSet.add(activeDayModal);
    visibleDateSet.add(todayStr);

    const activeBranchFilter = !calendarScope.canViewAllBranches
      ? calendarScope.lockedBranch || ''
      : branchFilter !== 'todos'
        ? branchFilter
        : '';
    const q = searchQuery.toLowerCase().trim();

    visibleDateSet.forEach((dateStr) => {
      const dt = new Date(`${dateStr}T12:00:00`);
      const dayIdx = Number.isNaN(dt.getTime()) ? 1 : dt.getDay();
      const dayKey = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][dayIdx] || 'Lun';
      const items: RRHHDayShiftItem[] = [];

      rrhhRoster.forEach((rec) => {
        const resolved = resolveDayScheduleEntry(rec, dateStr, configuredBranches);
        if (resolved.source === 'unscheduled') return;
        const isVacation = resolved.source === 'vacation';
        const isOffDay = Boolean(resolved.entry.isOffDay || resolved.entry.branch === 'Franco');
        const isHalfDayOff = Boolean(resolved.entry.isHalfDayOff && !isOffDay);

        // Omitir domingos no laborables salvo excepción explícita o vacaciones
        if (dayIdx === 0 && isOffDay && !isVacation && resolved.source !== 'override') {
          return;
        }

        const effectiveBranch = isVacation
          ? rec.assignedBranch || 'Vacaciones'
          : isOffDay
            ? rec.assignedBranch || 'Franco'
            : resolved.entry.branch || rec.assignedBranch || 'Rotativo';

        if (activeBranchFilter) {
          if (
            !branchMatches(effectiveBranch, activeBranchFilter) &&
            !branchMatches(rec.assignedBranch || '', activeBranchFilter)
          ) {
            return;
          }
        }

        const bObj = !isOffDay && !isVacation
          ? findConfiguredBranch(resolved.entry.branch, configuredBranches)
          : undefined;
        const timeRange =
          isVacation || isOffDay
            ? ''
            : formatScheduleEntryTimeRange(resolved.entry, bObj, dayKey);
        const mins =
          isVacation || isOffDay
            ? 0
            : calcScheduleEntryMinutes(resolved.entry, bObj, rec.dailyHours, dayKey);
        const francoBadge = isVacation
          ? 'Vacaciones'
          : formatFrancoBadgeLabel(resolved.entry, rec);
        const displayBranch = isVacation
          ? 'Vacaciones'
          : isOffDay
            ? 'Franco'
            : resolved.entry.branch || rec.assignedBranch || 'Rotativo';

        if (q) {
          const hay = `${rec.fullName} ${displayBranch} ${timeRange} ${francoBadge || ''}`.toLowerCase();
          if (!hay.includes(q)) return;
        }

        items.push({
          id: `${rec.id}-${dateStr}`,
          fullName: rec.fullName,
          shortName: formatCalendarShortName(rec, rrhhRoster),
          branch: displayBranch,
          branchLabel:
            isVacation || isOffDay ? displayBranch : formatCompactBranchLabel(displayBranch),
          color: isVacation
            ? '#059669'
            : getBranchColor(displayBranch, rrhhConfig.branchColors, configuredBranches),
          timeRange,
          hoursLabel: mins > 0 ? formatHoursLabel(mins) : '',
          isOffDay,
          isHalfDayOff,
          isVacation,
          francoBadge,
          source: resolved.source,
        });
      });

      if (items.length > 0) {
        items.sort((a, b) => {
          if (a.isOffDay !== b.isOffDay) return a.isOffDay ? 1 : -1;
          if (a.isVacation !== b.isVacation) return a.isVacation ? 1 : -1;
          return a.branchLabel.localeCompare(b.branchLabel, 'es') || a.fullName.localeCompare(b.fullName, 'es');
        });
        map.set(dateStr, items);
      }
    });

    return map;
  }, [
    showRRHHShifts,
    rrhhRoster,
    monthCells,
    weekDays,
    activeDayModal,
    todayStr,
    calendarScope,
    branchFilter,
    searchQuery,
    configuredBranches,
    rrhhConfig.branchColors,
  ]);

  // Agenda buckets (Overdue, Today, Next 14 days)
  const agendaBuckets = useMemo(() => {
    const endWindow = addDaysIso(todayStr, 14);
    const overdue: UnifiedCalendarEntry[] = [];
    const today: UnifiedCalendarEntry[] = [];
    const upcoming: UnifiedCalendarEntry[] = [];

    filteredEntries.forEach((item) => {
      if (item.source === 'holiday') {
        if (item.date === todayStr) today.push(item);
        else if (item.date > todayStr && item.date <= endWindow) upcoming.push(item);
        return;
      }
      if (item.date < todayStr && !item.isCompleted && (item.isDueDate || item.isOverdue)) {
        overdue.push(item);
      } else if (item.date === todayStr) {
        today.push(item);
      } else if (item.date > todayStr && item.date <= endWindow) {
        upcoming.push(item);
      }
    });

    const sortByDateTime = (a: UnifiedCalendarEntry, b: UnifiedCalendarEntry) =>
      a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99');

    overdue.sort(sortByDateTime);
    today.sort(sortByDateTime);
    upcoming.sort(sortByDateTime);

    return { overdue, today, upcoming };
  }, [filteredEntries, todayStr]);

  const activeEvent = useMemo(
    () => (activeEventUid ? allEntries.find((e) => e.uid === activeEventUid) || null : null),
    [activeEventUid, allEntries]
  );

  const canCreateCustomEvents =
    userSession?.role === 'admin' || isManager || calendarConfig.allowStaffCreateEvents !== false;

  // Navigation handlers
  const handlePrev = () => {
    if (viewMode === 'week') {
      setAnchorDate((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7));
    } else {
      setAnchorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
    }
  };

  const handleNext = () => {
    if (viewMode === 'week') {
      setAnchorDate((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7));
    } else {
      setAnchorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
    }
  };

  const handleToday = () => {
    const now = new Date();
    setAnchorDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  };

  const periodHeading = useMemo(() => {
    if (viewMode === 'week') {
      const first = weekDays[0];
      const last = weekDays[6];
      return `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort} ${anchorDate.getFullYear()}`;
    }
    return `${MONTH_NAMES_ES[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;
  }, [viewMode, weekDays, anchorDate]);

  // Create / Edit event modal handlers
  const openCreateModal = (prefillDate?: string) => {
    if (!canCreateCustomEvents) return;
    setEditingEvent(null);
    setEventTitle('');
    setEventDescription('');
    setEventDate(prefillDate || todayStr);
    setEventTime('');
    setEventType('vencimiento');
    setEventBranch(
      !calendarScope.canViewAllBranches && calendarScope.lockedBranch
        ? calendarScope.lockedBranch
        : resolveConfiguredBranch(assignedBranch || '', true) || configuredBranchNames[0] || 'Todas'
    );
    setVisibilityType(
      !calendarScope.canViewAllBranches
        ? 'branch'
        : calendarConfig.defaultVisibilityType || 'all'
    );
    setVisibleToUsers([]);
    setShowCustomUsersPicker(false);
    setShowEventModal(true);
  };

  const openEditModal = (ev: CRMCalendarEvent) => {
    setActiveEventUid(null);
    setEditingEvent(ev);
    setEventTitle(fixUtf8Encoding(ev.title));
    setEventDescription(fixUtf8Encoding(ev.description || ''));
    setEventDate(toIsoDateOnly(ev.date) || todayStr);
    setEventTime(ev.time || '');
    setEventType(ev.eventType || 'otro');
    setEventBranch(
      !calendarScope.canViewAllBranches && calendarScope.lockedBranch
        ? calendarScope.lockedBranch
        : ev.branch || 'Todas'
    );
    setVisibilityType(ev.visibilityType || 'all');
    setVisibleToUsers(Array.isArray(ev.visibleToUsers) ? ev.visibleToUsers : []);
    setShowCustomUsersPicker(ev.visibilityType === 'custom' && (ev.visibleToUsers?.length || 0) > 0);
    setShowEventModal(true);
  };

  const handleSaveCustomEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim() || !eventDate) return;
    setIsSavingEvent(true);
    try {
      const creatorName = assignedSellerName || activeStaffUser || userSession?.email || 'Personal Pampero';
      const nowIso = new Date().toISOString();
      const safeBranch =
        !calendarScope.canViewAllBranches && calendarScope.lockedBranch
          ? calendarScope.lockedBranch
          : eventBranch;
      const safeVisibilityType =
        !calendarScope.canViewAllBranches && visibilityType === 'all'
          ? 'branch'
          : visibilityType;
      const payload: CRMCalendarEvent = sanitizeObjectEncoding({
        id: editingEvent ? editingEvent.id : `EVT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: eventTitle.trim(),
        description: eventDescription.trim() || undefined,
        date: eventDate,
        time: eventTime.trim() || undefined,
        eventType,
        branch: safeBranch,
        visibilityType: safeVisibilityType,
        visibleToUsers: safeVisibilityType === 'custom' ? visibleToUsers : [],
        createdBy: editingEvent ? editingEvent.createdBy : creatorName,
        createdByEmail: editingEvent ? editingEvent.createdByEmail : userSession?.email || '',
        completed: editingEvent ? Boolean(editingEvent.completed) : false,
        createdAt: editingEvent ? editingEvent.createdAt : nowIso,
        updatedAt: nowIso,
      });
      await saveCRMCalendarEvent(payload);
      setShowEventModal(false);
      setEditingEvent(null);
    } finally {
      setIsSavingEvent(false);
    }
  };

  const handleToggleItemDone = async (item: UnifiedCalendarEntry) => {
    setIsUpdatingItem(true);
    try {
      if (item.source === 'custom' && item.rawCustomEvent) {
        await saveCRMCalendarEvent({
          ...item.rawCustomEvent,
          completed: !item.rawCustomEvent.completed,
          updatedAt: new Date().toISOString(),
        });
      } else if (item.source === 'task' && item.rawTask) {
        const nextDone = !item.isCompleted;
        await saveCRMTask({
          ...item.rawTask,
          columnId: nextDone ? 'completada' : 'pendiente',
          progressPercent: nextDone ? 100 : 0,
          updatedAt: new Date().toISOString(),
        });
      }
    } finally {
      setIsUpdatingItem(false);
    }
  };

  const handleRescheduleCustomEvent = async (ev: CRMCalendarEvent, nextDate: string) => {
    if (!nextDate) return;
    setIsUpdatingItem(true);
    try {
      await saveCRMCalendarEvent({
        ...ev,
        date: nextDate,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setIsUpdatingItem(false);
    }
  };

  const handleDeleteCustomEventConfirmed = async (ev: CRMCalendarEvent) => {
    setIsUpdatingItem(true);
    try {
      await deleteCRMCalendarEvent(ev.id);
      setConfirmDeleteId(null);
      setActiveEventUid(null);
    } finally {
      setIsUpdatingItem(false);
    }
  };

  const canModifyCustomEvent = (ev?: CRMCalendarEvent): boolean => {
    if (!ev) return false;
    return (
      userSession?.role === 'admin' ||
      isManager ||
      currentUserIdentifiers.has(normalizeStr(ev.createdBy)) ||
      currentUserIdentifiers.has(normalizeStr(ev.createdByEmail))
    );
  };

  const toggleVisibleUser = (name: string) => {
    setVisibleToUsers((prev) => (prev.includes(name) ? prev.filter((u) => u !== name) : [...prev, name]));
  };

  const renderAgendaRow = (item: UnifiedCalendarEntry) => {
    const style = CATEGORY_STYLES[item.category];
    const canQuickComplete =
      (item.source === 'custom' && Boolean(item.rawCustomEvent)) ||
      (item.source === 'task' && Boolean(item.rawTask));

    return (
      <div
        key={item.uid}
        className="flex items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-[#FAF8F5] transition-colors border-b border-[#ECE5DC] last:border-b-0"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {canQuickComplete ? (
            <button
              type="button"
              onClick={() => handleToggleItemDone(item)}
              disabled={isUpdatingItem}
              title={item.isCompleted ? 'Marcar pendiente' : 'Marcar completado'}
              className={`w-5 h-5 rounded-xs border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                item.isCompleted
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-[#C8BFB3] hover:border-[#18231C] text-transparent'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ml-1.5 mr-1 ${style.dot}`} />
          )}

          <button
            type="button"
            onClick={() => {
              setConfirmDeleteId(null);
              setActiveEventUid(item.uid);
            }}
            className="text-left min-w-0 flex-1 cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`text-sm font-semibold text-[#18231C] truncate ${
                  item.isCompleted ? 'line-through opacity-60' : ''
                }`}
              >
                {item.title}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#6F6860] mt-0.5 flex-wrap">
              <span className={`font-semibold ${style.labelText}`}>{item.typeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatShortDate(item.date)}</span>
              {item.time && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.time} hs</span>
                </>
              )}
              {item.branch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{fixUtf8Encoding(item.branch)}</span>
                </>
              )}
              {item.responsible && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{item.responsible}</span>
                </>
              )}
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setConfirmDeleteId(null);
            setActiveEventUid(item.uid);
          }}
          className="px-2.5 py-1.5 text-xs font-semibold text-[#5C534A] hover:text-[#18231C] hover:bg-[#ECE5DC] rounded-xs transition-colors shrink-0 cursor-pointer whitespace-nowrap"
        >
          Ver detalle
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col space-y-3">
      {/* Top Bar: Navigation + View Switcher + Primary Action */}
      <div className="bg-white px-4 py-3 rounded-xs border border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
        {/* Left: Period Controls */}
        <div className="flex items-center gap-2">
          {viewMode !== 'agenda' ? (
            <>
              <div className="flex items-center border border-[#DCD4C9] rounded-xs overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={handlePrev}
                  className="p-2 hover:bg-[#FAF8F5] text-[#18231C] cursor-pointer"
                  title="Anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleToday}
                  className="px-3 py-1.5 text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] border-x border-[#DCD4C9] cursor-pointer whitespace-nowrap"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="p-2 hover:bg-[#FAF8F5] text-[#18231C] cursor-pointer"
                  title="Siguiente"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div className="ml-1">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#18231C] whitespace-nowrap leading-tight">
                  {st?.crmCalendarTitle ? `${st.crmCalendarTitle} · ${periodHeading}` : periodHeading}
                </h3>
                {st?.crmCalendarSubtitle && (
                  <p className="text-[11px] text-[#6F6860] leading-tight">{st.crmCalendarSubtitle}</p>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#B9522F]" />
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-[#18231C] leading-tight">
                  {st?.crmCalendarTitle || 'Pendientes y próximos 14 días'}
                </h3>
                {st?.crmCalendarSubtitle && (
                  <p className="text-[11px] text-[#6F6860] leading-tight">{st.crmCalendarSubtitle}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Center: View Mode Segmented Switcher */}
        <div className="flex items-center p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
          {(
            [
              { key: 'month', label: 'Mes' },
              { key: 'week', label: 'Semana' },
              {
                key: 'agenda',
                label:
                  visibleOperationalCounts.overdueTotal > 0
                    ? `Pendientes (${visibleOperationalCounts.overdueTotal})`
                    : 'Pendientes',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setViewMode(tab.key)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === tab.key
                  ? 'bg-[#18231C] text-white'
                  : 'text-[#5C534A] hover:text-[#18231C]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Right: Single Primary Action */}
        {canCreateCustomEvents && (
          <button
            type="button"
            onClick={() => openCreateModal(todayStr)}
            style={{
              backgroundColor: theme?.crmButtonBg || '#18231C',
              color: theme?.crmButtonTextColor || '#FDB813',
            }}
            className="px-4 py-2 hover:brightness-110 text-xs font-bold rounded-xs transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{st?.crmNewEventBtnText || 'Nuevo recordatorio'}</span>
          </button>
        )}
      </div>

      {/* Compact Filter Bar (4 clean categories + Branch + Search + 2 quiet toggles) */}
      <div className="bg-white px-4 py-2.5 rounded-xs border border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', label: 'Todos', count: visibleOperationalCounts.all, dot: 'bg-[#18231C]' },
              { key: 'due', label: 'Vencimientos', count: visibleOperationalCounts.due, dot: 'bg-red-600' },
              { key: 'commercial', label: 'Comercial', count: visibleOperationalCounts.commercial, dot: 'bg-blue-600' },
              { key: 'work', label: 'Tareas y avisos', count: visibleOperationalCounts.work, dot: 'bg-[#6F6860]' },
            ] as const
          ).map((cat) => {
            const active = categoryFilter === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xs border transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  active
                    ? 'bg-[#18231C] text-white border-[#18231C]'
                    : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${active ? 'bg-[#FDB813]' : cat.dot}`} />
                <span>{cat.label}</span>
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-white/80' : 'text-[#8C827A]'}`}>
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowRRHHShifts((v) => !v)}
            data-testid="crm-calendar-toggle-rrhh"
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-xs border transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              showRRHHShifts
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{showRRHHShifts ? 'Turnos RRHH visibles' : 'Mostrar turnos RRHH'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHolidays((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-xs border transition-colors cursor-pointer whitespace-nowrap ${
              showHolidays
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            {showHolidays ? 'Feriados visibles' : 'Mostrar feriados'}
          </button>

          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-xs border transition-colors cursor-pointer whitespace-nowrap ${
              showCompleted
                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            {showCompleted ? 'Incluyendo hechos' : 'Ver hechos'}
          </button>

          {calendarScope.canViewAllBranches ? (
            <select
              aria-label="Filtrar calendario por local"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-semibold bg-white text-[#18231C] cursor-pointer"
            >
              <option value="todos">Todos los locales</option>
              {calendarScope.allowedBranchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          ) : (
            <span
              data-testid="calendar-locked-branch-badge"
              className="inline-flex items-center gap-1.5 text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 font-bold bg-[#FAF8F5] text-[#18231C] whitespace-nowrap"
              title="Tu cuenta visualiza únicamente el calendario de tu local asignado"
            >
              <Building2 className="w-3.5 h-3.5 text-[#6F6860] shrink-0" />
              <span>Local: {calendarScope.lockedBranch || assignedBranch || 'Tu local'}</span>
            </span>
          )}

          <div className="relative w-44 sm:w-52">
            <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
            />
          </div>
        </div>
      </div>

      {/* === VIEW 1: FULL-WIDTH MONTH GRID === */}
      {viewMode === 'month' && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[#DCD4C9] bg-[#FAF8F5]">
            {WEEKDAYS_SHORT.map((dayName) => (
              <div
                key={dayName}
                className="py-2.5 text-center text-xs font-bold text-[#5C534A] border-r border-[#ECE5DC] last:border-r-0"
              >
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthCells.map((cell) => {
              const dayOps = byDate.ops.get(cell.dateStr) || [];
              const dayHols = byDate.hols.get(cell.dateStr) || [];
              const isToday = cell.dateStr === todayStr;
              const hasOverdue = dayOps.some((d) => d.isOverdue && !d.isCompleted);

              return (
                <div
                  key={cell.dateStr}
                  onClick={() => setActiveDayModal(cell.dateStr)}
                  className={`group min-h-[124px] p-2 border-b border-r border-[#ECE5DC] flex flex-col gap-1.5 transition-colors cursor-pointer ${
                    cell.inCurrentMonth ? 'bg-white hover:bg-[#FAF8F5]/70' : 'bg-[#FAF8F5]/55 text-[#9C9289]'
                  }`}
                >
                  {/* Day Header Row */}
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full tabular-nums shrink-0 ${
                          isToday
                            ? 'bg-[#18231C] text-[#FDB813]'
                            : cell.inCurrentMonth
                            ? 'text-[#18231C]'
                            : 'text-[#9C9289]'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {hasOverdue && (
                        <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      )}
                    </div>

                    {canCreateCustomEvents && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateModal(cell.dateStr);
                        }}
                        title="Agregar recordatorio este día"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-xs hover:bg-[#ECE5DC] text-[#5C534A] hover:text-[#18231C] transition-opacity cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Subtle Holiday Line (does not consume operational slots) */}
                  {showHolidays && dayHols.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(null);
                        setActiveEventUid(dayHols[0].uid);
                      }}
                      className="w-full text-left text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-amber-50 text-amber-900 border border-amber-200/80 truncate hover:bg-amber-100 transition-colors cursor-pointer"
                      title={dayHols.map((h) => h.title).join(' · ')}
                    >
                      {dayHols[0].title}
                      {dayHols.length > 1 ? ` (+${dayHols.length - 1})` : ''}
                    </button>
                  )}

                  {/* Operational Event Chips (clickable individually!) */}
                  <div className="space-y-1 flex-1 min-w-0">
                    {dayOps.slice(0, 4).map((ev) => {
                      const style = CATEGORY_STYLES[ev.category];
                      return (
                        <button
                          key={ev.uid}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                            setActiveEventUid(ev.uid);
                          }}
                          className={`w-full text-left text-[11px] font-medium px-1.5 py-1 rounded-xs border truncate flex items-center gap-1.5 transition-colors cursor-pointer ${
                            style.chip
                          } ${ev.isCompleted ? 'line-through opacity-55' : ''}`}
                          title={`${ev.typeLabel} · ${ev.title}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
                          <span className="truncate">
                            {ev.time ? `${ev.time} ` : ''}
                            {ev.title}
                          </span>
                        </button>
                      );
                    })}

                    {dayOps.length > 4 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveDayModal(cell.dateStr);
                        }}
                        className="text-[11px] font-bold text-[#B9522F] hover:underline pl-1 cursor-pointer"
                      >
                        +{dayOps.length - 4} más
                      </button>
                    )}

                    {/* Synchronized RRHH Shifts Compact Strip */}
                    {showRRHHShifts && (() => {
                      const dayShifts = rrhhByDate.get(cell.dateStr) || [];
                      if (dayShifts.length === 0) return null;
                      const maxVisible = dayOps.length >= 2 ? 1 : 2;
                      return (
                        <div className="pt-1 mt-1 border-t border-dashed border-[#ECE5DC] space-y-0.5">
                          {dayShifts.slice(0, maxVisible).map((shift) => (
                            <div
                              key={shift.id}
                              className="text-[10px] px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] text-[#18231C] flex items-center justify-between gap-1 truncate"
                              title={`${shift.fullName} · ${shift.branchLabel}${shift.timeRange ? ` (${shift.timeRange})` : ''}${shift.francoBadge ? ` · ${shift.francoBadge}` : ''}`}
                            >
                              <span className="flex items-center gap-1 min-w-0 truncate">
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: shift.color }}
                                />
                                <span className="font-semibold truncate">{shift.shortName}</span>
                              </span>
                              <span className="font-mono text-[9px] text-[#6F6860] shrink-0">
                                {shift.francoBadge || shift.timeRange || shift.branchLabel}
                              </span>
                            </div>
                          ))}
                          {dayShifts.length > maxVisible && (
                            <div className="text-[10px] font-semibold text-[#5C534A] pl-1 flex items-center gap-1">
                              <Users className="w-2.5 h-2.5 text-[#8C827A]" />
                              <span>+{dayShifts.length - maxVisible} turnos RRHH</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* === VIEW 2: FULL-WIDTH WEEK VIEW === */}
      {viewMode === 'week' && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-[#ECE5DC]">
            {weekDays.map((day) => {
              const dayOps = byDate.ops.get(day.dateStr) || [];
              const dayHols = byDate.hols.get(day.dateStr) || [];
              const isToday = day.dateStr === todayStr;

              return (
                <div key={day.dateStr} className="flex flex-col min-h-[420px]">
                  {/* Day Column Header */}
                  <div
                    className={`px-3 py-2.5 border-b border-[#ECE5DC] flex items-center justify-between ${
                      isToday ? 'bg-[#18231C] text-white' : 'bg-[#FAF8F5] text-[#18231C]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-bold ${isToday ? 'text-[#FDB813]' : 'text-[#6F6860]'}`}>
                        {day.weekdayLabel}
                      </span>
                      <span className="text-sm font-bold tabular-nums">{day.dayNum}</span>
                    </div>
                    {canCreateCustomEvents && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(day.dateStr)}
                        className={`p-1 rounded-xs cursor-pointer ${
                          isToday ? 'hover:bg-white/15 text-[#FDB813]' : 'hover:bg-[#ECE5DC] text-[#5C534A]'
                        }`}
                        title="Agregar este día"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Column Body */}
                  <div className="p-2 space-y-2 flex-1 bg-white">
                    {showHolidays &&
                      dayHols.map((h) => (
                        <button
                          key={h.uid}
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setActiveEventUid(h.uid);
                          }}
                          className="w-full text-left px-2 py-1.5 rounded-xs bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          {h.title}
                        </button>
                      ))}

                    {dayOps.length === 0 &&
                    (!showHolidays || dayHols.length === 0) &&
                    (!showRRHHShifts || (rrhhByDate.get(day.dateStr) || []).length === 0) ? (
                      <div className="py-8 text-center text-[11px] text-[#9C9289]">Libre</div>
                    ) : (
                      <>
                        {dayOps.map((ev) => {
                          const style = CATEGORY_STYLES[ev.category];
                          return (
                            <button
                              key={ev.uid}
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setActiveEventUid(ev.uid);
                              }}
                              className={`w-full text-left p-2.5 rounded-xs border transition-colors cursor-pointer space-y-1 ${
                                style.chip
                              } ${ev.isCompleted ? 'opacity-55 line-through' : ''}`}
                            >
                              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold opacity-80">
                                <span className="truncate">{ev.typeLabel}</span>
                                {ev.time && <span className="font-mono tabular-nums shrink-0">{ev.time}</span>}
                              </div>
                              <div className="text-xs font-bold leading-snug">{ev.title}</div>
                              {(ev.branch || ev.responsible) && (
                                <div className="text-[10px] opacity-75 truncate">
                                  {[ev.branch ? fixUtf8Encoding(ev.branch) : '', ev.responsible || '']
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </button>
                          );
                        })}

                        {showRRHHShifts && (() => {
                          const dayShifts = rrhhByDate.get(day.dateStr) || [];
                          if (dayShifts.length === 0) return null;
                          return (
                            <div className="pt-2 mt-1 border-t border-dashed border-[#DCD4C9] space-y-1">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] flex items-center justify-between">
                                <span>Turnos RRHH ({dayShifts.length})</span>
                                <button
                                  type="button"
                                  onClick={() => setActiveDayModal(day.dateStr)}
                                  className="text-[#B9522F] hover:underline cursor-pointer"
                                >
                                  Ver
                                </button>
                              </div>
                              {dayShifts.map((shift) => (
                                <button
                                  key={shift.id}
                                  type="button"
                                  onClick={() => setActiveDayModal(day.dateStr)}
                                  className="w-full text-left px-2 py-1.5 rounded-xs bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] transition-colors cursor-pointer space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[11px] font-bold text-[#18231C] truncate flex items-center gap-1.5">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: shift.color }}
                                      />
                                      <span className="truncate">{shift.shortName}</span>
                                    </span>
                                    <span className="text-[10px] font-semibold text-[#5C534A] shrink-0">
                                      {shift.branchLabel}
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-mono text-[#6F6860] flex items-center justify-between gap-1">
                                    <span className="truncate">
                                      {shift.timeRange || shift.francoBadge || 'Sin horario'}
                                    </span>
                                    {shift.francoBadge && shift.timeRange && (
                                      <span className="text-amber-800 font-sans font-bold shrink-0">
                                        {shift.francoBadge}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              ))}
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* === VIEW 3: PENDIENTES / AGENDA === */}
      {viewMode === 'agenda' && (
        <div className="space-y-4">
          {agendaBuckets.overdue.length > 0 && (
            <div className="bg-white rounded-xs border border-red-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center justify-between">
                <span className="text-xs font-bold text-red-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                  Atrasados ({agendaBuckets.overdue.length})
                </span>
              </div>
              <div>{agendaBuckets.overdue.map(renderAgendaRow)}</div>
            </div>
          )}

          <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between">
              <span className="text-xs font-bold text-[#18231C]">
                {formatReadableDate(todayStr, todayStr)} ({agendaBuckets.today.length})
              </span>
              {canCreateCustomEvents && (
                <button
                  type="button"
                  onClick={() => openCreateModal(todayStr)}
                  className="text-xs font-bold text-[#B9522F] hover:underline cursor-pointer"
                >
                  + Agregar para hoy
                </button>
              )}
            </div>
            {agendaBuckets.today.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#6F6860]">
                No hay pendientes cargados para hoy.
              </div>
            ) : (
              <div>{agendaBuckets.today.map(renderAgendaRow)}</div>
            )}
          </div>

          <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#FAF8F5] border-b border-[#DCD4C9]">
              <span className="text-xs font-bold text-[#18231C]">
                Próximos 14 días ({agendaBuckets.upcoming.length})
              </span>
            </div>
            {agendaBuckets.upcoming.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#6F6860]">
                Sin vencimientos ni eventos en los próximos 14 días.
              </div>
            ) : (
              <div>{agendaBuckets.upcoming.map(renderAgendaRow)}</div>
            )}
          </div>
        </div>
      )}

      {/* === FLOATING MODAL: DAY OVERVIEW === */}
      {activeDayModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setActiveDayModal(null)}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#18231C] text-white flex items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-sm capitalize">
                  {formatReadableDate(activeDayModal, todayStr)}
                </h4>
              </div>
              <div className="flex items-center gap-2">
                {canCreateCustomEvents && (
                  <button
                    type="button"
                    onClick={() => {
                      const d = activeDayModal;
                      setActiveDayModal(null);
                      openCreateModal(d);
                    }}
                    className="px-3 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agregar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveDayModal(null)}
                  className="p-1 text-white/75 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-[#ECE5DC]">
              {(() => {
                const ops = byDate.ops.get(activeDayModal) || [];
                const hols = showHolidays ? byDate.hols.get(activeDayModal) || [] : [];
                const dayShifts = showRRHHShifts ? rrhhByDate.get(activeDayModal) || [] : [];
                const combined = [...hols, ...ops];
                if (combined.length === 0 && dayShifts.length === 0) {
                  return (
                    <div className="p-8 text-center space-y-3">
                      <p className="text-sm font-medium text-[#5C534A]">
                        No hay eventos ni turnos cargados para este día.
                      </p>
                      {canCreateCustomEvents && (
                        <button
                          type="button"
                          onClick={() => {
                            const d = activeDayModal;
                            setActiveDayModal(null);
                            openCreateModal(d);
                          }}
                          className="px-4 py-2 bg-[#18231C] text-[#FDB813] text-xs font-bold rounded-xs cursor-pointer"
                        >
                          + Crear recordatorio
                        </button>
                      )}
                    </div>
                  );
                }
                return (
                  <>
                    {combined.map((item) => {
                      const style = CATEGORY_STYLES[item.category];
                      return (
                        <button
                          key={item.uid}
                          type="button"
                          onClick={() => {
                            setActiveDayModal(null);
                            setConfirmDeleteId(null);
                            setActiveEventUid(item.uid);
                          }}
                          className="w-full text-left px-5 py-3.5 hover:bg-[#FAF8F5] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${style.dot}`} />
                            <div className="min-w-0">
                              <div
                                className={`text-sm font-semibold text-[#18231C] ${
                                  item.isCompleted ? 'line-through opacity-60' : ''
                                }`}
                              >
                                {item.title}
                              </div>
                              <div className="text-xs text-[#6F6860] mt-0.5 flex items-center gap-1.5 flex-wrap">
                                <span className={`font-semibold ${style.labelText}`}>{item.typeLabel}</span>
                                {item.time && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">{item.time} hs</span>
                                  </>
                                )}
                                {item.branch && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{fixUtf8Encoding(item.branch)}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#8C827A] shrink-0 mt-1" />
                        </button>
                      );
                    })}

                    {dayShifts.length > 0 && (
                      <div className="px-5 py-3.5 bg-[#FAF8F5]/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-[#B9522F]" />
                            <span>Turnos y Horarios RRHH ({dayShifts.length})</span>
                          </span>
                          <span className="text-[10px] text-[#6F6860]">
                            Sincronizado con Sucursales y Legajos
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {dayShifts.map((shift) => (
                            <div
                              key={shift.id}
                              className="px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: shift.color }}
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-[#18231C] truncate">
                                    {shift.fullName}
                                  </div>
                                  <div className="text-[11px] text-[#6F6860] flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-[#4A453F]">
                                      {shift.branchLabel}
                                    </span>
                                    {shift.francoBadge && (
                                      <span className="px-1.5 py-0.5 rounded-xs bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[10px]">
                                        {shift.francoBadge}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                {shift.timeRange && (
                                  <div className="font-mono text-[11px] font-bold text-[#18231C] tabular-nums">
                                    {shift.timeRange}
                                  </div>
                                )}
                                {shift.hoursLabel && (
                                  <div className="font-mono text-[10px] text-[#6F6860]">
                                    {shift.hoursLabel}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* === FLOATING MODAL: EVENT DETAIL & REAL ACTIONS === */}
      {activeEvent && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => {
            setActiveEventUid(null);
            setConfirmDeleteId(null);
          }}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#ECE5DC] flex items-start justify-between gap-3 bg-[#FAF8F5]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#6F6860]">
                  <span className={`w-2 h-2 rounded-full ${CATEGORY_STYLES[activeEvent.category].dot}`} />
                  <span className={`font-bold ${CATEGORY_STYLES[activeEvent.category].labelText}`}>
                    {activeEvent.typeLabel}
                  </span>
                  {activeEvent.isCompleted && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 font-bold">Completado</span>
                    </>
                  )}
                </div>
                <h4
                  className={`font-bold text-base text-[#18231C] mt-1 leading-snug ${
                    activeEvent.isCompleted ? 'line-through opacity-70' : ''
                  }`}
                >
                  {activeEvent.title}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveEventUid(null);
                  setConfirmDeleteId(null);
                }}
                className="p-1 text-[#6F6860] hover:text-[#18231C] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 text-sm">
              {/* Clean metadata list */}
              <div className="space-y-2 text-xs text-[#4A453F]">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-[#8C827A] shrink-0" />
                  <span className="font-semibold text-[#18231C] capitalize">
                    {formatReadableDate(activeEvent.date, todayStr)}
                  </span>
                  {activeEvent.time && (
                    <span className="font-mono tabular-nums text-[#6F6860]">· {activeEvent.time} hs</span>
                  )}
                </div>

                {activeEvent.branch && (
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#8C827A] shrink-0" />
                    <span>{fixUtf8Encoding(activeEvent.branch)}</span>
                  </div>
                )}

                {activeEvent.responsible && (
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-[#8C827A] shrink-0" />
                    <span>{activeEvent.responsible}</span>
                  </div>
                )}

                {activeEvent.visibilityLabel && (
                  <div className="flex items-center gap-2">
                    {activeEvent.rawCustomEvent?.visibilityType === 'all' ? (
                      <Globe className="w-4 h-4 text-[#8C827A] shrink-0" />
                    ) : (
                      <Lock className="w-4 h-4 text-[#8C827A] shrink-0" />
                    )}
                    <span>Visible para: {activeEvent.visibilityLabel}</span>
                  </div>
                )}
              </div>

              {activeEvent.subtitle && (
                <p className="text-xs text-[#4A453F] leading-relaxed bg-[#FAF8F5] p-3 rounded-xs border border-[#ECE5DC]">
                  {activeEvent.subtitle}
                </p>
              )}

              {activeEvent.rawHoliday?.marketingIdea && (
                <div className="text-xs text-amber-950 bg-amber-50 p-3 rounded-xs border border-amber-200">
                  <span className="font-bold block mb-0.5">Idea comercial</span>
                  {fixUtf8Encoding(activeEvent.rawHoliday.marketingIdea)}
                </div>
              )}

              {(activeEvent.locationText || activeEvent.locationUrl) && (
                <div className="flex items-center justify-between gap-2 text-xs bg-[#FAF8F5] p-3 rounded-xs border border-[#ECE5DC]">
                  <span className="flex items-center gap-1.5 text-[#18231C] truncate">
                    <MapPin className="w-4 h-4 text-[#B9522F] shrink-0" />
                    <span className="truncate">{fixUtf8Encoding(activeEvent.locationText || 'Ubicación')}</span>
                  </span>
                  {activeEvent.locationUrl && (
                    <a
                      href={activeEvent.locationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#B9522F] hover:underline shrink-0"
                    >
                      Ver mapa
                    </a>
                  )}
                </div>
              )}

              {/* Quick Reschedule for Custom Events */}
              {activeEvent.source === 'custom' &&
                activeEvent.rawCustomEvent &&
                canModifyCustomEvent(activeEvent.rawCustomEvent) && (
                  <div className="pt-3 border-t border-[#ECE5DC] space-y-2">
                    <span className="text-xs font-semibold text-[#6F6860] block">Mover fecha rápido</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={isUpdatingItem}
                        onClick={() =>
                          handleRescheduleCustomEvent(
                            activeEvent.rawCustomEvent!,
                            addDaysIso(activeEvent.date, 1)
                          )
                        }
                        className="px-2.5 py-1.5 text-xs font-semibold border border-[#DCD4C9] rounded-xs hover:bg-[#FAF8F5] cursor-pointer"
                      >
                        +1 día
                      </button>
                      <button
                        type="button"
                        disabled={isUpdatingItem}
                        onClick={() =>
                          handleRescheduleCustomEvent(
                            activeEvent.rawCustomEvent!,
                            addDaysIso(activeEvent.date, 7)
                          )
                        }
                        className="px-2.5 py-1.5 text-xs font-semibold border border-[#DCD4C9] rounded-xs hover:bg-[#FAF8F5] cursor-pointer"
                      >
                        +1 semana
                      </button>
                      <input
                        type="date"
                        value={activeEvent.date}
                        disabled={isUpdatingItem}
                        onChange={(e) =>
                          handleRescheduleCustomEvent(activeEvent.rawCustomEvent!, e.target.value)
                        }
                        className="px-2 py-1 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono cursor-pointer"
                      />
                    </div>
                  </div>
                )}

              {/* Action Footer */}
              <div className="pt-3 border-t border-[#ECE5DC] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Complete toggle for Tasks & Custom Events */}
                  {(activeEvent.source === 'custom' || activeEvent.source === 'task') && (
                    <button
                      type="button"
                      disabled={isUpdatingItem}
                      onClick={() => handleToggleItemDone(activeEvent)}
                      className={`px-3 py-2 text-xs font-bold rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeEvent.isCompleted
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100'
                          : 'bg-[#18231C] text-[#FDB813] hover:bg-black'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{activeEvent.isCompleted ? 'Marcar pendiente' : 'Completar'}</span>
                    </button>
                  )}

                  {/* Direct navigation into source module */}
                  {activeEvent.source === 'task' && onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveEventUid(null);
                        onNavigateTab('tasks');
                      }}
                      className="px-3 py-2 text-xs font-semibold border border-[#DCD4C9] rounded-xs hover:bg-[#FAF8F5] text-[#18231C] flex items-center gap-1 cursor-pointer"
                    >
                      <span>Abrir en Tareas</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {activeEvent.source === 'visit' && onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveEventUid(null);
                        onNavigateTab('visits');
                      }}
                      className="px-3 py-2 text-xs font-bold bg-[#18231C] text-[#FDB813] hover:bg-black rounded-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Ir a Visitas</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {activeEvent.source === 'order' && activeEvent.rawOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        const ord = activeEvent.rawOrder!;
                        setActiveEventUid(null);
                        if (onOpenOrder) {
                          onOpenOrder(ord);
                        } else if (onNavigateTab) {
                          onNavigateTab('board');
                        }
                      }}
                      className="px-3 py-2 text-xs font-bold bg-[#18231C] text-[#FDB813] hover:bg-black rounded-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Abrir pedido</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Edit button for Custom Events */}
                  {activeEvent.source === 'custom' &&
                    activeEvent.rawCustomEvent &&
                    canModifyCustomEvent(activeEvent.rawCustomEvent) && (
                      <button
                        type="button"
                        onClick={() => openEditModal(activeEvent.rawCustomEvent!)}
                        className="px-3 py-2 text-xs font-semibold border border-[#DCD4C9] rounded-xs hover:bg-[#FAF8F5] text-[#18231C] flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                    )}
                </div>

                {/* Safe 2-step in-app Delete for Custom Events */}
                {activeEvent.source === 'custom' &&
                  activeEvent.rawCustomEvent &&
                  canModifyCustomEvent(activeEvent.rawCustomEvent) && (
                    <div>
                      {confirmDeleteId === activeEvent.rawCustomEvent.id ? (
                        <button
                          type="button"
                          disabled={isUpdatingItem}
                          onClick={() => handleDeleteCustomEventConfirmed(activeEvent.rawCustomEvent!)}
                          className="px-3 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xs cursor-pointer"
                        >
                          Confirmar borrado
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeEvent.rawCustomEvent!.id)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === FLOATING MODAL: CREATE / EDIT QUICK EVENT === */}
      {showEventModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => {
            setShowEventModal(false);
            setEditingEvent(null);
          }}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl max-w-md w-full overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <h4 className="font-bold text-sm">
                {editingEvent ? 'Editar recordatorio' : 'Nuevo recordatorio'}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setShowEventModal(false);
                  setEditingEvent(null);
                }}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomEvent} className="p-5 space-y-4 text-xs overflow-y-auto">
              <div>
                <label className="block font-bold text-[#18231C] mb-1">¿Qué hay que recordar? *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Ej: Llamar a Bodega Trivento / Pago proveedor"
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Hora (opcional)</label>
                  <div className="relative">
                    <Clock className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2.5 pointer-events-none" />
                    <input
                      type="time"
                      value={eventTime}
                      onChange={(e) => setEventTime(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Tipo</label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as CRMCalendarEventType)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none font-semibold"
                  >
                    <option value="vencimiento">Vencimiento</option>
                    <option value="otro">Recordatorio</option>
                    <option value="reunion">Reunión</option>
                    <option value="seguimiento">Seguimiento comercial</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Local</label>
                  {calendarScope.canViewAllBranches ? (
                    <select
                      value={eventBranch}
                      onChange={(e) => setEventBranch(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none"
                    >
                      <option value="Todas">Todos los locales</option>
                      {calendarScope.allowedBranchOptions.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] text-[#18231C] font-semibold flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#6F6860] shrink-0" />
                      <span className="truncate">{calendarScope.lockedBranch || assignedBranch || 'Tu local'}</span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#18231C] mb-1">Nota (opcional)</label>
                <textarea
                  value={eventDescription}
                  onChange={(e) => setEventDescription(e.target.value)}
                  rows={2}
                  placeholder="Detalles breves..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] resize-none"
                />
              </div>

              {/* Simple 1-row visibility selector */}
              <div className="space-y-2">
                <label className="block font-bold text-[#18231C]">¿Quién lo puede ver?</label>
                <div className={`grid gap-1.5 ${calendarScope.canViewAllBranches ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {(calendarScope.canViewAllBranches
                    ? [
                        { key: 'all' as const, label: 'Todos', icon: Globe },
                        { key: 'branch' as const, label: 'Solo local', icon: Building2 },
                        { key: 'custom' as const, label: 'Solo yo / elegir', icon: Users },
                      ]
                    : [
                        { key: 'branch' as const, label: 'Solo mi local', icon: Building2 },
                        { key: 'custom' as const, label: 'Solo yo / elegir', icon: Users },
                      ]
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = visibilityType === opt.key || (!calendarScope.canViewAllBranches && visibilityType === 'all' && opt.key === 'branch');
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setVisibilityType(opt.key);
                          if (opt.key !== 'custom') setShowCustomUsersPicker(false);
                        }}
                        className={`px-2.5 py-2 rounded-xs border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {visibilityType === 'custom' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCustomUsersPicker((v) => !v)}
                      className="text-xs font-semibold text-[#B9522F] hover:underline cursor-pointer"
                    >
                      {showCustomUsersPicker
                        ? 'Ocultar lista de personas'
                        : visibleToUsers.length > 0
                        ? `Compartido con ${visibleToUsers.length} persona(s) · Editar`
                        : 'Solo para mí · Elegir a quién más compartir'}
                    </button>

                    {showCustomUsersPicker && (
                      <div className="mt-2 grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto p-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                        {teamMembers.map((member) => {
                          const isChecked = visibleToUsers.includes(member.name);
                          return (
                            <label
                              key={member.email || member.name}
                              className="flex items-center gap-2 p-1 rounded-xs hover:bg-white cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleVisibleUser(member.name)}
                                className="accent-[#18231C] w-3.5 h-3.5 cursor-pointer"
                              />
                              <span className="truncate">{member.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ECE5DC]">
                <button
                  type="button"
                  onClick={() => {
                    setShowEventModal(false);
                    setEditingEvent(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingEvent}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold rounded-xs cursor-pointer disabled:opacity-60"
                >
                  {isSavingEvent ? 'Guardando...' : editingEvent ? 'Guardar cambios' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
