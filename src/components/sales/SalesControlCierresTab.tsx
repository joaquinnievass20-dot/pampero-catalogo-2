import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BranchCashFloorConfig,
  PettyCashMovement,
  SalesCashWithdrawalRecord,
  SalesGeneralRow,
  UserSession,
} from '../../types';
import { saveSalesCashWithdrawalsBulk } from '../../services/firebase';
import {
  ROUNDING_ADJUSTMENT_CATEGORY,
  ROUNDING_SURPLUS_CATEGORY,
} from '../../utils/autoWithdrawalHelpers';
import {
  formatARS,
  formatSalesLocalDisplay,
  normalizeSalesLocal,
  toSalesDisplayDate,
} from '../../utils/salesHelpers';
import { formatCompactBranchLabel } from '../../utils/rrhhBranches';
import {
  canUserConfirmWithdrawal,
  canUserEditWithdrawal,
  getWithdrawalStatus,
  hasWithdrawalBeenEdited,
} from '../../utils/withdrawalHelpers';
import {
  WithdrawalEditedBadge,
  WithdrawalEditModal,
  WithdrawalHistoryTimeline,
} from './WithdrawalEditModal';
import {
  isBranchAccountSession,
  requestBranchOperatorUnlock,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { groupWithdrawalsByDayBranch } from '../../utils/salesCostsSync';
import {
  Banknote,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Filter,
  Pencil,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { ExcelColumnHeader } from './ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { ExcelColumnDef, useExcelTableFilters } from '../../utils/useExcelTableFilters';

interface SalesControlCierresTabProps {
  rows: SalesGeneralRow[];
  branchNames: string[];
  branchDisplayNames?: string[];
  cashWithdrawals?: SalesCashWithdrawalRecord[];
  cashFloorConfig?: BranchCashFloorConfig;
  pettyCashMovements?: PettyCashMovement[];
  userSession?: UserSession;
}

export const SalesControlCierresTab: React.FC<SalesControlCierresTabProps> = ({
  rows,
  branchNames,
  branchDisplayNames = [],
  cashWithdrawals = [],
  pettyCashMovements = [],
  userSession,
}) => {
  const displayLocal = (raw?: string) => formatSalesLocalDisplay(raw, branchDisplayNames);
  const { employees, activeOperator } = useIndividualCollaborators();
  const [withdrawalActionModal, setWithdrawalActionModal] = useState<{
    record: SalesCashWithdrawalRecord;
    mode: 'edit' | 'confirm';
  } | null>(null);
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

  const handleSaveWithdrawalUpdate = async (
    updated: SalesCashWithdrawalRecord,
    auditDescription: string
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await saveSalesCashWithdrawalsBulk([updated], auditDescription);
    if (res.success && previewWithdrawal?.id === updated.id) {
      setPreviewWithdrawal(updated);
    }
    return res;
  };

  const handleExportWithdrawalsXlsx = () => {
    const wsRows = filteredWithdrawals.map((w) => {
      const st = getWithdrawalStatus(w);
      const edited = hasWithdrawalBeenEdited(w);
      const lastEdit = w.editHistory && w.editHistory.length > 0 ? w.editHistory[w.editHistory.length - 1] : null;
      return {
        'Fecha Retiro': w.fecha,
        Hora: w.hora,
        Local: displayLocal(w.local),
        'Entregado a': w.deliveredTo || '-',
        'Fecha Entrega': w.deliveredFecha ? `${w.deliveredFecha} ${w.deliveredHora || ''}`.trim() : '-',
        Motivo: w.concept,
        'Monto Original': typeof w.originalAmount === 'number' ? w.originalAmount : Number(w.amount) || 0,
        Monto: Number(w.amount) || 0,
        'Redondeo a Caja': typeof w.roundingRemainderToCaja === 'number' ? w.roundingRemainderToCaja : 0,
        Corregido: edited ? `Sí (${w.editHistory?.length || 1})` : 'No',
        'Última Corrección': lastEdit
          ? `${lastEdit.editedBy} (${lastEdit.editedByRole}) · ${lastEdit.editedFecha} ${lastEdit.editedHora} · ${lastEdit.reason}`
          : '-',
        Estado:
          st === 'confirmado'
            ? `Confirmado por ${w.confirmedBy || w.deliveredTo || w.responsible}`
            : st === 'entregado'
            ? 'Entregado (Falta confirmar)'
            : 'Pendiente en local',
      };
    });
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

  // Sumatoria exacta del período: Efectivo Cierres === Retiros Redondos + Variación Automática en Caja (Redondeo / Reposición)
  const cashReconciliation = useMemo(() => {
    const totalEfectivoCierres = dailySummaryRows.reduce((acc, r) => acc + (Number(r.ef) || 0), 0);
    const totalRetiros = totalWithdrawalsFiltered;

    let autoCajaNet = 0;
    let manualSurplusAdjustmentsNet = 0;

    pettyCashMovements.forEach((m) => {
      if (!m) return;
      if (selectedMonth && !(m.date || '').startsWith(selectedMonth)) return;
      if (branchFilter !== 'TODOS' && normalizeSalesLocal(m.branch) !== branchFilter) return;
      const signed =
        m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0);
      const isAutoClosingMove =
        String(m.id || '').startsWith('pc-auto-floor-') ||
        String(m.category || '').trim().toLowerCase() === ROUNDING_SURPLUS_CATEGORY.toLowerCase();
      const isManualAdj =
        String(m.category || '').trim().toLowerCase() ===
        ROUNDING_ADJUSTMENT_CATEGORY.toLowerCase();
      if (isAutoClosingMove) autoCajaNet += signed;
      else if (isManualAdj) manualSurplusAdjustmentsNet += signed;
    });

    const accountedTotal = Math.round((totalRetiros + autoCajaNet) * 100) / 100;
    const difference = Math.round((totalEfectivoCierres - accountedTotal) * 100) / 100;

    return {
      totalEfectivoCierres: Math.round(totalEfectivoCierres * 100) / 100,
      totalRetiros: Math.round(totalRetiros * 100) / 100,
      autoCajaNet: Math.round(autoCajaNet * 100) / 100,
      manualSurplusAdjustmentsNet: Math.round(manualSurplusAdjustmentsNet * 100) / 100,
      difference,
      isExact: Math.abs(difference) < 1,
    };
  }, [dailySummaryRows, totalWithdrawalsFiltered, pettyCashMovements, selectedMonth, branchFilter]);

  const dailySummaryColumns = useMemo<ExcelColumnDef<(typeof dailySummaryRows)[number]>[]>(
    () => [
      { key: 'fecha', label: 'Fecha', getValue: (r) => r.fecha, isDate: true },
      { key: 'local', label: 'Local', getValue: (r) => displayLocal(r.local) },
      { key: 'ef', label: 'Efectivo', getValue: (r) => String(r.ef), isNumeric: true, align: 'right' },
      { key: 'db', label: 'Débito', getValue: (r) => String(r.db), isNumeric: true, align: 'right' },
      { key: 'cr', label: 'Crédito', getValue: (r) => String(r.cr), isNumeric: true, align: 'right' },
      { key: 'mp', label: 'MercadoPago', getValue: (r) => String(r.mp), isNumeric: true, align: 'right' },
      { key: 'md', label: 'Modo', getValue: (r) => String(r.md), isNumeric: true, align: 'right' },
      { key: 'cc', label: 'Cta Cte', getValue: (r) => String(r.cc), isNumeric: true, align: 'right' },
      { key: 'ch', label: 'Cheques', getValue: (r) => String(r.ch), isNumeric: true, align: 'right' },
      { key: 'total', label: 'TOTAL DEL DÍA', getValue: (r) => String(r.total), isNumeric: true, align: 'right' },
      {
        key: 'retiros',
        label: 'Retiros (Planilla)',
        getValue: (r) => {
          const dayW = withdrawalsByDayBranch.get(r.key);
          if (!dayW || !dayW.total) return '';
          const who = Array.from(new Set(dayW.items.map((w) => w.responsible).filter(Boolean))).join(', ');
          return `${formatARS(dayW.total)} · ${who || 'Registrado'}`;
        },
      },
    ],
    [branchDisplayNames, withdrawalsByDayBranch]
  );

  const dailySummaryTable = useExcelTableFilters(dailySummaryRows, dailySummaryColumns, {
    defaultThClassName: 'py-2 px-2',
  });

  const withdrawalsColumns = useMemo<ExcelColumnDef<SalesCashWithdrawalRecord>[]>(
    () => [
      { key: 'fecha', label: 'Fecha Retiro', getValue: (w) => w.fecha || '', isDate: true },
      { key: 'local', label: 'Local', getValue: (w) => displayLocal(w.local) },
      {
        key: 'deliveredTo',
        label: 'Entregado a',
        getValue: (w) => {
          const st = getWithdrawalStatus(w);
          return w.deliveredTo || (st === 'confirmado' ? w.responsible : 'Pendiente en local');
        },
      },
      { key: 'concept', label: 'Motivo', getValue: (w) => w.concept || '' },
      {
        key: 'amount',
        label: 'Monto',
        getValue: (w) => String(Number(w.amount) || 0),
        isNumeric: true,
        align: 'right',
      },
      {
        key: 'status',
        label: 'Confirmación',
        getValue: (w) => {
          const st = getWithdrawalStatus(w);
          if (st === 'confirmado') return `Confirmado (${w.confirmedBy || w.deliveredTo || w.responsible})`;
          if (st === 'entregado') return 'Entregado (Falta confirmar)';
          return 'En local';
        },
      },
    ],
    [branchDisplayNames]
  );

  const withdrawalsTable = useExcelTableFilters(filteredWithdrawals, withdrawalsColumns, {
    defaultThClassName: 'py-2 px-3',
  });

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
                {displayLocal(loc)}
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

      {/* Sumatoria de Efectivo, Retiros Redondos y Sobrantes en Caja */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] shadow-2xs grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Efectivo Cierres
          </span>
          <span className="text-sm font-black font-mono text-[#18231C] tabular-nums">
            {formatARS(cashReconciliation.totalEfectivoCierres)}
          </span>
        </div>
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Retiros Separados
          </span>
          <span className="text-sm font-black font-mono text-emerald-900 tabular-nums">
            {formatARS(cashReconciliation.totalRetiros)}
          </span>
        </div>
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Redondeo / Caja Auto
          </span>
          <span className="text-sm font-black font-mono text-[#B9522F] tabular-nums">
            {cashReconciliation.autoCajaNet >= 0 ? '+' : ''}
            {formatARS(cashReconciliation.autoCajaNet)}
          </span>
        </div>
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Ajustes Manuales Sobrante
          </span>
          <span className="text-sm font-black font-mono text-[#4A453F] tabular-nums">
            {cashReconciliation.manualSurplusAdjustmentsNet >= 0 ? '+' : ''}
            {formatARS(cashReconciliation.manualSurplusAdjustmentsNet)}
          </span>
        </div>
        <div className="col-span-2 lg:col-span-1 flex items-center justify-between lg:justify-end gap-2 border-t lg:border-t-0 lg:border-l border-[#ECE5DC] pt-2 lg:pt-0 lg:pl-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
              Cuadre Sumatoria
            </span>
            <span
              className={`text-sm font-black font-mono tabular-nums ${
                cashReconciliation.isExact ? 'text-emerald-800' : 'text-amber-800'
              }`}
            >
              {cashReconciliation.isExact ? 'Exacto ($0)' : formatARS(cashReconciliation.difference)}
            </span>
          </div>
          {cashReconciliation.isExact && (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          )}
        </div>
      </div>

      {/* Grilla lado a lado igual a Foto 4 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Tabla Izquierda: Detalle por Fecha + Local */}
        <div className="xl:col-span-8 bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden flex flex-col">
          <ExcelTableFilterBar table={dailySummaryTable} totalCount={dailySummaryRows.length} />
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FDB813] border-b border-[#18231C] text-[#18231C] font-black uppercase text-[10px] sticky top-0 z-10">
                <tr>
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('fecha', { thClassName: 'py-2 px-2.5' })} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('local', { thClassName: 'py-2 px-2.5' })} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('ef')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('db')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('cr')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('mp')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('md')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('cc')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('ch')} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('total', { thClassName: 'py-2 px-2.5 bg-amber-300' })} />
                  <ExcelColumnHeader {...dailySummaryTable.getHeaderProps('retiros', { thClassName: 'py-2 px-2.5' })} />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {dailySummaryTable.rows.map((row) => {
                  const dayW = withdrawalsByDayBranch.get(row.key);
                  const retTotal = dayW?.total || 0;
                  const whoList = dayW
                    ? Array.from(new Set(dayW.items.map((w) => w.responsible).filter(Boolean))).join(', ')
                    : '';
                  return (
                    <tr key={row.key} className="hover:bg-amber-50/40">
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{row.fecha}</td>
                      <td className="py-1.5 px-2.5 font-bold text-[#18231C] whitespace-nowrap">
                        {displayLocal(row.local)}
                      </td>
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
                          <div className="text-[10px] font-semibold text-[#18231C]">
                            <strong className="font-mono">{formatARS(retTotal)}</strong> · {whoList || 'Registrado'}
                            {(() => {
                              const remSum = (dayW?.items || []).reduce(
                                (s, w) => s + (Number(w.roundingRemainderToCaja) || 0),
                                0
                              );
                              return remSum > 0 ? (
                                <span className="ml-1.5 font-mono text-[#B9522F]">
                                  (+{formatARS(remSum)} caja)
                                </span>
                              ) : null;
                            })()}
                          </div>
                        ) : (
                          <span className="text-[10px] text-[#8C827A]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {dailySummaryTable.rows.length === 0 && (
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
                    <th key={loc} className="py-2 px-2 text-center" title={displayLocal(loc)}>
                      {formatCompactBranchLabel(displayLocal(loc), displayLocal(loc))}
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

      {/* Planilla Histórica Digital de Retiros de Efectivo (Entregas y Confirmaciones) */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-[#DCD4C9] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Banknote className="w-4 h-4 text-[#B9522F]" />
              <span>
                Planilla Digital de Retiros de Efectivo y Entregas ({filteredWithdrawals.length})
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

        <ExcelTableFilterBar table={withdrawalsTable} totalCount={filteredWithdrawals.length} />
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] font-black uppercase text-[10px] text-[#18231C] sticky top-0 z-10">
              <tr>
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('fecha')} />
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('local')} />
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('deliveredTo')} />
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('concept')} />
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('amount')} />
                <ExcelColumnHeader {...withdrawalsTable.getHeaderProps('status')} />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {withdrawalsTable.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#6F6860]">
                    Sin retiros de efectivo registrados para este mes/local.
                  </td>
                </tr>
              ) : (
                withdrawalsTable.rows.map((w) => {
                  const st = getWithdrawalStatus(w);
                  const canConfirm = Boolean(
                    userSession && canUserConfirmWithdrawal(w, userSession, activeOperator, employees)
                  );
                  const canEdit = Boolean(
                    userSession && canUserEditWithdrawal(w, userSession, activeOperator, employees)
                  );
                  return (
                    <tr key={w.id} className="hover:bg-amber-50/40">
                      <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                        <span className="font-bold text-[#18231C]">{w.fecha}</span>
                        <span className="text-[10px] text-[#6F6860] ml-1.5">{w.hora}</span>
                      </td>
                      <td className="py-1.5 px-3 font-bold text-[#18231C] whitespace-nowrap">
                        {displayLocal(w.local)}
                      </td>
                      <td className="py-1.5 px-3 font-semibold text-[#18231C]">
                        <div>{w.deliveredTo || (st === 'confirmado' ? w.responsible : 'Pendiente en local')}</div>
                        {w.deliveredFecha && (
                          <div className="text-[10px] font-mono text-[#6F6860]">
                            Entregado: {w.deliveredFecha} · {w.deliveredHora || ''}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-3 text-[#4A453F]">{w.concept}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-black text-[#18231C] tabular-nums whitespace-nowrap">
                        <div>{formatARS(w.amount)}</div>
                        {typeof w.roundingRemainderToCaja === 'number' && w.roundingRemainderToCaja > 0 && (
                          <div className="text-[10px] font-semibold text-[#B9522F]">
                            +{formatARS(w.roundingRemainderToCaja)} a caja
                          </div>
                        )}
                        <WithdrawalEditedBadge withdrawal={w} />
                      </td>
                      <td className="py-1.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {st === 'confirmado' ? (
                            <button
                              type="button"
                              onClick={() => setPreviewWithdrawal(w)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 border border-emerald-300 bg-emerald-50 text-emerald-900 rounded-xs font-bold cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span>Confirmado por {w.confirmedBy || w.deliveredTo || w.responsible}</span>
                              <Eye className="w-3 h-3 opacity-60" />
                            </button>
                          ) : st === 'entregado' ? (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-xs font-bold">
                                <UserCheck className="w-3 h-3" />
                                {canConfirm
                                  ? 'Pendiente de tu confirmación'
                                  : `Solo confirma ${w.deliveredTo || 'el receptor'}`}
                              </span>
                              {canConfirm ? (
                                <button
                                  type="button"
                                  onClick={() => setWithdrawalActionModal({ record: w, mode: 'confirm' })}
                                  className="px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                                >
                                  Revisar / Confirmar
                                </button>
                              ) : (
                                userSession &&
                                isBranchAccountSession(userSession, employees) &&
                                Boolean(w.deliveredTo) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      requestBranchOperatorUnlock({
                                        preferredCollaborator: w.deliveredTo,
                                        reason: `Ingresá la contraseña de ${w.deliveredTo} para confirmar la recepción de este retiro.`,
                                      })
                                    }
                                    className="px-2 py-0.5 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                  >
                                    Soy {w.deliveredTo} · Validar
                                  </button>
                                )
                              )}
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#6F6860]">
                              <Clock className="w-3 h-3" />
                              En local
                            </span>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setWithdrawalActionModal({ record: w, mode: 'edit' })}
                              className="p-1 text-[#6F6860] hover:text-amber-800 hover:bg-amber-50 rounded-xs cursor-pointer"
                              title="Corregir monto (queda en el historial)"
                              aria-label={`Corregir retiro de ${formatARS(w.amount)}`}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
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
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Fecha Retiro</span>
                  <span className="font-mono font-bold text-[#18231C]">
                    {previewWithdrawal.fecha} · {previewWithdrawal.hora}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Local</span>
                  <span className="font-bold text-[#18231C]">{displayLocal(previewWithdrawal.local)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Entregado a</span>
                  <span className="font-bold text-[#18231C]">
                    {previewWithdrawal.deliveredTo || previewWithdrawal.responsible}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Monto</span>
                  <span className="font-mono font-black text-[#18231C]">
                    {formatARS(previewWithdrawal.amount)}
                  </span>
                  {typeof previewWithdrawal.originalAmount === 'number' &&
                    previewWithdrawal.originalAmount !== Number(previewWithdrawal.amount) && (
                      <span className="block text-[10px] font-mono text-amber-800">
                        Orig: {formatARS(previewWithdrawal.originalAmount)}
                      </span>
                    )}
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Motivo</span>
                  <span className="text-[#18231C]">{previewWithdrawal.concept}</span>
                </div>
              </div>
              <WithdrawalHistoryTimeline withdrawal={previewWithdrawal} />
              <div className="p-3 bg-emerald-50 border-2 border-emerald-400 rounded-xs flex items-center gap-2.5 text-emerald-950">
                <ShieldCheck className="w-6 h-6 text-emerald-700 shrink-0" />
                <div>
                  <span className="font-black uppercase text-xs block">
                    Confirmado por {previewWithdrawal.confirmedBy || previewWithdrawal.deliveredTo || previewWithdrawal.responsible}
                  </span>
                  <span className="text-[11px] text-emerald-800 font-mono">
                    {previewWithdrawal.confirmedFecha
                      ? `${previewWithdrawal.confirmedFecha} · ${previewWithdrawal.confirmedHora || ''}`
                      : 'Recepción validada'}
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {userSession && canUserEditWithdrawal(previewWithdrawal, userSession, activeOperator, employees) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = previewWithdrawal;
                      setPreviewWithdrawal(null);
                      setWithdrawalActionModal({ record: target, mode: 'edit' });
                    }}
                    className="px-3.5 py-2 text-xs font-black bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-xs uppercase cursor-pointer flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Corregir</span>
                  </button>
                )}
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

      {userSession && (
        <WithdrawalEditModal
          withdrawal={withdrawalActionModal?.record || null}
          mode={withdrawalActionModal?.mode || 'edit'}
          onClose={() => setWithdrawalActionModal(null)}
          userSession={userSession}
          activeOperator={activeOperator}
          employees={employees}
          onSaveRecord={handleSaveWithdrawalUpdate}
        />
      )}
    </div>
  );
};
