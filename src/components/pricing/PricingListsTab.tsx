import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CRMExpense,
  ExpenseInvoiceRecord,
  LockablePriceColumnKey,
  PriceItemFormulaOverrides,
  PriceListColumnKey,
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  PricingSectorRule,
  PricingSupplier,
  Product,
  SyncablePriceColumnKey,
  UserSession,
} from '../../types';
import {
  applyCatalogActivationToProducts,
  applyListPricesToCatalogProducts,
  buildCatalogPriceSyncPreview,
  CatalogSyncMatch,
  computeMaipuCosto,
  countCustomSyncPriceSectors,
  DEFAULT_SECTOR_RULES,
  exportPriceListToExcel,
  formatArs,
  getOrderedPriceSectors,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  hasItemCostInputs,
  inferSectorFromCatalogProduct,
  isItemOutOfSyncWithFormulas,
  isSyncablePriceColumn,
  parseWorkbookToPriceListItems,
  PRICE_LIST_COLUMN_DEFS,
  recalculateItemFromCostOnly,
  recalculatePriceListItem,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForItem,
  resolveSyncPriceColumnForSector,
  SYNCABLE_PRICE_COLUMNS,
} from '../../utils/pricingEngine';
import {
  CostStalenessFilterKey,
  describePriceCellFormula,
  getCostStalenessInfo,
  InspectableFormulaColumnKey,
  matchesCostStalenessFilter,
} from '../../utils/pricingFormulaHelpers';
import {
  deletePriceListItem,
  savePriceListItem,
  savePriceListItemsBatch,
  savePriceSupplier,
  savePricingModuleConfig,
  syncPriceListItemsToSalesBase,
} from '../../services/pricingFirebase';
import {
  subscribeToCRMExpenses,
  subscribeToExpenseInvoices,
} from '../../services/firebase';
import {
  collectEffectiveCostEntries,
  resolveAdditiveProductDirectCosts,
} from '../../utils/directCostingEngine';
import {
  applyInlineCellEdit,
  buildUpdatedColumnLabels,
  InlineEditablePriceColumn,
  isCostInputColumn,
  isDerivedPriceColumn,
  resolvePriceColumnLabel,
} from '../../utils/priceListInlineHelpers';
import { QuickPriceLookupPanel } from './QuickPriceLookupPanel';
import { ExpressCostUpdateModal } from './ExpressCostUpdateModal';
import { ExcelColumnFilterButton } from '../sales/ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { buildExcelColumnRegistry, useExcelTableFilters } from '../../utils/useExcelTableFilters';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns3,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderCog,
  FolderOutput,
  Lock,
  Package,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShoppingBag,
  Sliders,
  Trash2,
  Unlock,
  Upload,
  X,
  Zap,
} from 'lucide-react';

const INSPECTABLE_FORMULA_COLS: ReadonlySet<string> = new Set([
  'costo',
  'publico',
  'lista',
  'lista1',
  'empresa',
  'empSinIva',
  'mayorSinIva',
  'trabajo',
  'promo',
]);

const FORMULA_COL_LABELS: Record<InspectableFormulaColumnKey, string> = {
  costo: 'Costo',
  publico: 'Público',
  lista: 'Lista',
  lista1: 'Lista 1',
  empresa: 'Empresa c/IVA',
  empSinIva: 'Emp s/IVA',
  mayorSinIva: 'Mayor s/IVA',
  trabajo: 'Trabajo',
  promo: 'Promo Liq.',
};

interface PricingListsTabProps {
  priceItems: PriceListItem[];
  suppliers: PricingSupplier[];
  products: Product[];
  config: PricingModuleConfig;
  userSession: UserSession;
  canSeeCosts: boolean;
  canEditPrices: boolean;
  onSyncCatalogProducts: (updatedProducts: Product[]) => void;
  onOpenRulesTab?: (sector?: PriceSectorKey) => void;
}

type VisibilityFilter = 'activos' | 'ocultos' | 'todos';
type CatalogStatusFilter = 'todos' | 'activos_catalogo' | 'pausados_catalogo' | 'sin_publicar';

export const PricingListsTab: React.FC<PricingListsTabProps> = ({
  priceItems,
  suppliers,
  products,
  config,
  userSession,
  canSeeCosts,
  canEditPrices,
  onSyncCatalogProducts,
  onOpenRulesTab,
}) => {
  const [selectedSector, setSelectedSector] = useState<'BUSCADOR' | 'TODOS' | PriceSectorKey>('BUSCADOR');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('TODOS');
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('activos');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<CatalogStatusFilter>('todos');
  const [stalenessFilter, setStalenessFilter] = useState<CostStalenessFilterKey>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingItem, setEditingItem] = useState<PriceListItem | null>(null);
  const [showEditOverrides, setShowEditOverrides] = useState(false);
  const [showExpressModal, setShowExpressModal] = useState(false);
  const [activatingFormulas, setActivatingFormulas] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncMatches, setSyncMatches] = useState<CatalogSyncMatch[]>([]);
  const [importingExcel, setImportingExcel] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fast Multi-Select Rows (Shift+Click + Header Select All + Bulk Bar)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [bulkMoveTargetSector, setBulkMoveTargetSector] = useState<string>('');
  const lastCheckedIndexRef = useRef<number | null>(null);

  // Column Visibility & Custom Column Titles
  const [localHiddenCols, setLocalHiddenCols] = useState<PriceListColumnKey[]>(
    config.hiddenColumns || []
  );
  const [localColumnLabels, setLocalColumnLabels] = useState<Partial<Record<PriceListColumnKey, string>>>(
    config.columnLabels || {}
  );
  const [showColumnsPopover, setShowColumnsPopover] = useState(false);
  const columnsPopoverRef = useRef<HTMLDivElement>(null);

  // Inline Editing (Headers & Cells) & Formula Inspector
  const [inlineEditMode, setInlineEditMode] = useState(false);
  const [showCellFormulas, setShowCellFormulas] = useState(false);
  const [inspectedCell, setInspectedCell] = useState<{
    itemId: string;
    colKey: InspectableFormulaColumnKey;
  } | null>(null);
  const [editingHeaderKey, setEditingHeaderKey] = useState<PriceListColumnKey | null>(null);
  const [editingHeaderDraft, setEditingHeaderDraft] = useState('');
  const cancelHeaderBlurRef = useRef(false);

  const [editingCell, setEditingCell] = useState<{
    itemId: string;
    colKey: InlineEditablePriceColumn;
  } | null>(null);
  const [editingCellDraft, setEditingCellDraft] = useState('');
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const cancelCellBlurRef = useRef(false);

  // Tabs (Sheets) Management Modals
  const [showNewTabModal, setShowNewTabModal] = useState(false);
  const [newTabShortName, setNewTabShortName] = useState('');
  const [newTabFullName, setNewTabFullName] = useState('');
  const [newTabTemplateSector, setNewTabTemplateSector] = useState<PriceSectorKey>('1-INDUSTRIA');
  const [newTabIsLiq, setNewTabIsLiq] = useState(false);
  const [newTabLiqPct, setNewTabLiqPct] = useState(20);

  const [showManageTabsModal, setShowManageTabsModal] = useState(false);
  const [tabRenameDrafts, setTabRenameDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setLocalHiddenCols(config.hiddenColumns || []);
  }, [config.hiddenColumns]);

  useEffect(() => {
    setLocalColumnLabels(config.columnLabels || {});
  }, [config.columnLabels]);

  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (
        showColumnsPopover &&
        columnsPopoverRef.current &&
        !columnsPopoverRef.current.contains(ev.target as Node)
      ) {
        setShowColumnsPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showColumnsPopover]);

  const appearance = config.appearance;
  const actorName =
    userSession.clientData?.fullName ||
    userSession.sellerName ||
    userSession.email ||
    'Admin';

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3800);
  };

  // Ordered & Hidden Sheet Tabs
  const orderedSectors = useMemo(() => getOrderedPriceSectors(config), [config]);
  const hiddenSectorsSet = useMemo(
    () => new Set<string>(config.hiddenSectors || []),
    [config.hiddenSectors]
  );
  const visibleSectors = useMemo(
    () => orderedSectors.filter((k) => !hiddenSectorsSet.has(k)),
    [orderedSectors, hiddenSectorsSet]
  );

  // Lookup map: product code -> Catalog Product
  const catalogByCode = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      const k = (p.code || '').trim().toUpperCase();
      if (k && !map.has(k)) map.set(k, p);
    });
    return map;
  }, [products]);

  // Direct / Freight costs from Costos module (only loaded & visible when canSeeCosts is true)
  const [costExpenses, setCostExpenses] = useState<CRMExpense[]>([]);
  const [costInvoices, setCostInvoices] = useState<ExpenseInvoiceRecord[]>([]);

  useEffect(() => {
    if (!canSeeCosts) {
      setCostExpenses([]);
      setCostInvoices([]);
      return;
    }
    const unsubExp = subscribeToCRMExpenses(setCostExpenses);
    const unsubInv = subscribeToExpenseInvoices(setCostInvoices);
    return () => {
      try {
        unsubExp();
      } catch {}
      try {
        unsubInv();
      } catch {}
    };
  }, [canSeeCosts]);

  const directCostMap = useMemo(() => {
    if (!canSeeCosts) return {};
    if (costExpenses.length === 0 && costInvoices.length === 0) return {};
    const collected = collectEffectiveCostEntries(costExpenses, costInvoices, {
      periodFilter: 'all',
      branchFilter: 'todas',
    });
    if (collected.directEntries.length === 0) return {};
    return resolveAdditiveProductDirectCosts(
      priceItems,
      collected.directEntries,
      'weighted_avg'
    );
  }, [canSeeCosts, costExpenses, costInvoices, priceItems]);

  // Columns visibility logic
  const availableColumns = useMemo(
    () =>
      PRICE_LIST_COLUMN_DEFS.filter(
        (c) => (!c.costOnly || canSeeCosts) && (!c.adminOnly || canEditPrices)
      ),
    [canSeeCosts, canEditPrices]
  );
  const hiddenColsSet = useMemo(() => new Set<PriceListColumnKey>(localHiddenCols), [localHiddenCols]);

  const isColVisible = (colKey: PriceListColumnKey): boolean => {
    const def = PRICE_LIST_COLUMN_DEFS.find((c) => c.key === colKey);
    if (def?.costOnly && !canSeeCosts) return false;
    if (def?.adminOnly && !canEditPrices) return false;
    return !hiddenColsSet.has(colKey);
  };

  const visibleColumnsCount = useMemo(
    () => availableColumns.filter((c) => !hiddenColsSet.has(c.key)).length,
    [availableColumns, hiddenColsSet]
  );

  const persistHiddenColumns = async (next: PriceListColumnKey[]) => {
    setLocalHiddenCols(next);
    if (canEditPrices) {
      await savePricingModuleConfig({ ...config, hiddenColumns: next });
    }
  };

  const toggleColumnVisibility = async (colKey: PriceListColumnKey) => {
    const exists = hiddenColsSet.has(colKey);
    const next = exists
      ? localHiddenCols.filter((k) => k !== colKey)
      : [...localHiddenCols, colKey];
    await persistHiddenColumns(next);
  };

  const handleShowAllColumns = async () => {
    await persistHiddenColumns([]);
    notify('Se volvieron a mostrar todas las columnas.');
  };

  // Row Counts (Active vs Hidden)
  const activeCount = useMemo(
    () => priceItems.filter((it) => !it.hidden).length,
    [priceItems]
  );
  const hiddenItemsCount = useMemo(
    () => priceItems.filter((it) => Boolean(it.hidden)).length,
    [priceItems]
  );

  const itemsMatchingVisibility = useMemo(() => {
    if (visibilityFilter === 'activos') return priceItems.filter((it) => !it.hidden);
    if (visibilityFilter === 'ocultos') return priceItems.filter((it) => Boolean(it.hidden));
    return priceItems;
  }, [priceItems, visibilityFilter]);

  const sectorCounts = useMemo(() => {
    const map: Record<string, number> = {};
    itemsMatchingVisibility.forEach((it) => {
      map[it.sector] = (map[it.sector] || 0) + 1;
    });
    return map;
  }, [itemsMatchingVisibility]);

  const totalSectorCounts = useMemo(() => {
    const map: Record<string, number> = {};
    priceItems.forEach((it) => {
      map[it.sector] = (map[it.sector] || 0) + 1;
    });
    return map;
  }, [priceItems]);

  const supplierOptions = useMemo(() => {
    const set = new Set<string>();
    suppliers.forEach((s) => s.name && set.add(s.name));
    priceItems.forEach((it) => it.supplierName && set.add(it.supplierName));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [suppliers, priceItems]);

  const baseSectorItems = useMemo(() => {
    return itemsMatchingVisibility.filter((it) => {
      if (selectedSector !== 'TODOS' && selectedSector !== 'BUSCADOR' && it.sector !== selectedSector) return false;
      if ((selectedSector === 'TODOS' || selectedSector === 'BUSCADOR') && hiddenSectorsSet.has(it.sector) && (!canEditPrices || visibilityFilter === 'activos')) {
        return false;
      }
      if (selectedSupplierFilter !== 'TODOS' && (it.supplierName || '') !== selectedSupplierFilter) {
        return false;
      }
      if (canEditPrices && catalogStatusFilter !== 'todos') {
        const catProd = catalogByCode.get((it.code || '').trim().toUpperCase());
        if (catalogStatusFilter === 'activos_catalogo' && (!catProd || catProd.inStock === false)) {
          return false;
        }
        if (catalogStatusFilter === 'pausados_catalogo' && (!catProd || catProd.inStock !== false)) {
          return false;
        }
        if (catalogStatusFilter === 'sin_publicar' && Boolean(catProd)) {
          return false;
        }
      }
      return true;
    });
  }, [
    itemsMatchingVisibility,
    selectedSector,
    hiddenSectorsSet,
    canEditPrices,
    visibilityFilter,
    selectedSupplierFilter,
    catalogStatusFilter,
    catalogByCode,
  ]);

  const stalenessCounts = useMemo(() => {
    const counts = {
      todos: baseSectorItems.length,
      fresh: 0,
      gt30: 0,
      gt60: 0,
      gt90: 0,
      gt120: 0,
      sin_fecha: 0,
    };
    const now = new Date();
    baseSectorItems.forEach((it) => {
      const info = getCostStalenessInfo(it.costUpdatedAt, now);
      if (info.days === null) {
        counts.sin_fecha += 1;
      } else {
        if (info.days <= 30) counts.fresh += 1;
        if (info.days > 30) counts.gt30 += 1;
        if (info.days > 60) counts.gt60 += 1;
        if (info.days > 90) counts.gt90 += 1;
        if (info.days > 120) counts.gt120 += 1;
      }
    });
    return counts;
  }, [baseSectorItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    return baseSectorItems.filter((it) => {
      if (canSeeCosts && stalenessFilter !== 'todos') {
        if (!matchesCostStalenessFilter(it.costUpdatedAt, stalenessFilter, now)) return false;
      }
      if (!q) return true;
      return (
        (it.code || '').toLowerCase().includes(q) ||
        (it.name || '').toLowerCase().includes(q) ||
        (it.supplierName || '').toLowerCase().includes(q)
      );
    });
  }, [baseSectorItems, canSeeCosts, stalenessFilter, searchQuery]);

  const outOfSyncFormulaItemsInView = useMemo(() => {
    return filteredItems.filter((it) => isItemOutOfSyncWithFormulas(it, config));
  }, [filteredItems, config]);

  const priceListExcelColumns = useMemo(
    () =>
      buildExcelColumnRegistry<PriceListItem>([
        { key: 'code', label: 'Código', getValue: (it) => it.code || '' },
        { key: 'name', label: 'Artículo', getValue: (it) => it.name || '' },
        {
          key: 'sector',
          label: 'Rubro',
          getValue: (it) =>
            config.sectorRules?.[it.sector]?.shortLabel ||
            DEFAULT_SECTOR_RULES[it.sector]?.shortLabel ||
            it.sector ||
            '',
        },
        { key: 'supplier', label: 'Proveedor', getValue: (it) => it.supplierName || '' },
        {
          key: 'formulaMode',
          label: 'Modo',
          getValue: (it) => (it.useAutoFormula ? 'Auto' : 'Manual'),
        },
        {
          key: 'costo',
          label: 'Costo',
          isNumeric: true,
          getValue: (it) => Number(it.usdCost || it.costo || 0),
        },
        {
          key: 'costUpdatedAt',
          label: 'Últ. Costo',
          getValue: (it) => getCostStalenessInfo(it.costUpdatedAt).formattedDate,
        },
        { key: 'maipu_px_tela', label: 'Px Tela x Mt', isNumeric: true, getValue: (it) => Number(it.fabricPricePerMeter || 0) },
        { key: 'maipu_mts', label: 'Mts', isNumeric: true, getValue: (it) => Number(it.fabricMeters || 0) },
        { key: 'maipu_costura', label: 'Costura', isNumeric: true, getValue: (it) => Number(it.sewingCost || 0) },
        { key: 'transnet_lt250', label: 'U$S <250', isNumeric: true, getValue: (it) => Number(it.usdLt250 || 0) },
        { key: 'transnet_gt250', label: 'U$S >250', isNumeric: true, getValue: (it) => Number(it.usdGt250 || 0) },
        { key: 'publico', label: 'Público', isNumeric: true, getValue: (it) => Number(it.publico || 0) },
        { key: 'lista', label: 'Lista', isNumeric: true, getValue: (it) => Number(it.lista || 0) },
        { key: 'lista1', label: 'Lista 1 (+8%)', isNumeric: true, getValue: (it) => Number(it.lista1 || 0) },
        { key: 'empresa', label: 'Empresa', isNumeric: true, getValue: (it) => Number(it.empresa || 0) },
        { key: 'empSinIva', label: 'Emp s/IVA', isNumeric: true, getValue: (it) => Number(it.empSinIva || 0) },
        { key: 'mayorSinIva', label: 'Mayor s/IVA', isNumeric: true, getValue: (it) => Number(it.mayorSinIva || 0) },
        { key: 'trabajo', label: 'Trabajo', isNumeric: true, getValue: (it) => Number(it.trabajo || 0) },
        {
          key: 'promo',
          label: 'Promo / Stock',
          isNumeric: true,
          getValue: (it) => Number(it.promoLista || it.lista || 0),
        },
        {
          key: 'catalog',
          label: 'Catálogo Web',
          getValue: (it) => {
            const catProd = catalogByCode.get((it.code || '').trim().toUpperCase());
            if (!catProd) return 'Sin publicar';
            return catProd.inStock === false ? 'Pausado' : 'Activo';
          },
        },
      ]),
    [config.sectorRules, catalogByCode]
  );

  const priceListTable = useExcelTableFilters(filteredItems, priceListExcelColumns, {
    variant: 'dark',
  });

  const displayedRows = useMemo(() => priceListTable.rows.slice(0, 300), [priceListTable.rows]);

  // Clear invalid selections when items change
  useEffect(() => {
    const validIds = new Set(priceItems.map((i) => i.id));
    setSelectedIds((prev) => {
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [priceItems]);

  // Fast Checkbox Row Selection (supports Shift+Click range)
  const handleToggleRowSelect = (
    itemId: string,
    rowIndex: number,
    event?: React.MouseEvent<HTMLInputElement>
  ) => {
    const isShift = Boolean(event?.shiftKey);
    const next = new Set(selectedIds);
    const willSelect = !next.has(itemId);

    if (isShift && lastCheckedIndexRef.current !== null) {
      const start = Math.min(lastCheckedIndexRef.current, rowIndex);
      const end = Math.max(lastCheckedIndexRef.current, rowIndex);
      for (let i = start; i <= end; i++) {
        const row = displayedRows[i];
        if (!row) continue;
        if (willSelect) next.add(row.id);
        else next.delete(row.id);
      }
    } else {
      if (willSelect) next.add(itemId);
      else next.delete(itemId);
    }

    lastCheckedIndexRef.current = rowIndex;
    setSelectedIds(next);
  };

  const allDisplayedSelected =
    displayedRows.length > 0 && displayedRows.every((r) => selectedIds.has(r.id));

  const handleToggleSelectAllDisplayed = () => {
    const next = new Set(selectedIds);
    if (allDisplayedSelected) {
      displayedRows.forEach((r) => next.delete(r.id));
    } else {
      displayedRows.forEach((r) => next.add(r.id));
    }
    setSelectedIds(next);
  };

  const handleSelectAllFiltered = () => {
    const next = new Set<string>();
    priceListTable.rows.forEach((r) => next.add(r.id));
    setSelectedIds(next);
  };

  // Bulk Actions: Hide / Show / Move Tab
  const handleBulkToggleHidden = async (hide: boolean) => {
    if (selectedIds.size === 0) return;
    setBulkProcessing(true);
    try {
      const targets = priceItems
        .filter((it) => selectedIds.has(it.id))
        .map((it) => ({
          ...it,
          hidden: hide,
          updatedBy: actorName,
        }));
      if (targets.length === 0) return;

      const res = await savePriceListItemsBatch(
        targets,
        `${hide ? 'Ocultados' : 'Mostrados'} ${targets.length} artículos en Listas de Precios.`
      );
      if (res.success) {
        setSelectedIds(new Set());
        notify(
          hide
            ? `Se ocultaron ${res.count} artículos (podés verlos o restaurarlos en "Ocultos").`
            : `Se restauraron ${res.count} artículos a la lista activa.`
        );
      } else {
        notify(`Error al actualizar visibilidad: ${res.error}`);
      }
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleToggleSingleHidden = async (item: PriceListItem) => {
    const nextHidden = !item.hidden;
    const res = await savePriceListItem({
      ...item,
      hidden: nextHidden,
      updatedBy: actorName,
    });
    if (res.success) {
      notify(
        nextHidden
          ? `Artículo ${item.code} ocultado de la vista activa.`
          : `Artículo ${item.code} restaurado a la vista activa.`
      );
    } else {
      notify(`Error: ${res.error}`);
    }
  };

  const handleBulkMoveSector = async () => {
    if (selectedIds.size === 0 || !bulkMoveTargetSector) return;
    const targetRule =
      config.sectorRules?.[bulkMoveTargetSector] ||
      DEFAULT_SECTOR_RULES[bulkMoveTargetSector] ||
      DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
    setBulkProcessing(true);
    try {
      const targets = priceItems
        .filter((it) => selectedIds.has(it.id))
        .map((it) => {
          const moved: PriceListItem = {
            ...it,
            sector: bulkMoveTargetSector,
            sectorCode: targetRule.sectorCode,
            updatedBy: actorName,
          };
          return it.useAutoFormula ? recalculatePriceListItem(moved, config) : moved;
        });

      const res = await savePriceListItemsBatch(
        targets,
        `Movidos ${targets.length} artículos a pestaña "${targetRule.shortLabel}".`
      );
      if (res.success) {
        setSelectedIds(new Set());
        setBulkMoveTargetSector('');
        notify(`Se movieron ${res.count} artículos a "${targetRule.shortLabel}".`);
      } else {
        notify(`Error moviendo artículos: ${res.error}`);
      }
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleBulkActivateFormulas = async (targets: PriceListItem[], scopeLabel: string) => {
    if (!canEditPrices || targets.length === 0) return;
    setActivatingFormulas(true);
    setBulkProcessing(true);
    try {
      const nowIso = new Date().toISOString();
      const updated = targets
        .filter((it) => hasItemCostInputs(it))
        .map((it) =>
          recalculateItemFromCostOnly(it, config, {
            nowIso,
            updatedBy: actorName,
          })
        );
      if (updated.length === 0) {
        notify('Ningún artículo seleccionado tiene Costo cargado para recalcular.');
        return;
      }
      const res = await savePriceListItemsBatch(
        updated,
        `Recálculo 100% automático desde Costos (${scopeLabel}: ${updated.length} artículos)`
      );
      if (res.success) {
        void syncPriceListItemsToSalesBase(updated, config);
        setSelectedIds(new Set());
        notify(
          `Recalculados ${res.count} artículos desde sus Costos (${scopeLabel}). Todas las columnas siguen ahora las fórmulas del rubro.`
        );
      } else {
        notify(`Error recalculando desde Costos: ${res.error}`);
      }
    } finally {
      setActivatingFormulas(false);
      setBulkProcessing(false);
    }
  };

  const handleToggleRowAutoFormula = async (item: PriceListItem) => {
    if (!canEditPrices) return;
    const nextAuto = !item.useAutoFormula;
    const nowIso = new Date().toISOString();
    const nextItem = nextAuto
      ? recalculateItemFromCostOnly(item, config, { nowIso, updatedBy: actorName })
      : {
          ...item,
          useAutoFormula: false,
          updatedAt: nowIso,
          updatedBy: actorName,
        };
    const res = await savePriceListItem(nextItem);
    if (res.success) {
      void syncPriceListItemsToSalesBase([nextItem], config);
      notify(
        nextAuto
          ? `Fórmulas automáticas ACTIVADAS en ${item.code} (todas las columnas recalculadas desde Costo).`
          : `${item.code} pasado a modo Manual (excepción puntual: permite editar columnas a mano).`
      );
    } else {
      notify(`Error cambiando modo: ${res.error}`);
    }
  };

  const globalSyncPriceColumn = useMemo(() => resolveSyncPriceColumn(config), [config]);
  const globalSyncColMeta = useMemo(
    () => getSyncPriceColumnMeta(globalSyncPriceColumn),
    [globalSyncPriceColumn]
  );
  const isSpecificSectorView = selectedSector !== 'TODOS' && selectedSector !== 'BUSCADOR';
  const syncPriceColumn = useMemo(
    () =>
      isSpecificSectorView
        ? resolveSyncPriceColumnForSector(config, selectedSector)
        : globalSyncPriceColumn,
    [config, isSpecificSectorView, selectedSector, globalSyncPriceColumn]
  );
  const isActiveSectorCustomSync = useMemo(
    () =>
      isSpecificSectorView &&
      isSyncablePriceColumn(config.sectorRules?.[selectedSector]?.syncPriceColumn),
    [config, isSpecificSectorView, selectedSector]
  );
  const customSyncSectorsCount = useMemo(
    () => countCustomSyncPriceSectors(config),
    [config]
  );
  const syncColMeta = useMemo(() => getSyncPriceColumnMeta(syncPriceColumn), [syncPriceColumn]);

  const handleChangeSyncPriceColumn = async (rawValue: string) => {
    if (!canEditPrices) return;

    if (isSpecificSectorView) {
      const targetSector = selectedSector as PriceSectorKey;
      const baseRule =
        config.sectorRules?.[targetSector] ||
        DEFAULT_SECTOR_RULES[targetSector] ||
        DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
      const currentOverride = isSyncablePriceColumn(baseRule.syncPriceColumn)
        ? baseRule.syncPriceColumn
        : '';
      if (rawValue === currentOverride) return;

      const nextRule: PricingSectorRule = { ...baseRule };
      let nextHiddenCols = config.hiddenColumns || [];
      if (rawValue === '') {
        delete nextRule.syncPriceColumn;
      } else if (isSyncablePriceColumn(rawValue)) {
        nextRule.syncPriceColumn = rawValue;
        nextHiddenCols = nextHiddenCols.filter((k) => k !== rawValue);
      } else {
        return;
      }

      const nextConfig: PricingModuleConfig = {
        ...config,
        hiddenColumns: nextHiddenCols,
        sectorRules: {
          ...config.sectorRules,
          [targetSector]: nextRule,
        },
      };

      const res = await savePricingModuleConfig(nextConfig);
      if (res.success) {
        const sectorItems = priceItems.filter((it) => it.sector === targetSector);
        if (sectorItems.length > 0) {
          void syncPriceListItemsToSalesBase(sectorItems, nextConfig);
        }
        const effectiveCol = resolveSyncPriceColumnForSector(nextConfig, targetSector);
        const effectiveMeta = getSyncPriceColumnMeta(effectiveCol);
        const sectorTitle = baseRule.shortLabel || targetSector;
        notify(
          rawValue === ''
            ? `Lista "${sectorTitle}" volvió a heredar el Precio Lista general ("${effectiveMeta.label}").`
            : `Lista "${sectorTitle}": Precio Lista ahora toma de "${effectiveMeta.label}" (Catálogo, Buscador, Cotizador y Ventas).`
        );
      } else {
        notify(`Error guardando columna de lista: ${res.error}`);
      }
      return;
    }

    if (!isSyncablePriceColumn(rawValue) || rawValue === globalSyncPriceColumn) return;
    const nextCol = rawValue;
    const nextHiddenCols = (config.hiddenColumns || []).filter((k) => k !== nextCol);
    const nextConfig: PricingModuleConfig = {
      ...config,
      syncPriceColumn: nextCol,
      hiddenColumns: nextHiddenCols,
    };
    const res = await savePricingModuleConfig(nextConfig);
    if (res.success) {
      if (priceItems.length > 0) {
        void syncPriceListItemsToSalesBase(priceItems, nextConfig);
      }
      const nextMeta = getSyncPriceColumnMeta(nextCol);
      notify(
        `Precio Lista general actualizado (origen: "${nextMeta.label}"). Las listas con columna propia mantienen su configuración.`
      );
    } else {
      notify(`Error guardando columna sincronizada: ${res.error}`);
    }
  };

  // Single & Bulk Catalog Activation / Deactivation (direct from Panel de Control Price Lists)
  const handleToggleSingleCatalog = (item: PriceListItem) => {
    if (!canEditPrices) return;
    const existing = catalogByCode.get((item.code || '').trim().toUpperCase());
    const currentlyActive = Boolean(existing && existing.inStock !== false);
    const { updatedProducts, createdCount, activatedCount, deactivatedCount } =
      applyCatalogActivationToProducts([item], !currentlyActive, products, config);
    onSyncCatalogProducts(updatedProducts);
    const syncedVal = getSyncedItemPrice(item, config);

    if (createdCount > 0) {
      notify(
        `"${item.code} - ${item.name}" publicado y activado en el Catálogo Público (Precio Lista: $${syncedVal.toLocaleString('es-AR')}).`
      );
    } else if (activatedCount > 0) {
      notify(`"${item.code}" reactivado en el Catálogo Público con Precio Lista actualizado.`);
    } else if (deactivatedCount > 0) {
      notify(`"${item.code}" desactivado del Catálogo Público (oculto para clientes).`);
    }
  };

  const handleBulkCatalogActivation = (activate: boolean) => {
    if (!canEditPrices || selectedIds.size === 0) return;
    const targets = priceItems.filter((it) => selectedIds.has(it.id));
    if (targets.length === 0) return;
    const { updatedProducts, createdCount, activatedCount, deactivatedCount } =
      applyCatalogActivationToProducts(targets, activate, products, config);
    onSyncCatalogProducts(updatedProducts);
    setSelectedIds(new Set());

    if (activate) {
      const parts: string[] = [];
      if (activatedCount > 0) parts.push(`${activatedCount} reactivados`);
      if (createdCount > 0) parts.push(`${createdCount} publicados nuevos`);
      const colSummary =
        !isSpecificSectorView && customSyncSectorsCount > 0
          ? 'según cada lista'
          : syncColMeta.label;
      notify(
        parts.length > 0
          ? `Catálogo actualizado: ${parts.join(' y ')} (Precio Lista: ${colSummary}).`
          : 'Los artículos seleccionados ya estaban activos en el Catálogo.'
      );
    } else {
      notify(
        deactivatedCount > 0
          ? `Se desactivaron ${deactivatedCount} artículos del Catálogo Público.`
          : 'Ninguno de los seleccionados estaba activo en el Catálogo.'
      );
    }
  };

  // Sheet Tabs Management
  const handleHideSector = async (secKey: PriceSectorKey) => {
    if (!canEditPrices) return;
    const nextHidden = Array.from(new Set([...(config.hiddenSectors || []), secKey]));
    const res = await savePricingModuleConfig({ ...config, hiddenSectors: nextHidden });
    if (res.success) {
      if (selectedSector === secKey) {
        setSelectedSector('BUSCADOR');
      }
      const label = config.sectorRules?.[secKey]?.shortLabel || DEFAULT_SECTOR_RULES[secKey]?.shortLabel || secKey;
      notify(`Pestaña "${label}" ocultada (restaurable desde "Pestañas").`);
    } else {
      notify(`Error ocultando pestaña: ${res.error}`);
    }
  };

  const handleToggleSectorHidden = async (secKey: PriceSectorKey) => {
    if (!canEditPrices) return;
    const current = config.hiddenSectors || [];
    const isHidden = current.includes(secKey);
    const nextHidden = isHidden
      ? current.filter((k) => k !== secKey)
      : [...current, secKey];
    const res = await savePricingModuleConfig({ ...config, hiddenSectors: nextHidden });
    if (res.success && !isHidden && selectedSector === secKey) {
      setSelectedSector('BUSCADOR');
    }
  };

  const handleCreateCustomTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPrices) return;
    const shortName = newTabShortName.trim();
    if (!shortName) {
      notify('Ingresá un nombre para la nueva pestaña.');
      return;
    }

    const slug = shortName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
    const newKey: PriceSectorKey = `TAB_${slug || 'HOJA'}_${Date.now().toString().slice(-4)}`;

    const baseRule =
      config.sectorRules?.[newTabTemplateSector] ||
      DEFAULT_SECTOR_RULES[newTabTemplateSector] ||
      DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
    const maxCode = orderedSectors.reduce((max, k) => {
      const r = config.sectorRules?.[k] || DEFAULT_SECTOR_RULES[k];
      return Math.max(max, Number(r?.sectorCode || 0));
    }, 13);

    const newRule: PricingSectorRule = {
      ...baseRule,
      sector: newKey,
      sectorCode: maxCode + 1,
      label: newTabFullName.trim() || shortName,
      shortLabel: shortName,
      isCustom: true,
      isLiquidacion: newTabIsLiq,
      listaMode: newTabIsLiq ? 'promo_discount' : baseRule.listaMode,
      defaultDiscountPct: newTabIsLiq ? newTabLiqPct : undefined,
    };

    const nextConfig: PricingModuleConfig = {
      ...config,
      sectorRules: {
        ...config.sectorRules,
        [newKey]: newRule,
      },
      sectorOrder: [...orderedSectors, newKey],
    };

    const res = await savePricingModuleConfig(nextConfig);
    if (res.success) {
      setShowNewTabModal(false);
      setNewTabShortName('');
      setNewTabFullName('');
      setNewTabIsLiq(false);
      setSelectedSector(newKey);
      notify(`Pestaña "${shortName}" creada y lista para usar.`);
    } else {
      notify(`Error creando pestaña: ${res.error}`);
    }
  };

  const handleMoveTabOrder = async (secKey: PriceSectorKey, dir: -1 | 1) => {
    const idx = orderedSectors.indexOf(secKey);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= orderedSectors.length) return;
    const nextOrder = [...orderedSectors];
    const [removed] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, removed);
    await savePricingModuleConfig({ ...config, sectorOrder: nextOrder });
  };

  const handleSaveTabRename = async (secKey: PriceSectorKey) => {
    const nextShort = (tabRenameDrafts[secKey] || '').trim();
    if (!nextShort) return;
    const currentRule =
      config.sectorRules?.[secKey] ||
      DEFAULT_SECTOR_RULES[secKey] ||
      DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
    const res = await savePricingModuleConfig({
      ...config,
      sectorRules: {
        ...config.sectorRules,
        [secKey]: {
          ...currentRule,
          shortLabel: nextShort,
          label: currentRule.isCustom ? nextShort : currentRule.label,
        },
      },
    });
    if (res.success) {
      notify(`Pestaña renombrada a "${nextShort}".`);
    }
  };

  const handleDeleteCustomTab = async (secKey: PriceSectorKey) => {
    const rule = config.sectorRules?.[secKey];
    if (!rule?.isCustom) return;
    const count = totalSectorCounts[secKey] || 0;
    if (count > 0) {
      notify(
        `Esta pestaña tiene ${count} artículos. Movelos o eliminalos antes de borrar la pestaña (o simplemente ocultala).`
      );
      return;
    }
    const nextRules = { ...config.sectorRules };
    delete nextRules[secKey];
    const nextOrder = orderedSectors.filter((k) => k !== secKey);
    const nextHidden = (config.hiddenSectors || []).filter((k) => k !== secKey);
    const res = await savePricingModuleConfig({
      ...config,
      sectorRules: nextRules,
      sectorOrder: nextOrder,
      hiddenSectors: nextHidden,
    });
    if (res.success) {
      if (selectedSector === secKey) setSelectedSector('BUSCADOR');
      notify(`Pestaña "${rule.shortLabel}" eliminada.`);
    }
  };

  const handleOpenNewItem = () => {
    const sector: PriceSectorKey =
      selectedSector === 'TODOS' || selectedSector === 'BUSCADOR'
        ? visibleSectors[0] || '1-INDUSTRIA'
        : selectedSector;
    const rule =
      config.sectorRules?.[sector] ||
      DEFAULT_SECTOR_RULES[sector] ||
      DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
    setEditingItem({
      id: '',
      code: '',
      name: '',
      sector,
      sectorCode: rule.sectorCode,
      supplierId: '',
      supplierName: suppliers[0]?.name || 'Pampero Central',
      costo: 0,
      publico: 0,
      lista: 0,
      lista1: 0,
      empresa: 0,
      empSinIva: 0,
      mayorSinIva: 0,
      useAutoFormula: true,
      fabricMeters: sector === 'MAIPU' ? 1.5 : undefined,
      fabricPricePerMeter: sector === 'MAIPU' ? 0 : undefined,
      sewingCost: sector === 'MAIPU' ? 0 : undefined,
      talleresExtraCost: sector === 'MAIPU' ? 650 : undefined,
      usdCost: sector === 'TRANSNET' ? 0 : undefined,
      usdLt250: sector === 'TRANSNET' ? 0 : undefined,
      usdGt250: sector === 'TRANSNET' ? 0 : undefined,
      kgPerUnit: sector === 'TRANSNET' ? 20 : undefined,
      discountPct: rule.isLiquidacion ? rule.defaultDiscountPct || 30 : undefined,
      syncWithCatalog: true,
      hidden: false,
      updatedAt: new Date().toISOString(),
      updatedBy: userSession.email || userSession.name,
    });
  };

  const handleEditFormChange = (patch: Partial<PriceListItem>) => {
    setEditingItem((prev) => {
      if (!prev) return prev;
      const touchedCost =
        'costo' in patch ||
        'fabricMeters' in patch ||
        'fabricPricePerMeter' in patch ||
        'sewingCost' in patch ||
        'talleresExtraCost' in patch ||
        'usdCost' in patch;
      const enablingAuto = patch.useAutoFormula === true;
      const merged: PriceListItem = {
        ...prev,
        ...patch,
        ...(touchedCost
          ? {
              useAutoFormula: true,
              manualColumnLocks: undefined,
              costUpdatedAt: new Date().toISOString(),
            }
          : {}),
        ...(enablingAuto ? { manualColumnLocks: undefined } : {}),
      };
      return recalculatePriceListItem(merged, config);
    });
  };

  const handleSaveEditingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editingItem.code.trim() || !editingItem.name.trim()) {
      notify('Completá Código y Nombre del artículo.');
      return;
    }
    const finalItem = editingItem.useAutoFormula
      ? recalculateItemFromCostOnly(editingItem, config, { updatedBy: actorName })
      : recalculatePriceListItem(editingItem, config);
    const res = await savePriceListItem(finalItem);
    if (res.success) {
      void syncPriceListItemsToSalesBase([finalItem], config);
      setEditingItem(null);
      notify(`Artículo ${finalItem.code} guardado y recalculado correctamente.`);
    } else {
      notify(`Error guardando artículo: ${res.error}`);
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(true);
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseWorkbookToPriceListItems(
        buf,
        config,
        suppliers,
        userSession.email || userSession.name || 'Admin',
        {
          costOnlyMode: true,
          fallbackSector: isSpecificSectorView ? (selectedSector as PriceSectorKey) : undefined,
          existingItems: priceItems,
        }
      );

      if (parsed.items.length === 0) {
        notify(
          'No se detectaron artículos con Costo válido. Si subís una planilla simple (Código + Costo), seleccioná primero la pestaña del rubro o asegurate de que los códigos ya existan.'
        );
        return;
      }

      const existingNames = new Set(suppliers.map((s) => s.name.trim().toLowerCase()));
      for (const supName of parsed.suppliersDetected) {
        if (!existingNames.has(supName.trim().toLowerCase())) {
          await savePriceSupplier({
            id: `SUP-${supName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}-${Date.now()}`,
            name: supName,
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          existingNames.add(supName.trim().toLowerCase());
        }
      }

      const batchRes = await savePriceListItemsBatch(
        parsed.items,
        `Importación Excel Solo Costos (${parsed.items.length} artículos: ${parsed.updatedCount} actualizados, ${parsed.createdCount} nuevos · fórmulas aplicadas).`
      );
      if (batchRes.success) {
        void syncPriceListItemsToSalesBase(parsed.items, config);
        notify(
          `Costos cargados (${parsed.updatedCount} actualizados · ${parsed.createdCount} nuevos): todas las demás columnas se calcularon automáticamente con las fórmulas del rubro.`
        );
      } else {
        notify(`Error guardando importación: ${batchRes.error}`);
      }
    } catch (err: any) {
      notify(`No se pudo leer el Excel: ${err?.message || String(err)}`);
    } finally {
      setImportingExcel(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportFromCatalog = async () => {
    const existingCodes = new Set(priceItems.map((i) => i.code.trim().toUpperCase()));
    const missing = products.filter((p) => p.code && !existingCodes.has(p.code.trim().toUpperCase()));

    if (missing.length === 0) {
      notify('Todos los productos actuales del Catálogo ya están cargados en Listas de Precios.');
      return;
    }

    const nowIso = new Date().toISOString();
    const newItems: PriceListItem[] = missing.map((p, idx) => {
      const sector = inferSectorFromCatalogProduct(p);
      const rule =
        config.sectorRules?.[sector] ||
        DEFAULT_SECTOR_RULES[sector] ||
        DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
      const lista = Math.round(Number(p.price || 0));
      const estCosto =
        lista > 0 && rule.listaMult > 0
          ? Math.round(
              lista /
                (rule.listaMode === 'publico_mult'
                  ? rule.publicoMult * rule.listaMult
                  : rule.listaMult)
            )
          : 0;
      return recalculatePriceListItem(
        {
          id: `PLI-${sector}-${p.code.replace(/[^a-zA-Z0-9_-]/g, '_')}-${idx}`,
          code: p.code.trim().toUpperCase(),
          name: p.name,
          sector,
          sectorCode: rule.sectorCode,
          supplierName: 'Pampero Central',
          costo: estCosto,
          publico: Math.round(lista / 1.21),
          lista,
          lista1: Math.round(lista * (1 + (rule.lista1Recargo || 0.08))),
          empresa: Math.round(Number(p.corporatePrice || lista * 0.9)),
          empSinIva: Math.round(Number(p.corporatePrice ? p.corporatePrice / 1.21 : lista * 0.72)),
          mayorSinIva: Math.round(lista * 0.65),
          useAutoFormula: estCosto > 0,
          syncWithCatalog: true,
          hidden: false,
          updatedAt: nowIso,
          updatedBy: userSession.email || 'Admin',
        },
        config
      );
    });

    const res = await savePriceListItemsBatch(
      newItems,
      `Importados ${newItems.length} artículos desde Catálogo Público.`
    );
    if (res.success) {
      notify(`Se incorporaron ${res.count} productos del Catálogo Público a las Listas de Precios.`);
    }
  };

  const handleOpenCatalogSync = () => {
    const matches = buildCatalogPriceSyncPreview(priceItems, products, config);
    setSyncMatches(matches);
    setShowSyncModal(true);
  };

  const handleConfirmCatalogSync = () => {
    const changed = syncMatches.filter((m) => m.changed);
    const syncSourceLabel =
      customSyncSectorsCount > 0 ? 'Precio Lista por lista' : globalSyncColMeta.label;
    if (changed.length === 0) {
      setShowSyncModal(false);
      notify(`El Catálogo Público ya tiene los mismos precios (${syncSourceLabel}) que tus listas.`);
      return;
    }
    const updatedProducts = applyListPricesToCatalogProducts(changed, products);
    onSyncCatalogProducts(updatedProducts);
    setShowSyncModal(false);
    notify(
      `Sincronizado: se actualizó el precio (${syncSourceLabel}) de ${changed.length} artículos en el Catálogo Público.`
    );
  };

  const activeSectorRule =
    selectedSector !== 'TODOS' && selectedSector !== 'BUSCADOR'
      ? config.sectorRules?.[selectedSector] || DEFAULT_SECTOR_RULES[selectedSector]
      : undefined;

  const isMaipuView = selectedSector === 'MAIPU';
  const isTransnetView = selectedSector === 'TRANSNET';
  const isTrabajoView =
    selectedSector === '1-INDUSTRIA' ||
    selectedSector === '2-RURAL' ||
    selectedSector === 'TODOS';
  const isLiqView =
    selectedSector === 'LIQ_INVIERNO' ||
    selectedSector === 'LIQ_VERANO' ||
    selectedSector === 'WEEK_SALE' ||
    selectedSector === 'LIQ_CALZADO' ||
    Boolean(activeSectorRule?.isLiquidacion);

  const getColLabel = (colKey: PriceListColumnKey, defaultLabel: string) =>
    resolvePriceColumnLabel(colKey, defaultLabel, localColumnLabels, syncPriceColumn);

  const syncColDisplayLabel = getColLabel(syncPriceColumn, syncColMeta.label);

  const startHeaderEdit = (colKey: PriceListColumnKey, defaultLabel: string) => {
    if (!canEditPrices) return;
    cancelHeaderBlurRef.current = false;
    setEditingCell(null);
    setEditingHeaderKey(colKey);
    setEditingHeaderDraft(getColLabel(colKey, defaultLabel));
  };

  const cancelHeaderEdit = () => {
    cancelHeaderBlurRef.current = true;
    setEditingHeaderKey(null);
    setEditingHeaderDraft('');
  };

  const commitHeaderEdit = async (colKey: PriceListColumnKey, defaultLabel: string) => {
    if (cancelHeaderBlurRef.current) {
      cancelHeaderBlurRef.current = false;
      return;
    }
    const draft = editingHeaderDraft;
    setEditingHeaderKey(null);
    const effectiveDefault = resolvePriceColumnLabel(colKey, defaultLabel, undefined, syncPriceColumn);
    const prevLabel = getColLabel(colKey, defaultLabel);
    const nextLabels = buildUpdatedColumnLabels(localColumnLabels, colKey, draft, effectiveDefault);
    const nextLabel = resolvePriceColumnLabel(colKey, defaultLabel, nextLabels, syncPriceColumn);
    if (nextLabel === prevLabel) return;

    setLocalColumnLabels(nextLabels);
    const res = await savePricingModuleConfig({ ...config, columnLabels: nextLabels });
    if (res.success) {
      notify(`Título de columna actualizado a "${nextLabel}".`);
    } else {
      setLocalColumnLabels(config.columnLabels || {});
      notify(`Error guardando título: ${res.error}`);
    }
  };

  const startCellEdit = (
    item: PriceListItem,
    colKey: InlineEditablePriceColumn,
    initialValue: string
  ) => {
    if (!canEditPrices) return;
    cancelCellBlurRef.current = false;
    setEditingHeaderKey(null);
    setEditingCell({ itemId: item.id, colKey });
    setEditingCellDraft(initialValue);
  };

  const cancelCellEdit = () => {
    cancelCellBlurRef.current = true;
    setEditingCell(null);
    setEditingCellDraft('');
  };

  const commitCellEdit = async (
    item: PriceListItem,
    colKey: InlineEditablePriceColumn,
    explicitValue?: string,
    navOptions?: { advanceNextRow?: boolean; rowIndex?: number }
  ) => {
    if (cancelCellBlurRef.current) {
      cancelCellBlurRef.current = false;
      return;
    }
    const rawVal = explicitValue !== undefined ? explicitValue : editingCellDraft;
    setEditingCell(null);

    const isCostColumn = isCostInputColumn(colKey);

    const result = applyInlineCellEdit(item, colKey, rawVal, config, {
      isTransnetView,
      updatedBy: actorName,
      autoRecalcOnCostEdit: true,
      clearLocksOnCostEdit: true,
      lockDerivedColumnsInAutoMode: true,
    });
    if (result.error) {
      notify(result.error);
      return;
    }

    // Excel-like Enter advance to next row's same cost column
    if (
      navOptions?.advanceNextRow &&
      isCostColumn &&
      typeof navOptions.rowIndex === 'number'
    ) {
      const nextRow = displayedRows[navOptions.rowIndex + 1];
      if (nextRow) {
        const nextRaw =
          colKey === 'costo'
            ? String(isTransnetView && nextRow.usdCost ? nextRow.usdCost : nextRow.costo ?? 0)
            : colKey === 'maipu_px_tela'
              ? String(nextRow.fabricPricePerMeter ?? 0)
              : colKey === 'maipu_mts'
                ? String(nextRow.fabricMeters ?? '')
                : String(nextRow.sewingCost ?? 0);
        setTimeout(() => startCellEdit(nextRow, colKey, nextRaw), 0);
      }
    }

    if (!result.changed) return;

    const cellKey = `${item.id}:${colKey}`;
    setSavingCellKey(cellKey);
    try {
      const res = await savePriceListItem(result.updatedItem);
      if (res.success) {
        if (result.syncNeeded) {
          void syncPriceListItemsToSalesBase([result.updatedItem], config);
        }
        notify(
          isCostColumn
            ? `Costo actualizado en ${result.updatedItem.code} · todas las columnas recalculadas con fórmulas y fecha registrada.`
            : `Celda actualizada en ${result.updatedItem.code}.`
        );
      } else {
        notify(`Error guardando celda: ${res.error}`);
      }
    } finally {
      setSavingCellKey(null);
    }
  };

  const formulasVisibleInCells = canEditPrices && (showCellFormulas || inlineEditMode);

  const inspectedCellMeta = useMemo(() => {
    if (!canEditPrices || !inspectedCell) return null;
    const item = priceItems.find((it) => it.id === inspectedCell.itemId);
    if (!item) return null;
    const info = describePriceCellFormula(item, inspectedCell.colKey, config);
    const storedValue =
      inspectedCell.colKey === 'promo'
        ? Number(item.promoLista ?? item.lista ?? 0)
        : Number((item as unknown as Record<string, unknown>)[inspectedCell.colKey] ?? 0);
    const isOutOfSync =
      info.expectedValue !== undefined &&
      Math.abs(Math.round(storedValue) - Math.round(info.expectedValue)) > 1;
    return {
      item,
      colKey: inspectedCell.colKey,
      colLabel: FORMULA_COL_LABELS[inspectedCell.colKey] || inspectedCell.colKey,
      info,
      storedValue: Math.round(storedValue),
      isOutOfSync,
    };
  }, [canEditPrices, inspectedCell, priceItems, config]);

  // Mantener cuerpo de columna limpio (sin pintar toda la columna de verde; solo se destaca la celda del título)
  const getPriceCellClass = (_colKey: SyncablePriceColumnKey, fallbackClass: string) =>
    fallbackClass;

  const renderEditableCell = ({
    item,
    colKey,
    displayNode,
    rawEditValue,
    tdClassName = '',
    align = 'left',
    isSectorSelect = false,
    rowIndex,
    isLocked = false,
  }: {
    item: PriceListItem;
    colKey: InlineEditablePriceColumn;
    displayNode: React.ReactNode;
    rawEditValue: string;
    tdClassName?: string;
    align?: 'left' | 'right';
    isSectorSelect?: boolean;
    rowIndex?: number;
    isLocked?: boolean;
  }) => {
    const isDerivedAutoReadOnly =
      isDerivedPriceColumn(colKey) && item.useAutoFormula !== false;
    const isCostCol = isCostInputColumn(colKey);
    const isFormulaCol = INSPECTABLE_FORMULA_COLS.has(colKey);
    const cellCanEdit = canEditPrices && !isDerivedAutoReadOnly;
    const isEditingThis =
      cellCanEdit && editingCell?.itemId === item.id && editingCell?.colKey === colKey;
    const isSavingThis = savingCellKey === `${item.id}:${colKey}`;
    const isInspectedThis =
      canEditPrices &&
      isFormulaCol &&
      inspectedCell?.itemId === item.id &&
      inspectedCell?.colKey === colKey;
    const cellFormulaInfo =
      formulasVisibleInCells && isFormulaCol
        ? describePriceCellFormula(item, colKey as InspectableFormulaColumnKey, config)
        : null;
    const showFormulaSubtitle =
      !isEditingThis &&
      Boolean(cellFormulaInfo) &&
      (colKey !== 'costo' || Boolean(cellFormulaInfo?.isFormulaDriven));

    return (
      <td
        className={`py-2 px-2.5 ${tdClassName} ${
          isInspectedThis
            ? 'ring-2 ring-inset ring-[#18231C] bg-blue-50/70'
            : cellCanEdit
              ? inlineEditMode || isCostCol
                ? 'cursor-text hover:bg-amber-100/75 hover:outline-1 hover:outline-[#FDB813]/80'
                : 'cursor-default hover:bg-[#FAF8F5]'
              : canEditPrices && isFormulaCol
                ? 'cursor-pointer hover:bg-blue-50/60'
                : ''
        } ${isSavingThis ? 'opacity-60' : ''}`}
        title={
          canEditPrices
            ? cellFormulaInfo
              ? `${cellFormulaInfo.detailedFormula}${
                  isDerivedAutoReadOnly
                    ? '\n(Clic para inspeccionar en la barra fx · Editá el Costo para actualizar)'
                    : ''
                }`
              : isDerivedAutoReadOnly
                ? 'Calculado automáticamente desde Costo con las fórmulas del rubro. Hacé clic para ver su fórmula en la barra fx.'
                : isLocked
                  ? 'Celda con valor manual viejo. Al editar el Costo o recalcular se normaliza con la fórmula.'
                  : isCostCol
                    ? 'Hacé clic o doble clic para cargar el Costo (Enter baja a la fila siguiente y recalcula todas las columnas automáticamente)'
                    : inlineEditMode
                      ? 'Clic para editar esta celda'
                      : 'Doble clic para editar esta celda'
            : undefined
        }
        onDoubleClick={() => {
          if (canEditPrices && isFormulaCol) {
            setInspectedCell({
              itemId: item.id,
              colKey: colKey as InspectableFormulaColumnKey,
            });
          }
          if (!cellCanEdit || isEditingThis) return;
          startCellEdit(item, colKey, rawEditValue);
        }}
        onClick={() => {
          if (canEditPrices && isFormulaCol) {
            setInspectedCell({
              itemId: item.id,
              colKey: colKey as InspectableFormulaColumnKey,
            });
          }
          if (!cellCanEdit || isEditingThis) return;
          if (!inlineEditMode && !isCostCol) return;
          startCellEdit(item, colKey, rawEditValue);
        }}
      >
        {isEditingThis ? (
          isSectorSelect ? (
            <select
              autoFocus
              aria-label={`Editar rubro de ${item.code}`}
              value={editingCellDraft}
              onChange={(e) => {
                const val = e.target.value;
                setEditingCellDraft(val);
                commitCellEdit(item, colKey, val);
              }}
              onBlur={() => commitCellEdit(item, colKey)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelCellEdit();
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className="w-full min-w-[125px] px-1.5 py-1 bg-white border-2 border-[#18231C] rounded-xs text-[11px] font-bold text-[#18231C] focus:outline-none"
            >
              {orderedSectors.map((sec) => {
                const rule = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                return (
                  <option key={sec} value={sec}>
                    {rule?.shortLabel || sec}
                  </option>
                );
              })}
            </select>
          ) : (
            <input
              type="text"
              autoFocus
              aria-label={`Editar ${colKey} de ${item.code}`}
              value={editingCellDraft}
              onChange={(e) => setEditingCellDraft(e.target.value)}
              onBlur={() => commitCellEdit(item, colKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitCellEdit(item, colKey, undefined, {
                    advanceNextRow: true,
                    rowIndex,
                  });
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelCellEdit();
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full min-w-[72px] px-1.5 py-0.5 bg-white border-2 border-[#18231C] rounded-xs text-xs font-semibold text-[#18231C] focus:outline-none ${
                align === 'right' ? 'text-right font-mono tabular-nums' : 'text-left'
              }`}
            />
          )
        ) : (
          <div className={align === 'right' ? 'flex flex-col items-end' : ''}>
            {isLocked ? (
              <div className="inline-flex items-center justify-end gap-1 w-full">
                <Lock className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                {displayNode}
              </div>
            ) : (
              displayNode
            )}
            {showFormulaSubtitle && cellFormulaInfo && (
              <span
                className={`mt-0.5 block text-[9px] font-mono leading-tight whitespace-nowrap ${
                  cellFormulaInfo.isCustomOrLocked
                    ? 'text-amber-700 font-bold'
                    : cellFormulaInfo.isFormulaDriven
                      ? 'text-emerald-700 font-medium'
                      : 'text-[#6F6860]'
                }`}
              >
                {cellFormulaInfo.shortFormula}
              </span>
            )}
          </div>
        )}
      </td>
    );
  };

  const renderColumnHeader = (
    colKey: PriceListColumnKey,
    defaultLabel: string,
    extraClass = ''
  ) => {
    const isSyncedCol = colKey === syncPriceColumn;
    const displayLabel = getColLabel(colKey, defaultLabel);
    const isEditingThis = canEditPrices && editingHeaderKey === colKey;

    return (
      <th
        className={`py-2.5 px-2.5 group whitespace-nowrap transition-colors ${
          isSyncedCol
            ? 'bg-[#FDB813] text-[#18231C] border-x border-[#18231C]/20'
            : ''
        } ${extraClass} ${isSyncedCol ? '!text-[#18231C]' : ''}`}
      >
        <div
          className={`flex flex-col ${
            extraClass.includes('text-right')
              ? 'items-end'
              : extraClass.includes('text-center')
                ? 'items-center'
                : 'items-start'
          }`}
        >
          {isEditingThis ? (
            <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                type="text"
                autoFocus
                aria-label={`Editar título de columna ${displayLabel}`}
                value={editingHeaderDraft}
                onChange={(e) => setEditingHeaderDraft(e.target.value)}
                onBlur={() => commitHeaderEdit(colKey, defaultLabel)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitHeaderEdit(colKey, defaultLabel);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelHeaderEdit();
                  }
                }}
                placeholder={defaultLabel}
                className="w-28 px-1.5 py-0.5 bg-white text-[#18231C] border-2 border-[#18231C] rounded-xs text-[11px] font-bold normal-case focus:outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  commitHeaderEdit(colKey, defaultLabel);
                }}
                aria-label="Guardar título de columna"
                className="p-0.5 rounded-xs bg-[#18231C] text-[#FDB813] hover:brightness-110 cursor-pointer"
              >
                <Check className="w-3 h-3" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  cancelHeaderEdit();
                }}
                aria-label="Cancelar edición de título"
                className="p-0.5 rounded-xs bg-white/80 text-[#18231C] hover:bg-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1">
              <span
                onDoubleClick={() => startHeaderEdit(colKey, defaultLabel)}
                onClick={() => {
                  if (inlineEditMode) startHeaderEdit(colKey, defaultLabel);
                }}
                title={
                  canEditPrices
                    ? inlineEditMode
                      ? 'Clic para renombrar este título'
                      : 'Doble clic para renombrar este título'
                    : undefined
                }
                className={
                  canEditPrices
                    ? `cursor-pointer ${
                        isSyncedCol
                          ? 'font-black underline decoration-[#18231C]/35 underline-offset-2'
                          : 'hover:text-[#FDB813]'
                      }`
                    : isSyncedCol
                      ? 'font-black'
                      : ''
                }
              >
                {displayLabel}
              </span>
              {canEditPrices && (
                <button
                  type="button"
                  onClick={() => startHeaderEdit(colKey, defaultLabel)}
                  aria-label={`Renombrar columna ${displayLabel}`}
                  title={`Editar título "${displayLabel}"`}
                  className={`transition-opacity cursor-pointer p-0.5 ${
                    inlineEditMode ? 'opacity-90' : 'opacity-0 group-hover:opacity-100'
                  } ${isSyncedCol ? 'text-[#18231C]/80 hover:text-[#18231C]' : 'hover:text-[#FDB813]'}`}
                >
                  <Edit3 className="w-2.5 h-2.5" />
                </button>
              )}
              {canEditPrices && !isSyncedCol && (
                <button
                  type="button"
                  onClick={() => toggleColumnVisibility(colKey)}
                  title={`Ocultar columna "${displayLabel}"`}
                  className="opacity-35 group-hover:opacity-100 hover:text-[#FDB813] transition-opacity cursor-pointer p-0.5"
                >
                  <EyeOff className="w-3 h-3" />
                </button>
              )}
              <ExcelColumnFilterButton
                {...priceListTable.getHeaderProps(colKey, {
                  label: displayLabel,
                  variant: isSyncedCol ? 'light' : 'dark',
                  align: extraClass.includes('text-right')
                    ? 'right'
                    : extraClass.includes('text-center')
                      ? 'center'
                      : 'left',
                })}
              />
            </div>
          )}
          {isSyncedCol && !isEditingThis && (
            <span className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.2 rounded-xs bg-[#18231C] text-[#FDB813] text-[8px] font-black uppercase tracking-wider">
              <RefreshCw className="w-2.5 h-2.5" />
              <span>Sincronizada</span>
            </span>
          )}
        </div>
      </th>
    );
  };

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

      {/* Action & Filter Toolbar */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="p-4 rounded-xs border space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
              Libro Maestro de Precios por Rubro ({activeCount} activos
              {hiddenItemsCount > 0 ? ` · ${hiddenItemsCount} ocultos` : ''})
            </h2>
            <p className="text-xs text-[#6F6860]">
              Solo cargá los <strong className="text-[#B9522F]">Costos</strong> (en tabla, pegado rápido o Excel): todas las columnas se calculan automáticamente con las fórmulas del rubro y sincronizan{' '}
              <strong className="text-[#18231C]">{syncColDisplayLabel}</strong> hacia Catálogo y Ventas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportPriceListToExcel(priceListTable.rows)}
              className="px-3 py-2 bg-[#FAF8F5] hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar Excel
            </button>

            {canEditPrices && (
              <>
                <button
                  type="button"
                  onClick={() => setShowExpressModal(true)}
                  className="px-3 py-2 bg-[#18231C] hover:brightness-110 text-[#FDB813] border border-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                  title="Pegá 2 columnas (Código + Costo) o aplicá un % rápido sin re-subir el Excel completo"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Actualizar Costos Rápido
                </button>

                {selectedSector !== 'BUSCADOR' && outOfSyncFormulaItemsInView.length > 0 && (
                  <button
                    type="button"
                    disabled={activatingFormulas}
                    onClick={() =>
                      handleBulkActivateFormulas(
                        outOfSyncFormulaItemsInView,
                        selectedSector === 'TODOS'
                          ? 'Todos los rubros'
                          : activeSectorRule?.shortLabel || selectedSector
                      )
                    }
                    className="px-3 py-2 bg-blue-600 hover:bg-blue-700 border border-blue-700 text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-2xs"
                    title="Recalcula automáticamente todas las columnas desde el Costo con las fórmulas del rubro (limpia valores fijos/desfasados)"
                  >
                    <Calculator className={`w-3.5 h-3.5 ${activatingFormulas ? 'animate-spin' : ''}`} />
                    Recalcular desde Costos ({outOfSyncFormulaItemsInView.length})
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importingExcel}
                  onClick={() => fileInputRef.current?.click()}
                  title="Subí el Excel multi-hoja o una planilla simple de Código + Costo: solo toma los Costos y calcula todas las demás columnas automáticamente con tus fórmulas"
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {importingExcel ? 'Calculando...' : 'Importar Costos (Excel)'}
                </button>

                <button
                  type="button"
                  onClick={handleImportFromCatalog}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  Traer del Catálogo
                </button>

                <button
                  type="button"
                  onClick={handleOpenCatalogSync}
                  className="px-3 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-400 text-amber-950 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {customSyncSectorsCount > 0
                    ? 'Sync Precio Lista → Catálogo'
                    : `Sync ${syncColMeta.shortLabel} → Catálogo`}
                </button>

                <button
                  type="button"
                  onClick={handleOpenNewItem}
                  style={{ backgroundColor: appearance.buttonBgColor, color: appearance.buttonTextColor }}
                  className="px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo Artículo
                </button>
              </>
            )}
          </div>
        </div>

        {/* Excel-style Sheet Tabs Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#DCD4C9]/70">
          <button
            type="button"
            onClick={() => setSelectedSector('BUSCADOR')}
            className={`px-3 py-1.5 rounded-xs border text-[11px] font-black uppercase whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
              selectedSector === 'BUSCADOR'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Buscador Rápido</span>
          </button>

          {canEditPrices && (
            <button
              type="button"
              onClick={() => setSelectedSector('TODOS')}
              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold uppercase whitespace-nowrap cursor-pointer ${
                selectedSector === 'TODOS'
                  ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
              }`}
            >
              Todos ({itemsMatchingVisibility.length})
            </button>
          )}

          {visibleSectors.map((secKey) => {
            const rule = config.sectorRules?.[secKey] || DEFAULT_SECTOR_RULES[secKey];
            const count = sectorCounts[secKey] || 0;
            const active = selectedSector === secKey;
            const sectorCustomCol = isSyncablePriceColumn(rule?.syncPriceColumn)
              ? getSyncPriceColumnMeta(rule.syncPriceColumn).shortLabel
              : null;
            return (
              <div
                key={secKey}
                className={`inline-flex items-center rounded-xs border text-[11px] font-bold uppercase whitespace-nowrap group ${
                  active
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedSector(secKey)}
                  title={
                    sectorCustomCol
                      ? `${rule?.label || secKey} · Precio Lista propio: ${sectorCustomCol}`
                      : rule?.label || secKey
                  }
                  className="px-2.5 py-1.5 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>
                    {rule?.shortLabel || secKey} ({count})
                  </span>
                  {sectorCustomCol && (
                    <span
                      className={`px-1 py-0.2 rounded-xs text-[9px] font-black tracking-tight ${
                        active
                          ? 'bg-[#FDB813] text-[#18231C]'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {sectorCustomCol}
                    </span>
                  )}
                </button>
                {canEditPrices && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleHideSector(secKey);
                    }}
                    title={`Ocultar pestaña "${rule?.shortLabel || secKey}"`}
                    className={`pr-2 pl-0.5 py-1.5 cursor-pointer opacity-40 group-hover:opacity-100 transition-opacity ${
                      active ? 'hover:text-white' : 'hover:text-[#B9522F]'
                    }`}
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {canEditPrices && (
            <>
              <button
                type="button"
                onClick={() => setShowNewTabModal(true)}
                className="px-2.5 py-1.5 rounded-xs border border-dashed border-[#18231C]/50 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-950 text-[11px] font-black uppercase whitespace-nowrap flex items-center gap-1 cursor-pointer"
                title="Agregar nueva pestaña / hoja al libro de precios"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva Pestaña
              </button>

              <button
                type="button"
                onClick={() => {
                  const initialDrafts: Record<string, string> = {};
                  orderedSectors.forEach((k) => {
                    const r = config.sectorRules?.[k] || DEFAULT_SECTOR_RULES[k];
                    initialDrafts[k] = r?.shortLabel || k;
                  });
                  setTabRenameDrafts(initialDrafts);
                  setShowManageTabsModal(true);
                }}
                className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold uppercase whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                  hiddenSectorsSet.size > 0
                    ? 'bg-amber-50 border-amber-400 text-amber-950 hover:bg-amber-100'
                    : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#4A453F] hover:bg-neutral-100'
                }`}
                title="Mostrar, ocultar, reordenar o renombrar pestañas"
              >
                <FolderCog className="w-3.5 h-3.5" />
                Pestañas{hiddenSectorsSet.size > 0 ? ` (${hiddenSectorsSet.size} ocultas)` : ''}
              </button>
            </>
          )}
        </div>

        {/* Search, Supplier, Visibility & Column Visibility Controls (solo en vistas de tabla) */}
        {selectedSector !== 'BUSCADOR' && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6F6860]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código, artículo o proveedor..."
              className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
            />
          </div>

          <select
            value={selectedSupplierFilter}
            onChange={(e) => setSelectedSupplierFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
          >
            <option value="TODOS">Todos los Proveedores</option>
            {supplierOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {canEditPrices && (
            <select
              value={catalogStatusFilter}
              onChange={(e) => setCatalogStatusFilter(e.target.value as CatalogStatusFilter)}
              className="px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
            >
              <option value="todos">Catálogo: Todos</option>
              <option value="activos_catalogo">En Catálogo (Activos)</option>
              <option value="pausados_catalogo">En Catálogo (Pausados)</option>
              <option value="sin_publicar">Sin publicar en Catálogo</option>
            </select>
          )}

          {/* Row Visibility Segmented Toggle (only in Admin Panel edit mode) */}
          {canEditPrices && (
            <div className="inline-flex rounded-xs border border-[#DCD4C9] overflow-hidden bg-[#FAF8F5]">
              <button
                type="button"
                onClick={() => setVisibilityFilter('activos')}
                className={`px-2.5 py-2 text-[11px] font-bold uppercase cursor-pointer ${
                  visibilityFilter === 'activos'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#4A453F] hover:bg-neutral-200/60'
                }`}
              >
                Activos ({activeCount})
              </button>
              <button
                type="button"
                onClick={() => setVisibilityFilter('ocultos')}
                className={`px-2.5 py-2 text-[11px] font-bold uppercase border-l border-[#DCD4C9] cursor-pointer flex items-center gap-1 ${
                  visibilityFilter === 'ocultos'
                    ? 'bg-[#B9522F] text-white'
                    : 'text-[#4A453F] hover:bg-neutral-200/60'
                }`}
              >
                <EyeOff className="w-3 h-3" />
                Ocultos ({hiddenItemsCount})
              </button>
              <button
                type="button"
                onClick={() => setVisibilityFilter('todos')}
                className={`px-2.5 py-2 text-[11px] font-bold uppercase border-l border-[#DCD4C9] cursor-pointer ${
                  visibilityFilter === 'todos'
                    ? 'bg-[#18231C] text-white'
                    : 'text-[#4A453F] hover:bg-neutral-200/60'
                }`}
              >
                Todos ({priceItems.length})
              </button>
            </div>
          )}

          {/* Columns Checklist Popover */}
          <div className="relative" ref={columnsPopoverRef}>
            <button
              type="button"
              onClick={() => setShowColumnsPopover((prev) => !prev)}
              className={`px-3 py-2 rounded-xs border text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer ${
                visibleColumnsCount < availableColumns.length
                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#18231C] hover:bg-neutral-100'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Columnas ({visibleColumnsCount}/{availableColumns.length})
            </button>

            {showColumnsPopover && (
              <div className="absolute right-0 mt-1.5 w-64 bg-white border-2 border-[#18231C] rounded-xs shadow-2xl z-40 overflow-hidden">
                <div className="px-3 py-2 bg-[#18231C] text-white flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider">
                    Mostrar / Ocultar Columnas
                  </span>
                  <button
                    type="button"
                    onClick={handleShowAllColumns}
                    className="text-[10px] font-bold text-[#FDB813] hover:underline cursor-pointer"
                  >
                    Mostrar Todas
                  </button>
                </div>
                <div className="p-2 max-h-72 overflow-y-auto divide-y divide-[#DCD4C9]/50 text-xs">
                  {availableColumns.map((col) => {
                    const checked = !hiddenColsSet.has(col.key);
                    const isSyncedCol = col.key === syncPriceColumn;
                    const displayColName = getColLabel(col.key, col.label);
                    return (
                      <label
                        key={col.key}
                        className={`flex items-center justify-between py-1.5 px-1.5 cursor-pointer ${
                          isSyncedCol ? 'bg-amber-50/90' : 'hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <span className="font-semibold text-[#18231C] flex items-center gap-1.5">
                          <span>{displayColName}</span>
                          {isSyncedCol && (
                            <span className="px-1 py-0.2 bg-[#FDB813] text-[#18231C] rounded-xs text-[9px] font-black uppercase">
                              Sync
                            </span>
                          )}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleColumnVisibility(col.key)}
                          className="accent-[#18231C] w-3.5 h-3.5"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Semáforo de Antigüedad de Costos (igual a Google Sheets) */}
        {canSeeCosts && selectedSector !== 'BUSCADOR' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] flex items-center gap-1 mr-1">
              <Clock className="w-3 h-3 text-[#B9522F]" />
              Antigüedad de Costo:
            </span>
            {(
              [
                { key: 'todos', label: 'Todos', count: stalenessCounts.todos, dotHex: null },
                { key: 'fresh', label: '≤30d', count: stalenessCounts.fresh, dotHex: '#C6EFCE' },
                { key: 'gt30', label: '>30d', count: stalenessCounts.gt30, dotHex: '#A9D18E' },
                { key: 'gt60', label: '>60d', count: stalenessCounts.gt60, dotHex: '#FFE699' },
                { key: 'gt90', label: '>90d', count: stalenessCounts.gt90, dotHex: '#FDC38B' },
                { key: 'gt120', label: '>120d', count: stalenessCounts.gt120, dotHex: '#FFCCCC' },
                { key: 'sin_fecha', label: 'Sin fecha', count: stalenessCounts.sin_fecha, dotHex: null },
              ] as Array<{ key: CostStalenessFilterKey; label: string; count: number; dotHex: string | null }>
            ).map((chip) => {
              const active = stalenessFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setStalenessFilter(chip.key)}
                  className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
                  }`}
                >
                  {chip.dotHex && (
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-xs border border-black/20 shrink-0"
                      style={{ backgroundColor: chip.dotHex }}
                    />
                  )}
                  <span>{chip.label}</span>
                  <span className="font-mono opacity-80">({chip.count})</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Fast Bulk Selection Action Bar */}
        {selectedSector !== 'BUSCADOR' && canEditPrices && selectedIds.size > 0 && (
          <div className="p-2.5 bg-[#18231C] text-white rounded-xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-0.5 bg-[#FDB813] text-[#18231C] font-black rounded-xs font-mono tabular-nums">
                {selectedIds.size} seleccionados
              </span>
              {priceListTable.rows.length > displayedRows.length && selectedIds.size < priceListTable.rows.length && (
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="text-[11px] font-bold text-[#FDB813] underline cursor-pointer"
                >
                  Seleccionar todos los {priceListTable.rows.length} filtrados
                </button>
              )}
              <span className="text-[11px] text-[#DCD4C9] hidden sm:inline">
                (Tip: usá Shift+Clic para marcar un rango rápido)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() =>
                  handleBulkActivateFormulas(
                    priceItems.filter((it) => selectedIds.has(it.id)),
                    `${selectedIds.size} seleccionados`
                  )
                }
                className="px-2.5 py-1.5 bg-blue-600 hover:brightness-110 text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Calculator className="w-3.5 h-3.5" />
                Recalcular desde Costos
              </button>

              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => handleBulkCatalogActivation(true)}
                className="px-2.5 py-1.5 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                Activar en Catálogo
              </button>

              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => handleBulkCatalogActivation(false)}
                className="px-2.5 py-1.5 bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                Desactivar Catálogo
              </button>

              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => handleBulkToggleHidden(true)}
                className="px-2.5 py-1.5 bg-[#B9522F] hover:brightness-110 text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Ocultar
              </button>

              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => handleBulkToggleHidden(false)}
                className="px-2.5 py-1.5 bg-emerald-600 hover:brightness-110 text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-3.5 h-3.5" />
                Mostrar
              </button>

              <div className="inline-flex items-center gap-1 bg-white/10 px-1.5 py-1 rounded-xs">
                <FolderOutput className="w-3.5 h-3.5 text-[#FDB813]" />
                <select
                  value={bulkMoveTargetSector}
                  onChange={(e) => setBulkMoveTargetSector(e.target.value)}
                  className="bg-transparent text-white text-[11px] font-bold focus:outline-none max-w-[140px]"
                >
                  <option value="" className="text-[#18231C]">
                    Mover a pestaña...
                  </option>
                  {orderedSectors.map((sec) => {
                    const rule = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                    return (
                      <option key={sec} value={sec} className="text-[#18231C]">
                        {rule?.shortLabel || sec}
                      </option>
                    );
                  })}
                </select>
                {bulkMoveTargetSector && (
                  <button
                    type="button"
                    disabled={bulkProcessing}
                    onClick={handleBulkMoveSector}
                    className="px-2 py-0.5 bg-[#FDB813] text-[#18231C] rounded-xs text-[10px] font-black uppercase cursor-pointer"
                  >
                    Mover
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2 py-1.5 border border-white/30 hover:bg-white/10 rounded-xs text-[11px] font-bold uppercase cursor-pointer"
              >
                Limpiar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Vista Buscador Rápido o Planilla por Rubro */}
      {selectedSector === 'BUSCADOR' ? (
        <QuickPriceLookupPanel
          priceItems={priceItems}
          config={config}
          hiddenSectorsSet={hiddenSectorsSet}
          canSeeCosts={canSeeCosts}
          canEditPrices={canEditPrices}
          isColVisible={isColVisible}
          onEditItem={canEditPrices ? (item) => setEditingItem({ ...item }) : undefined}
        />
      ) : (
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="rounded-xs border overflow-hidden"
      >
        {/* Referencia visual limpia (solo título destacado) + selector de columna sincronizada por lista + edición rápida */}
        <div className="px-3.5 py-2.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#18231C]">
            <span
              aria-hidden="true"
              className="w-3.5 h-3.5 rounded-xs bg-[#FDB813] border border-[#18231C]/30 shrink-0 inline-block"
            />
            <span className="font-semibold text-[#4A453F]">
              {isSpecificSectorView
                ? `Precio Lista en ${activeSectorRule?.shortLabel || selectedSector}:`
                : 'Precio Lista General (listas sin columna propia):'}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black uppercase tracking-wider">
              <RefreshCw className="w-3 h-3" />
              <span>
                {syncColMeta.label}
                {syncColDisplayLabel !== syncColMeta.label ? ` → ${syncColDisplayLabel}` : ''}
              </span>
            </span>
            {isSpecificSectorView ? (
              <span
                className={`px-1.5 py-0.5 rounded-xs text-[10px] font-black uppercase border ${
                  isActiveSectorCustomSync
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-white text-[#6F6860] border-[#DCD4C9]'
                }`}
              >
                {isActiveSectorCustomSync ? 'Columna propia de esta lista' : 'Hereda General'}
              </span>
            ) : (
              customSyncSectorsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-black uppercase bg-emerald-50 text-emerald-900 border border-emerald-300">
                  {customSyncSectorsCount}{' '}
                  {customSyncSectorsCount === 1 ? 'lista con columna propia' : 'listas con columna propia'}
                </span>
              )
            )}
          </div>

          {canEditPrices && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCellFormulas((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  formulasVisibleInCells
                    ? 'bg-emerald-700 text-white border-emerald-800'
                    : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                }`}
                title="Mostrá las fórmulas exactas debajo de cada precio dentro de las celdas y abrí la barra fx para auditar"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>
                  {formulasVisibleInCells ? 'Fórmulas en celdas: ON' : 'Ver Fórmulas (fx)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInlineEditMode((prev) => {
                    const next = !prev;
                    if (!next) {
                      setEditingCell(null);
                      setEditingHeaderKey(null);
                    }
                    return next;
                  });
                }}
                className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  inlineEditMode
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                }`}
                title="Activá para editar Costos y títulos con un solo clic y ver las fórmulas de cada celda"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{inlineEditMode ? 'Edición rápida: ACTIVA' : 'Editar celdas y títulos'}</span>
              </button>

              {onOpenRulesTab && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenRulesTab(isSpecificSectorView ? (selectedSector as PriceSectorKey) : undefined)
                  }
                  className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-[#ECE5DC] text-[#18231C] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Abrir Control y Simulador de Fórmulas del rubro en Reglas & Multiplicadores"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#B9522F]" />
                  <span>Controlar Fórmulas</span>
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="pricing-sync-column-select"
                  className="text-[11px] font-bold uppercase tracking-wider text-[#4A453F] whitespace-nowrap"
                >
                  {isSpecificSectorView
                    ? `Precio Lista (${activeSectorRule?.shortLabel || selectedSector}):`
                    : 'Precio Lista (General):'}
                </label>
                <select
                  id="pricing-sync-column-select"
                  aria-label={
                    isSpecificSectorView
                      ? `Columna Precio Lista para ${activeSectorRule?.shortLabel || selectedSector}`
                      : 'Columna Precio Lista general'
                  }
                  value={isSpecificSectorView ? (isActiveSectorCustomSync ? syncPriceColumn : '') : globalSyncPriceColumn}
                  onChange={(e) => handleChangeSyncPriceColumn(e.target.value)}
                  className={`px-2.5 py-1.5 rounded-xs text-xs font-bold cursor-pointer focus:outline-none ${
                    isActiveSectorCustomSync
                      ? 'bg-emerald-50 border-2 border-emerald-600 text-emerald-950'
                      : 'bg-white border border-[#18231C]/40 text-[#18231C] focus:border-[#18231C]'
                  }`}
                >
                  {isSpecificSectorView && (
                    <option value="">Usar general ({globalSyncColMeta.label})</option>
                  )}
                  {SYNCABLE_PRICE_COLUMNS.map((col) => (
                    <option key={col.key} value={col.key}>
                      {col.label}
                      {isSpecificSectorView
                        ? isActiveSectorCustomSync && col.key === syncPriceColumn
                          ? ' (Propia · Activa)'
                          : ''
                        : col.key === globalSyncPriceColumn
                          ? ' (General · Activa)'
                          : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Barra de Fórmulas estilo Excel (fx) para auditar cualquier celda en Modo Edición */}
        {canEditPrices && (formulasVisibleInCells || inspectedCellMeta) && (
          <div className="px-3.5 py-2 bg-[#F4F7F4] border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-mono italic font-black text-[11px] shrink-0">
                fx
              </span>
              {inspectedCellMeta ? (
                <>
                  <span className="font-mono font-black text-[#18231C] bg-white px-1.5 py-0.5 rounded-xs border border-[#DCD4C9] shrink-0">
                    {inspectedCellMeta.item.code} · {inspectedCellMeta.colLabel}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-xs text-[10px] font-black uppercase border shrink-0 ${
                      inspectedCellMeta.info.isCustomOrLocked
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    }`}
                  >
                    {inspectedCellMeta.info.sourceLabel}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#18231C] break-all">
                    {inspectedCellMeta.info.detailedFormula}
                  </span>
                  {inspectedCellMeta.isOutOfSync && inspectedCellMeta.info.expectedValue !== undefined && (
                    <span className="px-1.5 py-0.5 rounded-xs bg-amber-100 text-amber-950 border border-amber-400 text-[10px] font-black shrink-0">
                      Guardado: {formatArs(inspectedCellMeta.storedValue)} ≠ Fórmula:{' '}
                      {formatArs(inspectedCellMeta.info.expectedValue)}
                    </span>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#18231C]">
                  {isSpecificSectorView && activeSectorRule ? (
                    <span className="font-mono font-bold text-emerald-900">
                      {activeSectorRule.shortLabel}: Púb = Costo × {activeSectorRule.publicoMult} ·{' '}
                      Lista ={' '}
                      {activeSectorRule.listaMode === 'publico_mult'
                        ? `Púb × ${activeSectorRule.listaMult}`
                        : `Costo × ${activeSectorRule.listaMult}`}{' '}
                      · Lista 1 = Lista +{' '}
                      {Number(
                        ((activeSectorRule.lista1Recargo ?? config.lista1Recargo ?? 0.08) * 100).toFixed(2)
                      )}
                      % · Emp s/IVA = Costo × {activeSectorRule.empSinIvaMult} · Mayor = Costo ×{' '}
                      {activeSectorRule.mayorSinIvaMult}
                    </span>
                  ) : (
                    <span className="font-semibold text-emerald-950">
                      Fórmulas visibles dentro de cada celda.
                    </span>
                  )}
                  <span className="text-[#6F6860]">
                    · Hacé clic en cualquier celda de precio para auditar el cálculo exacto.
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenRulesTab && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenRulesTab(
                      inspectedCellMeta?.item.sector ||
                        (isSpecificSectorView ? (selectedSector as PriceSectorKey) : undefined)
                    )
                  }
                  className="px-2 py-1 rounded-xs bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-900 text-[10px] font-black uppercase tracking-wider cursor-pointer"
                >
                  Editar fórmulas del rubro
                </button>
              )}
              {inspectedCellMeta && (
                <button
                  type="button"
                  onClick={() => setInspectedCell(null)}
                  className="p-1 rounded-xs text-[#6F6860] hover:text-[#18231C] hover:bg-white cursor-pointer"
                  title="Limpiar celda seleccionada"
                  aria-label="Limpiar celda seleccionada"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FileSpreadsheet className="w-10 h-10 text-[#B9522F] mx-auto" />
            <h3 className="text-sm font-black uppercase text-[#18231C]">
              {visibilityFilter === 'ocultos'
                ? 'No hay artículos ocultos en esta pestaña'
                : 'No hay artículos cargados en esta vista'}
            </h3>
            <p className="text-xs text-[#6F6860] max-w-lg mx-auto">
              {visibilityFilter === 'ocultos'
                ? 'Cuando ocultes artículos de la lista, aparecerán acá para que puedas restaurarlos cuando quieras.'
                : 'Podés subir directamente el archivo Excel completo exportado desde tu Google Sheet, traer tus artículos desde el Catálogo Público o crear un artículo nuevo.'}
            </p>
            {canEditPrices && visibilityFilter !== 'ocultos' && (
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-[#18231C] text-[#FDB813] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  Subir Excel Completo (.XLSX)
                </button>
                <button
                  type="button"
                  onClick={handleImportFromCatalog}
                  className="px-4 py-2 bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  Traer Artículos del Catálogo
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <ExcelTableFilterBar table={priceListTable} totalCount={filteredItems.length} />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
              <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                <tr>
                  {canEditPrices && (
                    <th className="py-2.5 px-2.5 w-8 text-center">
                      <input
                        type="checkbox"
                        checked={allDisplayedSelected}
                        onChange={handleToggleSelectAllDisplayed}
                        title="Seleccionar todos los visibles (o usá Shift+Clic en filas)"
                        className="accent-[#FDB813] w-3.5 h-3.5 cursor-pointer"
                      />
                    </th>
                  )}
                  {isColVisible('code') && renderColumnHeader('code', 'Código')}
                  {isColVisible('name') && renderColumnHeader('name', 'Artículo')}
                  {isColVisible('sector') && renderColumnHeader('sector', 'Rubro')}
                  {isColVisible('supplier') && renderColumnHeader('supplier', 'Proveedor')}
                  {canEditPrices && isColVisible('formulaMode') &&
                    renderColumnHeader('formulaMode', 'Modo', 'text-center')}
                  {isColVisible('costo') &&
                    renderColumnHeader(
                      'costo',
                      isMaipuView ? 'Costo Taller' : isTransnetView ? 'U$S Costo' : 'Costo',
                      'text-right text-amber-300'
                    )}
                  {isMaipuView && isColVisible('maipu_px_tela') &&
                    renderColumnHeader('maipu_px_tela', 'Px Tela x Mt', 'text-right')}
                  {isMaipuView && isColVisible('maipu_mts') &&
                    renderColumnHeader('maipu_mts', 'Mts', 'text-right')}
                  {isMaipuView && isColVisible('maipu_costura') &&
                    renderColumnHeader('maipu_costura', 'Costura', 'text-right')}
                  {isTransnetView && isColVisible('transnet_lt250') &&
                    renderColumnHeader('transnet_lt250', 'U$S <250', 'text-right')}
                  {isTransnetView && isColVisible('transnet_gt250') &&
                    renderColumnHeader('transnet_gt250', 'U$S >250', 'text-right')}
                  {isColVisible('publico') && renderColumnHeader('publico', 'Público', 'text-right')}
                  {isColVisible('lista') && renderColumnHeader('lista', 'Lista', 'text-right')}
                  {isColVisible('lista1') && renderColumnHeader('lista1', 'Lista 1 (+8%)', 'text-right')}
                  {isColVisible('empresa') && renderColumnHeader('empresa', 'Empresa', 'text-right')}
                  {isColVisible('empSinIva') && renderColumnHeader('empSinIva', 'Emp s/IVA', 'text-right')}
                  {isColVisible('mayorSinIva') && renderColumnHeader('mayorSinIva', 'Mayor s/IVA', 'text-right')}
                  {isTrabajoView && isColVisible('trabajo') &&
                    renderColumnHeader('trabajo', 'Trabajo', 'text-right')}
                  {isLiqView && isColVisible('promo') &&
                    renderColumnHeader('promo', 'Promo / Stock', 'text-right')}
                  {canSeeCosts && isColVisible('costUpdatedAt') &&
                    renderColumnHeader('costUpdatedAt', 'Últ. Costo', 'text-center')}
                  {canEditPrices && isColVisible('catalog') &&
                    renderColumnHeader('catalog', 'Catálogo Web', 'text-center text-emerald-300')}
                  {canEditPrices && <th className="py-2.5 px-2.5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD4C9]">
                {displayedRows.map((item, idx) => {
                  const checked = selectedIds.has(item.id);
                  const sectorLabel =
                    config.sectorRules?.[item.sector]?.shortLabel ||
                    DEFAULT_SECTOR_RULES[item.sector]?.shortLabel ||
                    item.sector;
                  return (
                    <tr
                      key={item.id}
                      className={`${
                        checked
                          ? 'bg-amber-50/70'
                          : item.hidden
                            ? 'bg-neutral-100/80 opacity-70'
                            : 'hover:bg-[#FAF8F5]'
                      }`}
                    >
                      {canEditPrices && (
                        <td className="py-2 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            onClick={(ev) => handleToggleRowSelect(item.id, idx, ev)}
                            className="accent-[#18231C] w-3.5 h-3.5 cursor-pointer"
                          />
                        </td>
                      )}
                      {isColVisible('code') &&
                        renderEditableCell({
                          item,
                          colKey: 'code',
                          rawEditValue: item.code || '',
                          tdClassName: 'font-mono font-bold text-[#B9522F] whitespace-nowrap',
                          displayNode: <span>{item.code}</span>,
                        })}
                      {isColVisible('name') &&
                        renderEditableCell({
                          item,
                          colKey: 'name',
                          rawEditValue: item.name || '',
                          tdClassName: 'font-semibold text-[#18231C] min-w-[200px]',
                          displayNode: (
                            <>
                              <span>{item.name}</span>
                              {item.hidden && (
                                <span className="ml-2 px-1.5 py-0.5 bg-neutral-200 text-neutral-700 border border-neutral-300 rounded-xs text-[9px] font-black uppercase">
                                  Oculto
                                </span>
                              )}
                            </>
                          ),
                        })}
                      {isColVisible('sector') &&
                        renderEditableCell({
                          item,
                          colKey: 'sector',
                          rawEditValue: item.sector,
                          isSectorSelect: true,
                          tdClassName: 'text-[10px] font-bold uppercase text-[#6F6860] whitespace-nowrap',
                          displayNode: <span>{sectorLabel}</span>,
                        })}
                      {isColVisible('supplier') &&
                        renderEditableCell({
                          item,
                          colKey: 'supplier',
                          rawEditValue: item.supplierName || '',
                          tdClassName: 'text-[11px] text-[#4A453F] whitespace-nowrap',
                          displayNode: <span>{item.supplierName || '—'}</span>,
                        })}
                      {canEditPrices && isColVisible('formulaMode') && (() => {
                        const hasCustomOverrides =
                          Boolean(item.formulaOverrides && Object.keys(item.formulaOverrides).length > 0) ||
                          Boolean(
                            item.manualColumnLocks &&
                              Object.values(item.manualColumnLocks).some(Boolean)
                          );
                        return (
                          <td className="py-2 px-2 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleRowAutoFormula(item)}
                              title={
                                item.useAutoFormula
                                  ? 'Fórmula automática ACTIVA (clic para pasar a Manual)'
                                  : 'Modo Manual (clic para activar fórmula automática y recalcular desde Costo)'
                              }
                              className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${
                                item.useAutoFormula
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                  : 'bg-neutral-100 border-neutral-300 text-neutral-600 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900'
                              }`}
                            >
                              {item.useAutoFormula ? 'Auto' : 'Manual'}
                              {hasCustomOverrides ? '*' : ''}
                            </button>
                          </td>
                        );
                      })()}
                      {isColVisible('costo') && (() => {
                        const directInfo = canSeeCosts ? directCostMap[item.id] : undefined;
                        const directUnitCost = directInfo?.totalDirectUnitCost || 0;
                        const baseCostNum = Number(item.costo) || 0;
                        const realLandedCost = baseCostNum + directUnitCost;
                        const breakdownTooltip = directInfo?.breakdown?.length
                          ? directInfo.breakdown
                              .map(
                                (b) =>
                                  `${b.category || b.concept}: +${formatArs(b.unitCost)} (${b.date})`
                              )
                              .join('\n')
                          : '';
                        return renderEditableCell({
                          item,
                          colKey: 'costo',
                          rowIndex: idx,
                          align: 'right',
                          rawEditValue: String(
                            isTransnetView && item.usdCost ? item.usdCost : item.costo ?? 0
                          ),
                          tdClassName:
                            'text-right font-mono font-bold text-[#18231C] tabular-nums bg-amber-50/40',
                          displayNode: (
                            <div className="flex flex-col items-end leading-tight">
                              <span>
                                {isTransnetView && item.usdCost
                                  ? `US$${item.usdCost}`
                                  : formatArs(item.costo)}
                              </span>
                              {canSeeCosts && directUnitCost > 0 && (
                                <span
                                  title={
                                    breakdownTooltip ||
                                    'Costo directo / flete asignado desde Módulo Costos'
                                  }
                                  className="mt-0.5 inline-flex items-center gap-1 px-1 py-0.5 rounded-xs bg-emerald-100/90 border border-emerald-300 text-[9px] font-sans font-bold text-emerald-900 whitespace-nowrap"
                                >
                                  +Flete/Dir. {formatArs(directUnitCost)} · Real{' '}
                                  {formatArs(realLandedCost)}
                                </span>
                              )}
                            </div>
                          ),
                        });
                      })()}
                      {isMaipuView &&
                        isColVisible('maipu_px_tela') &&
                        renderEditableCell({
                          item,
                          colKey: 'maipu_px_tela',
                          rowIndex: idx,
                          align: 'right',
                          rawEditValue: String(item.fabricPricePerMeter ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: <span>{formatArs(item.fabricPricePerMeter || 0)}</span>,
                        })}
                      {isMaipuView &&
                        isColVisible('maipu_mts') &&
                        renderEditableCell({
                          item,
                          colKey: 'maipu_mts',
                          rowIndex: idx,
                          align: 'right',
                          rawEditValue: String(item.fabricMeters ?? ''),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: <span>{item.fabricMeters || '—'}</span>,
                        })}
                      {isMaipuView &&
                        isColVisible('maipu_costura') &&
                        renderEditableCell({
                          item,
                          colKey: 'maipu_costura',
                          rowIndex: idx,
                          align: 'right',
                          rawEditValue: String(item.sewingCost ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: <span>{formatArs(item.sewingCost || 0)}</span>,
                        })}
                      {isTransnetView &&
                        isColVisible('transnet_lt250') &&
                        renderEditableCell({
                          item,
                          colKey: 'transnet_lt250',
                          align: 'right',
                          rawEditValue: String(item.usdLt250 ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: <span>US${item.usdLt250 || 0}</span>,
                        })}
                      {isTransnetView &&
                        isColVisible('transnet_gt250') &&
                        renderEditableCell({
                          item,
                          colKey: 'transnet_gt250',
                          align: 'right',
                          rawEditValue: String(item.usdGt250 ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: <span>US${item.usdGt250 || 0}</span>,
                        })}
                      {isColVisible('publico') &&
                        renderEditableCell({
                          item,
                          colKey: 'publico',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.publico),
                          rawEditValue: String(item.publico ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('publico', 'text-[#18231C]')}`,
                          displayNode: <span>{formatArs(item.publico)}</span>,
                        })}
                      {isColVisible('lista') &&
                        renderEditableCell({
                          item,
                          colKey: 'lista',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.lista),
                          rawEditValue: String(item.lista ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('lista', 'font-semibold text-[#18231C]')}`,
                          displayNode: <span>{formatArs(item.lista)}</span>,
                        })}
                      {isColVisible('lista1') &&
                        renderEditableCell({
                          item,
                          colKey: 'lista1',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.lista1),
                          rawEditValue: String(item.lista1 ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('lista1', 'text-[#4A453F]')}`,
                          displayNode: <span>{formatArs(item.lista1)}</span>,
                        })}
                      {isColVisible('empresa') &&
                        renderEditableCell({
                          item,
                          colKey: 'empresa',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.empresa),
                          rawEditValue: String(item.empresa ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('empresa', 'text-[#18231C]')}`,
                          displayNode: <span>{formatArs(item.empresa)}</span>,
                        })}
                      {isColVisible('empSinIva') &&
                        renderEditableCell({
                          item,
                          colKey: 'empSinIva',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.empSinIva),
                          rawEditValue: String(item.empSinIva ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('empSinIva', 'font-bold text-blue-800')}`,
                          displayNode: <span>{formatArs(item.empSinIva)}</span>,
                        })}
                      {isColVisible('mayorSinIva') &&
                        renderEditableCell({
                          item,
                          colKey: 'mayorSinIva',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.mayorSinIva),
                          rawEditValue: String(item.mayorSinIva ?? 0),
                          tdClassName: `text-right font-mono tabular-nums ${getPriceCellClass('mayorSinIva', 'text-[#6F6860]')}`,
                          displayNode: <span>{formatArs(item.mayorSinIva)}</span>,
                        })}
                      {isTrabajoView &&
                        isColVisible('trabajo') &&
                        renderEditableCell({
                          item,
                          colKey: 'trabajo',
                          align: 'right',
                          isLocked: Boolean(item.useAutoFormula && item.manualColumnLocks?.trabajo),
                          rawEditValue: String(item.trabajo ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums text-[#4A453F]',
                          displayNode: <span>{item.trabajo ? formatArs(item.trabajo) : '—'}</span>,
                        })}
                      {isLiqView &&
                        isColVisible('promo') &&
                        renderEditableCell({
                          item,
                          colKey: 'promo',
                          align: 'right',
                          rawEditValue: String(item.promoLista ?? item.lista ?? 0),
                          tdClassName: 'text-right font-mono tabular-nums',
                          displayNode: (
                            <>
                              <span className="font-bold text-red-700">
                                {formatArs(item.promoLista || item.lista)}
                              </span>
                              {item.discountPct ? (
                                <span className="ml-1 text-[10px]">(-{item.discountPct}%)</span>
                              ) : null}
                              {item.stockQty !== undefined ? (
                                <div className="text-[10px] text-[#6F6860]">Stk: {item.stockQty}</div>
                              ) : null}
                            </>
                          ),
                        })}
                      {canSeeCosts && isColVisible('costUpdatedAt') && (() => {
                        const stale = getCostStalenessInfo(item.costUpdatedAt);
                        return (
                          <td className="py-2 px-2 text-center whitespace-nowrap">
                            <span
                              title={
                                stale.days !== null
                                  ? `Último cambio de costo: ${stale.formattedDate} (hace ${stale.days} días)`
                                  : 'Sin fecha de modificación de costo registrada'
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border text-[10px] font-mono font-bold tabular-nums"
                              style={{
                                backgroundColor: stale.bgHex || 'transparent',
                                color: stale.textHex,
                                borderColor: stale.borderHex,
                              }}
                            >
                              {stale.days !== null ? (
                                <>
                                  <span>{stale.formattedDate}</span>
                                  <span className="opacity-75">({stale.shortLabel})</span>
                                </>
                              ) : (
                                <span>Sin fecha</span>
                              )}
                            </span>
                          </td>
                        );
                      })()}
                      {canEditPrices && isColVisible('catalog') && (() => {
                        const catProd = catalogByCode.get((item.code || '').trim().toUpperCase());
                        const isLive = Boolean(catProd && catProd.inStock !== false);
                        const isPaused = Boolean(catProd && catProd.inStock === false);
                        return (
                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleSingleCatalog(item)}
                              title={
                                isLive
                                  ? 'Activo en Catálogo Público — clic para desactivar'
                                  : isPaused
                                    ? 'Pausado en Catálogo — clic para reactivar con Precio Lista'
                                    : 'No está en el Catálogo — clic para publicar y activar automáticamente'
                              }
                              className={`px-2 py-1 rounded-xs border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                isLive
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-800 hover:bg-emerald-100'
                                  : isPaused
                                    ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                                    : 'bg-white border-dashed border-[#6F6860]/60 text-[#4A453F] hover:border-[#18231C] hover:text-[#18231C]'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              <span>{isLive ? 'Activo' : isPaused ? 'Pausado' : 'Publicar'}</span>
                            </button>
                          </td>
                        );
                      })()}
                      {canEditPrices && (
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleSingleHidden(item)}
                            className={`p-1 cursor-pointer ${
                              item.hidden
                                ? 'text-emerald-700 hover:text-emerald-900'
                                : 'text-[#6F6860] hover:text-[#18231C]'
                            }`}
                            title={item.hidden ? 'Mostrar artículo en la lista' : 'Ocultar artículo'}
                          >
                            {item.hidden ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingItem(item)}
                            className="p-1 text-[#18231C] hover:text-[#B9522F] cursor-pointer ml-1"
                            title="Editar artículo"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`¿Eliminar ${item.code} - ${item.name} de la lista?`)) {
                                deletePriceListItem(item.id);
                              }
                            }}
                            className="p-1 text-red-600 hover:text-red-800 cursor-pointer ml-1"
                            title="Eliminar definitivamente"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {displayedRows.length === 0 && (
                  <tr>
                    <td colSpan={20} className="py-10 text-center text-xs text-[#6F6860]">
                      Ningún artículo coincide con los filtros de columna activos.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {priceListTable.rows.length > 300 && (
              <div className="p-3 bg-[#FAF8F5] border-t border-[#DCD4C9] text-center text-[11px] text-[#6F6860]">
                Mostrando los primeros 300 de {priceListTable.rows.length} artículos filtrados. Usá el buscador superior o los filtros de columna para localizar ítems exactos.
              </div>
            )}
          </div>
          </>
        )}
      </div>
      )}

      {/* Modal: New Custom Sheet Tab */}
      {showNewTabModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCustomTab}
            className="bg-white max-w-md w-full rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden"
          >
            <div className="p-4 bg-[#18231C] text-white flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#FDB813]" />
                Agregar Nueva Pestaña / Hoja
              </span>
              <button type="button" onClick={() => setShowNewTabModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Nombre Corto de la Pestaña *
                </label>
                <input
                  type="text"
                  required
                  value={newTabShortName}
                  onChange={(e) => setNewTabShortName(e.target.value)}
                  placeholder="Ej: Uniformes Salud, Herramientas, Promo Verano..."
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold text-[#18231C]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Descripción / Título Completo (opcional)
                </label>
                <input
                  type="text"
                  value={newTabFullName}
                  onChange={(e) => setNewTabFullName(e.target.value)}
                  placeholder="Ej: 14 · Uniformes Sector Salud"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Copiar Fórmulas y Multiplicadores desde
                </label>
                <select
                  value={newTabTemplateSector}
                  onChange={(e) => setNewTabTemplateSector(e.target.value as PriceSectorKey)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold text-[#18231C]"
                >
                  {orderedSectors.map((sec) => {
                    const r = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                    return (
                      <option key={sec} value={sec}>
                        {r?.label || sec}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                <label className="flex items-center gap-2 font-bold text-[#18231C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newTabIsLiq}
                    onChange={(e) => setNewTabIsLiq(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  Es pestaña de Liquidación / Promo (habilita columna Promo y descuento)
                </label>
                {newTabIsLiq && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#6F6860] font-semibold">Descuento base (%):</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={newTabLiqPct}
                      onChange={(e) => setNewTabLiqPct(Number(e.target.value) || 0)}
                      className="w-20 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono font-bold"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-[#FAF8F5] border-t border-[#DCD4C9] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewTabModal(false)}
                className="px-4 py-2 border border-[#DCD4C9] bg-white rounded-xs text-xs font-bold uppercase cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase cursor-pointer"
              >
                Crear Pestaña
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Manage Sheet Tabs (Show/Hide/Rename/Reorder/Delete) */}
      {showManageTabsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white max-w-2xl w-full max-h-[85vh] flex flex-col rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden">
            <div className="p-4 bg-[#18231C] text-white flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
                <FolderCog className="w-4 h-4 text-[#FDB813]" />
                Gestionar Pestañas / Hojas del Libro
              </span>
              <button type="button" onClick={() => setShowManageTabsModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-[#FAF8F5] border-b border-[#DCD4C9] text-[11px] text-[#6F6860] flex items-center justify-between gap-2">
              <span>Ocultá pestañas que no usás habitualmente sin borrar ningún artículo cargado.</span>
              <button
                type="button"
                onClick={async () => {
                  await savePricingModuleConfig({ ...config, hiddenSectors: [] });
                  notify('Todas las pestañas están visibles nuevamente.');
                }}
                className="px-2.5 py-1 bg-white border border-[#DCD4C9] rounded-xs font-bold text-[#18231C] uppercase cursor-pointer whitespace-nowrap"
              >
                Mostrar Todas
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#DCD4C9]/70 p-3 space-y-1">
              {orderedSectors.map((secKey, idx) => {
                const rule = config.sectorRules?.[secKey] || DEFAULT_SECTOR_RULES[secKey];
                const isHidden = hiddenSectorsSet.has(secKey);
                const count = totalSectorCounts[secKey] || 0;
                const draftName = tabRenameDrafts[secKey] ?? (rule?.shortLabel || secKey);
                const dirtyName = draftName.trim() !== (rule?.shortLabel || secKey);

                return (
                  <div
                    key={secKey}
                    className={`flex flex-wrap items-center justify-between gap-2 py-2 px-2 rounded-xs ${
                      isHidden ? 'bg-neutral-100 opacity-75' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <button
                        type="button"
                        onClick={() => handleToggleSectorHidden(secKey)}
                        className={`p-1.5 rounded-xs border cursor-pointer ${
                          isHidden
                            ? 'bg-white border-[#DCD4C9] text-[#6F6860]'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        }`}
                        title={isHidden ? 'Mostrar pestaña' : 'Ocultar pestaña'}
                      >
                        {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>

                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) =>
                          setTabRenameDrafts((prev) => ({ ...prev, [secKey]: e.target.value }))
                        }
                        className="px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] flex-1 max-w-[200px]"
                      />

                      {dirtyName && (
                        <button
                          type="button"
                          onClick={() => handleSaveTabRename(secKey)}
                          className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
                        >
                          Guardar
                        </button>
                      )}

                      <span className="text-[11px] font-mono text-[#6F6860] tabular-nums">
                        ({count} art.)
                      </span>
                      {rule?.isCustom && (
                        <span className="px-1.5 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-xs text-[9px] font-black uppercase">
                          Propia
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveTabOrder(secKey, -1)}
                        className="p-1.5 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] disabled:opacity-30 cursor-pointer"
                        title="Mover antes"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedSectors.length - 1}
                        onClick={() => handleMoveTabOrder(secKey, 1)}
                        className="p-1.5 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] disabled:opacity-30 cursor-pointer"
                        title="Mover después"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {rule?.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomTab(secKey)}
                          className="p-1.5 border border-red-200 bg-red-50 text-red-700 rounded-xs cursor-pointer ml-1"
                          title="Eliminar pestaña personalizada"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-4 bg-[#FAF8F5] border-t border-[#DCD4C9] flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setShowManageTabsModal(false);
                  setShowNewTabModal(true);
                }}
                className="px-3.5 py-2 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar Nueva Pestaña
              </button>
              <button
                type="button"
                onClick={() => setShowManageTabsModal(false)}
                className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditingItem}
            className="bg-white max-w-2xl w-full rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden my-6"
          >
            <div className="p-4 bg-[#18231C] text-white flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider">
                {editingItem.id ? `Editar Artículo · ${editingItem.code}` : 'Nuevo Artículo en Lista de Precios'}
              </h3>
              <button type="button" onClick={() => setEditingItem(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={editingItem.code}
                    onChange={(e) => handleEditFormChange({ code: e.target.value.toUpperCase() })}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-mono font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Artículo *</label>
                  <input
                    type="text"
                    required
                    value={editingItem.name}
                    onChange={(e) => handleEditFormChange({ name: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Rubro / Pestaña</label>
                  <select
                    value={editingItem.sector}
                    onChange={(e) => handleEditFormChange({ sector: e.target.value as PriceSectorKey })}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold"
                  >
                    {orderedSectors.map((k) => {
                      const r = config.sectorRules?.[k] || DEFAULT_SECTOR_RULES[k];
                      return (
                        <option key={k} value={k}>
                          {r?.label || k}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Proveedor</label>
                  <input
                    type="text"
                    list="pricing-suppliers-datalist"
                    value={editingItem.supplierName || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = suppliers.find((s) => s.name.toLowerCase() === val.toLowerCase());
                      handleEditFormChange({ supplierName: val, supplierId: match?.id || '' });
                    }}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-semibold"
                  />
                  <datalist id="pricing-suppliers-datalist">
                    {supplierOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                <label className="inline-flex items-center gap-2 font-bold text-[#18231C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.useAutoFormula}
                    onChange={(e) => handleEditFormChange({ useAutoFormula: e.target.checked })}
                    className="accent-[#18231C]"
                  />
                  <span>Calcular precios automáticamente desde COSTO con fórmulas del rubro</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-[#4A453F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.syncWithCatalog !== false}
                    onChange={(e) => handleEditFormChange({ syncWithCatalog: e.target.checked })}
                    className="accent-[#18231C]"
                  />
                  <span>Sincronizar Lista con Catálogo</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-[#B9522F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingItem.hidden)}
                    onChange={(e) => handleEditFormChange({ hidden: e.target.checked })}
                    className="accent-[#B9522F]"
                  />
                  <span>Ocultar artículo</span>
                </label>
              </div>

              {editingItem.sector === 'MAIPU' && (
                <div className="p-3 bg-amber-50/50 border border-amber-300 rounded-xs grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Mts Tela</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingItem.fabricMeters || 0}
                      onChange={(e) => {
                        const fabricMeters = Number(e.target.value);
                        const costo = computeMaipuCosto({ ...editingItem, fabricMeters });
                        handleEditFormChange({ fabricMeters, costo });
                      }}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Px Tela x Mt</label>
                    <input
                      type="number"
                      value={editingItem.fabricPricePerMeter || 0}
                      onChange={(e) => {
                        const fabricPricePerMeter = Number(e.target.value);
                        const costo = computeMaipuCosto({ ...editingItem, fabricPricePerMeter });
                        handleEditFormChange({ fabricPricePerMeter, costo });
                      }}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Costura Taller</label>
                    <input
                      type="number"
                      value={editingItem.sewingCost || 0}
                      onChange={(e) => {
                        const sewingCost = Number(e.target.value);
                        const costo = computeMaipuCosto({ ...editingItem, sewingCost });
                        handleEditFormChange({ sewingCost, costo });
                      }}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Avíos/Fijo</label>
                    <input
                      type="number"
                      value={editingItem.talleresExtraCost ?? 650}
                      onChange={(e) => {
                        const talleresExtraCost = Number(e.target.value);
                        const costo = computeMaipuCosto({ ...editingItem, talleresExtraCost });
                        handleEditFormChange({ talleresExtraCost, costo });
                      }}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                </div>
              )}

              {editingItem.sector === 'TRANSNET' && (
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-xs grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Costo U$S</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingItem.usdCost || 0}
                      onChange={(e) => handleEditFormChange({ usdCost: Number(e.target.value) })}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">U$S &lt;250 Kg</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingItem.usdLt250 || 0}
                      onChange={(e) => handleEditFormChange({ usdLt250: Number(e.target.value) })}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">U$S &gt;250 Kg</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingItem.usdGt250 || 0}
                      onChange={(e) => handleEditFormChange({ usdGt250: Number(e.target.value) })}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Kg Envase</label>
                    <input
                      type="number"
                      step="0.1"
                      value={editingItem.kgPerUnit || 1}
                      onChange={(e) => handleEditFormChange({ kgPerUnit: Number(e.target.value) })}
                      className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {canSeeCosts && (
                  <div>
                    <label className="block text-[10px] font-black uppercase text-[#B9522F] mb-1">
                      Costo ($) · Dato Principal
                    </label>
                    <input
                      type="number"
                      value={editingItem.costo}
                      onChange={(e) => handleEditFormChange({ costo: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 bg-amber-50 border-2 border-[#B9522F] rounded-xs font-mono font-black text-[#18231C]"
                    />
                  </div>
                )}
                {(() => {
                  const editingSyncCol = resolveSyncPriceColumnForSector(config, editingItem.sector);
                  const editColLabel = (colKey: PriceListColumnKey, fallback: string) =>
                    resolvePriceColumnLabel(colKey, fallback, localColumnLabels, editingSyncCol);
                  const priceFields: Array<{
                    key: SyncablePriceColumnKey;
                    fallback: string;
                    baseLabelCls: string;
                    baseInputCls: string;
                  }> = [
                    { key: 'publico', fallback: 'Público', baseLabelCls: 'text-[#6F6860]', baseInputCls: 'bg-[#FAF8F5] border border-[#DCD4C9] font-bold' },
                    { key: 'lista', fallback: 'Lista', baseLabelCls: 'text-[#6F6860]', baseInputCls: 'bg-[#FAF8F5] border border-[#DCD4C9] font-bold' },
                    { key: 'lista1', fallback: 'Lista 1 (+8%)', baseLabelCls: 'text-[#6F6860]', baseInputCls: 'bg-[#FAF8F5] border border-[#DCD4C9] font-bold' },
                    { key: 'empresa', fallback: 'Empresa c/IVA', baseLabelCls: 'text-[#6F6860]', baseInputCls: 'bg-[#FAF8F5] border border-[#DCD4C9] font-bold' },
                    { key: 'empSinIva', fallback: 'Emp s/IVA', baseLabelCls: 'text-blue-800', baseInputCls: 'bg-blue-50 border border-blue-200 font-bold' },
                    { key: 'mayorSinIva', fallback: 'Mayor s/IVA', baseLabelCls: 'text-[#6F6860]', baseInputCls: 'bg-[#FAF8F5] border border-[#DCD4C9] font-bold' },
                  ];
                  return priceFields.map((field) => {
                    const isSynced = editingSyncCol === field.key;
                    const isAutoCalculated = editingItem.useAutoFormula && !editingItem.manualColumnLocks?.[field.key];
                    const formulaDesc = describePriceCellFormula(editingItem, field.key, config);
                    return (
                      <div key={field.key}>
                        <label
                          className={`block text-[10px] font-bold uppercase mb-1 ${
                            isSynced ? 'text-[#18231C]' : field.baseLabelCls
                          }`}
                        >
                          {editColLabel(field.key, field.fallback)}
                          {isAutoCalculated ? ' · Auto' : ''}
                          {isSynced ? ' · Sync' : ''}
                        </label>
                        <input
                          type="number"
                          disabled={isAutoCalculated}
                          value={editingItem[field.key]}
                          onChange={(e) => handleEditFormChange({ [field.key]: Number(e.target.value) })}
                          className={`w-full px-2.5 py-1.5 rounded-xs font-mono disabled:opacity-80 disabled:cursor-not-allowed ${
                            isSynced
                              ? 'bg-amber-50 border-2 border-[#FDB813] font-black text-[#18231C]'
                              : field.baseInputCls
                          }`}
                        />
                        <div
                          title={formulaDesc.detailedFormula}
                          className={`mt-0.5 text-[10px] font-mono truncate ${
                            formulaDesc.isCustomOrLocked ? 'text-amber-700 font-bold' : 'text-emerald-700'
                          }`}
                        >
                          {formulaDesc.shortFormula}
                        </div>
                      </div>
                    );
                  });
                })()}
                {(editingItem.sector === '1-INDUSTRIA' || editingItem.sector === '2-RURAL') && (() => {
                  const trabajoDesc = describePriceCellFormula(editingItem, 'trabajo', config);
                  return (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                        Trabajo ($){editingItem.useAutoFormula && !editingItem.manualColumnLocks?.trabajo ? ' · Auto' : ''}
                      </label>
                      <input
                        type="number"
                        disabled={editingItem.useAutoFormula && !editingItem.manualColumnLocks?.trabajo}
                        value={editingItem.trabajo || 0}
                        onChange={(e) => handleEditFormChange({ trabajo: Number(e.target.value) })}
                        className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-mono font-bold disabled:opacity-80 disabled:cursor-not-allowed"
                      />
                      <div
                        title={trabajoDesc.detailedFormula}
                        className={`mt-0.5 text-[10px] font-mono truncate ${
                          trabajoDesc.isCustomOrLocked ? 'text-amber-700 font-bold' : 'text-emerald-700'
                        }`}
                      >
                        {trabajoDesc.shortFormula}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Excepciones de Fórmula y Candados por Columna */}
              <div className="border border-[#DCD4C9] rounded-xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowEditOverrides((v) => !v)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] hover:bg-neutral-100 flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-[#18231C] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5 text-[#B9522F]" />
                    Excepciones de Fórmula y Candados por Celda (opcional)
                  </span>
                  {showEditOverrides ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {showEditOverrides && (
                  <div className="p-3 bg-white space-y-3 border-t border-[#DCD4C9]">
                    <p className="text-[11px] text-[#6F6860]">
                      Dejá vacío para usar la regla general del rubro. Útil para artículos con recargo de talle especial (+10%) o multiplicador Público distinto (ej: 1.7 / 1.8).
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {(
                        [
                          { key: 'costSurchargePct', label: 'Recargo Costo (%)', step: '0.5', placeholder: '0' },
                          { key: 'publicoMult', label: 'Público (x)', step: '0.01', placeholder: 'Rubro' },
                          { key: 'listaMult', label: 'Lista (x)', step: '0.01', placeholder: 'Rubro' },
                          { key: 'empresaMult', label: 'Empresa (x)', step: '0.01', placeholder: 'Rubro' },
                          { key: 'empSinIvaMult', label: 'Emp s/IVA (x)', step: '0.01', placeholder: 'Rubro' },
                          { key: 'mayorSinIvaMult', label: 'Mayor s/IVA (x)', step: '0.01', placeholder: 'Rubro' },
                          { key: 'trabajoMult', label: 'Trabajo (x)', step: '0.001', placeholder: 'Rubro' },
                        ] as Array<{
                          key: keyof PriceItemFormulaOverrides;
                          label: string;
                          step: string;
                          placeholder: string;
                        }>
                      ).map((field) => {
                        const val = editingItem.formulaOverrides?.[field.key];
                        return (
                          <div key={field.key}>
                            <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-0.5">
                              {field.label}
                            </label>
                            <input
                              type="number"
                              step={field.step}
                              placeholder={field.placeholder}
                              value={val ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const nextOverrides: PriceItemFormulaOverrides = {
                                  ...(editingItem.formulaOverrides || {}),
                                };
                                if (raw === '') {
                                  delete nextOverrides[field.key];
                                } else {
                                  nextOverrides[field.key] = Number(raw);
                                }
                                handleEditFormChange({
                                  formulaOverrides:
                                    Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
                                });
                              }}
                              className="w-full px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-mono text-xs"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-2 border-t border-[#DCD4C9]/70 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase text-[#6F6860] flex items-center gap-1">
                          <Lock className="w-3 h-3 text-amber-700" />
                          Celdas fijadas manualmente (no las toca la fórmula)
                        </span>
                        {editingItem.manualColumnLocks &&
                          Object.values(editingItem.manualColumnLocks).some(Boolean) && (
                            <button
                              type="button"
                              onClick={() => handleEditFormChange({ manualColumnLocks: undefined })}
                              className="text-[10px] font-bold text-[#B9522F] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Unlock className="w-3 h-3" />
                              Destrabar todas
                            </button>
                          )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { key: 'publico', label: 'Público' },
                            { key: 'lista', label: 'Lista' },
                            { key: 'lista1', label: 'Lista 1' },
                            { key: 'empresa', label: 'Empresa' },
                            { key: 'empSinIva', label: 'Emp s/IVA' },
                            { key: 'mayorSinIva', label: 'Mayor s/IVA' },
                            { key: 'trabajo', label: 'Trabajo' },
                          ] as Array<{ key: LockablePriceColumnKey; label: string }>
                        ).map((col) => {
                          const locked = Boolean(editingItem.manualColumnLocks?.[col.key]);
                          return (
                            <button
                              key={col.key}
                              type="button"
                              onClick={() => {
                                const nextLocks = { ...(editingItem.manualColumnLocks || {}) };
                                if (locked) delete nextLocks[col.key];
                                else nextLocks[col.key] = true;
                                handleEditFormChange({
                                  manualColumnLocks:
                                    Object.keys(nextLocks).length > 0 ? nextLocks : undefined,
                                });
                              }}
                              className={`px-2 py-1 rounded-xs border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                locked
                                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860]'
                              }`}
                            >
                              {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5 opacity-50" />}
                              {col.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-[#FAF8F5] border-t border-[#DCD4C9] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 border border-[#DCD4C9] bg-white text-xs font-bold uppercase rounded-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#18231C] text-[#FDB813] text-xs font-black uppercase rounded-xs cursor-pointer"
              >
                Guardar Artículo
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sync Precio Lista -> Catálogo Modal */}
      {showSyncModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white max-w-3xl w-full rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden my-6">
            <div className="p-4 bg-[#18231C] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#FDB813]" />
                <span className="text-xs font-black uppercase tracking-wider">
                  {customSyncSectorsCount > 0
                    ? 'Sincronizar Precio Lista (según cada lista) → Catálogo Público'
                    : `Sincronizar ${globalSyncColMeta.label} → Catálogo Público`}
                </span>
              </div>
              <button type="button" onClick={() => setShowSyncModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs text-emerald-950 font-semibold">
                {customSyncSectorsCount > 0 ? (
                  <>
                    Columna general por defecto: <strong>{globalSyncColMeta.label}</strong> ·{' '}
                    <strong>{customSyncSectorsCount}</strong>{' '}
                    {customSyncSectorsCount === 1 ? 'lista usa' : 'listas usan'} su propia columna de Precio Lista. Al Catálogo Público se envía únicamente ese precio (nunca costos internos ni artículos ocultos).
                  </>
                ) : (
                  <>
                    Columna sincronizada activa: <strong>{globalSyncColMeta.label}</strong>. Al Catálogo Público se envía únicamente el precio de esa columna (nunca costos internos ni artículos ocultos).
                  </>
                )}
              </div>

              {syncMatches.length === 0 ? (
                <p className="p-6 text-center text-[#6F6860]">
                  No se encontraron códigos coincidentes entre Listas de Precios activas y el Catálogo Público. Verificá que los códigos coincidan (ej: PAM-01 o con sufijos -1 / -2).
                </p>
              ) : (
                <div className="max-h-80 overflow-y-auto border border-[#DCD4C9] rounded-xs">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] uppercase">
                      <tr>
                        <th className="p-2">Código</th>
                        <th className="p-2">Producto Catálogo</th>
                        <th className="p-2">Origen</th>
                        <th className="p-2 text-right">Precio Actual Catálogo</th>
                        <th className="p-2 text-center"></th>
                        <th className="p-2 text-right">Nuevo Precio Lista</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCD4C9]">
                      {syncMatches.map((m, idx) => {
                        const itemColMeta = getSyncPriceColumnMeta(
                          resolveSyncPriceColumnForItem(m.priceItem, config)
                        );
                        return (
                          <tr key={idx} className={m.changed ? 'bg-emerald-50/40' : ''}>
                            <td className="p-2 font-mono font-bold text-[#B9522F]">
                              {m.product.code}
                              {m.specialSuffix || ''}
                            </td>
                            <td className="p-2 font-semibold">
                              {m.product.name}
                              {m.specialSuffix && (
                                <span className="ml-1.5 text-[10px] font-mono text-amber-800">({m.rangeLabel})</span>
                              )}
                            </td>
                            <td className="p-2 text-[10px] font-bold text-[#6F6860] whitespace-nowrap">
                              {itemColMeta.shortLabel}
                            </td>
                            <td className="p-2 text-right font-mono text-[#6F6860] tabular-nums">
                              {formatArs(m.currentCatalogLista)}
                            </td>
                            <td className="p-2 text-center">
                              <ArrowRight className="w-3.5 h-3.5 inline text-[#6F6860]" />
                            </td>
                            <td className="p-2 text-right font-mono font-black text-emerald-700 tabular-nums">
                              {formatArs(m.nextCatalogLista)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="p-4 bg-[#FAF8F5] border-t border-[#DCD4C9] flex items-center justify-between">
              <span className="text-xs text-[#6F6860] font-semibold">
                {syncMatches.filter((m) => m.changed).length} productos con cambio de Precio Lista (de {syncMatches.length} vinculados).
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSyncModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-white rounded-xs text-xs font-bold uppercase cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCatalogSync}
                  disabled={syncMatches.filter((m) => m.changed).length === 0}
                  className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase cursor-pointer disabled:opacity-40"
                >
                  Sincronizar Precio Lista Ahora
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Express Cost Update Modal */}
      {showExpressModal && (
        <ExpressCostUpdateModal
          priceItems={priceItems}
          suppliers={suppliers}
          products={products}
          config={config}
          actorName={actorName}
          initialSector={
            selectedSector === 'BUSCADOR' || selectedSector === 'TODOS'
              ? 'TODOS'
              : selectedSector
          }
          onClose={() => setShowExpressModal(false)}
          onSyncCatalogProducts={onSyncCatalogProducts}
          onApplied={(msg) => notify(msg)}
        />
      )}
    </div>
  );
};
