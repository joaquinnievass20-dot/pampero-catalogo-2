import React, { useState, useEffect, useRef } from 'react';
import { LeadVisit, ObservationHistoryEntry, ThemeConfig, UserSession } from '../../types';
import { 
  saveLeadVisit, 
  deleteLeadVisit, 
  subscribeToLeadVisits,
  subscribeToKanbanColumns, 
  DEFAULT_VISIT_COLUMNS, 
  KanbanColumnConfig,
  getNextStructuredTrackingCode,
  isValidStructuredTrackingCode,
  ensureVisitsHaveStructuredTrackingCodes,
  upsertObservationReminderCalendarEvent,
  recordAuditLog,
} from '../../services/firebase';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import { CompanyDirectorySelector } from '../shared/CompanyDirectorySelector';
import { 
  Plus, 
  Search, 
  Filter, 
  Building2, 
  User, 
  Phone, 
  Mail, 
  Calendar, 
  ArrowRight, 
  Trash2, 
  Edit3, 
  Eye,
  MapPin,
  ExternalLink,
  CheckCircle,
  X,
  Save,
  MessageCircle,
  Clock,
  Sparkles,
  Layers,
  ArrowRightCircle,
  Download,
  Upload,
  CheckCircle2,
  Bell,
  MessageSquarePlus,
  ArrowUp,
  ArrowDown,
  Lock,
  Archive,
  RotateCcw,
  Star,
  AlertTriangle,
  Tag,
  SlidersHorizontal,
  Ban,
} from 'lucide-react';
import { ActionDropdownMenu } from '../shared/ActionDropdownMenu';
import { EditableZone } from '../shared/VisualEditorContext';
import { exportVisitsToExcel, importVisitsFromExcel } from '../../utils/kanbanExcelUtils';
import { normalizeLeadVisit } from '../../utils/crmNormalizers';
import { CRMObservationsModal } from './CRMObservationsModal';
import { CRMRejectReasonModal } from './CRMRejectReasonModal';
import {
  applyVisitRejectionState,
  clearVisitRejectionState,
  getVisitRejectionReason,
  isVisitActiveOnBoard,
  isVisitInHistory,
  isVisitRejected,
  matchesRejectionFilter,
  RejectionFilterMode,
} from '../../utils/crmRejection';
import { CompactFilterBar, ActiveFilterChip } from './CompactFilterBar';
import { HistoryFolderBrowser } from './HistoryFolderBrowser';
import { buildDateBranchHistoryFolders, REJECTED_HISTORY_FOLDER_KEY } from '../../utils/historyFolders';
import {
  matchesVisitFilters,
  VisitDelayFilter,
  VisitBlockFilter,
  VisitContactFilter,
} from '../../utils/crmFilterHelpers';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { branchMatches, formatCompactBranchLabel } from '../../utils/rrhhBranches';
import {
  useIndividualCollaborators,
  isBranchAccountName,
  isBranchAccountSession,
  ensureBranchOperatorSession,
  requestBranchOperatorUnlock,
} from '../../utils/staffHelpers';
import {
  buildSyncedSellerFilterOptions,
  sellerMatchesFilter,
} from '../../utils/teamAccountsRules';

interface CRMVisitsTabProps {
  visits: LeadVisit[];
  accentColor: string;
  userSession?: UserSession | null;
  crmScope?: 'all' | 'branch_only' | 'own_only';
  isHeadquartersUser?: boolean;
  assignedBranch?: string;
  assignedSellerName?: string;
  activeOperatorName?: string;
  collaboratorOptions?: string[];
  onPromoteToCompanies?: (visit: LeadVisit) => void | Promise<void>;
  onVisitsUpdated?: (visits: LeadVisit[]) => void;
  theme?: ThemeConfig;
  externalSubTab?: 'active' | 'history';
  onExternalSubTabChange?: (next: 'active' | 'history') => void;
}

export type VisitKanbanStep = 'primer_contacto' | 'reunion' | 'previo_cotizacion' | 'convertida';

export const VISIT_COLUMNS: { id: VisitKanbanStep; label: string; description: string; color: string; bgColor: string }[] = [
  { 
    id: 'primer_contacto', 
    label: '1. Primer Contacto', 
    description: 'Contacto inicial telefónico, WhatsApp o prospección',
    color: '#3B82F6', 
    bgColor: '#EFF6FF' 
  },
  { 
    id: 'reunion', 
    label: '2. Reunión / Visita', 
    description: 'Visita en planta/oficina o presentación en local',
    color: '#8B5CF6', 
    bgColor: '#F5F3FF' 
  },
  { 
    id: 'previo_cotizacion', 
    label: '3. Previo a Cotización', 
    description: 'Relevamiento de prendas, talles y muestras físicas',
    color: '#F97316', 
    bgColor: '#FFF7ED' 
  },
  { 
    id: 'convertida', 
    label: '4. Pasado a Seguimiento', 
    description: 'Avanzado con éxito al tablero de Seguimiento Empresas',
    color: '#10B981', 
    bgColor: '#ECFDF5' 
  },
];

export const CRMVisitsTab: React.FC<CRMVisitsTabProps> = ({
  visits,
  accentColor,
  userSession = null,
  crmScope = 'all',
  isHeadquartersUser = false,
  assignedBranch = '',
  assignedSellerName = '',
  activeOperatorName = '',
  collaboratorOptions: collaboratorOptionsProp,
  onPromoteToCompanies,
  onVisitsUpdated,
  theme,
  externalSubTab,
  onExternalSubTabChange,
}) => {
  const st = theme?.siteTexts;
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();
  const {
    collaborators: hookCollaborators,
    employees,
    staffAccounts,
    activeOperator: hookActiveOperator,
  } = useIndividualCollaborators();
  const isBranchPC = isBranchAccountSession(userSession, employees);
  const resolvedActiveOperator = isBranchPC ? (activeOperatorName || hookActiveOperator || '').trim() : '';
  const resolvedCollaboratorOptions = React.useMemo(() => {
    const set = new Map<string, string>();
    [...(collaboratorOptionsProp || []), ...hookCollaborators].forEach((n) => {
      const clean = fixUtf8Encoding(String(n || '').trim());
      if (clean && !set.has(clean.toLowerCase())) set.set(clean.toLowerCase(), clean);
    });
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [collaboratorOptionsProp, hookCollaborators]);
  const [columns, setColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_visits_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(sanitizeObjectEncoding);
        }
      }
    } catch {}
    return DEFAULT_VISIT_COLUMNS.map(sanitizeObjectEncoding);
  });

  const [localVisits, setLocalVisits] = useState<LeadVisit[]>(() =>
    (Array.isArray(visits) ? visits : []).map((v, idx) => normalizeLeadVisit(v, idx))
  );

  // Sync prop updates safely without infinite re-renders
  useEffect(() => {
    if (Array.isArray(visits)) {
      const normalized = visits.map((v, idx) => normalizeLeadVisit(v, idx));
      setLocalVisits((prev) => {
        if (prev.length === normalized.length) {
          const hasDiff = normalized.some((v, idx) => {
            const p = prev[idx];
            return (
              !p ||
              p.id !== v.id ||
              p.status !== v.status ||
              p.updatedAt !== v.updatedAt ||
              p.phone !== v.phone ||
              Boolean(p.archivedToHistory) !== Boolean(v.archivedToHistory) ||
              p.promotedOrderId !== v.promotedOrderId
            );
          });
          if (!hasDiff) return prev;
        }
        return normalized;
      });
    }
  }, [visits]);

  // Real-time Firestore onSnapshot for crm_leads_visitas (only if not provided by parent)
  useEffect(() => {
    if (Array.isArray(visits) && visits.length > 0) {
      return () => {};
    }
    const unsub = subscribeToLeadVisits((updated) => {
      if (Array.isArray(updated)) {
        const normalized = updated.map((v, idx) => normalizeLeadVisit(v, idx));
        setLocalVisits((prev) => {
          if (prev.length === normalized.length) {
            const hasDiff = normalized.some((v, idx) => {
              const p = prev[idx];
              return (
                !p ||
                p.id !== v.id ||
                p.status !== v.status ||
                p.updatedAt !== v.updatedAt ||
                p.phone !== v.phone ||
                Boolean(p.archivedToHistory) !== Boolean(v.archivedToHistory) ||
                p.promotedOrderId !== v.promotedOrderId
              );
            });
            if (!hasDiff) return prev;
          }
          return normalized;
        });
      }
    });
    return () => {
      unsub();
    };
  }, [visits]);

  useEffect(() => {
    const unsub = subscribeToKanbanColumns((data) => {
      if (Array.isArray(data.visits) && data.visits.length > 0) {
        setColumns(data.visits.map(sanitizeObjectEncoding));
      }
    });
    return () => unsub();
  }, []);

  const [sellerFilter, setSellerFilter] = useState('todos');
  const [branchFilter, setBranchFilter] = useState('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [visitTagFilter, setVisitTagFilter] = useState('todos');
  const [visitDelayFilter, setVisitDelayFilter] = useState<VisitDelayFilter>('all');
  const [visitBlockFilter, setVisitBlockFilter] = useState<VisitBlockFilter>('all');
  const [visitStageFilter, setVisitStageFilter] = useState('todas');
  const [visitContactFilter, setVisitContactFilter] = useState<VisitContactFilter>('all');
  const [visitRejectionFilter, setVisitRejectionFilter] = useState<RejectionFilterMode>('todos');
  const [rejectingVisit, setRejectingVisit] = useState<LeadVisit | null>(null);
  const [requestedVisitHistoryFolder, setRequestedVisitHistoryFolder] = useState<{
    key: string;
    nonce: number;
  } | null>(null);
  const [compactView, setCompactView] = useState(false);
  const [visitSubTab, setVisitSubTabState] = useState<'active' | 'history'>(externalSubTab || 'active');
  useEffect(() => {
    if (externalSubTab && externalSubTab !== visitSubTab) {
      setVisitSubTabState(externalSubTab);
    }
  }, [externalSubTab, visitSubTab]);
  const setVisitSubTab = React.useCallback(
    (next: 'active' | 'history') => {
      setVisitSubTabState(next);
      onExternalSubTabChange?.(next);
    },
    [onExternalSubTabChange]
  );
  const [showModal, setShowModal] = useState(false);
  const [editingVisit, setEditingVisit] = useState<LeadVisit | null>(null);
  const [viewingVisit, setViewingVisit] = useState<LeadVisit | null>(null);
  const [confirmDeleteVisitId, setConfirmDeleteVisitId] = useState<string | null>(null);
  const [showVisitObsModal, setShowVisitObsModal] = useState(false);
  const [colSortDir, setColSortDir] = useState<Record<string, 'desc' | 'asc'>>({});
  const [draggedVisitId, setDraggedVisitId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [excelNotice, setExcelNotice] = useState<string | null>(null);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [isExcelProcessing, setIsExcelProcessing] = useState(false);
  const fileInputVisitsRef = React.useRef<HTMLInputElement>(null);
  const backfilledVisitIdsRef = useRef<Set<string>>(new Set());
  const localVisitsRef = useRef<LeadVisit[]>(localVisits);
  localVisitsRef.current = localVisits;

  const commitVisitsUpdate = React.useCallback(
    (updater: (prev: LeadVisit[]) => LeadVisit[]) => {
      const next = updater(localVisitsRef.current);
      localVisitsRef.current = next;
      setLocalVisits(next);
      if (onVisitsUpdated) {
        onVisitsUpdated(next);
      }
    },
    [onVisitsUpdated]
  );

  // Centralizar TODAS las visitas (incluidas iniciales/generales sin código estructurado)
  useEffect(() => {
    const missing = localVisits.filter(
      (v) => v && v.id && !isValidStructuredTrackingCode(v.trackingCode) && !backfilledVisitIdsRef.current.has(v.id)
    );
    if (missing.length === 0) return;
    missing.forEach((v) => backfilledVisitIdsRef.current.add(v.id));

    let cancelled = false;
    ensureVisitsHaveStructuredTrackingCodes(localVisits).then((enriched) => {
      if (cancelled) return;
      localVisitsRef.current = enriched;
      setLocalVisits(enriched);
      if (onVisitsUpdated) onVisitsUpdated(enriched);
    }).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [localVisits, onVisitsUpdated]);

  // Lista sincronizada con cuentas personales activas y sucursales configuradas (sin cuentas fantasma)
  const sellerOptions = React.useMemo(
    () =>
      buildSyncedSellerFilterOptions({
        staffAccounts,
        configuredBranchNames,
        includeBranches: true,
      }),
    [staffAccounts, configuredBranchNames]
  );

  const handleExportVisits = () => {
    exportVisitsToExcel(localVisits);
  };

  const handleImportVisits = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExcelProcessing(true);
    setExcelError(null);
    setExcelNotice(null);
    try {
      const res = await importVisitsFromExcel(file, localVisits, columns);
      const safeVisits = (res.visits || []).map((v, idx) => normalizeLeadVisit(v, idx));
      setLocalVisits(safeVisits);
      if (onVisitsUpdated) onVisitsUpdated(safeVisits);
      setExcelNotice(`¡Visitas actualizadas con éxito! ${res.updatedCount} actualizadas, ${res.newCount} nuevas en Firestore.`);
      setTimeout(() => setExcelNotice(null), 7000);
    } catch (err: any) {
      const msg = err?.message || String(err) || 'Error desconocido al leer el archivo Excel.';
      setExcelError(`No se pudo procesar el Excel: ${msg}`);
    } finally {
      setIsExcelProcessing(false);
      if (fileInputVisitsRef.current) fileInputVisitsRef.current.value = '';
    }
  };

  // Form states
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [companyLocation, setCompanyLocation] = useState('');
  const [locationUrl, setLocationUrl] = useState('');
  const [seller, setSeller] = useState(assignedSellerName || '');
  const [secondaryCollaborator, setSecondaryCollaborator] = useState('');
  const [branch, setBranch] = useState(() => configuredBranchNames[0] || 'Pampero Maipú');
  const [step, setStep] = useState<VisitKanbanStep>('primer_contacto');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [objective, setObjective] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [nextStepDate, setNextStepDate] = useState('');
  const [estimatedUnits, setEstimatedUnits] = useState('');
  const [notes, setNotes] = useState('');
  const [visitBlockReason, setVisitBlockReason] = useState('');
  const [visitTagsInput, setVisitTagsInput] = useState('');
  const [observationDate, setObservationDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [reminderDate, setReminderDate] = useState('');
  const [reminderTime, setReminderTime] = useState('');
  const [reminderNote, setReminderNote] = useState('');
  const [generateReminder, setGenerateReminder] = useState(false);

  // Normalize visit step dynamically
  const getVisitStep = (v: LeadVisit): string => {
    const raw = (v as any).columnId || (v as any).step || (v as any).kanbanStep;
    if (raw && columns.some((c) => c.id === raw)) {
      return raw;
    }
    if (raw === 'primer_contacto' || raw === 'reunion' || raw === 'previo_cotizacion' || raw === 'convertida') {
      return raw;
    }
    // Fallback from legacy LeadVisitStatus
    if (v.status === 'programada') return columns[0]?.id || 'primer_contacto';
    if (v.status === 'realizada') return columns[1]?.id || 'reunion';
    if (v.status === 'presupuesto_enviado') return columns[2]?.id || 'previo_cotizacion';
    if (v.status === 'cerrada') return columns[columns.length - 1]?.id || 'convertida';
    return columns[0]?.id || 'primer_contacto';
  };

  const openNewModal = (defaultStep?: string) => {
    const targetStep = defaultStep || columns[0]?.id || 'primer_contacto';
    const todayIso = new Date().toISOString().split('T')[0];
    setEditingVisit(null);
    setCompanyName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setCompanyLocation('');
    setLocationUrl('');
    setSeller(assignedSellerName || resolvedCollaboratorOptions[0] || '');
    setSecondaryCollaborator(resolvedActiveOperator || '');
    setBranch(
      assignedBranch && assignedBranch.toLowerCase() !== 'todas'
        ? resolveConfiguredBranch(assignedBranch, true)
        : configuredBranchNames[0] || 'Pampero Maipú'
    );
    setStep(targetStep as any);
    setDate(todayIso);
    setObjective('');
    setNextStep('');
    setNextStepDate('');
    setEstimatedUnits('');
    setNotes('');
    setVisitBlockReason('');
    setVisitTagsInput('');
    setObservationDate(todayIso);
    setReminderDate('');
    setReminderTime('');
    setReminderNote('');
    setGenerateReminder(false);
    setShowModal(true);
  };

  const openEditModal = (v: LeadVisit) => {
    setEditingVisit(v);
    setCompanyName(v.companyName || '');
    setContactName(v.contactName || '');
    setPhone(v.phone || '');
    setEmail(v.email || '');
    setCompanyLocation(v.companyLocation || '');
    setLocationUrl(v.locationUrl || '');
    setSeller(v.seller || 'Sin asignar');
    setSecondaryCollaborator(v.secondaryCollaborator || '');
    setBranch(resolveConfiguredBranch(v.branch, false));
    setStep(getVisitStep(v) as any);
    setDate(v.date || new Date().toISOString().split('T')[0]);
    setObjective(v.objective || '');
    setNextStep(v.nextStep || '');
    setNextStepDate(v.nextStepDate || '');
    setEstimatedUnits(v.estimatedUnits ? String(v.estimatedUnits) : '');
    setNotes(v.notes || '');
    setVisitBlockReason(v.blockReason || '');
    setVisitTagsInput(Array.isArray(v.tags) ? v.tags.join(', ') : '');
    setObservationDate(v.observationDate || new Date().toISOString().split('T')[0]);
    setReminderDate(v.reminderDate || '');
    setReminderTime(v.reminderTime || '');
    setReminderNote(v.reminderNote || '');
    setGenerateReminder(Boolean(v.reminderDate));
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para guardar esta visita comercial.'
    );
    if (!auth.ok) return;

    const verifiedCollab = isBranchPC && auth.operatorName ? auth.operatorName : '';

    const chosenStep = step || columns[0]?.id || 'primer_contacto';
    // Los 4 dígitos DDMM corresponden a la fecha de alta en el sistema (createdAt o fecha actual), nunca a la fecha futura de visita
    const regDateObj = editingVisit?.createdAt ? new Date(editingVisit.createdAt) : new Date();
    const validRegDate = !Number.isNaN(regDateObj.getTime()) ? regDateObj : new Date();
    const resolvedTracking =
      editingVisit?.trackingCode && isValidStructuredTrackingCode(editingVisit.trackingCode)
        ? editingVisit.trackingCode
        : await getNextStructuredTrackingCode('empresa', resolveConfiguredBranch(branch, false), validRegDate);

    const visitId = editingVisit ? editingVisit.id : `VIS-${Date.now()}`;
    const activeReminderDate = generateReminder && reminderDate.trim() ? reminderDate.trim() : undefined;
    const activeReminderTime = generateReminder && reminderTime.trim() ? reminderTime.trim() : undefined;
    const activeReminderNote =
      generateReminder && (reminderNote.trim() || notes.trim())
        ? (reminderNote.trim() || notes.trim())
        : undefined;

    const prevHistory: ObservationHistoryEntry[] = Array.isArray(editingVisit?.observationHistory)
      ? editingVisit!.observationHistory!
      : [];
    const cleanNotes = notes.trim();
    const notesChanged = cleanNotes && cleanNotes !== (editingVisit?.notes || '').trim();
    const reminderAdded = activeReminderDate && activeReminderDate !== (editingVisit?.reminderDate || '');
    const nextHistory: ObservationHistoryEntry[] =
      notesChanged || reminderAdded
        ? [
            {
              id: `obs-${Date.now()}`,
              observationDate: observationDate || new Date().toISOString().split('T')[0],
              text: cleanNotes || activeReminderNote || 'Recordatorio programado',
              reminderDate: activeReminderDate,
              reminderTime: activeReminderTime,
              author: verifiedCollab || seller.trim() || 'Equipo Pampero',
              createdAt: new Date().toISOString(),
            },
            ...prevHistory,
          ]
        : prevHistory;

    const updatedVisit: LeadVisit = sanitizeObjectEncoding({
      id: visitId,
      trackingCode: resolvedTracking,
      companyName: companyName.trim(),
      contactName: contactName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      companyLocation: companyLocation.trim() || undefined,
      locationUrl: locationUrl.trim() || undefined,
      seller: seller.trim() || 'Sin asignar',
      secondaryCollaborator: verifiedCollab || secondaryCollaborator.trim() || resolvedActiveOperator || undefined,
      registeredByBranchAccount: isBranchPC || isBranchAccountName(seller, employees)
        ? (seller.trim() || userSession?.name || userSession?.email)
        : editingVisit?.registeredByBranchAccount,
      branch,
      status: (chosenStep === 'convertida' ? 'cerrada' : chosenStep === 'previo_cotizacion' ? 'presupuesto_enviado' : chosenStep === 'reunion' ? 'realizada' : 'programada') as any,
      columnId: chosenStep,
      step: chosenStep,
      kanbanStep: chosenStep,
      objective: objective.trim(),
      nextStep: nextStep.trim(),
      nextStepDate: nextStepDate.trim() || undefined,
      estimatedUnits: estimatedUnits ? Number(estimatedUnits) : undefined,
      notes: cleanNotes,
      blockReason: visitBlockReason.trim() || undefined,
      tags: visitTagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      observationDate: cleanNotes || activeReminderDate ? (observationDate || new Date().toISOString().split('T')[0]) : undefined,
      reminderDate: activeReminderDate,
      reminderTime: activeReminderTime,
      reminderNote: activeReminderNote,
      observationHistory: nextHistory.length > 0 ? nextHistory : undefined,
      date,
      createdAt: editingVisit ? editingVisit.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Immediate local React state & parent state update (so Calendar & Overview reflect instantly)
    commitVisitsUpdate((prev) => [updatedVisit, ...prev.filter((v) => v.id !== updatedVisit.id)]);

    try {
      await saveLeadVisit(updatedVisit);
      await upsertObservationReminderCalendarEvent('visit', {
        sourceId: visitId,
        title: `${updatedVisit.companyName}${updatedVisit.trackingCode ? ` (${updatedVisit.trackingCode})` : ''}`,
        reminderDate: activeReminderDate || '',
        reminderTime: activeReminderTime,
        reminderNote: activeReminderNote || cleanNotes,
        branch: updatedVisit.branch,
        seller: updatedVisit.seller,
        createdBy: updatedVisit.seller,
      });
    } catch (err) {
      console.error('Error guardando visita:', err);
    }

    // If promoted to 'convertida', move automatically to Seguimiento empresas (sin borrar de historial)
    if (chosenStep === 'convertida') {
      if (onPromoteToCompanies) {
        await onPromoteToCompanies(updatedVisit);
      } else {
        const archivedFallback: LeadVisit = sanitizeObjectEncoding({
          ...updatedVisit,
          archivedToHistory: true,
          archivedAt: updatedVisit.archivedAt || new Date().toISOString(),
          status: 'cerrada',
        });
        commitVisitsUpdate((prev) => [archivedFallback, ...prev.filter((v) => v.id !== archivedFallback.id)]);
        saveLeadVisit(archivedFallback).catch(() => {});
      }
    }

    setShowModal(false);
  };

  // Move visit to next or specific step
  const handleMoveStep = async (visit: LeadVisit, nextTargetStep: VisitKanbanStep) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para mover esta visita de etapa.'
    );
    if (!auth.ok) return;

    const updated: LeadVisit = sanitizeObjectEncoding({
      ...visit,
      status: (nextTargetStep === 'convertida' ? 'cerrada' : nextTargetStep === 'previo_cotizacion' ? 'presupuesto_enviado' : nextTargetStep === 'reunion' ? 'realizada' : 'programada') as any,
      columnId: nextTargetStep,
      step: nextTargetStep,
      kanbanStep: nextTargetStep,
      ...(isBranchPC && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
      updatedAt: new Date().toISOString(),
    });

    // Immediate optimistic local update + parent state sync
    commitVisitsUpdate((prev) => [updated, ...prev.filter((v) => v.id !== updated.id)]);

    try {
      await saveLeadVisit(updated);
    } catch (err) {
      console.error('Error al mover paso de visita:', err);
    }

    // If it reaches step 4 ('convertida'), move automatically to "Seguimiento empresas" and preserve in Historial Visitas
    if (nextTargetStep === 'convertida') {
      if (onPromoteToCompanies) {
        await onPromoteToCompanies(updated);
      } else {
        const archivedFallback: LeadVisit = sanitizeObjectEncoding({
          ...updated,
          archivedToHistory: true,
          archivedAt: updated.archivedAt || new Date().toISOString(),
          status: 'cerrada',
        });
        commitVisitsUpdate((prev) => [archivedFallback, ...prev.filter((v) => v.id !== archivedFallback.id)]);
        saveLeadVisit(archivedFallback).catch(() => {});
      }
    }
  };

  const handleArchiveToHistory = async (visit: LeadVisit) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para guardar esta visita en el Historial.'
    );
    if (!auth.ok) return;

    const now = new Date().toISOString();
    const lastColId = (columns[columns.length - 1]?.id || 'convertida') as VisitKanbanStep;
    const archived: LeadVisit = sanitizeObjectEncoding({
      ...visit,
      archivedToHistory: true,
      archivedAt: visit.archivedAt || now,
      restoredFromHistory: false,
      status: 'cerrada',
      columnId: lastColId,
      step: lastColId,
      kanbanStep: lastColId,
      updatedAt: now,
    });

    commitVisitsUpdate((prev) => [archived, ...prev.filter((v) => v.id !== archived.id)]);
    try {
      await saveLeadVisit(archived);
      setExcelNotice(`Visita de ${fixUtf8Encoding(archived.companyName)} ocultada en Historial Visitas (sin borrarse).`);
      setTimeout(() => setExcelNotice(null), 4000);
    } catch (err) {
      console.error('Error archivando visita comercial:', err);
    }
  };

  const handleDelete = async (id: string) => {
    const target = localVisits.find((v) => v.id === id);
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para eliminar definitivamente esta visita comercial.'
    );
    if (!auth.ok) return;

    setConfirmDeleteVisitId(null);
    if (viewingVisit?.id === id) {
      setViewingVisit(null);
    }

    // Immediate local + parent state update
    commitVisitsUpdate((prev) => prev.filter((v) => v.id !== id));
    try {
      const res = await deleteLeadVisit(id);
      if (res.success) {
        setExcelNotice(
          `Visita de ${fixUtf8Encoding(target?.companyName || 'empresa')} eliminada definitivamente.`
        );
        setTimeout(() => setExcelNotice(null), 4000);
      } else {
        setExcelError(`No se pudo eliminar la visita de la nube: ${res.error || 'Error desconocido'}`);
      }
    } catch (err) {
      console.error('Error al eliminar visita comercial:', err);
      setExcelError('Error al eliminar la visita comercial.');
    }
  };

  // Drag and drop handlers
  const handleDragStart = (id: string) => {
    setDraggedVisitId(id);
  };

  const handleDrop = async (targetStep: VisitKanbanStep) => {
    const visitId = draggedVisitId;
    setDraggedVisitId(null);
    setDragOverCol(null);
    if (!visitId) return;
    const v = localVisits.find((item) => item.id === visitId);
    if (v) {
      await handleMoveStep(v, targetStep);
    }
  };

  const availableVisitTags = React.useMemo(() => {
    const map = new Map<string, string>();
    localVisits.forEach((v) => {
      if (Array.isArray(v.tags)) {
        v.tags.forEach((t) => {
          const clean = fixUtf8Encoding(String(t || '').trim());
          if (clean && !map.has(clean.toLowerCase())) {
            map.set(clean.toLowerCase(), clean);
          }
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [localVisits]);

  // Filter visits from localVisits (con coerción segura a string y alcance RBAC)
  const filteredVisits = localVisits.filter((v) => {
    if (crmScope === 'branch_only' && assignedBranch && !branchMatches(v.branch, assignedBranch)) {
      return false;
    }
    if (
      crmScope === 'own_only' &&
      assignedSellerName &&
      !sellerMatchesFilter(v.seller, assignedSellerName, staffAccounts, configuredBranchNames) &&
      !sellerMatchesFilter(v.secondaryCollaborator, assignedSellerName, staffAccounts, configuredBranchNames)
    ) {
      return false;
    }
    const matchesSeller =
      sellerFilter === 'todos' ||
      sellerMatchesFilter(v.seller, sellerFilter, staffAccounts, configuredBranchNames) ||
      sellerMatchesFilter(v.secondaryCollaborator, sellerFilter, staffAccounts, configuredBranchNames);
    const matchesBranch = branchFilter === 'todos' || branchMatches(v.branch, branchFilter);
    if (!matchesSeller || !matchesBranch) return false;

    if (!matchesRejectionFilter(isVisitRejected(v), visitRejectionFilter)) {
      return false;
    }

    return matchesVisitFilters(
      v,
      {
        search: searchQuery,
        tag: visitTagFilter,
        delay: visitDelayFilter,
        blocked: visitBlockFilter,
        stage: visitStageFilter,
        contact: visitContactFilter,
      },
      getVisitStep(v)
    );
  });

  const rejectedVisitsCount = React.useMemo(
    () => localVisits.filter((v) => isVisitRejected(v)).length,
    [localVisits]
  );

  const visitActiveChips: ActiveFilterChip[] = [];
  if (visitTagFilter !== 'todos') {
    visitActiveChips.push({
      key: 'tag',
      label: `Etiqueta: ${visitTagFilter}`,
      onRemove: () => setVisitTagFilter('todos'),
    });
  }
  if (visitDelayFilter !== 'all') {
    const delayLabels: Record<VisitDelayFilter, string> = {
      all: '',
      stale_7d: 'Sin movimiento (+7d)',
      reminder_due: 'Recordatorio / paso vencido',
      upcoming_next_step: 'Próximo paso (7d)',
    };
    visitActiveChips.push({
      key: 'delay',
      label: `Demora: ${delayLabels[visitDelayFilter]}`,
      onRemove: () => setVisitDelayFilter('all'),
    });
  }
  if (visitBlockFilter !== 'all') {
    visitActiveChips.push({
      key: 'blocked',
      label: visitBlockFilter === 'blocked' ? 'Solo bloqueadas' : 'Sin bloqueo',
      onRemove: () => setVisitBlockFilter('all'),
    });
  }
  if (visitStageFilter !== 'todas') {
    const colLabel = columns.find((c) => c.id === visitStageFilter)?.label || visitStageFilter;
    visitActiveChips.push({
      key: 'stage',
      label: `Etapa: ${colLabel}`,
      onRemove: () => setVisitStageFilter('todas'),
    });
  }
  if (visitContactFilter !== 'all') {
    const contactLabels: Record<VisitContactFilter, string> = {
      all: '',
      with_phone: 'Con teléfono',
      missing_phone: 'Sin teléfono',
      with_location: 'Con ubicación',
    };
    visitActiveChips.push({
      key: 'contact',
      label: `Contacto: ${contactLabels[visitContactFilter]}`,
      onRemove: () => setVisitContactFilter('all'),
    });
  }
  if (sellerFilter !== 'todos') {
    visitActiveChips.push({
      key: 'seller',
      label: `Vendedor: ${sellerFilter}`,
      onRemove: () => setSellerFilter('todos'),
    });
  }
  if (branchFilter !== 'todos') {
    visitActiveChips.push({
      key: 'branch',
      label: `Sucursal: ${formatCompactBranchLabel(branchFilter)}`,
      onRemove: () => setBranchFilter('todos'),
    });
  }
  if (visitRejectionFilter !== 'todos') {
    visitActiveChips.push({
      key: 'rejected',
      label: visitRejectionFilter === 'rechazados' ? 'Solo Rechazadas' : 'Sin Rechazadas',
      onRemove: () => setVisitRejectionFilter('todos'),
    });
  }

  const clearAllVisitFilters = () => {
    setSearchQuery('');
    setVisitTagFilter('todos');
    setVisitDelayFilter('all');
    setVisitBlockFilter('all');
    setVisitStageFilter('todas');
    setVisitContactFilter('all');
    setVisitRejectionFilter('todos');
    setSellerFilter('todos');
    if (crmScope === 'all') {
      setBranchFilter('todos');
    }
  };

  const activeFilteredVisits = filteredVisits.filter((v) => isVisitActiveOnBoard(v));
  const historyFilteredVisits = filteredVisits
    .filter((v) => isVisitInHistory(v))
    .sort((a, b) => {
      const ta = new Date(a.rejectedAt || a.archivedAt || a.updatedAt || a.date || 0).getTime() || 0;
      const tb = new Date(b.rejectedAt || b.archivedAt || b.updatedAt || b.date || 0).getTime() || 0;
      return tb - ta;
    });

  const historyVisitFolders = buildDateBranchHistoryFolders<LeadVisit>(historyFilteredVisits, {
    configuredBranchNames,
    getDateIso: (v) => v.rejectedAt || v.archivedAt || v.date || v.updatedAt,
    getBranch: (v) => v.branch,
    getUnits: (v) => Number(v.estimatedUnits) || 0,
    isRejected: (v) => isVisitRejected(v),
    rejectedFolderLabel: 'Rechazados',
    alwaysShowRejectedFolder: true,
    rejectedEmptyMessage:
      'Todavía no hay visitas rechazadas. Para rechazar una, abrí su Ficha y tocá el botón Rechazado.',
  });

  const handleReactivateVisitFromHistory = async (visit: LeadVisit) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para reactivar esta visita en el tablero.'
    );
    if (!auth.ok) return;

    const firstColId = (columns[0]?.id || 'primer_contacto') as VisitKanbanStep;
    const baseClean = isVisitRejected(visit) ? clearVisitRejectionState(visit) : visit;
    const restored: LeadVisit = sanitizeObjectEncoding({
      ...baseClean,
      archivedToHistory: false,
      restoredFromHistory: true,
      status: 'programada',
      columnId: firstColId,
      step: firstColId,
      kanbanStep: firstColId,
      ...(isBranchPC && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
      updatedAt: new Date().toISOString(),
    });

    commitVisitsUpdate((prev) => [restored, ...prev.filter((v) => v.id !== restored.id)]);

    try {
      await saveLeadVisit(restored);
      setExcelNotice(`Visita de ${fixUtf8Encoding(restored.companyName)} reactivada en el Tablero Activo.`);
      setTimeout(() => setExcelNotice(null), 4000);
      setVisitSubTab('active');
    } catch (err) {
      console.error('Error reactivando visita desde historial:', err);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      {/* Compact Executive Command Bar */}
      <EditableZone id="crm.visits.commandBar" label="Barra Visitas">
        <div className="bg-white px-3 py-2.5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="inline-flex items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
              <button
                type="button"
                onClick={() => setVisitSubTab('active')}
                className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                  visitSubTab === 'active'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#6F6860] hover:text-[#18231C]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Tablero ({activeFilteredVisits.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setVisitSubTab('history')}
                className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                  visitSubTab === 'history'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#6F6860] hover:text-[#18231C]'
                }`}
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Historial ({historyFilteredVisits.length})</span>
              </button>
            </div>
            <span className="hidden xl:inline text-[11px] text-[#6F6860] truncate">
              {st?.crmVisitsTitle || 'Prospección a Empresas'} · Al superar Paso 4 pasa automáticamente a Seguimiento.
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              type="file"
              ref={fileInputVisitsRef}
              onChange={handleImportVisits}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />
            <ActionDropdownMenu
              label="Herramientas"
              icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
              items={[
                {
                  id: 'export-visits',
                  label: 'Descargar Excel',
                  icon: <Download className="w-3.5 h-3.5" />,
                  onClick: handleExportVisits,
                  title: 'Descargar tarjetas de visitas comerciales en Excel',
                },
                {
                  id: 'import-visits',
                  label: isExcelProcessing ? 'Procesando Excel...' : 'Subir Excel',
                  icon: <Upload className="w-3.5 h-3.5" />,
                  onClick: () => fileInputVisitsRef.current?.click(),
                  disabled: isExcelProcessing,
                  title: 'Subir archivo Excel para actualizar fases y visitas en Firestore',
                },
              ]}
            />
            <button
              type="button"
              onClick={() => openNewModal('primer_contacto')}
              className="px-3.5 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{st?.crmNewVisitBtnText || 'Nueva Visita'}</span>
            </button>
          </div>
        </div>
      </EditableZone>

      {/* Excel Notification Banners */}
      {excelError && (
        <div className="p-3 bg-red-50 border border-red-300 rounded-xs flex items-center justify-between gap-2 text-xs text-red-900 animate-fadeIn">
          <span className="font-semibold">{excelError}</span>
          <button
            type="button"
            onClick={() => setExcelError(null)}
            className="text-red-700 hover:text-red-900 font-bold text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {excelNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs flex items-center justify-between gap-2 text-xs text-emerald-950 animate-fadeIn">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">{excelNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExcelNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Compact Filters Bar */}
      <CompactFilterBar
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Buscar empresa, código, etiqueta, contacto o ubicación..."
        activeChips={visitActiveChips}
        onClearAll={clearAllVisitFilters}
        quickActions={
          <>
            {isHeadquartersUser && (
              <span
                className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-[#18231C] text-[#FDB813] text-[10px] font-bold uppercase tracking-wider"
                title="Esta sucursal es Casa Central y tiene visibilidad global de visitas y seguimientos con filtro por sucursal"
              >
                <Star className="w-3 h-3 fill-[#FDB813] text-[#FDB813]" />
                <span>Casa Central · Vista Global</span>
              </span>
            )}
            {crmScope === 'all' && (
              <select
                aria-label="Filtrar visitas por sucursal"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="px-2 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-[#18231C] text-xs font-bold cursor-pointer outline-none focus:border-[#18231C]"
                title="Filtrar visitas por sucursal"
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
              onClick={() => setVisitDelayFilter((prev) => (prev === 'stale_7d' ? 'all' : 'stale_7d'))}
              className={`px-2 py-1.5 rounded-xs border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                visitDelayFilter === 'stale_7d'
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
              }`}
              title="Visitas sin movimiento hace más de 7 días"
            >
              <Clock className="w-3 h-3" />
              <span>Demoradas (+7d)</span>
            </button>
            <button
              type="button"
              onClick={() => setVisitBlockFilter((prev) => (prev === 'blocked' ? 'all' : 'blocked'))}
              className={`px-2 py-1.5 rounded-xs border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                visitBlockFilter === 'blocked'
                  ? 'bg-rose-700 text-white border-rose-800'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
              }`}
              title="Ver visitas con bloqueo registrado"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>Bloqueadas</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVisitRejectionFilter('todos');
                setVisitSubTab('history');
                setRequestedVisitHistoryFolder({
                  key: REJECTED_HISTORY_FOLDER_KEY,
                  nonce: Date.now(),
                });
              }}
              className={`px-2 py-1.5 rounded-xs border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                visitSubTab === 'history' && requestedVisitHistoryFolder?.key === REJECTED_HISTORY_FOLDER_KEY
                  ? 'bg-red-700 text-white border-red-800'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-red-50 hover:text-red-700 hover:border-red-300'
              }`}
              title="Abrir carpeta de visitas rechazadas en el Historial"
            >
              <Ban className="w-3 h-3" />
              <span>Rechazadas ({rejectedVisitsCount})</span>
            </button>
          </>
        }
        rightActions={
          <>
            {visitSubTab === 'active' && (
              <label
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border text-[11px] font-bold cursor-pointer select-none transition-colors ${
                  compactView
                    ? 'bg-[#18231C] text-white border-[#18231C]'
                    : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                }`}
                title="Achicar tarjetas para ver solo los nombres de las empresas"
              >
                <input
                  type="checkbox"
                  checked={compactView}
                  onChange={(e) => setCompactView(e.target.checked)}
                  className="accent-[#FDB813] w-3.5 h-3.5 cursor-pointer"
                />
                <span>Solo nombres</span>
              </label>
            )}
            <span className="text-[11px] font-semibold text-[#6F6860] tabular-nums px-1">
              {visitSubTab === 'active' ? activeFilteredVisits.length : historyFilteredVisits.length} visibles
            </span>
          </>
        }
      >
        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Etiqueta</label>
          <select
            value={visitTagFilter}
            onChange={(e) => setVisitTagFilter(e.target.value)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="todos">Todas las etiquetas</option>
            {availableVisitTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Demora / Seguimiento</label>
          <select
            value={visitDelayFilter}
            onChange={(e) => setVisitDelayFilter(e.target.value as VisitDelayFilter)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="all">Cualquier estado</option>
            <option value="stale_7d">Sin movimiento (+7 días)</option>
            <option value="reminder_due">Recordatorio o próximo paso vencido</option>
            <option value="upcoming_next_step">Próximo paso en los próximos 7 días</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Bloqueo</label>
          <select
            value={visitBlockFilter}
            onChange={(e) => setVisitBlockFilter(e.target.value as VisitBlockFilter)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="all">Todas (con y sin bloqueo)</option>
            <option value="blocked">Solo bloqueadas</option>
            <option value="unblocked">Solo sin bloqueo</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Etapa del Tablero</label>
          <select
            value={visitStageFilter}
            onChange={(e) => setVisitStageFilter(e.target.value)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="todas">Todas las etapas</option>
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Contacto / Ubicación</label>
          <select
            value={visitContactFilter}
            onChange={(e) => setVisitContactFilter(e.target.value as VisitContactFilter)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="all">Todos</option>
            <option value="with_phone">Con teléfono cargado</option>
            <option value="missing_phone">Falta teléfono</option>
            <option value="with_location">Con ubicación / mapa</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Vendedor</label>
          <select
            value={sellerFilter}
            onChange={(e) => setSellerFilter(e.target.value)}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C]"
          >
            <option value="todos">Todos los vendedores</option>
            {sellerOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Sucursal</label>
          <select
            value={crmScope !== 'all' && assignedBranch ? assignedBranch : branchFilter}
            onChange={(e) => {
              if (crmScope !== 'all') return;
              setBranchFilter(e.target.value);
            }}
            disabled={crmScope !== 'all'}
            className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 outline-none font-medium bg-white text-[#18231C] disabled:bg-neutral-100 disabled:text-neutral-500 disabled:cursor-not-allowed"
          >
            {crmScope === 'all' && <option value="todos">Todas las sucursales</option>}
            {(crmScope !== 'all' && assignedBranch ? [assignedBranch] : configuredBranchNames).map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </CompactFilterBar>

      {visitSubTab === 'history' ? (
        <HistoryFolderBrowser<LeadVisit>
          testId="visits-history-folders"
          title="Historial de Visitas Comerciales (Archivadas y Rechazadas)"
          subtitle="Explorá las visitas archivadas por fecha y local, o abrí la carpeta Rechazados para revisar las descartadas con su motivo."
          totalCount={historyFilteredVisits.length}
          itemLabelSingular="visita"
          itemLabelPlural="visitas"
          topLevelKind="date"
          subLevelKind="branch"
          topLevelLabelPlural="carpetas"
          subLevelLabelPlural="locales"
          folders={historyVisitFolders}
          allItems={historyFilteredVisits}
          requestedTopFolder={requestedVisitHistoryFolder}
          emptyMessage="Todavía no hay visitas archivadas o rechazadas en el historial con los filtros actuales."
          showUnitsSummary
          renderItems={(items) => (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#DCD4C9] bg-[#FAF8F5] text-[10px] uppercase text-[#6F6860]">
                    <th className="py-2.5 px-3 font-bold">Fecha Visita / Estado</th>
                    <th className="py-2.5 px-3 font-bold">Código / Empresa</th>
                    <th className="py-2.5 px-3 font-bold">Contacto / WhatsApp</th>
                    <th className="py-2.5 px-3 font-bold">Local / Asesor</th>
                    <th className="py-2.5 px-3 font-bold text-right">Unid. Est.</th>
                    <th className="py-2.5 px-3 font-bold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {items.map((v) => {
                    const cleanPhone = String(v.phone || '').replace(/\D/g, '');
                    const vRejected = isVisitRejected(v);
                    const vReason = getVisitRejectionReason(v);
                    return (
                      <tr key={v.id} className={vRejected ? 'bg-red-50/35 hover:bg-red-50/70' : 'hover:bg-[#FAF8F5]'}>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-[#4A453F] font-mono">
                          <div>{v.date ? String(v.date).slice(0, 10) : '-'}</div>
                          {vRejected ? (
                            <div className="text-[10px] text-red-700 font-bold">
                              Rech.: {v.rejectedAt ? String(v.rejectedAt).slice(0, 10) : '-'}
                            </div>
                          ) : (
                            v.archivedAt && (
                              <div className="text-[10px] text-emerald-700 font-semibold">
                                Arch.: {String(v.archivedAt).slice(0, 10)}
                              </div>
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {v.trackingCode && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813]">
                                {v.trackingCode}
                              </span>
                            )}
                            {vRejected && (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-red-700 text-white inline-flex items-center gap-1">
                                <Ban className="w-2.5 h-2.5" />
                                <span>Rechazada</span>
                              </span>
                            )}
                            {v.promotedOrderId && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
                                {v.promotedOrderId}
                              </span>
                            )}
                          </div>
                          <div className="font-bold text-[#18231C] mt-0.5">{fixUtf8Encoding(v.companyName)}</div>
                          {vRejected && vReason && (
                            <div className="text-[10px] text-red-800 italic mt-0.5 max-w-[320px]">
                              Motivo: &ldquo;{fixUtf8Encoding(vReason)}&rdquo;
                              {v.rejectedBy ? ` · ${fixUtf8Encoding(v.rejectedBy)}` : ''}
                            </div>
                          )}
                          {v.companyLocation && (
                            <div className="text-[10px] text-[#6F6860] truncate max-w-[260px]">
                              {fixUtf8Encoding(v.companyLocation)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#18231C]">{fixUtf8Encoding(v.contactName || 'Sin contacto')}</div>
                          {cleanPhone ? (
                            <a
                              href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Hola ${v.contactName || ''}, te escribimos de Pampero Gran Mendoza para retomar el contacto comercial con ${v.companyName}.`)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline mt-0.5"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>{v.phone}</span>
                            </a>
                          ) : (
                            <span className="text-[10px] text-[#8C827A]">Sin teléfono</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <div className="font-semibold text-[#18231C]">{fixUtf8Encoding(v.branch || 'Maipú')}</div>
                          <div className="text-[#6F6860]">
                            {fixUtf8Encoding(v.seller || 'Sin asignar')}
                            {v.secondaryCollaborator ? ` · ${fixUtf8Encoding(v.secondaryCollaborator)}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#18231C]">
                          {v.estimatedUnits || 0} u.
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingVisit(v)}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Ver Ficha</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReactivateVisitFromHistory(v)}
                              className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Volver a mostrar esta empresa en el tablero de Visitas Comerciales"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reactivar</span>
                            </button>
                            {confirmDeleteVisitId === v.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-300 rounded-xs px-1.5 py-0.5">
                                <span className="text-[10px] font-bold text-rose-900">¿Borrar?</span>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(v.id)}
                                  className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                                >
                                  Sí
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteVisitId(null)}
                                  className="px-1.5 py-0.5 bg-white border border-[#DCD4C9] text-[#4A453F] rounded-xs text-[10px] font-bold cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteVisitId(v.id)}
                                className="px-2 py-1 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 rounded-xs text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                title="Eliminar definitivamente esta visita del historial"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Eliminar</span>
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
      /* Kanban Board with Dynamic Columns */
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
          {columns.map((col) => {
            const sortDir = colSortDir[col.id] || 'desc';
            const colVisits = activeFilteredVisits
              .filter((v) => getVisitStep(v) === col.id)
              .sort((a, b) => {
                const ta = new Date(a.date || a.createdAt || 0).getTime() || 0;
                const tb = new Date(b.date || b.createdAt || 0).getTime() || 0;
                return sortDir === 'desc' ? tb - ta : ta - tb;
              });
            const isDragTarget = dragOverCol === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => { e.preventDefault(); setDragOverCol(col.id); }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={() => handleDrop(col.id)}
                className={`rounded-sm border flex flex-col h-full min-h-[520px] transition-all min-w-0 ${
                  isDragTarget
                    ? 'border-[#18231C] bg-[#18231C]/5 shadow-sm'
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
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setColSortDir((prev) => ({
                            ...prev,
                            [col.id]: sortDir === 'desc' ? 'asc' : 'desc',
                          }))
                        }
                        className="p-1 rounded-xs bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C] cursor-pointer transition-colors"
                        title={
                          sortDir === 'desc'
                            ? 'Orden: Más nuevo a más viejo (clic para invertir)'
                            : 'Orden: Más viejo a más nuevo (clic para invertir)'
                        }
                      >
                        {sortDir === 'desc' ? (
                          <ArrowDown className="w-3 h-3" />
                        ) : (
                          <ArrowUp className="w-3 h-3" />
                        )}
                      </button>
                      <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[11px] font-mono font-bold tabular-nums">
                        {colVisits.length}
                      </span>
                    </div>
                  </div>
                  <p
                    title={col.description ? fixUtf8Encoding(col.description) : undefined}
                    className="text-[10px] text-[#6F6860] leading-snug line-clamp-2"
                  >
                    {col.description ? fixUtf8Encoding(col.description) : '\u00A0'}
                  </p>
                </div>

                {/* Cards Container */}
                <div className="p-2.5 flex-1 space-y-2.5 overflow-y-auto">
                  {colVisits.length === 0 ? (
                    <div className="h-32 border border-dashed border-[#DCD4C9] rounded-sm flex flex-col items-center justify-center text-center p-3 text-[#6F6860] bg-white/40">
                      <p className="text-[11px] font-medium">Sin empresas en esta etapa</p>
                      <button
                        type="button"
                        onClick={() => openNewModal(col.id)}
                        className="mt-1.5 text-[10px] text-[#18231C] hover:underline font-bold cursor-pointer"
                      >
                        + Agregar acá
                      </button>
                    </div>
                  ) : (
                    colVisits.map((visit) => {
                      const currentStep = getVisitStep(visit);

                      if (compactView) {
                        return (
                          <div
                            key={visit.id}
                            draggable
                            onDragStart={() => handleDragStart(visit.id)}
                            onClick={() => setViewingVisit(visit)}
                            className="bg-white rounded-sm px-3 py-2 border border-[#DCD4C9] hover:border-[#18231C] shadow-2xs transition-all cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-xs text-[#18231C] block truncate uppercase">
                                {fixUtf8Encoding(visit.companyName)}
                              </span>
                              {visit.trackingCode && (
                                <span className="text-[9px] font-mono text-[#6F6860] block truncate">
                                  {visit.trackingCode}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewingVisit(visit);
                              }}
                              className="p-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs text-[#18231C] border border-[#DCD4C9] cursor-pointer shrink-0"
                              title="Ver ficha completa"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      }

                      const visitRejected = isVisitRejected(visit);
                      const visitRejectionDetail = getVisitRejectionReason(visit);
                      const hasQuietDetails = Boolean(
                        visit.companyLocation ||
                        visit.locationUrl ||
                        visit.objective ||
                        visit.nextStep ||
                        visit.reminderDate ||
                        visitRejected
                      );

                      return (
                        <div
                          key={visit.id}
                          draggable
                          onDragStart={() => handleDragStart(visit.id)}
                          className={`rounded-sm p-3 border shadow-2xs hover:shadow-sm transition-all cursor-grab active:cursor-grabbing group space-y-2 overflow-hidden ${
                            visitRejected
                              ? 'bg-red-50/30 border-red-500 hover:border-red-700'
                              : 'bg-white border-[#DCD4C9] hover:border-[#18231C]'
                          }`}
                        >
                          {/* Line 1: Tracking Code + Branch */}
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
                            {visit.trackingCode ? (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] shrink-0 whitespace-nowrap">
                                {visit.trackingCode}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#8C827A] font-medium shrink-0">Visita</span>
                            )}
                            <span
                              title={fixUtf8Encoding(visit.branch || 'Maipú')}
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] text-[#6F6860] min-w-0 max-w-full truncate"
                            >
                              {formatCompactBranchLabel(fixUtf8Encoding(visit.branch || 'Maipú'))}
                            </span>
                          </div>

                          {/* Line 2: Company Title + Contact & Quick Info */}
                          <div className="space-y-1">
                            <span className="font-bold text-xs text-[#18231C] block truncate uppercase leading-snug">
                              {fixUtf8Encoding(visit.companyName)}
                            </span>
                            <div className="text-[11px] text-[#4A453F] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="inline-flex items-center gap-1 font-medium text-[#18231C]">
                                <User className="w-3 h-3 text-[#6F6860] shrink-0" />
                                <span>{fixUtf8Encoding(visit.contactName || 'Sin contacto')}</span>
                              </span>
                              {Boolean(visit.phone && String(visit.phone).trim()) && (
                                <a
                                  href={`https://wa.me/${String(visit.phone).replace(/\D/g, '')}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-semibold"
                                >
                                  <MessageCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                  <span>{String(visit.phone)}</span>
                                </a>
                              )}
                              <span className="text-[#6F6860]">
                                · Resp: <strong className="text-[#18231C]">{fixUtf8Encoding(visit.seller || 'Sin asignar')}</strong>
                              </span>
                              {visit.secondaryCollaborator && (
                                <span className="text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.2 rounded-xs font-semibold">
                                  Col.: {fixUtf8Encoding(visit.secondaryCollaborator)}
                                </span>
                              )}
                              {visit.estimatedUnits && (
                                <span className="text-[#18231C] font-bold font-mono tabular-nums">
                                  · Est. {visit.estimatedUnits} u.
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Line 3: Quiet Single-Box Detail Block (all extra info without visual noise) */}
                          {hasQuietDetails && (
                            <div className="bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs px-2.5 py-2 space-y-1 text-[11px] text-[#4A453F]">
                              {visitRejected && (
                                <div className="text-red-800 text-[10px] space-y-0.5 bg-red-50 border border-red-200 rounded-xs px-2 py-1">
                                  <div className="flex items-center gap-1.5 font-black uppercase tracking-wide">
                                    <Ban className="w-3 h-3 shrink-0 text-red-600" />
                                    <span>Rechazado</span>
                                  </div>
                                  {visitRejectionDetail && (
                                    <p className="line-clamp-2 italic text-red-900 pl-4">
                                      "{fixUtf8Encoding(visitRejectionDetail)}"
                                    </p>
                                  )}
                                </div>
                              )}
                              {(visit.companyLocation || visit.locationUrl) && (
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="truncate flex items-center gap-1">
                                    <MapPin className="w-3 h-3 text-[#6F6860] shrink-0" />
                                    <span className="truncate">{fixUtf8Encoding(visit.companyLocation || 'Ubicación registrada')}</span>
                                  </span>
                                  {visit.locationUrl && (
                                    <a
                                      href={visit.locationUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-[#18231C] hover:underline font-bold shrink-0 inline-flex items-center gap-0.5 text-[10px]"
                                      title="Abrir mapa en Google Maps"
                                    >
                                      <span>Mapa</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                </div>
                              )}

                              {visit.objective && (
                                <p className="leading-snug text-[#4A453F] line-clamp-2">
                                  <strong className="text-[#18231C]">Obj.:</strong> {fixUtf8Encoding(visit.objective)}
                                </p>
                              )}

                              {visit.nextStep && (
                                <div className="flex items-center gap-1 text-[#18231C] truncate">
                                  <Clock className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  <span className="truncate">
                                    Próx.{visit.nextStepDate ? ` (${visit.nextStepDate})` : ''}:{' '}
                                    <strong>{fixUtf8Encoding(visit.nextStep)}</strong>
                                  </span>
                                </div>
                              )}

                              {visit.reminderDate && (
                                <div className="flex items-center gap-1 text-[#18231C] font-semibold truncate">
                                  <Bell className="w-3 h-3 text-[#18231C] shrink-0" />
                                  <span className="truncate">
                                    Recordatorio: {visit.reminderDate}{visit.reminderTime ? ` ${visit.reminderTime}hs` : ''}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Line 4: Unified Action Controls */}
                          <div className="pt-1.5 border-t border-[#ECE5DC] flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => setViewingVisit(visit)}
                                className="px-1.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs text-[#18231C] border border-[#DCD4C9] cursor-pointer flex items-center gap-1 text-[10px] font-bold transition-colors"
                                title="Ver ficha completa"
                              >
                                <Eye className="w-3 h-3 shrink-0" />
                                <span>Ficha</span>
                              </button>
                              {(currentStep === 'convertida' || Boolean(visit.promotedOrderId)) && (
                                <button
                                  type="button"
                                  onClick={() => handleArchiveToHistory(visit)}
                                  className="px-2 py-1 bg-[#FAF8F5] hover:bg-emerald-50 rounded-xs text-emerald-800 border border-emerald-200 cursor-pointer flex items-center gap-1 text-[10px] font-bold transition-colors"
                                  title="Archivar en Historial Visitas"
                                >
                                  <Archive className="w-3 h-3" />
                                  <span>Historial</span>
                                </button>
                              )}
                              {confirmDeleteVisitId === visit.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(visit.id)}
                                    className="px-1.5 py-1 bg-rose-600 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                                  >
                                    Borrar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteVisitId(null)}
                                    className="px-1.5 py-1 bg-white border border-[#DCD4C9] text-[#4A453F] rounded-xs text-[10px] font-bold cursor-pointer"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteVisitId(visit.id)}
                                  className="p-1 bg-[#FAF8F5] hover:bg-red-50 rounded-xs text-[#6F6860] hover:text-red-600 border border-[#DCD4C9] cursor-pointer transition-colors"
                                  title="Eliminar visita definitivamente"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            {/* Column Navigation Buttons */}
                            <div className="flex items-center gap-1">
                              {(() => {
                                const currentIndex = columns.findIndex((c) => c.id === currentStep);
                                const nextCol = currentIndex >= 0 && currentIndex < columns.length - 1 ? columns[currentIndex + 1] : null;
                                const isLastCol = currentIndex === columns.length - 1 || currentStep === 'convertida';

                                if (nextCol) {
                                  const isConverting = currentIndex === columns.length - 2;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => handleMoveStep(visit, nextCol.id as any)}
                                      className="text-[10px] px-2.5 py-1 rounded-xs flex items-center gap-1 cursor-pointer transition-colors font-bold text-white bg-[#18231C] hover:bg-black"
                                      title={`Avanzar a ${nextCol.label}`}
                                    >
                                      <span>{isConverting ? 'A Seguimiento' : `A ${nextCol.label}`}</span>
                                      {isConverting ? (
                                        <ArrowRightCircle className="w-3 h-3 text-[#FDB813]" />
                                      ) : (
                                        <ArrowRight className="w-3 h-3 text-[#FDB813]" />
                                      )}
                                    </button>
                                  );
                                }

                                if (isLastCol) {
                                  return (
                                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs flex items-center gap-1">
                                      <CheckCircle className="w-3 h-3 text-emerald-600" />
                                      <span>En Seguimiento</span>
                                    </span>
                                  );
                                }

                                return null;
                              })()}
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

      {/* Modal Ver Ficha Completa (con lápiz para editar adentro) */}
      {viewingVisit && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {viewingVisit.trackingCode && (
                    <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C]">
                      {viewingVisit.trackingCode}
                    </span>
                  )}
                  <span className="text-[10px] uppercase font-bold text-[#DCD4C9]">
                    {fixUtf8Encoding(viewingVisit.branch || 'Maipú')}
                  </span>
                </div>
                <h4 className="font-bold text-base uppercase tracking-wider truncate mt-1">
                  {fixUtf8Encoding(viewingVisit.companyName)}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setViewingVisit(null)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3 bg-[#FAF8F5] p-3 rounded-xs border border-[#DCD4C9]">
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Contacto</span>
                  <span className="font-bold text-[#18231C]">{fixUtf8Encoding(viewingVisit.contactName || 'Sin contacto')}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Vendedor / Cuenta Asignada</span>
                  <span className="font-bold text-[#18231C]">{fixUtf8Encoding(viewingVisit.seller || 'Sin asignar')}</span>
                  {viewingVisit.secondaryCollaborator && (
                    <span className="block text-[11px] font-bold text-teal-800 mt-0.5">
                      Colaborador (Sec.): {fixUtf8Encoding(viewingVisit.secondaryCollaborator)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Teléfono / WhatsApp</span>
                  {viewingVisit.phone ? (
                    <a
                      href={`https://wa.me/${String(viewingVisit.phone).replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-emerald-700 hover:underline flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {viewingVisit.phone}
                    </a>
                  ) : (
                    <span className="text-neutral-500">Sin teléfono</span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Email</span>
                  <span className="font-medium text-[#18231C] break-all">{viewingVisit.email || 'Sin email'}</span>
                </div>
              </div>

              {/* Ubicación de la empresa para entregas / cadetería */}
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xs space-y-1.5">
                <span className="text-[10px] font-black uppercase text-blue-900 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-blue-700" />
                  <span>Ubicación de la Empresa (Entrega / Logística)</span>
                </span>
                <p className="text-xs font-semibold text-blue-950">
                  {fixUtf8Encoding(viewingVisit.companyLocation || 'Sin dirección / zona cargada')}
                </p>
                {viewingVisit.locationUrl && (
                  <a
                    href={viewingVisit.locationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded-xs text-[11px] font-bold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir Ubicación en Google Maps</span>
                  </a>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 bg-white border border-[#DCD4C9] rounded-xs">
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Fecha Registro</span>
                  <span className="font-bold text-[#18231C]">{viewingVisit.date || '-'}</span>
                </div>
                <div className="p-2.5 bg-white border border-[#DCD4C9] rounded-xs">
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Unidades Estimadas</span>
                  <span className="font-bold text-amber-900">
                    {viewingVisit.estimatedUnits ? `${viewingVisit.estimatedUnits} prendas` : 'No especificado'}
                  </span>
                </div>
              </div>

              {viewingVisit.objective && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block mb-1">Objetivo del Contacto</span>
                  <p className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C]">
                    {fixUtf8Encoding(viewingVisit.objective)}
                  </p>
                </div>
              )}

              {(viewingVisit.nextStep || viewingVisit.nextStepDate) && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-purple-800 block mb-1">
                    Próximo Paso {viewingVisit.nextStepDate ? `(${viewingVisit.nextStepDate})` : ''}
                  </span>
                  <p className="p-2.5 bg-purple-50 border border-purple-200 rounded-xs text-purple-950 font-semibold">
                    {fixUtf8Encoding(viewingVisit.nextStep || 'Seguimiento programado')}
                  </p>
                </div>
              )}

              {(viewingVisit.notes || viewingVisit.reminderDate || (viewingVisit.observationHistory && viewingVisit.observationHistory.length > 0)) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase text-[#8C827A]">
                      Observaciones {viewingVisit.observationDate ? `(${viewingVisit.observationDate})` : ''}
                    </span>
                    {viewingVisit.reminderDate && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-950 border border-amber-300 rounded-xs flex items-center gap-1">
                        <Bell className="w-3 h-3 text-[#B9522F]" />
                        Recordatorio: {viewingVisit.reminderDate} {viewingVisit.reminderTime || ''}
                      </span>
                    )}
                  </div>
                  {viewingVisit.notes && (
                    <p className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] whitespace-pre-wrap">
                      {fixUtf8Encoding(viewingVisit.notes)}
                    </p>
                  )}
                  {Array.isArray(viewingVisit.observationHistory) && viewingVisit.observationHistory.length > 1 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto pt-1">
                      <span className="text-[9px] font-bold uppercase text-[#8C827A] block">Historial de observaciones:</span>
                      {viewingVisit.observationHistory.map((h) => (
                        <div key={h.id} className="text-[10px] p-1.5 bg-white border border-[#ECE5DC] rounded-xs">
                          <span className="font-bold text-[#18231C]">{h.observationDate} · {fixUtf8Encoding(h.author)}:</span>{' '}
                          <span className="text-[#4A453F]">{fixUtf8Encoding(h.text)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isVisitRejected(viewingVisit) && (
                <div className="p-2.5 bg-red-50 border border-red-300 rounded-xs text-red-950 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-black uppercase text-red-900">
                      <Ban className="w-4 h-4 text-red-600 shrink-0" />
                      <span>Visita Rechazada</span>
                      {viewingVisit.rejectedAt && (
                        <span className="text-[10px] font-normal normal-case text-red-700">
                          ({viewingVisit.rejectedAt.slice(0, 10)})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setRejectingVisit(viewingVisit)}
                      className="px-2 py-0.5 text-[10px] font-bold uppercase bg-white hover:bg-red-100 border border-red-300 text-red-800 rounded-xs cursor-pointer"
                    >
                      Editar / Quitar
                    </button>
                  </div>
                  {getVisitRejectionReason(viewingVisit) && (
                    <p className="text-[11px] italic bg-white/85 border border-red-200 rounded-xs p-2 text-red-950">
                      "{fixUtf8Encoding(getVisitRejectionReason(viewingVisit))}"
                    </p>
                  )}
                  {viewingVisit.rejectedBy && (
                    <p className="text-[10px] text-red-700 font-semibold">
                      Registrado por: {fixUtf8Encoding(viewingVisit.rejectedBy)}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-[#DCD4C9] bg-[#FAF8F5] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowVisitObsModal(true)}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-[#18231C]" />
                  <span className="tabular-nums">
                    Observaciones ({Array.isArray(viewingVisit.observationHistory) ? viewingVisit.observationHistory.length : viewingVisit.notes ? 1 : 0})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setRejectingVisit(viewingVisit)}
                  className={`px-3 py-2 border text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isVisitRejected(viewingVisit)
                      ? 'bg-red-700 hover:bg-red-800 border-red-800 text-white'
                      : 'bg-white hover:bg-red-50 border-red-300 text-red-700'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isVisitRejected(viewingVisit) ? 'Rechazado ✓' : 'Rechazado'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = viewingVisit;
                    setViewingVisit(null);
                    openEditModal(target);
                  }}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#18231C]" />
                  <span>Editar Ficha</span>
                </button>

                {getVisitStep(viewingVisit) !== 'convertida' && onPromoteToCompanies && (
                  <button
                    type="button"
                    onClick={async () => {
                      const target = viewingVisit;
                      setViewingVisit(null);
                      await handleMoveStep(target, 'convertida');
                    }}
                    className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ArrowRightCircle className="w-3.5 h-3.5 text-[#18231C]" />
                    <span>Pasar a Seguimiento</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {confirmDeleteVisitId === viewingVisit.id ? (
                  <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-xs px-2 py-1">
                    <span className="text-[10px] font-bold text-rose-900">¿Eliminar definitiva?</span>
                    <button
                      type="button"
                      onClick={() => handleDelete(viewingVisit.id)}
                      className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black uppercase rounded-xs cursor-pointer"
                    >
                      Sí, borrar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteVisitId(null)}
                      className="px-2 py-1 bg-white border border-[#DCD4C9] text-[#4A453F] text-[10px] font-bold rounded-xs cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteVisitId(viewingVisit.id)}
                    className="px-3 py-2 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="Eliminar visita definitivamente"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteVisitId(null);
                    setViewingVisit(null);
                  }}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal Observaciones para Visitas Comerciales */}
      {viewingVisit && (
        <CRMObservationsModal
          isOpen={showVisitObsModal}
          onClose={() => setShowVisitObsModal(false)}
          entityTitle={viewingVisit.companyName}
          trackingCode={viewingVisit.trackingCode}
          branch={viewingVisit.branch}
          currentObservation={viewingVisit.notes}
          currentObservationDate={viewingVisit.observationDate}
          currentReminderDate={viewingVisit.reminderDate}
          currentReminderTime={viewingVisit.reminderTime}
          currentReminderNote={viewingVisit.reminderNote}
          history={viewingVisit.observationHistory}
          activeStaffUser={(isBranchPC && resolvedActiveOperator) ? resolvedActiveOperator : (assignedSellerName || viewingVisit.seller || 'Equipo Pampero')}
          onSaveObservation={async (payload) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              employees,
              'Validá tu contraseña de colaborador para guardar esta observación en la visita.'
            );
            if (!auth.ok) return;
            const authorOverride = isBranchPC && auth.operatorName ? auth.operatorName : undefined;
            const nextHistory =
              authorOverride && Array.isArray(payload.observationHistory) && payload.observationHistory.length > 0
                ? payload.observationHistory.map((h, i) => (i === 0 ? { ...h, author: authorOverride } : h))
                : payload.observationHistory;
            const updated: LeadVisit = sanitizeObjectEncoding({
              ...viewingVisit,
              notes: payload.observations,
              observationDate: payload.observationDate,
              reminderDate: payload.reminderDate,
              reminderTime: payload.reminderTime,
              reminderNote: payload.reminderNote,
              observationHistory: nextHistory,
              ...(authorOverride ? { secondaryCollaborator: authorOverride } : {}),
              updatedAt: new Date().toISOString(),
            });
            setViewingVisit(updated);
            commitVisitsUpdate((prev) => [updated, ...prev.filter((v) => v.id !== updated.id)]);
            await saveLeadVisit(updated);
            if (payload.reminderDate) {
              await upsertObservationReminderCalendarEvent('visit', {
                sourceId: updated.id,
                title: `${updated.companyName}${updated.trackingCode ? ` (${updated.trackingCode})` : ''}`,
                reminderDate: payload.reminderDate,
                reminderTime: payload.reminderTime,
                reminderNote: payload.reminderNote || payload.observations,
                branch: updated.branch,
                seller: updated.seller,
                createdBy: authorOverride || assignedSellerName || updated.seller || 'Equipo Pampero',
              });
            }
          }}
        />
      )}

      {/* Modal Nueva / Editar Visita */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h4 className="font-bold text-sm uppercase text-[#18231C]">
                  {editingVisit ? 'Editar Empresa / Visita Comercial' : 'Nueva Empresa / Visita Comercial'}
                </h4>
                {editingVisit?.trackingCode && (
                  <span className="text-[10px] font-mono font-bold text-[#B9522F]">
                    Seguimiento: {editingVisit.trackingCode}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-neutral-400 hover:text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-neutral-700 mb-1">
                  Empresa / Razón Social * (Sincronizada con Contactos)
                </label>
                <CompanyDirectorySelector
                  required
                  compact
                  value={companyName}
                  onChange={setCompanyName}
                  onSelectCompany={(cand) => {
                    setCompanyName(cand.companyName);
                    if (cand.buyerName) setContactName(cand.buyerName);
                    if (cand.phone || cand.whatsapp) setPhone(cand.phone || cand.whatsapp || '');
                    if (cand.email) setEmail(cand.email);
                    if (cand.address) setCompanyLocation(cand.address);
                  }}
                  prefill={{
                    buyerName: contactName,
                    phone,
                    email,
                    address: companyLocation,
                    branch,
                  }}
                  actorName={activeOperatorName || userSession?.name || 'Equipo Pampero'}
                  placeholder="Buscar empresa o crear en Contactos..."
                  inputClassName="w-full pl-3 pr-7 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F] text-xs font-bold text-[#18231C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Contacto / Responsable</label>
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Nombre del contacto"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej: 2612345678"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
              </div>

              {/* Ubicación física y link de mapa para reparto/visitas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#FAF8F5] p-2.5 rounded-xs border border-[#DCD4C9]">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Ubicación / Dirección de la Empresa</label>
                  <input
                    type="text"
                    value={companyLocation}
                    onChange={(e) => setCompanyLocation(e.target.value)}
                    placeholder="Ej: Carril Rodríguez Peña 2400, Maipú"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#B9522F]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Link Google Maps (opcional)</label>
                  <input
                    type="url"
                    value={locationUrl}
                    onChange={(e) => setLocationUrl(e.target.value)}
                    placeholder="https://maps.app.goo.gl/..."
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#B9522F]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Cuenta / Responsable Principal</label>
                  <input
                    type="text"
                    list="visits-sellers-datalist"
                    value={seller}
                    onChange={(e) => setSeller(e.target.value)}
                    placeholder="Nombre del vendedor o cuenta local"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#B9522F]"
                  />
                  <datalist id="visits-sellers-datalist">
                    {sellerOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                {(isBranchPC || secondaryCollaborator) && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block font-bold text-teal-900">
                        {isBranchPC ? 'Colaborador Individual (Secundario)' : 'Registrado desde sucursal por'}
                      </label>
                      {isBranchPC && (
                        <button
                          type="button"
                          onClick={() =>
                            requestBranchOperatorUnlock({
                              reason: 'Ingresá tu contraseña personal para identificarte en esta visita.',
                            }).then((verified) => {
                              if (verified) setSecondaryCollaborator(verified);
                            })
                          }
                          className="text-[10px] font-bold text-teal-800 hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <Lock className="w-2.5 h-2.5" />
                          {resolvedActiveOperator ? 'Cambiar' : 'Validar'}
                        </button>
                      )}
                    </div>
                    {isBranchPC ? (
                      <div className="w-full px-2.5 py-2 border border-teal-300 rounded-xs bg-teal-50/40 font-semibold text-[#18231C] flex items-center justify-between">
                        <span className="truncate">
                          {resolvedActiveOperator
                            ? `${resolvedActiveOperator} (validado)`
                            : 'Se solicitará tu contraseña al guardar'}
                        </span>
                        <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      </div>
                    ) : (
                      <div className="w-full px-2.5 py-2 border border-teal-200 rounded-xs bg-teal-50/30 font-bold text-[#18231C]">
                        {secondaryCollaborator}
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Local / Sucursal</label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none"
                  >
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Etapa del Tablero</label>
                  <select
                    value={step}
                    onChange={(e) => setStep(e.target.value as any)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                  >
                    {columns.map((col) => (
                      <option key={col.id} value={col.id}>
                        {col.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1">Objetivo del Contacto</label>
                <input
                  type="text"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder="Ej: Renovar camisas y calzado para 40 operarios de vendimia"
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-bold text-neutral-700 mb-1">Próximo Paso Acordado</label>
                  <input
                    type="text"
                    value={nextStep}
                    onChange={(e) => setNextStep(e.target.value)}
                    placeholder="Ej: Enviar muestras de talle"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Fecha Próx. Paso</label>
                  <input
                    type="date"
                    value={nextStepDate}
                    onChange={(e) => setNextStepDate(e.target.value)}
                    className="w-full px-2 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Fecha Visita</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Estimado de Unidades</label>
                  <input
                    type="number"
                    value={estimatedUnits}
                    onChange={(e) => setEstimatedUnits(e.target.value)}
                    placeholder="40"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1 flex items-center gap-1">
                    <Tag className="w-3 h-3 text-[#6F6860]" />
                    <span>Etiquetas (separadas por coma)</span>
                  </label>
                  <input
                    type="text"
                    value={visitTagsInput}
                    onChange={(e) => setVisitTagsInput(e.target.value)}
                    placeholder="Ej: Minería, Urgente, Bordado"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-rose-800 mb-1 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-rose-600" />
                    <span>Motivo de Bloqueo (opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={visitBlockReason}
                    onChange={(e) => setVisitBlockReason(e.target.value)}
                    placeholder="Ej: Esperando definición de talles o CUIT"
                    className="w-full px-3 py-2 border border-rose-200 bg-rose-50/40 rounded-xs outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="font-bold text-neutral-700">Observaciones / Requerimientos</label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860]">Fecha Obs.:</span>
                    <input
                      type="date"
                      value={observationDate}
                      onChange={(e) => setObservationDate(e.target.value)}
                      className="px-2 py-1 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none focus:border-[#B9522F]"
                    />
                  </div>
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Detalles sobre bordados de logo, plazos urgentes, etc."
                  className="w-full p-2.5 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#B9522F] resize-none"
                />

                {/* Recordatorio automático en Calendario y Centro de Notificaciones */}
                <div className="pt-2 border-t border-[#DCD4C9]/80 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-[#18231C] text-[11px]">
                    <input
                      type="checkbox"
                      checked={generateReminder}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setGenerateReminder(checked);
                        if (checked && !reminderDate) {
                          setReminderDate(nextStepDate || new Date().toISOString().split('T')[0]);
                        }
                      }}
                      className="accent-[#B9522F] w-3.5 h-3.5 cursor-pointer"
                    />
                    <Bell className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Generar notificación y evento recordatorio en Calendario</span>
                  </label>

                  {generateReminder && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                          Fecha Recordatorio *
                        </label>
                        <input
                          type="date"
                          required={generateReminder}
                          value={reminderDate}
                          onChange={(e) => setReminderDate(e.target.value)}
                          className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                          Hora (opcional)
                        </label>
                        <input
                          type="time"
                          value={reminderTime}
                          onChange={(e) => setReminderTime(e.target.value)}
                          className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                          Texto de Aviso
                        </label>
                        <input
                          type="text"
                          value={reminderNote}
                          onChange={(e) => setReminderNote(e.target.value)}
                          placeholder="Ej: Llamar para confirmar muestra"
                          className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3 py-2 text-neutral-600 hover:text-black cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] font-bold uppercase rounded-xs transition-colors cursor-pointer"
                >
                  Guardar en Tablero
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Marcar Visita como Rechazada con detalle obligatorio */}
      <CRMRejectReasonModal
        open={Boolean(rejectingVisit)}
        entityLabel="Visita"
        subjectName={
          rejectingVisit
            ? `${rejectingVisit.trackingCode ? `${rejectingVisit.trackingCode} · ` : ''}${fixUtf8Encoding(rejectingVisit.companyName)}`
            : ''
        }
        isCurrentlyRejected={isVisitRejected(rejectingVisit)}
        initialReason={getVisitRejectionReason(rejectingVisit)}
        rejectedBy={rejectingVisit?.rejectedBy}
        rejectedAt={rejectingVisit?.rejectedAt}
        onClose={() => setRejectingVisit(null)}
        onConfirmReject={async (reason) => {
          if (!rejectingVisit) return;
          const auth = await ensureBranchOperatorSession(
            userSession,
            employees,
            'Validá tu contraseña de colaborador para marcar esta visita como rechazada.'
          );
          if (!auth.ok) return;
          const actor =
            (isBranchPC && auth.operatorName)
              ? auth.operatorName
              : (assignedSellerName || userSession?.name || userSession?.email || 'Equipo Pampero');
          const updated = sanitizeObjectEncoding(
            applyVisitRejectionState(rejectingVisit, reason, actor)
          );
          commitVisitsUpdate((prev) => [updated, ...prev.filter((v) => v.id !== updated.id)]);
          if (viewingVisit?.id === updated.id) setViewingVisit(updated);
          await saveLeadVisit(updated);
          setExcelNotice(
            `Visita de ${fixUtf8Encoding(updated.companyName)} marcada como rechazada y movida a Historial → Rechazados.`
          );
          setTimeout(() => setExcelNotice(null), 5000);
          recordAuditLog({
            userEmail: userSession?.email || 'operador@pampero.com.ar',
            userName: actor,
            userRole: userSession?.role || 'employee',
            module: 'CRM / Visitas',
            action: 'Marcar Rechazado',
            details: `Marcó como rechazada la visita ${updated.trackingCode || updated.id} (${updated.companyName}). Motivo: "${reason}"`,
            metadata: { visitId: updated.id, rejectionReason: reason },
          });
        }}
        onClearRejection={async () => {
          if (!rejectingVisit) return;
          const auth = await ensureBranchOperatorSession(
            userSession,
            employees,
            'Validá tu contraseña de colaborador para quitar el estado rechazado de esta visita.'
          );
          if (!auth.ok) return;
          const actor =
            (isBranchPC && auth.operatorName)
              ? auth.operatorName
              : (assignedSellerName || userSession?.name || userSession?.email || 'Equipo Pampero');
          const updated = sanitizeObjectEncoding(clearVisitRejectionState(rejectingVisit));
          commitVisitsUpdate((prev) => [updated, ...prev.filter((v) => v.id !== updated.id)]);
          if (viewingVisit?.id === updated.id) setViewingVisit(updated);
          await saveLeadVisit(updated);
          setExcelNotice(
            `Se quitó el rechazo de ${fixUtf8Encoding(updated.companyName)} y volvió al Tablero Activo.`
          );
          setTimeout(() => setExcelNotice(null), 4500);
          recordAuditLog({
            userEmail: userSession?.email || 'operador@pampero.com.ar',
            userName: actor,
            userRole: userSession?.role || 'employee',
            module: 'CRM / Visitas',
            action: 'Quitar Rechazo',
            details: `Quitó el estado rechazado de la visita ${updated.trackingCode || updated.id} (${updated.companyName})`,
            metadata: { visitId: updated.id },
          });
        }}
      />
    </div>
  );
};
