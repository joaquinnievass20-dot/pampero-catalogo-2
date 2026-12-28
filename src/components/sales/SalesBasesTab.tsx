import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  SalesNoVentaRecord,
  UserSession,
} from '../../types';
import {
  deleteSalesBatchesBulk,
  deleteSalesNoVenta,
  deleteSalesNoVentasBulk,
  saveSalesBatch,
  saveSalesBatchesBulk,
  saveSalesCuentaCorrienteBulk,
  saveSalesNoVenta,
  saveSalesNoVentasBulk,
} from '../../services/firebase';
import {
  findDuplicateInvoiceBatchIds,
  formatARS,
  formatSalesLocalDisplay,
  getTodayIsoLocal,
  normalizeNoVentaLocal,
  normalizeSalesLocal,
  SALES_NO_VENTA_REASONS,
  SALES_SECTORS,
  UnifiedProductDictionary,
} from '../../utils/salesHelpers';
import { parseNoVentasMatrix } from '../../utils/noVentasImport';
import {
  BaseGeneralImportDiagnostics,
  findLatestHistoricalSalesBatches,
  findLatestNoVentasImportBatch,
  isSalesBaseAdmin,
  parseBaseGeneralMatrix,
  pickBestBaseGeneralSheetName,
} from '../../utils/salesBaseMaintenance';
import { planSyncReceivablesFromBaseGeneral } from '../../utils/cuentaCorrienteHelpers';
import {
  applyBaseGeneralCellEdit,
  applyBaseNoVentaCellEdit,
  applyColumnFiltersAndSort,
  ColumnFilterMap,
  ColumnSortState,
  EditableGeneralField,
  EditableNoVentaField,
  getColumnUniqueValues,
  planBatchUpdatesForRowDeletion,
} from '../../utils/salesBaseTableHelpers';
import { SalesImportMode, SalesImportPreviewModal } from './SalesImportPreviewModal';
import { SalesBaseCleanupModal, SalesBaseCleanupOption } from './SalesBaseCleanupModal';
import { SalesBaseAuditModal, SalesBaseAuditReplacePayload } from './SalesBaseAuditModal';
import { ExcelColumnHeader } from './ExcelColumnHeader';
import { InlineEditableCell } from './InlineEditableCell';
import {
  AlertTriangle,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  FilterX,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import { ActionDropdownMenu } from '../shared/ActionDropdownMenu';
import { EditableZone } from '../shared/VisualEditorContext';

interface SalesBasesTabProps {
  initialSubTab?: 'base_general' | 'base_no_ventas';
  batches: SalesBatchRecord[];
  allRows: SalesGeneralRow[];
  noVentas: SalesNoVentaRecord[];
  cuentaCorriente?: SalesCuentaCorrienteRecord[];
  historialCobros?: SalesHistorialCobroRecord[];
  productDict: UnifiedProductDictionary;
  userSession: UserSession;
  branchDisplayNames?: string[];
  ignoreCreditNotesInDuplicateCheck?: boolean;
}

export const SalesBasesTab: React.FC<SalesBasesTabProps> = ({
  initialSubTab = 'base_general',
  batches,
  allRows,
  noVentas,
  cuentaCorriente = [],
  historialCobros = [],
  productDict,
  userSession,
  branchDisplayNames = [],
  ignoreCreditNotesInDuplicateCheck = true,
}) => {
  const displayLocal = (raw?: string) => formatSalesLocalDisplay(raw, branchDisplayNames);
  const [subTab, setSubTab] = useState<'base_general' | 'base_no_ventas'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('TODOS');
  const [typeFilter, setTypeFilter] = useState('TODOS');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [duplicateAlert, setDuplicateAlert] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [pageLimit, setPageLimit] = useState(150);

  const baseGenFileRef = useRef<HTMLInputElement | null>(null);
  const baseNoVentasFileRef = useRef<HTMLInputElement | null>(null);

  type PendingImportState =
    | {
        kind: 'base_no_ventas';
        fileName: string;
        records: SalesNoVentaRecord[];
      }
    | {
        kind: 'base_general';
        fileName: string;
        sheetName: string;
        rows: SalesGeneralRow[];
        batches: SalesBatchRecord[];
        diagnostics: BaseGeneralImportDiagnostics;
        defaultMode?: SalesImportMode;
      };

  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);
  const [syncCcOnImport, setSyncCcOnImport] = useState(true);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [isCleaningBase, setIsCleaningBase] = useState(false);
  const [confirmDeleteBatchRowId, setConfirmDeleteBatchRowId] = useState<string | null>(null);
  const [confirmDeleteNoVentaId, setConfirmDeleteNoVentaId] = useState<string | null>(null);

  // Filtros estilo Excel por columna + Orden + Selección múltiple por pestaña
  const [columnFilters, setColumnFilters] = useState<ColumnFilterMap>({});
  const [sortState, setSortState] = useState<ColumnSortState>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkSelectedDelete, setConfirmBulkSelectedDelete] = useState(false);
  const [isDeletingSelected, setIsDeletingSelected] = useState(false);

  const handleSwitchSubTab = (nextTab: 'base_general' | 'base_no_ventas') => {
    setSubTab(nextTab);
    setColumnFilters({});
    setSortState(null);
    setSelectedIds(new Set());
    setConfirmBulkSelectedDelete(false);
  };

  const handleApplyColumnFilter = (colKey: string, selected: Set<string> | null) => {
    setColumnFilters((prev) => {
      const next: ColumnFilterMap = { ...prev };
      if (!selected || selected.size === 0) {
        delete next[colKey];
      } else {
        next[colKey] = selected;
      }
      return next;
    });
  };

  const activeColumnFilterEntries = useMemo(
    () =>
      (Object.entries(columnFilters) as Array<[string, Set<string> | undefined]>).filter(
        ([, set]) => Boolean(set && set.size > 0)
      ),
    [columnFilters]
  );

  const hasAnyColumnFilterOrSort = activeColumnFilterEntries.length > 0 || sortState !== null;

  const isAdmin = useMemo(() => isSalesBaseAdmin(userSession), [userSession]);
  const latestNoVentasImport = useMemo(() => findLatestNoVentasImportBatch(noVentas), [noVentas]);
  const latestGeneralImport = useMemo(() => findLatestHistoricalSalesBatches(batches), [batches]);

  const {
    duplicateCompositeKeys,
    duplicateBatchIds,
    duplicateRowIds,
    extraCopyRowIds,
    duplicateRowCount,
    duplicateCopyRowCount,
    duplicateDays,
  } = useMemo(
    () => findDuplicateInvoiceBatchIds(batches, ignoreCreditNotesInDuplicateCheck),
    [batches, ignoreCreditNotesInDuplicateCheck]
  );

  const localOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchDisplayNames.forEach((b) => {
      if (b) set.add(normalizeSalesLocal(b));
    });
    allRows.forEach((r) => {
      if (r.local) set.add(normalizeSalesLocal(r.local));
    });
    noVentas.forEach((nv) => {
      set.add(normalizeNoVentaLocal(nv.local));
    });
    set.delete('SIN LOCAL');
    return Array.from(set).sort();
  }, [allRows, noVentas, branchDisplayNames]);

  const localSelectOptions = useMemo(
    () =>
      localOptions.map((loc) => ({
        value: loc,
        label: formatSalesLocalDisplay(loc, branchDisplayNames),
      })),
    [localOptions, branchDisplayNames]
  );

  // Getters por columna para Filtro Excel (Base_General)
  const generalColumnGetters = useMemo<Record<string, (r: SalesGeneralRow) => string>>(
    () => ({
      fecha: (r) => r.fecha || '',
      local: (r) => formatSalesLocalDisplay(r.local, branchDisplayNames),
      vendedor: (r) => r.vendedor || '',
      factura: (r) => r.factura || '',
      tipoCliente: (r) => r.tipoCliente || '',
      cliente: (r) => r.cliente || '',
      codigo: (r) => r.codigo || '',
      detalle: (r) => r.detalle || '',
      cantidad: (r) => String(r.cantidad ?? ''),
      precioUnitario: (r) => formatARS(r.precioUnitario),
      efectivo: (r) => formatARS(r.efectivo),
      debito: (r) => formatARS(r.debito),
      credito: (r) => formatARS(r.credito),
      mercadoPago: (r) => formatARS(r.mercadoPago),
      modo: (r) => formatARS(r.modo),
      cuentaCorriente: (r) => formatARS(r.cuentaCorriente),
      cheque: (r) => formatARS(r.cheque),
      tipoEmpresa: (r) => r.tipoEmpresa || '',
      fechaPago: (r) => r.fechaPago || '',
      mesAnioPago: (r) => r.mesAnioPago || '',
      mesAnio: (r) => r.mesAnio || '',
      dia: (r) => r.dia || '',
      total: (r) => formatARS(r.total),
      hora: (r) => r.hora || '',
      horaGraf: (r) => r.horaGraf || '',
    }),
    [branchDisplayNames]
  );

  const generalNumericCols = useMemo(
    () =>
      new Set([
        'cantidad',
        'precioUnitario',
        'efectivo',
        'debito',
        'credito',
        'mercadoPago',
        'modo',
        'cuentaCorriente',
        'cheque',
        'total',
      ]),
    []
  );
  const generalDateCols = useMemo(() => new Set(['fecha', 'fechaPago']), []);

  const baseGeneralPreColumnFilter = useMemo(() => {
    const q = search.toLowerCase().trim();
    return allRows.filter((r) => {
      if (showDuplicatesOnly && !duplicateRowIds.has(r.id)) {
        return false;
      }
      if (branchFilter !== 'TODOS' && normalizeSalesLocal(r.local) !== branchFilter) return false;
      if (typeFilter !== 'TODOS' && r.tipoCliente !== typeFilter) return false;
      if (
        q &&
        !(r.factura || '').toLowerCase().includes(q) &&
        !(r.cliente || '').toLowerCase().includes(q) &&
        !(r.codigo || '').toLowerCase().includes(q) &&
        !(r.detalle || '').toLowerCase().includes(q) &&
        !(r.vendedor || '').toLowerCase().includes(q) &&
        !(r.fecha || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allRows, search, branchFilter, typeFilter, showDuplicatesOnly, duplicateRowIds]);

  const filteredBaseGeneral = useMemo(
    () =>
      subTab === 'base_general'
        ? applyColumnFiltersAndSort(
            baseGeneralPreColumnFilter,
            columnFilters,
            sortState,
            generalColumnGetters,
            { numericKeys: generalNumericCols, dateKeys: generalDateCols }
          )
        : baseGeneralPreColumnFilter,
    [
      subTab,
      baseGeneralPreColumnFilter,
      columnFilters,
      sortState,
      generalColumnGetters,
      generalNumericCols,
      generalDateCols,
    ]
  );

  // Getters por columna para Filtro Excel (Base_No_Ventas)
  const noVentasColumnGetters = useMemo<Record<string, (nv: SalesNoVentaRecord) => string>>(
    () => ({
      fecha: (nv) => nv.fecha || '',
      hora: (nv) => nv.hora || '',
      horaGraf: (nv) => String(nv.horaGraf).padStart(2, '0'),
      local: (nv) => formatSalesLocalDisplay(normalizeNoVentaLocal(nv.local), branchDisplayNames),
      vendedor: (nv) => nv.vendedor || '',
      codigo: (nv) => nv.codigo || '',
      articulo: (nv) => nv.articulo || '',
      sector: (nv) => nv.sector || '',
      razon: (nv) => nv.razon || '',
    }),
    [branchDisplayNames]
  );

  const noVentasNumericCols = useMemo(() => new Set(['horaGraf']), []);
  const noVentasDateCols = useMemo(() => new Set(['fecha']), []);

  const productSectorOptions = useMemo(() => {
    const set = new Set<string>(['INDUMENTARIA', 'CALZADO', 'ACCESORIOS', 'OTROS']);
    for (const item of productDict.list || []) {
      if (item.sector && item.sector.trim()) set.add(item.sector.trim().toUpperCase());
    }
    for (const nv of noVentas) {
      if (nv.sector && nv.sector.trim()) set.add(nv.sector.trim().toUpperCase());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [productDict.list, noVentas]);

  const noVentasPreColumnFilter = useMemo(() => {
    const q = search.toLowerCase().trim();
    return noVentas.filter((nv) => {
      if (branchFilter !== 'TODOS' && normalizeNoVentaLocal(nv.local) !== branchFilter) return false;
      if (
        q &&
        !(nv.articulo || '').toLowerCase().includes(q) &&
        !(nv.codigo || '').toLowerCase().includes(q) &&
        !(nv.sector || '').toLowerCase().includes(q) &&
        !(nv.razon || '').toLowerCase().includes(q) &&
        !(nv.vendedor || '').toLowerCase().includes(q) &&
        !(nv.fecha || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [noVentas, search, branchFilter]);

  const filteredNoVentas = useMemo(
    () =>
      subTab === 'base_no_ventas'
        ? applyColumnFiltersAndSort(
            noVentasPreColumnFilter,
            columnFilters,
            sortState,
            noVentasColumnGetters,
            { numericKeys: noVentasNumericCols, dateKeys: noVentasDateCols }
          )
        : noVentasPreColumnFilter,
    [
      subTab,
      noVentasPreColumnFilter,
      columnFilters,
      sortState,
      noVentasColumnGetters,
      noVentasNumericCols,
      noVentasDateCols,
    ]
  );

  // Handlers de Edición en Línea (Solo Admin) para las Bases
  const handleEditGeneralCell = async (
    row: SalesGeneralRow,
    field: EditableGeneralField,
    newVal: string
  ) => {
    if (!isAdmin) return;
    const parentBatch = batches.find((b) => b.id === row.batchId);
    if (!parentBatch) {
      setImportNotice('❌ No se encontró el lote padre de esta fila para guardar el cambio.');
      return;
    }
    const updatedRow = applyBaseGeneralCellEdit(row, field, newVal);
    const updatedBatch: SalesBatchRecord = {
      ...parentBatch,
      rows: (parentBatch.rows || []).map((r) => (r.id === row.id ? updatedRow : r)),
      updatedAt: new Date().toISOString(),
    };
    const res = await saveSalesBatch(updatedBatch);
    if (res && res.success === false) {
      setImportNotice(`❌ Error guardando celda: ${res.error || 'Error desconocido'}`);
    }
  };

  const handleEditNoVentaCell = async (
    record: SalesNoVentaRecord,
    field: EditableNoVentaField,
    newVal: string
  ) => {
    if (!isAdmin) return;
    const updated = applyBaseNoVentaCellEdit(record, field, newVal, productDict.byCode);
    const res = await saveSalesNoVenta(updated);
    if (res && res.success === false) {
      setImportNotice(`❌ Error guardando No Venta: ${res.error || 'Error desconocido'}`);
    }
  };

  // Selección múltiple y borrado de filas seleccionadas (Admin)
  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBulkSelectedDelete(false);
  };

  const toggleSelectAllVisible = (visibleIds: string[]) => {
    setSelectedIds((prev) => {
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
    setConfirmBulkSelectedDelete(false);
  };

  const handleDeleteGeneralRowsByIds = async (rowIds: Set<string>) => {
    if (!isAdmin || rowIds.size === 0) return;
    const plan = planBatchUpdatesForRowDeletion(batches, rowIds);
    if (plan.deletedRowCount === 0) return;
    if (plan.batchesToUpdate.length > 0) {
      await saveSalesBatchesBulk(plan.batchesToUpdate);
    }
    if (plan.batchIdsToDelete.length > 0) {
      await deleteSalesBatchesBulk(plan.batchIdsToDelete);
    }
    setImportNotice(
      `✅ Se eliminaron ${plan.deletedRowCount.toLocaleString('es-AR')} fila(s) de Base_General.`
    );
  };

  const handleConfirmDeleteSelected = async () => {
    if (!isAdmin || selectedIds.size === 0) return;
    setIsDeletingSelected(true);
    setImportNotice(null);
    try {
      if (subTab === 'base_general') {
        await handleDeleteGeneralRowsByIds(selectedIds);
      } else {
        const ids: string[] = Array.from(selectedIds);
        const res = await deleteSalesNoVentasBulk(ids);
        if (res && res.success === false) {
          setImportNotice(`❌ Error eliminando seleccionados: ${res.error || 'Error desconocido'}`);
          return;
        }
        setImportNotice(`✅ Se eliminaron ${ids.length.toLocaleString('es-AR')} registros de Base_No_Ventas.`);
      }
      setSelectedIds(new Set());
      setConfirmBulkSelectedDelete(false);
    } catch (err: any) {
      setImportNotice(`❌ Error eliminando seleccionados: ${err?.message || String(err)}`);
    } finally {
      setIsDeletingSelected(false);
    }
  };

  const handleCheckDuplicates = () => {
    if (!isAdmin) return;
    if (showDuplicatesOnly) {
      setShowDuplicatesOnly(false);
      setDuplicateAlert(null);
      return;
    }
    if (duplicateRowIds.size > 0) {
      setShowDuplicatesOnly(true);
      setDuplicateAlert(
        `⚠️ CIERRES DUPLICADOS DETECTADOS: ${duplicateDays.length} día(s) con facturas repetidas (${duplicateCompositeKeys.size} comprobantes · ${duplicateCopyRowCount} renglones sobrantes de ${duplicateRowCount} en total). Las copias sobrantes están en ROJO y las originales en amarillo suave.`
      );
    } else {
      setShowDuplicatesOnly(false);
      setDuplicateAlert('✅ TODO LIMPIO. No hay días ni cierres cargados 2 veces en la base.');
    }
  };

  const handleSelectExtraDuplicateCopies = () => {
    if (!isAdmin || extraCopyRowIds.size === 0) return;
    setSelectedIds(new Set(extraCopyRowIds));
    setConfirmBulkSelectedDelete(false);
  };

  // Importar Base_General o Base_No_Ventas histórica desde Excel (Solo Admin — abre Vista Previa antes de guardar)
  const handleImportBaseGeneralExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: isCsv });
      const chosenSheet = pickBestBaseGeneralSheetName(wb.SheetNames);
      const ws = wb.Sheets[chosenSheet];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      if (raw.length < 2) {
        setImportNotice('⚠️ El archivo seleccionado no contiene filas de datos.');
        return;
      }

      const header = (raw[0] || []).map((h) => String(h ?? '').trim().toUpperCase());
      const isNoVentas = header.some((h) => h.includes('RAZÓN') || h.includes('RAZON'));

      if (isNoVentas) {
        const { records: importedNV } = parseNoVentasMatrix(raw, {
          createdBy: userSession.email || 'Importación Excel',
          productDictByCode: productDict.byCode,
        });
        if (importedNV.length === 0) {
          setImportNotice('⚠️ No se encontraron filas válidas para importar en Base_No_Ventas.');
          return;
        }
        setPendingImport({
          kind: 'base_no_ventas',
          fileName: file.name,
          records: importedNV,
        });
      } else {
        const {
          rows: importedRows,
          batches: parsedBatches,
          diagnostics,
        } = parseBaseGeneralMatrix(raw, {
          createdBy: userSession.email || 'Importación Excel',
        });
        if (importedRows.length === 0) {
          setImportNotice('⚠️ No se detectaron filas válidas para importar en Base_General.');
          return;
        }
        setSyncCcOnImport(true);
        setPendingImport({
          kind: 'base_general',
          fileName: file.name,
          sheetName: chosenSheet,
          rows: importedRows,
          batches: parsedBatches,
          diagnostics,
          defaultMode: 'append',
        });
      }
    } catch (err: any) {
      setImportNotice(`❌ Error importando Excel: ${err?.message || String(err)}`);
    } finally {
      if (baseGenFileRef.current) baseGenFileRef.current.value = '';
    }
  };

  // Importar Base_No_Ventas directamente desde Excel o CSV (Solo Admin — abre Vista Previa antes de guardar)
  const handleImportNoVentasExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: isCsv });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      const { records } = parseNoVentasMatrix(raw, {
        createdBy: userSession.email || 'Importación Excel',
        productDictByCode: productDict.byCode,
      });
      if (records.length === 0) {
        setImportNotice(
          '⚠️ No se detectaron registros válidos de No Venta en el archivo. Verificá columnas como FECHA, LOCAL, VENDEDOR, SECTOR y RAZÓN.'
        );
        return;
      }
      setPendingImport({
        kind: 'base_no_ventas',
        fileName: file.name,
        records,
      });
    } catch (err: any) {
      setImportNotice(`❌ Error importando No Ventas: ${err?.message || String(err)}`);
    } finally {
      if (baseNoVentasFileRef.current) baseNoVentasFileRef.current.value = '';
    }
  };

  const handleOpenReplaceFromAudit = (payload: SalesBaseAuditReplacePayload) => {
    if (!isAdmin) return;
    setShowAuditModal(false);
    setSyncCcOnImport(true);
    setPendingImport({
      kind: 'base_general',
      fileName: payload.fileName,
      sheetName: payload.sheetName,
      rows: payload.rows,
      batches: payload.batches,
      diagnostics: payload.diagnostics,
      defaultMode: 'replace',
    });
  };

  const handleConfirmPendingImport = async (mode: SalesImportMode) => {
    if (!isAdmin || !pendingImport) return;
    setIsConfirmingImport(true);
    setImportNotice(null);
    try {
      const shouldReplace = mode === 'replace' && isAdmin;

      if (pendingImport.kind === 'base_no_ventas') {
        if (shouldReplace && noVentas.length > 0) {
          const delRes = await deleteSalesNoVentasBulk(noVentas.map((nv) => nv.id));
          if (delRes && delRes.success === false) {
            setImportNotice(`❌ Error limpiando Base_No_Ventas: ${delRes.error || 'Error desconocido'}`);
            return;
          }
        }
        const saveRes = await saveSalesNoVentasBulk(pendingImport.records);
        if (saveRes && saveRes.success === false) {
          setImportNotice(`❌ Error guardando No Ventas: ${saveRes.error || 'Error desconocido'}`);
          return;
        }
        setImportNotice(
          shouldReplace
            ? `✅ Base_No_Ventas reemplazada con ${pendingImport.records.length.toLocaleString('es-AR')} registros desde "${pendingImport.fileName}".`
            : `✅ Se importaron ${pendingImport.records.length.toLocaleString('es-AR')} registros a Base_No_Ventas.`
        );
      } else {
        if (shouldReplace && batches.length > 0) {
          const delRes = await deleteSalesBatchesBulk(batches.map((b) => b.id));
          if (delRes && delRes.success === false) {
            setImportNotice(`❌ Error limpiando Base_General: ${delRes.error || 'Error desconocido'}`);
            return;
          }
        }
        const saveBatchesRes = await saveSalesBatchesBulk(pendingImport.batches);
        if (saveBatchesRes && saveBatchesRes.success === false) {
          setImportNotice(`❌ Error guardando Base_General: ${saveBatchesRes.error || 'Error desconocido'}`);
          return;
        }

        let syncedCcCount = 0;
        if (syncCcOnImport && pendingImport.diagnostics.receivablesInvoicesCount > 0) {
          const ccPlan = planSyncReceivablesFromBaseGeneral({
            allRows: pendingImport.rows,
            cuentaCorriente,
            historialCobros,
          });
          if (ccPlan.toAdd.length > 0) {
            const ccSaveRes = await saveSalesCuentaCorrienteBulk(ccPlan.toAdd);
            if (!ccSaveRes || ccSaveRes.success !== false) {
              syncedCcCount = ccPlan.toAdd.length;
            }
          }
        }

        const ccSuffix =
          syncedCcCount > 0
            ? ` Se sincronizaron además ${syncedCcCount} factura(s) pendiente(s) en Cuenta_Corriente.`
            : '';

        setImportNotice(
          shouldReplace
            ? `✅ Base_General reemplazada con ${pendingImport.rows.length.toLocaleString('es-AR')} filas históricas desde "${pendingImport.fileName}".${ccSuffix}`
            : `✅ Se importaron ${pendingImport.rows.length.toLocaleString('es-AR')} filas históricas a Base_General.${ccSuffix}`
        );
      }
      setPendingImport(null);
    } catch (err: any) {
      setImportNotice(`❌ Error confirmando importación: ${err?.message || String(err)}`);
    } finally {
      setIsConfirmingImport(false);
    }
  };

  const previewModalConfig = useMemo(() => {
    if (!pendingImport) return null;
    if (pendingImport.kind === 'base_no_ventas') {
      return {
        fileName: pendingImport.fileName,
        sheetName: undefined,
        baseLabel: 'Base_No_Ventas',
        columns: ['Fecha', 'Hora', 'Local', 'Vendedor', 'Código', 'Artículo', 'Sector', 'Razón'],
        previewRows: pendingImport.records.slice(0, 6).map((nv) => [
          nv.fecha,
          nv.hora,
          formatSalesLocalDisplay(nv.local, branchDisplayNames),
          nv.vendedor,
          nv.codigo || '',
          nv.articulo || '',
          nv.sector,
          nv.razon,
        ]),
        totalCount: pendingImport.records.length,
        existingCount: noVentas.length,
        defaultMode: 'append' as SalesImportMode,
        diagnostics: undefined,
        syncReceivablesOption: undefined,
        replaceWarningNote: undefined,
      };
    }
    return {
      fileName: pendingImport.fileName,
      sheetName: pendingImport.sheetName,
      baseLabel: 'Base_General',
      columns: [
        'Fecha',
        'Local',
        'Factura',
        'Cliente',
        'Efectivo',
        'Débito',
        'Crédito',
        'MP / Transf.',
        'MODO',
        'Cta. Cte.',
        'Cheque',
        'Total',
      ],
      previewRows: pendingImport.rows.slice(0, 8).map((r) => [
        r.fecha,
        formatSalesLocalDisplay(r.local, branchDisplayNames),
        r.factura,
        r.cliente,
        r.efectivo ? formatARS(r.efectivo) : '—',
        r.debito ? formatARS(r.debito) : '—',
        r.credito ? formatARS(r.credito) : '—',
        r.mercadoPago ? formatARS(r.mercadoPago) : '—',
        r.modo ? formatARS(r.modo) : '—',
        r.cuentaCorriente ? formatARS(r.cuentaCorriente) : '—',
        r.cheque ? formatARS(r.cheque) : '—',
        formatARS(r.total),
      ]),
      totalCount: pendingImport.rows.length,
      existingCount: allRows.length,
      defaultMode: pendingImport.defaultMode || ('append' as SalesImportMode),
      diagnostics: pendingImport.diagnostics,
      syncReceivablesOption:
        pendingImport.diagnostics.receivablesInvoicesCount > 0
          ? {
              count: pendingImport.diagnostics.receivablesInvoicesCount,
              total: pendingImport.diagnostics.receivablesTotal,
              checked: syncCcOnImport,
              onChange: setSyncCcOnImport,
            }
          : undefined,
      replaceWarningNote:
        'Si solo querés corregir medios de pago sin perder cierres nuevos cargados en la página, cancelá y usá el botón "Auditar / Comparar Excel".',
    };
  }, [pendingImport, noVentas.length, allRows.length, branchDisplayNames, syncCcOnImport]);

  const cleanupModalConfig = useMemo<{
    baseLabel: string;
    options: SalesBaseCleanupOption[];
    footerNote?: string;
  }>(() => {
    const runCleanup = async (action: () => Promise<void>, successMessage: string) => {
      setIsCleaningBase(true);
      setImportNotice(null);
      try {
        await action();
        setImportNotice(successMessage);
        setShowCleanupModal(false);
      } catch (err: any) {
        setImportNotice(`❌ Error limpiando la base: ${err?.message || String(err)}`);
      } finally {
        setIsCleaningBase(false);
      }
    };

    if (subTab === 'base_no_ventas') {
      const hasActiveFilter =
        search.trim() !== '' ||
        branchFilter !== 'TODOS' ||
        activeColumnFilterEntries.length > 0;
      const filteredCount = filteredNoVentas.length;
      const canDeleteFiltered = hasActiveFilter && filteredCount > 0 && filteredCount < noVentas.length;

      return {
        baseLabel: 'Base_No_Ventas',
        options: [
          {
            id: 'nv-latest-import',
            title: 'Borrar última importación Excel',
            description: latestNoVentasImport
              ? `Elimina únicamente los ${latestNoVentasImport.count.toLocaleString('es-AR')} registros subidos en el último Excel${latestNoVentasImport.importedAtLabel ? ` (${latestNoVentasImport.importedAtLabel})` : ''}, sin tocar las cargas manuales.`
              : 'Elimina únicamente el último lote importado desde Excel.',
            disabledReason: 'No se encontró ningún lote importado desde Excel en Base_No_Ventas.',
            count: latestNoVentasImport?.count ?? 0,
            tone: 'amber',
            disabled: !latestNoVentasImport,
            onExecute: async () => {
              if (!latestNoVentasImport) return;
              await runCleanup(async () => {
                const res = await deleteSalesNoVentasBulk(latestNoVentasImport.ids);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Se eliminaron ${latestNoVentasImport.count.toLocaleString('es-AR')} registros de la última importación en Base_No_Ventas.`);
            },
          },
          {
            id: 'nv-filtered',
            title: 'Borrar filas filtradas actuales',
            description:
              'Elimina solo los registros de Base_No_Ventas que coinciden con tu búsqueda o filtros activos.',
            disabledReason:
              'Aplicá primero un filtro de búsqueda, sucursal o columna para borrar un subconjunto específico.',
            count: canDeleteFiltered ? filteredCount : 0,
            tone: 'amber',
            disabled: !canDeleteFiltered,
            onExecute: async () => {
              const ids = filteredNoVentas.map((nv) => nv.id);
              await runCleanup(async () => {
                const res = await deleteSalesNoVentasBulk(ids);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Se eliminaron ${ids.length.toLocaleString('es-AR')} registros filtrados de Base_No_Ventas.`);
            },
          },
          {
            id: 'nv-clear-all',
            title: 'Vaciar Base_No_Ventas completa',
            description:
              'Elimina absolutamente todos los registros de Base_No_Ventas (importados y manuales).',
            disabledReason: 'Base_No_Ventas ya está vacía.',
            count: noVentas.length,
            tone: 'red',
            disabled: noVentas.length === 0,
            onExecute: async () => {
              const ids = noVentas.map((nv) => nv.id);
              await runCleanup(async () => {
                const res = await deleteSalesNoVentasBulk(ids);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Base_No_Ventas vaciada (${ids.length.toLocaleString('es-AR')} registros eliminados).`);
            },
          },
        ],
      };
    }

    if (subTab === 'base_general') {
      const hasActiveFilter =
        search.trim() !== '' ||
        branchFilter !== 'TODOS' ||
        typeFilter !== 'TODOS' ||
        showDuplicatesOnly ||
        activeColumnFilterEntries.length > 0;
      const filteredRowCount = filteredBaseGeneral.length;
      const canDeleteFiltered =
        hasActiveFilter && filteredRowCount > 0 && filteredRowCount < allRows.length;

      return {
        baseLabel: 'Base_General',
        options: [
          {
            id: 'bg-latest-import',
            title: 'Borrar última importación histórica Excel',
            description: latestGeneralImport
              ? `Elimina los ${latestGeneralImport.batchIds.length} lotes (${latestGeneralImport.rowCount.toLocaleString('es-AR')} filas) del último Excel histórico${latestGeneralImport.importedAtLabel ? ` (${latestGeneralImport.importedAtLabel})` : ''}, sin tocar cierres diarios.`
              : 'Elimina únicamente la última importación histórica de Excel.',
            disabledReason: 'No se encontró ninguna importación histórica de Excel en Base_General.',
            count: latestGeneralImport?.rowCount ?? 0,
            countLabel: 'filas',
            tone: 'amber',
            disabled: !latestGeneralImport,
            onExecute: async () => {
              if (!latestGeneralImport) return;
              await runCleanup(async () => {
                const res = await deleteSalesBatchesBulk(latestGeneralImport.batchIds);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Se eliminó la última importación histórica (${latestGeneralImport.rowCount.toLocaleString('es-AR')} filas de Base_General).`);
            },
          },
          {
            id: 'bg-filtered',
            title: 'Borrar filas filtradas actuales',
            description:
              'Elimina únicamente las filas que coinciden con tus filtros activos en pantalla, conservando el resto de las filas de cada cierre.',
            disabledReason:
              'Aplicá primero un filtro (búsqueda, local, tipo, columna o duplicados) para borrar un subconjunto específico.',
            count: canDeleteFiltered ? filteredRowCount : 0,
            countLabel: 'filas',
            tone: 'amber',
            disabled: !canDeleteFiltered,
            onExecute: async () => {
              const rowIds = new Set<string>(filteredBaseGeneral.map((r) => String(r.id)));
              const plan = planBatchUpdatesForRowDeletion(batches, rowIds);
              await runCleanup(async () => {
                if (plan.batchesToUpdate.length > 0) {
                  await saveSalesBatchesBulk(plan.batchesToUpdate);
                }
                if (plan.batchIdsToDelete.length > 0) {
                  const res = await deleteSalesBatchesBulk(plan.batchIdsToDelete);
                  if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
                }
              }, `✅ Se eliminaron ${plan.deletedRowCount.toLocaleString('es-AR')} filas filtradas de Base_General.`);
            },
          },
          {
            id: 'bg-clear-all',
            title: 'Vaciar Base_General completa',
            description: `Elimina todas las ventas registradas en Base_General (${batches.length.toLocaleString('es-AR')} lotes en total).`,
            disabledReason: 'Base_General ya está vacía.',
            count: allRows.length,
            countLabel: 'filas',
            tone: 'red',
            disabled: batches.length === 0,
            onExecute: async () => {
              const allIds = batches.map((b) => b.id);
              const totalRowsCount = allRows.length;
              await runCleanup(async () => {
                const res = await deleteSalesBatchesBulk(allIds);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Base_General vaciada (${totalRowsCount.toLocaleString('es-AR')} filas eliminadas).`);
            },
          },
        ],
      };
    }
    return {
      baseLabel: 'Base_General',
      options: [],
    };
  }, [
    subTab,
    search,
    branchFilter,
    typeFilter,
    showDuplicatesOnly,
    activeColumnFilterEntries.length,
    filteredNoVentas,
    noVentas,
    latestNoVentasImport,
    filteredBaseGeneral,
    batches,
    allRows.length,
    latestGeneralImport,
  ]);

  const handleExportCurrentBase = () => {
    if (subTab === 'base_general') {
      const data = filteredBaseGeneral.map((r) => ({
        FECHA: r.fecha,
        LOCAL: r.local,
        VENDEDOR: r.vendedor,
        FACTURA: r.factura,
        'TIPO CLIENTE': r.tipoCliente,
        CLIENTE: r.cliente,
        'CÓDIGO': r.codigo,
        DETALLE: r.detalle,
        CANTIDAD: r.cantidad,
        'PRECIO UNITARIO': r.precioUnitario,
        EFECTIVO: r.efectivo,
        DEBITO: r.debito,
        CREDITO: r.credito,
        'MERCADO PAGO': r.mercadoPago,
        MODO: r.modo,
        'CUENTA CORRIENTE': r.cuentaCorriente,
        CHEQUE: r.cheque,
        'TIPO DE EMPRESA': r.tipoEmpresa,
        'FECHA DE PAGO': r.fechaPago,
        'MES / AÑO PAGO': r.mesAnioPago,
        'MES / AÑO': r.mesAnio,
        'DÍA': r.dia,
        TOTAL: r.total,
        HORA: r.hora,
        'HORA GRAF': r.horaGraf,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Base_General');
      XLSX.writeFile(wb, `Base_General_${getTodayIsoLocal()}.xlsx`);
    } else {
      const data = filteredNoVentas.map((nv) => ({
        FECHA: nv.fecha,
        HORA: nv.hora,
        'HORA GRAF': nv.horaGraf,
        LOCAL: nv.local,
        VENDEDOR: nv.vendedor,
        'CÓDIGO': nv.codigo,
        ARTICULO: nv.articulo,
        SECTOR: nv.sector,
        'RAZÓN DE NO COMPRA': nv.razon,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Base_No_Ventas');
      XLSX.writeFile(wb, `Base_No_Ventas_${getTodayIsoLocal()}.xlsx`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Selector de Base + Acciones Agrupadas */}
      <EditableZone id="sales.bases.commandBar" label="Barra Bases Ventas">
        <div className="bg-white p-3 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
            <button
              type="button"
              onClick={() => handleSwitchSubTab('base_general')}
              className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5 transition-colors ${
                subTab === 'base_general'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Base_General ({allRows.length})</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchSubTab('base_no_ventas')}
              className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5 transition-colors ${
                subTab === 'base_no_ventas'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Base_No_Ventas ({noVentas.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar código, factura, cliente..."
                className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] w-52"
              />
            </div>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
            >
              <option value="TODOS">Todos los locales</option>
              {localOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {displayLocal(loc)}
                </option>
              ))}
            </select>

            {subTab === 'base_general' && (
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
              >
                <option value="TODOS">Salón + Empresas</option>
                <option value="Salón">Solo Salón</option>
                <option value="Empresa">Solo Empresa</option>
              </select>
            )}

            {isAdmin && subTab === 'base_general' && showDuplicatesOnly && (
              <button
                type="button"
                onClick={handleCheckDuplicates}
                className="px-2.5 py-1.5 text-[11px] font-bold uppercase rounded-xs border bg-red-600 text-white border-red-700 flex items-center gap-1 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Salir de Duplicados</span>
              </button>
            )}

            {isAdmin && (
              <>
                <input
                  ref={baseGenFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportBaseGeneralExcel}
                  className="hidden"
                />
                <input
                  ref={baseNoVentasFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportNoVentasExcel}
                  className="hidden"
                />

                <ActionDropdownMenu
                  label="Herramientas"
                  icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                  items={[
                    ...(subTab === 'base_general'
                      ? [
                          {
                            id: 'audit-excel',
                            label: 'Auditar / Comparar Excel',
                            icon: <ShieldCheck className="w-3.5 h-3.5" />,
                            tone: 'accent' as const,
                            onClick: () => setShowAuditModal(true),
                          },
                          {
                            id: 'check-duplicates',
                            label: showDuplicatesOnly ? 'Ver Todos los Registros' : 'Detectar Duplicados',
                            icon: <AlertTriangle className="w-3.5 h-3.5" />,
                            tone: 'danger' as const,
                            onClick: handleCheckDuplicates,
                          },
                          {
                            id: 'import-base-gen',
                            label: 'Importar Histórico Excel',
                            icon: <Upload className="w-3.5 h-3.5" />,
                            dividerBefore: true,
                            onClick: () => baseGenFileRef.current?.click(),
                          },
                        ]
                      : [
                          {
                            id: 'import-no-ventas',
                            label: 'Importar Excel No Ventas',
                            icon: <Upload className="w-3.5 h-3.5" />,
                            onClick: () => baseNoVentasFileRef.current?.click(),
                          },
                        ]),
                    {
                      id: 'cleanup-base',
                      label: 'Limpiar / Borrar Registros',
                      icon: <Trash2 className="w-3.5 h-3.5" />,
                      tone: 'danger' as const,
                      dividerBefore: true,
                      onClick: () => setShowCleanupModal(true),
                    },
                  ]}
                />
              </>
            )}

            <button
              type="button"
              onClick={handleExportCurrentBase}
              className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Excel</span>
            </button>
          </div>
        </div>
      </EditableZone>

      {duplicateAlert && (
        <div
          className={`p-3 rounded-xs text-xs font-bold space-y-2.5 border ${
            extraCopyRowIds.size > 0
              ? 'bg-red-50 border-red-300 text-red-900'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{duplicateAlert}</span>
            <div className="flex items-center gap-2 shrink-0">
              {isAdmin && extraCopyRowIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleSelectExtraDuplicateCopies}
                  className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white text-[10px] font-black uppercase rounded-xs cursor-pointer"
                >
                  Seleccionar todas las copias sobrantes ({extraCopyRowIds.size})
                </button>
              )}
              {showDuplicatesOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDuplicatesOnly(false);
                    setDuplicateAlert(null);
                  }}
                  className="px-2.5 py-1 bg-white border border-red-300 text-red-900 text-[10px] font-bold uppercase rounded-xs hover:bg-red-100 cursor-pointer"
                >
                  Ver Todos
                </button>
              )}
              {duplicateBatchIds.size === 0 && (
                <button
                  type="button"
                  onClick={() => setDuplicateAlert(null)}
                  className="underline text-[11px] shrink-0 cursor-pointer"
                >
                  Cerrar aviso
                </button>
              )}
            </div>
          </div>

          {duplicateDays.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-red-200/80">
              {duplicateDays.map((day) => (
                <div
                  key={day.dayKey}
                  className="flex items-center gap-2 bg-white border border-red-200 rounded-xs px-2.5 py-1.5 text-[11px] text-red-950"
                >
                  <span className="font-black">
                    {day.fechaDisplay} · {formatSalesLocalDisplay(day.local, branchDisplayNames)}
                  </span>
                  <span className="font-normal text-red-800">
                    ({day.duplicateInvoiceCount}/{day.totalInvoicesOnDay} fact. duplicadas ·{' '}
                    {day.reason === 'multiple_uploads'
                      ? `${day.uploadCount} cargas`
                      : 'cierre repetido en planilla'}
                    )
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds(new Set(day.extraCopyRowIds));
                        setConfirmBulkSelectedDelete(false);
                      }}
                      className="px-2 py-0.5 bg-red-100 hover:bg-red-200 text-red-900 text-[10px] font-black uppercase rounded-xs cursor-pointer"
                    >
                      Seleccionar copia ({day.extraCopyRowCount})
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {importNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold flex items-center justify-between gap-3">
          <span>{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="text-emerald-800 hover:text-emerald-950 cursor-pointer shrink-0"
            aria-label="Cerrar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Barra compacta de Edición Admin o Modo Consulta (Sucursales) + Filtros Excel activos + Selección múltiple */}
      <div className="bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <span className="inline-flex items-center gap-1.5 text-[#18231C] font-bold">
              <Pencil className="w-3 h-3 text-[#B9522F]" />
              <span>Edición rápida: clic en cualquier celda para corregir · Enter guarda · Esc cancela</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#18231C] font-bold">
              <Eye className="w-3.5 h-3.5 text-[#2D4A36]" />
              <span>Modo Consulta (Solo Lectura) · Podés buscar, filtrar por columna y exportar sin modificar registros</span>
            </span>
          )}

          {hasAnyColumnFilterOrSort && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeColumnFilterEntries.map(([colKey, set]) => (
                  <span
                    key={colKey}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FDB813]/25 border border-[#18231C]/30 rounded-xs text-[10px] font-black text-[#18231C]"
                  >
                    <span>
                      {colKey.toUpperCase()}: {set.size}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleApplyColumnFilter(colKey, null)}
                      className="hover:text-red-700 cursor-pointer"
                      aria-label={`Quitar filtro ${colKey}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {sortState && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-black">
                    <span>
                      ORDEN: {sortState.key.toUpperCase()} {sortState.direction === 'asc' ? '↑' : '↓'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSortState(null)}
                      className="hover:text-white cursor-pointer"
                      aria-label="Quitar orden"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setColumnFilters({});
                    setSortState(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-red-50 border border-[#DCD4C9] text-[10px] font-bold uppercase text-[#18231C] hover:text-red-700 rounded-xs cursor-pointer"
                >
                  <FilterX className="w-3 h-3" />
                  <span>Limpiar filtros</span>
                </button>
              </div>
            )}
          </div>

          {isAdmin && selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-red-50 border border-red-300 rounded-xs px-2.5 py-1">
              <span className="text-[11px] font-black text-red-900 tabular-nums">
                {selectedIds.size} seleccionado{selectedIds.size === 1 ? '' : 's'}
              </span>
              {!confirmBulkSelectedDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-[10px] font-bold text-[#575247] hover:text-[#18231C] underline cursor-pointer"
                  >
                    Deseleccionar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkSelectedDelete(true)}
                    className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Borrar seleccionados</span>
                  </button>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-bold text-red-900">¿Seguro?</span>
                  <button
                    type="button"
                    disabled={isDeletingSelected}
                    onClick={handleConfirmDeleteSelected}
                    className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white text-[10px] font-black uppercase rounded-xs cursor-pointer disabled:opacity-50"
                  >
                    {isDeletingSelected ? 'Borrando...' : 'Sí, borrar'}
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingSelected}
                    onClick={() => setConfirmBulkSelectedDelete(false)}
                    className="px-2 py-1 bg-white border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                </>
              )}
            </div>
          )}
      </div>

      {/* SUBTAB 1: BASE_GENERAL (25 COLUMNAS EXACTAS + FILTROS EXCEL + EDICIÓN EN LÍNEA) */}
      {subTab === 'base_general' && (() => {
        const visibleRows = filteredBaseGeneral.slice(0, pageLimit);
        const visibleIds = visibleRows.map((r) => r.id);
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
        const renderGenHeader = (
          key: string,
          label: string,
          align: 'left' | 'right' = 'left'
        ) => (
          <ExcelColumnHeader
            key={key}
            columnKey={key}
            label={label}
            align={align}
            isNumeric={generalNumericCols.has(key)}
            thClassName="py-2 px-2"
            activeSelectedValues={columnFilters[key]}
            sortState={sortState}
            getUniqueValues={() =>
              getColumnUniqueValues(
                baseGeneralPreColumnFilter,
                key,
                columnFilters,
                generalColumnGetters,
                { isNumeric: generalNumericCols.has(key) }
              )
            }
            onApplyFilter={handleApplyColumnFilter}
            onChangeSort={setSortState}
          />
        );

        return (
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-left text-[10px]">
                <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] font-black uppercase text-[#18231C] sticky top-0 z-10 whitespace-nowrap">
                  <tr>
                    {isAdmin && (
                      <th className="py-2 px-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={() => toggleSelectAllVisible(visibleIds)}
                          title="Seleccionar filas visibles"
                          aria-label="Seleccionar filas visibles de Base_General"
                          className="accent-[#18231C] cursor-pointer"
                        />
                      </th>
                    )}
                    {renderGenHeader('fecha', 'FECHA')}
                    {renderGenHeader('local', 'LOCAL')}
                    {renderGenHeader('vendedor', 'VENDEDOR')}
                    {renderGenHeader('factura', 'FACTURA')}
                    {renderGenHeader('tipoCliente', 'TIPO CLIENTE')}
                    {renderGenHeader('cliente', 'CLIENTE')}
                    {renderGenHeader('codigo', 'CÓDIGO')}
                    {renderGenHeader('detalle', 'DETALLE')}
                    {renderGenHeader('cantidad', 'CANT', 'right')}
                    {renderGenHeader('precioUnitario', 'P. UNIT', 'right')}
                    {renderGenHeader('efectivo', 'EFECTIVO', 'right')}
                    {renderGenHeader('debito', 'DÉBITO', 'right')}
                    {renderGenHeader('credito', 'CRÉDITO', 'right')}
                    {renderGenHeader('mercadoPago', 'MERCADO PAGO', 'right')}
                    {renderGenHeader('modo', 'MODO', 'right')}
                    {renderGenHeader('cuentaCorriente', 'CTA CTE', 'right')}
                    {renderGenHeader('cheque', 'CHEQUE', 'right')}
                    {renderGenHeader('tipoEmpresa', 'TIPO EMPRESA')}
                    {renderGenHeader('fechaPago', 'FECHA PAGO')}
                    {renderGenHeader('mesAnioPago', 'MES / AÑO PAGO')}
                    {renderGenHeader('mesAnio', 'MES / AÑO')}
                    {renderGenHeader('dia', 'DÍA')}
                    {renderGenHeader('total', 'TOTAL', 'right')}
                    {renderGenHeader('hora', 'HORA')}
                    {renderGenHeader('horaGraf', 'HORA GRAF')}
                    <th className="py-2 px-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC] whitespace-nowrap">
                  {visibleRows.map((r) => {
                    const isExtraDupCopy = extraCopyRowIds.has(r.id);
                    const isOrigDup = !isExtraDupCopy && duplicateRowIds.has(r.id);
                    const isSelected = selectedIds.has(r.id);
                    return (
                      <tr
                        key={r.id}
                        className={
                          isSelected
                            ? 'bg-amber-100/80'
                            : isExtraDupCopy
                              ? 'bg-red-100 hover:bg-red-200/80'
                              : isOrigDup
                                ? 'bg-amber-50/70 hover:bg-amber-100/60'
                                : 'hover:bg-amber-50/40'
                        }
                      >
                        {isAdmin && (
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleRowSelection(r.id)}
                              aria-label={`Seleccionar fila ${r.factura || r.id}`}
                              className="accent-[#18231C] cursor-pointer"
                            />
                          </td>
                        )}
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.fecha || ''}
                          tdClassName="py-1.5 px-2 font-mono"
                          onSave={(v) => handleEditGeneralCell(r, 'fecha', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={normalizeSalesLocal(r.local)}
                          displayValue={displayLocal(r.local)}
                          inputType="select"
                          selectOptions={localSelectOptions}
                          tdClassName="py-1.5 px-2 font-bold"
                          onSave={(v) => handleEditGeneralCell(r, 'local', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.vendedor || ''}
                          tdClassName="py-1.5 px-2"
                          onSave={(v) => handleEditGeneralCell(r, 'vendedor', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.factura || ''}
                          tdClassName="py-1.5 px-2 font-mono font-semibold"
                          onSave={(v) => handleEditGeneralCell(r, 'factura', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.tipoCliente || 'Salón'}
                          inputType="select"
                          selectOptions={[
                            { value: 'Salón', label: 'Salón' },
                            { value: 'Empresa', label: 'Empresa' },
                          ]}
                          tdClassName="py-1.5 px-2"
                          onSave={(v) => handleEditGeneralCell(r, 'tipoCliente', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.cliente || ''}
                          tdClassName="py-1.5 px-2 max-w-[160px] truncate"
                          onSave={(v) => handleEditGeneralCell(r, 'cliente', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.codigo || ''}
                          tdClassName="py-1.5 px-2 font-mono"
                          onSave={(v) => handleEditGeneralCell(r, 'codigo', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.detalle || ''}
                          tdClassName="py-1.5 px-2 max-w-[210px] truncate"
                          onSave={(v) => handleEditGeneralCell(r, 'detalle', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.cantidad ?? 0)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'cantidad', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.precioUnitario ?? 0)}
                          displayValue={formatARS(r.precioUnitario)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'precioUnitario', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.efectivo ?? 0)}
                          displayValue={formatARS(r.efectivo)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'efectivo', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.debito ?? 0)}
                          displayValue={formatARS(r.debito)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'debito', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.credito ?? 0)}
                          displayValue={formatARS(r.credito)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'credito', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.mercadoPago ?? 0)}
                          displayValue={formatARS(r.mercadoPago)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'mercadoPago', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.modo ?? 0)}
                          displayValue={formatARS(r.modo)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'modo', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.cuentaCorriente ?? 0)}
                          displayValue={formatARS(r.cuentaCorriente)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'cuentaCorriente', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.cheque ?? 0)}
                          displayValue={formatARS(r.cheque)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'cheque', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.tipoEmpresa || ''}
                          displayValue={r.tipoEmpresa || '-'}
                          tdClassName="py-1.5 px-2"
                          onSave={(v) => handleEditGeneralCell(r, 'tipoEmpresa', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.fechaPago || ''}
                          displayValue={r.fechaPago || '-'}
                          tdClassName="py-1.5 px-2 font-mono"
                          onSave={(v) => handleEditGeneralCell(r, 'fechaPago', v)}
                        />
                        <td className="py-1.5 px-2 font-mono text-[#6F6860]">{r.mesAnioPago || '-'}</td>
                        <td className="py-1.5 px-2 text-[#6F6860]">{r.mesAnio}</td>
                        <td className="py-1.5 px-2 text-[#6F6860]">{r.dia}</td>
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(r.total ?? 0)}
                          displayValue={formatARS(r.total)}
                          inputType="number"
                          align="right"
                          tdClassName="py-1.5 px-2 font-black text-[#18231C] tabular-nums"
                          onSave={(v) => handleEditGeneralCell(r, 'total', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.hora || ''}
                          displayValue={r.hora || '-'}
                          tdClassName="py-1.5 px-2 font-mono"
                          onSave={(v) => handleEditGeneralCell(r, 'hora', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={r.horaGraf || ''}
                          displayValue={r.horaGraf || '-'}
                          tdClassName="py-1.5 px-2 font-mono"
                          onSave={(v) => handleEditGeneralCell(r, 'horaGraf', v)}
                        />
                        <td className="py-1.5 px-2">
                          {isAdmin && (
                            confirmDeleteBatchRowId === r.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await handleDeleteGeneralRowsByIds(new Set([r.id]));
                                    setConfirmDeleteBatchRowId(null);
                                  }}
                                  className="px-1.5 py-0.5 bg-red-700 hover:bg-red-800 text-white text-[9px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Sí
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBatchRowId(null)}
                                  className="px-1.5 py-0.5 bg-neutral-200 hover:bg-neutral-300 text-[#18231C] text-[9px] font-bold uppercase rounded-xs cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBatchRowId(r.id)}
                                className="p-1 text-neutral-400 hover:text-red-600 cursor-pointer"
                                title="Eliminar solo esta fila"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredBaseGeneral.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 27 : 26} className="py-12 text-center text-xs text-[#6F6860]">
                        No se encontraron filas en Base_General con los filtros actuales.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredBaseGeneral.length > pageLimit && (
              <div className="p-2.5 bg-[#FAF8F5] border-t border-[#DCD4C9] flex items-center justify-between text-xs">
                <span className="text-[#6F6860]">
                  Mostrando {pageLimit} de {filteredBaseGeneral.length} filas
                </span>
                <button
                  type="button"
                  onClick={() => setPageLimit((p) => p + 300)}
                  className="px-3 py-1 bg-[#18231C] text-[#FDB813] font-bold uppercase text-[10px] rounded-xs cursor-pointer"
                >
                  Cargar 300 filas más
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* SUBTAB 2: BASE_NO_VENTAS (9 COLUMNAS + FILTROS EXCEL + EDICIÓN EN LÍNEA + SELECCIÓN MÚLTIPLE) */}
      {subTab === 'base_no_ventas' && (() => {
        const visibleIds = filteredNoVentas.map((nv) => nv.id);
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
        const renderNvHeader = (key: string, label: string) => (
          <ExcelColumnHeader
            key={key}
            columnKey={key}
            label={label}
            isNumeric={noVentasNumericCols.has(key)}
            thClassName="py-2.5 px-3"
            activeSelectedValues={columnFilters[key]}
            sortState={sortState}
            getUniqueValues={() =>
              getColumnUniqueValues(
                noVentasPreColumnFilter,
                key,
                columnFilters,
                noVentasColumnGetters,
                { isNumeric: noVentasNumericCols.has(key) }
              )
            }
            onApplyFilter={handleApplyColumnFilter}
            onChangeSort={setSortState}
          />
        );

        const sectorSelectOpts = productSectorOptions.map((s) => ({ value: s, label: s }));

        return (
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] text-[10px] font-black uppercase text-[#18231C] sticky top-0 z-10 whitespace-nowrap">
                  <tr>
                    {isAdmin && (
                      <th className="py-2.5 px-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={() => toggleSelectAllVisible(visibleIds)}
                          title="Seleccionar todas las filas visibles"
                          aria-label="Seleccionar filas visibles de Base_No_Ventas"
                          className="accent-[#18231C] cursor-pointer"
                        />
                      </th>
                    )}
                    {renderNvHeader('fecha', 'FECHA')}
                    {renderNvHeader('hora', 'HORA')}
                    {renderNvHeader('horaGraf', 'HORA GRAF')}
                    {renderNvHeader('local', 'LOCAL')}
                    {renderNvHeader('vendedor', 'VENDEDOR')}
                    {renderNvHeader('codigo', 'CÓDIGO')}
                    {renderNvHeader('articulo', 'ARTICULO')}
                    {renderNvHeader('sector', 'SECTOR')}
                    {renderNvHeader('razon', 'RAZÓN DE NO COMPRA')}
                    {isAdmin && <th className="py-2.5 px-2 text-right"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {filteredNoVentas.map((nv) => {
                    const isSelected = selectedIds.has(nv.id);
                    const reasonOpts = Array.from(
                      new Set([...(SALES_NO_VENTA_REASONS as readonly string[]), nv.razon].filter(Boolean))
                    ).map((r) => ({ value: r, label: r }));
                    return (
                      <tr
                        key={nv.id}
                        className={isSelected ? 'bg-amber-100/80' : 'hover:bg-amber-50/40'}
                      >
                        {isAdmin && (
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleRowSelection(nv.id)}
                              aria-label={`Seleccionar no venta ${nv.id}`}
                              className="accent-[#18231C] cursor-pointer"
                            />
                          </td>
                        )}
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.fecha || ''}
                          tdClassName="py-1.5 px-3 font-mono whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'fecha', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.hora || ''}
                          tdClassName="py-1.5 px-3 font-mono whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'hora', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={String(nv.horaGraf)}
                          displayValue={String(nv.horaGraf).padStart(2, '0')}
                          inputType="number"
                          tdClassName="py-1.5 px-3 font-mono whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'horaGraf', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={normalizeNoVentaLocal(nv.local)}
                          displayValue={displayLocal(normalizeNoVentaLocal(nv.local))}
                          inputType="select"
                          selectOptions={localSelectOptions}
                          tdClassName="py-1.5 px-3 font-bold whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'local', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.vendedor || ''}
                          tdClassName="py-1.5 px-3"
                          onSave={(v) => handleEditNoVentaCell(nv, 'vendedor', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.codigo || ''}
                          displayValue={nv.codigo || '-'}
                          tdClassName="py-1.5 px-3 font-mono whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'codigo', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.articulo || ''}
                          displayValue={nv.articulo || '-'}
                          tdClassName="py-1.5 px-3"
                          onSave={(v) => handleEditNoVentaCell(nv, 'articulo', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.sector || 'GENERAL'}
                          inputType="select"
                          selectOptions={
                            sectorSelectOpts.some((o) => o.value === nv.sector)
                              ? sectorSelectOpts
                              : [{ value: nv.sector || 'GENERAL', label: nv.sector || 'GENERAL' }, ...sectorSelectOpts]
                          }
                          tdClassName="py-1.5 px-3 font-bold whitespace-nowrap"
                          onSave={(v) => handleEditNoVentaCell(nv, 'sector', v)}
                        />
                        <InlineEditableCell
                          isAdmin={isAdmin}
                          value={nv.razon || ''}
                          inputType="select"
                          selectOptions={reasonOpts}
                          tdClassName="py-1.5 px-3"
                          onSave={(v) => handleEditNoVentaCell(nv, 'razon', v)}
                        />
                        {isAdmin && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {confirmDeleteNoVentaId === nv.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteSalesNoVenta(nv.id);
                                    setConfirmDeleteNoVentaId(null);
                                  }}
                                  className="px-1.5 py-0.5 bg-red-700 hover:bg-red-800 text-white text-[9px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Sí
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteNoVentaId(null)}
                                  className="px-1.5 py-0.5 bg-neutral-200 hover:bg-neutral-300 text-[#18231C] text-[9px] font-bold uppercase rounded-xs cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteNoVentaId(nv.id)}
                                className="p-1 text-neutral-400 hover:text-red-600 cursor-pointer"
                                title="Eliminar este registro de No Venta"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredNoVentas.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 11 : 9} className="py-10 text-center text-xs text-[#6F6860]">
                        No se encontraron registros en Base_No_Ventas con los filtros actuales.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Modales de Importación, Auditoría y Limpieza (Exclusivos Admin) */}
      {isAdmin && (
        <>
          <SalesImportPreviewModal
            open={Boolean(previewModalConfig)}
            fileName={previewModalConfig?.fileName || ''}
            sheetName={previewModalConfig?.sheetName}
            baseLabel={previewModalConfig?.baseLabel || ''}
            columns={previewModalConfig?.columns || []}
            previewRows={previewModalConfig?.previewRows || []}
            totalCount={previewModalConfig?.totalCount || 0}
            existingCount={previewModalConfig?.existingCount || 0}
            canReplaceAll={isAdmin}
            defaultMode={previewModalConfig?.defaultMode}
            diagnostics={previewModalConfig?.diagnostics}
            syncReceivablesOption={previewModalConfig?.syncReceivablesOption}
            replaceWarningNote={previewModalConfig?.replaceWarningNote}
            isConfirming={isConfirmingImport}
            onConfirm={handleConfirmPendingImport}
            onCancel={() => {
              if (!isConfirmingImport) setPendingImport(null);
            }}
          />

          <SalesBaseAuditModal
            open={showAuditModal}
            batches={batches}
            allRows={allRows}
            cuentaCorriente={cuentaCorriente}
            historialCobros={historialCobros}
            isAdmin={isAdmin}
            userEmail={userSession.email || ''}
            onClose={() => setShowAuditModal(false)}
            onRepairedNotice={(msg) => setImportNotice(msg)}
            onOpenReplaceImport={handleOpenReplaceFromAudit}
          />

          <SalesBaseCleanupModal
            open={showCleanupModal}
            baseLabel={cleanupModalConfig.baseLabel}
            isBusy={isCleaningBase}
            options={cleanupModalConfig.options}
            footerNote={cleanupModalConfig.footerNote}
            onClose={() => {
              if (!isCleaningBase) setShowCleanupModal(false);
            }}
          />
        </>
      )}
    </div>
  );
};
