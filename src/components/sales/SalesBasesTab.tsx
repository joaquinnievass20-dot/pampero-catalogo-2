import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
  UserSession,
} from '../../types';
import {
  deleteSalesBatch,
  saveSalesBaseProducto,
  saveSalesBatchesBulk,
  saveSalesNoVentasBulk,
} from '../../services/firebase';
import {
  extractHoraGraf,
  findDuplicateInvoiceBatchIds,
  formatARS,
  formatSalesDia,
  formatSalesMesAnio,
  formatSalesMesAnioPago,
  getTodayIsoLocal,
  normalizeSalesLocal,
  parseArgentineNumber,
  parseFlexDateToIso,
  toSalesDisplayDate,
  UnifiedProductDictionary,
} from '../../utils/salesHelpers';
import {
  AlertTriangle,
  Database,
  Download,
  FileSpreadsheet,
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
  productDict: UnifiedProductDictionary;
  userSession: UserSession;
  ignoreCreditNotesInDuplicateCheck?: boolean;
}

export const SalesBasesTab: React.FC<SalesBasesTabProps> = ({
  initialSubTab = 'base_general',
  batches,
  allRows,
  noVentas,
  baseProducto,
  productDict,
  userSession,
  ignoreCreditNotesInDuplicateCheck = true,
}) => {
  const [subTab, setSubTab] = useState<'base_general' | 'base_no_ventas' | 'base_producto'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('TODOS');
  const [typeFilter, setTypeFilter] = useState('TODOS');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [duplicateAlert, setDuplicateAlert] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [pasteProdText, setPasteProdText] = useState('');
  const [pageLimit, setPageLimit] = useState(150);

  const baseGenFileRef = useRef<HTMLInputElement | null>(null);
  const baseProdFileRef = useRef<HTMLInputElement | null>(null);

  const { duplicateCompositeKeys, duplicateBatchIds, duplicateRowCount } = useMemo(
    () => findDuplicateInvoiceBatchIds(batches, ignoreCreditNotesInDuplicateCheck),
    [batches, ignoreCreditNotesInDuplicateCheck]
  );

  const localOptions = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => {
      if (r.local) set.add(normalizeSalesLocal(r.local));
    });
    return Array.from(set).sort();
  }, [allRows]);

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

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return productDict.list;
    return productDict.list.filter(
      (p) =>
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.sector.toLowerCase().includes(q)
    );
  }, [productDict.list, search]);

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

  // Importar Base_General o Base_No_Ventas histórica desde Excel
  const handleImportBaseGeneralExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      if (raw.length < 2) return;

      const header = (raw[0] || []).map((h) => String(h ?? '').trim().toUpperCase());
      const isNoVentas = header.some((h) => h.includes('RAZÓN') || h.includes('RAZON'));

      if (isNoVentas) {
        const importedNV: SalesNoVentaRecord[] = [];
        for (let i = 1; i < raw.length; i++) {
          const r = raw[i];
          if (!r || r.join('').trim() === '') continue;
          const dateIso = parseFlexDateToIso(r[0]);
          const hora = String(r[1] ?? '').trim() || '12:00';
          const horaGraf = Number(r[2]) || Number(extractHoraGraf(hora)) || 12;
          importedNV.push({
            id: `nv-imp-${Date.now()}-${i}`,
            dateIso,
            fecha: toSalesDisplayDate(dateIso),
            hora,
            horaGraf,
            local: normalizeSalesLocal(String(r[3] ?? '')),
            vendedor: String(r[4] ?? '').trim(),
            codigo: String(r[5] ?? '').trim(),
            articulo: String(r[6] ?? '').trim(),
            sector: String(r[7] ?? 'GENERAL').trim(),
            razon: String(r[8] ?? '').trim(),
            createdBy: userSession.email || 'Importación Excel',
            createdAt: new Date().toISOString(),
          });
        }
        await saveSalesNoVentasBulk(importedNV);
        setImportNotice(`✅ Se importaron ${importedNV.length} registros a Base_No_Ventas.`);
      } else {
        // Base_General (25 cols A..Y)
        const importedRows: SalesGeneralRow[] = [];
        const batchIdBase = `hist-${Date.now()}`;
        for (let i = 1; i < raw.length; i++) {
          const r = raw[i];
          if (!r || !r[0]) continue;
          const dateIso = parseFlexDateToIso(r[0]);
          const paymentIso = r[18] ? parseFlexDateToIso(r[18], '') : '';
          const ef = parseArgentineNumber(r[10]);
          const db = parseArgentineNumber(r[11]);
          const cr = parseArgentineNumber(r[12]);
          const mp = parseArgentineNumber(r[13]);
          const md = parseArgentineNumber(r[14]);
          const cc = parseArgentineNumber(r[15]);
          const ch = parseArgentineNumber(r[16]);
          const total = parseArgentineNumber(r[22]) || ef + db + cr + mp + md + cc + ch;
          const horaStr = String(r[23] ?? '').trim();

          const chunkIdx = Math.floor(importedRows.length / 700);
          importedRows.push({
            id: `${batchIdBase}-${i}`,
            batchId: `${batchIdBase}-c${chunkIdx}`,
            dateIso,
            fecha: toSalesDisplayDate(dateIso),
            local: normalizeSalesLocal(String(r[1] ?? '')),
            vendedor: String(r[2] ?? 'General').trim() || 'General',
            factura: String(r[3] ?? '').trim(),
            tipoCliente: String(r[4] ?? '').toLowerCase().includes('empresa') ? 'Empresa' : 'Salón',
            cliente: String(r[5] ?? 'Consumidor Final').trim(),
            codigo: String(r[6] ?? '').trim(),
            detalle: String(r[7] ?? '').trim(),
            cantidad: parseArgentineNumber(r[8]) || 1,
            precioUnitario: parseArgentineNumber(r[9]),
            efectivo: ef,
            debito: db,
            credito: cr,
            mercadoPago: mp,
            modo: md,
            cuentaCorriente: cc,
            cheque: ch,
            tipoEmpresa: (String(r[17] ?? '').trim().toUpperCase() as any) || '',
            paymentDateIso: paymentIso || undefined,
            fechaPago: paymentIso ? toSalesDisplayDate(paymentIso) : '',
            mesAnioPago: paymentIso ? formatSalesMesAnioPago(paymentIso) : '',
            mesAnio: formatSalesMesAnio(dateIso),
            dia: formatSalesDia(dateIso),
            total,
            hora: horaStr,
            horaGraf: String(r[24] ?? '').trim() || extractHoraGraf(horaStr),
          });
        }

        const grouped = new Map<string, SalesBatchRecord>();
        importedRows.forEach((row) => {
          const b = grouped.get(row.batchId) || {
            id: row.batchId,
            source: 'historico' as const,
            branch: row.local,
            dateIso: row.dateIso,
            rows: [],
            createdBy: userSession.email || 'Importación Excel',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          b.rows.push(row);
          grouped.set(row.batchId, b);
        });
        await saveSalesBatchesBulk(Array.from(grouped.values()));
        setImportNotice(`✅ Se importaron ${importedRows.length} filas históricas a Base_General.`);
      }
    } catch (err: any) {
      setImportNotice(`❌ Error importando Excel: ${err?.message || String(err)}`);
    } finally {
      if (baseGenFileRef.current) baseGenFileRef.current.value = '';
    }
  };

  // Subir o pegar Base_Producto (Col A Código, Col B Nombre, Col C Sector)
  const handleImportBaseProductoExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const mergedMap = new Map<string, SalesBaseProductoItem>();
      baseProducto.forEach((bp) => mergedMap.set(bp.code.toUpperCase(), bp));

      let count = 0;
      raw.forEach((r, idx) => {
        const code = String(r[0] ?? '').trim();
        const name = String(r[1] ?? '').trim();
        const sector = String(r[2] ?? 'GENERAL').trim().toUpperCase() || 'GENERAL';
        if (!code || (idx === 0 && (code.toUpperCase().includes('COD') || code.toUpperCase().includes('ART')))) {
          return;
        }
        mergedMap.set(code.toUpperCase(), {
          code,
          name: name || code,
          sector,
          updatedAt: new Date().toISOString(),
        });
        count++;
      });

      await saveSalesBaseProducto(Array.from(mergedMap.values()));
      setImportNotice(`✅ Base_Producto actualizada: ${count} artículos importados (${mergedMap.size} en total).`);
    } catch (err: any) {
      setImportNotice(`❌ Error leyendo Base_Producto: ${err?.message || String(err)}`);
    } finally {
      if (baseProdFileRef.current) baseProdFileRef.current.value = '';
    }
  };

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
                  {loc}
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
                      <td className="py-1.5 px-2 font-bold">{r.local}</td>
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
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              confirm(
                                `¿Eliminar el lote completo de esta carga (${r.local} · ${r.fecha} · comprobante ${r.factura})?`
                              )
                            ) {
                              deleteSalesBatch(r.batchId);
                            }
                          }}
                          className="p-1 text-neutral-400 hover:text-red-600 cursor-pointer"
                          title="Eliminar lote completo de esta carga"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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

      {/* SUBTAB 2: BASE_NO_VENTAS (9 COLUMNAS EXACTAS) */}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {filteredNoVentas.map((nv) => (
                  <tr key={nv.id} className="hover:bg-amber-50/40">
                    <td className="py-1.5 px-3 font-mono">{nv.fecha}</td>
                    <td className="py-1.5 px-3 font-mono">{nv.hora}</td>
                    <td className="py-1.5 px-3 font-mono">{String(nv.horaGraf).padStart(2, '0')}</td>
                    <td className="py-1.5 px-3 font-bold">{nv.local}</td>
                    <td className="py-1.5 px-3">{nv.vendedor}</td>
                    <td className="py-1.5 px-3 font-mono">{nv.codigo || '-'}</td>
                    <td className="py-1.5 px-3">{nv.articulo || '-'}</td>
                    <td className="py-1.5 px-3 font-bold">{nv.sector}</td>
                    <td className="py-1.5 px-3">{nv.razon}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: BASE_PRODUCTO + VÍNCULO CON CARGA DE PRECIOS */}
      {subTab === 'base_producto' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-3">
              <h4 className="font-black text-xs uppercase text-[#18231C]">
                Subir Planilla Base_Producto (Código | Descripción | Sector)
              </h4>
              <p className="text-[11px] text-[#6F6860]">
                Subí tu hoja de Excel <strong>Base_Producto</strong> una sola vez (columnas A: Código, B: Nombre Oficial,
                C: Sector) y el sistema la combina automáticamente con los precios actualizados del Catálogo / Carga de Precios.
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

          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto max-h-[500px]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
                  <tr>
                    <th className="py-2 px-3">CÓDIGO</th>
                    <th className="py-2 px-3">NOMBRE OFICIAL</th>
                    <th className="py-2 px-3">SECTOR</th>
                    <th className="py-2 px-3 text-right">PRECIO CATÁLOGO</th>
                    <th className="py-2 px-3 text-right">PRECIO EMPRESA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {filteredProducts.slice(0, 300).map((p) => (
                    <tr key={p.code} className="hover:bg-amber-50/40">
                      <td className="py-1.5 px-3 font-mono font-bold">{p.code}</td>
                      <td className="py-1.5 px-3">{p.name}</td>
                      <td className="py-1.5 px-3 font-bold text-[#B9522F]">{p.sector}</td>
                      <td className="py-1.5 px-3 text-right font-semibold tabular-nums">
                        {p.price ? formatARS(p.price) : '-'}
                      </td>
                      <td className="py-1.5 px-3 text-right font-semibold tabular-nums">
                        {p.corpPrice ? formatARS(p.corpPrice) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
