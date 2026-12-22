import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Search,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  CreditCard,
  Truck,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ExpenseInvoiceRecord } from '../../types';
import {
  buildSupplierAccountCurrent,
  InvoiceBalanceSnapshot,
} from '../../utils/supplierAccountCurrent';

interface SupplierCuentaCorrientePanelProps {
  invoices: ExpenseInvoiceRecord[];
  onRegisterPayment: (invoice: ExpenseInvoiceRecord, suggestedRemaining: number) => void;
  onEditInvoice: (invoice: ExpenseInvoiceRecord) => void;
}

const formatArs = (n: number) =>
  `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

export const SupplierCuentaCorrientePanel: React.FC<SupplierCuentaCorrientePanelProps> = ({
  invoices,
  onRegisterPayment,
  onEditInvoice,
}) => {
  const [search, setSearch] = useState('');
  const [onlyWithDebt, setOnlyWithDebt] = useState(true);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const overview = useMemo(() => buildSupplierAccountCurrent(invoices), [invoices]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.suppliers.filter((s) => {
      if (onlyWithDebt && s.totalBalance <= 0.01) return false;
      if (!q) return true;
      return (
        s.supplierName.toLowerCase().includes(q) ||
        (s.cuit || '').toLowerCase().includes(q) ||
        s.invoices.some((i) =>
          (i.invoice.invoiceNumber || '').toLowerCase().includes(q)
        )
      );
    });
  }, [overview.suppliers, search, onlyWithDebt]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const exportExcel = () => {
    const rows = overview.suppliers.flatMap((sup) =>
      sup.invoices.map((snap) => ({
        Proveedor: sup.supplierName,
        CUIT: sup.cuit || '',
        Comprobante: `${snap.invoice.invoiceType} #${snap.invoice.invoiceNumber}`,
        Emision: snap.invoice.issueDate,
        Vencimiento: snap.invoice.dueDate,
        Sucursal: snap.invoice.branch,
        Importe: snap.signedAmount,
        Pagado: snap.paidAmount,
        SaldoPendiente: snap.remainingBalance,
        Estado: snap.paymentState.toUpperCase(),
      }))
    );
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CtaCte Proveedores');
    XLSX.writeFile(
      wb,
      `Cuenta_Corriente_Proveedores_${new Date().toISOString().split('T')[0]}.xlsx`
    );
  };

  const renderStatusBadge = (snap: InvoiceBalanceSnapshot) => {
    if (snap.isCreditNote) {
      return (
        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
          Nota de Crédito
        </span>
      );
    }
    if (snap.paymentState === 'pagada') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
          <CheckCircle2 className="w-3 h-3" /> Pagada
        </span>
      );
    }
    if (snap.isOverdue) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
          <AlertTriangle className="w-3 h-3" /> Vencida ({Math.abs(snap.daysUntilDue || 0)} d.)
        </span>
      );
    }
    if (snap.paymentState === 'parcial') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
          <Clock className="w-3 h-3" /> Pago Parcial
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
        <Clock className="w-3 h-3" />
        {snap.isDueSoon && snap.daysUntilDue !== null
          ? `Vence en ${snap.daysUntilDue} d.`
          : 'Pendiente'}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* KPIs limpios y directos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-[#647067]">
            Saldo Total a Pagar
          </div>
          <div className="text-xl font-black text-[#19281e] mt-1 tabular-nums">
            {formatArs(overview.totals.totalBalance)}
          </div>
          <div className="text-[11px] text-[#647067] mt-0.5">
            {overview.totals.pendingInvoicesCount} comprobantes pendientes
          </div>
        </div>

        <div className="bg-white border border-red-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-red-700">
            Saldo Vencido
          </div>
          <div className="text-xl font-black text-red-700 mt-1 tabular-nums">
            {formatArs(overview.totals.overdueBalance)}
          </div>
          <div className="text-[11px] text-red-600/80 mt-0.5">
            {overview.totals.overdueInvoicesCount} facturas vencidas
          </div>
        </div>

        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
            Vence Próximamente
          </div>
          <div className="text-xl font-black text-amber-800 mt-1 tabular-nums">
            {formatArs(overview.totals.dueSoonBalance)}
          </div>
          <div className="text-[11px] text-amber-700/80 mt-0.5">
            Próximos 7 días
          </div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
            Total Pagado Acumulado
          </div>
          <div className="text-xl font-black text-emerald-800 mt-1 tabular-nums">
            {formatArs(overview.totals.totalPaid)}
          </div>
          <div className="text-[11px] text-emerald-700/80 mt-0.5">
            de {formatArs(overview.totals.totalBilled)} facturados
          </div>
        </div>
      </div>

      {/* Barra de búsqueda y filtro */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar proveedor, CUIT o número de factura..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#e6e2d8] rounded-lg focus:outline-none focus:border-[#19281e]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyWithDebt((v) => !v)}
            className={`px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
              onlyWithDebt
                ? 'bg-[#19281e] text-white border-[#19281e]'
                : 'bg-white text-[#556158] border-[#e6e2d8] hover:bg-[#f5f3ec]'
            }`}
          >
            {onlyWithDebt ? 'Solo con saldo pendiente' : 'Mostrando todos los proveedores'}
          </button>
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#e6e2d8] hover:border-[#19281e] rounded-lg text-xs font-bold text-[#19281e]"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
        </div>
      </div>

      {/* Lista agrupada por Proveedor */}
      <div className="space-y-3">
        {filteredSuppliers.length === 0 ? (
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-10 text-center space-y-2">
            <Building2 className="w-8 h-8 text-[#c2bcb0] mx-auto" />
            <p className="text-sm font-bold text-[#19281e]">
              No hay proveedores con saldo en este filtro
            </p>
            <p className="text-xs text-[#647067]">
              Probá desactivar "Solo con saldo pendiente" para ver el historial completo de cuentas saldadas.
            </p>
          </div>
        ) : (
          filteredSuppliers.map((sup) => {
            const isOpen = Boolean(expandedKeys[sup.key]);
            return (
              <div
                key={sup.key}
                className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(sup.key)}
                  className="w-full px-4 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-left hover:bg-[#faf9f5] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="p-1.5 rounded-lg bg-[#f3f0e8] text-[#19281e] shrink-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-[#19281e] truncate">
                          {sup.supplierName}
                        </span>
                        {sup.cuit && (
                          <span className="text-[11px] font-mono text-[#647067]">
                            CUIT {sup.cuit}
                          </span>
                        )}
                        {sup.overdueCount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
                            {sup.overdueCount} vencida{sup.overdueCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#647067] mt-0.5">
                        {sup.invoiceCount} comprobante{sup.invoiceCount !== 1 ? 's' : ''} ·{' '}
                        {sup.pendingCount} pendiente{sup.pendingCount !== 1 ? 's' : ''}
                        {sup.nextDueDate ? ` · Próx. vto: ${sup.nextDueDate}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-5 shrink-0 pl-9 md:pl-0">
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-[#7c877f]">Facturado</div>
                      <div className="text-xs font-bold text-[#19281e] tabular-nums">
                        {formatArs(sup.totalBilled)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-[#7c877f]">Pagado</div>
                      <div className="text-xs font-bold text-emerald-700 tabular-nums">
                        {formatArs(sup.totalPaid)}
                      </div>
                    </div>
                    <div className="text-right min-w-[110px]">
                      <div className="text-[10px] font-bold uppercase text-[#a85124]">Saldo</div>
                      <div
                        className={`text-sm font-black tabular-nums ${
                          sup.totalBalance > 0.01 ? 'text-[#a85124]' : 'text-emerald-700'
                        }`}
                      >
                        {formatArs(sup.totalBalance)}
                      </div>
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-[#efeae0] bg-[#fcfbf8] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#efeae0] text-[10px] font-black uppercase tracking-wider text-[#647067]">
                          <th className="py-2.5 px-4">Comprobante</th>
                          <th className="py-2.5 px-3">Emisión / Vto.</th>
                          <th className="py-2.5 px-3">Estado</th>
                          <th className="py-2.5 px-3 text-right">Total</th>
                          <th className="py-2.5 px-3 text-right">Pagado</th>
                          <th className="py-2.5 px-3 text-right">Saldo</th>
                          <th className="py-2.5 px-4 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#efeae0]">
                        {sup.invoices.map((snap) => (
                          <tr key={snap.invoice.id} className="hover:bg-white">
                            <td className="py-2.5 px-4">
                              <div className="font-bold text-[#19281e]">
                                {snap.invoice.invoiceType} #{snap.invoice.invoiceNumber}
                              </div>
                              <div className="text-[11px] text-[#647067] flex items-center gap-1.5 flex-wrap">
                                <span>{snap.invoice.category}</span>
                                <span>· {snap.invoice.branch}</span>
                                {snap.invoice.linkedPurchaseInvoiceLabel && (
                                  <span className="inline-flex items-center gap-1 text-[#a85124] font-semibold">
                                    <Truck className="w-3 h-3" />
                                    {snap.invoice.linkedPurchaseInvoiceLabel}
                                  </span>
                                )}
                              </div>
                              {snap.payments.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {snap.payments.map((p) => (
                                    <span
                                      key={p.id}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-50 text-emerald-800 rounded text-[10px] font-medium"
                                    >
                                      <CreditCard className="w-2.5 h-2.5" />
                                      {p.date}: {formatArs(p.amount)} ({p.method})
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums">
                              <div className="text-[#19281e]">{snap.invoice.issueDate}</div>
                              <div className="text-[11px] text-[#647067]">Vto: {snap.invoice.dueDate}</div>
                            </td>
                            <td className="py-2.5 px-3">{renderStatusBadge(snap)}</td>
                            <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                              {formatArs(snap.signedAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold tabular-nums">
                              {formatArs(snap.paidAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black tabular-nums text-[#a85124]">
                              {formatArs(snap.remainingBalance)}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {!snap.isCreditNote && snap.remainingBalance > 0.01 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onRegisterPayment(snap.invoice, snap.remainingBalance)
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#19281e] text-white rounded-lg text-[11px] font-bold hover:bg-[#24382b]"
                                  >
                                    <DollarSign className="w-3 h-3" />
                                    Pagar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditInvoice(snap.invoice)}
                                  className="px-2 py-1 border border-[#dcd7cb] rounded-lg text-[11px] font-bold text-[#556158] hover:bg-white"
                                >
                                  Ver
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
