import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  X,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ExpenseInvoiceRecord, SupplierCostProfile } from '../../types';
import {
  BulkInvoiceRowDraft,
  buildNonMerchandiseExcelTemplateRows,
  parseNonMerchandiseInvoiceRows,
} from '../../utils/supplierCostProfiles';

interface BulkInvoicesExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: SupplierCostProfile[];
  existingInvoices?: ExpenseInvoiceRecord[];
  defaultBranch: string;
  operatorName: string;
  onImportInvoices: (records: ExpenseInvoiceRecord[], syncToExpenses: boolean) => Promise<void>;
}

export const BulkInvoicesExcelModal: React.FC<BulkInvoicesExcelModalProps> = ({
  isOpen,
  onClose,
  profiles,
  existingInvoices = [],
  defaultBranch,
  operatorName,
  onImportInvoices,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState<BulkInvoiceRowDraft[]>([]);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [syncToExpenses, setSyncToExpenses] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    const sample = buildNonMerchandiseExcelTemplateRows();
    const ws = XLSX.utils.json_to_sheet(sample);
    ws['!cols'] = [
      { wch: 26 },
      { wch: 16 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
      { wch: 14 },
      { wch: 34 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 30 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Facturas Gastos');
    XLSX.writeFile(wb, 'Plantilla_Facturas_Servicios_y_Gastos_Pampero.xlsx');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setParseError('El archivo Excel no contiene hojas válidas.');
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
        defval: '',
      });
      const parsed = parseNonMerchandiseInvoiceRows(rawRows, profiles, {
        defaultBranch,
        existingInvoices,
      });
      if (parsed.length === 0) {
        setParseError('No se encontraron filas con datos en la primera hoja del Excel.');
        setRows([]);
        return;
      }
      setRows(parsed);
    } catch (err: any) {
      setParseError(err?.message || 'Error al leer el archivo Excel.');
      setRows([]);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const duplicateRows = rows.filter((r) => !r.error && Boolean(r.isDuplicate));
  const validRows = rows.filter((r) => !r.error && (!skipDuplicates || !r.isDuplicate));
  const invalidRows = rows.filter((r) => Boolean(r.error));
  const totalAmount = validRows.reduce((acc, r) => acc + r.amount, 0);

  const handleRemoveRow = (rowIndex: number) => {
    setRows((prev) => prev.filter((r) => r.rowIndex !== rowIndex));
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0) return;
    setImporting(true);
    try {
      const now = new Date().toISOString();
      const records: ExpenseInvoiceRecord[] = validRows.map((r, idx) => ({
        id: `inv-bulk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        invoiceType: r.invoiceType,
        invoiceNumber: r.invoiceNumber,
        invoiceRole: 'gasto_servicio',
        supplierOrEntity: r.supplierOrEntity,
        cuit: r.cuit || undefined,
        category: r.category,
        costType: r.costType,
        costNature: r.costNature,
        accountCode: r.accountCode,
        branch: r.branch,
        issueDate: r.issueDate,
        dueDate: r.dueDate,
        amount: r.amount,
        paidAmount: r.status === 'pagada' ? r.amount : 0,
        status: r.status,
        paidDate: r.status === 'pagada' ? r.issueDate : undefined,
        paymentMethod: r.paymentMethod,
        notifyDaysBefore: 5,
        syncToCalendar: r.status === 'pendiente',
        notes: r.notes || `Importada desde Excel (${fileName})`,
        registeredBy: operatorName,
        createdAt: now,
        updatedAt: now,
      }));
      await onImportInvoices(records, syncToExpenses);
      setRows([]);
      setFileName('');
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#e6e2d8] w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-[#faf9f5] border-b border-[#e6e2d8]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#e6f0e9] text-[#19281e]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-[#19281e]">
                Carga Masiva por Excel · Facturas de Servicios y Gastos
              </h3>
              <p className="text-[11px] text-[#647067]">
                Ideal para cargar luz, alquileres, impuestos, honorarios y gastos mensuales en segundos.
                Aplica automáticamente los parámetros guardados de cada proveedor.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#647067] hover:text-[#19281e] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {/* Paso 1 y 2 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl border border-[#e6e2d8] bg-[#faf9f5] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black text-[#19281e]">1. Descargá la plantilla Excel</div>
                <p className="text-[11px] text-[#647067] mt-0.5">
                  Si el proveedor ya está parametrizado, solo necesitás completar Proveedor, Nro, Fecha y Monto.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#19281e] text-[#19281e] rounded-lg text-xs font-bold hover:bg-[#19281e] hover:text-white transition-colors shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Plantilla .xlsx
              </button>
            </div>

            <div className="p-4 rounded-xl border-2 border-dashed border-[#c9c2b2] bg-white flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black text-[#19281e]">2. Subí tu archivo completado</div>
                <p className="text-[11px] text-[#647067] mt-0.5">
                  {fileName ? `Archivo: ${fileName}` : 'Formatos admitidos: .xlsx, .xls o .csv'}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#a85124] text-white rounded-lg text-xs font-bold hover:bg-[#8f431d] transition-colors shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Subir Excel
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-[#19281e]">
                    A importar: {validRows.length}
                  </span>
                  {duplicateRows.length > 0 && (
                    <span className="text-amber-700 font-bold">
                      · {duplicateRows.length} duplicada{duplicateRows.length !== 1 ? 's' : ''}{' '}
                      {skipDuplicates ? '(se omiten)' : '(se incluirán)'}
                    </span>
                  )}
                  {invalidRows.length > 0 && (
                    <span className="text-red-700 font-bold">
                      · {invalidRows.length} con error (se omiten)
                    </span>
                  )}
                  <span className="text-[#a85124] font-black tabular-nums">
                    · Total: $ {Math.round(totalAmount).toLocaleString('es-AR')}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  {duplicateRows.length > 0 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-amber-800 font-semibold">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="rounded"
                      />
                      Omitir duplicadas
                    </label>
                  )}
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#19281e] font-semibold">
                    <input
                      type="checkbox"
                      checked={syncToExpenses}
                      onChange={(e) => setSyncToExpenses(e.target.checked)}
                      className="rounded"
                    />
                    Sincronizar en Gastos y Contabilidad
                  </label>
                </div>
              </div>

              <div className="border border-[#e6e2d8] rounded-xl overflow-x-auto max-h-72">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase text-[#556158]">
                    <tr>
                      <th className="py-2 px-3">Fila</th>
                      <th className="py-2 px-3">Proveedor / Comprobante</th>
                      <th className="py-2 px-3">Rubro & Cuenta</th>
                      <th className="py-2 px-3">Emisión / Vto.</th>
                      <th className="py-2 px-3 text-right">Monto</th>
                      <th className="py-2 px-3">Estado</th>
                      <th className="py-2 px-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efeae0]">
                    {rows.map((r) => (
                      <tr
                        key={r.rowIndex}
                        className={
                          r.error
                            ? 'bg-red-50/70'
                            : r.isDuplicate
                            ? 'bg-amber-50/70'
                            : 'hover:bg-[#faf9f5]'
                        }
                      >
                        <td className="py-2 px-3 font-mono text-[#647067]">#{r.rowIndex}</td>
                        <td className="py-2 px-3">
                          <div className="font-bold text-[#19281e] flex items-center gap-1.5 flex-wrap">
                            <span>{r.supplierOrEntity || '(Sin proveedor)'}</span>
                            {r.profileApplied && (
                              <span
                                title="Parámetros de proveedor aplicados automáticamente"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#e6f0e9] text-[#19281e] text-[9px] font-bold"
                              >
                                <Sparkles className="w-2.5 h-2.5" /> Auto
                              </span>
                            )}
                            {r.isDuplicate && (
                              <span
                                title={r.duplicateOfLabel || 'Factura duplicada'}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[9px] font-black uppercase"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" /> Duplicada
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#647067]">
                            {r.invoiceType} #{r.invoiceNumber} · {r.branch}
                          </div>
                          {r.isDuplicate && r.duplicateOfLabel && (
                            <div className="text-[10px] text-amber-800 font-semibold mt-0.5">
                              Ya cargada: {r.duplicateOfLabel}
                            </div>
                          )}
                          {r.error && (
                            <div className="text-[11px] text-red-700 font-bold mt-0.5">{r.error}</div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-[#19281e]">{r.category}</div>
                          <div className="text-[10px] text-[#647067] font-mono">
                            {r.costType} · Cta {r.accountCode}
                          </div>
                        </td>
                        <td className="py-2 px-3 tabular-nums text-[11px]">
                          <div>{r.issueDate}</div>
                          <div className="text-[#647067]">Vto {r.dueDate}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-black tabular-nums text-[#19281e]">
                          $ {Math.round(r.amount).toLocaleString('es-AR')}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              r.status === 'pagada'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(r.rowIndex)}
                            className="p-1 text-[#7c877f] hover:text-red-600"
                            title="Quitar fila"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#faf9f5] border-t border-[#e6e2d8] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-[#556158] hover:bg-[#ece8de] rounded-lg"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={validRows.length === 0 || importing}
            onClick={handleConfirmImport}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#19281e] text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-[#24382b] disabled:opacity-40"
          >
            <CheckCircle2 className="w-4 h-4" />
            {importing
              ? 'Importando facturas...'
              : `Cargar ${validRows.length} Factura${validRows.length !== 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
};
