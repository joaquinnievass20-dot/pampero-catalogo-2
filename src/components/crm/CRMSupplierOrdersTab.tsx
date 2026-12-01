import React, { useState, useEffect, useMemo } from 'react';
import {
  SupplierOrder,
  SupplierOrderStatus,
  CRMOrder,
  CRMOrderShortageItem,
  ShortageStatus,
  ThemeConfig,
  Product,
  CategoryHierarchyItem,
} from '../../types';
import {
  saveSupplierOrder,
  deleteSupplierOrder,
  subscribeToCRMOrderShortages,
  saveCRMOrderShortage,
  deleteCRMOrderShortage,
  saveCRMOrder,
} from '../../services/firebase';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { getSavedColorCodes, resolveColorDef } from '../../utils/colorUtils';
import {
  Plus,
  Search,
  Filter,
  Truck,
  Trash2,
  Edit3,
  X,
  Save,
  Download,
  Upload,
  PackageX,
  CheckCircle2,
  ClipboardList,
  ShoppingCart,
  PackageCheck,
  AlertTriangle,
  Boxes,
} from 'lucide-react';
import { exportSupplierOrdersToExcel, importSupplierOrdersFromExcel } from '../../utils/kanbanExcelUtils';

interface CRMSupplierOrdersTabProps {
  orders: SupplierOrder[];
  crmOrders?: CRMOrder[];
  accentColor: string;
  onUpdateCrmOrder?: (order: CRMOrder) => void;
  theme?: ThemeConfig;
  products?: Product[];
  categories?: CategoryHierarchyItem[];
  activeStaffUser?: string;
}

interface StockDraftRow {
  tempId: string;
  productCode: string;
  productName: string;
  size: string;
  color: string;
  quantity: number;
  supplier: string;
  branch: string;
  notes?: string;
}

const SUPPLIER_STATUS_LABELS: Record<SupplierOrderStatus, { label: string; bg: string; text: string }> = {
  borrador: { label: 'Borrador', bg: 'bg-neutral-100', text: 'text-neutral-700' },
  enviado: { label: 'Pedido Enviado', bg: 'bg-blue-100', text: 'text-blue-800' },
  en_fabricacion: { label: 'En Fabricación', bg: 'bg-purple-100', text: 'text-purple-800' },
  despachado: { label: 'En Tránsito / Despachado', bg: 'bg-amber-100', text: 'text-amber-800' },
  recibido_completo: { label: 'Recibido Completo', bg: 'bg-emerald-100', text: 'text-emerald-800' },
  recibido_incompleto: { label: 'Recibido Incompleto', bg: 'bg-rose-100', text: 'text-rose-800' },
};

const SHORTAGE_STATUS_META: Record<ShortageStatus, { label: string; badgeClass: string }> = {
  pendiente: { label: 'Pendiente', badgeClass: 'bg-amber-50 border-amber-300 text-amber-900' },
  pedido: { label: 'Pedido', badgeClass: 'bg-blue-50 border-blue-300 text-blue-900' },
  recibido: { label: 'Recibido', badgeClass: 'bg-emerald-50 border-emerald-300 text-emerald-800' },
};

export const CRMSupplierOrdersTab: React.FC<CRMSupplierOrdersTabProps> = ({
  orders,
  crmOrders = [],
  onUpdateCrmOrder,
  theme,
  products = [],
  categories = [],
  activeStaffUser = 'Equipo',
}) => {
  const st = theme?.siteTexts;
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();
  const [subTab, setSubTab] = useState<'shortages' | 'orders'>('shortages');
  const [supplierFilter, setSupplierFilter] = useState('todos');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [shortageStatusFilter, setShortageStatusFilter] = useState<'all' | ShortageStatus>('pendiente');
  const [shortageOriginFilter, setShortageOriginFilter] = useState<'all' | 'pedido' | 'stock'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState<SupplierOrder | null>(null);
  const [linkedShortageIds, setLinkedShortageIds] = useState<string[]>([]);
  const [arrivedQtyMap, setArrivedQtyMap] = useState<Record<string, number>>({});
  const [manualReceivedQty, setManualReceivedQty] = useState<string>('');
  const [selectedShortageIdsForGroup, setSelectedShortageIdsForGroup] = useState<Record<string, boolean>>({});

  // Quick Arrival Modal ("Registrar Llegada")
  const [receivingOrder, setReceivingOrder] = useState<SupplierOrder | null>(null);
  const [receiveMode, setReceiveMode] = useState<'recibido_completo' | 'recibido_incompleto'>('recibido_completo');
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<string, number>>({});
  const [receiveManualQty, setReceiveManualQty] = useState<string>('');
  const [receiveArrivalDate, setReceiveArrivalDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [receiveNotes, setReceiveNotes] = useState<string>('');
  const [isSavingReceipt, setIsSavingReceipt] = useState(false);

  // Planilla de Faltantes de Stock Modal
  const [showStockSheetModal, setShowStockSheetModal] = useState(false);
  const [stockCategory, setStockCategory] = useState<string>('Todas');
  const [stockCode, setStockCode] = useState('');
  const [stockName, setStockName] = useState('');
  const [stockSize, setStockSize] = useState('');
  const [stockColor, setStockColor] = useState('');
  const [stockQty, setStockQty] = useState('1');
  const [stockSupplier, setStockSupplier] = useState('Macata');
  const [stockBranch, setStockBranch] = useState(() => configuredBranchNames[0] || 'Maipú');
  const [stockNote, setStockNote] = useState('');
  const [stockDraftRows, setStockDraftRows] = useState<StockDraftRow[]>([]);
  const [isSavingStockSheet, setIsSavingStockSheet] = useState(false);

  // Standalone shortages collection subscription
  const [collectionShortages, setCollectionShortages] = useState<CRMOrderShortageItem[]>([]);

  useEffect(() => {
    const unsub = subscribeToCRMOrderShortages((list) => {
      setCollectionShortages(list);
    });
    return () => unsub();
  }, []);

  // Merge shortages from crmOrders + crm_order_shortages collection cleanly
  const allShortages = useMemo(() => {
    const map = new Map<string, CRMOrderShortageItem>();
    collectionShortages.forEach((s) => {
      if (s && s.id) {
        map.set(s.id, {
          ...s,
          shortageKind: s.shortageKind || (s.orderId === 'STOCK' ? 'stock' : 'pedido'),
        });
      }
    });
    crmOrders.forEach((ord) => {
      if (Array.isArray(ord.shortages)) {
        ord.shortages.forEach((s) => {
          if (s && s.id) {
            const existing = map.get(s.id);
            map.set(s.id, {
              ...existing,
              ...s,
              shortageKind: s.shortageKind || existing?.shortageKind || 'pedido',
              orderId: s.orderId || ord.id,
              orderNumber: s.orderNumber || ord.orderNumber || ord.trackingCode,
              trackingCode: s.trackingCode || ord.trackingCode || ord.orderNumber,
              clientName: s.clientName || ord.clientName,
              branch: s.branch || ord.branch,
            });
          }
        });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }, [collectionShortages, crmOrders]);

  const pendingShortagesCount = useMemo(
    () => allShortages.filter((s) => s.status === 'pendiente').length,
    [allShortages]
  );

  // Form states for Supplier Order modal
  const [orderNumber, setOrderNumber] = useState('');
  const [supplierName, setSupplierName] = useState('Macata');
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [estimatedArrivalDate, setEstimatedArrivalDate] = useState('');
  const [actualArrivalDate, setActualArrivalDate] = useState('');
  const [status, setStatus] = useState<SupplierOrderStatus>('enviado');
  const [itemsCount, setItemsCount] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [itemsDescription, setItemsDescription] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [branchDestination, setBranchDestination] = useState(() => configuredBranchNames[0] || 'Pampero Ciudad de Mendoza');
  const [responsibleStaff, setResponsibleStaff] = useState('Itatí');
  const [notes, setNotes] = useState('');
  const [excelNotice, setExcelNotice] = useState<string | null>(null);
  const [isExcelProcessing, setIsExcelProcessing] = useState(false);
  const fileInputSupplierRef = React.useRef<HTMLInputElement>(null);

  const knownSuppliers = useMemo(() => {
    const set = new Set<string>(['Macata', 'Pampero Central', 'Calzado Confort', 'Otro']);
    orders.forEach((o) => {
      if (o.supplierName) set.add(o.supplierName);
    });
    allShortages.forEach((s) => {
      if (s.supplier) set.add(s.supplier);
    });
    return Array.from(set);
  }, [orders, allShortages]);

  // Catalog helpers for Stock Shortages Planilla modal
  const catalogCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    (categories || []).forEach((c) => {
      if (c?.name) set.add(fixUtf8Encoding(String(c.name)));
    });
    products.forEach((p) => {
      if (p?.category && String(p.category).trim()) {
        set.add(fixUtf8Encoding(String(p.category).trim()));
      }
    });
    return Array.from(set);
  }, [categories, products]);

  const filteredStockProducts = useMemo(() => {
    if (stockCategory === 'Todas') return products;
    return products.filter(
      (p) => fixUtf8Encoding(String(p.category || '')).toLowerCase() === stockCategory.toLowerCase()
    );
  }, [products, stockCategory]);

  const matchedStockProduct = useMemo(() => {
    const codeClean = stockCode.trim().toLowerCase();
    const nameClean = stockName.trim().toLowerCase();
    if (codeClean) {
      const byCode = products.find(
        (p) => (p.code || '').toLowerCase() === codeClean || (p.id || '').toLowerCase() === codeClean
      );
      if (byCode) return byCode;
    }
    if (nameClean) {
      return products.find((p) => (p.name || '').toLowerCase() === nameClean);
    }
    return undefined;
  }, [stockCode, stockName, products]);

  const syncedStockColorOptions = useMemo(() => {
    const catalogDefs = getSavedColorCodes();
    const list: Array<{ value: string; label: string; hex: string; isProductColor: boolean }> = [];
    const seen = new Set<string>();

    const addOpt = (rawVal: string, isProductColor: boolean) => {
      const resolved = resolveColorDef(rawVal);
      const displayVal = resolved.code && resolved.name ? `${resolved.code} · ${resolved.name}` : resolved.name || rawVal;
      const dedupeKey = (resolved.code || resolved.name || rawVal).toLowerCase().trim();
      if (!dedupeKey || seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      list.push({ value: displayVal, label: displayVal, hex: resolved.hex, isProductColor });
    };

    if (matchedStockProduct && Array.isArray(matchedStockProduct.availableColors)) {
      matchedStockProduct.availableColors.forEach((c) => addOpt(c, true));
    }

    catalogDefs.forEach((def) => {
      const val = def.code ? `${def.code} · ${def.name}` : def.name;
      const dedupeKey = (def.code || def.name).toLowerCase().trim();
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      list.push({ value: val, label: val, hex: def.hex, isProductColor: false });
    });

    return list;
  }, [matchedStockProduct]);

  const applyStockProductMatch = (match: Product) => {
    if (match.code) setStockCode(match.code);
    if (match.name) setStockName(match.name);
    if (!stockSize && Array.isArray(match.availableSizes) && match.availableSizes.length > 0) {
      setStockSize(match.availableSizes[0]);
    }
    if (!stockColor && Array.isArray(match.availableColors) && match.availableColors.length > 0) {
      const resolved = resolveColorDef(match.availableColors[0]);
      setStockColor(resolved.code && resolved.name ? `${resolved.code} · ${resolved.name}` : match.availableColors[0]);
    }
  };

  const handleStockCodeChange = (val: string) => {
    setStockCode(val);
    const clean = val.trim().toLowerCase();
    if (!clean) return;
    const match = products.find(
      (p) => (p.code || '').toLowerCase() === clean || (p.id || '').toLowerCase() === clean
    );
    if (match) applyStockProductMatch(match);
  };

  const handleStockNameChange = (val: string) => {
    setStockName(val);
    const clean = val.trim().toLowerCase();
    if (!clean) return;
    const match =
      filteredStockProducts.find((p) => (p.name || '').toLowerCase() === clean) ||
      products.find((p) => (p.name || '').toLowerCase() === clean);
    if (match) applyStockProductMatch(match);
  };

  const buildDraftRowFromInputs = (): StockDraftRow | null => {
    if (!stockCode.trim() && !stockName.trim()) return null;
    return {
      tempId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productCode: stockCode.trim().toUpperCase() || '-',
      productName: stockName.trim() || matchedStockProduct?.name || 'Artículo sin nombre',
      size: stockSize.trim() || 'U',
      color: stockColor.trim() || 'Estándar',
      quantity: Math.max(1, Number(stockQty) || 1),
      supplier: stockSupplier.trim() || 'Macata',
      branch: resolveConfiguredBranch(stockBranch, false),
      notes: stockNote.trim() || undefined,
    };
  };

  const handleAddStockDraftRow = (e: React.FormEvent) => {
    e.preventDefault();
    const row = buildDraftRowFromInputs();
    if (!row) return;
    setStockDraftRows((prev) => [...prev, row]);
    setStockCode('');
    setStockName('');
    setStockSize('');
    setStockColor('');
    setStockQty('1');
    setStockNote('');
  };

  const handleSaveStockSheet = async () => {
    const inputRow = buildDraftRowFromInputs();
    const rowsToSave = inputRow ? [...stockDraftRows, inputRow] : [...stockDraftRows];
    if (rowsToSave.length === 0) return;

    setIsSavingStockSheet(true);
    try {
      const createdItems: CRMOrderShortageItem[] = rowsToSave.map((r) =>
        sanitizeObjectEncoding({
          id: `sht-stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          orderId: 'STOCK',
          orderNumber: 'STOCK',
          trackingCode: 'STOCK',
          shortageKind: 'stock',
          clientName: 'Reposición de Stock',
          branch: r.branch || resolveConfiguredBranch(stockBranch, false),
          productCode: r.productCode || '-',
          productName: r.productName,
          size: r.size || 'U',
          color: r.color || 'Estándar',
          quantity: Math.max(1, Number(r.quantity) || 1),
          supplier: r.supplier || 'Macata',
          status: 'pendiente',
          notes: r.notes,
          createdAt: new Date().toISOString(),
          createdBy: activeStaffUser || 'Equipo',
        })
      );

      setCollectionShortages((prev) => [...createdItems, ...prev]);
      for (const item of createdItems) {
        await saveCRMOrderShortage(item);
      }

      setStockDraftRows([]);
      setStockCode('');
      setStockName('');
      setStockSize('');
      setStockColor('');
      setStockQty('1');
      setStockNote('');
      setShowStockSheetModal(false);
      setSubTab('shortages');
      setShortageStatusFilter('pendiente');
      setExcelNotice(
        `¡Planilla de Stock guardada! ${createdItems.length} ítem${createdItems.length === 1 ? '' : 's'} cargado${createdItems.length === 1 ? '' : 's'} en Pendientes para combinar con pedidos.`
      );
      setTimeout(() => setExcelNotice(null), 6000);
    } finally {
      setIsSavingStockSheet(false);
    }
  };

  const handleDeleteStockShortage = async (item: CRMOrderShortageItem) => {
    if (!confirm(`¿Eliminar el faltante de stock "${item.productName}" (${item.quantity} u.)?`)) return;
    setCollectionShortages((prev) => prev.filter((s) => s.id !== item.id));
    await deleteCRMOrderShortage(item.id);
  };

  const handleExportOrders = () => {
    exportSupplierOrdersToExcel(filteredOrders.length > 0 ? filteredOrders : orders);
  };

  const handleImportOrders = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExcelProcessing(true);
    try {
      const res = await importSupplierOrdersFromExcel(file, orders);
      setExcelNotice(
        `¡Pedidos a proveedor sincronizados! ${res.updatedCount} actualizados, ${res.newCount} nuevos en Firestore.`
      );
      setTimeout(() => setExcelNotice(null), 6000);
    } catch (err: any) {
      alert(`Error al importar Excel de proveedores: ${err?.message || err}`);
    } finally {
      setIsExcelProcessing(false);
      if (fileInputSupplierRef.current) fileInputSupplierRef.current.value = '';
    }
  };

  const openNewModal = (prefill?: {
    supplierName?: string;
    itemsCount?: number;
    itemsDescription?: string;
    branchDestination?: string;
    shortageIds?: string[];
  }) => {
    setEditingOrder(null);
    setOrderNumber(`OC-${Date.now().toString().slice(-5)}`);
    setSupplierName(prefill?.supplierName || 'Macata');
    setOrderDate(new Date().toISOString().split('T')[0]);
    setEstimatedArrivalDate('');
    setActualArrivalDate('');
    setStatus('enviado');
    setItemsCount(prefill?.itemsCount ? String(prefill.itemsCount) : '');
    setTotalAmount('');
    setItemsDescription(prefill?.itemsDescription || '');
    setTrackingNumber('');
    setBranchDestination(resolveConfiguredBranch(prefill?.branchDestination, false));
    setResponsibleStaff(activeStaffUser || 'Itatí');
    setNotes(
      prefill?.shortageIds?.length
        ? `Generado desde ${prefill.shortageIds.length} faltantes pendientes.`
        : ''
    );
    const ids = prefill?.shortageIds || [];
    setLinkedShortageIds(ids);
    const initArrived: Record<string, number> = {};
    ids.forEach((id) => {
      const found = allShortages.find((s) => s.id === id);
      if (found) initArrived[id] = Number(found.quantity) || 1;
    });
    setArrivedQtyMap(initArrived);
    setManualReceivedQty(prefill?.itemsCount ? String(prefill.itemsCount) : '');
    setShowModal(true);
  };

  const openEditModal = (o: SupplierOrder) => {
    setEditingOrder(o);
    const matchedShortages = allShortages.filter(
      (s) => s.supplierOrderId === o.id || (Array.isArray(o.shortageIds) && o.shortageIds.includes(s.id))
    );
    setLinkedShortageIds(matchedShortages.map((s) => s.id));
    const qtyMap: Record<string, number> = {};
    matchedShortages.forEach((s) => {
      if (s.status === 'recibido') {
        qtyMap[s.id] = Number(s.receivedQuantity ?? s.quantity) || 0;
      } else if (o.status === 'recibido_completo') {
        qtyMap[s.id] = Number(s.quantity) || 0;
      } else {
        qtyMap[s.id] = Number(s.receivedQuantity ?? 0);
      }
    });
    setArrivedQtyMap(qtyMap);
    setManualReceivedQty(
      o.receivedItemsCount !== undefined ? String(o.receivedItemsCount) : String(o.itemsCount || '')
    );
    setOrderNumber(o.orderNumber);
    setSupplierName(o.supplierName);
    setOrderDate(o.orderDate);
    setEstimatedArrivalDate(o.estimatedArrivalDate || '');
    setActualArrivalDate(o.actualArrivalDate || '');
    setStatus(o.status);
    setItemsCount(String(o.itemsCount || ''));
    setTotalAmount(String(o.totalAmount || ''));
    setItemsDescription(o.itemsDescription || '');
    setTrackingNumber(o.trackingNumber || '');
    setBranchDestination(resolveConfiguredBranch(o.branchDestination, false));
    setResponsibleStaff(o.responsibleStaff);
    setNotes(o.notes || '');
    setShowModal(true);
  };

  const openReceiveModal = (o: SupplierOrder) => {
    setReceivingOrder(o);
    const matchedShortages = allShortages.filter(
      (s) => s.supplierOrderId === o.id || (Array.isArray(o.shortageIds) && o.shortageIds.includes(s.id))
    );
    const initMode: 'recibido_completo' | 'recibido_incompleto' =
      o.status === 'recibido_incompleto' ? 'recibido_incompleto' : 'recibido_completo';
    setReceiveMode(initMode);
    const qtyMap: Record<string, number> = {};
    matchedShortages.forEach((s) => {
      qtyMap[s.id] = Number(s.quantity) || 1;
    });
    setReceiveQtyMap(qtyMap);
    setReceiveManualQty(String(o.itemsCount || 0));
    setReceiveArrivalDate(o.actualArrivalDate || new Date().toISOString().split('T')[0]);
    setReceiveNotes(o.notes || '');
  };

  const handleUpdateShortageStatus = async (item: CRMOrderShortageItem, nextStatus: ShortageStatus) => {
    const updatedItem: CRMOrderShortageItem = {
      ...item,
      status: nextStatus,
      supplierOrderId: nextStatus === 'pendiente' ? undefined : item.supplierOrderId,
    };
    setCollectionShortages((prev) =>
      prev.some((s) => s.id === item.id)
        ? prev.map((s) => (s.id === item.id ? updatedItem : s))
        : [updatedItem, ...prev]
    );
    await saveCRMOrderShortage(updatedItem);

    // Sync back to parent CRMOrder if loaded
    const parentOrder = crmOrders.find((o) => o.id === item.orderId);
    if (parentOrder && Array.isArray(parentOrder.shortages)) {
      const nextOrd: CRMOrder = sanitizeObjectEncoding({
        ...parentOrder,
        shortages: parentOrder.shortages.map((s) => (s.id === item.id ? updatedItem : s)),
        updatedAt: new Date().toISOString(),
      });
      if (onUpdateCrmOrder) onUpdateCrmOrder(nextOrd);
      saveCRMOrder(nextOrd).catch(() => {});
    }
  };

  /**
   * Core partial/full receipt processor:
   * - If full arrival: all linked items become 'recibido'.
   * - If partial by quantity: arrived units become 'recibido', missing units are split into a NEW 'pendiente' shortage (with no supplierOrderId) or the whole item returns to 'pendiente' if arrived === 0!
   * - If manual OC (no linked shortages) arrives incomplete: missing units are sent as a new 'pendiente' stock shortage so nothing is forgotten!
   */
  const processOrderStatusAndShortages = async (params: {
    orderData: SupplierOrder;
    targetStatus: SupplierOrderStatus;
    linkedIds: string[];
    qtyArrivedById: Record<string, number>;
    manualArrivedUnits?: number;
  }) => {
    const { orderData, targetStatus, linkedIds, qtyArrivedById, manualArrivedUnits } = params;
    const idSet = new Set<string>(linkedIds);
    allShortages.forEach((s) => {
      if (s.supplierOrderId === orderData.id) idSet.add(s.id);
    });
    if (Array.isArray(orderData.shortageIds)) {
      orderData.shortageIds.forEach((id) => idSet.add(id));
    }

    const affectedItems = allShortages.filter((s) => idSet.has(s.id));
    let totalReceivedUnits = 0;
    let totalMissingUnits = 0;

    if (affectedItems.length > 0) {
      const updatedMap = new Map<string, CRMOrderShortageItem>();
      const createdRemaindersByOriginalId = new Map<string, CRMOrderShortageItem>();

      for (const item of affectedItems) {
        const origQty = Math.max(1, Number(item.quantity) || 1);

        if (targetStatus === 'recibido_completo') {
          const updatedItem: CRMOrderShortageItem = {
            ...item,
            status: 'recibido',
            receivedQuantity: origQty,
            supplierOrderId: orderData.id,
          };
          totalReceivedUnits += origQty;
          updatedMap.set(item.id, updatedItem);
          await saveCRMOrderShortage(updatedItem);
        } else if (targetStatus === 'recibido_incompleto') {
          const rawArrived = qtyArrivedById[item.id];
          const arrived = Math.max(0, Math.min(origQty, Math.floor(Number(rawArrived ?? 0))));
          const missing = origQty - arrived;
          totalReceivedUnits += arrived;
          totalMissingUnits += missing;

          if (arrived >= origQty) {
            const updatedItem: CRMOrderShortageItem = {
              ...item,
              status: 'recibido',
              receivedQuantity: origQty,
              supplierOrderId: orderData.id,
            };
            updatedMap.set(item.id, updatedItem);
            await saveCRMOrderShortage(updatedItem);
          } else if (arrived <= 0) {
            // 0 units arrived -> send the entire shortage back to 'pendiente' without supplierOrderId
            const resetItem: CRMOrderShortageItem = sanitizeObjectEncoding({
              ...item,
              status: 'pendiente',
              receivedQuantity: 0,
              supplierOrderId: undefined,
              notes: item.notes
                ? `${item.notes} · Sin entrega en ${orderData.orderNumber} (vuelve a pendientes)`
                : `Sin entrega en ${orderData.orderNumber} — reenviado a pendientes`,
            });
            updatedMap.set(item.id, resetItem);
            await saveCRMOrderShortage(resetItem);
          } else {
            // Partial units arrived (0 < arrived < origQty) -> mark arrived as 'recibido' + split missing into new 'pendiente' shortage
            const arrivedItem: CRMOrderShortageItem = sanitizeObjectEncoding({
              ...item,
              quantity: arrived,
              receivedQuantity: arrived,
              status: 'recibido',
              supplierOrderId: orderData.id,
              notes: `Llegaron ${arrived}/${origQty} u. en ${orderData.orderNumber}`,
            });
            const remainderItem: CRMOrderShortageItem = sanitizeObjectEncoding({
              id: `sht-rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              orderId: item.orderId,
              orderNumber: item.orderNumber,
              trackingCode: item.trackingCode,
              shortageKind: item.shortageKind || (item.orderId === 'STOCK' ? 'stock' : 'pedido'),
              clientName: item.clientName,
              branch: item.branch,
              productCode: item.productCode,
              productName: item.productName,
              size: item.size,
              color: item.color,
              quantity: missing,
              receivedQuantity: 0,
              parentShortageId: item.id,
              supplier: item.supplier || orderData.supplierName,
              status: 'pendiente',
              notes: `Saldo faltante (${missing}/${origQty} u.) de llegada parcial en ${orderData.orderNumber}`,
              createdAt: new Date().toISOString(),
              createdBy: activeStaffUser || orderData.responsibleStaff,
            });
            updatedMap.set(item.id, arrivedItem);
            createdRemaindersByOriginalId.set(item.id, remainderItem);
            await saveCRMOrderShortage(arrivedItem);
            await saveCRMOrderShortage(remainderItem);
          }
        } else {
          // Non-received status (enviado, en_fabricacion, despachado, borrador)
          const pendingLinked: CRMOrderShortageItem = {
            ...item,
            status: 'pedido',
            supplierOrderId: orderData.id,
          };
          updatedMap.set(item.id, pendingLinked);
          await saveCRMOrderShortage(pendingLinked);
        }
      }

      // Auto-upgrade status to recibido_completo if user picked incompleto but arrived 100% of units
      const finalStatus: SupplierOrderStatus =
        targetStatus === 'recibido_incompleto' && totalMissingUnits === 0 && totalReceivedUnits > 0
          ? 'recibido_completo'
          : targetStatus;

      const finalOrderData: SupplierOrder = {
        ...orderData,
        status: finalStatus,
        shortageIds: Array.from(idSet),
        receivedItemsCount:
          finalStatus === 'recibido_completo' || finalStatus === 'recibido_incompleto'
            ? totalReceivedUnits
            : orderData.receivedItemsCount,
      };
      await saveSupplierOrder(finalOrderData);

      // Update local shortages state cleanly (updated items + newly split remainders)
      const remainders = Array.from(createdRemaindersByOriginalId.values());
      setCollectionShortages((prev) => {
        const mapped = prev.map((s) => updatedMap.get(s.id) || s);
        return [...remainders, ...mapped];
      });

      // Sync back to all affected parent CRMOrders (including split remainder items)
      const ordersToUpdate = crmOrders.filter(
        (ord) =>
          Array.isArray(ord.shortages) &&
          ord.shortages.some((s) => idSet.has(s.id) || s.supplierOrderId === orderData.id)
      );
      for (const ord of ordersToUpdate) {
        const nextShortages: CRMOrderShortageItem[] = [];
        (ord.shortages || []).forEach((s) => {
          const updated = updatedMap.get(s.id);
          if (updated) {
            nextShortages.push(updated);
            const rem = createdRemaindersByOriginalId.get(s.id);
            if (rem) nextShortages.push(rem);
          } else {
            nextShortages.push(s);
          }
        });
        const nextOrd: CRMOrder = sanitizeObjectEncoding({
          ...ord,
          shortages: nextShortages,
          updatedAt: new Date().toISOString(),
        });
        if (onUpdateCrmOrder) onUpdateCrmOrder(nextOrd);
        await saveCRMOrder(nextOrd);
      }

      if (finalStatus === 'recibido_completo') {
        setExcelNotice(
          `Orden ${orderData.orderNumber} marcada como Recibido Completo (${totalReceivedUnits} u.). Todos los faltantes pasaron a "Recibido" en las fichas.`
        );
      } else if (finalStatus === 'recibido_incompleto') {
        setExcelNotice(
          `Orden ${orderData.orderNumber} recibida con faltantes: ${totalReceivedUnits} u. recibidas y ${totalMissingUnits} u. devueltas automáticamente a "Pendientes de Pedir".`
        );
      } else {
        setExcelNotice(
          `Orden ${orderData.orderNumber} guardada y ${affectedItems.length} faltantes vinculados como "Pedido".`
        );
      }
      setTimeout(() => setExcelNotice(null), 7000);
      return;
    }

    // Manual OC without linked shortages
    const orderedUnits = Math.max(0, Number(orderData.itemsCount) || 0);
    const manualRec =
      targetStatus === 'recibido_completo'
        ? orderedUnits
        : Math.max(0, Math.min(orderedUnits || 999999, Math.floor(Number(manualArrivedUnits ?? 0))));
    const manualMissing = targetStatus === 'recibido_incompleto' ? Math.max(0, orderedUnits - manualRec) : 0;

    const finalManualStatus: SupplierOrderStatus =
      targetStatus === 'recibido_incompleto' && orderedUnits > 0 && manualMissing === 0
        ? 'recibido_completo'
        : targetStatus;

    const finalOrderData: SupplierOrder = {
      ...orderData,
      status: finalManualStatus,
      receivedItemsCount:
        finalManualStatus === 'recibido_completo' || finalManualStatus === 'recibido_incompleto'
          ? manualRec
          : orderData.receivedItemsCount,
    };
    await saveSupplierOrder(finalOrderData);

    if (finalManualStatus === 'recibido_incompleto' && manualMissing > 0) {
      const manualRemainder: CRMOrderShortageItem = sanitizeObjectEncoding({
        id: `sht-oc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orderId: 'STOCK',
        orderNumber: orderData.orderNumber,
        trackingCode: orderData.orderNumber,
        shortageKind: 'stock',
        clientName: `Saldo ${orderData.orderNumber}`,
        branch: orderData.branchDestination,
        productCode: '-',
        productName: orderData.itemsDescription || `Saldo faltante ${orderData.orderNumber}`,
        size: 'U',
        color: 'Varios',
        quantity: manualMissing,
        receivedQuantity: 0,
        supplier: orderData.supplierName,
        status: 'pendiente',
        notes: `Llegaron ${manualRec}/${orderedUnits} u. en ${orderData.orderNumber} — saldo devuelto a pendientes`,
        createdAt: new Date().toISOString(),
        createdBy: activeStaffUser || orderData.responsibleStaff,
      });
      setCollectionShortages((prev) => [manualRemainder, ...prev]);
      await saveCRMOrderShortage(manualRemainder);
      setExcelNotice(
        `Orden ${orderData.orderNumber} recibida incompleta (${manualRec}/${orderedUnits} u.). Las ${manualMissing} u. faltantes volvieron automáticamente a "Pendientes de Pedir".`
      );
      setTimeout(() => setExcelNotice(null), 7000);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderNumber.trim()) return;

    const isReceivedStatus = status === 'recibido_completo' || status === 'recibido_incompleto';
    const resolvedActualArrival =
      actualArrivalDate || (isReceivedStatus ? new Date().toISOString().split('T')[0] : undefined);

    const data: SupplierOrder = {
      id: editingOrder ? editingOrder.id : `SUP-${Date.now().toString().slice(-6)}`,
      orderNumber: orderNumber.trim(),
      supplierName: supplierName.trim() || 'Macata',
      orderDate,
      estimatedArrivalDate: estimatedArrivalDate || orderDate,
      actualArrivalDate: resolvedActualArrival,
      status,
      itemsCount: Number(itemsCount) || 0,
      receivedItemsCount: editingOrder?.receivedItemsCount,
      shortageIds: linkedShortageIds.length > 0 ? linkedShortageIds : editingOrder?.shortageIds,
      totalAmount: Number(totalAmount) || 0,
      itemsDescription: itemsDescription.trim(),
      trackingNumber: trackingNumber.trim() || undefined,
      branchDestination,
      responsibleStaff,
      notes: notes.trim(),
      createdAt: editingOrder ? editingOrder.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await processOrderStatusAndShortages({
      orderData: data,
      targetStatus: status,
      linkedIds: linkedShortageIds,
      qtyArrivedById: arrivedQtyMap,
      manualArrivedUnits: manualReceivedQty !== '' ? Number(manualReceivedQty) : undefined,
    });

    setLinkedShortageIds([]);
    setArrivedQtyMap({});
    setShowModal(false);
    setSubTab('orders');
  };

  const handleConfirmReceiveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingOrder || isSavingReceipt) return;
    setIsSavingReceipt(true);
    try {
      const matchedIds = allShortages
        .filter(
          (s) =>
            s.supplierOrderId === receivingOrder.id ||
            (Array.isArray(receivingOrder.shortageIds) && receivingOrder.shortageIds.includes(s.id))
        )
        .map((s) => s.id);

      const updatedOrder: SupplierOrder = {
        ...receivingOrder,
        actualArrivalDate: receiveArrivalDate || new Date().toISOString().split('T')[0],
        notes: receiveNotes.trim(),
        updatedAt: new Date().toISOString(),
      };

      await processOrderStatusAndShortages({
        orderData: updatedOrder,
        targetStatus: receiveMode,
        linkedIds: matchedIds,
        qtyArrivedById: receiveQtyMap,
        manualArrivedUnits: receiveManualQty !== '' ? Number(receiveManualQty) : 0,
      });

      setReceivingOrder(null);
    } finally {
      setIsSavingReceipt(false);
    }
  };

  const handleDelete = (id: string) => {
    if (confirm('¿Eliminar registro de pedido a proveedor?')) {
      deleteSupplierOrder(id);
    }
  };

  const filteredOrders = orders.filter((o) => {
    const q = searchQuery.toLowerCase();
    const matchSupplier =
      supplierFilter === 'todos' ||
      String(o.supplierName ?? '').toLowerCase() === supplierFilter.toLowerCase();
    const matchStatus = statusFilter === 'todos' || o.status === statusFilter;
    const matchSearch =
      !q ||
      String(o.orderNumber ?? '').toLowerCase().includes(q) ||
      String(o.supplierName ?? '').toLowerCase().includes(q) ||
      String(o.itemsDescription ?? '').toLowerCase().includes(q);
    return matchSupplier && matchStatus && matchSearch;
  });

  // Filtered & Grouped Shortages by Proveedor
  const groupedShortagesBySupplier = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allShortages.filter((s) => {
      const matchSup =
        supplierFilter === 'todos' ||
        (s.supplier || '').toLowerCase() === supplierFilter.toLowerCase();
      const matchStatus =
        shortageStatusFilter === 'all' || s.status === shortageStatusFilter;
      const isStock = s.shortageKind === 'stock' || s.orderId === 'STOCK';
      const matchOrigin =
        shortageOriginFilter === 'all' ||
        (shortageOriginFilter === 'stock' && isStock) ||
        (shortageOriginFilter === 'pedido' && !isStock);
      const matchSearch =
        !q ||
        (s.productCode || '').toLowerCase().includes(q) ||
        (s.productName || '').toLowerCase().includes(q) ||
        (s.clientName || '').toLowerCase().includes(q) ||
        (s.trackingCode || '').toLowerCase().includes(q) ||
        (s.supplier || '').toLowerCase().includes(q) ||
        (s.color || '').toLowerCase().includes(q);
      return matchSup && matchStatus && matchOrigin && matchSearch;
    });

    const groups = new Map<string, CRMOrderShortageItem[]>();
    filtered.forEach((item) => {
      const supKey = fixUtf8Encoding((item.supplier || 'Sin Proveedor').trim()) || 'Sin Proveedor';
      const arr = groups.get(supKey) || [];
      arr.push(item);
      groups.set(supKey, arr);
    });

    return Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [allShortages, supplierFilter, shortageStatusFilter, shortageOriginFilter, searchQuery]);

  const handleGenerateOrderFromGroup = (supplier: string, items: CRMOrderShortageItem[]) => {
    const pendingInGroup = items.filter((i) => i.status === 'pendiente');
    const pool = pendingInGroup.length > 0 ? pendingInGroup : items;
    const checkedPool = pool.filter((i) => selectedShortageIdsForGroup[i.id] !== false);
    const source = checkedPool.length > 0 ? checkedPool : pool;

    const totalUnits = source.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
    const descriptionLines = source
      .map((it) => {
        const isStock = it.shortageKind === 'stock' || it.orderId === 'STOCK';
        const refLabel = isStock ? 'STOCK' : it.trackingCode || it.clientName;
        return `${it.quantity}x [${it.productCode || '-'}] ${it.productName} (Talle ${it.size}, ${it.color}) — ${refLabel}`;
      })
      .join(' | ');
    const firstBranch = source.find((i) => i.branch)?.branch || configuredBranchNames[0] || 'Ciudad';

    openNewModal({
      supplierName: supplier,
      itemsCount: totalUnits,
      itemsDescription: descriptionLines,
      branchDestination: firstBranch,
      shortageIds: source.map((i) => i.id),
    });
  };

  const receivingLinkedShortages = useMemo(() => {
    if (!receivingOrder) return [];
    return allShortages.filter(
      (s) =>
        s.supplierOrderId === receivingOrder.id ||
        (Array.isArray(receivingOrder.shortageIds) && receivingOrder.shortageIds.includes(s.id))
    );
  }, [receivingOrder, allShortages]);

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#18231C]" />
            {st?.crmSuppliersTitle || 'Pedidos a Proveedor & Faltantes de Stock'}
          </h3>
          <p className="text-xs text-[#6F6860] mt-0.5">
            {st?.crmSuppliersSubtitle ||
              'Faltantes de pedidos de empresas + reposición de stock agrupados por proveedor, con control de llegadas parciales por cantidad.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <input
            type="file"
            ref={fileInputSupplierRef}
            onChange={handleImportOrders}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setShowStockSheetModal(true)}
            className="px-3.5 py-2 bg-[#FDB813] hover:bg-[#E0A310] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            title="Cargar planilla de faltantes de stock para combinar con pedidos a proveedores"
          >
            <Boxes className="w-4 h-4" />
            <span>Cargar Faltantes Stock</span>
          </button>
          <button
            type="button"
            onClick={handleExportOrders}
            className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            title="Descargar pedidos a proveedores en Excel"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Descargar Excel</span>
          </button>
          <button
            type="button"
            disabled={isExcelProcessing}
            onClick={() => fileInputSupplierRef.current?.click()}
            className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Subir archivo Excel para actualizar compras a proveedores"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isExcelProcessing ? 'Procesando...' : 'Subir Excel'}</span>
          </button>

          <button
            type="button"
            onClick={() => openNewModal()}
            className="px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nueva Orden a Proveedor
          </button>
        </div>
      </div>

      {/* Sub-navigation between Faltantes Agrupados and Órdenes de Compra */}
      <div className="flex items-center gap-2 border-b border-[#DCD4C9]">
        <button
          type="button"
          onClick={() => setSubTab('shortages')}
          className={`px-4 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            subTab === 'shortages'
              ? 'border-[#18231C] text-[#18231C] bg-white'
              : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
          }`}
        >
          <PackageX className="w-4 h-4" />
          <span>Faltantes Agrupados por Proveedor</span>
          <span
            className={`px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold tabular-nums ${
              pendingShortagesCount > 0
                ? 'bg-[#18231C] text-[#FDB813]'
                : 'bg-[#ECE5DC] text-[#6F6860]'
            }`}
          >
            {pendingShortagesCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`px-4 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            subTab === 'orders'
              ? 'border-[#18231C] text-[#18231C] bg-white'
              : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span>Órdenes de Compra Emitidas</span>
          <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold tabular-nums bg-[#ECE5DC] text-[#18231C]">
            {orders.length}
          </span>
        </button>
      </div>

      {/* Notification Banner */}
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

      {/* Filters Bar */}
      <div className="bg-white p-3 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center gap-3">
        <Filter className="w-4 h-4 text-[#8C827A]" />

        <select
          value={supplierFilter}
          onChange={(e) => setSupplierFilter(e.target.value)}
          className="text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 bg-white font-medium text-[#18231C] outline-none cursor-pointer"
        >
          <option value="todos">Proveedor: Todos</option>
          {knownSuppliers.map((sup) => (
            <option key={sup} value={sup}>
              {sup}
            </option>
          ))}
        </select>

        {subTab === 'shortages' ? (
          <>
            <select
              value={shortageStatusFilter}
              onChange={(e) => setShortageStatusFilter(e.target.value as any)}
              className="text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 bg-white font-medium text-[#18231C] outline-none cursor-pointer"
            >
              <option value="pendiente">Estado: Pendientes de Pedir</option>
              <option value="pedido">Estado: Ya Pedidos</option>
              <option value="recibido">Estado: Recibidos</option>
              <option value="all">Estado: Todos</option>
            </select>

            <select
              value={shortageOriginFilter}
              onChange={(e) => setShortageOriginFilter(e.target.value as any)}
              className="text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 bg-white font-medium text-[#18231C] outline-none cursor-pointer"
            >
              <option value="all">Origen: Empresas + Stock</option>
              <option value="pedido">Origen: Solo Empresas</option>
              <option value="stock">Origen: Solo Stock</option>
            </select>
          </>
        ) : (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs border border-[#DCD4C9] rounded-xs px-2.5 py-1.5 bg-white font-medium text-[#18231C] outline-none cursor-pointer"
          >
            <option value="todos">Estado: Todos</option>
            <option value="enviado">Enviado</option>
            <option value="en_fabricacion">En Fabricación</option>
            <option value="despachado">Despachado</option>
            <option value="recibido_completo">Recibido Completo</option>
            <option value="recibido_incompleto">Recibido Incompleto</option>
          </select>
        )}

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder={
              subTab === 'shortages'
                ? 'Buscar código, artículo, cliente, proveedor...'
                : 'Buscar por orden, descripción...'
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8.5 pr-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none"
          />
        </div>

        <div className="ml-auto text-[11px] font-bold text-[#8C827A] uppercase tabular-nums">
          {subTab === 'shortages'
            ? `${groupedShortagesBySupplier.reduce((acc, [, arr]) => acc + arr.length, 0)} faltantes`
            : `${filteredOrders.length} órdenes`}
        </div>
      </div>

      {/* VIEW 1: FALTANTES AGRUPADOS POR PROVEEDOR */}
      {subTab === 'shortages' && (
        <div className="space-y-4">
          {groupedShortagesBySupplier.length === 0 ? (
            <div className="bg-white rounded-xs border border-[#DCD4C9] p-10 text-center space-y-3">
              <PackageX className="w-8 h-8 text-[#8C827A] mx-auto" />
              <p className="text-sm font-bold text-[#18231C]">
                No hay faltantes para mostrar con el filtro seleccionado
              </p>
              <p className="text-xs text-[#6F6860] max-w-md mx-auto">
                Podés cargar faltantes desde la ficha de un pedido en "Seguimiento Empresas" o cargar reposición de mercadería usando la planilla de faltantes de stock.
              </p>
              <button
                type="button"
                onClick={() => setShowStockSheetModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
              >
                <Boxes className="w-4 h-4 text-[#FDB813]" />
                <span>Abrir Planilla de Faltantes de Stock</span>
              </button>
            </div>
          ) : (
            groupedShortagesBySupplier.map(([supplier, items]) => {
              const totalUnits = items.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
              const pendingInGroup = items.filter((it) => it.status === 'pendiente');
              const selectedPendingCount = pendingInGroup.filter(
                (it) => selectedShortageIdsForGroup[it.id] !== false
              ).length;
              return (
                <div
                  key={supplier}
                  className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden"
                >
                  {/* Group Header */}
                  <div className="bg-[#FAF8F5] px-4 py-3 border-b border-[#DCD4C9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] font-bold text-xs uppercase tracking-wider rounded-xs">
                        {supplier}
                      </span>
                      <span className="text-xs font-bold text-[#18231C] tabular-nums">
                        {items.length} ítem{items.length === 1 ? '' : 's'} · {totalUnits} unidad{totalUnits === 1 ? '' : 'es'}
                      </span>
                      {pendingInGroup.length > 0 && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-amber-50 border border-amber-300 text-amber-900 tabular-nums">
                          {pendingInGroup.length} pendiente{pendingInGroup.length === 1 ? '' : 's'} ({selectedPendingCount} selec.)
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleGenerateOrderFromGroup(supplier, items)}
                      className="px-3.5 py-1.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors self-start sm:self-auto"
                    >
                      <ShoppingCart className="w-3.5 h-3.5 text-[#FDB813]" />
                      <span>
                        Armar Orden de Compra ({supplier}
                        {pendingInGroup.length > 0 ? ` · ${selectedPendingCount}` : ''})
                      </span>
                    </button>
                  </div>

                  {/* Table of Shortages for this Supplier */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-white border-b border-[#ECE5DC] text-[#6F6860] uppercase font-bold text-[10px]">
                        <tr>
                          <th className="py-2.5 px-3 w-8 text-center">Inc.</th>
                          <th className="py-2.5 px-3">Código</th>
                          <th className="py-2.5 px-3">Artículo</th>
                          <th className="py-2.5 px-3">Talle</th>
                          <th className="py-2.5 px-3">Color</th>
                          <th className="py-2.5 px-3 text-center">Cant.</th>
                          <th className="py-2.5 px-3">Origen / Cliente</th>
                          <th className="py-2.5 px-3">Sucursal</th>
                          <th className="py-2.5 px-3 text-right">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE5DC]">
                        {items.map((item) => {
                          const meta = SHORTAGE_STATUS_META[item.status] || SHORTAGE_STATUS_META.pendiente;
                          const isStock = item.shortageKind === 'stock' || item.orderId === 'STOCK';
                          const isChecked = selectedShortageIdsForGroup[item.id] !== false;
                          return (
                            <tr key={item.id} className="hover:bg-[#FAF8F5]/60">
                              <td className="py-2.5 px-3 text-center">
                                {item.status === 'pendiente' ? (
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) =>
                                      setSelectedShortageIdsForGroup((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.checked,
                                      }))
                                    }
                                    className="accent-[#18231C] cursor-pointer"
                                    title="Incluir al armar la orden de compra"
                                  />
                                ) : (
                                  <span className="text-[10px] text-[#8C827A]">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-bold text-[#18231C] whitespace-nowrap">
                                {item.productCode || '-'}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-[#18231C]">
                                <div>{fixUtf8Encoding(item.productName)}</div>
                                {item.notes && (
                                  <div className="text-[10px] font-normal text-[#6F6860] italic">
                                    {fixUtf8Encoding(item.notes)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[#18231C] whitespace-nowrap">
                                {fixUtf8Encoding(item.size)}
                              </td>
                              <td className="py-2.5 px-3 text-[#4A453F] whitespace-nowrap">
                                {fixUtf8Encoding(item.color)}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-black tabular-nums text-[#18231C]">
                                {item.quantity}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-1.5 py-0.5 rounded-xs text-[9px] font-black uppercase ${
                                      isStock
                                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                        : 'bg-[#ECE5DC] text-[#18231C]'
                                    }`}
                                  >
                                    {isStock ? 'STOCK' : 'PEDIDO'}
                                  </span>
                                  <span className="font-bold text-[#18231C]">
                                    {fixUtf8Encoding(item.clientName)}
                                  </span>
                                </div>
                                {!isStock && (item.trackingCode || item.orderNumber) && (
                                  <span className="text-[10px] font-mono text-[#6F6860]">
                                    {item.trackingCode || item.orderNumber}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-[#4A453F] whitespace-nowrap">
                                {fixUtf8Encoding(item.branch || 'Maipú')}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <select
                                    value={item.status}
                                    onChange={(e) =>
                                      handleUpdateShortageStatus(item, e.target.value as ShortageStatus)
                                    }
                                    className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase cursor-pointer outline-none ${meta.badgeClass}`}
                                  >
                                    <option value="pendiente">Pendiente</option>
                                    <option value="pedido">Pedido</option>
                                    <option value="recibido">Recibido</option>
                                  </select>
                                  {isStock && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStockShortage(item)}
                                      className="p-1 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
                                      title="Eliminar faltante de stock"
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
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VIEW 2: SUPPLIER ORDERS TABLE */}
      {subTab === 'orders' && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF8F5] text-[#18231C] uppercase font-bold tracking-wider border-b border-[#DCD4C9]">
                <tr>
                  <th className="p-3">Orden / Proveedor</th>
                  <th className="p-3">Detalle de Mercadería</th>
                  <th className="p-3">Fecha Pedido / Entrega Est.</th>
                  <th className="p-3">Destino / Resp.</th>
                  <th className="p-3 text-center">Estado / Recepción</th>
                  <th className="p-3 text-right">Monto</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD4C9]">
                {filteredOrders.map((o) => {
                  const badge = SUPPLIER_STATUS_LABELS[o.status] || SUPPLIER_STATUS_LABELS.enviado;
                  const showFraction =
                    o.status === 'recibido_incompleto' &&
                    o.receivedItemsCount !== undefined &&
                    o.itemsCount > 0;
                  return (
                    <tr key={o.id} className="hover:bg-[#FAF8F5]">
                      <td className="p-3">
                        <div className="font-bold text-[#18231C] font-mono">{o.orderNumber}</div>
                        <span className="text-[10px] font-bold text-[#18231C] uppercase bg-[#FAF8F5] px-1.5 py-0.5 rounded-xs border border-[#DCD4C9]">
                          {o.supplierName}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-[#18231C] max-w-xs truncate" title={o.itemsDescription}>
                          {o.itemsDescription || 'Artículos de reposición'}
                        </div>
                        <div className="text-[10px] text-[#6F6860] mt-0.5 tabular-nums">
                          {showFraction
                            ? `${o.receivedItemsCount}/${o.itemsCount} u. recibidas (${Math.max(
                                0,
                                o.itemsCount - (o.receivedItemsCount || 0)
                              )} faltantes a pendientes)`
                            : `${o.itemsCount} unidades`}
                          {o.trackingNumber && ` · Guía: ${o.trackingNumber}`}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="text-[#18231C] font-mono">{o.orderDate}</div>
                        <div className="text-[10px] text-blue-900 font-medium font-mono">
                          {o.actualArrivalDate
                            ? `Recibido: ${o.actualArrivalDate}`
                            : `Est.: ${o.estimatedArrivalDate || '-'}`}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-[#18231C]">{o.branchDestination}</div>
                        <div className="text-[10px] text-[#6F6860]">Resp: {o.responsibleStaff}</div>
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs ${badge.bg} ${badge.text}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="p-3 text-right font-bold font-mono tabular-nums text-[#18231C]">
                        ${(o.totalAmount || 0).toLocaleString('es-AR')}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openReceiveModal(o)}
                            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer transition-colors"
                            title="Registrar llegada total o parcial por cantidades"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>Llegada</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(o)}
                            className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-neutral-100 rounded-xs cursor-pointer"
                            title="Editar"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(o.id)}
                            className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-[#6F6860]">
                      No hay órdenes de compra registradas. Hacé clic en "Nueva Orden a Proveedor" o armá una desde la pestaña de Faltantes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL 1: RECEPCIÓN RÁPIDA (LLEGADA COMPLETA O PARCIAL POR CANTIDADES) */}
      {receivingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                  <PackageCheck className="w-4 h-4 text-[#FDB813]" />
                  Registrar Llegada · {receivingOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-white/75 mt-0.5">
                  Proveedor: {receivingOrder.supplierName} · Destino: {receivingOrder.branchDestination}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceivingOrder(null)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReceiveModal} className="p-6 space-y-4 overflow-y-auto text-xs">
              {/* Mode selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setReceiveMode('recibido_completo')}
                  className={`p-3 rounded-xs border text-left cursor-pointer transition-all ${
                    receiveMode === 'recibido_completo'
                      ? 'bg-emerald-50 border-emerald-600 ring-1 ring-emerald-500'
                      : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                  }`}
                >
                  <div className="font-bold text-emerald-950 uppercase text-xs flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Llegó el Total Completo
                  </div>
                  <p className="text-[11px] text-[#6F6860] mt-1">
                    Todas las prendas/unidades pedidas llegaron bien y pasan a Recibido.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setReceiveMode('recibido_incompleto')}
                  className={`p-3 rounded-xs border text-left cursor-pointer transition-all ${
                    receiveMode === 'recibido_incompleto'
                      ? 'bg-amber-50 border-amber-600 ring-1 ring-amber-500'
                      : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                  }`}
                >
                  <div className="font-bold text-amber-950 uppercase text-xs flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Llegada Parcial / Por Cantidades
                  </div>
                  <p className="text-[11px] text-[#6F6860] mt-1">
                    Indicá cuántas unidades llegaron de cada ítem. Lo faltante vuelve automáticamente a Pendientes.
                  </p>
                </button>
              </div>

              {receivingLinkedShortages.length > 0 ? (
                <div className="border border-[#DCD4C9] rounded-xs overflow-hidden">
                  <div className="bg-[#FAF8F5] px-3 py-2 border-b border-[#DCD4C9] flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase text-[#18231C]">
                      Detalle por Ítem ({receivingLinkedShortages.length})
                    </span>
                    {receiveMode === 'recibido_incompleto' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const allZero: Record<string, number> = {};
                            receivingLinkedShortages.forEach((s) => (allZero[s.id] = 0));
                            setReceiveQtyMap(allZero);
                          }}
                          className="text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                        >
                          Poner todos en 0
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const allFull: Record<string, number> = {};
                            receivingLinkedShortages.forEach((s) => (allFull[s.id] = s.quantity));
                            setReceiveQtyMap(allFull);
                          }}
                          className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Completar todos
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#ECE5DC]">
                    {receivingLinkedShortages.map((s) => {
                      const orig = Math.max(1, Number(s.quantity) || 1);
                      const arrived =
                        receiveMode === 'recibido_completo'
                          ? orig
                          : Math.max(0, Math.min(orig, Math.floor(Number(receiveQtyMap[s.id] ?? 0))));
                      const missing = orig - arrived;
                      return (
                        <div
                          key={s.id}
                          className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#18231C] truncate">
                              [{s.productCode || '-'}] {fixUtf8Encoding(s.productName)} ({s.size} · {s.color})
                            </div>
                            <div className="text-[10px] text-[#6F6860]">
                              {s.shortageKind === 'stock' || s.orderId === 'STOCK'
                                ? 'Reposición de Stock'
                                : `${fixUtf8Encoding(s.clientName)} (${s.trackingCode || s.orderNumber || '-'})`}{' '}
                              · Pedido: <strong>{orig} u.</strong>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {receiveMode === 'recibido_incompleto' ? (
                              <>
                                <label className="text-[10px] font-bold uppercase text-[#6F6860]">Llegaron:</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={orig}
                                  value={arrived}
                                  onChange={(e) =>
                                    setReceiveQtyMap((prev) => ({
                                      ...prev,
                                      [s.id]: Math.max(0, Math.min(orig, Number(e.target.value) || 0)),
                                    }))
                                  }
                                  className="w-16 px-2 py-1 border border-[#DCD4C9] rounded-xs text-center font-mono font-bold text-[#18231C]"
                                />
                                <span
                                  className={`px-2 py-0.5 rounded-xs text-[10px] font-bold tabular-nums ${
                                    missing > 0
                                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {missing > 0 ? `${missing} u. a pendientes` : 'Completo'}
                                </span>
                              </>
                            ) : (
                              <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold bg-emerald-100 text-emerald-800 font-mono">
                                {orig}/{orig} u. OK
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-[#18231C] block">
                        Orden sin ítems individuales vinculados ({receivingOrder.itemsCount} u. totales)
                      </span>
                      <span className="text-[11px] text-[#6F6860]">
                        {receiveMode === 'recibido_incompleto'
                          ? 'Ingresá cuántas unidades llegaron en total. El saldo faltante se cargará automáticamente como pendiente.'
                          : 'Se marcarán todas las unidades como recibidas.'}
                      </span>
                    </div>
                    {receiveMode === 'recibido_incompleto' && (
                      <div className="shrink-0">
                        <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">
                          Unidades recibidas
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={receivingOrder.itemsCount || 99999}
                          value={receiveManualQty}
                          onChange={(e) => setReceiveManualQty(e.target.value)}
                          className="w-24 px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono font-bold text-center text-[#18231C]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Fecha de Recepción</label>
                  <input
                    type="date"
                    value={receiveArrivalDate}
                    onChange={(e) => setReceiveArrivalDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Notas de Recepción</label>
                  <input
                    type="text"
                    value={receiveNotes}
                    onChange={(e) => setReceiveNotes(e.target.value)}
                    placeholder="Ej: Faltó caja de talles 42..."
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCD4C9]">
                <button
                  type="button"
                  onClick={() => setReceivingOrder(null)}
                  className="px-4 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingReceipt}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#FDB813]" />
                  <span>{isSavingReceipt ? 'Guardando...' : 'Confirmar Recepción'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PLANILLA DE FALTANTES DE STOCK */}
      {showStockSheetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                  <Boxes className="w-4 h-4 text-[#FDB813]" />
                  Planilla de Faltantes de Stock
                </h3>
                <p className="text-[11px] text-white/75 mt-0.5">
                  Cargá faltantes de reposición de local para agruparlos por proveedor y combinarlos con los pedidos de empresas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStockSheetModal(false)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <form onSubmit={handleAddStockDraftRow} className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#18231C]">
                    Cargar Artículo Faltante de Stock
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-bold uppercase text-[#6F6860]">Categoría:</label>
                    <select
                      value={stockCategory}
                      onChange={(e) => setStockCategory(e.target.value)}
                      className="px-2.5 py-1 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] outline-none cursor-pointer"
                    >
                      <option value="Todas">Todas ({products.length})</option>
                      {catalogCategoryOptions.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Código</label>
                    <input
                      type="text"
                      list="stock-sheet-codes"
                      value={stockCode}
                      onChange={(e) => handleStockCodeChange(e.target.value)}
                      placeholder="Ej: 1045"
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                    />
                    <datalist id="stock-sheet-codes">
                      {filteredStockProducts.slice(0, 250).map((p) => (
                        <option key={p.id} value={p.code}>
                          {p.name}
                        </option>
                      ))}
                    </datalist>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Artículo *</label>
                    <input
                      type="text"
                      list="stock-sheet-articles"
                      value={stockName}
                      onChange={(e) => handleStockNameChange(e.target.value)}
                      placeholder="Elegí del catálogo o escribí..."
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                    />
                    <datalist id="stock-sheet-articles">
                      {filteredStockProducts.slice(0, 250).map((p) => (
                        <option key={`${p.id}-stk`} value={p.name}>
                          {p.code}
                        </option>
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Talle</label>
                    <input
                      type="text"
                      list="stock-sheet-sizes"
                      value={stockSize}
                      onChange={(e) => setStockSize(e.target.value)}
                      placeholder="Ej: 44 / L"
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                    />
                    {matchedStockProduct && Array.isArray(matchedStockProduct.availableSizes) && (
                      <datalist id="stock-sheet-sizes">
                        {matchedStockProduct.availableSizes.map((sz) => (
                          <option key={sz} value={sz} />
                        ))}
                      </datalist>
                    )}
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Color</label>
                    <input
                      type="text"
                      list="stock-sheet-colors"
                      value={stockColor}
                      onChange={(e) => setStockColor(e.target.value)}
                      placeholder="Color..."
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                    />
                    <datalist id="stock-sheet-colors">
                      {syncedStockColorOptions.map((c) => (
                        <option key={c.value} value={c.value} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Cantidad</label>
                    <input
                      type="number"
                      min={1}
                      value={stockQty}
                      onChange={(e) => setStockQty(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono text-center outline-none"
                    />
                  </div>
                </div>

                {syncedStockColorOptions.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9px] font-bold uppercase text-[#6F6860] mr-1">Colores:</span>
                    {syncedStockColorOptions.slice(0, 12).map((cOpt) => (
                      <button
                        key={cOpt.value}
                        type="button"
                        onClick={() => setStockColor(cOpt.value)}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border text-[10px] font-semibold cursor-pointer ${
                          stockColor.trim().toLowerCase() === cOpt.value.toLowerCase()
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: cOpt.hex }}
                        />
                        <span>{cOpt.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Proveedor *</label>
                    <input
                      type="text"
                      list="stock-sheet-suppliers"
                      value={stockSupplier}
                      onChange={(e) => setStockSupplier(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none"
                    />
                    <datalist id="stock-sheet-suppliers">
                      {knownSuppliers.map((sup) => (
                        <option key={sup} value={sup} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-1">Local / Sucursal</label>
                    <select
                      value={stockBranch}
                      onChange={(e) => setStockBranch(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none"
                    >
                      {configuredBranchNames.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={stockNote}
                      onChange={(e) => setStockNote(e.target.value)}
                      placeholder="Nota breve (opcional)"
                      className="flex-1 px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!stockCode.trim() && !stockName.trim()}
                      className="px-3.5 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#FDB813]" />
                      <span>Agregar Fila</span>
                    </button>
                  </div>
                </div>
              </form>

              {/* Planilla preview table */}
              <div className="border border-[#DCD4C9] rounded-xs overflow-hidden bg-white">
                <div className="bg-[#FAF8F5] px-3 py-2 border-b border-[#DCD4C9] flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-[#18231C]">
                    Filas en Planilla ({stockDraftRows.length})
                  </span>
                </div>
                <div className="overflow-x-auto max-h-56">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white border-b border-[#ECE5DC] text-[#6F6860] uppercase font-bold text-[10px]">
                      <tr>
                        <th className="py-2 px-3">Código</th>
                        <th className="py-2 px-3">Artículo</th>
                        <th className="py-2 px-3">Talle</th>
                        <th className="py-2 px-3">Color</th>
                        <th className="py-2 px-3 text-center">Cant.</th>
                        <th className="py-2 px-3">Proveedor</th>
                        <th className="py-2 px-3">Local</th>
                        <th className="py-2 px-3 text-right">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {stockDraftRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-6 text-center text-[#6F6860]">
                            Agregá filas arriba o completá un artículo y hacé clic en "Guardar en Pendientes".
                          </td>
                        </tr>
                      ) : (
                        stockDraftRows.map((r) => (
                          <tr key={r.tempId}>
                            <td className="py-2 px-3 font-mono font-bold text-[#18231C]">{r.productCode}</td>
                            <td className="py-2 px-3 font-semibold text-[#18231C]">{r.productName}</td>
                            <td className="py-2 px-3 font-mono">{r.size}</td>
                            <td className="py-2 px-3">{r.color}</td>
                            <td className="py-2 px-3 text-center font-mono font-bold">{r.quantity}</td>
                            <td className="py-2 px-3 font-bold">{r.supplier}</td>
                            <td className="py-2 px-3">{r.branch}</td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setStockDraftRows((prev) => prev.filter((x) => x.tempId !== r.tempId))
                                }
                                className="p-1 text-red-500 hover:bg-red-50 rounded-xs cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-[#DCD4C9] bg-[#FAF8F5] flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#6F6860]">
                Se guardarán en <strong>Pendientes</strong> agrupados por proveedor junto con los pedidos de empresas.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStockSheetModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-white text-xs font-bold uppercase text-[#6F6860] rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    isSavingStockSheet ||
                    (stockDraftRows.length === 0 && !stockCode.trim() && !stockName.trim())
                  }
                  onClick={handleSaveStockSheet}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#FDB813]" />
                  <span>
                    {isSavingStockSheet
                      ? 'Guardando...'
                      : `Guardar en Pendientes (${
                          stockDraftRows.length + (stockCode.trim() || stockName.trim() ? 1 : 0)
                        })`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: New / Edit Supplier Order */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-xl w-full overflow-hidden">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <h3 className="font-bold text-sm uppercase tracking-wider">
                {editingOrder ? 'Editar Orden a Proveedor' : 'Nueva Orden a Proveedor'}
              </h3>
              <button onClick={() => setShowModal(false)} className="text-white/60 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                    Nº Orden / Referencia *
                  </label>
                  <input
                    type="text"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Proveedor *</label>
                  <input
                    type="text"
                    list="supplier-modal-names"
                    required
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white font-medium"
                  />
                  <datalist id="supplier-modal-names">
                    {knownSuppliers.map((sup) => (
                      <option key={sup} value={sup} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Descripción de Mercadería Solicitada
                </label>
                <textarea
                  value={itemsDescription}
                  onChange={(e) => setItemsDescription(e.target.value)}
                  rows={3}
                  placeholder="Ej: 100 Bombachas Olivera (curva 38 al 54), 50 pares Botín Tronador..."
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Prendas Total</label>
                  <input
                    type="number"
                    value={itemsCount}
                    onChange={(e) => setItemsCount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Monto $ Costo</label>
                  <input
                    type="number"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Estado</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white font-medium"
                  >
                    <option value="borrador">Borrador</option>
                    <option value="enviado">Enviado</option>
                    <option value="en_fabricacion">En Fabricación</option>
                    <option value="despachado">Despachado</option>
                    <option value="recibido_completo">Recibido Completo</option>
                    <option value="recibido_incompleto">Recibido Incompleto</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Fecha de Pedido</label>
                  <input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Llegada Estimada</label>
                  <input
                    type="date"
                    value={estimatedArrivalDate}
                    onChange={(e) => setEstimatedArrivalDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Sucursal Destino</label>
                  <select
                    value={branchDestination}
                    onChange={(e) => setBranchDestination(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
                  >
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Responsable</label>
                  <input
                    type="text"
                    value={responsibleStaff}
                    onChange={(e) => setResponsibleStaff(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Nº Guía / Seguimiento</label>
                  <input
                    type="text"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    placeholder="Ej: OCA-9821..."
                    className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none font-mono"
                  />
                </div>
              </div>

              {/* Linked shortages with partial quantity control */}
              {linkedShortageIds.length > 0 && (
                <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase text-[#18231C]">
                      Faltantes Vinculados ({linkedShortageIds.length})
                    </span>
                    {status === 'recibido_completo' && (
                      <span className="text-[10px] font-bold text-emerald-700">
                        Se marcarán todos como Recibido al guardar
                      </span>
                    )}
                    {status === 'recibido_incompleto' && (
                      <span className="text-[10px] font-bold text-amber-800">
                        Indicá cuántas unidades llegaron (lo faltante vuelve a Pendientes)
                      </span>
                    )}
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1.5">
                    {allShortages
                      .filter((s) => linkedShortageIds.includes(s.id))
                      .map((s) => {
                        const orig = Math.max(1, Number(s.quantity) || 1);
                        const arrived =
                          status === 'recibido_completo'
                            ? orig
                            : Math.max(0, Math.min(orig, Math.floor(Number(arrivedQtyMap[s.id] ?? 0))));
                        const missing = orig - arrived;
                        return (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 border border-[#ECE5DC] rounded-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#18231C]">
                                {fixUtf8Encoding(s.productName)} ({s.size}) · {fixUtf8Encoding(s.clientName)}
                              </div>
                              <div className="text-[10px] text-[#6F6860]">
                                Solicitado: <strong>{orig} u.</strong>
                                {status === 'recibido_incompleto' && missing > 0 && (
                                  <span className="ml-2 text-amber-800 font-bold">
                                    → {missing} u. vuelven a Pendientes
                                  </span>
                                )}
                              </div>
                            </div>

                            {status === 'recibido_incompleto' ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] text-[#6F6860]">Llegaron:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={orig}
                                  value={arrived}
                                  onChange={(e) =>
                                    setArrivedQtyMap((prev) => ({
                                      ...prev,
                                      [s.id]: Math.max(0, Math.min(orig, Number(e.target.value) || 0)),
                                    }))
                                  }
                                  className="w-14 px-1.5 py-0.5 border border-[#DCD4C9] rounded-xs text-center font-mono font-bold text-[#18231C]"
                                />
                              </div>
                            ) : (
                              <span className="font-mono font-bold text-[#6F6860] shrink-0">
                                {orig} u.
                              </span>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Manual incomplete units input when no linked shortages */}
              {linkedShortageIds.length === 0 && status === 'recibido_incompleto' && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs flex items-center justify-between gap-3">
                  <div className="text-[11px] text-amber-950">
                    <strong>Recepción Incompleta:</strong> Indicá cuántas unidades llegaron en total. El saldo faltante se enviará automáticamente a Pendientes.
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={Number(itemsCount) || 99999}
                    value={manualReceivedQty}
                    onChange={(e) => setManualReceivedQty(e.target.value)}
                    className="w-20 px-2 py-1 bg-white border border-amber-400 rounded-xs text-center font-mono font-bold text-[#18231C]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Notas Internas</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Detalles sobre pago, transporte expreso..."
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#DCD4C9]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  Guardar Orden
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
