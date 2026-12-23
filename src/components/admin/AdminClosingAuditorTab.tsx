import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BranchLocation,
  DragonfishParserConfig,
  DragonfishPaymentRules,
} from '../../types';
import {
  saveSalesParserConfig,
  subscribeToSalesParserConfig,
} from '../../services/firebase';
import {
  DEFAULT_DRAGONFISH_PARSER_CONFIG,
  formatARS,
  getTodayIsoLocal,
} from '../../utils/salesHelpers';
import {
  auditDragonfishClosing,
  AuditedComprobante,
  closingTextToMatrix,
  parseExpectedTotalInput,
} from '../../utils/dragonfishClosingAuditor';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileSpreadsheet,
  Info,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

interface AdminClosingAuditorTabProps {
  branches: BranchLocation[];
  triggerSaveNotice: () => void;
}

type PaymentBucketKey = keyof DragonfishPaymentRules;

const PAYMENT_BUCKET_LABELS: Array<{ key: PaymentBucketKey; label: string }> = [
  { key: 'efectivoTokens', label: 'Efectivo' },
  { key: 'debitoTokens', label: 'Débito' },
  { key: 'creditoTokens', label: 'Crédito' },
  { key: 'mercadoPagoTokens', label: 'Mercado Pago' },
  { key: 'modoTokens', label: 'MODO' },
  { key: 'cuentaCorrienteTokens', label: 'Cuenta Corriente' },
  { key: 'chequeTokens', label: 'Cheque' },
];

export const AdminClosingAuditorTab: React.FC<AdminClosingAuditorTabProps> = ({
  branches,
  triggerSaveNotice,
}) => {
  const [parserConfig, setParserConfig] = useState<DragonfishParserConfig>(
    DEFAULT_DRAGONFISH_PARSER_CONFIG
  );
  const [expectedTotalInput, setExpectedTotalInput] = useState<string>('');
  const [rawPaste, setRawPaste] = useState<string>('');
  const [uploadedMatrix, setUploadedMatrix] = useState<unknown[][] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [tableFilter, setTableFilter] = useState<'alerts' | 'all'>('alerts');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [selectedRuleBucket, setSelectedRuleBucket] = useState<Record<string, PaymentBucketKey>>({});
  const [savingRuleKey, setSavingRuleKey] = useState<string | null>(null);
  const [ruleAddedNotice, setRuleAddedNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = subscribeToSalesParserConfig((cfg) => {
      if (cfg) {
        setParserConfig({
          ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
          ...cfg,
          paymentRules: {
            ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
            ...(cfg.paymentRules || {}),
          },
        });
      }
    });
    return () => unsub();
  }, []);

  const parsedExpectedTotal = useMemo(
    () => parseExpectedTotalInput(expectedTotalInput),
    [expectedTotalInput]
  );

  const activeMatrix = useMemo(() => {
    if (uploadedMatrix && uploadedMatrix.length > 0) return uploadedMatrix;
    if (rawPaste.trim()) return closingTextToMatrix(rawPaste);
    return [];
  }, [uploadedMatrix, rawPaste]);

  const auditResult = useMemo(() => {
    if (activeMatrix.length === 0) return null;
    return auditDragonfishClosing({
      matrix: activeMatrix,
      expectedTotal: parsedExpectedTotal,
      parserConfig,
      branch: branches[0]?.name || 'CIUDAD',
      fallbackDateIso: getTodayIsoLocal(),
    });
  }, [activeMatrix, parsedExpectedTotal, parserConfig, branches]);

  // Si no hay alertas, mostrar todos automáticamente para no dejar la tabla vacía
  useEffect(() => {
    if (!auditResult) return;
    if (auditResult.flaggedComprobantes.length > 0) {
      setTableFilter('alerts');
    } else {
      setTableFilter('all');
    }
  }, [auditResult?.comprobantes.length, auditResult?.flaggedComprobantes.length]);

  const readClosingFile = async (file: File) => {
    setFileError(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.tsv')) {
        const text = await file.text();
        const matrix = closingTextToMatrix(text);
        if (matrix.length === 0) {
          setFileError('El archivo está vacío o no contiene filas legibles.');
          return;
        }
        setUploadedMatrix(matrix);
        setUploadedFileName(file.name);
        setRawPaste('');
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: false });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
          header: 1,
          defval: '',
          raw: true,
        });
        if (!rows || rows.length === 0) {
          setFileError('La primera hoja del archivo Excel no contiene datos.');
          return;
        }
        setUploadedMatrix(rows);
        setUploadedFileName(file.name);
        setRawPaste('');
      }
    } catch (err: any) {
      setFileError(`No se pudo leer el archivo: ${err?.message || String(err)}`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await readClosingFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await readClosingFile(file);
    }
  };

  const handleClear = () => {
    setExpectedTotalInput('');
    setRawPaste('');
    setUploadedMatrix(null);
    setUploadedFileName('');
    setFileError(null);
    setSearchQuery('');
    setRuleAddedNotice(null);
  };

  const handleAddUnrecognizedRule = async (tokenRaw: string, rowKey: string) => {
    const token = tokenRaw.trim().toUpperCase();
    if (!token) return;
    const targetBucket: PaymentBucketKey = selectedRuleBucket[rowKey] || 'mercadoPagoTokens';
    setSavingRuleKey(rowKey);
    try {
      const existing = parserConfig.paymentRules[targetBucket] || [];
      const nextBucketTokens = existing.includes(token) ? existing : [...existing, token];
      const nextConfig: DragonfishParserConfig = {
        ...parserConfig,
        paymentRules: {
          ...parserConfig.paymentRules,
          [targetBucket]: nextBucketTokens,
        },
        updatedAt: new Date().toISOString(),
      };
      await saveSalesParserConfig(nextConfig);
      setParserConfig(nextConfig);
      const bucketLabel =
        PAYMENT_BUCKET_LABELS.find((b) => b.key === targetBucket)?.label || targetBucket;
      setRuleAddedNotice(`Se agregó "${token}" a ${bucketLabel} y se recalculó el cierre.`);
      triggerSaveNotice();
    } finally {
      setSavingRuleKey(null);
    }
  };

  const handleCopyDiagnosis = async () => {
    if (!auditResult) return;
    const lines: string[] = [
      'AUDITORÍA DE CIERRE DRAGONFISH — PAMPERO GRAN MENDOZA',
      auditResult.expectedTotal !== null
        ? `Total esperado: ${formatARS(auditResult.expectedTotal)}`
        : `Total cabeceras Dragonfish: ${formatARS(auditResult.headerNetoGrandTotal)}`,
      `Total leído por la app: ${formatARS(auditResult.appParsedTotal)}`,
      `Diferencia: ${formatARS(auditResult.difference)}`,
    ];
    if (auditResult.culprit) {
      lines.push('', `DIAGNÓSTICO: ${auditResult.culprit.headline}`, auditResult.culprit.summary);
    }
    if (auditResult.flaggedComprobantes.length > 0) {
      lines.push('', 'COMPROBANTES CON DIFERENCIA / ALERTAS:');
      auditResult.flaggedComprobantes.forEach((c) => {
        lines.push(
          `- ${c.comprobante} | ${c.cliente} | Vendedor: ${c.vendedor} | Cabecera: ${formatARS(c.headerNeto)} | Recibido: ${formatARS(c.paymentsRecibidoSum)} | Total App: ${formatARS(c.appParsedTotal)} | Dif: ${formatARS(c.deltaHeaderVsApp)}`
        );
      });
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Clipboard fallback no-op
    }
  };

  const filteredTableRows: AuditedComprobante[] = useMemo(() => {
    if (!auditResult) return [];
    const base =
      tableFilter === 'alerts'
        ? auditResult.flaggedComprobantes
        : auditResult.comprobantes;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.comprobante.toLowerCase().includes(q) ||
        c.cliente.toLowerCase().includes(q) ||
        c.vendedor.toLowerCase().includes(q) ||
        c.payments.some(
          (p) =>
            p.description.toLowerCase().includes(q) ||
            p.valorCode.toLowerCase().includes(q)
        )
    );
  }, [auditResult, tableFilter, searchQuery]);

  const paymentBreakdownSummary = useMemo(() => {
    if (!auditResult) return '';
    const t = auditResult.parseResult.totals;
    const parts: string[] = [];
    if (t.ef) parts.push(`Ef: ${formatARS(t.ef)}`);
    if (t.db) parts.push(`Déb: ${formatARS(t.db)}`);
    if (t.cr) parts.push(`Créd: ${formatARS(t.cr)}`);
    if (t.mp) parts.push(`MP: ${formatARS(t.mp)}`);
    if (t.md) parts.push(`MODO: ${formatARS(t.md)}`);
    if (t.cc) parts.push(`Cta.Cte: ${formatARS(t.cc)}`);
    if (t.ch) parts.push(`Ch: ${formatARS(t.ch)}`);
    return parts.join(' · ') || 'Sin pagos leídos';
  }, [auditResult]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCD4C9] pb-4">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-[#18231C]">
            Auditor de Cierres Dragonfish
          </h2>
          <p className="mt-1 text-sm text-[#5A544C]">
            Cargá el total esperado y subí el cierre (Excel, CSV o TXT) o pegá el texto para detectar automáticamente qué comprobante o medio de pago produjo la diferencia.
          </p>
        </div>
        {(activeMatrix.length > 0 || expectedTotalInput.trim() !== '') && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-2 rounded-xs border border-[#DCD4C9] bg-white px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#5A544C] hover:border-[#B9522F] hover:text-[#B9522F] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpiar auditoría
          </button>
        )}
      </div>

      {/* Zona de Entrada: Total Esperado + Archivo o Pegado */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Columna izquierda: Total esperado + Subida de archivo */}
        <div className="space-y-4 rounded-xs border border-[#DCD4C9] bg-white p-5 lg:col-span-5">
          <div>
            <label
              htmlFor="closing-audit-expected-total"
              className="block text-[11px] font-black uppercase tracking-wider text-[#18231C]"
            >
              1. Total esperado del cierre ($)
            </label>
            <p className="mt-0.5 text-xs text-[#6B645B]">
              Ingresá el total que te figura en Dragonfish o caja (ej: 1.461.522,00).
            </p>
            <div className="relative mt-2">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-black text-[#6B645B]">
                $
              </span>
              <input
                id="closing-audit-expected-total"
                type="text"
                inputMode="decimal"
                value={expectedTotalInput}
                onChange={(e) => setExpectedTotalInput(e.target.value)}
                placeholder="1.461.522,00"
                className="w-full rounded-xs border border-[#CFC7BA] bg-[#FAF8F4] py-2.5 pl-8 pr-3 text-base font-black text-[#18231C] placeholder:font-normal placeholder:text-[#A0988D] focus:border-[#18231C] focus:bg-white focus:outline-none"
              />
            </div>
            {parsedExpectedTotal !== null && (
              <p className="mt-1.5 text-xs font-bold text-[#2F5B42]">
                Interpretado: {formatARS(parsedExpectedTotal)}
              </p>
            )}
          </div>

          <div className="border-t border-[#EAE4DB] pt-4">
            <label className="block text-[11px] font-black uppercase tracking-wider text-[#18231C]">
              2. Subir archivo del cierre
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`mt-2 flex flex-col items-center justify-center rounded-xs border-2 border-dashed p-5 text-center transition-colors ${
                isDragging
                  ? 'border-[#FDB813] bg-[#FFF9E6]'
                  : uploadedFileName
                  ? 'border-[#2F5B42] bg-[#F2F7F4]'
                  : 'border-[#CFC7BA] bg-[#FAF8F4] hover:border-[#18231C]'
              }`}
            >
              <FileSpreadsheet className="h-7 w-7 text-[#18231C]" />
              {uploadedFileName ? (
                <div className="mt-2 space-y-1">
                  <p className="text-xs font-black text-[#18231C] break-all">
                    {uploadedFileName}
                  </p>
                  <p className="text-[11px] text-[#2F5B42] font-semibold">
                    {uploadedMatrix?.length || 0} filas cargadas correctamente
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-xs font-semibold text-[#5A544C]">
                  Arrastrá acá el archivo Excel (.xlsx / .xls), CSV o TXT de Dragonfish
                </p>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={handleFileChange}
                className="sr-only"
                id="closing-audit-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 inline-flex items-center gap-2 rounded-xs bg-[#18231C] px-4 py-2 text-xs font-black uppercase tracking-wider text-white hover:bg-[#2A3D31] transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploadedFileName ? 'Cambiar archivo' : 'Seleccionar archivo'}
              </button>
            </div>
            {fileError && (
              <p className="mt-2 text-xs font-bold text-[#B9522F]">{fileError}</p>
            )}
          </div>
        </div>

        {/* Columna derecha: Pegado directo del reporte */}
        <div className="flex flex-col rounded-xs border border-[#DCD4C9] bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <label
                htmlFor="closing-audit-paste"
                className="block text-[11px] font-black uppercase tracking-wider text-[#18231C]"
              >
                O pegar el texto del cierre directo desde Dragonfish / Excel
              </label>
              <p className="mt-0.5 text-xs text-[#6B645B]">
                Admite copiar y pegar directo desde Excel, Google Sheets o texto plano del reporte.
              </p>
            </div>
            {rawPaste.trim() && (
              <span className="rounded-xs bg-[#F5F2EC] px-2.5 py-1 text-[11px] font-bold text-[#18231C]">
                {rawPaste.split(/\r?\n/).filter((l) => l.trim()).length} líneas
              </span>
            )}
          </div>

          <textarea
            id="closing-audit-paste"
            value={rawPaste}
            onChange={(e) => {
              setRawPaste(e.target.value);
              if (e.target.value.trim()) {
                setUploadedMatrix(null);
                setUploadedFileName('');
                setFileError(null);
              }
            }}
            placeholder="Pegá acá el detalle de comprobantes de Dragonfish (Fecha, Comprobante, Artículos, Pagos, Totales)..."
            rows={8}
            className="mt-2.5 flex-1 w-full resize-y rounded-xs border border-[#CFC7BA] bg-[#FAF8F4] p-3 font-mono text-xs text-[#18231C] placeholder:font-sans placeholder:text-[#A0988D] focus:border-[#18231C] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {ruleAddedNotice && (
        <div className="flex items-center gap-2.5 rounded-xs border border-[#2F5B42]/30 bg-[#EDF6F0] px-4 py-3 text-xs font-bold text-[#1F4A31]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{ruleAddedNotice}</span>
        </div>
      )}

      {/* Resultados de Auditoría */}
      {!auditResult ? (
        <div className="rounded-xs border border-dashed border-[#CFC7BA] bg-[#FAF8F4] p-8 text-center">
          <p className="text-sm font-bold text-[#18231C]">
            Subí un cierre o pegá el reporte para analizar diferencias
          </p>
          <p className="mt-1 text-xs text-[#6B645B]">
            El detector compara cada comprobante: Subtotal bruto y descuentos de cabecera, pagos Recibido vs Total, señas aplicadas, saltos de página y medios de pago no reconocidos.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Banner de Diagnóstico Principal */}
          <div
            data-testid="closing-audit-verdict"
            className={`rounded-xs border-l-4 p-5 shadow-xs ${
              auditResult.isBalanced
                ? 'border-l-[#2F5B42] border border-[#C6DFCF] bg-[#EFF7F2]'
                : 'border-l-[#B9522F] border border-[#EBC6BA] bg-[#FDF3EF]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {auditResult.isBalanced ? (
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#2F5B42]" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-[#B9522F]" />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-base font-black uppercase tracking-tight ${
                        auditResult.isBalanced ? 'text-[#1F4A31]' : 'text-[#8F3519]'
                      }`}
                    >
                      {auditResult.isBalanced
                        ? 'Cierre cuadrado — $ 0,00 de diferencia'
                        : `Diferencia detectada: ${formatARS(auditResult.difference)}`}
                    </h3>
                    <span className="rounded-xs bg-white/80 px-2 py-0.5 text-[11px] font-bold text-[#18231C] border border-black/10">
                      {auditResult.comprobantes.length} comprobante(s) analizados
                    </span>
                  </div>

                  {auditResult.culprit ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-sm font-black text-[#18231C]">
                        {auditResult.culprit.headline}
                      </p>
                      <p className="text-sm text-[#3F3A34] leading-relaxed">
                        {auditResult.culprit.summary}
                      </p>
                    </div>
                  ) : auditResult.flaggedComprobantes.length > 0 ? (
                    <p className="mt-1.5 text-sm text-[#2F5B42]">
                      El total coincide con lo esperado ({formatARS(auditResult.appParsedTotal)}), aunque se detectaron {auditResult.flaggedComprobantes.length} comprobante(s) con observaciones internas (por ejemplo, diferencia entre Recibido y Total en un pago).
                    </p>
                  ) : (
                    <p className="mt-1.5 text-sm text-[#2F5B42]">
                      Todos los comprobantes, pagos y cabeceras del archivo coinciden sin diferencias.
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyDiagnosis}
                className="inline-flex items-center gap-2 rounded-xs border border-[#18231C]/20 bg-white px-3.5 py-2 text-xs font-black uppercase tracking-wider text-[#18231C] hover:bg-[#18231C] hover:text-white transition-colors"
              >
                {copiedReport ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copiado
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="h-3.5 w-3.5" />
                    Copiar diagnóstico
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 4 KPIs Resumen */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xs border border-[#DCD4C9] bg-white p-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#6B645B]">
                {auditResult.expectedTotal !== null
                  ? 'Total Esperado (Ingresado)'
                  : 'Referencia (Cabeceras)'}
              </p>
              <p className="mt-1.5 text-2xl font-black text-[#18231C]">
                {formatARS(
                  auditResult.expectedTotal !== null
                    ? auditResult.expectedTotal
                    : auditResult.headerNetoGrandTotal
                )}
              </p>
              <p className="mt-1 text-[11px] text-[#6B645B]">
                {auditResult.expectedTotal !== null
                  ? 'Monto ingresado manualmente'
                  : 'Cargá el total arriba para comparar'}
              </p>
            </div>

            <div className="rounded-xs border border-[#DCD4C9] bg-white p-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#6B645B]">
                Total Leído por la App
              </p>
              <p className="mt-1.5 text-2xl font-black text-[#18231C]">
                {formatARS(auditResult.appParsedTotal)}
              </p>
              <p className="mt-1 text-[11px] text-[#5A544C] truncate" title={paymentBreakdownSummary}>
                {paymentBreakdownSummary}
              </p>
            </div>

            <div className="rounded-xs border border-[#DCD4C9] bg-white p-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#6B645B]">
                Cabeceras / Pie Dragonfish
              </p>
              <p className="mt-1.5 text-2xl font-black text-[#18231C]">
                {formatARS(auditResult.footerNeto ?? auditResult.headerNetoGrandTotal)}
              </p>
              <p className="mt-1 text-[11px] text-[#6B645B]">
                Bruto {formatARS(auditResult.headerBrutoGrandTotal)}
                {auditResult.headerDtosGrandTotal !== 0
                  ? ` · Dtos. ${formatARS(auditResult.headerDtosGrandTotal)}`
                  : ''}
              </p>
            </div>

            <div
              className={`rounded-xs border p-4 ${
                auditResult.isBalanced
                  ? 'border-[#C6DFCF] bg-[#EFF7F2]'
                  : 'border-[#EBC6BA] bg-[#FDF3EF]'
              }`}
            >
              <p className="text-[11px] font-black uppercase tracking-wider text-[#6B645B]">
                Diferencia Exacta
              </p>
              <p
                className={`mt-1.5 text-2xl font-black ${
                  auditResult.isBalanced ? 'text-[#2F5B42]' : 'text-[#B9522F]'
                }`}
              >
                {formatARS(auditResult.difference)}
              </p>
              <p className="mt-1 text-[11px] text-[#5A544C]">
                {auditResult.flaggedComprobantes.length === 0
                  ? 'Sin comprobantes con alertas'
                  : `${auditResult.flaggedComprobantes.length} comprobante(s) con alerta`}
              </p>
            </div>
          </div>

          {/* Tarjetas Spotlight para Comprobantes con Diferencia / Causa Exacta */}
          {auditResult.flaggedComprobantes.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                Comprobantes con diferencia o error detectado ({auditResult.flaggedComprobantes.length})
              </h3>
              <div className="grid grid-cols-1 gap-3">
                {auditResult.flaggedComprobantes.map((comp) => (
                  <div
                    key={comp.comprobante}
                    className={`rounded-xs border bg-white p-4 ${
                      comp.isExactCulprit
                        ? 'border-[#B9522F] ring-1 ring-[#B9522F]/20'
                        : 'border-[#DCD4C9]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE2] pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {comp.isExactCulprit && (
                            <span className="rounded-xs bg-[#B9522F] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                              Causa exacta
                            </span>
                          )}
                          <span className="font-mono text-sm font-black text-[#18231C]">
                            {comp.comprobante}
                          </span>
                          <span className="text-xs font-bold text-[#3F3A34]">
                            {comp.cliente}
                          </span>
                          {comp.hora && (
                            <span className="text-xs text-[#6B645B]">· {comp.hora}</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#6B645B]">
                          Vendedor: <strong className="text-[#18231C]">{comp.vendedor}</strong>
                          {comp.senaReferences.length > 0 && (
                            <>
                              {' '}
                              · Seña aplicada:{' '}
                              <strong className="text-[#18231C]">
                                {comp.senaReferences
                                  .map((s) => `${s.comprobanteRef} (${formatARS(s.amount)})`)
                                  .join(', ')}
                              </strong>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-right">
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#6B645B]">
                            Cabecera Neta
                          </span>
                          <span className="text-sm font-black text-[#18231C]">
                            {formatARS(comp.headerNeto)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#6B645B]">
                            Pago Recibido
                          </span>
                          <span className="text-sm font-black text-[#18231C]">
                            {formatARS(comp.paymentsRecibidoSum)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#6B645B]">
                            Total App
                          </span>
                          <span className="text-sm font-black text-[#18231C]">
                            {formatARS(comp.appParsedTotal)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#B9522F]">
                            Diferencia
                          </span>
                          <span className="text-sm font-black text-[#B9522F]">
                            {formatARS(comp.deltaHeaderVsApp)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Detalle de pagos e incidencias */}
                    <div className="mt-3 space-y-2">
                      {comp.issues
                        .filter((iss) => iss.severity !== 'info')
                        .map((iss, idx) => {
                          const ruleKey = `${comp.comprobante}-${idx}`;
                          const unrecPay =
                            iss.code === 'unrecognized_payment'
                              ? comp.payments.find((p) => !p.recognized && !p.isVuelto)
                              : null;

                          return (
                            <div
                              key={ruleKey}
                              className={`rounded-xs px-3 py-2.5 text-xs ${
                                iss.severity === 'error'
                                  ? 'bg-[#FDF3EF] text-[#6E2610] border border-[#EBC6BA]'
                                  : 'bg-[#FFF9E6] text-[#6B4E00] border border-[#F2D98D]'
                              }`}
                            >
                              <p className="font-black">{iss.title}</p>
                              <p className="mt-0.5 leading-relaxed">{iss.detail}</p>

                              {unrecPay && (
                                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-black/10 pt-2">
                                  <span className="text-[11px] font-bold text-[#18231C]">
                                    Agregar "{unrecPay.description}" a reglas Dragonfish:
                                  </span>
                                  <select
                                    aria-label={`Medio de pago para ${unrecPay.description}`}
                                    value={selectedRuleBucket[ruleKey] || 'mercadoPagoTokens'}
                                    onChange={(e) =>
                                      setSelectedRuleBucket((prev) => ({
                                        ...prev,
                                        [ruleKey]: e.target.value as PaymentBucketKey,
                                      }))
                                    }
                                    className="rounded-xs border border-[#CFC7BA] bg-white px-2 py-1 text-xs font-bold text-[#18231C]"
                                  >
                                    {PAYMENT_BUCKET_LABELS.map((b) => (
                                      <option key={b.key} value={b.key}>
                                        {b.label}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={savingRuleKey === ruleKey}
                                    onClick={() =>
                                      handleAddUnrecognizedRule(unrecPay.description, ruleKey)
                                    }
                                    className="inline-flex items-center gap-1 rounded-xs bg-[#18231C] px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-white hover:bg-[#2A3D31] disabled:opacity-50"
                                  >
                                    <Plus className="h-3 w-3" />
                                    {savingRuleKey === ruleKey ? 'Guardando...' : 'Guardar regla'}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tabla Completa Comprobante por Comprobante */}
          <div className="rounded-xs border border-[#DCD4C9] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD4C9] px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTableFilter('alerts')}
                  className={`rounded-xs px-3 py-1.5 text-xs font-black uppercase tracking-wider transition-colors ${
                    tableFilter === 'alerts'
                      ? 'bg-[#18231C] text-white'
                      : 'bg-[#F5F2EC] text-[#5A544C] hover:text-[#18231C]'
                  }`}
                >
                  Solo con alertas ({auditResult.flaggedComprobantes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTableFilter('all')}
                  className={`rounded-xs px-3 py-1.5 text-xs font-black uppercase tracking-wider transition-colors ${
                    tableFilter === 'all'
                      ? 'bg-[#18231C] text-white'
                      : 'bg-[#F5F2EC] text-[#5A544C] hover:text-[#18231C]'
                  }`}
                >
                  Todos los comprobantes ({auditResult.comprobantes.length})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B645B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar comprobante o cliente..."
                  aria-label="Buscar comprobante, cliente o vendedor"
                  className="w-full rounded-xs border border-[#CFC7BA] bg-[#FAF8F4] py-1.5 pl-8 pr-3 text-xs text-[#18231C] focus:border-[#18231C] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCD4C9] bg-[#F5F2EC] text-[10px] font-black uppercase tracking-wider text-[#5A544C]">
                    <th className="px-3 py-2.5">Comprobante</th>
                    <th className="px-3 py-2.5">Hora</th>
                    <th className="px-3 py-2.5">Cliente</th>
                    <th className="px-3 py-2.5">Vendedor</th>
                    <th className="px-3 py-2.5 text-right">Cabecera Neta</th>
                    <th className="px-3 py-2.5 text-right">Recibido</th>
                    <th className="px-3 py-2.5 text-right">Total App</th>
                    <th className="px-3 py-2.5 text-right">Diferencia</th>
                    <th className="px-3 py-2.5">Diagnóstico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE2]">
                  {filteredTableRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-xs text-[#6B645B]">
                        {tableFilter === 'alerts'
                          ? 'No hay comprobantes con alertas en este cierre.'
                          : 'No se encontraron comprobantes con ese filtro.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTableRows.map((c) => {
                      const mainIssue =
                        c.issues.find((i) => i.severity === 'error') ||
                        c.issues.find((i) => i.severity === 'warning') ||
                        c.issues[0];
                      return (
                        <tr
                          key={c.comprobante}
                          className={
                            c.isExactCulprit
                              ? 'bg-[#FDF3EF]'
                              : c.hasError
                              ? 'bg-[#FFF9F5]'
                              : 'hover:bg-[#FAF8F4]'
                          }
                        >
                          <td className="px-3 py-2.5 font-mono font-bold text-[#18231C] whitespace-nowrap">
                            {c.comprobante}
                          </td>
                          <td className="px-3 py-2.5 text-[#5A544C] whitespace-nowrap">
                            {c.hora || '-'}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-[#18231C]">
                            {c.cliente}
                          </td>
                          <td className="px-3 py-2.5 text-[#5A544C]">{c.vendedor}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-[#18231C] whitespace-nowrap">
                            {formatARS(c.headerNeto)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[#5A544C] whitespace-nowrap">
                            {formatARS(c.paymentsRecibidoSum)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-[#18231C] whitespace-nowrap">
                            {formatARS(c.appParsedTotal)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-black whitespace-nowrap ${
                              Math.abs(c.deltaHeaderVsApp) >= 1
                                ? 'text-[#B9522F]'
                                : 'text-[#2F5B42]'
                            }`}
                          >
                            {formatARS(c.deltaHeaderVsApp)}
                          </td>
                          <td className="px-3 py-2.5 text-[#3F3A34]">
                            {mainIssue ? (
                              <span className="inline-flex items-center gap-1.5">
                                {mainIssue.severity === 'error' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B9522F]" />
                                ) : mainIssue.severity === 'warning' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B78103]" />
                                ) : (
                                  <Info className="h-3.5 w-3.5 shrink-0 text-[#6B645B]" />
                                )}
                                <span>{mainIssue.title}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#2F5B42] font-semibold">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                OK
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
