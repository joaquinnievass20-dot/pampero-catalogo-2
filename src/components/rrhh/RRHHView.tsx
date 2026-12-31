import React, { useState, useEffect, useMemo } from 'react';
import {
  BranchLocation,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  DEFAULT_RRHH_CONFIG,
  saveRRHHCheckIn,
  saveRRHHLegajo,
  subscribeToRRHHCheckIns,
  subscribeToRRHHConfig,
  subscribeToRRHHLegajos,
} from '../../services/firebase';
import { canManageRRHH, canManageRRHHSchedules, hasAdminPanelAccess } from '../../utils/permissions';
import { useIndividualCollaborators } from '../../utils/staffHelpers';
import { PamperoLogo } from '../PamperoLogo';
import { isColorDark } from '../../context/ThemeContext';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import {
  getBranchColor,
  resolveDayScheduleEntry,
  RRHHScheduleCalendar,
} from './RRHHScheduleCalendar';
import { LegajoWeeklyScheduleEditor } from './LegajoWeeklyScheduleEditor';
import {
  buildWeeklyScheduleFromBranch,
  calcScheduleEntryMinutes,
  findConfiguredBranch,
  formatHoursLabel,
  formatLegajoBaseScheduleSummary,
  formatScheduleEntryTimeRange,
  resolveConfiguredBranchName,
} from '../../utils/rrhhBranches';
import { buildCanonicalRRHHRoster } from '../../utils/rrhhScheduleHelpers';
import {
  evaluateCheckInAgainstSchedule,
  normalizeCheckInWithSchedule,
} from '../../utils/rrhhClockEvaluator';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  MapPin,
  Menu,
  Navigation,
  Palmtree,
  Save,
  Settings,
  ShieldAlert,
  AlertTriangle,
  Crosshair,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  LogIn,
  LogOut,
  DollarSign,
} from 'lucide-react';
import { RRHHPayrollTab } from './RRHHPayrollTab';
import { AdminRRHHTab } from '../admin/AdminRRHHTab';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import { EditableSidebarNavGroup, SidebarNavItemConfig } from '../shared/EditableSidebarNav';

interface RRHHViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  onClose: () => void;
  onOpenAdminPanel?: () => void;
}

type GeoPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown';

const RRHHLiveClock: React.FC = () => {
  const [timeStr, setTimeStr] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  });
  useEffect(() => {
    const t = setInterval(() => {
      const d = new Date();
      setTimeStr(
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
      );
    }, 1000);
    return () => clearInterval(t);
  }, []);
  return <>{timeStr}</>;
};

export const RRHHView: React.FC<RRHHViewProps> = ({
  userSession,
  theme,
  branches = [],
  onClose,
  onOpenAdminPanel,
}) => {
  const { employees, activeOperator } = useIndividualCollaborators();
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const rrhhSidebarOv = getElementOverride('rrhh.sidebar');
  const rrhhHeaderOv = getElementOverride('rrhh.header');
  const isAdmin = userSession.role === 'admin';
  const isEmployee = userSession.role === 'employee';
  const canUsePersonalRRHH = isAdmin || isEmployee;
  const canEditTeamSchedules = useMemo(
    () => canManageRRHHSchedules(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );
  const canOpenAdminRRHH =
    canManageRRHH(userSession) && hasAdminPanelAccess(userSession) && Boolean(onOpenAdminPanel);

  const [activeSection, setActiveSection] = useState<
    'checkin' | 'my_legajo' | 'team_schedules' | 'payroll'
  >('checkin');
  useEffect(() => {
    if (!isAdmin && activeSection === 'payroll') {
      setActiveSection('checkin');
    } else if (!canEditTeamSchedules && activeSection === 'team_schedules') {
      setActiveSection('checkin');
    }
  }, [isAdmin, canEditTeamSchedules, activeSection]);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  const [legajos, setLegajos] = useState<RRHHEmployeeRecord[]>([]);
  const [checkIns, setCheckIns] = useState<RRHHCheckInRecord[]>([]);
  const [rrhhConfig, setRrhhConfig] = useState<RRHHModuleConfig>(DEFAULT_RRHH_CONFIG);

  // Date rollover check (once per minute so RRHHView does not re-render every second)
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNowDate(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  // GPS diagnostic & permission state
  const [geoPermission, setGeoPermission] = useState<GeoPermissionState>('unknown');
  const [testingGps, setTestingGps] = useState(false);
  const [gpsPreview, setGpsPreview] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
  } | null>(null);
  const [gpsErrorDetail, setGpsErrorDetail] = useState<string | null>(null);

  const isInIframe = useMemo(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGeoPermission('unsupported');
      return;
    }
    let mounted = true;
    let statusObj: PermissionStatus | null = null;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (!mounted) return;
          statusObj = status;
          setGeoPermission(status.state as GeoPermissionState);
          status.onchange = () => {
            if (mounted) setGeoPermission(status.state as GeoPermissionState);
          };
        })
        .catch(() => {
          if (mounted) setGeoPermission('prompt');
        });
    } else {
      setGeoPermission('prompt');
    }
    return () => {
      mounted = false;
      if (statusObj) statusObj.onchange = null;
    };
  }, []);

  const { branches: configuredBranches, branchNames: branchOptions } =
    useConfiguredBranches(branches);

  const [selectedBranch, setSelectedBranch] = useState<string>(() =>
    resolveConfiguredBranchName(userSession.branch, configuredBranches, false)
  );
  const [hasManualBranchSelection, setHasManualBranchSelection] = useState(false);
  const [fichajeMode, setFichajeMode] = useState<'entry' | 'exit'>('entry');
  const [hasChosenFichajeMode, setHasChosenFichajeMode] = useState(false);
  const [note, setNote] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<RRHHCheckInRecord | null>(null);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);

  // Self-editable legajo draft state
  const [legajoDraftValues, setLegajoDraftValues] = useState<Record<string, string>>({});
  const [savingMyLegajo, setSavingMyLegajo] = useState(false);
  const [legajoSaveMsg, setLegajoSaveMsg] = useState<string | null>(null);
  const [viewedScheduleMonth, setViewedScheduleMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  useEffect(() => {
    const unsubLeg = subscribeToRRHHLegajos((list) => setLegajos(list));
    const unsubChk = subscribeToRRHHCheckIns((list) => setCheckIns(list));
    const unsubCfg = subscribeToRRHHConfig((cfg) => setRrhhConfig(cfg));
    return () => {
      unsubLeg();
      unsubChk();
      unsubCfg();
    };
  }, []);

  const cleanEmail = (userSession.email || '').toLowerCase().trim();
  const displayName =
    userSession.clientData?.fullName ||
    userSession.email?.split('@')[0] ||
    'Colaborador Pampero';

  const canonicalRoster = useMemo(
    () => buildCanonicalRRHHRoster(legajos, employees, configuredBranches),
    [legajos, employees, configuredBranches]
  );

  const myLegajo = useMemo(() => {
    return canonicalRoster.find(
      (l) =>
        (userSession.id && l.employeeId === userSession.id) ||
        (cleanEmail && (l.email || '').toLowerCase().trim() === cleanEmail)
    );
  }, [canonicalRoster, userSession.id, cleanEmail]);

  const effectiveLegajo: RRHHEmployeeRecord = useMemo(() => {
    if (myLegajo) {
      return {
        ...myLegajo,
        assignedBranch: resolveConfiguredBranchName(
          myLegajo.assignedBranch,
          configuredBranches,
          true
        ),
      };
    }
    const defaultB = resolveConfiguredBranchName(userSession.branch, configuredBranches, true);
    const bObj = findConfiguredBranch(defaultB, configuredBranches);
    const built = bObj ? buildWeeklyScheduleFromBranch(bObj, 'full') : null;
    return {
      id: `legajo-${userSession.id || cleanEmail || 'staff'}`,
      employeeId: userSession.id,
      fullName: displayName,
      email: userSession.email,
      assignedBranch: defaultB,
      scheduledStart: built?.scheduledStart || '08:30',
      scheduledEnd: built?.scheduledEnd || '17:30',
      scheduledSecondStart: built?.scheduledSecondStart,
      scheduledSecondEnd: built?.scheduledSecondEnd,
      dailyHours: built?.dailyHours,
      workDays: built?.workDays || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
      customFieldValues: {},
      weeklySchedule: built?.weeklySchedule || {},
      dateSchedules: {},
      vacations: [],
    };
  }, [myLegajo, userSession.id, userSession.email, userSession.branch, displayName, cleanEmail, configuredBranches]);

  // Sync draft values when myLegajo loads/updates
  useEffect(() => {
    const initial: Record<string, string> = {
      ...(effectiveLegajo.customFieldValues || {}),
    };
    if (!initial.cuil_dni && effectiveLegajo.dniOrCuil) {
      initial.cuil_dni = effectiveLegajo.dniOrCuil;
    }
    if (!initial.telefono_personal && effectiveLegajo.phone) {
      initial.telefono_personal = effectiveLegajo.phone;
    }
    if (!initial.contacto_emergencia && effectiveLegajo.emergencyContact) {
      initial.contacto_emergencia = effectiveLegajo.emergencyContact;
    }
    setLegajoDraftValues(initial);
  }, [effectiveLegajo]);

  const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(
    nowDate.getDate()
  ).padStart(2, '0')}`;

  const todaySchedule = useMemo(
    () => resolveDayScheduleEntry(effectiveLegajo, todayStr, configuredBranches),
    [effectiveLegajo, todayStr, configuredBranches]
  );

  // Auto-select today's scheduled branch if valid (unless user manually picked a branch)
  useEffect(() => {
    if (hasManualBranchSelection) {
      if (branchOptions.length > 0 && !branchOptions.includes(selectedBranch)) {
        setSelectedBranch(branchOptions[0]);
      }
      return;
    }
    const isNonConcrete = (b?: string) => {
      const n = String(b || '').trim().toLowerCase();
      return (
        !n ||
        n === 'todas' ||
        n === 'franco' ||
        n === 'vacaciones' ||
        n === 'sin horario' ||
        n === 'rotativo' ||
        n === 'sin local fijo'
      );
    };
    const scheduledBranch = todaySchedule.entry.branch;
    if (!isNonConcrete(scheduledBranch)) {
      setSelectedBranch(resolveConfiguredBranchName(scheduledBranch, configuredBranches, false));
    } else if (!isNonConcrete(effectiveLegajo.assignedBranch)) {
      setSelectedBranch(
        resolveConfiguredBranchName(effectiveLegajo.assignedBranch, configuredBranches, false)
      );
    } else if (branchOptions.length > 0) {
      setSelectedBranch((prev) => (branchOptions.includes(prev) ? prev : branchOptions[0]));
    }
  }, [
    hasManualBranchSelection,
    todaySchedule.entry.branch,
    effectiveLegajo.assignedBranch,
    configuredBranches,
    branchOptions,
  ]);

  const myCheckIns = useMemo(() => {
    const tolerance = rrhhConfig.lateToleranceMinutes ?? 10;
    return checkIns
      .filter(
        (c) =>
          (userSession.id && c.employeeId === userSession.id) ||
          (cleanEmail && (c.employeeEmail || '').toLowerCase().trim() === cleanEmail)
      )
      .map((chk) =>
        normalizeCheckInWithSchedule(
          chk,
          canonicalRoster,
          configuredBranches,
          tolerance,
          checkIns
        )
      );
  }, [checkIns, userSession.id, cleanEmail, canonicalRoster, configuredBranches, rrhhConfig.lateToleranceMinutes]);

  const todayPunches = useMemo(() => {
    return myCheckIns
      .filter((c) => c.dateStr === todayStr)
      .sort((a, b) => (a.timestamp || a.timeStr).localeCompare(b.timestamp || b.timeStr));
  }, [myCheckIns, todayStr]);

  const todayEntry = useMemo(
    () => [...todayPunches].reverse().find((c) => (c.type || 'entry') === 'entry'),
    [todayPunches]
  );
  const todayExit = useMemo(
    () => [...todayPunches].reverse().find((c) => c.type === 'exit'),
    [todayPunches]
  );
  const lastTodayPunch = todayPunches.length > 0 ? todayPunches[todayPunches.length - 1] : undefined;

  useEffect(() => {
    if (hasChosenFichajeMode) return;
    if (!lastTodayPunch) {
      setFichajeMode('entry');
    } else if ((lastTodayPunch.type || 'entry') === 'entry') {
      setFichajeMode('exit');
    } else {
      // Si ya marcó salida (ej: mediodía en horario cortado), preparar Entrada para el 2do turno
      setFichajeMode('entry');
    }
  }, [lastTodayPunch, hasChosenFichajeMode]);

  const hubBg =
    theme?.hubBgColor &&
    theme.hubBgColor !== '#FAF8F5' &&
    theme.hubBgColor !== '#FFFFFF' &&
    theme.hubBgColor !== '#F5F2EC'
      ? theme.hubBgColor
      : '#18231C';
  const isHubDark = isColorDark(hubBg);

  const activeFields = useMemo(
    () => rrhhConfig.customFields.filter((f) => f.active),
    [rrhhConfig.customFields]
  );

  const legajoCompletion = useMemo(() => {
    if (activeFields.length === 0) return { filled: 0, total: 0, pct: 100 };
    const filled = activeFields.filter(
      (f) => (legajoDraftValues[f.key] || '').trim().length > 0
    ).length;
    return {
      filled,
      total: activeFields.length,
      pct: Math.round((filled / activeFields.length) * 100),
    };
  }, [activeFields, legajoDraftValues]);

  const capturePosition = (): Promise<{
    location?: RRHHCheckInRecord['location'];
    locationError?: string;
    isDenied?: boolean;
  }> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        setGeoPermission('unsupported');
        resolve({ locationError: 'El navegador no soporta geolocalización' });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setGeoPermission('granted');
          setGpsPreview({ lat, lng, accuracy: pos.coords.accuracy });
          setGpsErrorDetail(null);
          resolve({
            location: {
              lat,
              lng,
              accuracyMeters: pos.coords.accuracy,
              mapsUrl: `https://www.google.com/maps?q=${lat},${lng}`,
            },
          });
        },
        (err) => {
          if (err.code === 1) {
            setGeoPermission('denied');
            const detail = err.message?.toLowerCase().includes('permissions policy')
              ? 'Bloqueado por política del contenedor embebido (iframe) o permiso del navegador.'
              : 'Permiso de ubicación denegado en el navegador.';
            setGpsErrorDetail(detail);
            resolve({ locationError: 'Permiso de ubicación denegado', isDenied: true });
          } else if (err.code === 2) {
            setGpsErrorDetail('No se pudo obtener señal GPS del dispositivo.');
            resolve({ locationError: 'Ubicación GPS no disponible' });
          } else {
            setGpsErrorDetail('Tiempo de espera agotado al buscar satélites/ubicación.');
            resolve({ locationError: 'Tiempo de espera GPS agotado' });
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  };

  const handleTestGps = async () => {
    if (testingGps) return;
    setTestingGps(true);
    setGpsErrorDetail(null);
    try {
      await capturePosition();
    } finally {
      setTestingGps(false);
    }
  };

  const handleRegisterFichaje = async (mode: 'entry' | 'exit') => {
    if (isRecording || !canUsePersonalRRHH) return;
    setIsRecording(true);
    setGpsStatusMsg('Obteniendo ubicación GPS exacta...');

    try {
      const geo = await capturePosition();
      const now = new Date();
      const iso = now.toISOString();
      const currentDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

      const daySched = resolveDayScheduleEntry(
        effectiveLegajo,
        currentDateStr,
        configuredBranches
      );
      const tolerance = rrhhConfig.lateToleranceMinutes ?? 10;
      const sameDayPunches = myCheckIns
        .filter((c) => c.dateStr === currentDateStr)
        .map((c) => ({ type: c.type || ('entry' as const), timeStr: c.timeStr }));

      const evaluation = evaluateCheckInAgainstSchedule({
        mode,
        actualTimeStr: timeStr,
        actualBranch: selectedBranch,
        daySchedule: daySched,
        fallbackBranch: effectiveLegajo.assignedBranch || userSession.branch || selectedBranch,
        fallbackStart: effectiveLegajo.scheduledStart || '08:30',
        fallbackEnd: effectiveLegajo.scheduledEnd || '17:30',
        toleranceMinutes: tolerance,
        sameDayPunches,
      });

      const record: RRHHCheckInRecord = {
        id: `chk-${Date.now()}`,
        employeeId: userSession.id || cleanEmail || 'staff',
        employeeName: effectiveLegajo.fullName || displayName,
        employeeEmail: userSession.email,
        type: mode,
        branch: selectedBranch,
        expectedBranch: evaluation.expectedBranch,
        expectedStart: evaluation.expectedStart,
        expectedEnd: evaluation.expectedEnd,
        timestamp: iso,
        dateStr: currentDateStr,
        timeStr,
        status: evaluation.status,
        lateMinutes: mode === 'entry' ? evaluation.lateMinutes : undefined,
        earlyLeaveMinutes: mode === 'exit' ? evaluation.earlyLeaveMinutes : undefined,
        pairedEntryId: mode === 'exit' ? todayEntry?.id : undefined,
        location: geo.location,
        locationError: geo.locationError,
        note: note.trim() || undefined,
      };

      await saveRRHHCheckIn(record);
      setLastReceipt(record);
      setNote('');
      if (mode === 'entry') {
        setFichajeMode('exit');
        setHasChosenFichajeMode(true);
      } else if (evaluation.isSplitShift && evaluation.shiftBlock === 1) {
        setFichajeMode('entry');
        setHasChosenFichajeMode(false);
      }
      const actionLabel = mode === 'exit' ? 'Salida' : 'Entrada';
      setGpsStatusMsg(
        geo.location
          ? `${actionLabel} registrada con horario y ubicación GPS exacta.`
          : `${actionLabel} registrada con horario exacto (${geo.locationError || 'sin GPS'}).`
      );
    } finally {
      setIsRecording(false);
    }
  };

  const handleSaveMyLegajo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rrhhConfig.allowEmployeeSelfEditLegajo) return;
    setSavingMyLegajo(true);
    setLegajoSaveMsg(null);
    try {
      const mergedCustom = { ...(effectiveLegajo.customFieldValues || {}) };
      activeFields.forEach((f) => {
        if (f.employeeEditable) {
          mergedCustom[f.key] = (legajoDraftValues[f.key] || '').trim();
        }
      });

      const updated: RRHHEmployeeRecord = {
        ...effectiveLegajo,
        employeeId: effectiveLegajo.employeeId || userSession.id,
        fullName: effectiveLegajo.fullName || displayName,
        email: effectiveLegajo.email || userSession.email,
        dniOrCuil: mergedCustom.cuil_dni ?? effectiveLegajo.dniOrCuil,
        phone: mergedCustom.telefono_personal ?? effectiveLegajo.phone,
        emergencyContact: mergedCustom.contacto_emergencia ?? effectiveLegajo.emergencyContact,
        customFieldValues: mergedCustom,
        updatedBy: userSession.email,
      };

      await saveRRHHLegajo(updated);
      setLegajoSaveMsg('Tus datos del legajo se guardaron correctamente.');
      setTimeout(() => setLegajoSaveMsg(null), 3500);
    } finally {
      setSavingMyLegajo(false);
    }
  };

  const activeVacation = (effectiveLegajo.vacations || []).find(
    (v) =>
      v.status !== 'finalizada' &&
      v.status !== 'cancelada' &&
      v.startDate <= todayStr &&
      v.endDate >= todayStr
  );

  const st = theme?.siteTexts;
  const rawRrhhSections: Array<{
    key: 'checkin' | 'my_legajo' | 'team_schedules' | 'payroll';
    label: string;
    category: string;
    icon: any;
  }> = [
    { key: 'checkin', label: st?.rrhhFichajeTabText || 'Fichaje Entrada / Salida', category: 'Asistencia & GPS', icon: Navigation },
    { key: 'my_legajo', label: st?.rrhhLegajoTabText || 'Mi Legajo, Calendario y Vacaciones', category: 'Legajo Personal', icon: FileText },
    ...(canEditTeamSchedules
      ? [
          {
            key: 'team_schedules' as const,
            label: 'Horarios del Equipo',
            category: 'Turnos · Encargado / RRHH',
            icon: Calendar,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'payroll' as const,
            label: 'Sueldos y Recibos',
            category: 'Liquidación · Solo Admin',
            icon: DollarSign,
          },
        ]
      : []),
  ];
  const rrhhSections = applyOrderedFilter(rawRrhhSections, (s) => s.key, theme?.rrhhTabOrder);
  const activeSectionMeta = rrhhSections.find((s) => s.key === activeSection) || rrhhSections[0];
  const ActiveSectionIcon = activeSectionMeta.icon;
  void hubBg;
  void isHubDark;

  const sidebarBg = theme?.sidebarBgColor || theme?.primaryColor || '#18231C';
  const isSidebarDark = isColorDark(sidebarBg);
  const sidebarText = theme?.sidebarTextColor || (isSidebarDark ? '#DCD4C9' : '#18231C');
  const sidebarActiveBg = theme?.sidebarActiveBgColor || (isSidebarDark ? '#2B3B30' : '#ECE5DC');
  const sidebarAccent = theme?.sidebarAccentColor || theme?.accentColor || '#FDB813';
  const sidebarMutedText = isSidebarDark ? '#A69E94' : '#6F6860';
  const sidebarBorderClass = isSidebarDark ? 'border-white/10' : 'border-black/10';

  const rrhhPageBg = theme?.rrhhPageBgColor || '#FAF8F5';
  const rrhhHeaderBg = theme?.rrhhHeaderBgColor || '#FFFFFF';
  const rrhhHeaderText = theme?.rrhhHeaderTextColor || '#18231C';
  const rrhhCardBg = theme?.rrhhCardBgColor || '#FFFFFF';
  const rrhhCardBorder = theme?.rrhhCardBorderColor || '#DCD4C9';
  const rrhhAccent = theme?.rrhhAccentColor || theme?.accentColor || '#FDB813';
  const rrhhBtnBg = theme?.rrhhButtonBg || '#18231C';
  const rrhhBtnText = theme?.rrhhButtonTextColor || '#FDB813';
  const rrhhExitBg = theme?.rrhhExitButtonBg || '#B9522F';

  return (
    <div
      style={{ backgroundColor: rrhhPageBg }}
      className="fixed inset-0 z-50 flex flex-col md:flex-row text-[#18231C] w-screen h-screen overflow-hidden animate-fadeIn font-sans"
    >
      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR NAVIGATION (Unified & Collapsible) */}
      <aside
        style={{
          backgroundColor: rrhhSidebarOv?.bgColor || sidebarBg,
          color: rrhhSidebarOv?.textColor || sidebarText,
          ...(rrhhSidebarOv?.borderColor ? { borderColor: rrhhSidebarOv.borderColor } : {}),
        }}
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen ? 'translate-x-0 w-64 max-w-[85vw]' : '-translate-x-full md:translate-x-0'
        } ${
          isDesktopSidebarCollapsed
            ? 'md:w-0 md:overflow-hidden md:border-r-0'
            : 'md:w-60 border-r border-black/30'
        } ${isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''}`}
      >
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'rrhh.sidebar',
                label: 'Barra Lateral RRHH',
                defaultLabel: st?.rrhhTitle || 'RRHH & Personal',
              });
            }
          }}
          className={`p-3 border-b ${sidebarBorderClass} flex items-center justify-between gap-2 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={theme?.logoHeight ? Math.min(theme.logoHeight, 30) : 26}
              size="sm"
              onDarkBackground={isSidebarDark}
              variant={isSidebarDark ? 'light' : 'dark'}
              navBgColor={rrhhSidebarOv?.bgColor || sidebarBg}
            />
            <div className="min-w-0 flex-1">
              <h2
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[12px] uppercase tracking-wide whitespace-normal leading-tight"
              >
                {rrhhSidebarOv?.label || st?.rrhhTitle || 'RRHH & Personal'}
              </h2>
              <span
                style={{ color: rrhhSidebarOv?.textColor || sidebarText }}
                className="text-[10px] opacity-80 block whitespace-normal leading-tight mt-0.5"
              >
                {rrhhSidebarOv?.subtitle || st?.rrhhSubtitle || effectiveLegajo.assignedBranch || userSession.branch || 'Gran Mendoza'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            style={{ color: rrhhSidebarOv?.textColor || sidebarText }}
            className="hidden md:inline-flex p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0 transition-colors"
            title="Ocultar barra lateral"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            style={{ color: rrhhSidebarOv?.textColor || sidebarText }}
            className="md:hidden p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-4 scrollbar-thin">
          {canUsePersonalRRHH && (
            <EditableSidebarNavGroup
              groupId="rrhh.main"
              title="Mi Espacio RRHH"
              items={rrhhSections.map((sec): SidebarNavItemConfig => ({
                key: sec.key,
                label: sec.label,
                icon: sec.icon,
                active: activeSection === sec.key,
                onClick: () => {
                  setActiveSection(sec.key);
                  setIsMobileSidebarOpen(false);
                },
              }))}
              sidebarText={sidebarText}
              sidebarMutedText={sidebarMutedText}
              sidebarAccent={sidebarAccent}
              sidebarActiveBg={sidebarActiveBg}
            />
          )}
        </div>

        <div className={`p-2.5 border-t ${sidebarBorderClass} space-y-2 bg-black/15`}>
          <div className={`px-2 py-1.5 rounded-xs bg-white/5 border ${sidebarBorderClass}`}>
            <span
              style={{ color: sidebarMutedText }}
              className="text-[9px] font-bold uppercase tracking-wider block"
            >
              Colaborador Activo
            </span>
            <span
              style={{ color: isSidebarDark ? '#FFFFFF' : '#18231C' }}
              className="text-xs font-bold truncate block mt-0.5"
            >
              {displayName}
            </span>
          </div>

          {canOpenAdminRRHH && (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              style={{ backgroundColor: sidebarAccent, color: isColorDark(sidebarAccent) ? '#FFFFFF' : '#18231C' }}
              className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{st?.rrhhAdminBtnText || 'Administrar RRHH'}</span>
            </button>
          )}

          <QuickTaskSidebarButton variant="sidebar" moduleLabel="RRHH" />

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: isSidebarDark ? '#FAF8F5' : '#18231C' }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.rrhhBackBtnText || 'Volver al Hub'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE CONTENT AREA */}
      <div
        style={{ backgroundColor: rrhhPageBg }}
        className="flex-1 flex flex-col h-full min-w-0"
      >
        <header
          style={{
            backgroundColor: rrhhHeaderOv?.bgColor || rrhhHeaderBg,
            borderColor: rrhhHeaderOv?.borderColor || rrhhCardBorder,
            color: rrhhHeaderOv?.textColor || rrhhHeaderText,
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'rrhh.header',
                label: 'Barra Superior RRHH',
                defaultLabel: activeSectionMeta.label,
              });
            }
          }}
          className={`border-b px-3 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-10 ${
            isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              style={{ color: rrhhHeaderOv?.textColor || rrhhHeaderText }}
              className="md:hidden p-1.5 hover:bg-black/5 rounded-xs cursor-pointer"
              title="Abrir menú lateral"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors shrink-0"
                title="Mostrar barra lateral"
              >
                <PanelLeftOpen className="w-4 h-4" />
                <span>Menú</span>
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0">
              <h1
                style={{ color: rrhhHeaderOv?.textColor || rrhhHeaderText }}
                className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-none truncate"
              >
                <ActiveSectionIcon className="w-4 h-4 shrink-0" />
                <span className="truncate">{activeSectionMeta.label}</span>
              </h1>
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] opacity-70 uppercase font-bold tracking-wider shrink-0">
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{activeSectionMeta.category}</span>
              </span>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="RRHH"
            helpModule="rrhh"
            helpSubTab={activeSection}
            onBackToHub={onClose}
            backLabel={st?.rrhhBackBtnText || 'Volver al Hub'}
            extraMenuItems={
              canOpenAdminRRHH && onOpenAdminPanel
                ? [
                    {
                      label: st?.rrhhAdminBtnText || 'Configurar RRHH en Panel',
                      onClick: onOpenAdminPanel,
                      icon: <Settings className="w-3.5 h-3.5 text-[#5C534A]" />,
                    },
                  ]
                : []
            }
            rightSlot={
              <CustomActionButtonsBar
                buttons={theme?.rrhhCustomButtons}
                fallbackWhatsapp={theme?.whatsappNumber}
                compact
              />
            }
          />
        </header>

        {/* Scrollable Viewport (Full width, compact padding) */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full px-3 py-2.5 sm:px-4 sm:py-3 space-y-4">
        {activeSection === 'checkin' && canUsePersonalRRHH && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Check-in Action Card */}
            <div
              style={{ backgroundColor: rrhhCardBg, borderColor: rrhhCardBorder }}
              className="lg:col-span-5 border rounded-sm shadow-2xs p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#6F6860] block">
                    {st?.rrhhFichajeCardSubtitle || 'Asistencia Diaria con GPS'}
                  </span>
                  <h2 className="text-lg font-black text-[#18231C] uppercase tracking-wide mt-0.5">
                    {fichajeMode === 'exit'
                      ? 'Registrar Salida'
                      : (st?.rrhhFichajeCardTitle || 'Registrar Entrada')}
                  </h2>
                </div>
                <div
                  style={{ backgroundColor: rrhhBtnBg, color: rrhhAccent }}
                  className="text-right px-3 py-1.5 rounded-xs"
                >
                  <div className="font-mono font-black text-base tabular-nums leading-none">
                    <RRHHLiveClock />
                  </div>
                  <div className="font-mono text-[10px] text-[#DCD4C9] mt-1">{todayStr}</div>
                </div>
              </div>

              {/* Entry / Exit Mode Selector */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFichajeMode('entry');
                    setHasChosenFichajeMode(true);
                  }}
                  style={fichajeMode === 'entry' ? { backgroundColor: rrhhBtnBg, color: rrhhBtnText } : undefined}
                  className={`py-2 px-3 rounded-xs text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    fichajeMode === 'entry'
                      ? 'shadow-2xs'
                      : 'text-[#6F6860] hover:text-[#18231C] hover:bg-white'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Entrada</span>
                  {todayEntry && (
                    <span className="text-[9px] font-mono opacity-85">({todayEntry.timeStr.slice(0, 5)})</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFichajeMode('exit');
                    setHasChosenFichajeMode(true);
                  }}
                  style={fichajeMode === 'exit' ? { backgroundColor: rrhhExitBg, color: '#FFFFFF' } : undefined}
                  className={`py-2 px-3 rounded-xs text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    fichajeMode === 'exit'
                      ? 'shadow-2xs'
                      : 'text-[#6F6860] hover:text-[#18231C] hover:bg-white'
                  }`}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Salida</span>
                  {todayExit && (
                    <span className="text-[9px] font-mono opacity-85">({todayExit.timeStr.slice(0, 5)})</span>
                  )}
                </button>
              </div>

              {/* Today's Turn Preview from Calendar */}
              {(() => {
                const bName =
                  todaySchedule.source === 'vacation'
                    ? 'Vacaciones'
                    : todaySchedule.entry.branch || effectiveLegajo.assignedBranch || branchOptions[0] || '';
                const bColor =
                  todaySchedule.source === 'vacation'
                    ? '#059669'
                    : getBranchColor(bName, rrhhConfig.branchColors, configuredBranches);
                return (
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#6F6860] font-semibold">Turno asignado hoy:</span>
                      <span className="font-bold flex items-center gap-1.5 text-[#18231C]">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: bColor }}
                        />
                        <span>{bName}</span>
                      </span>
                    </div>
                    {todaySchedule.source !== 'vacation' && !todaySchedule.entry.isOffDay && (() => {
                      const bObjToday = findConfiguredBranch(bName, configuredBranches);
                      const dayKeyToday = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][nowDate.getDay()] || 'Lun';
                      const rangeLabel =
                        formatScheduleEntryTimeRange(todaySchedule.entry, bObjToday, dayKeyToday) ||
                        `${todaySchedule.entry.startTime || effectiveLegajo.scheduledStart || '08:30'}–${
                          todaySchedule.entry.endTime || effectiveLegajo.scheduledEnd || '17:30'
                        }`;
                      const dayMins = calcScheduleEntryMinutes(
                        todaySchedule.entry,
                        bObjToday,
                        todaySchedule.entry.isCustom ? undefined : effectiveLegajo.dailyHours,
                        dayKeyToday
                      );
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6F6860]">Horario previsto:</span>
                          <strong className="font-mono tabular-nums text-[#18231C] text-right">
                            {rangeLabel} ({formatHoursLabel(dayMins)})
                          </strong>
                        </div>
                      );
                    })()}
                    <div className="flex items-center justify-between">
                      <span className="text-[#6F6860]">Tolerancia llegada:</span>
                      <span className="font-mono text-[#18231C]">
                        {rrhhConfig.lateToleranceMinutes} min
                      </span>
                    </div>
                  </div>
                );
              })()}

              {activeVacation && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs text-xs text-amber-950 flex items-start gap-2">
                  <Palmtree className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block">Tenés vacaciones activas</strong>
                    <span>
                      Del {activeVacation.startDate} al {activeVacation.endDate}.
                    </span>
                  </div>
                </div>
              )}

              {/* GPS Diagnostic & Quick Authorization Card */}
              <div
                className={`p-3 rounded-xs border text-xs space-y-2 ${
                  geoPermission === 'granted' && gpsPreview
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : geoPermission === 'denied' || gpsErrorDetail
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#18231C]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold">
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      GPS:{' '}
                      {geoPermission === 'granted'
                        ? 'Autorizado'
                        : geoPermission === 'denied'
                          ? 'No autorizado / Bloqueado'
                          : geoPermission === 'unsupported'
                            ? 'No soportado'
                            : 'Pendiente de permiso'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={testingGps}
                    onClick={handleTestGps}
                    className="px-2.5 py-1 bg-white hover:bg-neutral-100 border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] cursor-pointer shrink-0"
                  >
                    {testingGps ? 'Probando...' : 'Probar / Autorizar GPS'}
                  </button>
                </div>

                {gpsPreview && (
                  <div className="font-mono text-[11px] text-emerald-800 tabular-nums">
                    Señal activa: {gpsPreview.lat.toFixed(5)}, {gpsPreview.lng.toFixed(5)}
                    {gpsPreview.accuracy ? ` (±${Math.round(gpsPreview.accuracy)}m)` : ''}
                  </div>
                )}

                {(geoPermission === 'denied' || gpsErrorDetail) && (
                  <div className="text-[11px] space-y-1.5 pt-1 border-t border-amber-200">
                    <div className="font-semibold flex items-start gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        {gpsErrorDetail ||
                          'El navegador bloqueó el acceso a la ubicación.'}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-900 leading-relaxed">
                      Para autorizarlo: tocá el ícono de candado/ajustes junto a la URL del navegador →{' '}
                      <strong>Ubicación → Permitir</strong> y recargá la página.
                      {isInIframe &&
                        ' Si estás viendo el sistema dentro de una vista previa embebida, abrilo en una pestaña propia:'}
                    </p>
                    {isInIframe && (
                      <a
                        href={typeof window !== 'undefined' ? window.location.href : '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[11px] font-bold"
                      >
                        <span>Abrir en pestaña nueva para autorizar GPS</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Select Branch */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1.5">
                  {fichajeMode === 'exit' ? '¿De qué local te retirás?' : '¿A qué local llegaste?'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {branchOptions.map((b) => {
                    const active = selectedBranch === b;
                    const bColor = getBranchColor(b, rrhhConfig.branchColors, configuredBranches);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setHasManualBranchSelection(true);
                          setSelectedBranch(b);
                        }}
                        className={`px-3 py-2.5 rounded-xs border text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5 text-center leading-tight ${
                          active
                            ? 'bg-[#18231C] border-[#18231C] text-[#FDB813]'
                            : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#18231C] hover:bg-neutral-100'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs inline-block shrink-0"
                          style={{ backgroundColor: bColor }}
                        />
                        <span>{b}</span>
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const selObj = findConfiguredBranch(selectedBranch, configuredBranches);
                  const hoursStr = selObj?.openingHours?.trim() || selObj?.hours?.trim();
                  if (!hoursStr) return null;
                  return (
                    <p className="mt-1.5 text-[11px] text-[#6F6860]">
                      <strong className="text-[#18231C]">Horario de apertura ({selObj?.name}):</strong>{' '}
                      {hoursStr}
                    </p>
                  );
                })()}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                  Observación opcional (ej: apertura/cierre de caja, trámite)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={fichajeMode === 'exit' ? 'Nota breve de la salida...' : 'Nota breve del ingreso...'}
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none"
                />
              </div>

              <button
                type="button"
                disabled={isRecording}
                onClick={() => handleRegisterFichaje(fichajeMode)}
                style={
                  fichajeMode === 'exit'
                    ? { backgroundColor: rrhhExitBg, color: '#FFFFFF' }
                    : { backgroundColor: rrhhBtnBg, color: rrhhBtnText }
                }
                className="w-full py-3.5 px-4 text-xs font-black uppercase tracking-widest rounded-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 hover:brightness-110 transition-all"
              >
                {isRecording ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registrando GPS y Horario...</span>
                  </>
                ) : fichajeMode === 'exit' ? (
                  <>
                    <LogOut className="w-4 h-4" />
                    <span>Marcar Salida de {selectedBranch}</span>
                  </>
                ) : (
                  <>
                    <MapPin className="w-4 h-4" />
                    <span>{st?.rrhhFichajeBtnText || `Marcar Entrada en ${selectedBranch}`}</span>
                  </>
                )}
              </button>

              {gpsStatusMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{gpsStatusMsg}</span>
                </div>
              )}

              {(lastReceipt || todayEntry || todayExit) && (() => {
                const receipt = lastReceipt || todayExit || todayEntry!;
                return (
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase tracking-wider text-[#18231C]">
                        Resumen de Hoy ({todayStr})
                      </span>
                      <span className="font-mono font-bold text-[#18231C] tabular-nums">
                        {receipt.type === 'exit' ? 'Salida' : 'Entrada'}: {receipt.timeStr} hs
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-white border border-[#ECE5DC] rounded-xs">
                        <span className="text-[#6F6860] block uppercase text-[9px] font-bold">Entrada</span>
                        {todayEntry ? (
                          <strong className="font-mono text-emerald-700">{todayEntry.timeStr} hs · {todayEntry.branch}</strong>
                        ) : (
                          <span className="text-[#8C827A]">Sin registrar</span>
                        )}
                      </div>
                      <div className="p-2 bg-white border border-[#ECE5DC] rounded-xs">
                        <span className="text-[#6F6860] block uppercase text-[9px] font-bold">Salida</span>
                        {todayExit ? (
                          <strong className="font-mono text-[#B9522F]">{todayExit.timeStr} hs · {todayExit.branch}</strong>
                        ) : (
                          <span className="text-[#8C827A]">Pendiente de registro</span>
                        )}
                      </div>
                    </div>
                    {receipt.location ? (
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="font-mono text-[11px] text-[#6F6860] tabular-nums">
                          GPS: {receipt.location.lat.toFixed(5)}, {receipt.location.lng.toFixed(5)}
                        </span>
                        <a
                          href={receipt.location.mapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] font-bold text-[#B9522F] hover:underline flex items-center gap-1"
                        >
                          <span>Ver ubicación</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-700 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{receipt.locationError || 'Sin señal GPS'}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Personal Check-in History */}
            <div
              style={{ backgroundColor: rrhhCardBg, borderColor: rrhhCardBorder }}
              className="lg:col-span-7 border rounded-xs overflow-hidden flex flex-col"
            >
              <div className="px-5 py-4 border-b border-[#DCD4C9] bg-[#FAF8F5] flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-[#18231C] uppercase tracking-wider">
                    Mi Historial de Fichajes
                  </h3>
                  <p className="text-[11px] text-[#6F6860]">
                    Registro verificado de tus últimos fichajes de entrada y salida por sucursal.
                  </p>
                </div>
                <span className="px-2.5 py-1 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold tabular-nums">
                  {myCheckIns.length}
                </span>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
                    <tr>
                      <th className="py-2.5 px-4">Fecha & Hora</th>
                      <th className="py-2.5 px-3">Tipo</th>
                      <th className="py-2.5 px-3">Local</th>
                      <th className="py-2.5 px-3">Estado</th>
                      <th className="py-2.5 px-4 text-right">Ubicación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD4C9]">
                    {myCheckIns.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-[#6F6860]">
                          Todavía no registraste fichajes. Marcá tu entrada o salida desde el panel izquierdo.
                        </td>
                      </tr>
                    ) : (
                      myCheckIns.slice(0, 30).map((chk) => {
                        const bColor = getBranchColor(
                          chk.branch,
                          rrhhConfig.branchColors,
                          configuredBranches
                        );
                        const isExit = chk.type === 'exit';
                        return (
                          <tr key={chk.id} className="hover:bg-[#FAF8F5]/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums">
                              <span className="font-bold text-[#18231C]">{chk.dateStr}</span>{' '}
                              <span className="text-[#B9522F] font-bold">{chk.timeStr} hs</span>
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase border ${
                                  isExit
                                    ? 'bg-orange-50 border-orange-300 text-orange-900'
                                    : 'bg-sky-50 border-sky-300 text-sky-900'
                                }`}
                              >
                                {isExit ? <LogOut className="w-2.5 h-2.5" /> : <LogIn className="w-2.5 h-2.5" />}
                                <span>{isExit ? 'Salida' : 'Entrada'}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#18231C]">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-xs inline-block"
                                  style={{ backgroundColor: bColor }}
                                />
                                {chk.branch}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              {chk.isUnscheduled ? (
                                <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded-xs text-[10px] font-bold border bg-neutral-100 border-neutral-300 text-neutral-600">
                                  Sin horario cargado
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex whitespace-nowrap px-2 py-0.5 rounded-xs text-[10px] font-bold border ${
                                    chk.status === 'on_time'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : chk.status === 'late' || chk.status === 'early_exit'
                                        ? 'bg-red-50 border-red-300 text-red-800'
                                        : 'bg-amber-50 border-amber-300 text-amber-800'
                                  }`}
                                >
                                  {chk.status === 'on_time'
                                    ? isExit
                                      ? chk.isSplitShift && chk.shiftBlock === 1
                                        ? 'Salida 1er turno'
                                        : 'Jornada cumplida'
                                      : chk.isSplitShift && chk.shiftBlock === 2
                                        ? 'En horario (2do turno)'
                                        : 'En horario'
                                    : chk.status === 'late'
                                      ? `Tarde (+${chk.lateMinutes || 0}m)`
                                      : chk.status === 'early_exit'
                                        ? `Salida ant. (-${chk.earlyLeaveMinutes || 0}m)`
                                        : 'Otro local'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {chk.location ? (
                                <a
                                  href={chk.location.mapsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#18231C] hover:text-[#B9522F]"
                                >
                                  <MapPin className="w-3 h-3 text-[#B9522F]" />
                                  <span className="font-mono">
                                    {chk.location.lat.toFixed(4)}, {chk.location.lng.toFixed(4)}
                                  </span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-[11px] text-[#6F6860]">Sin GPS</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'my_legajo' && canUsePersonalRRHH && (
          <div className="space-y-6">
            {/* Color-Coded Monthly Work Schedule & Branch Calendar */}
            <RRHHScheduleCalendar
              legajo={effectiveLegajo}
              config={rrhhConfig}
              branches={configuredBranches}
              editable={false}
              viewedMonthDate={viewedScheduleMonth}
              onViewedMonthChange={setViewedScheduleMonth}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Self-Editable Dynamic Legajo Form */}
              <form
                onSubmit={handleSaveMyLegajo}
                className="lg:col-span-7 bg-white border border-[#DCD4C9] rounded-xs p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-3">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#B9522F]" />
                    <h3 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
                      Mi Legajo Personal
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-[#6F6860]">Completitud:</span>
                    <div className="w-24 h-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all"
                        style={{ width: `${legajoCompletion.pct}%` }}
                      />
                    </div>
                    <strong className="font-mono tabular-nums text-[#18231C]">
                      {legajoCompletion.filled}/{legajoCompletion.total}
                    </strong>
                  </div>
                </div>

                {/* Fixed Administrative Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6F6860] block">
                      Colaborador
                    </span>
                    <strong className="text-[#18231C]">{effectiveLegajo.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6F6860] block">
                      Email
                    </span>
                    <strong className="font-mono text-[#18231C]">{effectiveLegajo.email}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6F6860] block">
                      Puesto / Cargo
                    </span>
                    <strong className="text-[#18231C]">
                      {effectiveLegajo.position || 'Operador Pampero'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6F6860] block">
                      Local Base & Horario
                    </span>
                    {(() => {
                      const viewedMonthIso = `${viewedScheduleMonth.getFullYear()}-${String(
                        viewedScheduleMonth.getMonth() + 1
                      ).padStart(2, '0')}`;
                      const refDateForSummary =
                        viewedMonthIso === todayStr.slice(0, 7)
                          ? todayStr
                          : `${viewedMonthIso}-01`;
                      const baseSummary = formatLegajoBaseScheduleSummary(
                        effectiveLegajo,
                        configuredBranches,
                        refDateForSummary
                      );
                      return (
                        <strong className="text-[#B9522F] font-mono tabular-nums">
                          {baseSummary.branchName || effectiveLegajo.assignedBranch || branchOptions[0] || ''} ·{' '}
                          {baseSummary.rangeLabel} ({baseSummary.hoursLabel}/día)
                        </strong>
                      );
                    })()}
                  </div>
                </div>

                {/* Per-Day Weekly Schedule Summary (Read-Only for Employee, synced with Calendar Month) */}
                <LegajoWeeklyScheduleEditor
                  legajo={effectiveLegajo}
                  branches={configuredBranches}
                  readOnly
                  selectedMonthIso={`${viewedScheduleMonth.getFullYear()}-${String(
                    viewedScheduleMonth.getMonth() + 1
                  ).padStart(2, '0')}`}
                  onSelectedMonthChange={(mIso) => {
                    const m = /^(\d{4})-(\d{2})/.exec(mIso);
                    if (m) setViewedScheduleMonth(new Date(Number(m[1]), Number(m[2]) - 1, 1));
                  }}
                />

                {/* Configurable Custom Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {activeFields.map((fld) => {
                    const canEditField =
                      rrhhConfig.allowEmployeeSelfEditLegajo && fld.employeeEditable;
                    const value = legajoDraftValues[fld.key] || '';

                    return (
                      <div
                        key={fld.id}
                        className={fld.type === 'textarea' ? 'sm:col-span-2' : ''}
                      >
                        <label className="flex items-center justify-between font-bold text-[#18231C] mb-1">
                          <span>
                            {fld.label}
                            {fld.required && <span className="text-[#B9522F]"> *</span>}
                          </span>
                          {!canEditField && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#6F6860]"
                              title="Solo editable por administración RRHH"
                            >
                              <Lock className="w-3 h-3" />
                              <span>RRHH</span>
                            </span>
                          )}
                        </label>

                        {fld.type === 'select' ? (
                          <select
                            disabled={!canEditField}
                            required={canEditField && fld.required}
                            value={value}
                            onChange={(e) =>
                              setLegajoDraftValues((prev) => ({
                                ...prev,
                                [fld.key]: e.target.value,
                              }))
                            }
                            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none disabled:opacity-70 cursor-pointer"
                          >
                            <option value="">Seleccionar...</option>
                            {(fld.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : fld.type === 'textarea' ? (
                          <textarea
                            rows={2}
                            disabled={!canEditField}
                            required={canEditField && fld.required}
                            value={value}
                            onChange={(e) =>
                              setLegajoDraftValues((prev) => ({
                                ...prev,
                                [fld.key]: e.target.value,
                              }))
                            }
                            placeholder={fld.placeholder || ''}
                            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none disabled:opacity-70"
                          />
                        ) : (
                          <input
                            type={fld.type}
                            disabled={!canEditField}
                            required={canEditField && fld.required}
                            value={value}
                            onChange={(e) =>
                              setLegajoDraftValues((prev) => ({
                                ...prev,
                                [fld.key]: e.target.value,
                              }))
                            }
                            placeholder={fld.placeholder || (canEditField ? 'Completar...' : '—')}
                            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none disabled:opacity-70"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {rrhhConfig.allowEmployeeSelfEditLegajo && (
                  <div className="pt-2 border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
                    {legajoSaveMsg ? (
                      <div className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{legajoSaveMsg}</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#6F6860]">
                        Podés actualizar tus datos personales directamente desde aquí.
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={savingMyLegajo}
                      className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingMyLegajo ? 'Guardando...' : 'Guardar Mis Datos'}</span>
                    </button>
                  </div>
                )}
              </form>

              {/* Vacations Card */}
              <div className="lg:col-span-5 bg-white border border-[#DCD4C9] rounded-sm shadow-2xs p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-[#DCD4C9] pb-3">
                  <Palmtree className="w-4 h-4 text-[#18231C]" />
                  <h3 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
                    Mis Vacaciones Registradas
                  </h3>
                </div>
                {!effectiveLegajo.vacations || effectiveLegajo.vacations.length === 0 ? (
                  <p className="text-xs text-[#6F6860] py-6 text-center">
                    No tenés períodos de vacaciones cargados actualmente.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {effectiveLegajo.vacations.map((v) => (
                      <div
                        key={v.id}
                        className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-mono font-bold text-[#18231C] tabular-nums">
                            {v.startDate} → {v.endDate}
                          </div>
                          {v.notes && (
                            <div className="text-[11px] text-[#6F6860] mt-0.5">{v.notes}</div>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-[#18231C] block">
                            {v.daysCount} días
                          </span>
                          <span className="text-[10px] font-bold uppercase text-emerald-700">
                            {v.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeSection === 'team_schedules' && canEditTeamSchedules && (
          <AdminRRHHTab
            userSession={userSession}
            branches={branches}
            embeddedInHub
            initialSubTab="calendar"
            schedulesOnly={!isAdmin && !canManageRRHH(userSession)}
          />
        )}

        {activeSection === 'payroll' && isAdmin && (
          <RRHHPayrollTab
            userSession={userSession}
            branches={branches}
            legajos={legajos}
          />
        )}
          </div>
        </div>
      </div>
    </div>
  );
};
