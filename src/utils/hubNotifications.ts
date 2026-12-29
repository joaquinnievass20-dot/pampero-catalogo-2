import {
  BranchLocation,
  CRMOrder,
  CRMTask,
  EmployeeAccount,
  InternalChatThread,
  NotificationRoutingConfig,
  NotificationTypeKey,
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  RegisteredUser,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../types';
import type { KanbanColumnConfig } from '../services/firebase';
import { fixUtf8Encoding } from './encodingUtils';
import { formatARS } from './salesHelpers';
import { branchMatches } from './rrhhBranches';
import { filterVisibleTasksForUser } from './taskVisibility';
import {
  ClosingComparisonSummary,
  buildClosingComparisonSummaries,
  formatSignedDeltaARS,
  formatSignedPct,
} from './closingComparison';
import { buildStalePriceSectorSummaries } from './pricingFormulaHelpers';
import { shouldSessionReceiveNotification } from './notificationRouting';

export type HubNotificationGroup = 'retiros' | 'cierres' | 'precios' | 'gestion' | 'cotizaciones' | 'chat';
export type HubNotificationSignal = 'critical' | 'milestone' | 'routine';
export type AdminManagementNotifMode = 'smart' | 'all';

export interface HubNotificationItem {
  id: string;
  group: HubNotificationGroup;
  signal: HubNotificationSignal;
  title: string;
  subtitle: string;
  meta: string;
  badgeText: string;
  badgeClass: string;
  actionType:
    | 'confirm_withdrawal'
    | 'open_crm'
    | 'open_pricing_approvals'
    | 'open_admin_prices'
    | 'open_chat'
    | 'open_sales';
  chatThreadId?: string;
  closingSummary?: ClosingComparisonSummary;
}

const normalizeKey = (raw?: string): string =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const isArrivedAtBranchColumn = (colId?: string, colLabel?: string): boolean => {
  const combined = `${normalizeKey(colId)} ${normalizeKey(colLabel)}`;
  return (
    combined.includes('en_local') ||
    combined.includes('en local') ||
    combined.includes('llego') ||
    combined.includes('listo para retirar') ||
    combined.includes('listo_retirar') ||
    combined.includes('en sucursal') ||
    combined.includes('retiro en local')
  );
};

export const isCompletedOrderColumn = (colId?: string, colLabel?: string): boolean => {
  const combined = `${normalizeKey(colId)} ${normalizeKey(colLabel)}`;
  return (
    combined.includes('entregad') ||
    combined.includes('completad') ||
    combined.includes('finalizad') ||
    combined.includes('cerrad')
  );
};

export const isCancelledOrderColumn = (colId?: string, colLabel?: string): boolean => {
  const combined = `${normalizeKey(colId)} ${normalizeKey(colLabel)}`;
  return combined.includes('cancelad') || combined.includes('anulad');
};

export interface BuildHubNotificationsParams {
  userSession: UserSession;
  activeOperator: string | null;
  employees: EmployeeAccount[];
  registeredUsers?: RegisteredUser[];
  branches?: BranchLocation[];
  pendingWithdrawals: SalesCashWithdrawalRecord[];
  pendingApprovalQuotes: PriceQuoteRecord[];
  unreadChatThreads: InternalChatThread[];
  chatParticipantKey?: string;
  crmOrders: CRMOrder[];
  crmTasks: CRMTask[];
  companyColumns: KanbanColumnConfig[];
  salesBatches?: SalesBatchRecord[];
  priceItems?: PriceListItem[];
  pricingConfig?: PricingModuleConfig | null;
  notificationRouting?: NotificationRoutingConfig | null;
  canSeeClosingSummaries?: boolean;
  canSeeCRM: boolean;
  canSeePricing: boolean;
  isQuoteApprover: boolean;
  adminManagementMode?: AdminManagementNotifMode;
  staleDays?: number;
  now?: Date;
}

export function buildHubNotifications(params: BuildHubNotificationsParams): {
  items: HubNotificationItem[];
  filteredOutRoutineCount: number;
} {
  const {
    userSession,
    pendingWithdrawals,
    pendingApprovalQuotes,
    unreadChatThreads,
    chatParticipantKey = '',
    crmOrders,
    crmTasks,
    companyColumns,
    salesBatches = [],
    priceItems = [],
    pricingConfig = null,
    notificationRouting = null,
    canSeeClosingSummaries = false,
    canSeeCRM,
    canSeePricing,
    isQuoteApprover,
    adminManagementMode = 'smart',
    staleDays = 4,
    now = new Date(),
  } = params;

  const isAdmin =
    userSession.role === 'admin' ||
    (userSession as { type?: string }).type === 'admin' ||
    userSession.sellerRole === 'admin';
  const useSmartAdminFilter = isAdmin && adminManagementMode === 'smart';

  const allow = (typeKey: NotificationTypeKey): boolean => {
    if (!notificationRouting) return true;
    return shouldSessionReceiveNotification(
      typeKey,
      userSession,
      notificationRouting,
      params.employees,
      params.registeredUsers
    );
  };

  const effectiveStaleDays = notificationRouting?.staleQuoteDays
    ? Math.max(1, Number(notificationRouting.staleQuoteDays))
    : staleDays;

  const items: HubNotificationItem[] = [];
  let filteredOutRoutineCount = 0;

  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const nowMs = now.getTime();
  const DAY_MS = 24 * 60 * 60 * 1000;

  // 1. RETIROS DE EFECTIVO PENDIENTES DE TU CONFIRMACIÓN (Máxima prioridad siempre)
  if (pendingWithdrawals.length > 0 && allow('cash_withdrawals')) {
    const groupedByBatch = new Map<string, SalesCashWithdrawalRecord[]>();
    pendingWithdrawals.forEach((w) => {
      const k = w.handoverBatchId || w.id;
      const arr = groupedByBatch.get(k) || [];
      arr.push(w);
      groupedByBatch.set(k, arr);
    });

    groupedByBatch.forEach((list, key) => {
      const total = list.reduce((s, w) => s + (Number(w.amount) || 0), 0);
      const locals = Array.from(new Set(list.map((w) => w.local).filter(Boolean))).join(', ');
      const first = list[0];
      items.push({
        id: `hub-retiro-${key}-${list.length}`,
        group: 'retiros',
        signal: 'critical',
        title: `Confirmar retiro de efectivo (${formatARS(total)})`,
        subtitle:
          list.length === 1
            ? `${first.concept || 'Retiro de caja'} · Entregado por ${first.deliveredBy || 'Local'}`
            : `${list.length} retiros entregados por ${first.deliveredBy || 'Local'}`,
        meta: `${locals || 'Sucursal'} · ${first.deliveredFecha || first.fecha} ${first.deliveredHora || first.hora}`,
        badgeText: 'Confirmar retiro',
        badgeClass: 'bg-emerald-100 border-emerald-400 text-emerald-950',
        actionType: 'confirm_withdrawal',
      });
    });
  }

  // 1B. RESÚMENES COMPARATIVOS DE CIERRES DE CAJA (Según permisos / matriz de notificaciones)
  const canReceiveClosings = notificationRouting
    ? allow('cash_closings')
    : canSeeClosingSummaries;
  if (canReceiveClosings && Array.isArray(salesBatches) && salesBatches.length > 0) {
    // En modo inteligente limitamos cierres a los últimos 3 días (máx. 3 ítems) para evitar ruido acumulado
    const closingSummaries = buildClosingComparisonSummaries(salesBatches, {
      maxDays: adminManagementMode === 'smart' ? 3 : 14,
      maxItems: adminManagementMode === 'smart' ? 3 : 10,
    });

    closingSummaries.forEach((summary) => {
      let badgeText = 'Primer cierre';
      let badgeClass = 'bg-amber-50 border-amber-300 text-amber-900';

      if (summary.hasPrevious && summary.deltaAmount !== null) {
        if (summary.deltaAmount > 0.01) {
          badgeText =
            summary.deltaPct !== null ? `▲ ${formatSignedPct(summary.deltaPct)}` : '▲ Subió';
          badgeClass = 'bg-emerald-50 border-emerald-400 text-emerald-900';
        } else if (summary.deltaAmount < -0.01) {
          badgeText =
            summary.deltaPct !== null ? `▼ ${formatSignedPct(summary.deltaPct)}` : '▼ Bajó';
          badgeClass = 'bg-rose-50 border-rose-300 text-rose-900';
        } else {
          badgeText = '= Igual';
          badgeClass = 'bg-stone-100 border-stone-300 text-stone-800';
        }
      }

      const subtitleParts: string[] = [];
      if (summary.hasPrevious && summary.deltaAmount !== null && summary.previousDisplayDate) {
        subtitleParts.push(
          `Vs. ${summary.previousDisplayDate}: ${formatSignedDeltaARS(summary.deltaAmount)}`
        );
        if (summary.improvedPayments[0]) {
          subtitleParts.push(`Mejoró ${summary.improvedPayments[0].label}`);
        }
        if (summary.declinedPayments[0]) {
          subtitleParts.push(`Bajó ${summary.declinedPayments[0].label}`);
        }
      } else {
        subtitleParts.push(
          `${summary.invoicesCount} comprobantes · ${summary.totalUnits} u. vendidas`
        );
      }

      items.push({
        id: `hub-${summary.id}`,
        group: 'cierres',
        signal: 'milestone',
        title: summary.isConsolidated
          ? `Cierre general (${summary.displayDate}) · ${formatARS(summary.total)}`
          : `Cierre ${summary.branchLabel} (${summary.displayDate}) · ${formatARS(summary.total)}`,
        subtitle: subtitleParts.join(' · '),
        meta: `${summary.invoicesCount} comp. · Ticket prom. ${formatARS(summary.avgTicket)} · ${summary.totalUnits} u. (${summary.distinctArticlesCount} art.) · Tocá para ver detalle`,
        badgeText,
        badgeClass,
        actionType: 'open_sales',
        closingSummary: summary,
      });
    });
  }

  // 1C. ALERTAS DE COSTOS / PRECIOS SIN ACTUALIZAR (Según matriz de destinatarios o solo Admin por defecto)
  const canReceiveStalePrices = notificationRouting ? allow('stale_prices') : isAdmin;
  if (canReceiveStalePrices && Array.isArray(priceItems) && priceItems.length > 0) {
    const effectivePricingCfg: PricingModuleConfig | null = notificationRouting
      ? ({
          ...(pricingConfig || {}),
          stalePriceAlertEnabled: notificationRouting.globalEnabled.stale_prices !== false,
          stalePriceAlertDays: notificationRouting.stalePriceDays,
          stalePriceAlertSectors: notificationRouting.stalePriceSectors as any,
        } as PricingModuleConfig)
      : pricingConfig;
    const staleSummaries = buildStalePriceSectorSummaries(priceItems, effectivePricingCfg, now);
    staleSummaries.forEach((summary) => {
      items.push({
        id: `hub-stale-prices-${summary.sector}-${summary.staleCount}-${summary.thresholdDays}`,
        group: 'precios',
        signal: summary.criticalCount > 0 ? 'critical' : 'milestone',
        title: `${summary.sectorLabel} · ${summary.staleCount} artículo${summary.staleCount === 1 ? '' : 's'} sin actualizar costo`,
        subtitle: `Superan los ${summary.thresholdDays} días sin cambio de costo${
          summary.criticalCount > 0 ? ` (${summary.criticalCount} con +120 días)` : ''
        }.`,
        meta: `Antigüedad máx.: ${summary.maxDays} días · Tocá para actualizar en Listas de Precios`,
        badgeText: `+${summary.thresholdDays}d costo`,
        badgeClass:
          summary.criticalCount > 0
            ? 'bg-red-100 border-red-400 text-red-900'
            : 'bg-amber-100 border-amber-400 text-amber-950',
        actionType: 'open_admin_prices',
      });
    });
  }

  // 2. COTIZACIONES ESPERANDO APROBACIÓN (Admin / Encargados / Matriz)
  if (canSeePricing && isQuoteApprover && allow('quote_approvals') && pendingApprovalQuotes.length > 0) {
    pendingApprovalQuotes.forEach((q) => {
      items.push({
        id: `hub-quote-approve-${q.id}-${q.updatedAt || q.createdAt}`,
        group: 'cotizaciones',
        signal: 'critical',
        title: `Cotización #${q.quoteNumber} · ${fixUtf8Encoding(q.companyName || 'Sin empresa')}`,
        subtitle: `Esperando control y aprobación · Cargada por ${q.createdBySeller || 'Vendedor'}`,
        meta: `Total: ${formatARS(Number(q.total) || 0)}`,
        badgeText: 'Aprobar cotiz.',
        badgeClass: 'bg-amber-100 border-amber-400 text-amber-950',
        actionType: 'open_pricing_approvals',
      });
    });
  }

  // 3. CHAT INTERNO SIN LEER
  if (unreadChatThreads.length > 0 && chatParticipantKey && allow('internal_chat')) {
    unreadChatThreads.forEach((thread) => {
      const unread = Number(
        thread.unreadCounts?.[chatParticipantKey] ||
          (thread as unknown as { unreadBy?: Record<string, number> }).unreadBy?.[
            chatParticipantKey
          ] ||
          0
      );
      if (unread <= 0) return;
      const other = Array.isArray(thread.participants)
        ? thread.participants.find((p) => p.id !== chatParticipantKey)
        : undefined;
      const sender = other?.name || thread.lastSenderName || 'Contacto';
      items.push({
        id: `hub-chat-${thread.id}-${thread.lastMessageAt || unread}`,
        group: 'chat',
        signal: 'critical',
        title: `Chat · ${sender}`,
        subtitle: (thread.lastMessageText || 'Nuevo mensaje sin leer').slice(0, 90),
        meta: `${unread} mensaje${unread === 1 ? '' : 's'} sin leer`,
        badgeText: `Chat (${unread})`,
        badgeClass: 'bg-blue-50 border-blue-300 text-blue-900',
        actionType: 'open_chat',
        chatThreadId: thread.id,
      });
    });
  }

  // 4. GESTIÓN / CRM (con filtro inteligente para Administradores)
  if (canSeeCRM) {
    const userBranch =
      !isAdmin && userSession.sellerRole !== 'encargado' ? userSession.branch || '' : '';

    const colLabelMap = new Map<string, string>();
    companyColumns.forEach((c) => colLabelMap.set(c.id, fixUtf8Encoding(c.label || c.id)));

    const scopedOrders = crmOrders.filter((o) => {
      if (!o || o.archivedToHistory) return false;
      if (userBranch && !branchMatches(o.branch, userBranch)) return false;
      return true;
    });

    scopedOrders.forEach((o) => {
      const colId = o.columnId || o.status || 'cotizacion';
      const colLabel = colLabelMap.get(colId) || colId;
      const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
      const client = fixUtf8Encoding(o.clientName || 'Cliente');
      const branchLabel = fixUtf8Encoding(o.branch || 'Mendoza');
      const sellerLabel = o.seller || 'Sin asignar';

      if (isCancelledOrderColumn(colId, colLabel)) return;

      const isCompleted = isCompletedOrderColumn(colId, colLabel);
      const isArrivedBranch = isArrivedAtBranchColumn(colId, colLabel);

      // 4A. Completados / Entregados recientes (hito clave para Admin: últimos 3 días)
      if (isCompleted) {
        if (allow('completed_orders')) {
          const refTs = new Date(o.updatedAt || o.date || 0).getTime();
          const ageDays = Number.isFinite(refTs) ? (nowMs - refTs) / DAY_MS : 99;
          if (ageDays <= 3) {
            items.push({
              id: `hub-crm-completed-${o.id}-${colId}`,
              group: 'gestion',
              signal: 'milestone',
              title: `${client} (${code})`,
              subtitle: `Pedido completado en "${colLabel}"`,
              meta: `${branchLabel} · ${sellerLabel}`,
              badgeText: 'Completado',
              badgeClass: 'bg-emerald-50 border-emerald-300 text-emerald-900',
              actionType: 'open_crm',
            });
          }
        }
        return;
      }

      // 4B. Llegó al local / Listo para retirar (hito clave reciente: últimos 14 días en modo inteligente)
      const orderRefTs = new Date(o.updatedAt || o.date || 0).getTime();
      const orderAgeDays = Number.isFinite(orderRefTs) ? (nowMs - orderRefTs) / DAY_MS : 0;
      if (isArrivedBranch && allow('arrived_at_branch')) {
        if (adminManagementMode === 'smart' && orderAgeDays > 14) {
          filteredOutRoutineCount += 1;
        } else {
          items.push({
            id: `hub-crm-local-${o.id}-${colId}`,
            group: 'gestion',
            signal: 'milestone',
            title: `${client} (${code})`,
            subtitle: `Ya llegó a ${branchLabel} ("${colLabel}")`,
            meta: `${o.totalUnits || 0} prendas · ${sellerLabel}`,
            badgeText: 'En local',
            badgeClass: 'bg-teal-50 border-teal-300 text-teal-900',
            actionType: 'open_crm',
          });
        }
      }

      // 4C. Bloqueados o rechazados por el cliente (crítico)
      let orderHasCriticalFlag = false;
      if (allow('blocked_orders')) {
        if (o.blockReason) {
          orderHasCriticalFlag = true;
          items.push({
            id: `hub-crm-blocked-${o.id}-${String(o.blockReason).slice(0, 20)}`,
            group: 'gestion',
            signal: 'critical',
            title: `${client} (${code})`,
            subtitle: `Bloqueado: ${fixUtf8Encoding(String(o.blockReason))}`,
            meta: `${branchLabel} · ${sellerLabel}`,
            badgeText: 'Bloqueado',
            badgeClass: 'bg-red-50 border-red-300 text-red-900',
            actionType: 'open_crm',
          });
        } else if (normalizeKey(o.clientApprovalStatus) === 'rechazada') {
          orderHasCriticalFlag = true;
          items.push({
            id: `hub-crm-rejected-${o.id}-${o.clientRejectionDate || o.updatedAt || ''}`,
            group: 'gestion',
            signal: 'critical',
            title: `${client} (${code})`,
            subtitle: `Cotización rechazada por el cliente${o.clientRejectionReason ? `: "${fixUtf8Encoding(o.clientRejectionReason)}"` : ''}`,
            meta: `${branchLabel} · ${sellerLabel}`,
            badgeText: 'Rechazada',
            badgeClass: 'bg-rose-50 border-rose-300 text-rose-900',
            actionType: 'open_crm',
          });
        }
      }

      // 4D. Pedidos demorados (crítico — no duplicar si la misma ficha ya salió como bloqueada/rechazada)
      const lastTouchMs = new Date(o.updatedAt || o.date || 0).getTime();
      const daysStale = Number.isFinite(lastTouchMs)
        ? Math.floor((nowMs - lastTouchMs) / DAY_MS)
        : 0;
      if (!orderHasCriticalFlag && daysStale >= effectiveStaleDays && allow('stale_orders')) {
        items.push({
          id: `hub-crm-delayed-${o.id}-${colId}`,
          group: 'gestion',
          signal: 'critical',
          title: `${client} (${code})`,
          subtitle: `Demorado hace ${daysStale} días en "${colLabel}"`,
          meta: `${branchLabel} · ${sellerLabel}`,
          badgeText: `${daysStale}d demora`,
          badgeClass: 'bg-amber-50 border-amber-300 text-amber-900',
          actionType: 'open_crm',
        });
      }

      // 4E. Recordatorios vencidos / de hoy (crítico)
      if (o.reminderDate && o.reminderDate <= todayIso && allow('order_reminders')) {
        items.push({
          id: `hub-crm-rem-${o.id}-${o.reminderDate}`,
          group: 'gestion',
          signal: 'critical',
          title: `Recordatorio · ${client} (${code})`,
          subtitle: fixUtf8Encoding(o.reminderNote || o.observations || 'Seguimiento programado'),
          meta: `${o.reminderDate}${o.reminderTime ? ` ${o.reminderTime}hs` : ''} · ${branchLabel}`,
          badgeText: 'Recordatorio',
          badgeClass: 'bg-purple-50 border-purple-300 text-purple-900',
          actionType: 'open_crm',
        });
      }

      // 4F. Avances / Cotizaciones nuevas de rutina (se ocultan por defecto al Admin en modo 'smart')
      const isNewQuote = normalizeKey(colId) === 'cotizacion' && daysStale < effectiveStaleDays;
      if (isNewQuote && allow('new_quotes')) {
        if (useSmartAdminFilter) {
          filteredOutRoutineCount += 1;
        } else {
          items.push({
            id: `hub-crm-new-${o.id}`,
            group: 'gestion',
            signal: 'routine',
            title: `${client} (${code})`,
            subtitle: 'Nueva cotización ingresada en gestión.',
            meta: `${branchLabel} · ${sellerLabel}`,
            badgeText: 'Nueva cotiz.',
            badgeClass: 'bg-stone-100 border-stone-300 text-stone-800',
            actionType: 'open_crm',
          });
        }
      }
    });

    // 4G. Tareas internas vencidas o completadas recientes (con regla estricta de privacidad por rol/sucursal/Casa Central)
    const scopedTasks = allow('tasks_overdue')
      ? filterVisibleTasksForUser(crmTasks, {
          userSession,
          assignedBranch: userBranch,
          assignedSellerName: userSession.sellerName || userSession.name,
          employees: params.employees,
          registeredUsers: params.registeredUsers,
          branches: params.branches,
        })
      : [];

    scopedTasks.forEach((t) => {
      const colNorm = normalizeKey(t.columnId);
      const isDone =
        colNorm.includes('complet') || colNorm.includes('finaliz') || colNorm.includes('hech') || colNorm === 'done';

      if (isDone) {
        const refMs = new Date(t.updatedAt || t.createdAt || 0).getTime();
        const ageDays = Number.isFinite(refMs) ? (nowMs - refMs) / DAY_MS : 99;
        if (ageDays <= 2) {
          if (useSmartAdminFilter) {
            filteredOutRoutineCount += 1;
          } else {
            items.push({
              id: `hub-task-done-${t.id}`,
              group: 'gestion',
              signal: 'routine',
              title: `Tarea completada: ${fixUtf8Encoding(t.title)}`,
              subtitle: t.assignedTo ? `Realizada por ${t.assignedTo}` : 'Finalizada en Gestión',
              meta: fixUtf8Encoding(t.branch || 'General'),
              badgeText: 'Tarea lista',
              badgeClass: 'bg-emerald-50 border-emerald-300 text-emerald-900',
              actionType: 'open_crm',
            });
          }
        }
        return;
      }

      // 4G-1. Tareas rechazadas o devueltas a una columna anterior (ALTA PRIORIDAD)
      let taskHasUrgentAlert = false;
      if (t.lastReturnedAt) {
        const retMs = new Date(t.lastReturnedAt).getTime();
        const retAgeDays = Number.isFinite(retMs) ? (nowMs - retMs) / DAY_MS : 0;
        if (retAgeDays <= 7) {
          taskHasUrgentAlert = true;
          const actorName = fixUtf8Encoding(t.lastReturnedBy || 'Equipo');
          const fromLabel = fixUtf8Encoding(t.lastReturnedFromLabel || t.lastReturnedFromColumn || 'etapa anterior');
          const toLabel = fixUtf8Encoding(t.lastReturnedToLabel || t.lastReturnedToColumn || t.columnId);
          items.push({
            id: `hub-task-returned-${t.id}-${t.lastReturnedAt}`,
            group: 'gestion',
            signal: 'critical',
            title: `Tarea devuelta: ${fixUtf8Encoding(t.title)}`,
            subtitle: `${actorName} la llevó de "${fromLabel}" a "${toLabel}"${
              t.lastReturnReason ? ` · Motivo: ${fixUtf8Encoding(t.lastReturnReason)}` : ''
            }`,
            meta: `${fixUtf8Encoding(t.branch || 'General')}${t.assignedTo ? ` · Resp: ${t.assignedTo}` : ''}`,
            badgeText: 'Tarea devuelta',
            badgeClass: 'bg-rose-100 border-rose-400 text-rose-950',
            actionType: 'open_crm',
          });
        }
      }

      // 4G-2. Tareas bloqueadas con motivo (ALTA PRIORIDAD)
      if (t.blockReason && String(t.blockReason).trim()) {
        taskHasUrgentAlert = true;
        items.push({
          id: `hub-task-blocked-${t.id}-${String(t.blockReason).slice(0, 20)}`,
          group: 'gestion',
          signal: 'critical',
          title: `Tarea bloqueada: ${fixUtf8Encoding(t.title)}`,
          subtitle: `Bloqueado: ${fixUtf8Encoding(String(t.blockReason))}`,
          meta: `${fixUtf8Encoding(t.branch || 'General')}${t.assignedTo ? ` · Resp: ${t.assignedTo}` : ''}`,
          badgeText: 'Bloqueada',
          badgeClass: 'bg-red-50 border-red-300 text-red-900',
          actionType: 'open_crm',
        });
      }

      // 4G-3. Tareas vencidas (no duplicar si ya salió devuelta/bloqueada para reducir ruido)
      if (!taskHasUrgentAlert && t.dueDate && t.dueDate < todayIso) {
        items.push({
          id: `hub-task-overdue-${t.id}-${t.dueDate}`,
          group: 'gestion',
          signal: 'critical',
          title: `Tarea demorada: ${fixUtf8Encoding(t.title)}`,
          subtitle: `Venció el ${t.dueDate}${t.assignedTo ? ` · Resp: ${t.assignedTo}` : ''}`,
          meta: fixUtf8Encoding(t.branch || 'General'),
          badgeText: 'Demorada',
          badgeClass: 'bg-red-50 border-red-300 text-red-900',
          actionType: 'open_crm',
        });
      } else if (!taskHasUrgentAlert && t.dueDate && t.dueDate === todayIso) {
        if (useSmartAdminFilter) {
          filteredOutRoutineCount += 1;
        } else {
          items.push({
            id: `hub-task-today-${t.id}-${t.dueDate}`,
            group: 'gestion',
            signal: 'routine',
            title: `Tarea para hoy: ${fixUtf8Encoding(t.title)}`,
            subtitle: t.assignedTo ? `Resp: ${t.assignedTo}` : 'Vence hoy',
            meta: fixUtf8Encoding(t.branch || 'General'),
            badgeText: 'Vence hoy',
            badgeClass: 'bg-amber-50 border-amber-300 text-amber-900',
            actionType: 'open_crm',
          });
        }
      }
    });
  }

  return { items, filteredOutRoutineCount };
}
