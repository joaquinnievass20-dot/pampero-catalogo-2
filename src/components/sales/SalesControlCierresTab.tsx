import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { SalesCashWithdrawalRecord, SalesGeneralRow } from '../../types';
import {
  formatARS,
  normalizeSalesLocal,
  toSalesDisplayDate,
} from '../../utils/salesHelpers';
import { groupWithdrawalsByDayBranch } from '../../utils/salesCostsSync';
import {
  Banknote,
  CalendarCheck2,
  CheckCircle2,
  Download,
  Eye,
  Filter,
  X,
  XCircle,
} from 'lucide-react';

interface SalesControlCierresTabProps {
  rows: SalesGeneralRow[];
  branchNames: string[];
  cashWithdrawals?: SalesCashWithdrawalRecord[];
}

export const SalesControlCierresTab: React.FC<SalesControlCierresTabProps> = ({
  rows,
  branchNames,
  cashWithdrawals = [],
}) => {
  const localColumns = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchNames.forEach((b) => set.add(normalizeSalesLocal(b)));
    rows.forEach((r) => {
      if (r.local) set.add(normalizeSalesLocal(r.local));
    });
    return Array.from(set);
  }, [branchNames, rows]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    const now = new Date();
    set.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    rows.forEach((r) => {
      if (r.dateIso && /^\d{4}-\d{2}/.test(r.dateIso)) set.add(r.dateIso.slice(0, 7));
    });
    cashWithdrawals.forEach((w) => {
      if (w.dateIso && /^\d{4}-\d{2}/.test(w.dateIso)) set.add(w.dateIso.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rows, cashWithdrawals]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => availableMonths[0] || '');
  const [branchFilter, setBranchFilter] = useState<string>('TODOS');
  const [onlyPublico, setOnlyPublico] = useState<boolean>(true);
  const [previewWithdrawal, setPreviewWithdrawal] = useState<SalesCashWithdrawalRecord | null>(null);

  const withdrawalsByDayBranch = useMemo(
    () => groupWithdrawalsByDayBranch(cashWithdrawals),
    [cashWithdrawals]
  );

  const filteredWithdrawals = useMemo(() => {
    return cashWithdrawals.filter((w) => {
      if (selectedMonth && !w.dateIso.startsWith(selectedMonth)) return false;
      if (branchFilter !== 'TODOS' && normalizeSalesLocal(w.local) !== branchFilter) return false;
      return true;
    });
  }, [cashWithdrawals, selectedMonth, branchFilter]);

  const totalWithdrawalsFiltered = useMemo(
    () => filteredWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [filteredWithdrawals]
  );

  const handleExportWithdrawalsXlsx = () => {
    const wsRows = filteredWithdrawals.map((w) => ({
      Fecha: w.fecha,
      Hora: w.hora,
      Local: w.local,
      'Quién se lo llevó': w.responsible,
      Motivo: w.concept,
      Monto: Number(w.amount) || 0,
      'Firmado Digitalmente': w.signatureDataUrl ? 'SÍ' : 'NO',
    }));
    const ws = XLSX.utils.json_to_sheet(wsRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Planilla_Retiros');
    XLSX.writeFile(wb, `Planilla_Retiros_Efectivo_${selectedMonth || 'Todos'}.xlsx`);
  };

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (onlyPublico && r.tipoCliente !== 'Salón') return false;
      if (selectedMonth && !r.dateIso.startsWith(selectedMonth)) return false;
      if (branchFilter !== 'TODOS' && normalizeSalesLocal(r.local) !== branchFilter) return false;
      return true;
    });
  }, [rows, onlyPublico, selectedMonth, branchFilter]);

  // Tabla izquierda: Resumen agrupado por Fecha + Local
  const dailySummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        dateIso: string;
        fecha: string;
        local: string;
        ef: number;
        db: number;
        cr: number;
        mp: number;
        md: number;
        cc: number;
        ch: number;
        total: number;
      }
    >();

    filteredRows.forEach((r) => {
      const loc = normalizeSalesLocal(r.local);
      const key = `${r.dateIso}__${loc}`;
      const existing = map.get(key) || {
        key,
        dateIso: r.dateIso,
        fecha: r.fecha || toSalesDisplayDate(r.dateIso),
        local: loc,
        ef: 0,
        db: 0,
        cr: 0,
        mp: 0,
        md: 0,
        cc: 0,
        ch: 0,
        total: 0,
      };
      existing.ef += Number(r.efectivo) || 0;
      existing.db += Number(r.debito) || 0;
      existing.cr += Number(r.credito) || 0;
      existing.mp += Number(r.mercadoPago) || 0;
      existing.md += Number(r.modo) || 0;
      existing.cc += Number(r.cuentaCorriente) || 0;
      existing.ch += Number(r.cheque) || 0;
      existing.total += Number(r.total) || 0;
      map.set(key, existing);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.dateIso.localeCompare(a.dateIso) || a.local.localeCompare(b.local)
    );
  }, [filteredRows]);

  // Set rápido de Fecha+Local con carga
  const loadedDayLocalSet = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (onlyPublico && r.tipoCliente !== 'Salón') return;
      if (r.dateIso && r.local) {
        set.add(`${r.dateIso}__${normalizeSalesLocal(r.local)}`);
      }
    });
    return set;
  }, [rows, onlyPublico]);

  // Matriz derecha: Días del mes elegido
  const monthDaysMatrix = useMemo(() => {
    const ym = selectedMonth || availableMonths[0];
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return [];
    const [y, m] = ym.split('-').map(Number);
    const totalDays = new Date(y, m, 0).getDate();
    const days: Array<{ dateIso: string; fecha: string; isSunday: boolean }> = [];
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dt = new Date(y, m - 1, d);
      days.push({
        dateIso: iso,
        fecha: `${d}/${m}/${y}`,
        isSunday: dt.getDay() === 0,
      });
    }
    return days;
  }, [selectedMonth, availableMonths]);

  return (
    <div className="space-y-4">
      {/* Barra de filtros */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarCheck2 className="w-4 h-4 text-[#B9522F]" />
          <h3 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
            Control de Cierres Diarios por Sucursal
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#8C827A]" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs font-bold bg-white text-[#18231C] outline-none cursor-pointer"
            >
              <option value="">Todos los meses</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {ym}
                </option>
              ))}
            </select>
          </div>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs font-bold bg-white text-[#18231C] outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los locales</option>
            {localColumns.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={onlyPublico}
              onChange={(e) => setOnlyPublico(e.target.checked)}
              className="accent-[#18231C]"
            />
            <span>Solo Cierres Salón</span>
          </label>
        </div>
      </div>

      {/* Grilla lado a lado igual a Foto 4 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Tabla Izquierda: Detalle por Fecha + Local */}
        <div className="xl:col-span-8 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden flex flex-col">
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FDB813] border-b border-[#18231C] text-[#18231C] font-black uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2 px-2.5">Fecha</th>
                  <th className="py-2 px-2.5">Local</th>
                  <th className="py-2 px-2 text-right">Efectivo</th>
                  <th className="py-2 px-2 text-right">Débito</th>
                  <th className="py-2 px-2 text-right">Crédito</th>
                  <th className="py-2 px-2 text-right">MercadoPago</th>
                  <th className="py-2 px-2 text-right">Modo</th>
                  <th className="py-2 px-2 text-right">Cta Cte</th>
                  <th className="py-2 px-2 text-right">Cheques</th>
                  <th className="py-2 px-2.5 text-right bg-amber-300">TOTAL DEL DÍA</th>
                  <th className="py-2 px-2.5">Retiros (Planilla)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {dailySummaryRows.map((row) => {
                  const dayW = withdrawalsByDayBranch.get(row.key);
                  const retTotal = dayW?.total || 0;
                  const whoList = dayW
                    ? Array.from(new Set(dayW.items.map((w) => w.responsible).filter(Boolean))).join(', ')
                    : '';
                  return (
                    <tr key={row.key} className="hover:bg-amber-50/40">
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{row.fecha}</td>
                      <td className="py-1.5 px-2.5 font-bold text-[#18231C] whitespace-nowrap">{row.local}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.ef)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.db)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.cr)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.mp)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.md)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.cc)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatARS(row.ch)}</td>
                      <td className="py-1.5 px-2.5 text-right font-black text-[#18231C] bg-amber-50/50 tabular-nums">
                        {formatARS(row.total)}
                      </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap">
                        {retTotal > 0 ? (
                          <span className="text-[10px] font-semibold text-[#18231C]">
                            <strong className="font-mono">{formatARS(retTotal)}</strong> · {whoList || 'Registrado'}
                          </span>
                        ) : (
                          <span className="text-[10px] text-[#8C827A]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {dailySummaryRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-xs text-[#6F6860]">
                      No hay cierres cargados para los filtros seleccionados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tabla Derecha: CARGADO ✅ / FALTA ❌ por Día y Local */}
        <div className="xl:col-span-4 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden flex flex-col">
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FDB813] border-b border-[#18231C] text-[#18231C] font-black uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2 px-2.5">FECHA</th>
                  {localColumns.map((loc) => (
                    <th key={loc} className="py-2 px-2 text-center">
                      {loc}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {monthDaysMatrix.map((day) => (
                  <tr key={day.dateIso} className={day.isSunday ? 'bg-neutral-50/80' : 'hover:bg-amber-50/30'}>
                    <td className="py-1.5 px-2.5 font-mono font-semibold whitespace-nowrap">
                      {day.fecha}
                      {day.isSunday && <span className="ml-1 text-[9px] text-[#8C827A]">(Dom)</span>}
                    </td>
                    {localColumns.map((loc) => {
                      const isLoaded = loadedDayLocalSet.has(`${day.dateIso}__${loc}`);
                      return (
                        <td key={loc} className="py-1.5 px-2 text-center whitespace-nowrap">
                          {isLoaded ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-emerald-50 text-emerald-800 font-black text-[10px] border border-emerald-300">
                              CARGADO <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-red-50/70 text-red-700 font-bold text-[10px] border border-red-200">
                              FALTA <XCircle className="w-3 h-3 text-red-500" />
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Planilla Histórica Digital de Retiros de Efectivo (con Firma) */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-[#DCD4C9] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Banknote className="w-4 h-4 text-[#B9522F]" />
              <span>
                Planilla Digital de Retiros de Efectivo ({filteredWithdrawals.length})
              </span>
            </h4>
            <p className="text-[11px] text-[#6F6860] mt-0.5">
              Total registrado en el filtro actual (solo registro informativo, no descuenta ventas):{' '}
              <strong className="font-mono text-[#18231C]">{formatARS(totalWithdrawalsFiltered)}</strong>
            </p>
          </div>
          {filteredWithdrawals.length > 0 && (
            <button
              type="button"
              onClick={handleExportWithdrawalsXlsx}
              className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Planilla (.xlsx)</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] font-black uppercase text-[10px] text-[#18231C] sticky top-0">
              <tr>
                <th className="py-2 px-3">Fecha / Hora</th>
                <th className="py-2 px-3">Local</th>
                <th className="py-2 px-3">Quién se lo llevó</th>
                <th className="py-2 px-3">Motivo</th>
                <th className="py-2 px-3 text-right">Monto</th>
                <th className="py-2 px-3 text-center">Firma Digital</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {filteredWithdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#6F6860]">
                    Sin retiros de efectivo registrados para este mes/local.
                  </td>
                </tr>
              ) : (
                filteredWithdrawals.map((w) => (
                  <tr key={w.id} className="hover:bg-amber-50/40">
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      <span className="font-bold text-[#18231C]">{w.fecha}</span>
                      <span className="text-[10px] text-[#6F6860] ml-1.5">{w.hora}</span>
                    </td>
                    <td className="py-1.5 px-3 font-bold text-[#18231C] whitespace-nowrap">{w.local}</td>
                    <td className="py-1.5 px-3 font-semibold text-[#18231C]">{w.responsible}</td>
                    <td className="py-1.5 px-3 text-[#4A453F]">{w.concept}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-black text-[#18231C] tabular-nums whitespace-nowrap">
                      {formatARS(w.amount)}
                    </td>
                    <td className="py-1.5 px-3 text-center">
                      {w.signatureDataUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewWithdrawal(w)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                        >
                          <img
                            src={w.signatureDataUrl}
                            alt={`Firma ${w.responsible}`}
                            className="h-5 w-14 object-contain"
                          />
                          <Eye className="w-3 h-3 text-[#6F6860]" />
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#8C827A]">Sin firma</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {previewWithdrawal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
              <span className="font-bold text-xs uppercase tracking-wider text-[#FDB813]">
                Comprobante Digital de Retiro
              </span>
              <button
                type="button"
                onClick={() => setPreviewWithdrawal(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Fecha y Hora</span>
                  <span className="font-mono font-bold text-[#18231C]">
                    {previewWithdrawal.fecha} · {previewWithdrawal.hora}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Local</span>
                  <span className="font-bold text-[#18231C]">{previewWithdrawal.local}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Quién se lo llevó</span>
                  <span className="font-bold text-[#18231C]">{previewWithdrawal.responsible}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Monto</span>
                  <span className="font-mono font-black text-[#18231C]">
                    {formatARS(previewWithdrawal.amount)}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Motivo</span>
                  <span className="text-[#18231C]">{previewWithdrawal.concept}</span>
                </div>
              </div>
              <div className="border border-[#DCD4C9] rounded-xs p-2 bg-[#FAF8F5]">
                <img
                  src={previewWithdrawal.signatureDataUrl}
                  alt={`Firma de ${previewWithdrawal.responsible}`}
                  className="w-full h-36 object-contain"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setPreviewWithdrawal(null)}
                  className="px-4 py-2 text-xs font-black bg-[#18231C] text-[#FDB813] rounded-xs uppercase cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
