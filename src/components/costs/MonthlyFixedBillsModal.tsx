import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Sparkles, X } from 'lucide-react';
import { ExpenseInvoiceRecord, SupplierCostProfile } from '../../types';
import { normalizeSupplierProfileKey } from '../../utils/supplierCostProfiles';

interface MonthlyFixedBillsModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: SupplierCostProfile[];
  existingInvoices: ExpenseInvoiceRecord[];
  branches: string[];
  defaultBranch: string;
  operatorName: string;
  onGenerateInvoices: (
    records: ExpenseInvoiceRecord[],
    syncToExpenses: boolean
  ) => Promise<void>;
}

interface DraftFixedRow {
  profile: SupplierCostProfile;
  selected: boolean;
  alreadyExists: boolean;
  amount: string;
  dueDate: string;
  branch: string;
  invoiceNumber: string;
}

const addDaysToIso = (baseIso: string, days: number): string => {
  const parts = baseIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return baseIso;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + (Number(days) || 0)));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const MonthlyFixedBillsModal: React.FC<MonthlyFixedBillsModalProps> = ({
  isOpen,
  onClose,
  profiles,
  existingInvoices,
  branches,
  defaultBranch,
  operatorName,
  onGenerateInvoices,
}) => {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [targetMonth, setTargetMonth] = useState(currentMonth);
  const [syncToExpenses, setSyncToExpenses] = useState(true);
  const [rows, setRows] = useState<DraftFixedRow[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const candidateProfiles = useMemo(() => {
    return profiles
      .filter(
        (p) =>
          p.isRecurringMonthly ||
          (p.defaultInvoiceRole === 'gasto_servicio' && p.defaultCostType === 'Fijo')
      )
      .sort((a, b) => {
        if (Boolean(b.isRecurringMonthly) !== Boolean(a.isRecurringMonthly)) {
          return b.isRecurringMonthly ? 1 : -1;
        }
        return a.supplierName.localeCompare(b.supplierName);
      });
  }, [profiles]);

  const lastAmountBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    const sorted = [...existingInvoices]
      .filter((inv) => inv.status !== 'anulada' && Number(inv.amount) > 0)
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
    sorted.forEach((inv) => {
      const key = normalizeSupplierProfileKey(inv.supplierOrEntity);
      if (key && !map.has(key)) {
        map.set(key, Number(inv.amount) || 0);
      }
    });
    return map;
  }, [existingInvoices]);

  useEffect(() => {
    if (!isOpen) return;
    const monthStart = `${targetMonth}-01`;
    const monthTag = targetMonth.replace('-', '');

    const existingKeysInMonth = new Set(
      existingInvoices
        .filter(
          (inv) =>
            inv.status !== 'anulada' &&
            String(inv.issueDate || '').startsWith(targetMonth)
        )
        .map((inv) => normalizeSupplierProfileKey(inv.supplierOrEntity))
    );

    const nextRows: DraftFixedRow[] = candidateProfiles.map((profile) => {
      const key = normalizeSupplierProfileKey(profile.supplierName);
      const alreadyExists = existingKeysInMonth.has(key);
      const suggestedAmount =
        Number(profile.defaultMonthlyAmount || 0) > 0
          ? Number(profile.defaultMonthlyAmount)
          : lastAmountBySupplier.get(key) || 0;
      const dueDays =
        profile.defaultPaymentTermDays !== undefined ? profile.defaultPaymentTermDays : 10;

      return {
        profile,
        selected: !alreadyExists && suggestedAmount > 0,
        alreadyExists,
        amount: suggestedAmount > 0 ? String(Math.round(suggestedAmount)) : '',
        dueDate: addDaysToIso(monthStart, dueDays),
        branch: profile.defaultBranch || defaultBranch,
        invoiceNumber: `FIJO-${monthTag}`,
      };
    });
    setRows(nextRows);
  }, [isOpen, targetMonth, candidateProfiles, existingInvoices, lastAmountBySupplier, defaultBranch]);

  if (!isOpen) return null;

  const selectedRows = rows.filter((r) => r.selected && (Number(r.amount) || 0) > 0);
  const totalSelectedAmount = selectedRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

  const updateRow = (idx: number, patch: Partial<DraftFixedRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleConfirm = async () => {
    if (selectedRows.length === 0) return;
    setIsGenerating(true);
    try {
      const nowIso = new Date().toISOString();
      const issueDate = `${targetMonth}-01`;
      const records: ExpenseInvoiceRecord[] = selectedRows.map((row, idx) => {
        const p = row.profile;
        return {
          id: `inv-fijo-${targetMonth}-${idx}-${Date.now()}`,
          invoiceType: p.defaultInvoiceType || 'Servicio / Impuesto',
          invoiceNumber: row.invoiceNumber.trim() || `FIJO-${targetMonth.replace('-', '')}`,
          invoiceRole: p.defaultInvoiceRole || 'gasto_servicio',
          supplierOrEntity: p.supplierName,
          cuit: p.cuit,
          category: p.defaultCategory || 'Otros Gastos',
          costType: p.defaultCostType || 'Fijo',
          costNature: p.defaultCostNature || 'indirecto',
          accountCode: p.defaultAccountCode,
          branch: row.branch || defaultBranch,
          issueDate,
          dueDate: row.dueDate || issueDate,
          amount: Number(row.amount) || 0,
          status: 'pendiente',
          paymentMethod: p.defaultPaymentMethod || 'Transferencia',
          notes: `Generado automáticamente como Gasto Fijo mensual (${targetMonth})`,
          registeredBy: operatorName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });
      await onGenerateInvoices(records, syncToExpenses);
      onClose();
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-xl border border-[#DCD4C9] w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="w-5 h-5 text-[#FDB813]" />
            <div>
              <h4 className="text-sm font-black uppercase tracking-wider">
                Generador de Gastos Fijos del Mes
              </h4>
              <p className="text-[11px] text-white/75">
                Creá en 1 clic todas las facturas fijas mensuales (Alquiler, Luz, Internet, Servicios) evitando duplicados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold uppercase text-[#556158]">Mes a generar:</label>
            <input
              type="month"
              value={targetMonth}
              onChange={(e) => setTargetMonth(e.target.value || currentMonth)}
              className="px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-lg bg-white"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#18231C] cursor-pointer">
            <input
              type="checkbox"
              checked={syncToExpenses}
              onChange={(e) => setSyncToExpenses(e.target.checked)}
              className="accent-[#18231C]"
            />
            <span>Impactar automáticamente en el Dashboard de Gastos</span>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {rows.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Sparkles className="w-8 h-8 text-[#a85124] mx-auto opacity-60" />
              <div className="text-sm font-bold text-[#18231C]">
                Todavía no tenés proveedores configurados como Gasto Fijo Mensual
              </div>
              <p className="text-xs text-[#647067] max-w-md mx-auto">
                Entrá a <strong>Parámetros Proveedores</strong> y marcá la casilla "Gasto Fijo Mensual recurrente" (con monto estimado opcional) en Alquiler, Luz, Internet, Contador, etc.
              </p>
            </div>
          ) : (
            <div className="border border-[#e6e2d8] rounded-lg overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                  <tr>
                    <th className="py-2.5 px-3 text-center">Incluir</th>
                    <th className="py-2.5 px-3 text-left">Proveedor / Rubro</th>
                    <th className="py-2.5 px-3 text-left">Sucursal</th>
                    <th className="py-2.5 px-3 text-left">Vencimiento</th>
                    <th className="py-2.5 px-3 text-right">Importe ($)</th>
                    <th className="py-2.5 px-3 text-center">Estado {targetMonth}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efeae0]">
                  {rows.map((row, idx) => (
                    <tr
                      key={row.profile.id}
                      className={row.alreadyExists ? 'bg-amber-50/40' : 'hover:bg-[#FAF8F5]'}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) => updateRow(idx, { selected: e.target.checked })}
                          className="accent-[#18231C] w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-[#18231C]">{row.profile.supplierName}</div>
                        <div className="text-[10px] text-[#647067]">
                          {row.profile.defaultCategory}
                          {row.profile.defaultAccountCode
                            ? ` · Cta. ${row.profile.defaultAccountCode}`
                            : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={row.branch}
                          onChange={(e) => updateRow(idx, { branch: e.target.value })}
                          className="px-2 py-1 text-xs border border-[#DCD4C9] rounded bg-white"
                        >
                          {branches.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="date"
                          value={row.dueDate}
                          onChange={(e) => updateRow(idx, { dueDate: e.target.value })}
                          className="px-2 py-1 text-xs border border-[#DCD4C9] rounded bg-white"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={row.amount}
                          onChange={(e) =>
                            updateRow(idx, {
                              amount: e.target.value,
                              selected: (Number(e.target.value) || 0) > 0 && !row.alreadyExists,
                            })
                          }
                          placeholder="Ingresar $"
                          className="w-28 px-2 py-1 text-xs font-bold text-right border border-[#DCD4C9] rounded bg-white tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {row.alreadyExists ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-black">
                            Ya cargado
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                            Pendiente
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#556158]">
            Seleccionadas: <strong className="text-[#18231C]">{selectedRows.length}</strong> · Total a generar:{' '}
            <strong className="text-[#18231C] tabular-nums">
              $ {Math.round(totalSelectedAmount).toLocaleString('es-AR')}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-[#556158] hover:bg-[#ECE5DC] rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isGenerating || selectedRows.length === 0}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#18231C] hover:bg-black disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider rounded-lg cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-[#FDB813]" />
              <span>
                {isGenerating
                  ? 'Generando...'
                  : `Generar ${selectedRows.length} Factura(s) del Mes`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
