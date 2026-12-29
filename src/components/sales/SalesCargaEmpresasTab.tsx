import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMOrder,
  SalesBatchRecord,
  SalesCompanyType,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesModuleAppearanceConfig,
  SalesPendingAfipInvoice,
  SyncablePriceColumnKey,
  UserSession,
} from '../../types';
import {
  saveCRMOrder,
  saveSalesBatch,
  saveSalesCuentaCorrienteBulk,
  saveSalesPendingAfipInvoices,
  subscribeToCRMOrders,
  subscribeToSalesPendingAfipInvoices,
} from '../../services/firebase';
import { generateSalesInvoicePdfDataUrl } from '../../utils/pdfGenerators';
import {
  normalizeAfipComprobanteKey,
  removeLoadedAfipInvoiceFromPending,
} from '../../utils/afipPendingInvoices';
import { normalizeCompanyKey, normalizeCuitDigits } from '../../utils/companyDirectorySync';
import { SalesAfipPendingModal } from './SalesAfipPendingModal';
import {
  countCustomSyncPriceSectors,
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncPriceColumnMeta,
  resolveEmpresaInvoiceUnitPriceSinIva,
  resolveSyncPriceColumnFromSource,
  SyncPriceColumnSource,
} from '../../utils/pricingSyncColumn';
import {
  classifySalesPaymentBucket,
  formatARS,
  UnifiedProductDictionary,
  SALES_COMPANY_TYPES,
  SALES_IVA_CONDITIONS,
  normalizeSalesLocal,
  getTodayIsoLocal,
  toSalesDisplayDate,
  formatSalesMesAnio,
  formatSalesMesAnioPago,
  formatSalesDia,
} from '../../utils/salesHelpers';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Link2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface SalesCargaEmpresasTabProps {
  branchNames: string[];
  productDict: UnifiedProductDictionary;
  syncPriceColumn?: SyncPriceColumnSource;
  userSession: UserSession;
  appearanceConfig?: SalesModuleAppearanceConfig;
  allRows?: SalesGeneralRow[];
}

interface InvoiceLineDraft {
  id: string;
  codigo: string;
  descripcion: string;
  cantidad: string;
  precioSinIva: string;
  medioPago: string;
  priceAutoSynced?: boolean;
  matchedPrecioLista?: number;
  matchedSector?: string;
}

const createEmptyLine = (): InvoiceLineDraft => ({
  id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  codigo: '',
  descripcion: '',
  cantidad: '1',
  precioSinIva: '',
  medioPago: 'Cuenta Corriente',
  priceAutoSynced: false,
});

const PAYMENT_OPTIONS = [
  'Cuenta Corriente',
  'Efectivo',
  'Débito',
  'Crédito',
  'Mercado Pago',
  'Transferencia',
  'MODO',
  'Cheque',
];

export const SalesCargaEmpresasTab: React.FC<SalesCargaEmpresasTabProps> = ({
  branchNames,
  productDict,
  syncPriceColumn = DEFAULT_SYNC_PRICE_COLUMN,
  userSession,
  appearanceConfig,
  allRows = [],
}) => {
  const syncSourceDisplayLabel = useMemo(() => {
    if (
      syncPriceColumn &&
      typeof syncPriceColumn === 'object' &&
      countCustomSyncPriceSectors(syncPriceColumn) > 0
    ) {
      return 'según cada lista';
    }
    return getSyncPriceColumnMeta(resolveSyncPriceColumnFromSource(syncPriceColumn)).label;
  }, [syncPriceColumn]);
  const { collaborators, employees, activeOperator } = useIndividualCollaborators();
  const { clients: directoryClients } = useUnifiedDirectory();

  const localOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchNames.forEach((b) => set.add(normalizeSalesLocal(b)));
    return Array.from(set);
  }, [branchNames]);

  const [fechaIso, setFechaIso] = useState<string>(getTodayIsoLocal());
  const [local, setLocal] = useState<string>('');
  const [comprobante, setComprobante] = useState<string>('');
  const [razonSocial, setRazonSocial] = useState<string>('');
  const [vendedor, setVendedor] = useState<string>('');
  const [cuit, setCuit] = useState<string>('');
  const [tipoEmpresa, setTipoEmpresa] = useState<SalesCompanyType>('');
  const [condicionIva, setCondicionIva] = useState<string>('');
  const [lines, setLines] = useState<InvoiceLineDraft[]>(() => [
    createEmptyLine(),
    createEmptyLine(),
    createEmptyLine(),
  ]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successModal, setSuccessModal] = useState<string | null>(null);

  // Sincronización directa con Ficha de Gestión (CRM)
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [syncToCrmFicha, setSyncToCrmFicha] = useState<boolean>(false);
  const [selectedCrmOrderId, setSelectedCrmOrderId] = useState<string>('');
  const [invoicePdfUrl, setInvoicePdfUrl] = useState<string | undefined>(undefined);
  const [invoicePdfName, setInvoicePdfName] = useState<string | undefined>(undefined);

  // Listado compartido de Facturas Pendientes (AFIP / ARCA)
  const [afipInvoices, setAfipInvoices] = useState<SalesPendingAfipInvoice[]>([]);
  const [selectedAfipInvoiceId, setSelectedAfipInvoiceId] = useState<string>('');
  const [showAfipModal, setShowAfipModal] = useState<boolean>(false);

  useEffect(() => {
    const unsub = subscribeToCRMOrders((list) => setCrmOrders(list));
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToSalesPendingAfipInvoices((list) => setAfipInvoices(list));
    return () => unsub();
  }, []);

  const loadedComprobanteKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of allRows) {
      const k = normalizeAfipComprobanteKey(r.comprobante);
      if (k) set.add(k);
    }
    return set;
  }, [allRows]);

  const pendingAfipOptions = useMemo(() => {
    return afipInvoices.filter((inv) => {
      if (inv.status !== 'pendiente') return false;
      const k = normalizeAfipComprobanteKey(inv.comprobante);
      if (k && loadedComprobanteKeys.has(k)) return false;
      return true;
    });
  }, [afipInvoices, loadedComprobanteKeys]);

  const selectedAfipInvoice = useMemo(
    () => afipInvoices.find((inv) => inv.id === selectedAfipInvoiceId) || null,
    [afipInvoices, selectedAfipInvoiceId]
  );

  const handleSelectPendingAfipInvoice = (invoiceId: string) => {
    setSelectedAfipInvoiceId(invoiceId);
    if (!invoiceId) return;
    const inv = afipInvoices.find((x) => x.id === invoiceId);
    if (!inv) return;

    setFechaIso(inv.fechaIso);
    setComprobante(inv.comprobante);
    setRazonSocial(inv.razonSocial);
    setCuit(inv.cuitFormatted || inv.cuitRaw);
    setCondicionIva(inv.suggestedCondicionIva || '21%');
    setErrorMsg(null);

    // Detectar automáticamente si es empresa histórica (ya facturada previamente en Base General)
    const invCuitDigits = normalizeCuitDigits(inv.cuitRaw || inv.cuitFormatted);
    const invCompanyKey = normalizeCompanyKey(inv.razonSocial);
    const alreadyInvoicedBefore = allRows.some((r) => {
      if (r.tipoCliente !== 'Empresa') return false;
      const rCuit = normalizeCuitDigits(r.cuit);
      if (invCuitDigits.length >= 8 && rCuit === invCuitDigits) return true;
      const rKey = normalizeCompanyKey(r.cliente);
      return Boolean(invCompanyKey && rKey && rKey === invCompanyKey);
    });
    setTipoEmpresa(alreadyInvoicedBefore ? 'EMPRESA HISTÓRICA' : 'EMPRESA NUEVA');
  };

  const activeCompanyOrders = useMemo(() => {
    const normCompany = razonSocial.trim().toLowerCase();
    const list = crmOrders.filter(
      (o) => !o.deletedFromCRM && !o.archivedToHistory && o.clientType !== 'consumidor_final'
    );
    return list.sort((a, b) => {
      const aMatch =
        normCompany.length >= 2 &&
        (a.clientName || '').toLowerCase().includes(normCompany)
          ? 1
          : 0;
      const bMatch =
        normCompany.length >= 2 &&
        (b.clientName || '').toLowerCase().includes(normCompany)
          ? 1
          : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || '');
    });
  }, [crmOrders, razonSocial]);

  const matchingCrmOrdersCount = useMemo(() => {
    const normCompany = razonSocial.trim().toLowerCase();
    if (normCompany.length < 2) return 0;
    return activeCompanyOrders.filter((o) =>
      (o.clientName || '').toLowerCase().includes(normCompany)
    ).length;
  }, [activeCompanyOrders, razonSocial]);

  useEffect(() => {
    const normCompany = razonSocial.trim().toLowerCase();
    if (normCompany.length < 2) return;
    const match = activeCompanyOrders.find((o) =>
      (o.clientName || '').toLowerCase().includes(normCompany)
    );
    if (match && !selectedCrmOrderId) {
      setSelectedCrmOrderId(match.id);
    }
  }, [razonSocial, activeCompanyOrders, selectedCrmOrderId]);

  const handleUploadInvoicePdf = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('⚠️ Seleccioná un archivo en formato PDF para adjuntar a la ficha.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('⚠️ El PDF de factura no puede superar los 10MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInvoicePdfUrl(reader.result as string);
      setInvoicePdfName(file.name);
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const ivaMultiplier = useMemo(() => {
    const found = SALES_IVA_CONDITIONS.find((c) => c.value === condicionIva);
    return found ? found.multiplier : 1;
  }, [condicionIva]);

  // Divisor efectivo para sugerir precio sin IVA desde Precio Lista (si todavía no eligieron IVA, asume 21%)
  const effectiveSyncIvaDivisor = condicionIva ? ivaMultiplier : 1.21;

  // Mantiene sincronizadas en vivo las filas con Precio Lista al cambiar condición IVA o actualizar Lista de Precios
  useEffect(() => {
    setLines((prev) => {
      let changed = false;
      const nextLines = prev.map((ln) => {
        if (!ln.priceAutoSynced) return ln;
        const codeKey = ln.codigo.trim().toUpperCase();
        if (!codeKey) return ln;
        const priceItem = productDict.priceItemByCode.get(codeKey);
        if (!priceItem) return ln;
        const resolved = resolveEmpresaInvoiceUnitPriceSinIva(
          priceItem,
          syncPriceColumn,
          effectiveSyncIvaDivisor
        );
        const nextPriceStr = resolved.precioSinIva > 0 ? String(resolved.precioSinIva) : ln.precioSinIva;
        if (
          nextPriceStr !== ln.precioSinIva ||
          resolved.precioLista !== ln.matchedPrecioLista ||
          priceItem.sector !== ln.matchedSector
        ) {
          changed = true;
          return {
            ...ln,
            precioSinIva: nextPriceStr,
            matchedPrecioLista: resolved.precioLista,
            matchedSector: priceItem.sector,
          };
        }
        return ln;
      });
      return changed ? nextLines : prev;
    });
  }, [effectiveSyncIvaDivisor, productDict, syncPriceColumn]);

  const totals = useMemo(() => {
    const mult = condicionIva ? ivaMultiplier : 1;
    let subtotal = 0;
    let totalConIva = 0;
    lines.forEach((ln) => {
      const qty = parseFloat(ln.cantidad) || 0;
      const net = parseFloat(ln.precioSinIva) || 0;
      const unitWithIva = Math.round(net * mult * 100) / 100;
      subtotal += Math.round(qty * net * 100) / 100;
      totalConIva += Math.round(qty * unitWithIva * 100) / 100;
    });
    subtotal = Math.round(subtotal * 100) / 100;
    totalConIva = Math.round(totalConIva * 100) / 100;
    const ivaAmount = Math.round((totalConIva - subtotal) * 100) / 100;
    return { subtotal, ivaAmount, totalConIva };
  }, [lines, condicionIva, ivaMultiplier]);

  const updateLine = (id: string, patch: Partial<InvoiceLineDraft>) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.id !== id) return ln;
        const next: InvoiceLineDraft = { ...ln, ...patch };
        if (patch.precioSinIva !== undefined) {
          next.priceAutoSynced = false;
        }
        if (patch.codigo !== undefined) {
          const prevCodeKey = ln.codigo.trim().toUpperCase();
          const nextCodeKey = patch.codigo.trim().toUpperCase();
          const priceItem = productDict.priceItemByCode.get(nextCodeKey);
          const hit = productDict.byCode.get(nextCodeKey);
          if (priceItem) {
            if (priceItem.name) next.descripcion = priceItem.name;
            const resolved = resolveEmpresaInvoiceUnitPriceSinIva(
              priceItem,
              syncPriceColumn,
              effectiveSyncIvaDivisor
            );
            next.matchedPrecioLista = resolved.precioLista;
            next.matchedSector = priceItem.sector;
            if (resolved.precioSinIva > 0 && (!ln.precioSinIva || ln.priceAutoSynced || nextCodeKey !== prevCodeKey)) {
              next.precioSinIva = String(resolved.precioSinIva);
              next.priceAutoSynced = true;
            }
          } else if (hit) {
            if (hit.name) next.descripcion = hit.name;
            next.matchedPrecioLista = hit.price;
            next.matchedSector = hit.priceListSector || hit.sector;
            if (hit.price && (!ln.precioSinIva || ln.priceAutoSynced || nextCodeKey !== prevCodeKey)) {
              next.precioSinIva = String(Math.round((hit.price / effectiveSyncIvaDivisor) * 100) / 100);
              next.priceAutoSynced = true;
            }
          } else {
            next.matchedPrecioLista = undefined;
            next.matchedSector = undefined;
            next.priceAutoSynced = false;
          }
        }
        return next;
      })
    );
  };

  const handleInsertAdel50 = (negative = false) => {
    setLines((prev) => [
      ...prev.filter((l) => l.codigo || l.descripcion || l.precioSinIva),
      {
        id: `adel-${Date.now()}`,
        codigo: 'ADEL50%',
        descripcion: 'Adelanto 50%',
        cantidad: '1',
        precioSinIva: negative ? '-' : '',
        medioPago: 'Cuenta Corriente',
      },
    ]);
  };

  const handleRegistrarFactura = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!condicionIva) {
      setErrorMsg(
        '⚠️ ERROR: Tenés que elegir una condición de IVA (IVA Exento, 21% o 10,5%) antes de guardar.'
      );
      return;
    }
    if (!fechaIso || !local || !comprobante.trim()) {
      setErrorMsg('⚠️ Faltan datos obligatorios en la cabecera (Fecha, Local y Comprobante).');
      return;
    }

    const batchId = `emp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const localNorm = normalizeSalesLocal(local);
    const clienteFinal = razonSocial.trim() || 'Empresa';
    const vendedorFinal = vendedor.trim() || 'General';
    const cuitFinal = cuit.trim() || '-';

    const rowsToInject: SalesGeneralRow[] = [];
    let totalFactura = 0;
    let totalCC = 0;
    let sumEf = 0;
    let sumDb = 0;
    let sumCr = 0;
    let sumMp = 0;
    let sumMd = 0;
    let sumCh = 0;

    lines.forEach((ln, idx) => {
      const cod = ln.codigo.trim();
      const dictHit = productDict.byCode.get(cod.toUpperCase());
      const desc = dictHit?.name || ln.descripcion.trim();
      const cant = parseFloat(ln.cantidad) || 0;
      const precioSinIva = parseFloat(ln.precioSinIva) || 0;
      const precio = Math.round(precioSinIva * ivaMultiplier * 100) / 100;

      if (!cod && !desc && cant === 0) return;

      const subtotalFila = Math.round(cant * precio * 100) / 100;
      totalFactura += subtotalFila;

      const bucket = classifySalesPaymentBucket(ln.medioPago || 'Cuenta Corriente') || 'cuentaCorriente';
      let ef = 0,
        db = 0,
        cr = 0,
        mp = 0,
        md = 0,
        cc = 0,
        ch = 0;

      if (bucket === 'efectivo') {
        ef = subtotalFila;
        sumEf += ef;
      } else if (bucket === 'debito') {
        db = subtotalFila;
        sumDb += db;
      } else if (bucket === 'cheque') {
        ch = subtotalFila;
        sumCh += ch;
      } else if (bucket === 'mercadoPago') {
        mp = subtotalFila;
        sumMp += mp;
      } else if (bucket === 'modo') {
        md = subtotalFila;
        sumMd += md;
      } else if (bucket === 'credito') {
        cr = subtotalFila;
        sumCr += cr;
      } else {
        cc = subtotalFila;
        totalCC += cc;
      }

      const paymentDateIso = cc > 0 ? '' : fechaIso;

      rowsToInject.push({
        id: `${batchId}-r-${idx}`,
        batchId,
        dateIso: fechaIso,
        fecha: toSalesDisplayDate(fechaIso),
        local: localNorm,
        vendedor: vendedorFinal,
        factura: comprobante.trim(),
        tipoCliente: 'Empresa',
        cliente: clienteFinal,
        codigo: cod,
        detalle: desc,
        cantidad: cant,
        precioUnitario: precio,
        efectivo: ef,
        debito: db,
        credito: cr,
        mercadoPago: mp,
        modo: md,
        cuentaCorriente: cc,
        cheque: ch,
        tipoEmpresa,
        paymentDateIso,
        fechaPago: paymentDateIso ? toSalesDisplayDate(paymentDateIso) : '',
        mesAnioPago: paymentDateIso ? formatSalesMesAnioPago(paymentDateIso) : '',
        mesAnio: formatSalesMesAnio(fechaIso),
        dia: formatSalesDia(fechaIso),
        total: subtotalFila,
        hora: '',
        horaGraf: '',
      });
    });

    if (rowsToInject.length === 0) {
      setErrorMsg('⚠️ No cargaste ningún artículo válido en la tabla.');
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para registrar esta factura de empresa.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsSaving(true);
    try {
      const batch: SalesBatchRecord = {
        id: batchId,
        source: 'empresas',
        branch: localNorm,
        dateIso: fechaIso,
        comprobante: comprobante.trim(),
        rows: rowsToInject,
        createdBy: actorName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const res = await saveSalesBatch(batch);
      if (!res.success) {
        setErrorMsg(`Error guardando factura: ${res.error || 'Error desconocido'}`);
        return;
      }

      const selectedCrmOrder =
        syncToCrmFicha && selectedCrmOrderId
          ? activeCompanyOrders.find((o) => o.id === selectedCrmOrderId) || null
          : null;

      if (totalCC > 0) {
        const ccRec: SalesCuentaCorrienteRecord = {
          id: `cc-${batchId}`,
          cuit: cuitFinal,
          cliente: clienteFinal,
          fechaFactura: toSalesDisplayDate(fechaIso),
          fechaFacturaIso: fechaIso,
          comprobante: comprobante.trim(),
          origen: 'Empresa',
          montoDeuda: Math.round(totalCC * 100) / 100,
          linkedCrmOrderId: selectedCrmOrder?.id,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await saveSalesCuentaCorrienteBulk([ccRec]);
      }

      let crmSyncNotice = '';
      if (selectedCrmOrder) {
        const finalPdfUrl =
          invoicePdfUrl ||
          generateSalesInvoicePdfDataUrl({
            comprobante: comprobante.trim(),
            dateIso: fechaIso,
            local: localNorm,
            vendedor: vendedorFinal,
            razonSocial: clienteFinal,
            cuit: cuitFinal,
            tipoEmpresa: tipoEmpresa || 'Empresa',
            items: rowsToInject.map((r) => ({
              codigo: r.codigo,
              detalle: r.detalle,
              cantidad: r.cantidad,
              precioUnitario: r.precioUnitario,
            })),
            total: Math.round(totalFactura * 100) / 100,
            payments: {
              efectivo: sumEf,
              debito: sumDb,
              credito: sumCr,
              mercadoPago: sumMp,
              modo: sumMd,
              cheque: sumCh,
              cuentaCorriente: totalCC,
            },
          });
        const finalPdfName =
          invoicePdfName ||
          `Factura_${comprobante.trim().replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

        const immediatePaid = Math.max(0, Math.round((totalFactura - totalCC) * 100) / 100);
        const existingLinked = Array.isArray(selectedCrmOrder.linkedSalesInvoices)
          ? selectedCrmOrder.linkedSalesInvoices
          : [];
        const newLinkedEntry = {
          comprobante: comprobante.trim(),
          fecha: toSalesDisplayDate(fechaIso),
          montoTotal: Math.round(totalFactura * 100) / 100,
          montoPagado: immediatePaid,
          pdfUrl: finalPdfUrl,
          pdfName: finalPdfName,
          syncedAt: new Date().toISOString(),
        };
        const nextLinked = [
          newLinkedEntry,
          ...existingLinked.filter(
            (x) => String(x.comprobante || '').trim().toUpperCase() !== comprobante.trim().toUpperCase()
          ),
        ];
        const nextTotalInvoiced = Math.round(
          ((Number(selectedCrmOrder.totalInvoiced) || 0) + totalFactura) * 100
        ) / 100;
        const refTotalForBilling = Number(selectedCrmOrder.totalEstimated) || nextTotalInvoiced;
        const nextBillingStatus: 'facturado_parcial' | 'facturado_total' =
          nextTotalInvoiced >= refTotalForBilling ? 'facturado_total' : 'facturado_parcial';

        const nextAmountPaid = Math.round(
          ((Number(selectedCrmOrder.amountPaid) || 0) + immediatePaid) * 100
        ) / 100;
        const refTotalForPayment = Math.max(nextTotalInvoiced, Number(selectedCrmOrder.totalEstimated) || 0);
        let nextPaymentStatus: 'pendiente' | 'parcial' | 'total' =
          selectedCrmOrder.paymentStatus || 'pendiente';
        if (nextAmountPaid > 0) {
          nextPaymentStatus =
            refTotalForPayment > 0 && nextAmountPaid >= refTotalForPayment ? 'total' : 'parcial';
        }

        const updatedOrder: CRMOrder = {
          ...selectedCrmOrder,
          totalInvoiced: nextTotalInvoiced,
          billingStatus: nextBillingStatus,
          invoicePdfUrl: finalPdfUrl,
          invoicePdfName: finalPdfName,
          invoicePdfUploadedAt: new Date().toISOString(),
          invoicePdfUploadedBy: actorName,
          amountPaid: nextAmountPaid,
          paymentStatus: nextPaymentStatus,
          paidAt: immediatePaid > 0 ? new Date().toISOString() : selectedCrmOrder.paidAt,
          paymentMethod:
            immediatePaid > 0
              ? sumEf > 0
                ? 'Efectivo'
                : sumCh > 0
                ? 'Cheque'
                : sumMp > 0
                ? 'Mercado Pago'
                : 'Transferencia / Tarjeta'
              : selectedCrmOrder.paymentMethod,
          linkedSalesInvoices: nextLinked,
          updatedAt: new Date().toISOString(),
        };

        await saveCRMOrder(updatedOrder);
        crmSyncNotice = `\n\n🔗 Factura subida directamente a la ficha de Gestión ${
          selectedCrmOrder.trackingCode || selectedCrmOrder.orderNumber || selectedCrmOrder.id
        } (${selectedCrmOrder.clientName}).${
          immediatePaid > 0 ? ` Pago registrado: ${formatARS(immediatePaid)}.` : ''
        }`;
      }

      // Si la factura cargada estaba en la pre-carga AFIP/ARCA, sacarla inmediatamente de la pre-carga
      const { remaining: remainingAfip, removedCount } = removeLoadedAfipInvoiceFromPending(
        afipInvoices,
        {
          selectedId: selectedAfipInvoiceId,
          comprobanteOrNumber: comprobante,
          mode: 'emitidos',
        }
      );
      if (removedCount > 0) {
        setAfipInvoices(remainingAfip);
        await saveSalesPendingAfipInvoices(remainingAfip);
      }

      setSuccessModal(
        `✅ Factura ${comprobante.trim()} cargada con éxito.\n\nTotal con IVA: ${formatARS(totalFactura)}` +
          (totalCC > 0
            ? `\n\n📒 Se registró en Cuenta Corriente por ${formatARS(totalCC)}.`
            : '') +
          crmSyncNotice
      );

      // Limpiar cabecera y filas igual que el script
      setSelectedAfipInvoiceId('');
      setLocal('');
      setComprobante('');
      setRazonSocial('');
      setVendedor('');
      setCuit('');
      setTipoEmpresa('');
      setCondicionIva('');
      setLines([createEmptyLine(), createEmptyLine(), createEmptyLine()]);
      setSyncToCrmFicha(false);
      setSelectedCrmOrderId('');
      setInvoicePdfUrl(undefined);
      setInvoicePdfName(undefined);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleRegistrarFactura} className="space-y-4">
      {/* Barra superior: Desplegable de Facturas Pendientes AFIP / ARCA */}
      <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 bg-[#18231C] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#FDB813] shrink-0" />
            <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
              Facturas Pendientes (AFIP / ARCA)
            </span>
            <span className="px-2 py-0.5 bg-white/10 text-white text-[10px] font-mono font-bold rounded-xs">
              {pendingAfipOptions.length} pendiente{pendingAfipOptions.length === 1 ? '' : 's'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAfipModal(true)}
            className="px-3 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Subir Excel / Pegar ARCA</span>
          </button>
        </div>

        <div className="p-3.5 bg-[#FAF8F5] space-y-2.5">
          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <label
              htmlFor="sales-afip-pending-select"
              className="text-[11px] font-black uppercase text-[#18231C] whitespace-nowrap"
            >
              Seleccionar factura a cargar:
            </label>
            <select
              id="sales-afip-pending-select"
              aria-label="Seleccionar factura pendiente AFIP / ARCA"
              value={selectedAfipInvoiceId}
              onChange={(e) => handleSelectPendingAfipInvoice(e.target.value)}
              className="flex-1 px-3 py-2 bg-white border border-[#18231C]/40 rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer focus:border-[#18231C]"
            >
              <option value="">
                {pendingAfipOptions.length > 0
                  ? `— Elegir entre ${pendingAfipOptions.length} comprobante(s) pendiente(s) para autocompletar —`
                  : '— Sin comprobantes pendientes cargados (usá "Subir Excel / Pegar ARCA") —'}
              </option>
              {pendingAfipOptions.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.fechaDisplay} · {inv.comprobante}
                  {inv.isCreditNote ? ' [NOTA DE CRÉDITO]' : ''} · {inv.razonSocial} · Total{' '}
                  {formatARS(inv.impTotal)}
                </option>
              ))}
            </select>
            {selectedAfipInvoice && (
              <button
                type="button"
                onClick={() => setSelectedAfipInvoiceId('')}
                className="px-2.5 py-2 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#5C534A] text-[11px] font-bold rounded-xs cursor-pointer whitespace-nowrap"
              >
                Quitar selección
              </button>
            )}
          </div>

          {selectedAfipInvoice && (() => {
            const diff = Math.round((totals.totalConIva - selectedAfipInvoice.impTotal) * 100) / 100;
            const isExactMatch = Math.abs(diff) <= 1;
            return (
              <div className="p-2.5 bg-white border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#18231C]">
                  <span>
                    <strong className="uppercase text-[10px] text-[#6F6860] mr-1">Neto AFIP:</strong>
                    <span className="font-mono font-bold tabular-nums">
                      {formatARS(selectedAfipInvoice.netoGravadoTotal)}
                    </span>
                  </span>
                  <span>
                    <strong className="uppercase text-[10px] text-[#6F6860] mr-1">IVA AFIP:</strong>
                    <span className="font-mono font-bold tabular-nums">
                      {formatARS(selectedAfipInvoice.totalIva)}
                    </span>
                  </span>
                  <span>
                    <strong className="uppercase text-[10px] text-[#6F6860] mr-1">Total AFIP:</strong>
                    <span className="font-mono font-black tabular-nums text-[#18231C]">
                      {formatARS(selectedAfipInvoice.impTotal)}
                    </span>
                  </span>
                  {selectedAfipInvoice.cae && (
                    <span className="text-[10px] font-mono text-[#6F6860]">
                      CAE: {selectedAfipInvoice.cae}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {selectedAfipInvoice.isCreditNote && (
                    <span className="px-2 py-0.5 bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[10px] rounded-xs">
                      Nota de Crédito AFIP
                    </span>
                  )}
                  {isExactMatch ? (
                    <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-300 text-emerald-800 font-black text-[10px] rounded-xs">
                      ✓ Coincide con Total AFIP
                    </span>
                  ) : diff < 0 ? (
                    <span className="px-2 py-0.5 bg-amber-50 border border-amber-300 text-amber-900 font-bold text-[10px] rounded-xs tabular-nums">
                      Faltan cargar {formatARS(Math.abs(diff))} en artículos
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 bg-red-50 border border-red-300 text-red-800 font-bold text-[10px] rounded-xs tabular-nums">
                      Excede Total AFIP en {formatARS(diff)}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Cabecera + Totales (izq + centro, estilo planilla Carga_Empresas) */}
        <div className="xl:col-span-2 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Cabecera izquierda */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  FECHA *
                </label>
                <input
                  type="date"
                  value={fechaIso}
                  onChange={(e) => setFechaIso(e.target.value)}
                  className="col-span-2 px-3 py-1.5 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
                />
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  LOCAL *
                </label>
                <select
                  value={local}
                  onChange={(e) => setLocal(e.target.value)}
                  className="col-span-2 px-3 py-1.5 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none cursor-pointer"
                >
                  <option value="">Seleccionar sucursal...</option>
                  {localOptions.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  COMPROBANTE *
                </label>
                <input
                  type="text"
                  value={comprobante}
                  onChange={(e) => setComprobante(e.target.value)}
                  placeholder="FA 0001-00000123 o R 00000-00000000"
                  className="col-span-2 px-3 py-1.5 text-xs font-mono font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
                />
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  RAZÓN SOCIAL
                </label>
                <input
                  type="text"
                  list="sales-empresas-clients"
                  value={razonSocial}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRazonSocial(val);
                    const matched = directoryClients.find(
                      (c) =>
                        (c.companyOrOrg || c.name).toLowerCase() === val.trim().toLowerCase() ||
                        c.name.toLowerCase() === val.trim().toLowerCase()
                    );
                    if (matched?.cuitOrDni && !cuit.trim()) {
                      setCuit(matched.cuitOrDni);
                    }
                  }}
                  placeholder="Nombre de la empresa / cliente"
                  className="col-span-2 px-3 py-1.5 text-xs font-semibold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
                />
                <datalist id="sales-empresas-clients">
                  {directoryClients.map((c) => (
                    <option key={c.uid} value={c.companyOrOrg || c.name}>
                      {c.cuitOrDni ? `CUIT ${c.cuitOrDni}` : c.subCategory || 'Cliente'}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  VENDEDOR
                </label>
                <input
                  type="text"
                  list="sales-empresas-collaborators"
                  value={vendedor}
                  onChange={(e) => setVendedor(e.target.value)}
                  placeholder="Nombre del colaborador"
                  className="col-span-2 px-3 py-1.5 text-xs font-semibold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
                />
                <datalist id="sales-empresas-collaborators">
                  {collaborators.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  CUIT
                </label>
                <input
                  type="text"
                  value={cuit}
                  onChange={(e) => setCuit(e.target.value)}
                  placeholder="30-00000000-0"
                  className="col-span-2 px-3 py-1.5 text-xs font-mono border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
                />
              </div>

              <div className="grid grid-cols-3 items-center gap-2">
                <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
                  TIPO
                </label>
                <select
                  value={tipoEmpresa}
                  onChange={(e) => setTipoEmpresa(e.target.value as SalesCompanyType)}
                  className="col-span-2 px-3 py-1.5 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none cursor-pointer"
                >
                  <option value="">Seleccionar tipo...</option>
                  {SALES_COMPANY_TYPES.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Cuadro Totales + Condición IVA + Botón Registrar */}
            <div className="flex flex-col justify-between space-y-3">
              <div className="border-2 border-[#18231C] rounded-xs overflow-hidden">
                <div className="grid grid-cols-2 border-b border-[#DCD4C9]">
                  <span className="bg-[#FDB813]/45 px-3 py-2 text-[11px] font-black uppercase text-[#18231C]">
                    SUBTOTAL (SIN IVA)
                  </span>
                  <span className="px-3 py-2 text-xs font-bold text-right bg-amber-50/40 tabular-nums">
                    {formatARS(totals.subtotal)}
                  </span>
                </div>
                <div className="grid grid-cols-2 border-b border-[#DCD4C9]">
                  <span className="bg-[#FDB813]/45 px-3 py-2 text-[11px] font-black uppercase text-[#18231C]">
                    IVA
                  </span>
                  <span className="px-3 py-2 text-xs font-bold text-right bg-amber-50/40 tabular-nums">
                    {formatARS(totals.ivaAmount)}
                  </span>
                </div>
                <div className="grid grid-cols-2 border-b border-[#18231C] bg-[#FAF8F5]">
                  <span className="bg-[#FDB813]/65 px-3 py-2.5 text-xs font-black uppercase text-[#18231C]">
                    TOTAL
                  </span>
                  <span className="px-3 py-2.5 text-sm font-black text-right text-[#18231C] tabular-nums">
                    {formatARS(totals.totalConIva)}
                  </span>
                </div>
                <div className="grid grid-cols-2 items-center">
                  <label className="bg-[#FDB813]/45 px-3 py-2.5 text-[11px] font-black uppercase text-[#18231C]">
                    CONDICIÓN IVA *
                  </label>
                  <select
                    value={condicionIva}
                    onChange={(e) => setCondicionIva(e.target.value)}
                    className={`px-3 py-2.5 text-xs font-black outline-none cursor-pointer ${
                      !condicionIva ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-[#18231C]'
                    }`}
                  >
                    <option value="">Elegir IVA...</option>
                    {SALES_IVA_CONDITIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {errorMsg && (
                <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-[11px] font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSaving}
                style={{
                  backgroundColor: appearanceConfig?.sendButtonBg || '#FDB813',
                  color: appearanceConfig?.sendButtonText || '#18231C',
                }}
                className="w-full py-3.5 px-5 hover:brightness-105 border-2 border-[#18231C] font-black text-xs uppercase tracking-widest rounded-xs shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSaving ? 'REGISTRANDO...' : appearanceConfig?.registerInvoiceLabel || 'REGISTRAR FACTURA'}</span>
              </button>
            </div>
          </div>

          {/* Sincronización directa con Ficha de Gestión (CRM) */}
          <div className="pt-3 border-t border-[#ECE5DC] space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncToCrmFicha}
                  onChange={(e) => setSyncToCrmFicha(e.target.checked)}
                  className="w-4 h-4 accent-[#18231C] cursor-pointer"
                />
                <span className="text-xs font-black uppercase text-[#18231C] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Subir factura directamente a Ficha de Gestión</span>
                </span>
              </label>
              {matchingCrmOrdersCount > 0 && !syncToCrmFicha && (
                <button
                  type="button"
                  onClick={() => setSyncToCrmFicha(true)}
                  className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xs text-[10px] font-bold cursor-pointer"
                >
                  {matchingCrmOrdersCount} ficha(s) de esta empresa encontrada(s) · Activar
                </button>
              )}
            </div>

            {syncToCrmFicha && (
              <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xs grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-emerald-950 mb-1">
                    Ficha de Gestión destino *
                  </label>
                  <select
                    value={selectedCrmOrderId}
                    onChange={(e) => setSelectedCrmOrderId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-bold border border-emerald-300 rounded-xs bg-white text-[#18231C] outline-none cursor-pointer"
                  >
                    <option value="">Seleccionar ficha de seguimiento...</option>
                    {activeCompanyOrders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        {(ord.trackingCode || ord.orderNumber || `#${ord.id.slice(-5)}`)} — {ord.clientName} ({ord.branch || 'Mza'})
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-emerald-900/80 mt-1">
                    Actualiza el monto facturado, adjunta el PDF y sincroniza el cobro con el fondo verde de la tarjeta.
                  </p>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-emerald-950 mb-1">
                    PDF de Factura (opcional)
                  </label>
                  {invoicePdfUrl ? (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-emerald-300 rounded-xs">
                      <span className="text-[11px] font-mono font-bold text-emerald-950 truncate">
                        {invoicePdfName || 'Factura.pdf'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setInvoicePdfUrl(undefined);
                          setInvoicePdfName(undefined);
                        }}
                        className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                        title="Quitar PDF"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <label className="w-full px-3 py-1.5 bg-white hover:bg-emerald-50 border border-dashed border-emerald-400 rounded-xs text-[11px] font-bold text-emerald-950 flex items-center justify-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Adjuntar PDF (o se genera automático)</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        onChange={handleUploadInvoicePdf}
                      />
                    </label>
                  )}
                  <p className="text-[10px] text-emerald-900/80 mt-1">
                    Si no adjuntás un archivo, se genera automáticamente un PDF oficial con el detalle cargado.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Ayudas Operativas exactas de la Foto 2 */}
        <div className="space-y-3">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 space-y-2.5">
            <h4 className="font-black text-xs uppercase text-[#18231C] bg-[#FDB813]/45 px-2.5 py-1.5 border border-[#18231C]/30 rounded-xs flex items-center gap-1.5">
              <HelpCircle className="w-4 h-4" />
              <span>Caso Factura del 50%</span>
            </h4>
            <div className="text-[11px] text-[#5C534A] space-y-1.5 leading-snug">
              <p>
                <strong>1° Cargar la 1er factura así:</strong> Código{' '}
                <code className="bg-neutral-100 px-1 font-bold">ADEL50%</code>, Descripción{' '}
                <strong>Adelanto 50%</strong>, Cantidad <strong>1</strong>, monto sin IVA y medio{' '}
                <strong>Cuenta Corriente</strong>.
              </p>
              <p>
                <strong>2° Al facturar la entrega (50% restante):</strong> Cargá los artículos reales con su
                precio sin IVA y al final agregá <code className="bg-neutral-100 px-1 font-bold">ADEL50%</code>{' '}
                con el monto del adelanto sin IVA <strong>en negativo</strong>.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleInsertAdel50(false)}
                className="flex-1 py-1.5 px-2 text-[10px] font-bold bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
              >
                + ADEL50% (1er Factura)
              </button>
              <button
                type="button"
                onClick={() => handleInsertAdel50(true)}
                className="flex-1 py-1.5 px-2 text-[10px] font-bold bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
              >
                + ADEL50% Negativo
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 space-y-2">
            <h4 className="font-black text-xs uppercase text-[#18231C] bg-[#FDB813]/45 px-2.5 py-1.5 border border-[#18231C]/30 rounded-xs flex items-center gap-1.5">
              <FileText className="w-4 h-4" />
              <span>Caso Remito sin Factura</span>
            </h4>
            <p className="text-[11px] text-[#5C534A] leading-snug">
              Cargá todo igual, excepto el N° de Comprobante con el formato:{' '}
              <code className="bg-neutral-100 px-1.5 py-0.5 font-bold text-[#18231C]">R 00000-00000000</code>{' '}
              según el remito emitido en Dragonfish.
            </p>
            {!comprobante.startsWith('R ') && (
              <button
                type="button"
                onClick={() => setComprobante('R 00000-')}
                className="py-1 px-2.5 text-[10px] font-bold bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
              >
                Prefijo R 00000-...
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabla de Artículos */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        <div className="p-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Building2 className="w-4 h-4 text-[#B9522F]" />
            <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">
              Artículos de la Factura (Sincronizado en vivo con Lista de Precios · Precio Lista: {syncSourceDisplayLabel})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
            className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Agregar Fila</span>
          </button>
        </div>

        <datalist id="sales-product-codes-datalist">
          {productDict.list.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
              {item.priceListSector ? ` · ${item.priceListSector}` : ''}
              {item.price ? ` · Precio Lista ${formatARS(item.price)}` : ''}
            </option>
          ))}
        </datalist>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FDB813]/45 border-b border-[#18231C] text-[11px] font-black uppercase text-[#18231C]">
              <tr>
                <th className="py-2 px-3 w-36">CÓDIGO</th>
                <th className="py-2 px-3">DESCRIPCIÓN</th>
                <th className="py-2 px-3 w-24 text-right">CANTIDAD</th>
                <th className="py-2 px-3 w-40 text-right">PRECIO UNITARIO (sin IVA)</th>
                <th className="py-2 px-3 w-36 text-right">SUBTOTAL c/ IVA</th>
                <th className="py-2 px-3 w-44">MEDIO DE PAGO</th>
                <th className="py-2 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {lines.map((ln) => {
                const qty = parseFloat(ln.cantidad) || 0;
                const net = parseFloat(ln.precioSinIva) || 0;
                const mult = condicionIva ? ivaMultiplier : 1;
                const unitWithIva = Math.round(net * mult * 100) / 100;
                const rowWithIva = Math.round(qty * unitWithIva * 100) / 100;
                return (
                  <tr key={ln.id} className="hover:bg-amber-50/30">
                    <td className="p-1.5 align-top">
                      <input
                        type="text"
                        list="sales-product-codes-datalist"
                        value={ln.codigo}
                        onChange={(e) => updateLine(ln.id, { codigo: e.target.value })}
                        placeholder="Código..."
                        className="w-full px-2 py-1.5 text-xs font-mono border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <input
                        type="text"
                        value={ln.descripcion}
                        onChange={(e) => updateLine(ln.id, { descripcion: e.target.value })}
                        placeholder="Descripción del artículo..."
                        className="w-full px-2 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                      />
                      {ln.matchedPrecioLista && ln.matchedPrecioLista > 0 && (
                        <div className="mt-0.5 text-[10px] text-emerald-800 font-semibold flex items-center gap-1.5 flex-wrap">
                          <span>
                            Lista{ln.matchedSector ? ` (${ln.matchedSector})` : ''}:{' '}
                            <strong className="tabular-nums">{formatARS(ln.matchedPrecioLista)}</strong>
                          </span>
                          {!ln.priceAutoSynced && (
                            <span className="text-[#6F6860]">· Editado manual</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-1.5 align-top">
                      <input
                        type="number"
                        step="1"
                        value={ln.cantidad}
                        onChange={(e) => updateLine(ln.id, { cantidad: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs text-right font-mono border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <input
                        type="number"
                        step="0.01"
                        value={ln.precioSinIva}
                        onChange={(e) => updateLine(ln.id, { precioSinIva: e.target.value })}
                        placeholder="0.00"
                        className="w-full px-2 py-1.5 text-xs text-right font-mono border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                      />
                    </td>
                    <td className="px-3 py-1.5 align-top text-right font-bold text-[#18231C] tabular-nums pt-2.5">
                      {formatARS(rowWithIva)}
                    </td>
                    <td className="p-1.5">
                      <select
                        value={ln.medioPago}
                        onChange={(e) => updateLine(ln.id, { medioPago: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs font-semibold border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
                      >
                        {PAYMENT_OPTIONS.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1.5 text-center">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((x) => x.id !== ln.id))}
                          className="p-1 text-neutral-400 hover:text-red-600 cursor-pointer"
                          title="Quitar fila"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal éxito */}
      {successModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
              <span className="font-bold text-xs uppercase tracking-wider text-[#FDB813]">
                Factura Registrada
              </span>
              <button
                type="button"
                onClick={() => setSuccessModal(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <pre className="whitespace-pre-wrap font-sans text-xs text-[#18231C] bg-[#FAF8F5] p-3.5 rounded-xs border border-[#DCD4C9]">
                {successModal}
              </pre>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setSuccessModal(null)}
                  className="px-5 py-2 text-xs font-black bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs uppercase cursor-pointer"
                >
                  Aceptar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <SalesAfipPendingModal
        isOpen={showAfipModal}
        onClose={() => setShowAfipModal(false)}
        existingInvoices={afipInvoices}
        loadedComprobanteKeys={loadedComprobanteKeys}
        actorName={resolveActorDisplayName(userSession, activeOperator)}
        onSaveInvoices={async (nextList) => {
          const res = await saveSalesPendingAfipInvoices(nextList);
          if (!res.success) {
            throw new Error(res.error || 'No se pudo guardar el listado AFIP.');
          }
          setAfipInvoices(nextList);
        }}
        onSelectInvoice={(inv) => handleSelectPendingAfipInvoice(inv.id)}
      />
    </form>
  );
};
