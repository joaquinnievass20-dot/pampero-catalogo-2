import React, { useState, useEffect, useMemo } from 'react';
import {
  CRMOrder,
  DeletedCRMOrderRecord,
  ObservationHistoryEntry,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  subscribeToCRMOrders,
  subscribeToDeletedCRMOrders,
  subscribeToKanbanColumns,
  DEFAULT_COMPANY_COLUMNS,
  KanbanColumnConfig,
  saveCRMOrder,
  recordAuditLog,
  sendClientOrderMessageToTeam,
} from '../../services/firebase';
import { sanitizeObjectEncoding, fixUtf8Encoding } from '../../utils/encodingUtils';
import { normalizeClientApprovalStatus } from '../../utils/crmNormalizers';
import { formatDateTime } from '../../utils/dateUtils';
import {
  Package,
  Search,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Truck,
  Shirt,
  MessageCircle,
  Calendar,
  FileText,
  Download,
  CheckCircle,
  XCircle,
  Send,
  RotateCcw,
  Trash2,
  AlertTriangle,
  MessageSquare,
  Receipt,
} from 'lucide-react';

interface ClientOrderStatusViewProps {
  userSession: UserSession | null;
  theme: ThemeConfig;
  onBackToHome: () => void;
  onOpenCatalog?: () => void;
  onOpenChat?: (threadId?: string) => void;
}

interface StepDefinition {
  id: string;
  stepNumber: number;
  label: string;
  shortDesc: string;
  detailDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
}

const DEFAULT_STEP_META: Record<
  string,
  { shortDesc: string; detailDesc: string; icon: React.ComponentType<{ className?: string }> }
> = {
  cotizacion: {
    shortDesc: 'Revisión y verificación',
    detailDesc:
      'Tu solicitud de prendas y cantidades fue ingresada en nuestro sistema. El equipo comercial verifica stock, precios y confección.',
    icon: Clock,
  },
  sena_50: {
    shortDesc: 'Partida reservada',
    detailDesc:
      'Cotización confirmada / seña registrada. La partida de indumentaria fue apartada para corte y preparación.',
    icon: CheckCircle2,
  },
  produccion: {
    shortDesc: 'Confección y personalización',
    detailDesc:
      'Tus prendas están en taller oficial Pampero: proceso de bordados computarizados, apliques y control textil.',
    icon: Shirt,
  },
  listo: {
    shortDesc: 'Preparado en sucursal',
    detailDesc:
      '¡Pedido terminado! Las prendas completaron el control de calidad final y están listas en sucursal para retiro o envío.',
    icon: Package,
  },
  entregado: {
    shortDesc: 'Recibido con conformidad',
    detailDesc:
      'Tu pedido fue entregado y cerrado con éxito. ¡Gracias por confiar en Pampero Gran Mendoza!',
    icon: Truck,
  },
};

const normalizeKey = (s?: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const ClientOrderStatusView: React.FC<ClientOrderStatusViewProps> = ({
  userSession,
  theme,
  onBackToHome,
  onOpenCatalog,
  onOpenChat,
}) => {
  const [allOrders, setAllOrders] = useState<CRMOrder[]>([]);
  const [deletedOrders, setDeletedOrders] = useState<DeletedCRMOrderRecord[]>([]);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(DEFAULT_COMPANY_COLUMNS);
  const [searchOrderNumber, setSearchOrderNumber] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [lastChatThreadId, setLastChatThreadId] = useState<string | null>(null);
  const [followUpMessage, setFollowUpMessage] = useState('');
  const [isSendingFollowUp, setIsSendingFollowUp] = useState(false);

  const accent = theme?.accentColor || '#FDB813';
  const rawWhatsapp = String(theme?.whatsappNumber || '5492615276713').replace(/\D/g, '');
  const cleanWhatsapp = rawWhatsapp.startsWith('54') ? rawWhatsapp : `549${rawWhatsapp}`;

  // 1. Real-time subscriptions to live CRM orders, deleted tombstones, and Kanban columns
  useEffect(() => {
    const unsubOrders = subscribeToCRMOrders((fetched) => {
      const sanitized = (Array.isArray(fetched) ? fetched : []).map(sanitizeObjectEncoding);
      setAllOrders(sanitized);
      setIsLoading(false);
    });
    const unsubDeleted = subscribeToDeletedCRMOrders((records) => {
      setDeletedOrders((Array.isArray(records) ? records : []).map(sanitizeObjectEncoding));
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
  }, []);

  // Build dynamic steps synchronized with Gestión CRM columns
  const orderSteps: StepDefinition[] = useMemo(() => {
    return companyColumns.map((col, idx) => {
      const colNorm = normalizeKey(`${col.id} ${col.label}`);
      let metaKey = col.id;
      if (colNorm.includes('entreg') || colNorm.includes('retir') || colNorm.includes('cerrad')) {
        metaKey = 'entregado';
      } else if (colNorm.includes('listo')) {
        metaKey = 'listo';
      } else if (colNorm.includes('taller') || colNorm.includes('bordad') || colNorm.includes('producc')) {
        metaKey = 'produccion';
      } else if (colNorm.includes('sena') || colNorm.includes('aprob')) {
        metaKey = 'sena_50';
      } else if (colNorm.includes('cotiz')) {
        metaKey = 'cotizacion';
      }
      const meta = DEFAULT_STEP_META[metaKey] || {
        shortDesc: col.description || 'Etapa de gestión',
        detailDesc: col.description || `Tu pedido se encuentra actualmente en "${fixUtf8Encoding(col.label)}".`,
        icon: Package,
      };
      return {
        id: col.id,
        stepNumber: idx + 1,
        label: fixUtf8Encoding(col.label),
        shortDesc: col.description ? fixUtf8Encoding(col.description) : meta.shortDesc,
        detailDesc: col.description ? fixUtf8Encoding(col.description) : meta.detailDesc,
        icon: meta.icon,
        color: col.color || accent,
      };
    });
  }, [companyColumns, accent]);

  const firstColId = companyColumns[0]?.id || 'cotizacion';
  const approvedColId = useMemo(() => {
    const match = companyColumns.find((c) => {
      const k = normalizeKey(`${c.id} ${c.label}`);
      return k.includes('sena') || k.includes('aprob');
    });
    return match?.id || companyColumns[1]?.id || 'sena_50';
  }, [companyColumns]);

  // 2. Identify logged-in client details
  const clientCompany = (userSession?.clientData?.companyName || '').trim().toLowerCase();
  const clientName = (userSession?.clientData?.fullName || userSession?.name || '').trim().toLowerCase();
  const clientEmail = (userSession?.email || '').trim().toLowerCase();
  const userId = userSession?.id;

  const matchesSession = (record: {
    userId?: string;
    clientEmail?: string;
    clientName?: string;
  }) => {
    if (!userSession) return false;
    if (userId && record.userId && String(record.userId) === String(userId)) return true;
    const oEmail = (record.clientEmail || '').toLowerCase().trim();
    if (clientEmail && oEmail && (oEmail === clientEmail || oEmail.includes(clientEmail) || clientEmail.includes(oEmail))) {
      return true;
    }
    const oName = (record.clientName || '').toLowerCase().trim();
    if (clientCompany && oName && (oName.includes(clientCompany) || clientCompany.includes(oName))) return true;
    if (clientName && oName && (oName.includes(clientName) || clientName.includes(oName))) return true;
    return false;
  };

  // 3. Active & archived client orders
  const clientOrders = useMemo(() => {
    if (!userSession) return [];
    return allOrders
      .filter((o) => matchesSession(o))
      .sort((a, b) => new Date(b.updatedAt || b.date || 0).getTime() - new Date(a.updatedAt || a.date || 0).getTime());
  }, [allOrders, clientCompany, clientName, clientEmail, userId, userSession]);

  // 4. Search across live orders
  const searchedOrders = useMemo(() => {
    const q = searchOrderNumber.trim().toLowerCase();
    if (!q) return clientOrders;
    return allOrders.filter((o) => {
      const trk = (o.trackingCode || '').toLowerCase();
      const num = (o.orderNumber || o.id || '').toLowerCase();
      const name = (o.clientName || '').toLowerCase();
      return trk.includes(q) || num.includes(q) || name.includes(q);
    });
  }, [allOrders, searchOrderNumber, clientOrders]);

  // 5. Matching deleted orders (when searching or for client's history)
  const matchingDeletedOrders = useMemo(() => {
    const q = searchOrderNumber.trim().toLowerCase();
    const activeIds = new Set(allOrders.map((o) => o.id));
    const relevant = deletedOrders.filter((d) => !activeIds.has(d.id));
    if (q) {
      return relevant.filter((d) => {
        const trk = (d.trackingCode || '').toLowerCase();
        const num = (d.orderNumber || d.id || '').toLowerCase();
        const name = (d.clientName || '').toLowerCase();
        return trk.includes(q) || num.includes(q) || name.includes(q);
      });
    }
    return userSession ? relevant.filter((d) => matchesSession(d)) : [];
  }, [deletedOrders, allOrders, searchOrderNumber, userSession, clientCompany, clientName, clientEmail, userId]);

  // Always derive activeOrder LIVE from allOrders so updates never freeze
  const activeOrder = useMemo(() => {
    if (selectedOrderId) {
      const found = searchedOrders.find((o) => o.id === selectedOrderId);
      if (found) return found;
    }
    return searchedOrders[0] || null;
  }, [searchedOrders, selectedOrderId]);

  useEffect(() => {
    setShowRejectForm(false);
    setRejectionReason('');
    setLastChatThreadId(null);
    setFollowUpMessage('');
  }, [activeOrder?.id]);

  const activeColId = activeOrder ? (activeOrder.columnId || activeOrder.status || firstColId) : firstColId;
  const isCancelledOrder = Boolean(
    activeOrder && (normalizeKey(activeColId) === 'cancelado' || normalizeKey(activeOrder.status) === 'cancelado')
  );
  const activeApproval = normalizeClientApprovalStatus(activeOrder?.clientApprovalStatus);

  const getCurrentStepIndex = (order?: CRMOrder | null): number => {
    if (!order) return 0;
    const colKey = normalizeKey(order.columnId || order.status);
    if (colKey === 'cancelado') return -1;
    const exactIdx = orderSteps.findIndex((s) => normalizeKey(s.id) === colKey);
    if (exactIdx >= 0) return exactIdx;
    const statusKey = normalizeKey(order.status);
    const statusIdx = orderSteps.findIndex((s) => normalizeKey(s.id) === statusKey);
    if (statusIdx >= 0) return statusIdx;
    if (order.archivedToHistory || order.retiredAt) return Math.max(0, orderSteps.length - 1);
    return 0;
  };

  const currentStepIdx = getCurrentStepIndex(activeOrder);

  const getOrderStageBadge = (o: CRMOrder) => {
    const col = o.columnId || o.status;
    const colNorm = normalizeKey(col);
    const approval = normalizeClientApprovalStatus(o.clientApprovalStatus);
    if (colNorm === 'cancelado' || normalizeKey(o.status) === 'cancelado') {
      return { label: 'Cancelado / No Aceptado', cls: 'bg-rose-100 text-rose-900 border-rose-300' };
    }
    if (approval === 'rechazada') {
      return { label: 'Cotización Rechazada', cls: 'bg-rose-100 text-rose-900 border-rose-300' };
    }
    if (o.archivedToHistory || o.retiredAt) {
      return { label: 'Entregado / Cerrado', cls: 'bg-blue-100 text-blue-900 border-blue-300' };
    }
    const matchedCol = companyColumns.find((c) => normalizeKey(c.id) === colNorm);
    if (matchedCol) {
      return { label: fixUtf8Encoding(matchedCol.label), cls: 'bg-emerald-50 text-emerald-900 border-emerald-200' };
    }
    if (approval === 'aprobada') {
      return { label: 'Cotización Aceptada', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
    }
    return { label: 'En Proceso', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
  };

  // Handlers for Client Quotation Confirmation or Rejection
  const handleClientAcceptQuote = async () => {
    if (!activeOrder) return;
    if (
      !window.confirm(
        '¿Confirmás la aprobación de esta cotización? Tu pedido pasará automáticamente a aprobado en Gestión Pampero.'
      )
    ) {
      return;
    }
    setIsSubmittingAction(true);
    setActionSuccessMessage(null);
    try {
      const now = new Date().toISOString();
      const todayIso = now.split('T')[0];
      const currentCol = activeOrder.columnId || activeOrder.status;
      const shouldAdvanceStage =
        normalizeKey(currentCol) === normalizeKey(firstColId) ||
        normalizeKey(currentCol) === 'cotizacion' ||
        normalizeKey(currentCol) === 'cancelado';
      const nextStage = shouldAdvanceStage ? approvedColId : currentCol;
      const clientLabel =
        userSession?.clientData?.fullName || userSession?.name || activeOrder.clientName || 'Cliente';

      const prevObs: ObservationHistoryEntry[] = Array.isArray(activeOrder.observationHistory)
        ? activeOrder.observationHistory
        : [];
      const newEntry: ObservationHistoryEntry = {
        id: `obs-cli-ok-${Date.now()}`,
        observationDate: todayIso,
        text: 'El cliente aceptó y confirmó la cotización desde el Portal de Seguimiento.',
        author: `${clientLabel} (Cliente)`,
        createdAt: now,
      };

      const updatedOrder: CRMOrder = {
        ...activeOrder,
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
        userEmail: userSession?.email || activeOrder.clientEmail || 'cliente@portal.pampero',
        userRole: userSession?.role || 'client',
        module: 'CRM_Cotizaciones',
        action: 'Aprobar_Cotizacion',
        details: `El cliente aprobó la cotización para el pedido ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}.`,
        targetId: activeOrder.id,
      });

      const chatRes = await sendClientOrderMessageToTeam({
        order: updatedOrder,
        userSession,
        messageText: 'He aceptado la cotización. Podés avanzar con mi pedido.',
        actionType: 'accept',
      });
      if (chatRes.threadId) setLastChatThreadId(chatRes.threadId);

      setActionSuccessMessage(
        '¡Cotización aceptada! Ya quedó reflejada en Gestión Pampero y tu asesor fue notificado.'
      );
      setTimeout(() => setActionSuccessMessage(null), 6000);
    } catch (err: any) {
      alert('Error al confirmar cotización: ' + (err?.message || 'Error desconocido'));
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleClientRejectQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    const cleanReason = rejectionReason.trim();
    if (!cleanReason) {
      alert('Por favor escribí el motivo del rechazo o el mensaje que querés enviar al asesor.');
      return;
    }
    setIsSubmittingAction(true);
    setActionSuccessMessage(null);
    try {
      const now = new Date().toISOString();
      const todayIso = now.split('T')[0];
      const clientLabel =
        userSession?.clientData?.fullName || userSession?.name || activeOrder.clientName || 'Cliente';

      const prevObs: ObservationHistoryEntry[] = Array.isArray(activeOrder.observationHistory)
        ? activeOrder.observationHistory
        : [];
      const newEntry: ObservationHistoryEntry = {
        id: `obs-cli-rej-${Date.now()}`,
        observationDate: todayIso,
        text: `Cotización rechazada / no aceptada por el cliente: "${cleanReason}"`,
        author: `${clientLabel} (Cliente)`,
        createdAt: now,
      };

      const updatedOrder: CRMOrder = {
        ...activeOrder,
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
        userEmail: userSession?.email || activeOrder.clientEmail || 'cliente@portal.pampero',
        userRole: userSession?.role || 'client',
        module: 'CRM_Cotizaciones',
        action: 'Rechazar_Cotizacion',
        details: `El cliente rechazó la cotización ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}. Motivo: ${cleanReason}`,
        targetId: activeOrder.id,
      });

      const chatRes = await sendClientOrderMessageToTeam({
        order: updatedOrder,
        userSession,
        messageText: cleanReason,
        actionType: 'reject',
      });
      if (chatRes.threadId) {
        setLastChatThreadId(chatRes.threadId);
      }

      setShowRejectForm(false);
      setRejectionReason('');
      setActionSuccessMessage(
        `Cotización marcada como rechazada y mensaje enviado al equipo comercial${chatRes.recipientName ? ` (${chatRes.recipientName})` : ''}.`
      );
    } catch (err: any) {
      alert('Error al enviar rechazo: ' + (err?.message || 'Error desconocido'));
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleSendFollowUpMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !followUpMessage.trim()) return;
    setIsSendingFollowUp(true);
    try {
      const chatRes = await sendClientOrderMessageToTeam({
        order: activeOrder,
        userSession,
        messageText: followUpMessage.trim(),
        actionType: activeApproval === 'rechazada' ? 'reject' : 'inquiry',
      });
      if (chatRes.threadId) setLastChatThreadId(chatRes.threadId);
      setFollowUpMessage('');
      setActionSuccessMessage(
        `Mensaje enviado por Chat Interno${chatRes.recipientName ? ` a ${chatRes.recipientName}` : ''}.`
      );
      setTimeout(() => setActionSuccessMessage(null), 5000);
    } catch (err: any) {
      alert('No se pudo enviar el mensaje: ' + (err?.message || 'Error'));
    } finally {
      setIsSendingFollowUp(false);
    }
  };

  const buildOrderWhatsAppUrl = (order: CRMOrder, customMsg?: string) => {
    const code = order.trackingCode || order.orderNumber || order.id;
    const text =
      customMsg ||
      `¡Hola Pampero Gran Mendoza! Te escribo por la cotización / pedido ${code} (${order.clientName}).`;
    return `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="w-full min-h-screen bg-[#FAF8F5] text-[#18231C] font-sans pb-16">
      {/* Top Header Navigation */}
      <div className="bg-[#18231C] text-white border-b border-black py-4 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHome}
              className="p-2 hover:bg-white/10 rounded-xs text-[#FAF8F5] transition-colors flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Inicio</span>
            </button>
            <span className="text-neutral-500 hidden sm:inline">|</span>
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-[#FDB813]" />
              <span className="font-display font-bold uppercase tracking-wider text-sm sm:text-base">
                Seguimiento en Vivo · Estado de mi Pedido
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-neutral-300">
            {userSession && onOpenChat && (
              <button
                type="button"
                onClick={() => onOpenChat(lastChatThreadId || undefined)}
                className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 rounded-xs text-[11px] font-bold uppercase tracking-wider text-white flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#FDB813]" />
                <span className="hidden sm:inline">Chat Pampero</span>
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-bold uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              Sincronizado en Vivo
            </span>
          </div>
        </div>
      </div>

      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* Intro & Search Card */}
        <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#B9522F] block">
                PORTAL DE TRANSPARENCIA Y ENTREGAS PAMPERO
              </span>
              <h1 className="font-display font-bold text-2xl sm:text-3xl uppercase tracking-wider text-[#18231C] mt-0.5">
                Rastreo y Estado Actualizado de tu Pedido
              </h1>
              <p className="text-xs text-[#6F6860] mt-1 max-w-2xl leading-relaxed">
                Consultá en tiempo real la etapa exacta de tu pedido en Gestión Pampero, aprobá o rechazá cotizaciones enviando un mensaje directo, o verificá si algún pedido fue cancelado o dado de baja.
              </p>
            </div>

            {/* Direct Order Number Search Input */}
            <div className="w-full md:w-80 shrink-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                Buscar por Código o Razón Social:
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#8C827A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchOrderNumber}
                  onChange={(e) => {
                    setSearchOrderNumber(e.target.value);
                    setSelectedOrderId(null);
                  }}
                  placeholder="Ej: EM010400001, PED-101..."
                  className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold text-[#18231C] placeholder-[#8C827A] outline-none focus:border-[#B9522F] focus:bg-white transition-all"
                />
              </div>
            </div>
          </div>

          {/* Quick Order Selector Tabs */}
          {searchedOrders.length > 0 && (
            <div className="pt-3 border-t border-[#DCD4C9]/80 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] shrink-0">
                Pedidos ({searchedOrders.length}):
              </span>
              {searchedOrders.map((o) => {
                const isSelected = activeOrder?.id === o.id;
                const badge = getOrderStageBadge(o);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedOrderId(o.id)}
                    className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-2 border ${
                      isSelected
                        ? 'bg-[#18231C] text-white border-[#18231C] shadow-xs'
                        : 'bg-[#FAF8F5] text-[#4A453F] hover:bg-white hover:text-[#18231C] border-[#DCD4C9]'
                    }`}
                  >
                    <span className="font-mono uppercase">{o.trackingCode || o.orderNumber || o.id}</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded-xs border uppercase ${
                        isSelected ? 'bg-white/15 text-[#FDB813] border-white/20' : badge.cls
                      }`}
                    >
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Success Message Toast */}
        {actionSuccessMessage && (
          <div className="p-4 bg-emerald-50 border-2 border-emerald-500 rounded-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn shadow-sm">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
              <span className="text-xs font-bold">{actionSuccessMessage}</span>
            </div>
            {userSession && onOpenChat && lastChatThreadId && (
              <button
                type="button"
                onClick={() => onOpenChat(lastChatThreadId)}
                className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#FDB813]" />
                <span>Abrir Chat Pampero</span>
              </button>
            )}
          </div>
        )}

        {/* Main Tracking Visual Display */}
        {activeOrder ? (
          <div className="space-y-6">
            {/* Active Order Summary Header */}
            <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#DCD4C9]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 bg-amber-100 text-amber-950 border border-amber-300 rounded-xs font-mono text-sm font-black">
                      {activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}
                    </span>
                    {(() => {
                      const badge = getOrderStageBadge(activeOrder);
                      return (
                        <span className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase ${badge.cls}`}>
                          {badge.label}
                        </span>
                      );
                    })()}
                    <span className="text-xs text-[#6F6860] font-medium flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#B9522F]" />
                      Registrado: {formatDateTime(activeOrder.date)}
                    </span>
                    {activeOrder.updatedAt && (
                      <span className="text-[11px] text-[#6F6860]">
                        · Actualizado: {formatDateTime(activeOrder.updatedAt)}
                      </span>
                    )}
                  </div>
                  <h2 className="font-display font-bold text-xl sm:text-2xl uppercase tracking-wider text-[#18231C] mt-2">
                    {fixUtf8Encoding(activeOrder.clientName)}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="p-2.5 bg-[#FAF8F5] rounded-xs border border-[#DCD4C9]">
                    <span className="text-[10px] text-[#6F6860] uppercase block font-bold">Dotación / Cantidad</span>
                    <strong className="text-[#18231C] font-mono text-sm">{activeOrder.totalUnits} prendas</strong>
                  </div>

                  <div className="p-2.5 bg-[#FAF8F5] rounded-xs border border-[#DCD4C9]">
                    <span className="text-[10px] text-[#6F6860] uppercase block font-bold">Sucursal Asignada</span>
                    <strong className="text-[#18231C] text-sm">{fixUtf8Encoding(activeOrder.branch || 'Maipú')}</strong>
                  </div>

                  <div className="p-2.5 bg-[#FAF8F5] rounded-xs border border-[#DCD4C9]">
                    <span className="text-[10px] text-[#6F6860] uppercase block font-bold">Asesor Comercial</span>
                    <strong className="text-[#18231C] text-sm">{fixUtf8Encoding(activeOrder.seller || 'Sin asignar')}</strong>
                  </div>

                  {(Number(activeOrder.totalInvoiced) > 0 || activeOrder.totalEstimated > 0) && (
                    <div className="p-2.5 bg-emerald-50 rounded-xs border border-emerald-300">
                      <span className="text-[10px] text-emerald-800 uppercase block font-bold">
                        {Number(activeOrder.totalInvoiced) > 0 ? 'Total Facturado' : 'Total Estimado'}
                      </span>
                      <strong className="text-emerald-950 font-mono text-sm">
                        $ {(Number(activeOrder.totalInvoiced) > 0 ? Number(activeOrder.totalInvoiced) : activeOrder.totalEstimated).toLocaleString('es-AR')}
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Cancelled / Not Accepted Clear Banner OR Dynamic Kanban Stepper */}
              {isCancelledOrder ? (
                <div className="mt-5 p-4 bg-rose-50 border border-rose-300 rounded-xs space-y-2">
                  <div className="flex items-center gap-2 text-rose-900 font-bold text-sm uppercase tracking-wider">
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                    <span>Pedido Cancelado / No Aceptado</span>
                  </div>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    Este pedido figura como <strong>cancelado o no aceptado</strong> en nuestro sistema de Gestión.
                    {activeOrder.blockReason ? ` Motivo registrado: "${fixUtf8Encoding(activeOrder.blockReason)}".` : ''}
                    {activeOrder.clientRejectionReason ? ` Comentario de rechazo: "${fixUtf8Encoding(activeOrder.clientRejectionReason)}".` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {userSession && onOpenChat && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await sendClientOrderMessageToTeam({
                            order: activeOrder,
                            userSession,
                            messageText: `Quisiera consultar o reactivar el pedido cancelado ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}.`,
                            actionType: 'inquiry',
                          });
                          onOpenChat(res.threadId);
                        }}
                        className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#FDB813]" />
                        <span>Escribir al Equipo por Chat</span>
                      </button>
                    )}
                    <a
                      href={buildOrderWhatsAppUrl(
                        activeOrder,
                        `Hola Pampero Gran Mendoza, consulto por el pedido ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id} que figura como cancelado/no aceptado.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Consultar por WhatsApp</span>
                    </a>
                  </div>
                </div>
              ) : (
                <div className="pt-6 pb-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#6F6860] block mb-4">
                    PROGRESO DEL PEDIDO EN GESTIÓN PAMPERO:
                  </span>

                  {/* Desktop Stepper */}
                  <div
                    className="hidden md:grid gap-3 relative"
                    style={{ gridTemplateColumns: `repeat(${Math.max(1, orderSteps.length)}, minmax(0, 1fr))` }}
                  >
                    {orderSteps.map((s, idx) => {
                      const isCompleted = idx < currentStepIdx;
                      const isCurrent = idx === currentStepIdx;
                      const IconComponent = s.icon;

                      return (
                        <div
                          key={s.id}
                          className={`relative p-3.5 rounded-xs border flex flex-col justify-between transition-all ${
                            isCurrent
                              ? 'bg-amber-50/70 border-[#B9522F] shadow-sm ring-2 ring-[#B9522F]/30'
                              : isCompleted
                              ? 'bg-emerald-50/40 border-emerald-300'
                              : 'bg-[#FAF8F5]/60 border-[#DCD4C9] opacity-60'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span
                              className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                                isCompleted
                                  ? 'bg-emerald-600 text-white'
                                  : isCurrent
                                  ? 'bg-[#B9522F] text-white shadow-xs'
                                  : 'bg-[#DCD4C9] text-[#6F6860]'
                              }`}
                            >
                              {isCompleted ? '✓' : s.stepNumber}
                            </span>

                            <IconComponent
                              className={`w-4 h-4 ${
                                isCurrent
                                  ? 'text-[#B9522F]'
                                  : isCompleted
                                  ? 'text-emerald-600'
                                  : 'text-[#8C827A]'
                              }`}
                            />
                          </div>

                          <div>
                            <h4
                              className={`font-bold text-xs uppercase tracking-wider leading-tight ${
                                isCurrent
                                  ? 'text-[#B9522F]'
                                  : isCompleted
                                  ? 'text-emerald-950'
                                  : 'text-[#6F6860]'
                              }`}
                            >
                              {s.label}
                            </h4>
                            <p className="text-[10px] text-[#6F6860] mt-1 line-clamp-2">{s.shortDesc}</p>
                          </div>

                          {isCurrent && (
                            <div className="mt-3 pt-2 border-t border-[#B9522F]/20 flex items-center gap-1 text-[10px] font-black uppercase text-[#B9522F]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#B9522F] animate-ping" />
                              <span>Etapa Actual</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Mobile Stepper */}
                  <div className="md:hidden space-y-3">
                    {orderSteps.map((s, idx) => {
                      const isCompleted = idx < currentStepIdx;
                      const isCurrent = idx === currentStepIdx;

                      return (
                        <div
                          key={s.id}
                          className={`p-3 rounded-xs border flex items-start gap-3 ${
                            isCurrent
                              ? 'bg-amber-50 border-[#B9522F] ring-1 ring-[#B9522F]'
                              : isCompleted
                              ? 'bg-emerald-50 border-emerald-300'
                              : 'bg-white border-[#DCD4C9] opacity-60'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              isCompleted
                                ? 'bg-emerald-600 text-white'
                                : isCurrent
                                ? 'bg-[#B9522F] text-white'
                                : 'bg-[#DCD4C9] text-[#6F6860]'
                            }`}
                          >
                            {isCompleted ? '✓' : s.stepNumber}
                          </span>

                          <div className="flex-1">
                            <div className="flex items-center justify-between">
                              <h4 className="font-bold text-xs uppercase text-[#18231C]">{s.label}</h4>
                              {isCurrent && (
                                <span className="text-[9px] bg-[#B9522F] text-white px-1.5 py-0.5 rounded-xs font-black uppercase">
                                  Actual
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#6F6860] mt-0.5">{s.detailDesc}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Detailed Explanation of Current Stage */}
                  <div className="mt-5 p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#B9522F] block">
                        INFORMACIÓN DE LA ETAPA ACTUAL:
                      </span>
                      <h5 className="font-bold text-sm uppercase text-[#18231C]">
                        {orderSteps[currentStepIdx]?.label || 'En Gestión'}
                        {activeOrder.archivedToHistory ? ' · Archivado en Historial de Entregas' : ''}
                      </h5>
                      <p className="text-xs text-[#6F6860] leading-relaxed max-w-2xl">
                        {orderSteps[currentStepIdx]?.detailDesc}
                      </p>
                      {activeOrder.blockReason && (
                        <p className="text-xs text-rose-800 font-bold mt-1 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                          <span>Aviso / Demora: {fixUtf8Encoding(activeOrder.blockReason)}</span>
                        </p>
                      )}
                      {activeOrder.observations && (
                        <p className="text-xs text-[#18231C] font-semibold mt-1">
                          <strong>Detalle / Ficha:</strong> {fixUtf8Encoding(activeOrder.observations)}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                      {userSession && onOpenChat && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await sendClientOrderMessageToTeam({
                              order: activeOrder,
                              userSession,
                              messageText: `Hola, consulto por el estado de mi pedido ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}.`,
                              actionType: 'inquiry',
                            });
                            onOpenChat(res.threadId);
                          }}
                          className="px-4 py-2.5 bg-[#18231C] hover:bg-black text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 shadow-xs"
                        >
                          <MessageSquare className="w-4 h-4 text-[#FDB813]" />
                          <span>Mensaje Interno</span>
                        </button>
                      )}
                      <a
                        href={buildOrderWhatsAppUrl(
                          activeOrder,
                          `¡Hola Pampero Gran Mendoza! Consulto por el estado de mi pedido ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id} a nombre de ${activeOrder.clientName}.`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 shadow-xs"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Consultar por WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* DOCUMENTACIÓN, COTIZACIÓN Y RESPUESTA DEL CLIENTE */}
            <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#DCD4C9]">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-amber-500/10 flex items-center justify-center text-[#B9522F]">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base sm:text-lg uppercase tracking-wider text-[#18231C]">
                      Cotización, Facturación y Respuesta del Cliente
                    </h3>
                    <p className="text-[11px] text-[#6F6860]">
                      Confirmá tu presupuesto, rechazá enviando un mensaje directo al asesor o descargá tus comprobantes.
                    </p>
                  </div>
                </div>

                {activeOrder.quotePdfUrl && (
                  <span className="px-2.5 py-1 bg-amber-50 text-amber-900 border border-amber-300 rounded-xs text-[10px] font-black uppercase tracking-wider">
                    PDF Disponible
                  </span>
                )}
              </div>

              {/* PDF Download Bar (Quote) */}
              {activeOrder.quotePdfUrl ? (
                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xs bg-red-100 text-red-700 flex items-center justify-center shrink-0 border border-red-200">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-[#18231C] block truncate">
                        {activeOrder.quotePdfName || `Cotizacion_${activeOrder.orderNumber || activeOrder.id}.pdf`}
                      </span>
                      <span className="text-[10px] text-[#6F6860]">
                        Subido el {activeOrder.quotePdfUploadedAt ? formatDateTime(activeOrder.quotePdfUploadedAt) : 'Recientemente'}
                        {activeOrder.quotePdfUploadedBy ? ` por ${activeOrder.quotePdfUploadedBy}` : ''}
                      </span>
                    </div>
                  </div>

                  <a
                    href={activeOrder.quotePdfUrl}
                    download={activeOrder.quotePdfName || `Cotizacion_${activeOrder.orderNumber || activeOrder.id}.pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 transition-colors shrink-0 shadow-xs cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#FDB813]" />
                    <span>Descargar / Ver PDF</span>
                  </a>
                </div>
              ) : (
                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex items-start gap-3">
                  <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                      Cotización Formal en Confección
                    </h4>
                    <p className="text-xs text-[#6F6860] mt-0.5 leading-relaxed">
                      El equipo comercial de Pampero Gran Mendoza está verificando stock y costos para tu pedido. En cuanto carguen el PDF final aparecerá aquí arriba, aunque igualmente podés confirmar, rechazar o enviar un mensaje al asesor ahora mismo.
                    </p>
                  </div>
                </div>
              )}

              {/* Invoice Download Bar (if attached in Gestión) */}
              {activeOrder.invoicePdfUrl && (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xs bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
                      <Receipt className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-emerald-950 block truncate">
                        Factura: {activeOrder.invoicePdfName || `Factura_${activeOrder.orderNumber || activeOrder.id}.pdf`}
                      </span>
                      <span className="text-[10px] text-emerald-800">
                        {activeOrder.totalInvoiced ? `Monto facturado: $${Number(activeOrder.totalInvoiced).toLocaleString('es-AR')}` : 'Comprobante disponible'}
                      </span>
                    </div>
                  </div>
                  <a
                    href={activeOrder.invoicePdfUrl}
                    download={activeOrder.invoicePdfName || `Factura_${activeOrder.orderNumber || activeOrder.id}.pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 transition-colors shrink-0 shadow-xs cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar Factura</span>
                  </a>
                </div>
              )}

              {/* Decision Status Display & Actions */}
              {!isCancelledOrder && (
                <>
                  {activeApproval === 'aprobada' ? (
                    <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs uppercase tracking-wider">
                          <CheckCircle className="w-4 h-4 text-emerald-600" />
                          <span>¡Cotización Aceptada por vos!</span>
                          {activeOrder.clientApprovalDate && (
                            <span className="text-[10px] text-emerald-700 font-normal">
                              ({formatDateTime(activeOrder.clientApprovalDate)})
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-emerald-800">
                        Tu conformidad ya figura en Gestión Pampero. El equipo de ventas coordina con vos la seña y preparación del pedido.
                      </p>
                    </div>
                  ) : activeApproval === 'rechazada' ? (
                    <div className="p-4 bg-red-50 border border-red-300 rounded-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-red-900 font-bold text-xs uppercase tracking-wider">
                          <XCircle className="w-4 h-4 text-red-600" />
                          <span>Cotización Rechazada / No Aceptada</span>
                        </div>
                        {activeOrder.clientRejectionDate && (
                          <span className="text-[10px] text-red-700">
                            {formatDateTime(activeOrder.clientRejectionDate)}
                          </span>
                        )}
                      </div>
                      {activeOrder.clientRejectionReason && (
                        <div className="p-2.5 bg-white/90 border border-red-200 rounded-xs text-xs text-red-950 italic">
                          "{fixUtf8Encoding(activeOrder.clientRejectionReason)}"
                        </div>
                      )}
                      <p className="text-xs text-red-800">
                        Tu asesor comercial ya recibió el aviso para ajustar la propuesta. Si querés agregar más detalles o responder, mandanos un mensaje directo:
                      </p>

                      {/* Direct follow-up message box on rejected quote */}
                      <form onSubmit={handleSendFollowUpMessage} className="p-3 bg-white border border-red-200 rounded-xs space-y-2">
                        <label className="block text-[11px] font-bold uppercase text-[#18231C]">
                          Enviar mensaje al asesor sobre este rechazo:
                        </label>
                        <textarea
                          rows={2}
                          value={followUpMessage}
                          onChange={(e) => setFollowUpMessage(e.target.value)}
                          placeholder="Escribí una aclaración, cambio de talles, presupuesto objetivo o consulta..."
                          className="w-full p-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#B9522F] text-[#18231C]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={isSendingFollowUp || !followUpMessage.trim()}
                            className="px-3 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white rounded-xs text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-[#FDB813]" />
                            <span>{isSendingFollowUp ? 'Enviando...' : 'Enviar por Chat Interno'}</span>
                          </button>

                          <a
                            href={buildOrderWhatsAppUrl(
                              activeOrder,
                              `Hola Pampero Gran Mendoza, sobre la cotización rechazada ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id}: ${
                                followUpMessage.trim() || activeOrder.clientRejectionReason || 'Quisiera pedir ajustes.'
                              }`
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Enviar por WhatsApp</span>
                          </a>

                          <button
                            type="button"
                            onClick={handleClientAcceptQuote}
                            disabled={isSubmittingAction}
                            className="px-3 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xs text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer ml-auto"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Aceptar de Todas Formas</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  ) : (
                    /* Pending Client Decision Form */
                    <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-xs space-y-3">
                      <div className="space-y-1">
                        <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                          Revisión y Decisión sobre el Presupuesto
                        </h4>
                        <p className="text-xs text-[#544E47] leading-relaxed">
                          Si estás conforme, hacé clic en <strong>Aceptar Cotización</strong> para confirmarla en Gestión Pampero. Si necesitás cambios o no la vas a aceptar, hacé clic en <strong>Rechazar y Enviar Mensaje</strong>.
                        </p>
                      </div>

                      {!showRejectForm ? (
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <button
                            type="button"
                            onClick={handleClientAcceptQuote}
                            disabled={isSubmittingAction}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                          >
                            <CheckCircle className="w-4 h-4" />
                            <span>{isSubmittingAction ? 'Confirmando...' : 'Confirmar / Aceptar Cotización'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowRejectForm(true)}
                            disabled={isSubmittingAction}
                            className="px-4 py-2 bg-white hover:bg-red-50 text-red-700 border border-red-300 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer"
                          >
                            <XCircle className="w-4 h-4 text-red-600" />
                            <span>Rechazar y Enviar Mensaje</span>
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleClientRejectQuote} className="mt-3 p-3 bg-white border border-red-200 rounded-xs space-y-3 animate-fadeIn">
                          <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-red-900 mb-1">
                              Motivo del Rechazo / Mensaje para tu Asesor *
                            </label>
                            <textarea
                              rows={3}
                              required
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder="Ej: Necesitamos modificar las cantidades del talle XL, ajustar precio, o cancelamos el pedido por este mes..."
                              className="w-full p-2.5 text-xs bg-[#FAF8F5] border border-red-300 rounded-xs outline-none focus:border-red-600 focus:bg-white text-[#18231C]"
                            />
                            <p className="text-[10px] text-[#6F6860] mt-1">
                              Al confirmar, tu rechazo y este mensaje se registrarán en Gestión Pampero y se enviarán por Chat Interno al asesor asignado.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="submit"
                              disabled={isSubmittingAction || !rejectionReason.trim()}
                              className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{isSubmittingAction ? 'Enviando...' : 'Confirmar Rechazo y Enviar Mensaje'}</span>
                            </button>

                            {rejectionReason.trim() && (
                              <a
                                href={buildOrderWhatsAppUrl(
                                  activeOrder,
                                  `Hola Pampero Gran Mendoza, rechazo la cotización ${activeOrder.trackingCode || activeOrder.orderNumber || activeOrder.id} por el siguiente motivo: ${rejectionReason.trim()}`
                                )}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>También por WhatsApp</span>
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setShowRejectForm(false);
                                setRejectionReason('');
                              }}
                              className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] rounded-xs text-xs font-bold uppercase border border-[#DCD4C9] transition-colors cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : !isLoading && matchingDeletedOrders.length > 0 ? (
          /* When searching or viewing an order that was deleted from Gestión CRM */
          <div className="bg-white p-6 rounded-xs border border-rose-300 shadow-2xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg uppercase tracking-wider text-rose-950">
                  Pedido Eliminado / Dado de Baja en Gestión
                </h3>
                <p className="text-xs text-[#544E47] mt-1">
                  El pedido consultado ya no está vigente porque fue eliminado o dado de baja desde Gestión Pampero.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {matchingDeletedOrders.map((del) => (
                <div
                  key={del.id}
                  className="p-3.5 bg-rose-50/60 border border-rose-200 rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold bg-white border border-rose-300 px-2 py-0.5 rounded-xs text-rose-900">
                        {del.trackingCode || del.orderNumber || del.id}
                      </span>
                      <span className="font-bold text-[#18231C]">{fixUtf8Encoding(del.clientName)}</span>
                    </div>
                    <p className="text-[11px] text-rose-800 mt-1">
                      <strong>Motivo / Estado:</strong> {fixUtf8Encoding(del.deletedReason || 'Eliminado desde Gestión CRM')} · Baja el {formatDateTime(del.deletedAt)}
                    </p>
                  </div>
                  <a
                    href={`https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(
                      `Hola Pampero Gran Mendoza, consulto por el pedido ${del.trackingCode || del.orderNumber || del.id} que figura como dado de baja.`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[11px] font-bold uppercase inline-flex items-center gap-1.5 shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Consultar</span>
                  </a>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bg-white p-12 text-center rounded-xs border border-[#DCD4C9] space-y-4">
            <Package className="w-12 h-12 text-[#8C827A] mx-auto opacity-50" />
            <h3 className="font-display font-bold text-xl uppercase tracking-wider text-[#18231C]">
              {isLoading ? 'Sincronizando pedidos...' : 'No se encontró ningún pedido activo'}
            </h3>
            <p className="text-xs text-[#6F6860] max-w-md mx-auto">
              {searchOrderNumber.trim()
                ? 'Verificá haber escrito correctamente el código de seguimiento o consultanos directamente por WhatsApp.'
                : 'Todavía no tenés pedidos activos registrados con tu cuenta. Podés armar una cotización nueva desde el catálogo.'}
            </p>
            <div className="flex justify-center gap-3 pt-2">
              {searchOrderNumber.trim() && (
                <button
                  type="button"
                  onClick={() => setSearchOrderNumber('')}
                  className="px-4 py-2 bg-[#FAF8F5] border border-[#DCD4C9] text-xs font-bold uppercase rounded-xs hover:bg-[#ECE5DC] cursor-pointer"
                >
                  Limpiar Búsqueda
                </button>
              )}
              {onOpenCatalog && (
                <button
                  type="button"
                  onClick={onOpenCatalog}
                  className="px-4 py-2 bg-[#18231C] text-white text-xs font-bold uppercase rounded-xs hover:bg-black cursor-pointer"
                >
                  Ir al Catálogo
                </button>
              )}
            </div>
          </div>
        )}

        {/* Secondary Deleted Orders History Notice (when user also has active orders AND some deleted ones) */}
        {activeOrder && matchingDeletedOrders.length > 0 && (
          <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6F6860]">
              <Trash2 className="w-4 h-4 text-rose-600" />
              <span>Pedidos Eliminados o Dados de Baja en Gestión ({matchingDeletedOrders.length})</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {matchingDeletedOrders.map((del) => (
                <div
                  key={del.id}
                  className="p-3 bg-rose-50/40 border border-rose-200 rounded-xs text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-rose-900">
                      {del.trackingCode || del.orderNumber || del.id}
                    </span>
                    <p className="text-[11px] text-[#544E47] truncate">
                      {fixUtf8Encoding(del.deletedReason || 'Eliminado en Gestión')} · {formatDateTime(del.deletedAt)}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 bg-rose-100 text-rose-900 border border-rose-200 rounded-xs text-[9px] font-bold uppercase shrink-0">
                    Eliminado
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
