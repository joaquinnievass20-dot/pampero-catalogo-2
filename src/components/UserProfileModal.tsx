import React, { useState, useEffect, useMemo } from 'react';
import {
  UserSession,
  ThemeConfig,
  RegisteredUser,
  CRMOrder,
  DeletedCRMOrderRecord,
  ObservationHistoryEntry,
} from '../types';
import { 
  saveFirestoreUser,
  generateRandomBase32Secret,
  buildTotpUri,
  verifyAndEnrollUserTotp,
  disableUserTotp,
  subscribeToCRMOrders,
  subscribeToDeletedCRMOrders,
  subscribeToKanbanColumns,
  DEFAULT_COMPANY_COLUMNS,
  KanbanColumnConfig,
  saveCRMOrder,
  recordAuditLog,
  sendClientOrderMessageToTeam,
} from '../services/firebase';
import { normalizeClientApprovalStatus } from '../utils/crmNormalizers';
import { fixUtf8Encoding } from '../utils/encodingUtils';
import { formatDateTime } from '../utils/dateUtils';
import { QRCodeSVG } from 'qrcode.react';
import { useConfiguredBranches } from '../utils/useConfiguredBranches';
import { 
  User, 
  Mail, 
  Phone, 
  MapPin, 
  Building2, 
  Save, 
  X, 
  Check, 
  ShieldCheck,
  ShoppingBag,
  Calendar,
  Clock,
  Package,
  Smartphone,
  Copy,
  AlertCircle,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  Camera,
  Upload,
  Trash2,
  FileText,
  Download,
  CheckCircle,
  XCircle,
  Send,
  MessageCircle,
  MessageSquare,
  RotateCcw,
  Receipt,
} from 'lucide-react';

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userSession: UserSession | null;
  onUpdateSession: (updatedSession: UserSession) => void;
  theme: ThemeConfig;
  initialTab?: 'profile' | 'quotes' | 'security';
  onOpenChat?: (threadId?: string) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  userSession,
  onUpdateSession,
  theme,
  initialTab = 'profile',
  onOpenChat,
}) => {
  const accent = theme?.accentColor || '#FDB813';
  const isCompany = userSession?.clientType === 'empresa';
  const d = userSession?.clientData || {};
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();

  const [activeTab, setActiveTab] = useState<'profile' | 'quotes' | 'security'>(initialTab);
  const [liveCrmOrders, setLiveCrmOrders] = useState<CRMOrder[]>([]);
  const [deletedOrders, setDeletedOrders] = useState<DeletedCRMOrderRecord[]>([]);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(DEFAULT_COMPANY_COLUMNS);
  const [localLegacyTick, setLocalLegacyTick] = useState(0);
  const [quoteFilter, setQuoteFilter] = useState<'all' | 'active' | 'approved' | 'rejected_deleted' | 'finished'>('all');
  const [lastQuoteChatThreadId, setLastQuoteChatThreadId] = useState<string | null>(null);
  const [followUpTexts, setFollowUpTexts] = useState<Record<string, string>>({});
  const [sendingFollowUpId, setSendingFollowUpId] = useState<string | null>(null);

  // MFA / TOTP 2FA States
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaUri, setMfaUri] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [isSubmittingMfa, setIsSubmittingMfa] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [enrollSuccess, setEnrollSuccess] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState(false);

  // Extract initial address parts
  let initialStreet = '';
  let initialNumber = '';
  let initialCity = 'Gran Mendoza';

  if (typeof d.address === 'string') {
    initialStreet = d.address;
  } else if (d.address && typeof d.address === 'object') {
    initialStreet = d.address.street || '';
    initialNumber = d.address.number || '';
    initialCity = d.address.city || 'Gran Mendoza';
  }

  const [fullName, setFullName] = useState(d.fullName || d.repFullName || '');
  const [companyName, setCompanyName] = useState(d.companyName || '');
  const [cuit, setCuit] = useState(d.cuit || '');
  const [email, setEmail] = useState(userSession?.email || d.email || d.institutionalEmail || '');
  const [phone, setPhone] = useState(d.phone || d.institutionalPhone || '');
  const [street, setStreet] = useState(initialStreet);
  const [streetNumber, setStreetNumber] = useState(initialNumber);
  const [city, setCity] = useState(initialCity);
  const [nearestBranch, setNearestBranch] = useState(() =>
    resolveConfiguredBranch(d.nearestBranch || userSession?.branch || '', false)
  );
  const [companyLocation, setCompanyLocation] = useState(d.companyLocation || '');
  const [locationUrl, setLocationUrl] = useState(d.locationUrl || '');
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Avatar and password states
  const [avatarUrl, setAvatarUrl] = useState(userSession?.avatarUrl || '');
  const [showPassword, setShowPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState<string>(() => {
    if (!userSession) return '';
    if (userSession.password) return userSession.password;
    try {
      const userEmail = (userSession.email || '').toLowerCase().trim();
      const userId = userSession.id;
      if (userSession.role === 'employee') {
        const emps = JSON.parse(localStorage.getItem('pampero_employees') || '[]');
        const emp = emps.find((e: any) => (e.id && e.id === userId) || (e.email && e.email.toLowerCase().trim() === userEmail));
        if (emp?.password) return emp.password;
      }
      const users = JSON.parse(localStorage.getItem('pampero_registered_users') || '[]');
      const u = users.find((x: any) => (x.id && x.id === userId) || (x.email && x.email.toLowerCase().trim() === userEmail));
      if (u?.password) return u.password;
      if (u?.initialPassword) return u.initialPassword;
      if (userSession.role === 'admin') return 'pampero2026!';
    } catch {}
    return 'pampero2026';
  });

  // Sync form fields when modal opens or active userSession changes
  useEffect(() => {
    if (!isOpen || !userSession) return;
    const data = userSession.clientData || {};
    let nextStreet = '';
    let nextNumber = '';
    let nextCity = 'Gran Mendoza';
    if (typeof data.address === 'string') {
      nextStreet = data.address;
    } else if (data.address && typeof data.address === 'object') {
      nextStreet = data.address.street || '';
      nextNumber = data.address.number || '';
      nextCity = data.address.city || 'Gran Mendoza';
    }
    setActiveTab(initialTab);
    setFullName(data.fullName || data.repFullName || '');
    setCompanyName(data.companyName || '');
    setCuit(data.cuit || '');
    setEmail(userSession.email || data.email || data.institutionalEmail || '');
    setPhone(data.phone || data.institutionalPhone || '');
    setStreet(nextStreet);
    setStreetNumber(nextNumber);
    setCity(nextCity);
    setNearestBranch(resolveConfiguredBranch(data.nearestBranch || userSession.branch || '', false));
    setCompanyLocation(data.companyLocation || '');
    setLocationUrl(data.locationUrl || '');
    setAvatarUrl(userSession.avatarUrl || '');
    setSavedSuccess(false);
  }, [isOpen, userSession?.id, userSession?.email, initialTab]);

  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      alert('La imagen seleccionada no debe superar los 3MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setAvatarUrl(result);
    };
    reader.readAsDataURL(file);
  };

  // Check initial MFA enrollment status
  useEffect(() => {
    if (!userSession) {
      setIsEnrolled(false);
      return;
    }
    if (userSession.mfaEnrolled || userSession.totpSecret) {
      setIsEnrolled(true);
      return;
    }
    if (typeof window !== 'undefined') {
      const adminMfa = localStorage.getItem('pampero_admin_mfa_enrolled');
      const adminSecret = localStorage.getItem('pampero_admin_totp_secret');
      if (userSession.role === 'admin' && (adminMfa === 'true' || Boolean(adminSecret))) {
        setIsEnrolled(true);
        return;
      }

      const userEmail = (userSession.email || '').toLowerCase().trim();
      const userId = userSession.id;

      try {
        const empList: any[] = JSON.parse(localStorage.getItem('pampero_employees') || '[]');
        const emp = empList.find((e: any) => (e.id && e.id === userId) || (e.email && e.email.toLowerCase().trim() === userEmail));
        if (emp?.mfaEnrolled || emp?.totpSecret) {
          setIsEnrolled(true);
          return;
        }
      } catch {}

      try {
        const uList: any[] = JSON.parse(localStorage.getItem('pampero_registered_users') || '[]');
        const u = uList.find((e: any) => (e.id && e.id === userId) || (e.email && e.email.toLowerCase().trim() === userEmail));
        if (u?.mfaEnrolled || u?.totpSecret) {
          setIsEnrolled(true);
          return;
        }
      } catch {}
    }
    setIsEnrolled(false);
  }, [userSession]);

  const [rejectingQuoteId, setRejectingQuoteId] = useState<string | null>(null);
  const [profileRejectionReason, setProfileRejectionReason] = useState('');
  const [isSubmittingQuoteAction, setIsSubmittingQuoteAction] = useState(false);
  const [quoteActionSuccess, setQuoteActionSuccess] = useState<string | null>(null);

  // Load live CRM orders, deleted order tombstones, and dynamic Kanban columns
  useEffect(() => {
    if (!isOpen || !userSession) return;
    const unsubOrders = subscribeToCRMOrders((orders: CRMOrder[]) => {
      setLiveCrmOrders(Array.isArray(orders) ? orders : []);
    });
    const unsubDeleted = subscribeToDeletedCRMOrders((records: DeletedCRMOrderRecord[]) => {
      setDeletedOrders(Array.isArray(records) ? records : []);
    });
    const unsubCols = subscribeToKanbanColumns((data) => {
      if (Array.isArray(data.companies) && data.companies.length > 0) {
        setCompanyColumns(data.companies);
      }
    });

    return () => {
      unsubOrders();
      unsubDeleted();
      unsubCols();
    };
  }, [isOpen, userSession?.id, userSession?.email]);

  const normalizeKey = (val?: string) =>
    String(val || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const firstColId = companyColumns[0]?.id || 'cotizacion';
  const approvedColId = useMemo(() => {
    const match = companyColumns.find((c) => {
      const k = normalizeKey(`${c.id} ${c.label}`);
      return k.includes('sena') || k.includes('aprob');
    });
    return match?.id || companyColumns[1]?.id || 'sena_50';
  }, [companyColumns]);

  const rawWhatsapp = String(theme?.whatsappNumber || '5492615276713').replace(/\D/g, '');
  const cleanWhatsapp = rawWhatsapp.startsWith('54') ? rawWhatsapp : `549${rawWhatsapp}`;

  const quoteHistory = useMemo(() => {
    if (!userSession) return [];
    const uEmail = (userSession?.email || '').toLowerCase().trim();
    const uId = userSession?.id;
    const uComp = (userSession?.clientData?.companyName || '').toLowerCase().trim();
    const uName = (userSession?.clientData?.fullName || userSession?.name || '').toLowerCase().trim();

    const matchesUser = (o: { userId?: string; clientEmail?: string; clientName?: string }) => {
      if (uId && o.userId && String(o.userId) === String(uId)) return true;
      const oEmail = (o.clientEmail || '').toLowerCase().trim();
      if (uEmail && oEmail && (oEmail === uEmail || oEmail.includes(uEmail) || uEmail.includes(oEmail))) return true;
      const oName = (o.clientName || '').toLowerCase().trim();
      if (uComp && oName && (oName.includes(uComp) || uComp.includes(oName))) return true;
      if (uName && oName && (oName.includes(uName) || uName.includes(oName))) return true;
      return false;
    };

    const matchedCrmOrders = liveCrmOrders
      .filter((o) => matchesUser(o))
      .map((o) => ({ ...o, _historyState: 'live' as const }));

    const liveIds = new Set<string>();
    matchedCrmOrders.forEach((o) => {
      if (o.id) liveIds.add(String(o.id));
      if (o.orderNumber) liveIds.add(String(o.orderNumber));
      if (o.trackingCode) liveIds.add(String(o.trackingCode));
    });

    const combined: any[] = [...matchedCrmOrders];

    // Add deleted tombstones matching this user (not present in live orders)
    deletedOrders.forEach((del) => {
      const alreadyLive =
        liveIds.has(String(del.id)) ||
        (del.orderNumber && liveIds.has(String(del.orderNumber))) ||
        (del.trackingCode && liveIds.has(String(del.trackingCode)));
      if (!alreadyLive && matchesUser(del)) {
        combined.push({
          ...del,
          status: 'eliminado',
          _historyState: 'deleted' as const,
        });
        liveIds.add(String(del.id));
        if (del.orderNumber) liveIds.add(String(del.orderNumber));
        if (del.trackingCode) liveIds.add(String(del.trackingCode));
      }
    });

    // Reconcile local legacy history items so orphaned/deleted local items don't falsely look "active"
    try {
      const userKey = userSession?.email ? userSession.email.toLowerCase().trim() : 'guest';
      const saved = localStorage.getItem(`pampero_quote_history_${userKey}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          parsed.forEach((lq) => {
            const existsInLiveOrDeleted =
              (lq.id && liveIds.has(String(lq.id))) ||
              (lq.orderNumber && liveIds.has(String(lq.orderNumber))) ||
              (lq.trackingCode && liveIds.has(String(lq.trackingCode)));
            if (!existsInLiveOrDeleted) {
              const delMatch = deletedOrders.find(
                (d) =>
                  d.id === lq.id ||
                  (d.orderNumber && d.orderNumber === lq.id) ||
                  (d.trackingCode && d.trackingCode === lq.id)
              );
              combined.push({
                ...lq,
                _historyState: delMatch ? ('deleted' as const) : ('unlinked_local' as const),
                deletedAt: delMatch?.deletedAt,
                deletedReason: delMatch?.deletedReason,
                _localLegacyId: lq.id,
              });
            }
          });
        }
      }
    } catch {}

    combined.sort((a, b) => {
      const timeA = new Date(a.updatedAt || a.deletedAt || a.date || a.createdAt || 0).getTime();
      const timeB = new Date(b.updatedAt || b.deletedAt || b.date || b.createdAt || 0).getTime();
      return timeB - timeA;
    });

    return combined;
  }, [liveCrmOrders, deletedOrders, userSession, localLegacyTick]);

  const removeOrphanedLocalQuote = (legacyId: string) => {
    try {
      const userKey = userSession?.email ? userSession.email.toLowerCase().trim() : 'guest';
      const key = `pampero_quote_history_${userKey}`;
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(saved)) {
        localStorage.setItem(key, JSON.stringify(saved.filter((x: any) => x.id !== legacyId)));
        setLocalLegacyTick((t) => t + 1);
      }
    } catch {}
  };

  if (!isOpen || !userSession) return null;

  const handleProfileAcceptQuote = async (order: CRMOrder) => {
    if (!window.confirm('¿Confirmás la aprobación de esta cotización? Tu pedido pasará a aprobado en Gestión Pampero.')) {
      return;
    }
    setIsSubmittingQuoteAction(true);
    setQuoteActionSuccess(null);
    try {
      const now = new Date().toISOString();
      const todayIso = now.split('T')[0];
      const currentCol = order.columnId || order.status;
      const shouldAdvance =
        normalizeKey(currentCol) === normalizeKey(firstColId) ||
        normalizeKey(currentCol) === 'cotizacion' ||
        normalizeKey(currentCol) === 'cancelado';
      const nextStage = shouldAdvance ? approvedColId : currentCol;
      const clientLabel = userSession.clientData?.fullName || userSession.name || userSession.email || 'Cliente';

      const prevObs: ObservationHistoryEntry[] = Array.isArray(order.observationHistory)
        ? order.observationHistory
        : [];
      const newEntry: ObservationHistoryEntry = {
        id: `obs-cli-ok-${Date.now()}`,
        observationDate: todayIso,
        text: 'El cliente aceptó y confirmó la cotización desde su Historial de Cotizaciones.',
        author: `${clientLabel} (Cliente)`,
        createdAt: now,
      };

      const updatedOrder: CRMOrder = {
        ...order,
        clientApprovalStatus: 'aprobada',
        clientApprovalDate: now,
        clientRejectionReason: undefined,
        status: nextStage as any,
        columnId: nextStage,
        observationHistory: [newEntry, ...prevObs],
        updatedAt: now,
      };
      await saveCRMOrder(updatedOrder);
      await recordAuditLog({
        userName: clientLabel,
        userEmail: userSession.email || 'cliente@portal.pampero',
        userRole: userSession.role || 'client',
        module: 'CRM_Cotizaciones',
        action: 'Aprobar_Cotizacion',
        details: `El cliente aprobó la cotización para el pedido ${order.trackingCode || order.orderNumber || order.id} desde su perfil.`,
        targetId: order.id,
      });

      const chatRes = await sendClientOrderMessageToTeam({
        order: updatedOrder,
        userSession,
        messageText: 'He aceptado la cotización desde mi historial. ¡Avanzamos!',
        actionType: 'accept',
      });
      if (chatRes.threadId) setLastQuoteChatThreadId(chatRes.threadId);

      setQuoteActionSuccess('¡Cotización aprobada con éxito! Ya se actualizó en Gestión Pampero y se notificó al asesor.');
      setTimeout(() => setQuoteActionSuccess(null), 5000);
    } catch (err: any) {
      alert('Error al confirmar cotización: ' + (err?.message || 'Error'));
    } finally {
      setIsSubmittingQuoteAction(false);
    }
  };

  const handleProfileRejectQuote = async (order: CRMOrder) => {
    const cleanReason = profileRejectionReason.trim();
    if (!cleanReason) {
      alert('Por favor ingresá el motivo del rechazo o mensaje para que el asesor pueda ayudarte.');
      return;
    }
    setIsSubmittingQuoteAction(true);
    setQuoteActionSuccess(null);
    try {
      const now = new Date().toISOString();
      const todayIso = now.split('T')[0];
      const clientLabel = userSession.clientData?.fullName || userSession.name || userSession.email || 'Cliente';

      const prevObs: ObservationHistoryEntry[] = Array.isArray(order.observationHistory)
        ? order.observationHistory
        : [];
      const newEntry: ObservationHistoryEntry = {
        id: `obs-cli-rej-${Date.now()}`,
        observationDate: todayIso,
        text: `Cotización rechazada / no aceptada por el cliente: "${cleanReason}"`,
        author: `${clientLabel} (Cliente)`,
        createdAt: now,
      };

      const updatedOrder: CRMOrder = {
        ...order,
        clientApprovalStatus: 'rechazada',
        clientRejectionReason: cleanReason,
        clientRejectionDate: now,
        status: firstColId as any,
        columnId: firstColId,
        observationHistory: [newEntry, ...prevObs],
        updatedAt: now,
      };
      await saveCRMOrder(updatedOrder);
      await recordAuditLog({
        userName: clientLabel,
        userEmail: userSession.email || 'cliente@portal.pampero',
        userRole: userSession.role || 'client',
        module: 'CRM_Cotizaciones',
        action: 'Rechazar_Cotizacion',
        details: `El cliente rechazó la cotización para el pedido ${order.trackingCode || order.orderNumber || order.id} desde su perfil. Motivo: ${cleanReason}`,
        targetId: order.id,
      });

      const chatRes = await sendClientOrderMessageToTeam({
        order: updatedOrder,
        userSession,
        messageText: cleanReason,
        actionType: 'reject',
      });
      if (chatRes.threadId) setLastQuoteChatThreadId(chatRes.threadId);

      setRejectingQuoteId(null);
      setProfileRejectionReason('');
      setQuoteActionSuccess(
        `Cotización rechazada y mensaje enviado al equipo${chatRes.recipientName ? ` (${chatRes.recipientName})` : ''}.`
      );
      setTimeout(() => setQuoteActionSuccess(null), 6000);
    } catch (err: any) {
      alert('Error al rechazar cotización: ' + (err?.message || 'Error'));
    } finally {
      setIsSubmittingQuoteAction(false);
    }
  };

  const handleProfileSendFollowUp = async (order: CRMOrder) => {
    const key = order.id;
    const msg = (followUpTexts[key] || '').trim();
    if (!msg) return;
    setSendingFollowUpId(key);
    try {
      const chatRes = await sendClientOrderMessageToTeam({
        order,
        userSession,
        messageText: msg,
        actionType: normalizeClientApprovalStatus(order.clientApprovalStatus) === 'rechazada' ? 'reject' : 'inquiry',
      });
      if (chatRes.threadId) setLastQuoteChatThreadId(chatRes.threadId);
      setFollowUpTexts((prev) => ({ ...prev, [key]: '' }));
      setQuoteActionSuccess(`Mensaje enviado por Chat Interno${chatRes.recipientName ? ` a ${chatRes.recipientName}` : ''}.`);
      setTimeout(() => setQuoteActionSuccess(null), 5000);
    } catch (err: any) {
      alert('No se pudo enviar el mensaje: ' + (err?.message || 'Error'));
    } finally {
      setSendingFollowUpId(null);
    }
  };

  const handleStartEnrollment = () => {
    const newSecret = generateRandomBase32Secret(16);
    const accountLabel = userSession.email || fullName || 'usuario';
    const uri = buildTotpUri(accountLabel, newSecret, 'Pampero Gran Mendoza');
    setMfaSecret(newSecret);
    setMfaUri(uri);
    setMfaCode('');
    setEnrollError(null);
    setEnrollSuccess(null);
    setIsEnrolling(true);
  };

  const handleCopySecret = () => {
    if (mfaSecret && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(mfaSecret);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 2000);
    }
  };

  const handleConfirmEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnrollError(null);
    setEnrollSuccess(null);
    setIsSubmittingMfa(true);

    try {
      const res = await verifyAndEnrollUserTotp(userSession, mfaSecret, mfaCode);
      if (res.success) {
        setIsEnrolled(true);
        setIsEnrolling(false);
        setEnrollSuccess('¡Autenticador vinculado y activado con éxito! A partir de tu próximo inicio de sesión, podés ingresar seleccionando la opción "Autenticador" con el código de tu celular.');
        const updatedSession: UserSession = {
          ...userSession,
          totpSecret: mfaSecret,
          mfaEnrolled: true,
        };
        onUpdateSession(updatedSession);
      } else {
        setEnrollError(res.error || 'Código incorrecto. Verificá los 6 dígitos generados por tu aplicación.');
      }
    } catch (err: any) {
      setEnrollError(err?.message || 'Error al validar el código.');
    } finally {
      setIsSubmittingMfa(false);
    }
  };

  const handleDisableMfa = async () => {
    if (!window.confirm('¿Estás seguro de que deseás desvincular el autenticador de tu cuenta?')) {
      return;
    }
    setEnrollError(null);
    setEnrollSuccess(null);
    try {
      await disableUserTotp(userSession);
      setIsEnrolled(false);
      setIsEnrolling(false);
      setMfaSecret('');
      setMfaUri('');
      setMfaCode('');
      setEnrollSuccess('Autenticador desvinculado con éxito. Podés ingresar únicamente con tu contraseña.');
      const updatedSession: UserSession = {
        ...userSession,
        totpSecret: undefined,
        mfaEnrolled: false,
      };
      onUpdateSession(updatedSession);
    } catch (err: any) {
      setEnrollError(err?.message || 'Error al desvincular autenticador.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const formattedAddressStr = streetNumber.trim()
      ? `${street.trim()} ${streetNumber.trim()} (${city.trim()})`
      : `${street.trim()} (${city.trim()})`;

    const updatedData = {
      ...d,
      fullName: fullName.trim(),
      companyName: companyName.trim(),
      repFullName: fullName.trim(),
      cuit: cuit.trim(),
      email: email.trim(),
      institutionalEmail: email.trim(),
      phone: phone.trim(),
      institutionalPhone: phone.trim(),
      address: {
        street: street.trim(),
        number: streetNumber.trim(),
        city: city.trim(),
      },
      addressString: formattedAddressStr,
      nearestBranch: nearestBranch || 'Maipú',
      companyLocation: companyLocation.trim() || undefined,
      locationUrl: locationUrl.trim() || undefined,
    };

    const updatedSession: UserSession = {
      ...userSession,
      email: email.trim(),
      branch: nearestBranch || userSession.branch,
      clientData: updatedData,
      avatarUrl: avatarUrl.trim() || undefined,
    };

    // 1. Save to pampero_user_session (compatible with App.tsx) and pampero_session
    try {
      localStorage.setItem('pampero_user_session', JSON.stringify(updatedSession));
      localStorage.setItem('pampero_session', JSON.stringify(updatedSession));
    } catch {}

    // 2. Persist to Cloud Firestore and pampero_registered_users pool
    const registeredUserToSave: RegisteredUser = {
      id: userSession.id,
      name: isCompany ? (companyName.trim() || fullName.trim()) : fullName.trim(),
      repName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      cuitOrDni: cuit.trim(),
      address: formattedAddressStr,
      city: city.trim(),
      nearestBranch: nearestBranch || 'Maipú',
      companyLocation: companyLocation.trim() || undefined,
      locationUrl: locationUrl.trim() || undefined,
      type: isCompany ? 'empresa' : 'consumidor',
      role: userSession.role || 'client',
      status: 'active',
      pricingTier: isCompany ? 'Corporativo / Mayorista' : 'Consumidor Final',
      avatarUrl: avatarUrl.trim() || undefined,
      createdAt: (userSession as any).createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    saveFirestoreUser(registeredUserToSave).catch((err) => {
      console.warn('[FIRESTORE] Error guardando perfil de cliente:', err);
    });

    try {
      const usersStr = localStorage.getItem('pampero_registered_users');
      if (usersStr) {
        const users = JSON.parse(usersStr);
        const updatedUsers = users.map((u: any) => {
          if (u.id === userSession.id || (userSession.email && u.email === userSession.email)) {
            return {
              ...u,
              ...registeredUserToSave,
            };
          }
          return u;
        });
        localStorage.setItem('pampero_registered_users', JSON.stringify(updatedUsers));
      }
    } catch {}

    // 3. If employee, update employee list
    if (userSession.role === 'employee') {
      try {
        const empList: any[] = JSON.parse(localStorage.getItem('pampero_employees') || '[]');
        const updatedEmps = empList.map((emp) => {
          if (emp.id === userSession.id || (userSession.email && emp.email?.toLowerCase().trim() === userSession.email.toLowerCase().trim())) {
            return { ...emp, avatarUrl: avatarUrl.trim() || undefined };
          }
          return emp;
        });
        localStorage.setItem('pampero_employees', JSON.stringify(updatedEmps));
      } catch {}
    }

    onUpdateSession(updatedSession);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-fadeIn">
      <div className="bg-[#F5F2EC] rounded-xs border border-[#DCD4C9] shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between border-b border-[#DCD4C9]">
          <div className="flex items-center gap-3">
            <div 
              style={{ backgroundColor: `${accent}30`, borderColor: `${accent}80` }}
              className="w-10 h-10 rounded-full border overflow-hidden flex items-center justify-center text-white shrink-0"
            >
              {Boolean(avatarUrl && avatarUrl.trim()) ? (
                <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              ) : userSession.role === 'admin' ? (
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              ) : isCompany ? (
                <Building2 className="w-5 h-5 text-amber-300" />
              ) : (
                <User className="w-5 h-5 text-white" />
              )}
            </div>
            <div>
              <h3 className="font-display text-lg text-white font-bold tracking-wider uppercase leading-none">
                Mi Perfil de Usuario
              </h3>
              <p className="text-[11px] text-[#DCD4C9]/70 mt-1">
                {isCompany ? 'Cuenta Corporativa / Empresa' : 'Consumidor Final'} · Pampero Gran Mendoza
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/60 hover:text-white p-1.5 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex flex-wrap sm:flex-nowrap items-center border-b border-[#DCD4C9] bg-[#ECE5DC]/60 px-5 pt-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            style={activeTab === 'profile' ? { borderColor: accent, color: '#18231C' } : {}}
            className={`py-3 px-3.5 text-xs font-bold uppercase tracking-wide transition-colors border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'profile'
                ? 'border-b-2 font-black'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Datos de Contacto</span>
          </button>

          {/* Apartado de Seguridad (Visible y funcional TANTO para cuentas con rol admin como employee) */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('security');
              setEnrollError(null);
            }}
            style={activeTab === 'security' ? { borderColor: accent, color: '#18231C' } : {}}
            className={`py-3 px-3.5 text-xs font-bold uppercase tracking-wide transition-colors border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'security'
                ? 'border-b-2 font-black'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#B9522F]" />
            <span>Seguridad</span>
            {isEnrolled ? (
              <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-100 text-emerald-800 font-bold border border-emerald-300 leading-none">
                2FA Activo
              </span>
            ) : (
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" title="2FA Pendiente" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('quotes')}
            style={activeTab === 'quotes' ? { borderColor: accent, color: '#18231C' } : {}}
            className={`py-3 px-3.5 text-xs font-bold uppercase tracking-wide transition-colors border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'quotes'
                ? 'border-b-2 font-black'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Historial de Cotizaciones</span>
            {quoteHistory.length > 0 && (
              <span 
                style={{ backgroundColor: accent, color: '#18231C' }}
                className="px-2 py-0.5 text-[10px] rounded-full font-mono font-bold leading-none"
              >
                {quoteHistory.length}
              </span>
            )}
          </button>
        </div>

        {/* Content form */}
        {activeTab === 'profile' && (
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {savedSuccess && (
            <div className="p-3 bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-xs text-xs font-bold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600" />
              ¡Datos actualizados con éxito! Tus cotizaciones ahora llevarán esta información.
            </div>
          )}

          {/* Avatar Profile Section */}
          <div className="flex items-center gap-4 p-4 bg-white border border-[#DCD4C9] rounded-xs shadow-2xs">
            <div className="relative group shrink-0">
              <div 
                style={{ backgroundColor: `${accent}25`, borderColor: accent }}
                className="w-16 h-16 rounded-full border-2 overflow-hidden flex items-center justify-center text-[#18231C] font-black text-xl shadow-xs"
              >
                {Boolean(avatarUrl && avatarUrl.trim()) ? (
                  <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                ) : (
                  <span>{(fullName || email || 'U').charAt(0).toUpperCase()}</span>
                )}
              </div>
              <label 
                htmlFor="avatar-upload-input"
                className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center cursor-pointer transition-opacity text-white"
                title="Cambiar foto de perfil"
              >
                <Camera className="w-5 h-5 text-white" />
              </label>
              <input 
                id="avatar-upload-input" 
                type="file" 
                accept="image/*" 
                onChange={handleAvatarFile} 
                className="hidden" 
              />
            </div>

            <div className="flex-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
                Foto de Perfil (Avatar)
              </h4>
              <p className="text-[11px] text-[#6F6860] mt-0.5">
                Cargá una foto representativa (JPG o PNG). Se mostrará en el menú de navegación y en tus pedidos.
              </p>
              <div className="flex items-center gap-2 mt-2">
                <label
                  htmlFor="avatar-upload-input"
                  style={{ borderColor: '#DCD4C9' }}
                  className="px-2.5 py-1 text-[11px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] border rounded-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                >
                  <Upload className="w-3 h-3 text-[#6F6860]" />
                  <span>Subir Foto</span>
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 rounded-xs inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Quitar</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 p-3 rounded-xs text-xs text-amber-900 leading-relaxed">
            <span className="font-bold">Nota importante:</span> Estos datos de contacto y domicilio se incluyen automáticamente en cada solicitud de cotización que envíes al equipo de Pampero Gran Mendoza.
          </div>

          {isCompany && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                Razón Social / Nombre de Empresa *
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Razón Social o Empresa"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                {isCompany ? 'Representante / Contacto *' : 'Nombre Completo *'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ingresar nombre completo"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                {isCompany ? 'CUIT *' : 'DNI / CUIT'}
              </label>
              <input
                type="text"
                required={isCompany}
                value={cuit}
                onChange={(e) => setCuit(e.target.value)}
                placeholder="XX-XXXXXXXX-X"
                className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                Correo Electrónico *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@empresa.com"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                Teléfono / WhatsApp *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ej: 2612345678"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>
          </div>

          {/* Dirección */}
          <div className="border-t border-[#DCD4C9] pt-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C] mb-2 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" style={{ color: accent }} />
              Dirección de Entrega / Facturación
            </h4>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Calle / Domicilio *
                </label>
                <input
                  type="text"
                  required
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="Calle y domicilio"
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Número / Altura
                </label>
                <input
                  type="text"
                  value={streetNumber}
                  onChange={(e) => setStreetNumber(e.target.value)}
                  placeholder="Altura / Nro"
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>

            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Ciudad / Departamento / Provincia
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Localidad / Departamento"
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Sucursal Pampero Más Cercana
                </label>
                <select
                  value={nearestBranch}
                  onChange={(e) => setNearestBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                >
                  {configuredBranchNames.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Ubicación / Referencia (p/ envíos)
                </label>
                <input
                  type="text"
                  value={companyLocation}
                  onChange={(e) => setCompanyLocation(e.target.value)}
                  placeholder="Ej: Parque Industrial, Portón 3, horario..."
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Link Google Maps (Opcional)
                </label>
                <input
                  type="url"
                  value={locationUrl}
                  onChange={(e) => setLocationUrl(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full px-3 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none focus:border-[#FDB813]"
                />
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] rounded-xs transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              style={{ backgroundColor: accent }}
              className="px-5 py-2 text-xs font-bold uppercase tracking-wider text-white rounded-xs flex items-center gap-1.5 shadow-xs hover:brightness-110 transition-all cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar Cambios
            </button>
          </div>
        </form>
        )}

        {/* TAB 2: Quote History */}
        {activeTab === 'quotes' && (
          <div className="p-6 overflow-y-auto space-y-4 flex-1">
            {quoteActionSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-400 rounded-xs text-emerald-900 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{quoteActionSuccess}</span>
                </div>
                {onOpenChat && lastQuoteChatThreadId && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChat(lastQuoteChatThreadId);
                    }}
                    className="px-2.5 py-1 bg-[#18231C] text-white text-[10px] uppercase font-bold rounded-xs flex items-center gap-1 cursor-pointer"
                  >
                    <MessageSquare className="w-3 h-3 text-[#FDB813]" />
                    <span>Abrir Chat</span>
                  </button>
                )}
              </div>
            )}

            {quoteHistory.length === 0 ? (
              <div className="text-center py-10 space-y-3">
                <div className="w-12 h-12 rounded-full bg-[#ECE5DC] flex items-center justify-center mx-auto text-[#6F6860]">
                  <ShoppingBag className="w-6 h-6 stroke-[1.5]" />
                </div>
                <h4 className="font-bold text-sm text-[#18231C] uppercase tracking-wider">
                  No hay cotizaciones registradas
                </h4>
                <p className="text-xs text-[#6F6860] max-w-xs mx-auto">
                  Cada vez que solicites un presupuesto o envíes una cotización por la web o WhatsApp, quedará registrada automáticamente en tu historial sincronizado en vivo con Gestión Pampero.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#DCD4C9]">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#4A453F]">
                    {quoteHistory.length} {quoteHistory.length === 1 ? 'Cotización / Pedido' : 'Cotizaciones / Pedidos'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'active', label: 'En Gestión' },
                        { id: 'approved', label: 'Aprobados' },
                        { id: 'rejected_deleted', label: 'No Aceptados / Bajas' },
                        { id: 'finished', label: 'Finalizados' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setQuoteFilter(f.id)}
                        className={`px-2 py-1 text-[10px] font-bold uppercase rounded-xs border transition-colors cursor-pointer ${
                          quoteFilter === f.id
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9] hover:text-[#18231C]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {quoteHistory
                  .filter((q) => {
                    if (quoteFilter === 'all') return true;
                    const isDeleted = q._historyState === 'deleted' || q._historyState === 'unlinked_local';
                    const colNorm = normalizeKey(q.columnId || q.status);
                    const approval = normalizeClientApprovalStatus(q.clientApprovalStatus);
                    const isCancelled = colNorm === 'cancelado' || normalizeKey(q.status) === 'cancelado';
                    const isFinished =
                      Boolean(q.archivedToHistory || q.retiredAt) ||
                      colNorm === 'entregado' ||
                      colNorm.includes('cerrad') ||
                      colNorm.includes('retir');
                    if (quoteFilter === 'rejected_deleted') {
                      return isDeleted || isCancelled || approval === 'rechazada';
                    }
                    if (quoteFilter === 'finished') return !isDeleted && isFinished;
                    if (quoteFilter === 'approved') return !isDeleted && !isCancelled && approval === 'aprobada';
                    if (quoteFilter === 'active') return !isDeleted && !isCancelled && !isFinished;
                    return true;
                  })
                  .map((q, idx) => {
                  const dateStr = q.date ? formatDateTime(q.date) : 'Fecha reciente';
                  const updatedStr = q.updatedAt ? formatDateTime(q.updatedAt) : null;
                  const isDeleted = q._historyState === 'deleted';
                  const isUnlinkedLocal = q._historyState === 'unlinked_local';
                  const isLiveOrder = q._historyState === 'live';
                  const approval = normalizeClientApprovalStatus(q.clientApprovalStatus);
                  const colKey = normalizeKey(q.columnId || q.status);
                  const isCancelled = colKey === 'cancelado' || normalizeKey(q.status) === 'cancelado';
                  const isFinished =
                    Boolean(q.archivedToHistory || q.retiredAt) ||
                    colKey === 'entregado' ||
                    colKey.includes('cerrad') ||
                    colKey.includes('retir');
                  const isRejectingThis = rejectingQuoteId === (q.id || String(idx));

                  const dynamicCol = companyColumns.find((c) => normalizeKey(c.id) === colKey);
                  let statusLabel = dynamicCol ? fixUtf8Encoding(dynamicCol.label) : 'En Gestión';
                  let statusCls = 'bg-amber-50 border-amber-200 text-amber-900';

                  if (isDeleted) {
                    statusLabel = 'Eliminado en Gestión';
                    statusCls = 'bg-rose-100 border-rose-300 text-rose-900';
                  } else if (isUnlinkedLocal) {
                    statusLabel = 'No vigente / Eliminado';
                    statusCls = 'bg-neutral-200 border-neutral-300 text-neutral-800';
                  } else if (isCancelled) {
                    statusLabel = 'Cancelado / No Aceptado';
                    statusCls = 'bg-rose-100 border-rose-300 text-rose-900';
                  } else if (approval === 'rechazada') {
                    statusLabel = `Rechazada · ${dynamicCol ? fixUtf8Encoding(dynamicCol.label) : 'En revisión'}`;
                    statusCls = 'bg-rose-50 border-rose-300 text-rose-900';
                  } else if (isFinished) {
                    statusLabel = 'Entregado / Finalizado';
                    statusCls = 'bg-blue-100 border-blue-300 text-blue-900';
                  } else if (approval === 'aprobada') {
                    statusLabel = `Aceptada · ${dynamicCol ? fixUtf8Encoding(dynamicCol.label) : 'Aprobado'}`;
                    statusCls = 'bg-emerald-100 border-emerald-300 text-emerald-900';
                  } else if (dynamicCol) {
                    statusCls = 'bg-emerald-50 border-emerald-200 text-emerald-800';
                  } else if (q.status === 'enviada_whatsapp') {
                    statusLabel = 'Enviada por WhatsApp';
                  }

                  const orderCode = q.trackingCode || q.orderNumber || q.id || `COT-#${idx + 1}`;
                  const followUpMsg = followUpTexts[q.id] || '';
                  const whatsappRejectUrl = `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(
                    `Hola Pampero Gran Mendoza, te escribo por la cotización ${orderCode} (${q.clientName || userSession.name || ''}): ${
                      followUpMsg.trim() || q.clientRejectionReason || 'Quisiera hacer una consulta.'
                    }`
                  )}`;

                  return (
                    <div
                      key={q.id || idx}
                      className={`bg-white border rounded-xs p-4 space-y-3 shadow-2xs transition-colors ${
                        isDeleted || isCancelled || approval === 'rechazada'
                          ? 'border-rose-300'
                          : isUnlinkedLocal
                          ? 'border-neutral-300 opacity-85'
                          : 'border-[#DCD4C9] hover:border-[#18231C]'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-[#ECE5DC] pb-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-xs text-[#18231C] bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-xs">
                              {orderCode}
                            </span>
                            <span className={`px-2 py-0.5 border text-[10px] font-bold uppercase rounded-xs ${statusCls}`}>
                              {statusLabel}
                            </span>
                            {q.branch && (
                              <span className="px-1.5 py-0.5 bg-neutral-100 text-neutral-800 text-[10px] font-bold uppercase rounded-xs border border-neutral-300">
                                Sucursal: {fixUtf8Encoding(q.branch)}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6F6860] mt-1.5">
                            <Clock className="w-3.5 h-3.5" style={{ color: accent }} />
                            <span>Creado: {dateStr}</span>
                            {updatedStr && <span>· Act.: {updatedStr}</span>}
                            {q.seller && (
                              <span className="ml-1 font-medium">· Asesor: {fixUtf8Encoding(q.seller)}</span>
                            )}
                          </div>
                        </div>

                        <div className="sm:text-right">
                          <span className="text-[10px] text-[#6F6860] uppercase block font-bold">
                            {Number(q.totalInvoiced) > 0 ? 'Total Facturado' : 'Total Estimado'}
                          </span>
                          <span className="font-mono font-bold text-sm text-[#18231C]">
                            ${(Number(q.totalInvoiced) > 0 ? Number(q.totalInvoiced) : (q.totalEstimated || 0)).toLocaleString('es-AR')}
                          </span>
                        </div>
                      </div>

                      {/* Deleted / Unlinked explanation */}
                      {(isDeleted || isUnlinkedLocal) && (
                        <div className="p-2.5 bg-rose-50/70 border border-rose-200 rounded-xs text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <strong className="block">
                              {isDeleted
                                ? 'Este pedido fue eliminado o dado de baja en Gestión Pampero.'
                                : 'Esta cotización ya no figura activa en Gestión (eliminada o sin sincronizar).'}
                            </strong>
                            {q.deletedReason && (
                              <span className="text-[11px] text-rose-800">
                                Motivo: {fixUtf8Encoding(q.deletedReason)}
                                {q.deletedAt ? ` (${formatDateTime(q.deletedAt)})` : ''}
                              </span>
                            )}
                          </div>
                          {isUnlinkedLocal && q._localLegacyId && (
                            <button
                              type="button"
                              onClick={() => removeOrphanedLocalQuote(q._localLegacyId)}
                              className="px-2.5 py-1 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Quitar del historial</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Cancelled explanation */}
                      {isCancelled && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xs text-xs text-rose-900 space-y-1">
                          <strong>Pedido Cancelado / No Aceptado en Gestión</strong>
                          {q.blockReason && (
                            <p className="text-[11px] text-rose-800">Motivo: {fixUtf8Encoding(q.blockReason)}</p>
                          )}
                        </div>
                      )}

                      {/* Items list summary */}
                      {Array.isArray(q.items) && q.items.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[10px] uppercase font-bold text-[#6F6860] tracking-wider block">
                            Artículos ({q.totalUnits || q.items?.length || 0} prendas):
                          </span>
                          <div className="space-y-1 max-h-36 overflow-y-auto">
                            {q.items.map((it: any, itemIdx: number) => {
                              const pName = it.product?.name || it.productName || it.name || 'Producto';
                              const pCode = it.product?.code || it.productCode || '';
                              const qty = it.quantity || 1;
                              const size = it.selectedSize ? `Talle: ${it.selectedSize}` : '';
                              const color = it.selectedColor ? `Color: ${it.selectedColor}` : '';
                              const details = [size, color].filter(Boolean).join(' · ');

                              return (
                                <div key={itemIdx} className="flex items-center justify-between text-xs py-1 px-2 rounded-xs bg-[#FAF8F5]">
                                  <div className="truncate pr-2">
                                    <span className="font-bold text-[#18231C]">{qty}x </span>
                                    <span className="font-medium text-[#18231C]">{pName}</span>
                                    {pCode && <span className="font-mono text-[10px] text-[#6F6860] ml-1">({pCode})</span>}
                                    {details && <span className="text-[10px] text-[#6F6860] block">{details}</span>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {q.observations && (
                        <p className="text-[11px] text-[#6F6860] bg-[#FAF8F5] p-2 rounded-xs italic">
                          "{fixUtf8Encoding(q.observations)}"
                        </p>
                      )}

                      {/* PDF Adjunto (Cotización y Factura) */}
                      {(q.quotePdfUrl || q.invoicePdfUrl) && (
                        <div className="pt-2 border-t border-[#ECE5DC] space-y-2">
                          {q.quotePdfUrl && (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="w-4 h-4 text-red-600 shrink-0" />
                                <span className="text-xs font-bold text-[#18231C] truncate max-w-xs">
                                  {q.quotePdfName || `Cotizacion_${orderCode}.pdf`}
                                </span>
                              </div>
                              <a
                                href={q.quotePdfUrl}
                                download={q.quotePdfName || `Cotizacion_${orderCode}.pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-[11px] font-bold uppercase rounded-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                              >
                                <Download className="w-3.5 h-3.5 text-[#FDB813]" />
                                <span>Descargar Cotización PDF</span>
                              </a>
                            </div>
                          )}

                          {q.invoicePdfUrl && (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <Receipt className="w-4 h-4 text-emerald-700 shrink-0" />
                                <span className="text-xs font-bold text-emerald-950 truncate max-w-xs">
                                  Factura: {q.invoicePdfName || `Factura_${orderCode}.pdf`}
                                </span>
                              </div>
                              <a
                                href={q.invoicePdfUrl}
                                download={q.invoicePdfName || `Factura_${orderCode}.pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold uppercase rounded-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Descargar Factura</span>
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Decisiones del Cliente y Mensajería Directa (disponible para todo pedido vivo no eliminado/cancelado) */}
                      {isLiveOrder && !isCancelled && (
                        <div className="pt-2 border-t border-[#ECE5DC] space-y-2">
                          {approval === 'aprobada' ? (
                            <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-emerald-900 text-xs font-bold">
                              <div className="flex items-center gap-2">
                                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>Cotización Aceptada por vos (sincronizada con Gestión)</span>
                                {q.clientApprovalDate && (
                                  <span className="text-[10px] text-emerald-700 font-normal">
                                    ({formatDateTime(q.clientApprovalDate)})
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : approval === 'rechazada' ? (
                            <div className="p-3 bg-red-50 border border-red-300 rounded-xs text-xs space-y-2.5">
                              <div className="flex items-center justify-between gap-2 text-red-900 font-bold">
                                <div className="flex items-center gap-2">
                                  <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                                  <span>Cotización Rechazada / No Aceptada por vos</span>
                                </div>
                                {q.clientRejectionDate && (
                                  <span className="text-[10px] font-normal text-red-700">
                                    {formatDateTime(q.clientRejectionDate)}
                                  </span>
                                )}
                              </div>
                              {q.clientRejectionReason && (
                                <p className="text-[11px] text-red-900 italic bg-white/80 p-2 rounded-xs border border-red-200">
                                  "{fixUtf8Encoding(q.clientRejectionReason)}"
                                </p>
                              )}

                              {/* Enviar mensaje directo sobre el rechazo */}
                              <div className="p-2.5 bg-white border border-red-200 rounded-xs space-y-2">
                                <label className="block text-[10px] font-bold uppercase text-[#18231C]">
                                  Enviar mensaje al asesor sobre esta cotización:
                                </label>
                                <textarea
                                  rows={2}
                                  value={followUpMsg}
                                  onChange={(e) =>
                                    setFollowUpTexts((prev) => ({ ...prev, [q.id]: e.target.value }))
                                  }
                                  placeholder="Escribí una aclaración o consulta para tu asesor..."
                                  className="w-full p-2 text-xs border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] outline-none text-[#18231C]"
                                />
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleProfileSendFollowUp(q)}
                                    disabled={sendingFollowUpId === q.id || !followUpMsg.trim()}
                                    className="px-3 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-[11px] font-bold uppercase rounded-xs inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Send className="w-3 h-3 text-[#FDB813]" />
                                    <span>{sendingFollowUpId === q.id ? 'Enviando...' : 'Enviar por Chat'}</span>
                                  </button>
                                  <a
                                    href={whatsappRejectUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold uppercase rounded-xs inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>WhatsApp</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleProfileAcceptQuote(q)}
                                    disabled={isSubmittingQuoteAction}
                                    className="px-2.5 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-[10px] font-bold uppercase rounded-xs inline-flex items-center gap-1 cursor-pointer ml-auto"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Aceptar</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : !isFinished ? (
                            <div className="p-2.5 bg-amber-50/70 border border-amber-300 rounded-xs space-y-2">
                              <p className="text-[11px] text-amber-950 font-medium">
                                {q.quotePdfUrl
                                  ? 'Revisaste el PDF? Podés aceptar la cotización o rechazarla enviando un mensaje:'
                                  : 'Podés aceptar este presupuesto o rechazarlo enviando un mensaje directo al equipo:'}
                              </p>
                              {!isRejectingThis ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleProfileAcceptQuote(q)}
                                    disabled={isSubmittingQuoteAction}
                                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Aceptar Cotización</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingQuoteId(q.id || String(idx));
                                      setProfileRejectionReason('');
                                    }}
                                    disabled={isSubmittingQuoteAction}
                                    className="px-3 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-300 text-xs font-bold uppercase rounded-xs flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Rechazar y Enviar Mensaje</span>
                                  </button>
                                </div>
                              ) : (
                                <div className="p-2.5 bg-white border border-red-300 rounded-xs space-y-2">
                                  <label className="block text-[11px] font-bold uppercase text-red-900">
                                    Motivo del rechazo / Mensaje al asesor (obligatorio): *
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={profileRejectionReason}
                                    onChange={(e) => setProfileRejectionReason(e.target.value)}
                                    placeholder="Indicá el motivo del rechazo o lo que necesitás ajustar..."
                                    className="w-full p-2 text-xs border border-red-300 rounded-xs bg-[#FAF8F5] outline-none text-[#18231C]"
                                  />
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleProfileRejectQuote(q)}
                                      disabled={isSubmittingQuoteAction || !profileRejectionReason.trim()}
                                      className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1 transition-colors cursor-pointer"
                                    >
                                      <Send className="w-3 h-3" />
                                      <span>Enviar Rechazo y Mensaje</span>
                                    </button>
                                    {profileRejectionReason.trim() && (
                                      <a
                                        href={`https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(
                                          `Hola Pampero Gran Mendoza, rechazo la cotización ${orderCode} por el siguiente motivo: ${profileRejectionReason.trim()}`
                                        )}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase rounded-xs inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        <span>También WhatsApp</span>
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setRejectingQuoteId(null)}
                                      className="px-2.5 py-1 text-xs text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SECCIÓN SEGURIDAD: Enrolamiento MFA / TOTP para Admins, Empleados y Clientes */}
        {activeTab === 'security' && (
          <div className="p-6 overflow-y-auto space-y-5">
            {/* Campo de Visibilidad de Contraseña con Botón Ojito */}
            <div className="p-4 bg-white border border-[#DCD4C9] rounded-xs shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#ECE5DC] pb-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4" style={{ color: accent }} />
                  <h4 className="font-bold text-xs text-[#18231C] uppercase tracking-wider">
                    Contraseña de Acceso
                  </h4>
                </div>
                <span className="text-[10px] text-[#6F6860] uppercase font-bold bg-[#FAF8F5] px-2 py-0.5 rounded-xs border border-[#DCD4C9]">
                  {userSession.role === 'admin'
                    ? 'Administrador'
                    : userSession.role === 'employee'
                      ? (userSession.sellerRole === 'encargado' ? 'Encargado (Todos Locales)' : 'Personal')
                      : 'Cliente'}
                </span>
              </div>

              <p className="text-xs text-[#544E47] leading-relaxed">
                Podés visualizar la contraseña asignada actualmente para iniciar sesión en tu cuenta:
              </p>

              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  readOnly
                  value={currentPassword}
                  className="w-full pr-10 pl-3 py-2 text-xs font-mono font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] tracking-wider select-all outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 text-[#6F6860] hover:text-[#18231C] p-1 cursor-pointer transition-colors"
                  title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Header de la sección */}
            <div className="flex items-start gap-3 p-3.5 bg-white border border-[#DCD4C9] rounded-xs shadow-2xs">
              <div 
                style={{ backgroundColor: `${accent}25` }}
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              >
                <Smartphone className="w-5 h-5" style={{ color: '#B9522F' }} />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-sm text-[#18231C] uppercase tracking-wider">
                    Autenticación en Dos Pasos (2FA)
                  </h4>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded-xs bg-[#18231C] text-white">
                    {userSession.role === 'admin'
                      ? 'Super Admin'
                      : userSession.role === 'employee'
                        ? (userSession.sellerRole === 'encargado' ? 'Encargado · Todos Locales' : 'Personal / Gestión')
                        : 'Cliente'}
                  </span>
                </div>
                <p className="text-xs text-[#544E47] leading-relaxed mt-0.5">
                  Generá tu código QR personal para vincular <strong>Google Authenticator</strong> o <strong>Authy</strong> y proteger tus inicios de sesión.
                </p>
              </div>
            </div>

            {/* Mensajes de Alerta / Éxito */}
            {enrollError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xs text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{enrollError}</span>
              </div>
            )}

            {enrollSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xs text-xs flex items-start gap-2">
                <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{enrollSuccess}</span>
              </div>
            )}

            {/* Estado 1: Ya enrolado y no en modo de generación */}
            {isEnrolled && !isEnrolling && (
              <div className="space-y-4">
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xs">
                  <div className="flex items-center gap-2 text-emerald-800 font-bold text-xs uppercase tracking-wider mb-1">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Autenticador Vinculado y Activo</span>
                  </div>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    Tu cuenta cuenta con protección de doble factor. Podés ingresar tanto con contraseña como mediante el token numérico de 6 dígitos de tu celular en la pantalla de inicio de sesión.
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartEnrollment}
                    className="flex-1 py-2.5 px-4 bg-white border border-[#DCD4C9] hover:border-[#18231C] text-xs font-bold uppercase tracking-wider text-[#18231C] rounded-xs flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-2xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-vincular / Nuevo QR</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDisableMfa}
                    className="py-2.5 px-4 bg-white border border-red-200 hover:bg-red-50 text-xs font-bold uppercase tracking-wider text-red-600 rounded-xs cursor-pointer transition-colors"
                  >
                    Desvincular 2FA
                  </button>
                </div>
              </div>
            )}

            {/* Estado 2: No enrolado y no en modo de generación -> Botón para iniciar */}
            {!isEnrolled && !isEnrolling && (
              <div className="space-y-4">
                <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xs text-xs text-amber-950 leading-relaxed">
                  <p className="font-bold mb-1">Tu cuenta aún no tiene un autenticador vinculado.</p>
                  <p>
                    Al vincular tu aplicación, contarás con la máxima capa de seguridad corporativa. Si olvidás tu contraseña o necesitás acceso rápido, podrás entrar con el código de 6 dígitos que cambia cada 30 segundos.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleStartEnrollment}
                  style={{ backgroundColor: '#18231C', color: '#FFFFFF' }}
                  className="w-full py-3.5 px-4 font-bold text-xs uppercase tracking-[0.2em] rounded-xs hover:brightness-110 flex items-center justify-center gap-2.5 cursor-pointer transition-all shadow-xs"
                >
                  <Smartphone className="w-4 h-4 text-amber-400" />
                  <span>Vincular Autenticador (App)</span>
                </button>
              </div>
            )}

            {/* Estado 3: En proceso de enrolamiento (Muestra Código QR real + Clave secreta + Validación de 6 dígitos) */}
            {isEnrolling && (
              <div className="space-y-4 bg-white border border-[#DCD4C9] p-5 rounded-xs shadow-2xs">
                <div className="border-b border-[#DCD4C9] pb-3 flex items-center justify-between">
                  <h5 className="font-bold text-xs text-[#18231C] uppercase tracking-wider">
                    Vinculación de Dispositivo
                  </h5>
                  <span className="text-[10px] text-[#6F6860]">Paso obligatorio</span>
                </div>

                {/* Paso A: Código QR */}
                <div className="text-center">
                  <p className="text-xs text-[#544E47] mb-3">
                    <strong>1.</strong> Escaneá este código QR con <strong>Google Authenticator</strong> o <strong>Authy</strong>:
                  </p>
                  <div className="inline-block p-3.5 bg-white border-2 border-[#18231C] rounded-xs shadow-sm">
                    <QRCodeSVG 
                      value={mfaUri} 
                      size={180} 
                      level="M" 
                      marginSize={1}
                    />
                  </div>
                </div>

                {/* Paso B: Clave Secreta en texto plano por si falla la cámara */}
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] text-[#6F6860] font-semibold">
                    <strong>2.</strong> O ingresá la clave secreta manualmente (si tu cámara no escanea):
                  </p>
                  <div className="flex items-center justify-between bg-[#FAF8F5] border border-[#DCD4C9] px-3 py-2 rounded-xs">
                    <span className="font-mono text-xs font-black tracking-widest text-[#18231C] select-all">
                      {mfaSecret}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="text-xs text-[#B9522F] hover:text-[#18231C] font-bold flex items-center gap-1 cursor-pointer ml-2"
                      title="Copiar clave al portapapeles"
                    >
                      {copyFeedback ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-600">¡Copiada!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-[10px] text-[#8C847B]">
                    En tu app móvil elegí: "Ingresar clave de configuración" y escribí esta clave.
                  </p>
                </div>

                {/* Paso C: Formulario de Validación y Sellado de Enrolamiento con 6 dígitos */}
                <form onSubmit={handleConfirmEnrollment} className="pt-2 border-t border-[#DCD4C9]/70 space-y-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.2em] font-bold text-[#4A453F] mb-1.5">
                      <strong>3.</strong> INGRESÁ EL CÓDIGO DE 6 DÍGITOS GENERADO POR TU APP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000 000"
                      autoComplete="one-time-code"
                      required
                      className="w-full px-4 py-3 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono text-2xl tracking-[0.35em] text-[#18231C] font-black focus:outline-none focus:border-[#FDB813]"
                    />
                    <p className="text-[10px] text-[#8C847B] mt-1 text-center">
                      El código cambia cada 30 segundos en tu teléfono móvil.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEnrolling(false);
                        setEnrollError(null);
                      }}
                      className="flex-1 py-2.5 border border-[#DCD4C9] text-xs font-bold uppercase tracking-wider text-[#6F6860] hover:text-[#18231C] bg-white rounded-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingMfa || mfaCode.length !== 6}
                      style={{ backgroundColor: '#18231C', color: '#FFFFFF' }}
                      className="flex-1 py-2.5 font-bold text-xs uppercase tracking-wider rounded-xs hover:brightness-110 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                    >
                      {isSubmittingMfa ? (
                        <span>Validando...</span>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                          <span>Confirmar y Sellar</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
