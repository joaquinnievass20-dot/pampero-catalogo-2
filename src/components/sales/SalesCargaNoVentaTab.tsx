import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { SalesModuleAppearanceConfig, SalesNoVentaRecord, UserSession } from '../../types';
import {
  deleteSalesNoVenta,
  deleteSalesNoVentasBulk,
  saveSalesNoVenta,
  saveSalesNoVentasBulk,
} from '../../services/firebase';
import {
  formatSalesLocalDisplay,
  getTodayIsoLocal,
  normalizeNoVentaLocal,
  SALES_NO_VENTA_REASONS,
  SALES_SECTORS,
  toSalesDisplayDate,
  UnifiedProductDictionary,
} from '../../utils/salesHelpers';
import { parseNoVentasMatrix } from '../../utils/noVentasImport';
import { isSalesBaseAdmin } from '../../utils/salesBaseMaintenance';
import { SalesImportMode, SalesImportPreviewModal } from './SalesImportPreviewModal';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { ExcelColumnHeader } from './ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { buildExcelColumnRegistry, useExcelTableFilters } from '../../utils/useExcelTableFilters';
import { AlertTriangle, CheckCircle2, ClipboardList, Trash2, Upload } from 'lucide-react';

interface SalesCargaNoVentaTabProps {
  branchNames: string[];
  branchDisplayNames?: string[];
  noVentas: SalesNoVentaRecord[];
  productDict: UnifiedProductDictionary;
  userSession: UserSession;
  appearanceConfig?: SalesModuleAppearanceConfig;
}

export const SalesCargaNoVentaTab: React.FC<SalesCargaNoVentaTabProps> = ({
  branchNames,
  branchDisplayNames = [],
  noVentas,
  productDict,
  userSession,
  appearanceConfig,
}) => {
  const displayLocal = (raw?: string) => formatSalesLocalDisplay(raw, branchDisplayNames);
  const { collaborators, employees, activeOperator } = useIndividualCollaborators();
  const noVentasExcelColumns = useMemo(
    () =>
      buildExcelColumnRegistry<SalesNoVentaRecord>([
        { key: 'fecha', label: 'Fecha / Hora', getValue: (nv) => `${nv.fecha || ''} ${nv.hora || ''}`.trim() },
        { key: 'local', label: 'Local', getValue: (nv) => formatSalesLocalDisplay(nv.local, branchDisplayNames) },
        { key: 'vendedor', label: 'Vendedor', getValue: (nv) => nv.vendedor || '' },
        {
          key: 'articulo',
          label: 'Artículo',
          getValue: (nv) => (nv.codigo ? `[${nv.codigo}] ${nv.articulo || ''}` : nv.articulo || ''),
        },
        { key: 'sector', label: 'Sector', getValue: (nv) => nv.sector || '' },
        { key: 'razon', label: 'Razón', getValue: (nv) => nv.razon || '' },
      ]),
    [branchDisplayNames]
  );
  const noVentasTable = useExcelTableFilters(noVentas, noVentasExcelColumns, { variant: 'light' });
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    records: SalesNoVentaRecord[];
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const isAdmin = useMemo(() => isSalesBaseAdmin(userSession), [userSession]);

  const localOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchNames.forEach((b) => set.add(normalizeNoVentaLocal(b)));
    return Array.from(set);
  }, [branchNames]);

  const [local, setLocal] = useState<string>('');
  const [vendedor, setVendedor] = useState<string>('');
  const [codigo, setCodigo] = useState<string>('');
  const [articulo, setArticulo] = useState<string>('');
  const [sector, setSector] = useState<string>('');
  const [razon, setRazon] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCodigoChange = (val: string) => {
    setCodigo(val);
    const trimmed = val.trim().toUpperCase();
    if (!trimmed) {
      setArticulo('');
      return;
    }
    const hit = productDict.byCode.get(trimmed);
    if (hit) {
      setArticulo(hit.name || 'No encontrado');
      if (hit.sector) setSector(hit.sector);
    } else {
      setArticulo((prev) => (prev === '' || prev === 'No encontrado' ? '' : prev));
    }
  };

  const handleRegistrarNoVenta = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);

    if (!local || !vendedor.trim() || !sector || !razon) {
      setErrorMsg('⚠️ Por favor, completá como mínimo el Local, Vendedor, Sector y la Razón.');
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para registrar esta No Venta.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    const now = new Date();
    const dateIso = getTodayIsoLocal();
    const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const horaGraf = now.getHours();

    const record: SalesNoVentaRecord = {
      id: `nv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateIso,
      fecha: toSalesDisplayDate(dateIso),
      hora,
      horaGraf,
      local: normalizeNoVentaLocal(local),
      vendedor: vendedor.trim(),
      codigo: codigo.trim(),
      articulo: articulo.trim() || (codigo.trim() ? 'No encontrado' : ''),
      sector,
      razon,
      createdBy: actorName,
      createdAt: now.toISOString(),
    };

    setIsSaving(true);
    try {
      const res = await saveSalesNoVenta(record);
      if (!res.success) {
        setErrorMsg(`Error guardando registro: ${res.error || 'Error desconocido'}`);
        return;
      }

      // Limpia igual que guardarNoVenta()
      setLocal('');
      setVendedor('');
      setCodigo('');
      setArticulo('');
      setSector('');
      setRazon('');
      setToastMsg('✔️ Registro de NO Venta guardado con éxito.');
      setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportNoVentasExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setToastMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: !isCsv, raw: isCsv });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      const actorName = resolveActorDisplayName(userSession, activeOperator, employees);
      const { records } = parseNoVentasMatrix(raw, {
        createdBy: actorName || userSession.email || 'Importación Excel',
        productDictByCode: productDict.byCode,
      });
      if (records.length === 0) {
        setErrorMsg(
          'No se detectaron registros válidos de No Venta en el archivo. Verificá columnas como FECHA, LOCAL, VENDEDOR, SECTOR y RAZÓN.'
        );
        return;
      }
      setPendingImport({ fileName: file.name, records });
    } catch (err: any) {
      setErrorMsg(`Error leyendo Excel: ${err?.message || String(err)}`);
    } finally {
      if (importFileRef.current) importFileRef.current.value = '';
    }
  };

  const handleConfirmImport = async (mode: SalesImportMode) => {
    if (!pendingImport) return;
    setErrorMsg(null);
    setToastMsg(null);
    setIsImporting(true);
    try {
      const shouldReplace = mode === 'replace' && isAdmin;
      if (shouldReplace && noVentas.length > 0) {
        const delRes = await deleteSalesNoVentasBulk(noVentas.map((nv) => nv.id));
        if (delRes && delRes.success === false) {
          setErrorMsg(`Error limpiando Base_No_Ventas: ${delRes.error || 'Error desconocido'}`);
          return;
        }
      }
      const res = await saveSalesNoVentasBulk(pendingImport.records);
      if (res && res.success === false) {
        setErrorMsg(`Error importando No Ventas: ${res.error || 'Error desconocido'}`);
        return;
      }
      setToastMsg(
        shouldReplace
          ? `✔️ Base_No_Ventas reemplazada con ${pendingImport.records.length} registros desde Excel.`
          : `✔️ Se importaron ${pendingImport.records.length} registros de No Venta desde Excel.`
      );
      setPendingImport(null);
      setTimeout(() => setToastMsg(null), 5000);
    } catch (err: any) {
      setErrorMsg(`Error confirmando importación: ${err?.message || String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
      {/* Formulario estilo Foto 3 */}
      <div className="lg:col-span-2 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-5 space-y-4">
        <div className="border-b border-[#ECE5DC] pb-3">
          <h3 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
            Registro de No Venta (Oportunidades Perdidas)
          </h3>
          <p className="text-[11px] text-[#6F6860] mt-0.5">
            Se guarda automáticamente con la fecha, hora exacta y franja horaria actual.
          </p>
        </div>

        <datalist id="sales-noventa-codes">
          {productDict.list.map((it) => (
            <option key={it.code} value={it.code}>
              {it.name} ({it.sector})
            </option>
          ))}
        </datalist>

        <form onSubmit={handleRegistrarNoVenta} className="space-y-2.5">
          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              LOCAL *
            </label>
            <select
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              className="col-span-2 px-3 py-2 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none cursor-pointer"
            >
              <option value="">Seleccionar sucursal...</option>
              {localOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {displayLocal(loc)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              VENDEDOR *
            </label>
            <input
              type="text"
              list="sales-noventa-collaborators"
              value={vendedor}
              onChange={(e) => setVendedor(e.target.value)}
              placeholder="Nombre del colaborador..."
              className="col-span-2 px-3 py-2 text-xs font-semibold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
            />
            <datalist id="sales-noventa-collaborators">
              {collaborators.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              CÓDIGO
            </label>
            <input
              type="text"
              list="sales-noventa-codes"
              value={codigo}
              onChange={(e) => handleCodigoChange(e.target.value)}
              placeholder="Ej: 412541013 (opcional)"
              className="col-span-2 px-3 py-2 text-xs font-mono border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
            />
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              NOMBRE ARTÍCULO
            </label>
            <input
              type="text"
              value={articulo}
              onChange={(e) => setArticulo(e.target.value)}
              placeholder="Se autocompleta por código..."
              className="col-span-2 px-3 py-2 text-xs border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none"
            />
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              SECTOR *
            </label>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="col-span-2 px-3 py-2 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none cursor-pointer"
            >
              <option value="">Seleccionar sector...</option>
              {SALES_SECTORS.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <label className="text-[11px] font-black uppercase bg-[#FDB813]/45 px-2.5 py-2 border border-[#18231C]/40 rounded-xs text-[#18231C]">
              RAZÓN *
            </label>
            <select
              value={razon}
              onChange={(e) => setRazon(e.target.value)}
              className="col-span-2 px-3 py-2 text-xs font-bold border border-[#18231C]/40 rounded-xs bg-amber-50/60 outline-none cursor-pointer"
            >
              <option value="">Seleccionar razón...</option>
              {SALES_NO_VENTA_REASONS.map((rz) => (
                <option key={rz} value={rz}>
                  {rz}
                </option>
              ))}
            </select>
          </div>

          {errorMsg && (
            <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {toastMsg && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{toastMsg}</span>
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={isSaving}
              style={{
                backgroundColor: appearanceConfig?.sendButtonBg || '#FDB813',
                color: appearanceConfig?.sendButtonText || '#18231C',
              }}
              className="w-full py-3.5 px-5 hover:brightness-105 border-2 border-[#18231C] font-black text-xs uppercase tracking-widest rounded-xs shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSaving ? 'GUARDANDO...' : appearanceConfig?.registerNoVentaLabel || 'REGISTRAR NO VENTA'}
            </button>
          </div>
        </form>
      </div>

      {/* Últimos registros cargados */}
      <div className="lg:col-span-3 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col overflow-hidden">
        <div className="p-4 border-b border-[#DCD4C9] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#B9522F]" />
            <span>Últimos Registros de No Venta ({noVentas.length})</span>
          </h4>
          {isAdmin && (
            <div className="flex items-center gap-2">
              <input
                ref={importFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportNoVentasExcel}
                className="hidden"
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => importFileRef.current?.click()}
                className="px-3 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-[#FDB813] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isImporting ? 'Importando...' : 'Importar Excel'}</span>
              </button>
            </div>
          )}
        </div>

        <ExcelTableFilterBar table={noVentasTable} totalCount={noVentas.length} />
        <div className="overflow-x-auto flex-1 max-h-[460px]">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
              <tr>
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('fecha')} thClassName="py-2 px-3" />
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('local')} thClassName="py-2 px-3" />
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('vendedor')} thClassName="py-2 px-3" />
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('articulo')} thClassName="py-2 px-3" />
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('sector')} thClassName="py-2 px-3" />
                <ExcelColumnHeader {...noVentasTable.getHeaderProps('razon')} thClassName="py-2 px-3" />
                {isAdmin && <th className="py-2 px-2"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {noVentasTable.rows.slice(0, 60).map((nv) => (
                <tr key={nv.id} className="hover:bg-amber-50/30">
                  <td className="py-2 px-3 whitespace-nowrap font-mono">
                    {nv.fecha} <span className="text-[#6F6860]">{nv.hora}</span>
                  </td>
                  <td className="py-2 px-3 font-bold text-[#18231C]">{displayLocal(nv.local)}</td>
                  <td className="py-2 px-3">{nv.vendedor}</td>
                  <td className="py-2 px-3">
                    {nv.codigo && <span className="font-mono text-[10px] text-[#6F6860] mr-1">[{nv.codigo}]</span>}
                    <span>{nv.articulo || '-'}</span>
                  </td>
                  <td className="py-2 px-3 font-bold">{nv.sector}</td>
                  <td className="py-2 px-3">
                    <span className="px-1.5 py-0.5 rounded-xs bg-amber-50 border border-amber-200 text-amber-950 font-bold text-[10px]">
                      {nv.razon}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="py-2 px-2 text-right whitespace-nowrap">
                      {confirmDeleteId === nv.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteSalesNoVenta(nv.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-1.5 py-0.5 bg-red-700 hover:bg-red-800 text-white text-[9px] font-black uppercase rounded-xs cursor-pointer"
                          >
                            Sí
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 bg-neutral-200 hover:bg-neutral-300 text-[#18231C] text-[9px] font-bold uppercase rounded-xs cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(nv.id)}
                          className="p-1 text-neutral-400 hover:text-red-600 cursor-pointer"
                          title="Eliminar"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {noVentasTable.rows.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-10 text-center text-xs text-[#6F6860]">
                    {noVentas.length === 0
                      ? 'Todavía no hay registros de No Venta cargados.'
                      : 'Ningún registro coincide con los filtros de columna activos.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SalesImportPreviewModal
        open={Boolean(pendingImport)}
        fileName={pendingImport?.fileName || ''}
        baseLabel="Base_No_Ventas"
        columns={['Fecha', 'Hora', 'Local', 'Vendedor', 'Código', 'Artículo', 'Sector', 'Razón']}
        previewRows={(pendingImport?.records || []).slice(0, 6).map((nv) => [
          nv.fecha,
          nv.hora,
          displayLocal(nv.local),
          nv.vendedor,
          nv.codigo || '',
          nv.articulo || '',
          nv.sector,
          nv.razon,
        ])}
        totalCount={pendingImport?.records.length || 0}
        existingCount={noVentas.length}
        canReplaceAll={isAdmin}
        isConfirming={isImporting}
        onConfirm={handleConfirmImport}
        onCancel={() => {
          if (!isImporting) setPendingImport(null);
        }}
      />
    </div>
  );
};
