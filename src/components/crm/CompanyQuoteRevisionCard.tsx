import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Edit3,
  History,
  Layers,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  CRMOrder,
  EmployeeAccount,
  PriceListItem,
  PriceQuoteLineItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  QuoteExpectedPaymentMethod,
  QuoteSizeMatrixType,
  UserSession,
} from '../../types';
import {
  EXPECTED_PAYMENT_METHOD_OPTIONS,
  formatExpectedPaymentSummary,
  getExpectedPaymentOption,
  normalizeExpectedPaymentMethod,
} from '../../utils/paymentMethodHelpers';
import {
  inferSizeMatrixForSector,
  isManualQuoteLine,
  recalculateQuoteTotals,
  resolveQuoteSizeMatrices,
} from '../../utils/pricingEngine';
import { getSyncedItemPrice, resolveSyncPriceColumn } from '../../utils/pricingSyncColumn';
import {
  buildUpdatedQuoteWithRevision,
  isQuoteStatusApproved,
  syncCRMOrderFromRevisedQuote,
} from '../../utils/quoteRevisionEngine';
import { resolveQuoteIvaSummary } from '../../utils/quoteIvaHelpers';
import { savePriceQuote } from '../../services/pricingFirebase';
import { recordAuditLog, saveCRMOrder } from '../../services/firebase';
import { ensureBranchOperatorSession, resolveActorDisplayName } from '../../utils/staffHelpers';
import { canApprovePriceQuotes } from '../../utils/permissions';
import { QuoteRevisionTimeline } from '../pricing/QuoteRevisionTimeline';

interface CompanyQuoteRevisionCardProps {
  order: CRMOrder;
  linkedQuote: PriceQuoteRecord;
  priceItems: PriceListItem[];
  pricingConfig: PricingModuleConfig;
  userSession?: UserSession | null;
  employees: EmployeeAccount[];
  activeOperator?: string;
  onUpdated: (updatedOrder: CRMOrder, updatedQuote: PriceQuoteRecord) => void;
}

const QUOTE_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  borrador: { label: 'Borrador', cls: 'bg-neutral-100 text-neutral-700 border-neutral-300' },
  pendiente_aprobacion: { label: 'Pendiente Control', cls: 'bg-amber-100 text-amber-950 border-amber-400' },
  observada: { label: 'Observada', cls: 'bg-red-100 text-red-900 border-red-300' },
  aprobada: { label: 'Aprobada', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  enviada: { label: 'Enviada', cls: 'bg-blue-100 text-blue-900 border-blue-300' },
  crm_enviada: { label: 'En Gestión · Vigente', cls: 'bg-purple-100 text-purple-900 border-purple-300' },
  vencida: { label: 'Vencida', cls: 'bg-neutral-200 text-neutral-700 border-neutral-300' },
};

function formatArs(val: number): string {
  return `$${Math.round(Number(val) || 0).toLocaleString('es-AR')}`;
}

export const CompanyQuoteRevisionCard: React.FC<CompanyQuoteRevisionCardProps> = ({
  order,
  linkedQuote,
  priceItems,
  pricingConfig,
  userSession,
  employees,
  activeOperator,
  onUpdated,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draftItems, setDraftItems] = useState<PriceQuoteLineItem[]>([]);
  const [draftPaymentMethod, setDraftPaymentMethod] = useState<QuoteExpectedPaymentMethod>(
    normalizeExpectedPaymentMethod(linkedQuote.expectedPaymentMethod || order.expectedPaymentMethod)
  );
  const [draftPaymentNotes, setDraftPaymentNotes] = useState(
    linkedQuote.expectedPaymentNotes ?? order.expectedPaymentNotes ?? ''
  );
  const [reason, setReason] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [expandedSizesLineId, setExpandedSizesLineId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const quoteSizeMatrices = useMemo(
    () => resolveQuoteSizeMatrices(pricingConfig),
    [pricingConfig]
  );

  const isApprover = useMemo(
    () => canApprovePriceQuotes(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );

  const openEditor = () => {
    setDraftItems(linkedQuote.items.map((it) => ({ ...it, sizes: { ...(it.sizes || {}) } })));
    setDraftPaymentMethod(
      normalizeExpectedPaymentMethod(linkedQuote.expectedPaymentMethod || order.expectedPaymentMethod)
    );
    setDraftPaymentNotes(linkedQuote.expectedPaymentNotes ?? order.expectedPaymentNotes ?? '');
    setReason('');
    setItemSearch('');
    setExpandedSizesLineId(null);
    setFeedback(null);
    setIsEditing(true);
  };

  const previewQuote = useMemo(() => {
    if (!isEditing) return linkedQuote;
    return recalculateQuoteTotals(
      {
        ...linkedQuote,
        items: draftItems,
      },
      pricingConfig?.sectorRules
    );
  }, [isEditing, linkedQuote, draftItems, pricingConfig?.sectorRules]);

  const searchResults = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    return (priceItems || [])
      .filter((it) => {
        const code = String(it.code || '').toLowerCase();
        const name = String(it.name || '').toLowerCase();
        const brand = String(it.brand || '').toLowerCase();
        return code.includes(q) || name.includes(q) || brand.includes(q);
      })
      .slice(0, 8);
  }, [itemSearch, priceItems]);

  const handleAdjustQty = (lineId: string, nextQty: number) => {
    const safeQty = Math.max(1, Math.round(Number(nextQty) || 1));
    setDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== lineId) return it;
        // Si tenía curva de talles cargada, al ajustar cantidad general limpiamos curva para evitar desfase
        return { ...it, quantity: safeQty, sizes: {} };
      })
    );
  };

  const handlePatchLineSize = (lineId: string, sizeKey: string, qty: number) => {
    const safeVal = Math.max(0, Math.round(Number(qty) || 0));
    setDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== lineId) return it;
        const nextSizes: Record<string, number> = { ...(it.sizes || {}) };
        if (safeVal > 0) nextSizes[sizeKey] = safeVal;
        else delete nextSizes[sizeKey];
        const sumSizes: number = Object.values(nextSizes).reduce<number>((acc, v) => acc + (Number(v) || 0), 0);
        return {
          ...it,
          sizes: nextSizes,
          quantity: sumSizes > 0 ? sumSizes : it.quantity,
        };
      })
    );
  };

  const handleChangeSizeMatrix = (lineId: string, nextMatrix: QuoteSizeMatrixType) => {
    setDraftItems((prev) =>
      prev.map((it) => (it.id === lineId ? { ...it, sizeMatrixType: nextMatrix, sizes: {} } : it))
    );
  };

  const handleRemoveItem = (lineId: string) => {
    setDraftItems((prev) => prev.filter((it) => it.id !== lineId));
  };

  const handleAddPriceItem = (entry: PriceListItem) => {
    const existing = draftItems.find(
      (it) =>
        (it.priceItemId && it.priceItemId === entry.id) ||
        (it.code && entry.code && it.code.toUpperCase() === entry.code.toUpperCase())
    );
    if (existing) {
      handleAdjustQty(existing.id, existing.quantity + 1);
      setItemSearch('');
      return;
    }

    const syncCol = resolveSyncPriceColumn(pricingConfig);
    const syncedLista = getSyncedItemPrice(entry, syncCol) || Number(entry.lista || entry.publico || 0);
    const baseEmp = Number(entry.empSinIva || entry.publico || syncedLista || 0);
    const newLine: PriceQuoteLineItem = {
      id: `QL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      priceItemId: entry.id,
      code: entry.code || 'ART',
      name: entry.name || 'Artículo',
      sector: entry.sector || '1-INDUSTRIA',
      sectorCode: entry.sectorCode || 1,
      sizeMatrixType: inferSizeMatrixForSector(entry.sector || '1-INDUSTRIA', entry.name || ''),
      sizes: {},
      quantity: 1,
      unitPrice: baseEmp,
      logoUnitCost: linkedQuote.defaultLogoUnitCost || 0,
      totalLine: baseEmp,
      baseEmpSinIva: baseEmp,
      basePublico: Number(entry.publico || baseEmp),
      baseLista: Number(entry.promoLista || syncedLista || baseEmp),
    };
    setDraftItems((prev) => [...prev, newLine]);
    setItemSearch('');
  };

  const handleAddCustomLine = () => {
    const newLine: PriceQuoteLineItem = {
      id: `QL-CUST-${Date.now()}`,
      code: 'MANUAL',
      name: 'Artículo / Ajuste adicional',
      sector: '1-INDUSTRIA',
      sectorCode: 1,
      sizeMatrixType: 'none',
      sizes: {},
      quantity: 1,
      unitPrice: 0,
      logoUnitCost: 0,
      totalLine: 0,
      baseEmpSinIva: 0,
      basePublico: 0,
      baseLista: 0,
      manualUnitPrice: 0,
    };
    setDraftItems((prev) => [...prev, newLine]);
  };

  const handleSaveRevision = async () => {
    if (draftItems.length === 0) {
      setFeedback({ type: 'err', text: 'La cotización debe tener al menos 1 artículo.' });
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para actualizar esta cotización desde la Ficha de Empresa.'
    );
    if (!auth.ok) return;

    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator || '', employees);
    const actorCanApprove = canApprovePriceQuotes(userSession, auth.operatorName || activeOperator, employees);
    const nowIso = new Date().toISOString();

    const result = buildUpdatedQuoteWithRevision({
      previousQuote: linkedQuote,
      updatedDraft: {
        ...linkedQuote,
        items: draftItems,
        expectedPaymentMethod: draftPaymentMethod,
        expectedPaymentNotes: draftPaymentNotes.trim(),
      },
      sectorRules: pricingConfig?.sectorRules,
      editedBy: actorName,
      source: 'ficha_empresa',
      reason,
      isApprover: actorCanApprove,
      nowIso,
    });

    if (!result.revisionEntry) {
      setFeedback({ type: 'err', text: 'No detectamos cambios respecto a la versión actual de la cotización.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const saveQ = await savePriceQuote(result.quote);
      if (!saveQ.success) {
        setFeedback({ type: 'err', text: saveQ.error || 'No se pudo guardar la revisión de cotización.' });
        return;
      }

      const updatedOrder = syncCRMOrderFromRevisedQuote(
        order,
        result.quote,
        result.revisionEntry,
        actorName,
        nowIso
      );
      await saveCRMOrder(updatedOrder);

      recordAuditLog({
        module: 'Gestión / Cotizador',
        action: 'Actualizar Cotización desde Ficha',
        details: `Presupuesto #${result.quote.quoteNumber} (${order.clientName}) actualizado a v${result.quote.revisionNumber}: ${result.revisionEntry.changes.map((c) => c.summary).join('; ')}`,
        userEmail: userSession?.email,
        userName: actorName,
        userRole: userSession?.role || 'employee',
        targetId: result.quote.id,
      }).catch(() => {});

      onUpdated(updatedOrder, result.quote);
      setIsEditing(false);
      setShowHistory(true);
      setFeedback({
        type: 'ok',
        text: result.requiresReapproval
          ? `Cotización actualizada a v${result.quote.revisionNumber} y enviada a Control para nueva confirmación.`
          : `Cotización actualizada a v${result.quote.revisionNumber} y sincronizada con la ficha y el Cotizador.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Error al actualizar la cotización.' });
    } finally {
      setSaving(false);
    }
  };

  const versionNum = Math.max(1, Number(linkedQuote.revisionNumber) || 1);
  const revCount = Array.isArray(linkedQuote.revisionHistory) ? linkedQuote.revisionHistory.length : 0;
  const stMeta = QUOTE_STATUS_BADGE[linkedQuote.status] || QUOTE_STATUS_BADGE.borrador;
  const deltaTotal = previewQuote.total - linkedQuote.total;
  const deltaUnits = previewQuote.totalUnits - linkedQuote.totalUnits;

  return (
    <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xs space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Calculator className="w-4 h-4 text-indigo-800 shrink-0" />
          <span className="text-xs font-black uppercase tracking-wider text-indigo-950">
            Cotización #{linkedQuote.quoteNumber}
          </span>
          <span className="px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-mono font-black text-[10px]">
            v{versionNum}
          </span>
          <span className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-bold uppercase ${stMeta.cls}`}>
            {stMeta.label}
          </span>
          {(() => {
            const crmIva = resolveQuoteIvaSummary(previewQuote);
            return (
              <span
                title={crmIva.detailLabel}
                className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-black uppercase tracking-wider ${crmIva.badgeClass}`}
              >
                {crmIva.shortLabel}
              </span>
            );
          })()}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="px-2 py-1 bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-950 rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
          >
            <History className="w-3 h-3" />
            <span>Historial ({revCount})</span>
          </button>
          {!isEditing ? (
            <button
              type="button"
              onClick={openEditor}
              className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>Actualizar (+ / − ítems)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-2 py-1 bg-white border border-[#DCD4C9] text-[#4A453F] rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Cancelar</span>
            </button>
          )}
        </div>
      </div>

      {!isEditing && (() => {
        const payMethod = normalizeExpectedPaymentMethod(
          linkedQuote.expectedPaymentMethod || order.expectedPaymentMethod
        );
        const payNotes = (linkedQuote.expectedPaymentNotes || order.expectedPaymentNotes || '').trim();
        const payOpt = getExpectedPaymentOption(payMethod);
        return (
          <div className={`px-2.5 py-1.5 rounded-xs border text-[11px] flex flex-wrap items-center justify-between gap-2 ${payOpt.panelClass}`}>
            <span className="inline-flex items-center gap-1.5 font-bold">
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span>Medio de pago previsto:</span>
              <span className="underline decoration-dotted">
                {formatExpectedPaymentSummary(payMethod, payNotes)}
              </span>
            </span>
            <span className="text-[10px] font-bold uppercase opacity-85">
              {payOpt.commercialHeadline}
            </span>
          </div>
        );
      })()}

      {feedback && (
        <div
          className={`p-2 rounded-xs border text-[11px] font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isEditing && (
        <div className="bg-white border border-indigo-300 rounded-xs p-3 space-y-3">
          {!isApprover && isQuoteStatusApproved(linkedQuote.status) && (
            <div className="p-2 bg-amber-50 border border-amber-300 rounded-xs text-[11px] text-amber-950 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Esta cotización ya estaba aprobada. Al guardar modificaciones volverá a estado{' '}
                <strong>Pendiente de Control</strong> para que Administrador/Encargado la confirme.
              </span>
            </div>
          )}

          {/* Buscador para sumar artículos */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#4A453F]">
                Sumar artículo desde Lista de Precios
              </label>
              <button
                type="button"
                onClick={handleAddCustomLine}
                className="text-[10px] font-bold text-indigo-800 hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Ítem manual
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="Buscar por código o nombre de prenda para sumar..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-indigo-500"
              />
            </div>
            {searchResults.length > 0 && (
              <div className="border border-[#DCD4C9] rounded-xs divide-y divide-[#ECE5DC] max-h-40 overflow-y-auto bg-[#FAF8F5]">
                {searchResults.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleAddPriceItem(entry)}
                    className="w-full px-2.5 py-1.5 text-left hover:bg-indigo-50 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                  >
                    <span className="truncate">
                      <strong className="font-mono text-[#18231C]">{entry.code}</strong> · {entry.name}
                    </span>
                    <span className="font-mono font-bold text-emerald-800 shrink-0">
                      {formatArs(entry.empSinIva || entry.precioPublico || 0)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Lista editable de ítems */}
          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {previewQuote.items.map((it) => {
              const isSizesOpen = expandedSizesLineId === it.id;
              const activeSizes = Object.entries(it.sizes || {}).filter(([, c]) => Number(c) > 0);
              const matrixMeta =
                it.sizeMatrixType && it.sizeMatrixType !== 'none'
                  ? quoteSizeMatrices[it.sizeMatrixType]
                  : null;
              const matrixSizes = matrixMeta
                ? [
                    ...matrixMeta.sizes,
                    ...Object.keys(it.sizes || {}).filter(
                      (k) =>
                        Number(it.sizes?.[k] || 0) > 0 &&
                        !matrixMeta.sizes.some((s) => s.toUpperCase() === k.toUpperCase())
                    ),
                  ]
                : [];
              return (
                <div
                  key={it.id}
                  className="p-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] space-y-2"
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {isManualQuoteLine(it) ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={it.name}
                            onChange={(e) =>
                              setDraftItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x))
                              )
                            }
                            className="flex-1 px-1.5 py-0.5 text-[11px] font-bold bg-white border border-[#DCD4C9] rounded-xs"
                          />
                          <input
                            type="number"
                            min={0}
                            placeholder="0"
                            value={(it.manualUnitPrice ?? it.unitPrice) === 0 ? '' : (it.manualUnitPrice ?? it.unitPrice)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const p = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                              setDraftItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id ? { ...x, manualUnitPrice: p, unitPrice: p } : x
                                )
                              );
                            }}
                            className="w-24 px-1.5 py-0.5 text-[11px] font-mono bg-white border border-amber-400 rounded-xs text-right font-bold"
                            title="Precio unitario manual s/IVA"
                          />
                        </div>
                      ) : (
                        <>
                          <div className="font-bold text-[#18231C] truncate">
                            <span className="font-mono text-[#6F6860] mr-1">{it.code}</span>
                            {it.name}
                          </div>
                          <div className="text-[10px] text-[#6F6860] font-mono">
                            Unit.: {formatArs(it.unitPrice + (it.logoUnitCost || 0))} · Subtotal:{' '}
                            <strong className="text-[#18231C]">{formatArs(it.totalLine)}</strong>
                            {activeSizes.length > 0 && (
                              <span className="ml-2 text-amber-800">
                                ({activeSizes.map(([s, c]) => `${s}:${c}`).join(' ')})
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedSizesLineId(isSizesOpen ? null : it.id)}
                        className={`px-2 py-1 border rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer ${
                          activeSizes.length > 0
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-white border-[#DCD4C9] text-[#18231C] hover:bg-neutral-100'
                        }`}
                        title="Editar desglose de talles"
                      >
                        <Layers className="w-3 h-3" />
                        <span>Talles</span>
                        {isSizesOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustQty(it.id, it.quantity - 1)}
                        className="p-1 bg-white hover:bg-neutral-100 border border-[#DCD4C9] rounded-xs cursor-pointer"
                        aria-label={`Restar cantidad a ${it.name}`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) => handleAdjustQty(it.id, Number(e.target.value))}
                        className="w-12 text-center py-0.5 text-xs font-mono font-bold bg-white border border-[#DCD4C9] rounded-xs"
                        aria-label={`Cantidad de ${it.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => handleAdjustQty(it.id, it.quantity + 1)}
                        className="p-1 bg-white hover:bg-neutral-100 border border-[#DCD4C9] rounded-xs cursor-pointer"
                        aria-label={`Sumar cantidad a ${it.name}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(it.id)}
                        className="p-1 ml-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xs cursor-pointer"
                        title="Quitar artículo"
                        aria-label={`Quitar ${it.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {isSizesOpen && (
                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-2 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase text-[#18231C]">
                          Curva de talles
                        </span>
                        <select
                          value={it.sizeMatrixType || 'none'}
                          onChange={(e) =>
                            handleChangeSizeMatrix(it.id, e.target.value as QuoteSizeMatrixType)
                          }
                          className="px-2 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-bold"
                        >
                          <option value="letters">{quoteSizeMatrices.letters.shortLabel}</option>
                          <option value="pants">{quoteSizeMatrices.pants.shortLabel}</option>
                          <option value="kids">{quoteSizeMatrices.kids.shortLabel}</option>
                          <option value="footwear">{quoteSizeMatrices.footwear.shortLabel}</option>
                          <option value="gloves">{quoteSizeMatrices.gloves.shortLabel}</option>
                          <option value="none">Sin desglose</option>
                        </select>
                      </div>
                      {matrixMeta ? (
                        <div className="grid grid-cols-5 sm:grid-cols-9 gap-1">
                          {matrixSizes.map((sz) => (
                            <div key={sz} className="border border-[#DCD4C9] rounded-xs p-1 bg-[#FAF8F5] text-center">
                              <span className="block text-[9px] font-black text-[#18231C]">{sz}</span>
                              <input
                                type="number"
                                min={0}
                                value={it.sizes?.[sz] || ''}
                                placeholder="0"
                                onChange={(e) => handlePatchLineSize(it.id, sz, Number(e.target.value))}
                                className="w-full mt-0.5 px-0.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono text-[11px] font-bold"
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[10px] text-[#6F6860]">
                          Elegí una curva arriba para cargar cantidades por talle.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Medio de pago previsto */}
          <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
            <span className="block text-[10px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1">
              <CreditCard className="w-3.5 h-3.5" />
              Medio de pago previsto (sincronizado con Cotizador)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={draftPaymentMethod}
                onChange={(e) => setDraftPaymentMethod(e.target.value as QuoteExpectedPaymentMethod)}
                className="w-full px-2 py-1.5 text-xs font-bold bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-indigo-500"
              >
                {EXPECTED_PAYMENT_METHOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={draftPaymentNotes}
                onChange={(e) => setDraftPaymentNotes(e.target.value)}
                placeholder="Detalle / plazo / cuotas..."
                className="w-full px-2 py-1.5 text-xs bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Motivo del ajuste */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#4A453F] mb-1">
              Motivo de la modificación (queda registrado en el historial)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej: Cliente pidió sumar 5 camisas y sacar los botines..."
              className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-indigo-500"
            />
          </div>

          {/* Resumen de diferencia y botón guardar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ECE5DC]">
            <div className="text-[11px] font-mono tabular-nums">
              <span className="text-[#6F6860]">Nuevo total: </span>
              <strong className="text-[#18231C]">{formatArs(previewQuote.total)}</strong>
              <span className="text-[#6F6860] ml-1.5">({previewQuote.totalUnits} u.)</span>
              {(deltaTotal !== 0 || deltaUnits !== 0) && (
                <span
                  className={`ml-2 font-bold ${
                    deltaTotal >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {deltaUnits >= 0 ? `+${deltaUnits}` : deltaUnits} u. ·{' '}
                  {deltaTotal >= 0 ? `+${formatArs(deltaTotal)}` : `-${formatArs(Math.abs(deltaTotal))}`}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveRevision}
              className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar Revisión y Sincronizar'}</span>
            </button>
          </div>
        </div>
      )}

      {showHistory && (
        <div className="pt-1">
          <QuoteRevisionTimeline
            revisions={linkedQuote.revisionHistory}
            currentVersion={versionNum}
            compact
          />
        </div>
      )}
    </div>
  );
};
