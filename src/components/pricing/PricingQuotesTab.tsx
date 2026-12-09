import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMContactRecord,
  CRMOrder,
  PriceListItem,
  PriceQuoteLineItem,
  PriceQuotePriceMode,
  PriceQuoteRecord,
  PriceQuoteStatus,
  PriceSectorKey,
  PricingModuleConfig,
  Product,
  QuoteSizeMatrixType,
  UserSession,
} from '../../types';
import {
  DEFAULT_QUOTE_CONDITIONS,
  DEFAULT_SECTOR_RULES,
  EXCEL_QUOTE_SIZE_ROWS,
  formatArs,
  inferSectorFromCatalogProduct,
  inferSizeMatrixForSector,
  KNOWN_QUOTE_SELLERS,
  mapQuoteLineSizesTo17Cols,
  QUOTE_SIZE_MATRICES,
  recalculateQuoteTotals,
} from '../../utils/pricingEngine';
import { savePriceQuote, deletePriceQuote, savePricingModuleConfig } from '../../services/pricingFirebase';
import { saveCRMOrder, subscribeToCRMOrders } from '../../services/firebase';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import { generateQuoteExcelPdfDataUrl } from '../../utils/pdfGenerators';
import {
  Building2,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FilePlus2,
  FileText,
  History,
  Layers,
  Palette,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';

interface PricingQuotesTabProps {
  priceItems: PriceListItem[];
  products: Product[];
  quotes: PriceQuoteRecord[];
  contacts: CRMContactRecord[];
  config: PricingModuleConfig;
  userSession: UserSession;
}

const PRICE_MODE_OPTIONS: Array<{ value: PriceQuotePriceMode; label: string; hint: string }> = [
  {
    value: 'auto_escala',
    label: 'Automático por Escala (F18)',
    hint: '<10u Público · 10-50u Emp+10% · 51-119u Emp+5% · ≥120u Emp Base (VTV/Niños/Acc: +36% / +15%)',
  },
  { value: 'empresa_mas_10', label: 'Empresa +10% (s/IVA)', hint: 'Fuerza EMP S/IVA + 10% en todos los renglones' },
  { value: 'empresa_mas_5', label: 'Empresa +5% (s/IVA)', hint: 'Fuerza EMP S/IVA + 5% en todos los renglones' },
  { value: 'empresa_base', label: 'Empresa Base ≥120u (s/IVA)', hint: 'Fuerza EMP S/IVA directo' },
  { value: 'empresa_mas_pct', label: 'Empresa + % Personalizado', hint: 'Ajuste porcentual libre sobre EMP S/IVA' },
  { value: 'lista_menos_iva', label: 'Lista - IVA (/ 1.21)', hint: 'Toma Precio Lista y descuenta IVA 21%' },
  { value: 'lista_menos_10_iva', label: 'Lista - 10% - IVA', hint: 'Precio Lista con 10% descuento neto sin IVA' },
  { value: 'lista_final', label: 'Precio Lista Directo', hint: 'Usa Precio Lista directo por unidad' },
  { value: 'manual', label: 'Edición Manual por Ítem', hint: 'Permite fijar manualmente el precio unitario de cada línea' },
];

const STATUS_LABEL_MAP: Record<PriceQuoteStatus, { label: string; cls: string }> = {
  borrador: { label: 'Borrador', cls: 'bg-neutral-100 text-neutral-700 border-neutral-300' },
  enviada: { label: 'Enviada', cls: 'bg-blue-50 text-blue-800 border-blue-300' },
  aprobada: { label: 'Aprobada', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  crm_enviada: { label: 'En CRM Pedidos', cls: 'bg-amber-50 text-amber-900 border-amber-300' },
  vencida: { label: 'Vencida', cls: 'bg-red-50 text-red-700 border-red-300' },
};

function createBlankQuote(
  config: PricingModuleConfig,
  userSession: UserSession,
  nextSeq: number
): PriceQuoteRecord {
  const sellerDefault = resolveActorDisplayName(userSession).toUpperCase();

  const today = new Date().toISOString().slice(0, 10);
  return {
    id: `PQ-${Date.now()}`,
    quoteNumber: String(nextSeq).padStart(6, '0'),
    dateIso: today,
    createdBySeller: sellerDefault,
    validityText: config.defaultValidityText || '15 DÍAS',
    companyName: '',
    companyActivity: '',
    companyAddress: '',
    buyerName: '',
    companyCuit: '',
    companyEmail: '',
    companyPhone: '',
    priceMode: 'auto_escala',
    customPricePct: 10,
    defaultLogoUnitCost: 0,
    applyIva: true,
    ivaRate: Number(config.defaultIvaRate ?? 0.21),
    advancePct: Number(config.defaultAdvancePct ?? 0.5),
    advanceAmount: 0,
    totalUnits: 0,
    subtotal: 0,
    ivaAmount: 0,
    total: 0,
    balanceAmount: 0,
    items: [],
    conditionsText: config.defaultConditionsText || DEFAULT_QUOTE_CONDITIONS,
    status: 'borrador',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export const PricingQuotesTab: React.FC<PricingQuotesTabProps> = ({
  priceItems,
  products,
  quotes,
  contacts,
  config,
  userSession,
}) => {
  const { collaborators, employees, activeOperator } = useIndividualCollaborators();
  const { clients: directoryClients } = useUnifiedDirectory();

  const nextSeq = useMemo(() => {
    const maxExisting = quotes.reduce((mx, q) => {
      const n = parseInt(String(q.quoteNumber || '').replace(/\D/g, ''), 10);
      return Number.isFinite(n) && n > mx ? n : mx;
    }, 0);
    return Math.max(Number(config.nextQuoteSeq || 1), maxExisting + 1);
  }, [quotes, config.nextQuoteSeq]);

  const [subView, setSubView] = useState<'builder' | 'history'>('builder');
  const [quote, setQuote] = useState<PriceQuoteRecord>(() =>
    createBlankQuote(config, userSession, nextSeq)
  );
  const [expandedMatrixLineId, setExpandedMatrixLineId] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [confirmDeleteQuoteId, setConfirmDeleteQuoteId] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingToCrm, setSendingToCrm] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Live CRM orders for attaching printed quotation directly to a Seguimiento Empresas ficha
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [selectedTargetCrmOrderId, setSelectedTargetCrmOrderId] = useState<string>('NEW');

  useEffect(() => {
    const unsub = subscribeToCRMOrders((list) => {
      setCrmOrders(
        list.filter((o) => !o.deletedFromCRM && !o.archivedToHistory && o.clientType !== 'consumidor_final')
      );
    });
    return () => unsub();
  }, []);

  const appearance = config.appearance;

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const calculatedQuote = useMemo(
    () => recalculateQuoteTotals(quote, config.sectorRules),
    [quote, config.sectorRules]
  );

  // Unified searchable catalog combining PriceListItem + Catalog Product fallback
  const unifiedSearchResults = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return [];

    const results: Array<{
      key: string;
      priceItemId?: string;
      code: string;
      name: string;
      sector: PriceSectorKey;
      sectorCode: number;
      baseEmpSinIva: number;
      basePublico: number;
      baseLista: number;
      source: 'lista' | 'catalogo';
    }> = [];

    const seenCodes = new Set<string>();

    priceItems.forEach((it) => {
      const match =
        it.code.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.supplierName || '').toLowerCase().includes(q);
      if (match) {
        const ck = `${it.code.toUpperCase()}::${it.sector}`;
        if (!seenCodes.has(ck)) {
          seenCodes.add(ck);
          results.push({
            key: it.id,
            priceItemId: it.id,
            code: it.code,
            name: it.name,
            sector: it.sector,
            sectorCode: it.sectorCode,
            baseEmpSinIva: Number(it.empSinIva || 0),
            basePublico: Number(it.publico || 0),
            baseLista: Number(it.promoLista || it.lista || 0),
            source: 'lista',
          });
        }
      }
    });

    products.forEach((p) => {
      const match = p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
      if (!match) return;
      const alreadyInList = priceItems.some(
        (it) => it.code.toUpperCase() === p.code.toUpperCase()
      );
      if (alreadyInList) return;
      const inferredSector = inferSectorFromCatalogProduct(p);
      const rule = config.sectorRules?.[inferredSector] || DEFAULT_SECTOR_RULES[inferredSector];
      const lista = Math.round(Number(p.price || 0));
      const publico = Math.round(lista / 1.21);
      const empSinIva = Math.round(
        p.corporatePrice ? Number(p.corporatePrice) / 1.21 : publico * 0.72
      );
      results.push({
        key: `CAT-${p.id}`,
        code: p.code,
        name: p.name,
        sector: inferredSector,
        sectorCode: rule.sectorCode,
        baseEmpSinIva: empSinIva,
        basePublico: publico,
        baseLista: lista,
        source: 'catalogo',
      });
    });

    return results.slice(0, 18);
  }, [itemSearch, priceItems, products, config.sectorRules]);

  const companyContacts = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    const combined: CRMContactRecord[] = [];
    const seen = new Set<string>();

    const pushIfNew = (c: CRMContactRecord) => {
      const k = `${(c.companyOrOrg || c.name || '').toLowerCase().trim()}__${(c.email || '').toLowerCase().trim()}`;
      if (!k || k === '__' || seen.has(k)) return;
      seen.add(k);
      combined.push(c);
    };

    contacts
      .filter((c) => c.category === 'cliente' || !c.category)
      .forEach(pushIfNew);

    directoryClients.forEach((d) => {
      pushIfNew({
        id: d.uid,
        category: 'cliente',
        subCategory: d.subCategory,
        name: d.name,
        companyOrOrg: d.companyOrOrg,
        phone: d.phone,
        whatsapp: d.whatsapp,
        email: d.email,
        cuitOrDni: d.cuitOrDni,
        branch: d.branch,
        address: d.address,
        notes: d.notes,
        createdAt: d.createdAt || '',
        updatedAt: d.updatedAt || '',
      });
    });

    return combined
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.companyOrOrg || '').toLowerCase().includes(q) ||
          (c.cuitOrDni || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [contacts, directoryClients, clientSearch]);

  const sellerOptions = useMemo(() => {
    const set = new Set<string>();
    collaborators.forEach((c) => set.add(c.toUpperCase()));
    KNOWN_QUOTE_SELLERS.forEach((s) => set.add(s));
    const currentActor = resolveActorDisplayName(userSession, activeOperator, employees);
    if (currentActor) set.add(currentActor.toUpperCase());
    if (quote.createdBySeller) set.add(quote.createdBySeller);
    return Array.from(set);
  }, [collaborators, userSession, activeOperator, employees, quote.createdBySeller]);

  const activeScaleBadge = useMemo(() => {
    const u = calculatedQuote.totalUnits;
    if (quote.priceMode !== 'auto_escala') {
      return PRICE_MODE_OPTIONS.find((m) => m.value === quote.priceMode)?.label || quote.priceMode;
    }
    if (u < 10) return `${u} u. (<10) · Tarifa Minorista s/IVA`;
    if (u <= 20) return `${u} u. · Escala 10-50 (Rubros 1,2,5,6: Emp+10% | VTV/Niños/Acc: Emp+36%)`;
    if (u <= 50) return `${u} u. · Escala 10-50 (Rubros 1,2,5,6: Emp+10% | VTV/Niños/Acc: Emp+15%)`;
    if (u <= 119) return `${u} u. · Escala 51-119 (Rubros 1,2,5,6: Emp+5% | VTV/Niños/Acc: Emp+15%)`;
    return `${u} u. (≥120) · Escala Mayor Corporativa (Empresa Base)`;
  }, [calculatedQuote.totalUnits, quote.priceMode]);

  const matchedCompanyLogoSpec = useMemo(() => {
    const norm = (quote.companyName || '').trim().toLowerCase();
    if (!norm) return null;
    const hit = contacts.find(
      (c) =>
        c.logoSpec &&
        ((c.companyOrOrg || '').trim().toLowerCase() === norm ||
          (c.name || '').trim().toLowerCase() === norm)
    );
    return hit?.logoSpec || null;
  }, [contacts, quote.companyName]);

  const sortedCrmOrderOptions = useMemo(() => {
    const normCompany = (quote.companyName || '').trim().toLowerCase();
    return [...crmOrders].sort((a, b) => {
      const aMatch =
        normCompany && (a.clientName || '').toLowerCase().includes(normCompany) ? 1 : 0;
      const bMatch =
        normCompany && (b.clientName || '').toLowerCase().includes(normCompany) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || '');
    });
  }, [crmOrders, quote.companyName]);

  useEffect(() => {
    if (!showPrintModal) return;
    if (quote.linkedCrmOrderId && crmOrders.some((o) => o.id === quote.linkedCrmOrderId)) {
      setSelectedTargetCrmOrderId(quote.linkedCrmOrderId);
      return;
    }
    const norm = (quote.companyName || '').trim().toLowerCase();
    if (norm) {
      const match = crmOrders.find(
        (o) =>
          (o.clientName || '').trim().toLowerCase() === norm ||
          (o.clientName || '').trim().toLowerCase().includes(norm)
      );
      if (match) {
        setSelectedTargetCrmOrderId(match.id);
        return;
      }
    }
    setSelectedTargetCrmOrderId('NEW');
  }, [showPrintModal, quote.linkedCrmOrderId, quote.companyName, crmOrders]);

  const handleAddLineFromSearch = (entry: (typeof unifiedSearchResults)[number]) => {
    const matrixType = inferSizeMatrixForSector(entry.sector, entry.name);
    const newLine: PriceQuoteLineItem = {
      id: `QL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      priceItemId: entry.priceItemId,
      code: entry.code,
      name: entry.name,
      sector: entry.sector,
      sectorCode: entry.sectorCode,
      sizeMatrixType: matrixType,
      sizes: {},
      quantity: 1,
      unitPrice: entry.baseEmpSinIva || entry.basePublico || 0,
      logoUnitCost: 0,
      totalLine: 0,
      baseEmpSinIva: entry.baseEmpSinIva,
      basePublico: entry.basePublico,
      baseLista: entry.baseLista,
    };
    setQuote((prev) => ({ ...prev, items: [...prev.items, newLine] }));
    setExpandedMatrixLineId(newLine.id);
    setItemSearch('');
  };

  const handleAddBlankCustomLine = () => {
    const newLine: PriceQuoteLineItem = {
      id: `QL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: 'MANUAL',
      name: 'Artículo / Servicio Personalizado',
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
    setQuote((prev) => ({
      ...prev,
      items: [...prev.items, newLine],
    }));
  };

  const patchLine = (lineId: string, patch: Partial<PriceQuoteLineItem>) => {
    setQuote((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === lineId ? { ...it, ...patch } : it)),
    }));
  };

  const patchLineSize = (lineId: string, sizeKey: string, val: number) => {
    setQuote((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id !== lineId) return it;
        const nextSizes = { ...(it.sizes || {}) };
        if (val <= 0) delete nextSizes[sizeKey];
        else nextSizes[sizeKey] = Math.round(val);
        return { ...it, sizes: nextSizes };
      }),
    }));
  };

  const removeLine = (lineId: string) => {
    setQuote((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== lineId),
    }));
  };

  const handleSelectClientContact = (c: CRMContactRecord) => {
    setQuote((prev) => ({
      ...prev,
      companyName: c.companyOrOrg || c.name || '',
      companyActivity: c.subCategory || '',
      companyAddress: c.address || '',
      buyerName: c.name || '',
      companyCuit: c.cuitOrDni || '',
      companyEmail: c.email || '',
      companyPhone: c.phone || '',
    }));
    setShowClientPicker(false);
    setClientSearch('');
  };

  const handleSaveQuote = async (overrideStatus?: PriceQuoteStatus) => {
    if (!calculatedQuote.companyName.trim() && calculatedQuote.items.length === 0) {
      notify('Ingresá al menos una empresa o artículo antes de guardar.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para guardar este presupuesto.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setSaving(true);
    try {
      const isNew = !quotes.some((q) => q.id === calculatedQuote.id);
      const toSave: PriceQuoteRecord = {
        ...calculatedQuote,
        status: overrideStatus || calculatedQuote.status || 'borrador',
        createdBy: actorName,
      };
      const res = await savePriceQuote(toSave);
      if (res.success) {
        setQuote(toSave);
        if (isNew) {
          const parsedNum = parseInt(String(toSave.quoteNumber).replace(/\D/g, ''), 10);
          const nextNum = Number.isFinite(parsedNum) ? parsedNum + 1 : nextSeq + 1;
          savePricingModuleConfig({ ...config, nextQuoteSeq: nextNum }).catch(() => {});
        }
        notify(`Presupuesto #${toSave.quoteNumber} guardado correctamente.`);
      } else {
        notify(`Error al guardar: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleNewQuote = () => {
    setQuote(createBlankQuote(config, userSession, nextSeq));
    setExpandedMatrixLineId(null);
    setSubView('builder');
  };

  const handleDuplicateQuote = (source: PriceQuoteRecord) => {
    setQuote({
      ...source,
      id: `PQ-${Date.now()}`,
      quoteNumber: String(nextSeq).padStart(6, '0'),
      dateIso: new Date().toISOString().slice(0, 10),
      status: 'borrador',
      linkedCrmOrderId: undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setSubView('builder');
    notify(`Presupuesto clonado con nuevo N° ${String(nextSeq).padStart(6, '0')}.`);
  };

  const handleCopyWhatsApp = () => {
    const q = calculatedQuote;
    const lines = q.items.map((it) => {
      const sizesStr = Object.entries(it.sizes || {})
        .filter(([, cnt]) => Number(cnt) > 0)
        .map(([sz, cnt]) => `${sz}:${cnt}`)
        .join(' · ');
      return `• ${it.quantity}x ${it.name} (${it.code})${sizesStr ? ` [${sizesStr}]` : ''} — ${formatArs(it.unitPrice)}${it.logoUnitCost > 0 ? ` + ${formatArs(it.logoUnitCost)} logo` : ''} = ${formatArs(it.totalLine)}`;
    });

    const msg = [
      `*PRESUPUESTO PAMPERO GRAN MENDOZA #${q.quoteNumber}*`,
      q.companyName ? `Empresa: *${q.companyName}*` : '',
      q.buyerName ? `Atención: ${q.buyerName}` : '',
      `Fecha: ${q.dateIso} · Vigencia: ${q.validityText}`,
      '',
      ...lines,
      '',
      `Unidades totales: *${q.totalUnits}*`,
      `Sub-Total: ${formatArs(q.subtotal)}`,
      q.applyIva ? `IVA (${Math.round(q.ivaRate * 100)}%): ${formatArs(q.ivaAmount)}` : 'IVA: No discriminado',
      `*TOTAL: ${formatArs(q.total)}*`,
      `Adelanto (${Math.round(q.advancePct * 100)}%): ${formatArs(q.advanceAmount)} · Saldo entrega: ${formatArs(q.balanceAmount)}`,
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard
      ?.writeText(msg)
      .then(() => notify('Resumen de presupuesto copiado para WhatsApp.'))
      .catch(() => notify('No se pudo copiar al portapapeles.'));
  };

  const uploadQuotePdfToCRM = async (targetOrderId: string, triggerPrintAfter = false) => {
    if (!calculatedQuote.companyName.trim()) {
      notify('Completá el nombre de la Empresa antes de subir el presupuesto a CRM.');
      return;
    }
    if (calculatedQuote.items.length === 0) {
      notify('Agregá al menos un artículo al presupuesto.');
      return;
    }
    setSendingToCrm(true);
    try {
      const actorName = resolveActorDisplayName(userSession, activeOperator, employees);
      const pdfDataUrl = generateQuoteExcelPdfDataUrl(calculatedQuote);
      const pdfFileName = `Presupuesto_${calculatedQuote.quoteNumber}_${(calculatedQuote.companyName || 'Empresa').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28)}.pdf`;
      const nowIso = new Date().toISOString();

      const crmItems = calculatedQuote.items.map((it) => {
        const sizeEntries = Object.entries(it.sizes || {}).filter(([, c]) => Number(c) > 0);
        return {
          code: it.code,
          name: it.name,
          quantity: it.quantity,
          size: sizeEntries.length > 0 ? sizeEntries.map(([s, c]) => `${s}(${c})`).join(', ') : 'A confirmar',
          color: 'Estándar',
          unitPrice: it.unitPrice + it.logoUnitCost,
        };
      });

      const obsDetails = [
        `Presupuesto #${calculatedQuote.quoteNumber} (${calculatedQuote.validityText})`,
        calculatedQuote.companyCuit ? `CUIT: ${calculatedQuote.companyCuit}` : '',
        calculatedQuote.buyerName ? `Comprador: ${calculatedQuote.buyerName}` : '',
        `Adelanto ${Math.round(calculatedQuote.advancePct * 100)}%: ${formatArs(calculatedQuote.advanceAmount)}`,
      ]
        .filter(Boolean)
        .join(' · ');

      const existingOrder =
        targetOrderId !== 'NEW' ? crmOrders.find((o) => o.id === targetOrderId) : undefined;

      const orderPayload: CRMOrder = existingOrder
        ? {
            ...existingOrder,
            quoteId: calculatedQuote.id,
            totalUnits: calculatedQuote.totalUnits,
            totalEstimated: calculatedQuote.total,
            items: crmItems,
            quotePdfUrl: pdfDataUrl,
            quotePdfName: pdfFileName,
            quotePdfUploadedAt: nowIso,
            quotePdfUploadedBy: actorName,
            observations: existingOrder.observations
              ? `${existingOrder.observations}\n[Cotización #${calculatedQuote.quoteNumber} adjunta]`
              : obsDetails,
            updatedAt: nowIso,
          }
        : {
            id: calculatedQuote.linkedCrmOrderId || `ORD-PQ-${Date.now()}`,
            orderNumber: `P-${calculatedQuote.quoteNumber}`,
            date: calculatedQuote.dateIso,
            quoteId: calculatedQuote.id,
            clientName: calculatedQuote.companyName,
            clientType: 'empresa',
            clientPhone: calculatedQuote.companyPhone || '',
            clientEmail: calculatedQuote.companyEmail || '',
            companyLocation: calculatedQuote.companyAddress || '',
            channel: 'Web',
            status: 'cotizacion',
            columnId: 'cotizacion',
            seller: calculatedQuote.createdBySeller || actorName || 'General',
            branch: userSession.branch || 'Maipú',
            totalUnits: calculatedQuote.totalUnits,
            totalEstimated: calculatedQuote.total,
            observations: obsDetails,
            items: crmItems,
            quotePdfUrl: pdfDataUrl,
            quotePdfName: pdfFileName,
            quotePdfUploadedAt: nowIso,
            quotePdfUploadedBy: actorName,
            updatedAt: nowIso,
          };

      const res = await saveCRMOrder(orderPayload);

      if (res.success) {
        const updatedQuote: PriceQuoteRecord = {
          ...calculatedQuote,
          status: 'crm_enviada',
          linkedCrmOrderId: res.id,
        };
        await savePriceQuote(updatedQuote);
        setQuote(updatedQuote);
        setSelectedTargetCrmOrderId(res.id);
        notify(
          existingOrder
            ? `PDF del Presupuesto #${updatedQuote.quoteNumber} adjuntado a la ficha de ${existingOrder.clientName}.`
            : `Nueva ficha creada en Gestión Empresas con el PDF del Presupuesto #${updatedQuote.quoteNumber} adjunto.`
        );
        if (triggerPrintAfter) {
          setTimeout(() => window.print(), 180);
        }
      } else {
        notify(`No se pudo subir a CRM: ${res.error || 'Error'}`);
      }
    } finally {
      setSendingToCrm(false);
    }
  };

  const handleSendToCRM = async () => {
    await uploadQuotePdfToCRM(quote.linkedCrmOrderId || 'NEW', false);
  };

  const handleDownloadExcelPdf = () => {
    const dataUrl = generateQuoteExcelPdfDataUrl(calculatedQuote);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `Presupuesto_${calculatedQuote.quoteNumber}_${(calculatedQuote.companyName || 'Pampero').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28)}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return quotes.filter((item) => {
      if (historyStatusFilter !== 'ALL' && item.status !== historyStatusFilter) return false;
      if (!q) return true;
      return (
        (item.quoteNumber || '').toLowerCase().includes(q) ||
        (item.companyName || '').toLowerCase().includes(q) ||
        (item.buyerName || '').toLowerCase().includes(q) ||
        (item.createdBySeller || '').toLowerCase().includes(q)
      );
    });
  }, [quotes, historySearch, historyStatusFilter]);

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-400 text-emerald-900 rounded-xs text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            {toastMsg}
          </span>
          <button type="button" onClick={() => setToastMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Sub-Switch Bar */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="p-3.5 rounded-xs border flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('builder')}
            className={`px-3.5 py-2 rounded-xs text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer border transition-colors ${
              subView === 'builder'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            Cotizador Activo (#{calculatedQuote.quoteNumber})
          </button>
          <button
            type="button"
            onClick={() => setSubView('history')}
            className={`px-3.5 py-2 rounded-xs text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer border transition-colors ${
              subView === 'history'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Historial Guardado ({quotes.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNewQuote}
            className="px-3 py-2 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-neutral-200 text-[#18231C] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Nuevo
          </button>
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="px-3 py-2 rounded-xs border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            WhatsApp
          </button>
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="px-3 py-2 rounded-xs border border-[#DCD4C9] bg-white hover:bg-neutral-50 text-[#18231C] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF / Imprimir
          </button>
          <button
            type="button"
            disabled={sendingToCrm}
            onClick={handleSendToCRM}
            className="px-3 py-2 rounded-xs border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {sendingToCrm ? 'Enviando...' : 'Enviar a CRM'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveQuote()}
            style={{ backgroundColor: appearance.buttonBgColor, color: appearance.buttonTextColor }}
            className="px-4 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </div>

      {subView === 'history' ? (
        <div
          style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
          className="rounded-xs border overflow-hidden"
        >
          <div className="p-4 border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F5]">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6F6860]" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar presupuesto por N°, empresa, comprador o vendedor..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
              />
            </div>
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
            >
              <option value="ALL">Todos los estados</option>
              <option value="borrador">Borradores</option>
              <option value="enviada">Enviadas</option>
              <option value="aprobada">Aprobadas</option>
              <option value="crm_enviada">Enviadas a CRM</option>
              <option value="vencida">Vencidas</option>
            </select>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-bold text-[#18231C]">Todavía no hay presupuestos guardados con ese filtro.</p>
              <p className="text-xs text-[#6F6860]">
                Creá uno en el Cotizador Activo y se guardará con numeración correlativa sin necesidad de duplicar pestañas.
              </p>
              <button
                type="button"
                onClick={() => setSubView('builder')}
                className="px-4 py-2 bg-[#18231C] text-[#FDB813] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
              >
                Ir al Cotizador
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-3 px-3">N° Presup.</th>
                    <th className="py-3 px-3">Fecha</th>
                    <th className="py-3 px-3">Empresa / Cliente</th>
                    <th className="py-3 px-3">Hecho por</th>
                    <th className="py-3 px-3 text-right">Unidades</th>
                    <th className="py-3 px-3 text-right">Total Final</th>
                    <th className="py-3 px-3">Estado</th>
                    <th className="py-3 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD4C9]">
                  {filteredHistory.map((item) => {
                    const stMeta = STATUS_LABEL_MAP[item.status] || STATUS_LABEL_MAP.borrador;
                    return (
                      <tr key={item.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-2.5 px-3 font-mono font-black text-[#18231C]">#{item.quoteNumber}</td>
                        <td className="py-2.5 px-3 font-mono text-[#6F6860] tabular-nums">{item.dateIso}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#18231C]">{item.companyName || 'Sin empresa'}</div>
                          {item.buyerName && <div className="text-[11px] text-[#6F6860]">{item.buyerName}</div>}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#18231C]">{item.createdBySeller}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">{item.totalUnits}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-[#18231C] tabular-nums">
                          {formatArs(item.total)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-block px-2 py-0.5 border rounded-xs text-[10px] font-bold uppercase ${stMeta.cls}`}>
                            {stMeta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setQuote(item);
                                setSubView('builder');
                              }}
                              className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                            >
                              Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateQuote(item)}
                              className="px-2.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                            >
                              Duplicar
                            </button>
                            {confirmDeleteQuoteId === item.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    deletePriceQuote(item.id);
                                    setConfirmDeleteQuoteId(null);
                                  }}
                                  className="px-2 py-1 bg-red-600 text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteQuoteId(null)}
                                  className="px-1.5 py-1 bg-neutral-200 text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteQuoteId(item.id)}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                                title="Eliminar"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
        </div>
      ) : (
        <div className="space-y-4">
          {/* Header & Client Info */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Datos de Cabecera del Presupuesto */}
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-5 p-4 rounded-xs border space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                  Datos del Presupuesto
                </span>
                <select
                  value={quote.status}
                  onChange={(e) => setQuote((p) => ({ ...p, status: e.target.value as PriceQuoteStatus }))}
                  className="px-2 py-1 border border-[#DCD4C9] rounded-xs text-[11px] font-bold bg-[#FAF8F5]"
                >
                  <option value="borrador">Borrador</option>
                  <option value="enviada">Enviada al Cliente</option>
                  <option value="aprobada">Aprobada</option>
                  <option value="crm_enviada">En CRM Pedidos</option>
                  <option value="vencida">Vencida</option>
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Presupuesto N°</label>
                  <input
                    type="text"
                    value={quote.quoteNumber}
                    onChange={(e) => setQuote((p) => ({ ...p, quoteNumber: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-black text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha</label>
                  <input
                    type="date"
                    value={quote.dateIso}
                    onChange={(e) => setQuote((p) => ({ ...p, dateIso: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Vigencia</label>
                  <input
                    type="text"
                    value={quote.validityText}
                    onChange={(e) => setQuote((p) => ({ ...p, validityText: e.target.value }))}
                    placeholder="15 DÍAS"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold uppercase text-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Hecho Por</label>
                  <select
                    value={quote.createdBySeller}
                    onChange={(e) => setQuote((p) => ({ ...p, createdBySeller: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    {sellerOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Modo de Tarifa / Escala</label>
                  <select
                    value={quote.priceMode}
                    onChange={(e) => setQuote((p) => ({ ...p, priceMode: e.target.value as PriceQuotePriceMode }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    {PRICE_MODE_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {quote.priceMode === 'empresa_mas_pct' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Porcentaje sobre EMP S/IVA (%)
                  </label>
                  <input
                    type="number"
                    value={quote.customPricePct ?? 10}
                    onChange={(e) => setQuote((p) => ({ ...p, customPricePct: Number(e.target.value) }))}
                    className="w-32 px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold"
                  />
                </div>
              )}

              <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] text-[#4A453F]">
                <span className="font-extrabold text-[#18231C] uppercase block text-[10px]">Regla Activa:</span>
                <span>{activeScaleBadge}</span>
              </div>
            </div>

            {/* Datos de la Empresa / Cliente */}
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-7 p-4 rounded-xs border space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#B9522F]" />
                  Datos del Cliente / Empresa
                </span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowClientPicker((v) => !v)}
                    className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-bold uppercase tracking-wider cursor-pointer flex items-center gap-1"
                  >
                    <Search className="w-3 h-3" />
                    Buscar en Contactos CRM ({contacts.filter((c) => c.category === 'cliente').length})
                  </button>
                  {showClientPicker && (
                    <div className="absolute right-0 mt-1 w-80 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-30 p-2 space-y-2">
                      <input
                        type="text"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Filtrar empresa, CUIT o nombre..."
                        autoFocus
                        className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs"
                      />
                      <div className="max-h-56 overflow-y-auto divide-y divide-[#DCD4C9]">
                        {companyContacts.length === 0 ? (
                          <p className="p-2 text-[11px] text-[#6F6860]">Sin coincidencias.</p>
                        ) : (
                          companyContacts.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectClientContact(c)}
                              className="w-full text-left p-2 hover:bg-amber-50 cursor-pointer"
                            >
                              <div className="text-xs font-bold text-[#18231C]">{c.companyOrOrg || c.name}</div>
                              <div className="text-[10px] text-[#6F6860] font-mono">
                                {c.cuitOrDni ? `CUIT ${c.cuitOrDni} · ` : ''}
                                {c.phone || c.email || 'Sin tel/email'}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Empresa / Razón Social</label>
                  <input
                    type="text"
                    value={quote.companyName}
                    onChange={(e) => setQuote((p) => ({ ...p, companyName: e.target.value }))}
                    placeholder="Ej: Bodegas Norton S.A. / Constructora Andes..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">CUIT</label>
                  <input
                    type="text"
                    value={quote.companyCuit || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyCuit: e.target.value }))}
                    placeholder="30-XXXXXXXX-X"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Actividad</label>
                  <input
                    type="text"
                    value={quote.companyActivity || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyActivity: e.target.value }))}
                    placeholder="Bodega / Logística / Agro..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Domicilio</label>
                  <input
                    type="text"
                    value={quote.companyAddress || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyAddress: e.target.value }))}
                    placeholder="Dirección completa y localidad"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Encargado Compras</label>
                  <input
                    type="text"
                    value={quote.buyerName || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, buyerName: e.target.value }))}
                    placeholder="Nombre de contacto"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={quote.companyPhone || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyPhone: e.target.value }))}
                    placeholder="261..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">E-Mail</label>
                  <input
                    type="email"
                    value={quote.companyEmail || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyEmail: e.target.value }))}
                    placeholder="compras@empresa.com"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
              </div>
              {matchedCompanyLogoSpec && (
                <div className="p-2.5 bg-amber-50/70 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Palette className="w-4 h-4 text-[#B9522F] shrink-0" />
                    <div className="min-w-0">
                      <span className="font-black uppercase text-[#18231C] mr-1.5">
                        Ficha de Logo registrada:
                      </span>
                      <span className="text-[#4A453F]">
                        {[
                          matchedCompanyLogoSpec.technique,
                          matchedCompanyLogoSpec.dimensions && `Tamaño: ${matchedCompanyLogoSpec.dimensions}`,
                          matchedCompanyLogoSpec.material && `Material: ${matchedCompanyLogoSpec.material}`,
                          matchedCompanyLogoSpec.colors && `Colores: ${matchedCompanyLogoSpec.colors}`,
                          matchedCompanyLogoSpec.estimatedUnitCost
                            ? `Ref. Logo: ${formatArs(matchedCompanyLogoSpec.estimatedUnitCost)}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Especificación cargada'}
                      </span>
                    </div>
                  </div>
                  {matchedCompanyLogoSpec.pdfUrl && (
                    <a
                      href={matchedCompanyLogoSpec.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={matchedCompanyLogoSpec.pdfName || 'logo_empresa.pdf'}
                      className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 shrink-0"
                    >
                      <FileText className="w-3 h-3" />
                      Ver PDF Logo
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Add Item Bar */}
          <div
            style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
            className="p-4 rounded-xs border space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[260px]">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6F6860]" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Agregar artículo por código o nombre (busca en Listas de Precios y Catálogo)..."
                  className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border-2 border-[#DCD4C9] focus:border-[#18231C] rounded-xs text-xs font-semibold text-[#18231C] outline-none"
                />
                {unifiedSearchResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-30 max-h-72 overflow-y-auto divide-y divide-[#DCD4C9]">
                    {unifiedSearchResults.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() => handleAddLineFromSearch(entry)}
                        className="w-full px-3 py-2.5 text-left hover:bg-amber-50 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-xs text-[#B9522F]">{entry.code}</span>
                            <span className="text-xs font-bold text-[#18231C] truncate">{entry.name}</span>
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase border border-[#DCD4C9] bg-[#FAF8F5] rounded-xs text-[#6F6860]">
                              {entry.sector}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono text-[11px] tabular-nums">
                          <span className="font-bold text-[#18231C]">Emp: {formatArs(entry.baseEmpSinIva)}</span>
                          <span className="text-[#6F6860] ml-2">Lista: {formatArs(entry.baseLista)}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBlankCustomLine}
                  className="px-3 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Renglón Manual
                </button>
              </div>
            </div>

            {/* Line Items Table */}
            {calculatedQuote.items.length === 0 ? (
              <div className="p-8 bg-[#FAF8F5] border border-dashed border-[#DCD4C9] rounded-xs text-center space-y-2">
                <p className="text-sm font-bold text-[#18231C]">El presupuesto está vacío</p>
                <p className="text-xs text-[#6F6860]">
                  Buscá prendas arriba para agregarlas con su curva de talles y cálculo automático por volumen.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2.5 px-2.5">Código</th>
                      <th className="py-2.5 px-2.5">Descripción / Rubro</th>
                      <th className="py-2.5 px-2.5 text-center">Curva de Talles</th>
                      <th className="py-2.5 px-2.5 text-right">Cant.</th>
                      <th className="py-2.5 px-2.5 text-right">Precio Unit. s/IVA</th>
                      <th className="py-2.5 px-2.5 text-right">Logo Unit.</th>
                      <th className="py-2.5 px-2.5 text-right">Total Renglón</th>
                      <th className="py-2.5 px-2.5 text-center">Quitar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD4C9]">
                    {calculatedQuote.items.map((line) => {
                      const isExpanded = expandedMatrixLineId === line.id;
                      const matrixMeta =
                        line.sizeMatrixType !== 'none' ? QUOTE_SIZE_MATRICES[line.sizeMatrixType] : null;
                      const activeSizesList = Object.entries(line.sizes || {}).filter(([, c]) => Number(c) > 0);
                      return (
                        <React.Fragment key={line.id}>
                          <tr className="hover:bg-[#FAF8F5]">
                            <td className="py-2 px-2.5 font-mono font-bold text-[#B9522F]">
                              <input
                                type="text"
                                value={line.code}
                                onChange={(e) => patchLine(line.id, { code: e.target.value })}
                                className="w-20 px-1.5 py-1 bg-transparent border border-transparent focus:border-[#DCD4C9] focus:bg-white rounded-xs font-mono font-bold uppercase"
                              />
                            </td>
                            <td className="py-2 px-2.5 min-w-[210px]">
                              <input
                                type="text"
                                value={line.name}
                                onChange={(e) => patchLine(line.id, { name: e.target.value })}
                                className="w-full px-1.5 py-1 bg-transparent border border-transparent focus:border-[#DCD4C9] focus:bg-white rounded-xs font-bold text-[#18231C]"
                              />
                              <span className="text-[10px] text-[#6F6860] px-1.5 block">{line.sector}</span>
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setExpandedMatrixLineId(isExpanded ? null : line.id)}
                                  className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer ${
                                    activeSizesList.length > 0
                                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                                      : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#18231C]'
                                  }`}
                                >
                                  <Layers className="w-3 h-3" />
                                  <span>
                                    {activeSizesList.length > 0
                                      ? `${activeSizesList.length} talles`
                                      : 'Talles'}
                                  </span>
                                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                                {activeSizesList.length > 0 && (
                                  <span className="text-[10px] font-mono text-[#6F6860] max-w-[170px] truncate">
                                    {activeSizesList.map(([s, c]) => `${s}:${c}`).join(' ')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              {activeSizesList.length > 0 && line.sizeMatrixType !== 'none' ? (
                                <span className="font-mono font-black text-sm text-[#18231C] tabular-nums">
                                  {line.quantity}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  min={1}
                                  value={line.quantity}
                                  onChange={(e) =>
                                    patchLine(line.id, { quantity: Math.max(0, Number(e.target.value)) })
                                  }
                                  className="w-16 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono font-bold tabular-nums"
                                />
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              {quote.priceMode === 'manual' ? (
                                <input
                                  type="number"
                                  value={line.manualUnitPrice ?? line.unitPrice}
                                  onChange={(e) =>
                                    patchLine(line.id, { manualUnitPrice: Number(e.target.value) })
                                  }
                                  className="w-24 px-2 py-1 bg-white border border-amber-400 rounded-xs text-right font-mono font-bold tabular-nums"
                                />
                              ) : (
                                <span className="font-mono font-bold text-[#18231C] tabular-nums">
                                  {formatArs(line.unitPrice)}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              <input
                                type="number"
                                min={0}
                                value={line.logoUnitCost}
                                onChange={(e) =>
                                  patchLine(line.id, { logoUnitCost: Math.max(0, Number(e.target.value)) })
                                }
                                className="w-20 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono font-bold text-[#6F6860] tabular-nums"
                              />
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-black text-[#18231C] tabular-nums">
                              {formatArs(line.totalLine)}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => removeLine(line.id)}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>

                          {/* Expanded 3-Matrix Size Grid */}
                          {isExpanded && (
                            <tr className="bg-[#FAF8F5]">
                              <td colSpan={8} className="p-3 border-b border-[#DCD4C9]">
                                <div className="bg-white border border-[#DCD4C9] rounded-xs p-3 space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#18231C]">
                                      Matriz de Talles · {line.name}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <select
                                        value={line.sizeMatrixType}
                                        onChange={(e) =>
                                          patchLine(line.id, {
                                            sizeMatrixType: e.target.value as QuoteSizeMatrixType,
                                            sizes: {},
                                          })
                                        }
                                        className="px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                                      >
                                        <option value="letters">Letras (MCH..4MG)</option>
                                        <option value="pants">Pantalones / Bombachas (36..68)</option>
                                        <option value="kids">Niños / Pares (2..16)</option>
                                        <option value="footwear">Calzado (33..46)</option>
                                        <option value="gloves">Guantes / Chicos (17..30)</option>
                                        <option value="none">Sin desglose (Cantidad directa)</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => setExpandedMatrixLineId(null)}
                                        className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                      >
                                        Listo
                                      </button>
                                    </div>
                                  </div>

                                  {matrixMeta ? (
                                    <div className="grid grid-cols-4 sm:grid-cols-8 lg:grid-cols-10 gap-1.5">
                                      {matrixMeta.sizes.map((sz) => {
                                        const val = line.sizes?.[sz] || 0;
                                        return (
                                          <div key={sz} className="border border-[#DCD4C9] rounded-xs p-1 bg-[#FAF8F5] text-center">
                                            <span className="block text-[10px] font-black text-[#18231C]">{sz}</span>
                                            <input
                                              type="number"
                                              min={0}
                                              value={val || ''}
                                              placeholder="0"
                                              onChange={(e) =>
                                                patchLineSize(line.id, sz, Math.max(0, Number(e.target.value)))
                                              }
                                              className="w-full mt-0.5 px-1 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono text-xs font-bold tabular-nums"
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <p className="text-[11px] text-[#6F6860]">
                                      Sin desglose de talles: ingresá la cantidad total directamente en la columna Cant.
                                    </p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Totals & Conditions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-7 p-4 rounded-xs border space-y-2"
            >
              <label className="block text-xs font-black uppercase tracking-wider text-[#18231C]">
                Observaciones y Condiciones del Presupuesto
              </label>
              <textarea
                rows={5}
                value={quote.conditionsText}
                onChange={(e) => setQuote((p) => ({ ...p, conditionsText: e.target.value }))}
                className="w-full p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] leading-relaxed"
              />
            </div>

            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-5 p-4 rounded-xs border space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">Resumen Financiero</span>
                <span className="font-mono font-black text-xs text-[#B9522F] tabular-nums">
                  TOTAL UNIDADES: {calculatedQuote.totalUnits}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#6F6860] font-semibold">Sub-Total Neto</span>
                  <span className="font-mono font-bold text-[#18231C] tabular-nums">
                    {formatArs(calculatedQuote.subtotal)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-[#6F6860] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quote.applyIva}
                      onChange={(e) => setQuote((p) => ({ ...p, applyIva: e.target.checked }))}
                      className="accent-[#18231C]"
                    />
                    <span>Discriminar IVA ({Math.round((quote.ivaRate || 0.21) * 100)}%)</span>
                  </label>
                  <span className="font-mono font-bold text-[#18231C] tabular-nums">
                    {formatArs(calculatedQuote.ivaAmount)}
                  </span>
                </div>

                <div className="pt-2 border-t-2 border-[#18231C] flex items-center justify-between">
                  <span className="text-sm font-black uppercase text-[#18231C]">TOTAL PRESUPUESTO</span>
                  <span className="text-xl font-mono font-black text-[#18231C] tabular-nums">
                    {formatArs(calculatedQuote.total)}
                  </span>
                </div>

                <div className="pt-2 border-t border-[#DCD4C9] grid grid-cols-2 gap-2">
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      <span>Adelanto (%)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={Math.round((quote.advancePct ?? 0.5) * 100)}
                        onChange={(e) =>
                          setQuote((p) => ({ ...p, advancePct: Math.max(0, Math.min(100, Number(e.target.value))) / 100 }))
                        }
                        className="w-12 px-1 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono text-[10px]"
                      />
                    </div>
                    <span className="font-mono font-black text-sm text-emerald-700 tabular-nums">
                      {formatArs(calculatedQuote.advanceAmount)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <span className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Saldo contra Entrega
                    </span>
                    <span className="font-mono font-black text-sm text-[#B9522F] tabular-nums">
                      {formatArs(calculatedQuote.balanceAmount)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Quotation Modal — Exact Excel Landscape Sheet + Direct CRM Upload */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-start justify-center p-3 sm:p-5 overflow-y-auto">
          <style>{`
            @media print {
              @page { size: A4 landscape; margin: 5mm; }
              body * { visibility: hidden !important; }
              #pampero-excel-quote-sheet, #pampero-excel-quote-sheet * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              #pampero-excel-quote-sheet {
                position: fixed !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                box-shadow: none !important;
              }
            }
          `}</style>
          <div className="bg-white max-w-[1260px] w-full rounded-xs shadow-2xl overflow-hidden my-4">
            {/* Modal Action Bar (hidden when printing) */}
            <div className="p-3.5 bg-[#18231C] text-white space-y-2.5 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-[#FDB813] block">
                    Planilla Oficial de Presupuesto #{calculatedQuote.quoteNumber} (Formato Excel A4 Apaisado)
                  </span>
                  <span className="text-[11px] text-[#DCD4C9]">
                    Al imprimir podés subir el PDF directamente a la ficha de Gestión Empresas (CRM).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="p-1.5 text-neutral-300 hover:text-white cursor-pointer"
                  title="Cerrar"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Direct CRM Ficha Picker + Print/PDF actions */}
              <div className="pt-2 border-t border-white/15 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#DCD4C9] whitespace-nowrap">
                    Subir a Ficha CRM:
                  </label>
                  <select
                    value={selectedTargetCrmOrderId}
                    onChange={(e) => setSelectedTargetCrmOrderId(e.target.value)}
                    className="flex-1 min-w-[220px] max-w-md px-2.5 py-1.5 bg-[#24352A] border border-white/20 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    <option value="NEW">
                      + Crear nueva ficha en Gestión Empresas ({calculatedQuote.companyName || 'Empresa'})
                    </option>
                    {sortedCrmOrderOptions.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        Adjuntar a ficha existente: {ord.clientName} ({ord.orderNumber || ord.id.slice(-6)}) · {ord.date}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadExcelPdf}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xs text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar PDF
                  </button>
                  <button
                    type="button"
                    disabled={sendingToCrm}
                    onClick={() => uploadQuotePdfToCRM(selectedTargetCrmOrderId, false)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {sendingToCrm ? 'Subiendo...' : 'Solo Subir a Ficha'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1.5 bg-white text-[#18231C] hover:bg-neutral-100 rounded-xs text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Solo Imprimir
                  </button>
                  <button
                    type="button"
                    disabled={sendingToCrm}
                    onClick={() => uploadQuotePdfToCRM(selectedTargetCrmOrderId, true)}
                    className="px-3.5 py-1.5 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {sendingToCrm ? 'Subiendo...' : 'Imprimir y Subir a Ficha'}
                  </button>
                </div>
              </div>
            </div>

            {/* EXACT EXCEL QUOTATION SHEET */}
            <div className="p-3 sm:p-4 bg-[#E5E5E5] overflow-x-auto print:p-0 print:bg-white">
              <div
                id="pampero-excel-quote-sheet"
                className="bg-white text-[#111111] border border-[#666666] min-w-[1060px] mx-auto flex"
                style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
              >
                {/* Main Sheet Content */}
                <div className="flex-1 p-3 space-y-2">
                  {/* Top Header Row: Company Details | Yellow Pampero Gran Mendoza Box | 4-Row Meta Table */}
                  <div className="grid grid-cols-12 items-start gap-2">
                    <div className="col-span-4 leading-[1.35] text-[10px]">
                      <div className="font-bold text-[12px] tracking-wide text-[#111111]">
                        PAMPERO GRAN MENDOZA
                      </div>
                      <div>San Martín 477, Ciudad - Patricios 384, Lujan de Cuyo.</div>
                      <div>0261-4933530 / 2615276713</div>
                      <div>ventas@pamperomaipu.com.ar</div>
                    </div>

                    <div className="col-span-4 flex justify-center">
                      <div
                        className="px-4 py-2 flex items-center gap-2.5"
                        style={{ backgroundColor: '#FFD200', minWidth: '215px' }}
                      >
                        <div className="w-9 h-9 rounded-full border-[3.5px] border-[#111111] flex items-center justify-center font-black text-[18px] leading-none text-[#111111] shrink-0">
                          P
                        </div>
                        <div className="leading-none">
                          <div className="font-black text-[22px] tracking-tight text-[#111111]">
                            Pampero
                          </div>
                          <div className="mt-1 flex items-center text-[8px] font-black tracking-widest">
                            <span className="bg-[#111111] text-white px-1.5 py-0.5">GRAN</span>
                            <span className="border border-[#111111] text-[#111111] px-1.5 py-0.5">
                              MENDOZA
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="col-span-4 flex justify-end">
                      <table className="w-full max-w-[300px] border-collapse text-[10px]">
                        <tbody>
                          <tr>
                            <td className="bg-[#1A1A1A] text-white font-bold px-2 py-0.5 border border-white text-center w-[42%]">
                              PRESUPUESTO N°
                            </td>
                            <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#BFBFBF] text-center">
                              {calculatedQuote.quoteNumber}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#1A1A1A] text-white font-bold px-2 py-0.5 border border-white text-center">
                              FECHA:
                            </td>
                            <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#BFBFBF] text-center">
                              {calculatedQuote.dateIso
                                ? calculatedQuote.dateIso.split('-').reverse().join('/')
                                : ''}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#1A1A1A] text-white font-bold px-2 py-0.5 border border-white text-center">
                              HECHO POR:
                            </td>
                            <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#BFBFBF] text-center uppercase">
                              {calculatedQuote.createdBySeller}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#1A1A1A] text-white font-bold px-2 py-0.5 border border-white text-center">
                              VIGENCIA:
                            </td>
                            <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#BFBFBF] text-center uppercase">
                              {calculatedQuote.validityText}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Client Box (2-column bordered panel matching Excel) */}
                  <div className="border border-[#B8B8B8] bg-[#F8F9FB] px-2.5 py-1.5 grid grid-cols-12 gap-4 text-[10px]">
                    <div className="col-span-7 space-y-1">
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[72px] shrink-0">EMPRESA:</span>
                        <span className="flex-1 border-b border-[#B7C4D8] pb-0.5 font-semibold min-h-[14px]">
                          {calculatedQuote.companyName}
                        </span>
                      </div>
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[72px] shrink-0">DOMICILIO:</span>
                        <span className="flex-1 border-b border-[#B7C4D8] pb-0.5 min-h-[14px]">
                          {calculatedQuote.companyAddress}
                        </span>
                      </div>
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[72px] shrink-0">CUIT:</span>
                        <span className="flex-1 border-b border-[#B7C4D8] pb-0.5 font-mono min-h-[14px]">
                          {calculatedQuote.companyCuit}
                        </span>
                      </div>
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[72px] shrink-0">TELEFONO:</span>
                        <span className="flex-1 border-b border-[#B7C4D8] pb-0.5 min-h-[14px]">
                          {calculatedQuote.companyPhone}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-5 space-y-1.5">
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[118px] shrink-0">ACTIVIDAD:</span>
                        <span className="flex-1 border-b border-[#888888] pb-0.5 min-h-[14px]">
                          {calculatedQuote.companyActivity}
                        </span>
                      </div>
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[118px] shrink-0">ENCARGADO COMPRAS:</span>
                        <span className="flex-1 border-b border-[#888888] pb-0.5 min-h-[14px]">
                          {calculatedQuote.buyerName}
                        </span>
                      </div>
                      <div className="flex items-end gap-1.5">
                        <span className="font-bold w-[118px] shrink-0">E-MAIL:</span>
                        <span className="flex-1 border-b border-[#888888] pb-0.5 min-h-[14px]">
                          {calculatedQuote.companyEmail}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Main Table: Exact 4-Row Multi-Size Header + 22 Zebra Body Rows */}
                  <table className="w-full border-collapse text-[9.5px]">
                    <thead>
                      {/* Row 1: 17..30 */}
                      <tr>
                        <th colSpan={6} className="bg-white border-0 p-0" />
                        {EXCEL_QUOTE_SIZE_ROWS.row1.map((sz, idx) =>
                          sz ? (
                            <th
                              key={`r1-${idx}`}
                              className="bg-[#333333] text-white font-bold text-center border border-[#666666] py-0.5 px-0.5 w-[24px] text-[8.5px]"
                            >
                              {sz}
                            </th>
                          ) : (
                            <th key={`r1-${idx}`} className="bg-white border-0 p-0 w-[24px]" />
                          )
                        )}
                      </tr>
                      {/* Row 2: 33..46 */}
                      <tr>
                        <th colSpan={6} className="bg-white border-0 p-0" />
                        {EXCEL_QUOTE_SIZE_ROWS.row2.map((sz, idx) =>
                          sz ? (
                            <th
                              key={`r2-${idx}`}
                              className="bg-[#333333] text-white font-bold text-center border border-[#666666] py-0.5 px-0.5 text-[8.5px]"
                            >
                              {sz}
                            </th>
                          ) : (
                            <th key={`r2-${idx}`} className="bg-white border-0 p-0" />
                          )
                        )}
                      </tr>
                      {/* Row 3: 36..68 */}
                      <tr>
                        <th colSpan={6} className="bg-white border-0 p-0" />
                        {EXCEL_QUOTE_SIZE_ROWS.row3.map((sz, idx) => (
                          <th
                            key={`r3-${idx}`}
                            className="bg-[#333333] text-white font-bold text-center border border-[#666666] py-0.5 px-0.5 text-[8.5px]"
                          >
                            {sz}
                          </th>
                        ))}
                      </tr>
                      {/* Row 4: Full solid black header */}
                      <tr className="bg-[#111111] text-white font-bold">
                        <th className="border border-[#444444] py-1 px-1 text-center w-[66px]">COD.</th>
                        <th className="border border-[#444444] py-1 px-1.5 text-center">DESCRIPCION</th>
                        <th className="border border-[#444444] py-1 px-1 text-center w-[42px]">CANT.</th>
                        <th className="border border-[#444444] py-1 px-1 text-center w-[66px]">PRECIO</th>
                        <th className="border border-[#444444] py-1 px-1 text-center w-[54px]">LOGO</th>
                        <th className="border border-[#444444] py-1 px-1 text-center w-[74px]">TOTAL</th>
                        {EXCEL_QUOTE_SIZE_ROWS.row4.map((sz, idx) => (
                          <th
                            key={`r4-${idx}`}
                            className="border border-[#444444] py-1 px-0.5 text-center text-[8px]"
                          >
                            {sz}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: Math.max(22, calculatedQuote.items.length) }).map((_, rIdx) => {
                        const it = calculatedQuote.items[rIdx];
                        const isAlt = rIdx % 2 === 1;
                        const mappedSizes = it ? mapQuoteLineSizesTo17Cols(it) : Array(17).fill(null);
                        return (
                          <tr key={it ? it.id : `empty-${rIdx}`} className="h-[19px]">
                            <td
                              className={`border border-[#D9D9D9] px-1 font-mono font-bold text-[9px] ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it?.code || ''}
                            </td>
                            <td
                              className={`border border-[#D9D9D9] px-1.5 text-[9.5px] ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it?.name || ''}
                            </td>
                            <td
                              className={`border border-[#D9D9D9] px-1 text-center font-bold tabular-nums ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it ? it.quantity : ''}
                            </td>
                            <td
                              className={`border border-[#D9D9D9] px-1 text-right tabular-nums ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it ? formatArs(it.unitPrice) : ''}
                            </td>
                            <td
                              className={`border border-[#D9D9D9] px-1 text-right tabular-nums ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it ? (it.logoUnitCost > 0 ? formatArs(it.logoUnitCost) : '-') : ''}
                            </td>
                            <td
                              className={`border border-[#D9D9D9] px-1 text-right font-bold tabular-nums ${
                                isAlt ? 'bg-[#F2F2F2]' : 'bg-white'
                              }`}
                            >
                              {it ? formatArs(it.totalLine) : ''}
                            </td>
                            {mappedSizes.map((qty, sIdx) => (
                              <td
                                key={`sz-${rIdx}-${sIdx}`}
                                className={`border border-[#CCCCCC] px-0.5 text-center font-bold tabular-nums text-[9px] ${
                                  isAlt ? 'bg-[#E3E3E3]' : 'bg-[#EFEFEF]'
                                }`}
                              >
                                {qty || ''}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                      {/* TOTAL UNIDADES Bar */}
                      <tr className="bg-[#F2F2F2] border-t-2 border-b-2 border-[#111111]">
                        <td colSpan={2} className="py-1 px-2 text-center font-bold text-[10px]">
                          TOTAL UNIDADES
                        </td>
                        <td className="py-1 px-1 text-center font-black text-[10.5px] tabular-nums">
                          {calculatedQuote.totalUnits}
                        </td>
                        <td colSpan={20} />
                      </tr>
                    </tbody>
                  </table>

                  {/* Footer Band: CONDICIONES | 5-Row Totals (Yellow TOTAL) | Signatures */}
                  <div className="grid grid-cols-12 gap-3 items-start pt-1">
                    <div className="col-span-5 border border-[#C6C6C6] bg-[#F2F2F2] p-2 text-[9px] leading-[1.35] min-h-[116px]">
                      <div className="font-bold mb-0.5">CONDICIONES:</div>
                      <div className="whitespace-pre-line text-[#1A1A1A]">
                        {calculatedQuote.conditionsText || DEFAULT_QUOTE_CONDITIONS}
                      </div>
                    </div>

                    <div className="col-span-3">
                      <table className="w-full border-collapse text-[10px]">
                        <tbody>
                          <tr>
                            <td className="bg-[#333333] text-white font-bold text-center py-1 px-2 border border-white w-[54%]">
                              SUB-TOTAL
                            </td>
                            <td className="bg-[#FAFAFA] text-[#111111] font-bold text-right py-1 px-2 border border-[#CCCCCC] tabular-nums">
                              {formatArs(calculatedQuote.subtotal)}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#333333] text-white font-bold text-center py-1 px-2 border border-white">
                              {calculatedQuote.applyIva
                                ? `IVA (${Math.round(calculatedQuote.ivaRate * 100)}%)`
                                : 'IVA'}
                            </td>
                            <td className="bg-[#FAFAFA] text-[#111111] font-bold text-right py-1 px-2 border border-[#CCCCCC] tabular-nums">
                              {calculatedQuote.applyIva ? formatArs(calculatedQuote.ivaAmount) : '$0'}
                            </td>
                          </tr>
                          <tr style={{ backgroundColor: '#FFD200' }}>
                            <td className="text-[#111111] font-black text-center py-1 px-2 border border-[#D4B000]">
                              TOTAL
                            </td>
                            <td className="text-[#111111] font-black text-right py-1 px-2 border border-[#D4B000] tabular-nums">
                              {formatArs(calculatedQuote.total)}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#333333] text-white font-bold text-center py-1 px-2 border border-white">
                              ADELANTO
                            </td>
                            <td className="bg-[#FAFAFA] text-[#111111] font-bold text-right py-1 px-2 border border-[#CCCCCC] tabular-nums">
                              {formatArs(calculatedQuote.advanceAmount)}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#333333] text-white font-bold text-center py-1 px-2 border border-white">
                              SALDO ENTREGA
                            </td>
                            <td className="bg-[#FAFAFA] text-[#111111] font-bold text-right py-1 px-2 border border-[#CCCCCC] tabular-nums">
                              {formatArs(calculatedQuote.balanceAmount)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <div className="col-span-4 grid grid-cols-2 gap-4 pt-14 px-2 text-center text-[9.5px] font-bold">
                      <div className="border-t border-[#333333] pt-1">FIRMA VENDEDOR</div>
                      <div className="border-t border-[#333333] pt-1">FIRMA CLIENTE</div>
                    </div>
                  </div>
                </div>

                {/* Thick Right Charcoal Vertical Strip (#333333) */}
                <div className="w-[26px] shrink-0 bg-[#333333] my-2 mr-1.5" />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
