import React from 'react';
import { Printer } from 'lucide-react';
import { RRHHPayrollRow } from '../../types';
import { computePayrollRowTotals } from '../../utils/rrhhPayrollEngine';

interface RRHHPayrollReceiptProps {
  row: RRHHPayrollRow;
  companyName: string;
  periodLabel: string;
  onPrintSingle?: () => void;
  index?: number;
}

const formatArMoney = (value: number): string =>
  (Number(value) || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const escapeHtml = (raw: string): string =>
  String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function buildSingleReceiptPrintHtml(
  row: RRHHPayrollRow,
  companyName: string,
  periodLabel: string
): string {
  const totals = computePayrollRowTotals(row);
  const empresa = escapeHtml(companyName.trim() || '[RAZÓN SOCIAL]');
  const periodo = escapeHtml(periodLabel.trim() || '.................');
  const nombre = escapeHtml(row.fullName.trim() || '........................................');
  const basico = formatArMoney(row.basico);
  const bono = formatArMoney(row.bono);
  const hsExtras = formatArMoney(row.horasExtras);
  const totalAdicionales = formatArMoney(totals.totalAdicionales);
  const compras = formatArMoney(row.compras);
  const adelantos = formatArMoney(row.adelantos);
  const transferencias = formatArMoney(row.transferencias);
  const totalDescuentos = formatArMoney(totals.totalDescuentos);
  const totalNeto = formatArMoney(totals.netoACobrar);
  const letras = escapeHtml(totals.totalEnLetras);

  return `
    <div class="receipt-wrapper">
      <div class="receipt-container">
        <!-- LADO IZQUIERDO (30%) - ORIGINAL -->
        <div class="col-original">
          <div>
            <div class="orig-header">
              <h3 class="orig-empresa">${empresa}</h3>
              <h2 class="orig-title">Recibo de Sueldo</h2>
              <p class="orig-tag">Original</p>
            </div>

            <div class="orig-body">
              <p class="orig-field">
                <span class="data-label">Empleado:</span><br>
                <span class="data-value full-w">${nombre}</span>
              </p>
              <p class="orig-field">
                <span class="data-label">Período:</span>
                <span class="data-value">${periodo}</span>
              </p>
              <div class="currency-row">
                <span class="data-label">Básico:</span>
                <span class="italic-val">$ ${basico}</span>
              </div>

              <div class="orig-section">
                <div class="orig-section-head">
                  <span>Adicionales:</span>
                  <span class="orig-subtotal">$ ${totalAdicionales}</span>
                </div>
                <div class="currency-row orig-subrow">
                  <span class="orig-sublabel">Bono:</span>
                  <span class="orig-subval">$ ${bono}</span>
                </div>
                <div class="currency-row orig-subrow">
                  <span class="orig-sublabel">Hs. Extras:</span>
                  <span class="orig-subval">$ ${hsExtras}</span>
                </div>
              </div>

              <div class="orig-section">
                <div class="orig-section-head">
                  <span>Descuentos:</span>
                  <span class="orig-subtotal">$ ${totalDescuentos}</span>
                </div>
                <div class="currency-row orig-subrow">
                  <span class="orig-sublabel">Compras:</span>
                  <span class="orig-subval">$ ${compras}</span>
                </div>
                <div class="currency-row orig-subrow">
                  <span class="orig-sublabel">Adelantos:</span>
                  <span class="orig-subval">$ ${adelantos}</span>
                </div>
                <div class="currency-row orig-subrow">
                  <span class="orig-sublabel">Transf.:</span>
                  <span class="orig-subval">$ ${transferencias}</span>
                </div>
              </div>

              <div class="orig-total-box">
                <p class="orig-total-line">Total: <span class="italic-val">$ ${totalNeto}</span></p>
                <p class="orig-letras">Son: <span class="italic-val">${letras}</span></p>
              </div>
            </div>
          </div>

          <div class="orig-signatures">
            <div class="sig-block">
              <div class="signature-line"></div>
              <p class="sig-label-sm">Firma Empleador</p>
            </div>
            <div class="sig-block">
              <div class="signature-line"></div>
              <p class="sig-label-sm">Firma Empleado</p>
            </div>
          </div>
        </div>

        <!-- DIVISOR -->
        <div class="dotted-divider"></div>

        <!-- LADO DERECHO (70%) - DUPLICADO -->
        <div class="col-duplicado">
          <div>
            <div class="dup-header">
              <div>
                <h3 class="dup-empresa">${empresa}</h3>
                <h2 class="dup-title">Recibo de Sueldo</h2>
              </div>
              <span class="dup-tag">Duplicado</span>
            </div>

            <div class="dup-body">
              <div class="dup-row-inline">
                <span class="dup-label-lg">Nombre y Apellido:</span>
                <span class="dup-line-val uppercase-val">${nombre}</span>
              </div>

              <div class="dup-grid-2">
                <div class="dup-row-inline">
                  <span class="dup-label-md">Período:</span>
                  <span class="dup-line-val">${periodo}</span>
                </div>
                <div class="dup-row-inline">
                  <span class="dup-label-md">Básico:</span>
                  <span class="dup-line-val">$ ${basico}</span>
                </div>
              </div>

              <div>
                <div class="dup-section-head">
                  <span class="dup-section-title">Adicionales</span>
                  <span class="dup-section-subtotal">$ ${totalAdicionales}</span>
                </div>
                <div class="dup-grid-2 dup-indent">
                  <div class="dup-row-inline">
                    <span class="dup-sublabel-sm">Bono:</span>
                    <span class="dup-subline-val">$ ${bono}</span>
                  </div>
                  <div class="dup-row-inline">
                    <span class="dup-sublabel-md">Hs. Extras:</span>
                    <span class="dup-subline-val">$ ${hsExtras}</span>
                  </div>
                </div>
              </div>

              <div>
                <div class="dup-section-head">
                  <span class="dup-section-title">Descuentos</span>
                  <span class="dup-section-subtotal">$ ${totalDescuentos}</span>
                </div>
                <div class="dup-grid-2 dup-indent dup-gap-y">
                  <div class="dup-row-inline">
                    <span class="dup-sublabel-sm">Compras:</span>
                    <span class="dup-subline-val">$ ${compras}</span>
                  </div>
                  <div class="dup-row-inline">
                    <span class="dup-sublabel-md">Adelantos:</span>
                    <span class="dup-subline-val">$ ${adelantos}</span>
                  </div>
                  <div class="dup-row-inline">
                    <span class="dup-sublabel-sm">Transf.:</span>
                    <span class="dup-subline-val">$ ${transferencias}</span>
                  </div>
                </div>
              </div>

              <div class="dup-total-card">
                <div class="dup-total-row">
                  <span class="dup-total-label">Total Neto a Cobrar:</span>
                  <span class="dup-total-amount">$ ${totalNeto}</span>
                </div>
                <p class="dup-letras">Son: <span class="uppercase-val">${letras}</span></p>
              </div>
            </div>
          </div>

          <div class="dup-signatures">
            <div class="sig-block-lg">
              <div class="signature-line"></div>
              <p class="sig-label-lg">Firma Empleador</p>
            </div>
            <div class="sig-block-lg">
              <div class="signature-line"></div>
              <p class="sig-label-lg">Firma Empleado</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Imprime uno o todos los recibos en formato apaisado (landscape) exacto
 * mediante un iframe oculto aislado, evitando popup blockers y sin filtrar chrome de la app.
 */
export function printPayrollReceipts(
  rows: RRHHPayrollRow[],
  companyName: string,
  periodLabel: string
): void {
  if (!rows || rows.length === 0 || typeof document === 'undefined') return;

  const receiptsHtml = rows
    .map((row) => buildSingleReceiptPrintHtml(row, companyName, periodLabel))
    .join('\n');

  const fullDocHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Recibos de Sueldo - ${escapeHtml(periodLabel || 'Liquidación')}</title>
  <link href="https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,700;1,400;1,700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page {
      size: landscape;
      margin: 0.5cm;
    }
    html, body {
      font-family: 'Lora', Georgia, serif;
      background: #ffffff;
      color: #111827;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt-wrapper {
      page-break-after: always;
      break-after: page;
      padding: 0;
      margin: 0;
    }
    .receipt-wrapper:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .receipt-container {
      background-color: #f9fafb !important;
      border: 1px solid #d1d5db;
      width: 100%;
      max-width: 1120px;
      min-height: 580px;
      margin: 0 auto;
      display: flex;
      overflow: hidden;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .col-original {
      width: 30%;
      padding: 24px;
      font-size: 0.7rem;
      line-height: 1.4;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border-right: 1px solid #e5e7eb;
    }
    .orig-header {
      text-align: center;
      margin-bottom: 16px;
    }
    .orig-empresa {
      font-weight: 700;
      font-size: 0.875rem;
      text-transform: uppercase;
    }
    .orig-title {
      font-size: 1rem;
      font-weight: 700;
      border-bottom: 1px solid #9ca3af;
      padding-bottom: 4px;
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
    }
    .orig-tag {
      font-size: 9px;
      font-style: italic;
      color: #6b7280;
      text-transform: uppercase;
      margin-top: 4px;
      font-weight: 700;
    }
    .orig-body > * + * {
      margin-top: 12px;
    }
    .data-label {
      font-weight: 700;
      color: #374151;
    }
    .data-value {
      font-style: italic;
      border-bottom: 1px solid #e5e7eb;
      display: inline-block;
    }
    .full-w { width: 100%; }
    .italic-val { font-style: italic; }
    .uppercase-val { text-transform: uppercase; }
    .currency-row {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .orig-section {
      margin-top: 8px;
      margin-bottom: 8px;
    }
    .orig-section-head {
      font-weight: 700;
      color: #374151;
      border-bottom: 1px solid #9ca3af;
      display: flex;
      justify-content: space-between;
      margin-bottom: 4px;
      padding-bottom: 4px;
    }
    .orig-subtotal {
      font-weight: 400;
      font-style: italic;
    }
    .orig-subrow {
      padding-left: 12px;
      margin-top: 2px;
    }
    .orig-sublabel {
      font-weight: 700;
      font-size: 10px;
      width: 56px;
      display: inline-block;
    }
    .orig-subval {
      font-style: italic;
      font-size: 11px;
    }
    .orig-total-box {
      padding-top: 8px;
      border-top: 1px solid #d1d5db;
    }
    .orig-total-line {
      font-size: 0.875rem;
      font-weight: 700;
      display: flex;
      gap: 4px;
    }
    .orig-letras {
      font-size: 9px;
      margin-top: 4px;
      line-height: 1.25;
    }
    .orig-signatures {
      margin-bottom: 16px;
    }
    .orig-signatures .sig-block + .sig-block {
      margin-top: 40px;
    }
    .sig-block {
      text-align: center;
      padding: 0 16px;
    }
    .signature-line {
      border-top: 1px solid #000000;
      width: 100%;
      margin-top: 2rem;
    }
    .sig-label-sm {
      text-transform: uppercase;
      font-weight: 700;
      font-size: 9px;
      margin-top: 4px;
    }
    .dotted-divider {
      border-left: 1px dashed #9ca3af;
    }
    .col-duplicado {
      width: 70%;
      padding: 36px 40px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .dup-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #1f2937;
      padding-bottom: 8px;
      margin-bottom: 28px;
    }
    .dup-empresa {
      font-weight: 700;
      font-size: 1.25rem;
      text-transform: uppercase;
      letter-spacing: -0.025em;
    }
    .dup-title {
      font-size: 1.875rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      line-height: 1.15;
    }
    .dup-tag {
      font-size: 0.875rem;
      font-weight: 700;
      font-style: italic;
      color: #9ca3af;
      text-transform: uppercase;
    }
    .dup-body {
      display: grid;
      grid-template-columns: 1fr;
      row-gap: 20px;
      font-size: 1.15rem;
    }
    .dup-row-inline {
      display: flex;
      align-items: flex-end;
    }
    .dup-label-lg {
      font-weight: 700;
      color: #374151;
      width: 240px;
      text-transform: uppercase;
      font-size: 0.85rem;
      letter-spacing: 0.05em;
      flex-shrink: 0;
    }
    .dup-label-md {
      font-weight: 700;
      color: #374151;
      width: 112px;
      text-transform: uppercase;
      font-size: 0.85rem;
      letter-spacing: 0.05em;
      flex-shrink: 0;
    }
    .dup-line-val {
      font-style: italic;
      flex: 1;
      border-bottom: 1px solid #9ca3af;
      margin-left: 8px;
    }
    .dup-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      column-gap: 36px;
    }
    .dup-gap-y { row-gap: 14px; }
    .dup-indent { padding-left: 24px; }
    .dup-section-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 1px solid #1f2937;
      margin-bottom: 10px;
      padding-bottom: 4px;
    }
    .dup-section-title {
      font-weight: 700;
      color: #1f2937;
      text-transform: uppercase;
      font-size: 0.85rem;
      letter-spacing: 0.05em;
    }
    .dup-section-subtotal {
      font-size: 1rem;
      font-weight: 700;
      font-style: italic;
      color: #1f2937;
    }
    .dup-sublabel-sm {
      font-weight: 700;
      color: #4b5563;
      width: 92px;
      font-size: 0.875rem;
      flex-shrink: 0;
    }
    .dup-sublabel-md {
      font-weight: 700;
      color: #4b5563;
      width: 116px;
      font-size: 0.875rem;
      flex-shrink: 0;
    }
    .dup-subline-val {
      font-style: italic;
      flex: 1;
      border-bottom: 1px solid #d1d5db;
      margin-left: 8px;
    }
    .dup-total-card {
      margin-top: 12px;
      padding: 20px 24px;
      border: 1px solid #d1d5db;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.65);
    }
    .dup-total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .dup-total-label {
      font-weight: 700;
      font-size: 1.4rem;
      text-transform: uppercase;
      letter-spacing: -0.02em;
    }
    .dup-total-amount {
      font-size: 1.75rem;
      font-weight: 700;
      border-bottom: 2px solid #000000;
    }
    .dup-letras {
      font-size: 0.95rem;
      font-style: italic;
      color: #374151;
      margin-top: 12px;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 4px;
    }
    .dup-signatures {
      display: flex;
      justify-content: space-between;
      gap: 88px;
      padding: 0 16px;
      margin-bottom: 8px;
    }
    .sig-block-lg {
      flex: 1;
      text-align: center;
    }
    .sig-label-lg {
      text-transform: uppercase;
      font-weight: 700;
      font-size: 0.75rem;
      margin-top: 8px;
      letter-spacing: 0.1em;
    }
  </style>
</head>
<body>
  ${receiptsHtml}
</body>
</html>`;

  const existing = document.getElementById('pampero-payroll-print-iframe');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'pampero-payroll-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow?.document;
  if (!iframeDoc) {
    iframe.remove();
    return;
  }

  iframeDoc.open();
  iframeDoc.write(fullDocHtml);
  iframeDoc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        iframe.remove();
      }, 2000);
    }
  };

  if (iframe.contentWindow?.document.fonts?.ready) {
    iframe.contentWindow.document.fonts.ready.then(() => {
      window.setTimeout(triggerPrint, 180);
    });
  } else {
    window.setTimeout(triggerPrint, 450);
  }
}

export const RRHHPayrollReceipt: React.FC<RRHHPayrollReceiptProps> = ({
  row,
  companyName,
  periodLabel,
  onPrintSingle,
  index,
}) => {
  const totals = computePayrollRowTotals(row);
  const empresaDisplay = companyName.trim() || '[RAZÓN SOCIAL]';
  const periodoDisplay = periodLabel.trim() || '.................';
  const nombreDisplay = row.fullName.trim() || '........................................';

  return (
    <div className="space-y-2">
      {onPrintSingle && (
        <div className="flex items-center justify-between max-w-[1120px] mx-auto px-1">
          <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">
            Recibo {typeof index === 'number' ? `#${index + 1} · ` : ''}
            <span className="text-stone-800">{row.fullName.trim() || 'Sin nombre'}</span>
          </span>
          <button
            type="button"
            onClick={onPrintSingle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-900 hover:bg-black text-white rounded-lg text-[11px] font-bold transition-colors shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir este recibo
          </button>
        </div>
      )}

      <div className="overflow-x-auto pb-2">
        <div className="font-['Lora',Georgia,serif] bg-[#f9fafb] text-gray-900 border border-gray-300 shadow-lg mx-auto flex overflow-hidden min-h-[580px] min-w-[960px] w-full max-w-[1120px]">
          {/* LADO IZQUIERDO (30%) - ORIGINAL */}
          <div className="w-[30%] p-6 text-[0.7rem] leading-[1.4] flex flex-col justify-between border-r border-gray-200">
            <div>
              <div className="text-center mb-4">
                <h3 className="font-bold text-sm uppercase">{empresaDisplay}</h3>
                <h2 className="text-base font-bold border-b border-gray-400 pb-1 mt-1 uppercase tracking-widest">
                  Recibo de Sueldo
                </h2>
                <p className="text-[9px] italic text-gray-500 uppercase mt-1 font-bold">Original</p>
              </div>

              <div className="space-y-3">
                <p>
                  <span className="font-bold text-gray-700">Empleado:</span>
                  <br />
                  <span className="italic border-b border-gray-200 inline-block w-full">
                    {nombreDisplay}
                  </span>
                </p>
                <p>
                  <span className="font-bold text-gray-700">Período:</span>{' '}
                  <span className="italic border-b border-gray-200 inline-block">
                    {periodoDisplay}
                  </span>
                </p>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-gray-700">Básico:</span>
                  <span className="italic">$ {formatArMoney(row.basico)}</span>
                </div>

                <div className="mt-2">
                  <div className="font-bold text-gray-700 border-b border-gray-400 flex justify-between mb-1 pb-1">
                    <span>Adicionales:</span>
                    <span className="font-normal italic">
                      $ {formatArMoney(totals.totalAdicionales)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 pl-3">
                    <span className="font-bold text-[10px] w-14">Bono:</span>
                    <span className="italic text-[11px]">$ {formatArMoney(row.bono)}</span>
                  </div>
                  <div className="flex items-center gap-1 pl-3">
                    <span className="font-bold text-[10px] w-14">Hs. Extras:</span>
                    <span className="italic text-[11px]">$ {formatArMoney(row.horasExtras)}</span>
                  </div>
                </div>

                <div className="mt-2 mb-2">
                  <div className="font-bold text-gray-700 border-b border-gray-400 flex justify-between mb-1 pb-1">
                    <span>Descuentos:</span>
                    <span className="font-normal italic">
                      $ {formatArMoney(totals.totalDescuentos)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 pl-3">
                    <span className="font-bold text-[10px] w-14">Compras:</span>
                    <span className="italic text-[11px]">$ {formatArMoney(row.compras)}</span>
                  </div>
                  <div className="flex items-center gap-1 pl-3">
                    <span className="font-bold text-[10px] w-14">Adelantos:</span>
                    <span className="italic text-[11px]">$ {formatArMoney(row.adelantos)}</span>
                  </div>
                  <div className="flex items-center gap-1 pl-3">
                    <span className="font-bold text-[10px] w-14">Transf.:</span>
                    <span className="italic text-[11px]">
                      $ {formatArMoney(row.transferencias)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-gray-300">
                  <p className="text-sm font-bold flex gap-1">
                    Total:{' '}
                    <span>
                      $ <span className="italic">{formatArMoney(totals.netoACobrar)}</span>
                    </span>
                  </p>
                  <p className="text-[9px] mt-1 leading-tight">
                    Son: <span className="italic">{totals.totalEnLetras}</span>
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-12 mb-6">
              <div className="text-center px-4">
                <div className="border-t border-black w-full mt-8" />
                <p className="uppercase font-bold text-[9px] mt-1">Firma Empleador</p>
              </div>
              <div className="text-center px-4">
                <div className="border-t border-black w-full mt-8" />
                <p className="uppercase font-bold text-[9px] mt-1">Firma Empleado</p>
              </div>
            </div>
          </div>

          {/* DIVISOR PUNTEADO */}
          <div className="border-l border-dashed border-gray-400" />

          {/* LADO DERECHO (70%) - DUPLICADO */}
          <div className="w-[70%] p-10 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start border-b-2 border-gray-800 pb-2 mb-8">
                <div>
                  <h3 className="font-bold text-xl uppercase tracking-tight">{empresaDisplay}</h3>
                  <h2 className="text-3xl font-bold uppercase tracking-widest">Recibo de Sueldo</h2>
                </div>
                <span className="text-sm font-bold italic text-gray-400 uppercase">Duplicado</span>
              </div>

              <div className="grid grid-cols-1 gap-y-6 text-xl">
                <div className="flex items-end">
                  <span className="font-bold text-gray-700 w-64 uppercase text-sm tracking-wider">
                    Nombre y Apellido:
                  </span>
                  <span className="italic uppercase flex-1 border-b border-gray-400 ml-2">
                    {nombreDisplay}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-10">
                  <div className="flex items-end">
                    <span className="font-bold text-gray-700 w-32 uppercase text-sm tracking-wider">
                      Período:
                    </span>
                    <span className="italic flex-1 border-b border-gray-400 ml-2">
                      {periodoDisplay}
                    </span>
                  </div>
                  <div className="flex items-end">
                    <span className="font-bold text-gray-700 w-32 uppercase text-sm tracking-wider">
                      Básico:
                    </span>
                    <span className="flex-1 border-b border-gray-400 ml-2 italic">
                      $ {formatArMoney(row.basico)}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-end border-b border-gray-800 mb-3 pb-1">
                    <span className="font-bold text-gray-800 uppercase text-sm tracking-wider">
                      Adicionales
                    </span>
                    <span className="text-base font-bold italic text-gray-800">
                      $ {formatArMoney(totals.totalAdicionales)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-10 pl-6">
                    <div className="flex items-end">
                      <span className="font-bold text-gray-600 w-24 text-sm">Bono:</span>
                      <span className="flex-1 border-b border-gray-300 ml-2 italic">
                        $ {formatArMoney(row.bono)}
                      </span>
                    </div>
                    <div className="flex items-end">
                      <span className="font-bold text-gray-600 w-32 text-sm">Hs. Extras:</span>
                      <span className="flex-1 border-b border-gray-300 ml-2 italic">
                        $ {formatArMoney(row.horasExtras)}
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-end border-b border-gray-800 mb-3 pb-1">
                    <span className="font-bold text-gray-800 uppercase text-sm tracking-wider">
                      Descuentos
                    </span>
                    <span className="text-base font-bold italic text-gray-800">
                      $ {formatArMoney(totals.totalDescuentos)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-y-4 gap-x-10 pl-6">
                    <div className="flex items-end">
                      <span className="font-bold text-gray-600 w-24 text-sm">Compras:</span>
                      <span className="flex-1 border-b border-gray-300 ml-2 italic">
                        $ {formatArMoney(row.compras)}
                      </span>
                    </div>
                    <div className="flex items-end">
                      <span className="font-bold text-gray-600 w-32 text-sm">Adelantos:</span>
                      <span className="flex-1 border-b border-gray-300 ml-2 italic">
                        $ {formatArMoney(row.adelantos)}
                      </span>
                    </div>
                    <div className="flex items-end">
                      <span className="font-bold text-gray-600 w-24 text-sm">Transf.:</span>
                      <span className="flex-1 border-b border-gray-300 ml-2 italic">
                        $ {formatArMoney(row.transferencias)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 p-6 border border-gray-300 rounded shadow-sm bg-white/50">
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-bold text-2xl uppercase tracking-tighter">
                      Total Neto a Cobrar:
                    </span>
                    <span className="text-3xl font-bold border-b-2 border-black">
                      $ {formatArMoney(totals.netoACobrar)}
                    </span>
                  </div>
                  <p className="text-base italic text-gray-700 mt-4 border-b border-gray-200 pb-1">
                    Son: <span className="uppercase">{totals.totalEnLetras}</span>
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-between gap-24 px-4 mb-4">
              <div className="flex-1 text-center">
                <div className="border-t border-black w-full mt-8" />
                <p className="uppercase font-bold text-xs mt-2 tracking-widest">Firma Empleador</p>
              </div>
              <div className="flex-1 text-center">
                <div className="border-t border-black w-full mt-8" />
                <p className="uppercase font-bold text-xs mt-2 tracking-widest">Firma Empleado</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
