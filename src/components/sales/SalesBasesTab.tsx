import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  PriceListItem,
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
  UserSession,
} from '../../types';
import {
  deleteSalesBatch,
  deleteSalesBatchesBulk,
  deleteSalesNoVenta,
  deleteSalesNoVentasBulk,
  saveSalesBaseProducto,
  saveSalesBatchesBulk,
  saveSalesNoVentasBulk,
} from '../../services/firebase';
import {
  savePriceListItem,
  syncFullPriceListToSalesBase,
} from '../../services/pricingFirebase';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  recalculatePriceListItem,
} from '../../utils/pricingEngine';
import {
  findDuplicateInvoiceBatchIds,
  formatARS,
  formatSalesLocalDisplay,
  getTodayIsoLocal,
  mapCategoryToSector,
  mapSalesSectorToPriceSectorKey,
  normalizeSalesLocal,
  parseArgentineNumber,
  SALES_SECTORS,
  UnifiedProductDictionary,
} from '../../utils/salesHelpers';
import { parseNoVentasMatrix } from '../../utils/noVentasImport';
import {
  findLatestHistoricalSalesBatches,
  findLatestNoVentasImportBatch,
  isSalesBaseAdmin,
  parseBaseGeneralMatrix,
  parseBaseProductoMatrix,
} from '../../utils/salesBaseMaintenance';
import { SalesImportMode, SalesImportPreviewModal } from './SalesImportPreviewModal';
import { SalesBaseCleanupModal, SalesBaseCleanupOption } from './SalesBaseCleanupModal';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

interface SalesBasesTabProps {
  initialSubTab?: 'base_general' | 'base_no_ventas' | 'base_producto';
  batches: SalesBatchRecord[];
  allRows: SalesGeneralRow[];
  noVentas: SalesNoVentaRecord[];
  baseProducto: SalesBaseProductoItem[];
  priceListItems?: PriceListItem[];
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
  baseProducto,
  priceListItems = [],
  productDict,
  userSession,
  branchDisplayNames = [],
  ignoreCreditNotesInDuplicateCheck = true,
}) => {
  const displayLocal = (raw?: string) => formatSalesLocalDisplay(raw, branchDisplayNames);
  const [subTab, setSubTab] = useState<'base_general' | 'base_no_ventas' | 'base_producto'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('TODOS');
  const [typeFilter, setTypeFilter] = useState('TODOS');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [duplicateAlert, setDuplicateAlert] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [pasteProdText, setPasteProdText] = useState('');
  const [pageLimit, setPageLimit] = useState(150);

  // Estados específicos de sincronización Base_Producto <-> Lista de Precios
  const [prodSectorFilter, setProdSectorFilter] = useState('TODOS');
  const [prodSourceFilter, setProdSourceFilter] = useState<'TODOS' | 'price_list' | 'manual' | 'catalog'>('TODOS');
  const [prodPageLimit, setProdPageLimit] = useState(200);
  const [isSyncingPriceList, setIsSyncingPriceList] = useState(false);
  const [showExternalImport, setShowExternalImport] = useState(false);
  const [promotingCode, setPromotingCode] = useState<string | null>(null);
  const [quickCode, setQuickCode] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickSector, setQuickSector] = useState<string>('INDUSTRIA');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCost, setQuickCost] = useState('');
  const [syncNewToPriceList, setSyncNewToPriceList] = useState(true);
  const [isSavingQuickProduct, setIsSavingQuickProduct] = useState(false);

  const baseGenFileRef = useRef<HTMLInputElement | null>(null);
  const baseNoVentasFileRef = useRef<HTMLInputElement | null>(null);
  const baseProdFileRef = useRef<HTMLInputElement | null>(null);

  type PendingImportState =
    | {
        kind: 'base_no_ventas';
        fileName: string;
        records: SalesNoVentaRecord[];
      }
    | {
        kind: 'base_general';
        fileName: string;
        rows: SalesGeneralRow[];
        batches: SalesBatchRecord[];
      }
    | {
        kind: 'base_producto';
        fileName: string;
        items: SalesBaseProductoItem[];
      };

  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [isCleaningBase, setIsCleaningBase] = useState(false);
  const [confirmDeleteBatchRowId, setConfirmDeleteBatchRowId] = useState<string | null>(null);
  const [confirmDeleteNoVentaId, setConfirmDeleteNoVentaId] = useState<string | null>(null);

  const isAdmin = useMemo(() => isSalesBaseAdmin(userSession), [userSession]);
  const latestNoVentasImport = useMemo(() => findLatestNoVentasImportBatch(noVentas), [noVentas]);
  const latestGeneralImport = useMemo(() => findLatestHistoricalSalesBatches(batches), [batches]);

  const { duplicateCompositeKeys, duplicateBatchIds, duplicateRowCount } = useMemo(
    () => findDuplicateInvoiceBatchIds(batches, ignoreCreditNotesInDuplicateCheck),
    [batches, ignoreCreditNotesInDuplicateCheck]
  );

  const localOptions = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => {
      if (r.local) set.add(normalizeSalesLocal(r.local));
    });
    noVentas.forEach((nv) => {
      if (nv.local) set.add(normalizeSalesLocal(nv.local));
    });
    return Array.from(set).sort();
  }, [allRows, noVentas]);

  const filteredBaseGeneral = useMemo(() => {
    const q = search.toLowerCase().trim();
    return allRows.filter((r) => {
      const comp = String(r.factura || '').trim().toUpperCase();
      const rowKey = `${normalizeSalesLocal(r.local)}|${String(r.dateIso || r.fecha || '').trim()}|${comp}`;
      if (showDuplicatesOnly && !duplicateCompositeKeys.has(rowKey)) {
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
        !(r.vendedor || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allRows, search, branchFilter, typeFilter, showDuplicatesOnly, duplicateCompositeKeys]);

  const filteredNoVentas = useMemo(() => {
    const q = search.toLowerCase().trim();
    return noVentas.filter((nv) => {
      if (branchFilter !== 'TODOS' && normalizeSalesLocal(nv.local) !== branchFilter) return false;
      if (
        q &&
        !(nv.articulo || '').toLowerCase().includes(q) &&
        !(nv.codigo || '').toLowerCase().includes(q) &&
        !(nv.sector || '').toLowerCase().includes(q) &&
        !(nv.razon || '').toLowerCase().includes(q) &&
        !(nv.vendedor || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [noVentas, search, branchFilter]);

  const priceListCodeSet = useMemo(() => {
    const s = new Set<string>();
    priceListItems.forEach((it) => {
      const c = String(it.code || '').trim().toUpperCase();
      if (c) s.add(c);
    });
    return s;
  }, [priceListItems]);

  const persistedBaseCodeSet = useMemo(() => {
    const s = new Set<string>();
    baseProducto.forEach((bp) => {
      const c = String(bp.code || '').trim().toUpperCase();
      if (c) s.add(c);
    });
    return s;
  }, [baseProducto]);

  const productSyncStats = useMemo(() => {
    let fromPriceList = 0;
    let manualOnly = 0;
    let catalogOnly = 0;
    productDict.list.forEach((p) => {
      const codeKey = p.code.toUpperCase();
      if (p.source === 'price_list' || priceListCodeSet.has(codeKey)) fromPriceList++;
      else if (p.source === 'catalog') catalogOnly++;
      else manualOnly++;
    });
    let pendingPersistCount = 0;
    priceListCodeSet.forEach((code) => {
      if (!persistedBaseCodeSet.has(code)) pendingPersistCount++;
    });
    return {
      total: productDict.list.length,
      fromPriceList,
      manualOnly,
      catalogOnly,
      pendingPersistCount,
    };
  }, [productDict.list, priceListCodeSet, persistedBaseCodeSet]);

  const productSectorOptions = useMemo(() => {
    const set = new Set<string>(SALES_SECTORS as readonly string[]);
    productDict.list.forEach((p) => {
      if (p.sector) set.add(p.sector);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [productDict.list]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    return productDict.list.filter((p) => {
      const resolvedSource: 'price_list' | 'manual' | 'catalog' =
        p.source === 'price_list' || priceListCodeSet.has(p.code.toUpperCase())
          ? 'price_list'
          : p.source === 'catalog'
            ? 'catalog'
            : 'manual';

      if (prodSectorFilter !== 'TODOS' && p.sector !== prodSectorFilter) return false;
      if (prodSourceFilter !== 'TODOS' && resolvedSource !== prodSourceFilter) return false;
      if (
        q &&
        !p.code.toLowerCase().includes(q) &&
        !p.name.toLowerCase().includes(q) &&
        !p.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [productDict.list, search, prodSectorFilter, prodSourceFilter, priceListCodeSet]);

  const handleSyncAllFromPriceList = async () => {
    if (priceListItems.length === 0) {
      setImportNotice('No hay artículos cargados en Lista de Precios todavía para sincronizar.');
      return;
    }
    setIsSyncingPriceList(true);
    setImportNotice(null);
    try {
      const res = await syncFullPriceListToSalesBase(priceListItems, baseProducto);
      if (res.success) {
        setImportNotice(
          `✅ Sincronización completa: ${res.syncedCount} artículos de Lista de Precios guardados en Base_Producto (${res.totalCount} códigos unificados).`
        );
      } else {
        setImportNotice(`❌ No se pudo sincronizar: ${res.error || 'Error desconocido'}`);
      }
    } finally {
      setIsSyncingPriceList(false);
    }
  };

  const handleQuickAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = quickCode.trim();
    const cleanName = quickName.trim();
    if (!cleanCode || !cleanName) return;

    setIsSavingQuickProduct(true);
    setImportNotice(null);
    try {
      const parsedLista = quickPrice ? parseArgentineNumber(quickPrice) : 0;
      const parsedCosto = quickCost ? parseArgentineNumber(quickCost) : 0;
      const normalizedSector = mapCategoryToSector(quickSector);
      const nowIso = new Date().toISOString();

      if (syncNewToPriceList) {
        const priceSector = mapSalesSectorToPriceSectorKey(normalizedSector);
        const rawPriceItem: PriceListItem = {
          id: `PLI-${priceSector}-${cleanCode.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}`,
          sector: priceSector,
          sectorCode: DEFAULT_PRICING_MODULE_CONFIG.sectorRules[priceSector]?.sectorCode || 1,
          code: cleanCode,
          name: cleanName,
          costo: parsedCosto,
          empSinIva: 0,
          mayorSinIva: 0,
          empresa: 0,
          publico: parsedLista > 0 ? Math.round(parsedLista / 1.21) : 0,
          lista: parsedLista,
          lista1: parsedLista > 0 ? Math.round(parsedLista * 1.08) : 0,
          useAutoFormula: parsedCosto > 0 && parsedLista === 0,
          updatedAt: nowIso,
        };
        const calculated = recalculatePriceListItem(rawPriceItem, DEFAULT_PRICING_MODULE_CONFIG);
        await savePriceListItem(calculated);
        setImportNotice(
          `✅ Producto "${cleanCode} - ${cleanName}" guardado en Lista de Precios (${priceSector}) y sincronizado automáticamente en Base_Producto.`
        );
      } else {
        const mergedMap = new Map<string, SalesBaseProductoItem>();
        baseProducto.forEach((bp) => mergedMap.set(bp.code.toUpperCase(), bp));
        mergedMap.set(cleanCode.toUpperCase(), {
          code: cleanCode,
          name: cleanName,
          sector: normalizedSector,
          price: parsedLista > 0 ? parsedLista : undefined,
          source: 'manual',
          updatedAt: nowIso,
        });
        await saveSalesBaseProducto(Array.from(mergedMap.values()));
        setImportNotice(`✅ Producto "${cleanCode} - ${cleanName}" agregado a Base_Producto.`);
      }

      setQuickCode('');
      setQuickName('');
      setQuickPrice('');
      setQuickCost('');
    } catch (err: any) {
      setImportNotice(`❌ Error guardando producto: ${err?.message || String(err)}`);
    } finally {
      setIsSavingQuickProduct(false);
    }
  };

  const handlePromoteProductToPriceList = async (p: SalesBaseProductoItem) => {
    setPromotingCode(p.code);
    setImportNotice(null);
    try {
      const priceSector = mapSalesSectorToPriceSectorKey(p.sector);
      const lista = Number(p.price || 0);
      const empSinIva = Number(p.corpPrice || 0);
      const rawPriceItem: PriceListItem = {
        id: `PLI-${priceSector}-${p.code.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}`,
        sector: priceSector,
        sectorCode: DEFAULT_PRICING_MODULE_CONFIG.sectorRules[priceSector]?.sectorCode || 1,
        code: p.code,
        name: p.name || p.code,
        costo: 0,
        empSinIva,
        mayorSinIva: empSinIva,
        empresa: empSinIva > 0 ? Math.round(empSinIva * 1.21) : 0,
        publico: lista > 0 ? Math.round(lista / 1.21) : 0,
        lista,
        lista1: lista > 0 ? Math.round(lista * 1.08) : 0,
        useAutoFormula: false,
        updatedAt: new Date().toISOString(),
      };
      const calculated = recalculatePriceListItem(rawPriceItem, DEFAULT_PRICING_MODULE_CONFIG);
      await savePriceListItem(calculated);
      setImportNotice(
        `✅ "${p.code} - ${p.name}" subido a Lista de Precios (${priceSector}) y vinculado automáticamente.`
      );
    } catch (err: any) {
      setImportNotice(`❌ Error subiendo a Lista de Precios: ${err?.message || String(err)}`);
    } finally {
      setPromotingCode(null);
    }
  };

  const handleCheckDuplicates = () => {
    if (duplicateCompositeKeys.size > 0) {
      setShowDuplicatesOnly(true);
      setDuplicateAlert(
        `⚠️ ATENCIÓN: Se detectaron ${duplicateRowCount} renglones en ${duplicateCompositeKeys.size} comprobantes duplicados en el mismo local y fecha (resaltados en ROJO${ignoreCreditNotesInDuplicateCheck ? ', ignorando Notas de Crédito NC' : ''}). Podés revisar y eliminar el lote repetido.`
      );
    } else {
      setShowDuplicatesOnly(false);
      setDuplicateAlert('✅ TODO LIMPIO. No hay cierres duplicados en la base.');
    }
  };

  // Importar Base_General o Base_No_Ventas histórica desde Excel (abre Vista Previa antes de guardar)
  const handleImportBaseGeneralExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: !isCsv, raw: isCsv });
      const ws = wb.Sheets[wb.SheetNames[0]];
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
        const { rows: importedRows, batches: parsedBatches } = parseBaseGeneralMatrix(raw, {
          createdBy: userSession.email || 'Importación Excel',
        });
        if (importedRows.length === 0) {
          setImportNotice('⚠️ No se detectaron filas válidas para importar en Base_General.');
          return;
        }
        setPendingImport({
          kind: 'base_general',
          fileName: file.name,
          rows: importedRows,
          batches: parsedBatches,
        });
      }
    } catch (err: any) {
      setImportNotice(`❌ Error importando Excel: ${err?.message || String(err)}`);
    } finally {
      if (baseGenFileRef.current) baseGenFileRef.current.value = '';
    }
  };

  // Importar Base_No_Ventas directamente desde Excel o CSV (abre Vista Previa antes de guardar)
  const handleImportNoVentasExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: !isCsv, raw: isCsv });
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

  // Subir Base_Producto (Col A Código, Col B Nombre, Col C Sector) con Vista Previa
  const handleImportBaseProductoExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const parsedItems = parseBaseProductoMatrix(raw);
      if (parsedItems.length === 0) {
        setImportNotice('⚠️ No se detectaron artículos válidos en el archivo para Base_Producto.');
        return;
      }
      setPendingImport({
        kind: 'base_producto',
        fileName: file.name,
        items: parsedItems,
      });
    } catch (err: any) {
      setImportNotice(`❌ Error leyendo Base_Producto: ${err?.message || String(err)}`);
    } finally {
      if (baseProdFileRef.current) baseProdFileRef.current.value = '';
    }
  };

  const handleConfirmPendingImport = async (mode: SalesImportMode) => {
    if (!pendingImport) return;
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
      } else if (pendingImport.kind === 'base_general') {
        if (shouldReplace && batches.length > 0) {
          const delRes = await deleteSalesBatchesBulk(batches.map((b) => b.id));
          if (delRes && delRes.success === false) {
            setImportNotice(`❌ Error limpiando Base_General: ${delRes.error || 'Error desconocido'}`);
            return;
          }
        }
        await saveSalesBatchesBulk(pendingImport.batches);
        setImportNotice(
          shouldReplace
            ? `✅ Base_General reemplazada con ${pendingImport.rows.length.toLocaleString('es-AR')} filas históricas desde "${pendingImport.fileName}".`
            : `✅ Se importaron ${pendingImport.rows.length.toLocaleString('es-AR')} filas históricas a Base_General.`
        );
      } else if (pendingImport.kind === 'base_producto') {
        if (shouldReplace) {
          await saveSalesBaseProducto(pendingImport.items);
          setImportNotice(
            `✅ Base_Producto manual reemplazada con ${pendingImport.items.length.toLocaleString('es-AR')} artículos desde "${pendingImport.fileName}".`
          );
        } else {
          const mergedMap = new Map<string, SalesBaseProductoItem>();
          baseProducto.forEach((bp) => mergedMap.set(bp.code.toUpperCase(), bp));
          pendingImport.items.forEach((it) => mergedMap.set(it.code.toUpperCase(), it));
          await saveSalesBaseProducto(Array.from(mergedMap.values()));
          setImportNotice(
            `✅ Base_Producto actualizada: ${pendingImport.items.length.toLocaleString('es-AR')} artículos importados (${mergedMap.size.toLocaleString('es-AR')} guardados en total).`
          );
        }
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
        replaceWarningNote: undefined,
      };
    }
    if (pendingImport.kind === 'base_general') {
      return {
        fileName: pendingImport.fileName,
        baseLabel: 'Base_General',
        columns: ['Fecha', 'Local', 'Vendedor', 'Factura', 'Cliente', 'Código', 'Detalle', 'Total'],
        previewRows: pendingImport.rows.slice(0, 6).map((r) => [
          r.fecha,
          formatSalesLocalDisplay(r.local, branchDisplayNames),
          r.vendedor,
          r.factura,
          r.cliente,
          r.codigo,
          r.detalle,
          formatARS(r.total),
        ]),
        totalCount: pendingImport.rows.length,
        existingCount: allRows.length,
        replaceWarningNote: undefined,
      };
    }
    return {
      fileName: pendingImport.fileName,
      baseLabel: 'Base_Producto',
      columns: ['Código', 'Nombre Oficial', 'Sector', 'Precio Lista', 'Precio Empresa'],
      previewRows: pendingImport.items.slice(0, 6).map((it) => [
        it.code,
        it.name,
        it.sector,
        it.price ? formatARS(it.price) : '',
        it.corpPrice ? formatARS(it.corpPrice) : '',
      ]),
      totalCount: pendingImport.items.length,
      existingCount: baseProducto.length,
      replaceWarningNote:
        'Solo reemplaza los códigos guardados en Base_Producto manual/importada. No elimina artículos de Lista de Precios ni del Catálogo.',
    };
  }, [pendingImport, noVentas.length, allRows.length, baseProducto.length, branchDisplayNames]);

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
      const hasActiveFilter = search.trim() !== '' || branchFilter !== 'TODOS';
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
              'Elimina solo los registros de Base_No_Ventas que coinciden con tu búsqueda o sucursal seleccionada.',
            disabledReason:
              'Aplicá primero un filtro de búsqueda o sucursal para borrar un subconjunto específico.',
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
        showDuplicatesOnly;
      const filteredBatchIds: string[] = Array.from(
        new Set<string>(
          filteredBaseGeneral
            .map((r) => r.batchId)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
        )
      );
      const canDeleteFiltered =
        hasActiveFilter && filteredBatchIds.length > 0 && filteredBatchIds.length < batches.length;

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
            title: 'Borrar lotes filtrados actuales',
            description:
              'Elimina los lotes completos que corresponden a las filas filtradas actualmente en pantalla (búsqueda, local, tipo o duplicados).',
            disabledReason:
              'Aplicá primero un filtro (búsqueda, local, tipo o duplicados) para borrar un subconjunto de lotes.',
            count: canDeleteFiltered ? filteredBatchIds.length : 0,
            countLabel: 'lotes',
            tone: 'amber',
            disabled: !canDeleteFiltered,
            onExecute: async () => {
              await runCleanup(async () => {
                const res = await deleteSalesBatchesBulk(filteredBatchIds);
                if (res && res.success === false) throw new Error(res.error || 'Error desconocido');
              }, `✅ Se eliminaron ${filteredBatchIds.length.toLocaleString('es-AR')} lotes filtrados de Base_General.`);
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

    // base_producto
    const hasActiveFilter =
      search.trim() !== '' || prodSectorFilter !== 'TODOS' || prodSourceFilter !== 'TODOS';
    const filteredManualCodes = new Set<string>();
    filteredProducts.forEach((p) => {
      const codeKey = p.code.toUpperCase();
      if (persistedBaseCodeSet.has(codeKey)) {
        filteredManualCodes.add(codeKey);
      }
    });
    const canDeleteFiltered =
      hasActiveFilter && filteredManualCodes.size > 0 && filteredManualCodes.size < baseProducto.length;

    return {
      baseLabel: 'Base_Producto',
      footerNote:
        'Esta limpieza afecta únicamente los registros manuales/importados guardados en Base_Producto. Nunca elimina artículos de Lista de Precios ni del Catálogo.',
      options: [
        {
          id: 'bp-filtered',
          title: 'Borrar códigos filtrados de Base_Producto',
          description:
            'Elimina únicamente los códigos guardados en Base_Producto que coinciden con tu búsqueda o filtros actuales.',
          disabledReason:
            'Aplicá un filtro de búsqueda, sector u origen que incluya códigos guardados en Base_Producto.',
          count: canDeleteFiltered ? filteredManualCodes.size : 0,
          countLabel: 'códigos',
          tone: 'amber',
          disabled: !canDeleteFiltered,
          onExecute: async () => {
            const remaining = baseProducto.filter(
              (bp) => !filteredManualCodes.has(bp.code.toUpperCase())
            );
            const removedCount = baseProducto.length - remaining.length;
            await runCleanup(async () => {
              await saveSalesBaseProducto(remaining);
            }, `✅ Se eliminaron ${removedCount.toLocaleString('es-AR')} códigos filtrados de Base_Producto.`);
          },
        },
        {
          id: 'bp-clear-all',
          title: 'Vaciar Base_Producto manual / importada',
          description:
            'Borra todos los códigos cargados o importados directamente en Base_Producto, conservando intactos los artículos de Lista de Precios y Catálogo.',
          disabledReason: 'No hay códigos manuales/importados guardados en Base_Producto.',
          count: baseProducto.length,
          countLabel: 'códigos',
          tone: 'red',
          disabled: baseProducto.length === 0,
          onExecute: async () => {
            const removedCount = baseProducto.length;
            await runCleanup(async () => {
              await saveSalesBaseProducto([]);
            }, `✅ Base_Producto manual vaciada (${removedCount.toLocaleString('es-AR')} códigos eliminados). Lista de Precios y Catálogo quedaron intactos.`);
          },
        },
      ],
    };
  }, [
    subTab,
    search,
    branchFilter,
    typeFilter,
    showDuplicatesOnly,
    prodSectorFilter,
    prodSourceFilter,
    filteredNoVentas,
    noVentas,
    latestNoVentasImport,
    filteredBaseGeneral,
    batches,
    allRows.length,
    latestGeneralImport,
    filteredProducts,
    persistedBaseCodeSet,
    baseProducto,
  ]);

  const handleSavePastedBaseProducto = async () => {
    if (!pasteProdText.trim()) return;
    const lines = pasteProdText.split(/\r?\n/);
    const mergedMap = new Map<string, SalesBaseProductoItem>();
    baseProducto.forEach((bp) => mergedMap.set(bp.code.toUpperCase(), bp));

    let count = 0;
    lines.forEach((line) => {
      const cols = line.includes('\t') ? line.split('\t') : line.split(';');
      const code = String(cols[0] ?? '').trim();
      const name = String(cols[1] ?? '').trim();
      const sector = String(cols[2] ?? 'GENERAL').trim().toUpperCase() || 'GENERAL';
      if (!code || code.toUpperCase().includes('CÓDIGO') || code.toUpperCase() === 'CODIGO') return;
      mergedMap.set(code.toUpperCase(), {
        code,
        name: name || code,
        sector,
        updatedAt: new Date().toISOString(),
      });
      count++;
    });

    await saveSalesBaseProducto(Array.from(mergedMap.values()));
    setPasteProdText('');
    setImportNotice(`✅ Se cargaron ${count} códigos en Base_Producto (${mergedMap.size} en total).`);
  };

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
    } else if (subTab === 'base_no_ventas') {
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
    } else {
      const data = filteredProducts.map((p) => ({
        CODIGO: p.code,
        NOMBRE: p.name,
        SECTOR: p.sector,
        PRECIO_PUBLICO: p.price || '',
        PRECIO_EMPRESA: p.corpPrice || '',
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Base_Producto');
      XLSX.writeFile(wb, `Base_Producto_${getTodayIsoLocal()}.xlsx`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Selector de Base + Acciones */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('base_general')}
            className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase border cursor-pointer flex items-center gap-1.5 ${
              subTab === 'base_general'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Base_General ({allRows.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('base_no_ventas')}
            className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase border cursor-pointer flex items-center gap-1.5 ${
              subTab === 'base_no_ventas'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Base_No_Ventas ({noVentas.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('base_producto')}
            className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase border cursor-pointer flex items-center gap-1.5 ${
              subTab === 'base_producto'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Base_Producto + Precios ({productDict.list.length})</span>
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
              className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none w-52"
            />
          </div>

          {subTab !== 'base_producto' && (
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
          )}

          {subTab === 'base_general' && (
            <>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
              >
                <option value="TODOS">Salón + Empresas</option>
                <option value="Salón">Solo Salón</option>
                <option value="Empresa">Solo Empresa</option>
              </select>

              <button
                type="button"
                onClick={handleCheckDuplicates}
                className={`px-3 py-1.5 text-[11px] font-bold uppercase rounded-xs border flex items-center gap-1 cursor-pointer ${
                  showDuplicatesOnly
                    ? 'bg-red-600 text-white border-red-700'
                    : 'bg-white text-red-700 border-red-300 hover:bg-red-50'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{showDuplicatesOnly ? 'Ver Todos' : 'Detectar Duplicados'}</span>
              </button>

              <input
                ref={baseGenFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportBaseGeneralExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => baseGenFileRef.current?.click()}
                className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importar Histórico Excel</span>
              </button>
            </>
          )}

          {subTab === 'base_no_ventas' && (
            <>
              <input
                ref={baseNoVentasFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportNoVentasExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => baseNoVentasFileRef.current?.click()}
                className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importar Excel</span>
              </button>
            </>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCleanupModal(true)}
              className="px-3 py-1.5 bg-red-50 hover:bg-red-100 border border-red-300 text-red-800 text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpiar / Borrar</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCurrentBase}
            className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Excel</span>
          </button>
        </div>
      </div>

      {duplicateAlert && (
        <div className="p-3 bg-red-50 border border-red-300 text-red-900 rounded-xs text-xs font-bold flex items-center justify-between gap-3">
          <span>{duplicateAlert}</span>
          {duplicateBatchIds.size > 0 && (
            <button
              type="button"
              onClick={() => setDuplicateAlert(null)}
              className="underline text-[11px] shrink-0 cursor-pointer"
            >
              Cerrar aviso
            </button>
          )}
        </div>
      )}

      {importNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold">
          {importNotice}
        </div>
      )}

      {/* SUBTAB 1: BASE_GENERAL (25 COLUMNAS EXACTAS) */}
      {subTab === 'base_general' && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[10px]">
              <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] font-black uppercase text-[#18231C] sticky top-0 z-10 whitespace-nowrap">
                <tr>
                  <th className="py-2 px-2">FECHA</th>
                  <th className="py-2 px-2">LOCAL</th>
                  <th className="py-2 px-2">VENDEDOR</th>
                  <th className="py-2 px-2">FACTURA</th>
                  <th className="py-2 px-2">TIPO CLIENTE</th>
                  <th className="py-2 px-2">CLIENTE</th>
                  <th className="py-2 px-2">CÓDIGO</th>
                  <th className="py-2 px-2">DETALLE</th>
                  <th className="py-2 px-2 text-right">CANT</th>
                  <th className="py-2 px-2 text-right">P. UNIT</th>
                  <th className="py-2 px-2 text-right">EFECTIVO</th>
                  <th className="py-2 px-2 text-right">DÉBITO</th>
                  <th className="py-2 px-2 text-right">CRÉDITO</th>
                  <th className="py-2 px-2 text-right">MERCADO PAGO</th>
                  <th className="py-2 px-2 text-right">MODO</th>
                  <th className="py-2 px-2 text-right">CTA CTE</th>
                  <th className="py-2 px-2 text-right">CHEQUE</th>
                  <th className="py-2 px-2">TIPO EMPRESA</th>
                  <th className="py-2 px-2">FECHA PAGO</th>
                  <th className="py-2 px-2">MES / AÑO PAGO</th>
                  <th className="py-2 px-2">MES / AÑO</th>
                  <th className="py-2 px-2">DÍA</th>
                  <th className="py-2 px-2 text-right">TOTAL</th>
                  <th className="py-2 px-2">HORA</th>
                  <th className="py-2 px-2">HORA GRAF</th>
                  <th className="py-2 px-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC] whitespace-nowrap">
                {filteredBaseGeneral.slice(0, pageLimit).map((r) => {
                  const comp = String(r.factura || '').trim().toUpperCase();
                  const rowKey = `${normalizeSalesLocal(r.local)}|${String(r.dateIso || r.fecha || '').trim()}|${comp}`;
                  const isDup = duplicateCompositeKeys.has(rowKey);
                  return (
                    <tr
                      key={r.id}
                      className={isDup ? 'bg-red-100 hover:bg-red-200/80' : 'hover:bg-amber-50/40'}
                    >
                      <td className="py-1.5 px-2 font-mono">{r.fecha}</td>
                      <td className="py-1.5 px-2 font-bold">{displayLocal(r.local)}</td>
                      <td className="py-1.5 px-2">{r.vendedor}</td>
                      <td className="py-1.5 px-2 font-mono font-semibold">{r.factura}</td>
                      <td className="py-1.5 px-2">{r.tipoCliente}</td>
                      <td className="py-1.5 px-2 max-w-[160px] truncate">{r.cliente}</td>
                      <td className="py-1.5 px-2 font-mono">{r.codigo}</td>
                      <td className="py-1.5 px-2 max-w-[210px] truncate">{r.detalle}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{r.cantidad}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.precioUnitario)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.efectivo)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.debito)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.credito)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.mercadoPago)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.modo)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.cuentaCorriente)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(r.cheque)}</td>
                      <td className="py-1.5 px-2">{r.tipoEmpresa || '-'}</td>
                      <td className="py-1.5 px-2 font-mono">{r.fechaPago || '-'}</td>
                      <td className="py-1.5 px-2 font-mono">{r.mesAnioPago || '-'}</td>
                      <td className="py-1.5 px-2">{r.mesAnio}</td>
                      <td className="py-1.5 px-2">{r.dia}</td>
                      <td className="py-1.5 px-2 text-right font-black text-[#18231C] tabular-nums">
                        {formatARS(r.total)}
                      </td>
                      <td className="py-1.5 px-2 font-mono">{r.hora || '-'}</td>
                      <td className="py-1.5 px-2 font-mono">{r.horaGraf || '-'}</td>
                      <td className="py-1.5 px-2">
                        {isAdmin && (
                          confirmDeleteBatchRowId === r.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteSalesBatch(r.batchId);
                                  setConfirmDeleteBatchRowId(null);
                                  setImportNotice(`✅ Lote eliminado (${displayLocal(r.local)} · ${r.fecha}).`);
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
                              title="Eliminar lote completo de esta carga"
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
                    <td colSpan={26} className="py-12 text-center text-xs text-[#6F6860]">
                      Todavía no hay filas en Base_General.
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
      )}

      {/* SUBTAB 2: BASE_NO_VENTAS (9 COLUMNAS EXACTAS + BORRADO ADMIN) */}
      {subTab === 'base_no_ventas' && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">FECHA</th>
                  <th className="py-2.5 px-3">HORA</th>
                  <th className="py-2.5 px-3">HORA GRAF</th>
                  <th className="py-2.5 px-3">LOCAL</th>
                  <th className="py-2.5 px-3">VENDEDOR</th>
                  <th className="py-2.5 px-3">CÓDIGO</th>
                  <th className="py-2.5 px-3">ARTICULO</th>
                  <th className="py-2.5 px-3">SECTOR</th>
                  <th className="py-2.5 px-3">RAZÓN DE NO COMPRA</th>
                  {isAdmin && <th className="py-2.5 px-2 text-right"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {filteredNoVentas.map((nv) => (
                  <tr key={nv.id} className="hover:bg-amber-50/40">
                    <td className="py-1.5 px-3 font-mono">{nv.fecha}</td>
                    <td className="py-1.5 px-3 font-mono">{nv.hora}</td>
                    <td className="py-1.5 px-3 font-mono">{String(nv.horaGraf).padStart(2, '0')}</td>
                    <td className="py-1.5 px-3 font-bold">{displayLocal(nv.local)}</td>
                    <td className="py-1.5 px-3">{nv.vendedor}</td>
                    <td className="py-1.5 px-3 font-mono">{nv.codigo || '-'}</td>
                    <td className="py-1.5 px-3">{nv.articulo || '-'}</td>
                    <td className="py-1.5 px-3 font-bold">{nv.sector}</td>
                    <td className="py-1.5 px-3">{nv.razon}</td>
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
                ))}
                {filteredNoVentas.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 10 : 9} className="py-10 text-center text-xs text-[#6F6860]">
                      Todavía no hay registros en Base_No_Ventas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: BASE_PRODUCTO SINCRONIZADA EN VIVO CON LISTA DE PRECIOS */}
      {subTab === 'base_producto' && (
        <div className="space-y-4">
          {/* Banner de Sincronización Automática con Lista de Precios */}
          <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs text-[10px] font-black uppercase">
                  <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                  Sincronizado en vivo con Lista de Precios
                </span>
                <span className="text-[11px] font-bold text-[#18231C] tabular-nums">
                  {productSyncStats.total} códigos unificados
                </span>
                <span className="text-[11px] text-emerald-800 font-semibold tabular-nums">
                  · {productSyncStats.fromPriceList} desde Lista de Precios
                </span>
                {(productSyncStats.manualOnly > 0 || productSyncStats.catalogOnly > 0) && (
                  <span className="text-[11px] text-[#6F6860] tabular-nums">
                    · {productSyncStats.manualOnly} manuales · {productSyncStats.catalogOnly} catálogo
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6F6860]">
                Cada producto que agregues o edites en <strong>Precios &amp; Cotizador → Listas de Precios</strong> se agrega y actualiza automáticamente acá y en el lector de <strong>Carga_Público / Dragonfish</strong>.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                disabled={isSyncingPriceList}
                onClick={handleSyncAllFromPriceList}
                className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPriceList ? 'animate-spin' : ''}`} />
                <span>
                  {isSyncingPriceList
                    ? 'Sincronizando...'
                    : productSyncStats.pendingPersistCount > 0
                      ? `Sincronizar Ahora (${productSyncStats.pendingPersistCount} nuevos)`
                      : 'Sincronizar Todo Desde Lista'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowExternalImport((prev) => !prev)}
                className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] border border-[#DCD4C9] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importar Planilla</span>
                {showExternalImport ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Alta Rápida Bidireccional (Base_Producto + Lista de Precios) */}
          <form
            onSubmit={handleQuickAddProduct}
            className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-black text-xs uppercase text-[#18231C] flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#B9522F]" />
                <span>Agregar Producto Rápido</span>
              </h4>
              <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[#18231C] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncNewToPriceList}
                  onChange={(e) => setSyncNewToPriceList(e.target.checked)}
                  className="accent-[#18231C] cursor-pointer"
                />
                <span>También agregar a Lista de Precios (recomendado)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Código *
                </label>
                <input
                  type="text"
                  required
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value)}
                  placeholder="Ej: 312131101"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              <div className="lg:col-span-4">
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Nombre Oficial *
                </label>
                <input
                  type="text"
                  required
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="Ej: PANTALON CARGO REFORZADO"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Sector
                </label>
                <select
                  value={quickSector}
                  onChange={(e) => setQuickSector(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none cursor-pointer"
                >
                  {productSectorOptions.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-1">
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Costo $
                </label>
                <input
                  type="text"
                  value={quickCost}
                  onChange={(e) => setQuickCost(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-2 py-1.5 text-xs font-mono bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none"
                />
              </div>

              <div className="lg:col-span-1">
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Lista $
                </label>
                <input
                  type="text"
                  value={quickPrice}
                  onChange={(e) => setQuickPrice(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-2 py-1.5 text-xs font-mono bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <button
                  type="submit"
                  disabled={isSavingQuickProduct}
                  className="w-full py-1.5 px-3 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border border-[#18231C] text-xs font-black uppercase rounded-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isSavingQuickProduct ? 'Guardando...' : 'Agregar'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Importación Externa Colapsable (Excel / Google Sheets) */}
          {showExternalImport && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-3">
                <h4 className="font-black text-xs uppercase text-[#18231C]">
                  Subir Planilla Base_Producto (Código | Descripción | Sector)
                </h4>
                <p className="text-[11px] text-[#6F6860]">
                  Subí una hoja de Excel (columnas A: Código, B: Nombre Oficial, C: Sector). Los artículos que ya existen en <strong>Lista de Precios</strong> mantendrán siempre su nombre y precios oficiales actualizados.
                </p>
                <input
                  ref={baseProdFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportBaseProductoExcel}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => baseProdFileRef.current?.click()}
                  className="px-4 py-2 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border border-[#18231C] text-xs font-black uppercase rounded-xs flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Subir Excel Base_Producto</span>
                </button>
              </div>

              <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-2.5">
                <h4 className="font-black text-xs uppercase text-[#18231C]">
                  O Pegar Filas Desde Google Sheets (Código · Nombre · Sector)
                </h4>
                <textarea
                  value={pasteProdText}
                  onChange={(e) => setPasteProdText(e.target.value)}
                  rows={3}
                  placeholder={'412541013\tPANTALON ALVARO HOMBRE DENIM\tAVENTURA\n312131101\tPANTALON CARGO REFORZADO\tINDUSTRIA'}
                  className="w-full p-2 font-mono text-[11px] border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] outline-none"
                />
                <button
                  type="button"
                  onClick={handleSavePastedBaseProducto}
                  className="px-4 py-1.5 bg-[#18231C] text-[#FDB813] text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  Guardar Códigos Pegados
                </button>
              </div>
            </div>
          )}

          {/* Filtros de Tabla de Productos + Grilla */}
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
            <div className="p-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={prodSectorFilter}
                  onChange={(e) => setProdSectorFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-bold bg-white border border-[#DCD4C9] rounded-xs outline-none cursor-pointer"
                >
                  <option value="TODOS">Sector: Todos</option>
                  {productSectorOptions.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>

                <select
                  value={prodSourceFilter}
                  onChange={(e) =>
                    setProdSourceFilter(
                      e.target.value as 'TODOS' | 'price_list' | 'manual' | 'catalog'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-bold bg-white border border-[#DCD4C9] rounded-xs outline-none cursor-pointer"
                >
                  <option value="TODOS">Origen: Todos</option>
                  <option value="price_list">Solo Lista de Precios</option>
                  <option value="manual">Solo Base Manual</option>
                  <option value="catalog">Solo Catálogo</option>
                </select>
              </div>

              <span className="text-[11px] font-bold text-[#6F6860] tabular-nums">
                Mostrando {Math.min(prodPageLimit, filteredProducts.length)} de {filteredProducts.length} artículos
              </span>
            </div>

            <div className="overflow-auto max-h-[540px]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] text-[10px] font-black uppercase text-[#18231C] sticky top-0 z-10 whitespace-nowrap">
                  <tr>
                    <th className="py-2.5 px-3">CÓDIGO</th>
                    <th className="py-2.5 px-3">NOMBRE OFICIAL</th>
                    <th className="py-2.5 px-3">SECTOR</th>
                    <th className="py-2.5 px-3">ORIGEN</th>
                    <th className="py-2.5 px-3 text-right">PRECIO LISTA</th>
                    <th className="py-2.5 px-3 text-right">PRECIO EMPRESA</th>
                    <th className="py-2.5 px-3 text-right">SINCRONIZACIÓN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {filteredProducts.slice(0, prodPageLimit).map((p) => {
                    const isFromPriceList =
                      p.source === 'price_list' || priceListCodeSet.has(p.code.toUpperCase());
                    const isFromCatalog = !isFromPriceList && p.source === 'catalog';
                    return (
                      <tr key={p.code} className="hover:bg-amber-50/40">
                        <td className="py-2 px-3 font-mono font-bold whitespace-nowrap">{p.code}</td>
                        <td className="py-2 px-3">{p.name}</td>
                        <td className="py-2 px-3 font-bold text-[#B9522F] whitespace-nowrap">{p.sector}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {isFromPriceList ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-900 text-[10px] font-black uppercase">
                              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                              Lista Precios
                            </span>
                          ) : isFromCatalog ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-xs bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold uppercase">
                              Catálogo
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-xs bg-neutral-100 border border-[#DCD4C9] text-neutral-700 text-[10px] font-bold uppercase">
                              Base Manual
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                          {p.price ? formatARS(p.price) : '-'}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                          {p.corpPrice ? formatARS(p.corpPrice) : '-'}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {isFromPriceList ? (
                            <span className="text-[10px] font-bold text-emerald-700">Conectado</span>
                          ) : (
                            <button
                              type="button"
                              disabled={promotingCode === p.code}
                              onClick={() => handlePromoteProductToPriceList(p)}
                              className="px-2 py-1 bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] hover:border-emerald-400 text-[#18231C] hover:text-emerald-900 rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="Agregar este código a la Lista de Precios oficial"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              <span>{promotingCode === p.code ? 'Subiendo...' : 'Subir a Lista'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-xs text-[#6F6860]">
                        No se encontraron artículos con los filtros actuales.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {filteredProducts.length > prodPageLimit && (
              <div className="p-2.5 bg-[#FAF8F5] border-t border-[#DCD4C9] flex items-center justify-between text-xs">
                <span className="text-[#6F6860]">
                  Mostrando {prodPageLimit} de {filteredProducts.length} artículos
                </span>
                <button
                  type="button"
                  onClick={() => setProdPageLimit((p) => p + 300)}
                  className="px-3 py-1 bg-[#18231C] text-[#FDB813] font-bold uppercase text-[10px] rounded-xs cursor-pointer"
                >
                  Cargar 300 artículos más
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Modal de Vista Previa de Importación (Sumar vs Reemplazar) */}
      <SalesImportPreviewModal
        open={Boolean(previewModalConfig)}
        fileName={previewModalConfig?.fileName || ''}
        baseLabel={previewModalConfig?.baseLabel || ''}
        columns={previewModalConfig?.columns || []}
        previewRows={previewModalConfig?.previewRows || []}
        totalCount={previewModalConfig?.totalCount || 0}
        existingCount={previewModalConfig?.existingCount || 0}
        canReplaceAll={isAdmin}
        replaceWarningNote={previewModalConfig?.replaceWarningNote}
        isConfirming={isConfirmingImport}
        onConfirm={handleConfirmPendingImport}
        onCancel={() => {
          if (!isConfirmingImport) setPendingImport(null);
        }}
      />

      {/* Modal de Limpieza / Borrado en Lote (Solo Admin) */}
      {isAdmin && (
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
      )}
    </div>
  );
};
