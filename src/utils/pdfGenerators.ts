import { jsPDF } from 'jspdf';
import { PriceQuoteRecord } from '../types';
import {
  DEFAULT_QUOTE_CONDITIONS,
  EXCEL_QUOTE_SIZE_ROWS,
  mapQuoteLineSizesTo17Cols,
} from './pricingEngine';

const fmtMoney = (n: number): string => {
  const rounded = Math.round(Number(n) || 0);
  return `$ ${rounded.toLocaleString('es-AR')}`;
};

/**
 * Genera el PDF vectorial A4 Apaisado (Landscape) idéntico a la planilla Excel de
 * Presupuesto Pampero Gran Mendoza, listo para adjuntar directo en la ficha de CRM o descargar.
 */
export function generateQuoteExcelPdfDataUrl(quote: PriceQuoteRecord): string {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  // A4 landscape: 297 x 210 mm
  const pageW = 297;
  const pageH = 210;
  const m = 6; // outer margin
  const outerW = pageW - m * 2; // 285mm
  const outerH = pageH - m * 2; // 198mm

  const barW = 8.5; // thick charcoal vertical strip on right edge
  const contentX = m + 3;
  const contentRight = m + outerW - barW - 2.5;
  const contentW = contentRight - contentX; // ~271mm

  // Outer frame
  doc.setDrawColor(120, 120, 120);
  doc.setLineWidth(0.35);
  doc.rect(m, m, outerW, outerH);

  // Right vertical charcoal bar (#333333)
  doc.setFillColor(51, 51, 51);
  doc.rect(m + outerW - barW - 1, m + 1.5, barW, outerH - 3, 'F');

  // === TOP HEADER (y = 8.5 to 26.5) ===
  const topY = m + 2.5;

  // Left: Company Details
  doc.setTextColor(17, 17, 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('PAMPERO GRAN MENDOZA', contentX + 1, topY + 3.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text('San Martín 477, Ciudad - Patricios 384, Lujan de Cuyo.', contentX + 1, topY + 7.5);
  doc.text('0261-4933530 / 2615276713', contentX + 1, topY + 11.2);
  doc.text('ventas@pamperomaipu.com.ar', contentX + 1, topY + 14.9);

  // Center: Yellow Pampero Gran Mendoza Emblem Box (#FFD200)
  const logoBoxW = 46;
  const logoBoxH = 16.5;
  const logoBoxX = contentX + (contentW - logoBoxW) / 2 - 4;
  doc.setFillColor(255, 210, 0);
  doc.rect(logoBoxX, topY, logoBoxW, logoBoxH, 'F');

  // Emblem circle + stylized P
  const cx = logoBoxX + 7.5;
  const cy = topY + 7.2;
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(1.2);
  doc.circle(cx, cy, 4.3, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(17, 17, 17);
  doc.text('P', cx - 2.1, cy + 2.5);

  // Pampero wordmark
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Pampero', logoBoxX + 14, topY + 8.8);

  // GRAN | MENDOZA badges
  doc.setFillColor(17, 17, 17);
  doc.rect(logoBoxX + 14, topY + 10.6, 10.5, 3.6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(5.5);
  doc.text('GRAN', logoBoxX + 19.25, topY + 13.1, { align: 'center' });

  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.4);
  doc.rect(logoBoxX + 24.5, topY + 10.6, 16.5, 3.6, 'S');
  doc.setTextColor(17, 17, 17);
  doc.text('MENDOZA', logoBoxX + 32.75, topY + 13.1, { align: 'center' });

  // Right: 4-row Meta Table
  const metaW = 72;
  const metaLabelW = 26;
  const metaValW = metaW - metaLabelW;
  const metaX = contentRight - metaW;
  const metaRowH = 4.1;
  const metaRows: Array<[string, string]> = [
    ['PRESUPUESTO N°', quote.quoteNumber || ''],
    ['FECHA:', quote.dateIso ? quote.dateIso.split('-').reverse().join('/') : ''],
    ['HECHO POR:', (quote.createdBySeller || '').toUpperCase()],
    ['VIGENCIA:', quote.validityText || '15 DÍAS'],
  ];

  metaRows.forEach(([lbl, val], idx) => {
    const ry = topY + idx * metaRowH;
    doc.setFillColor(26, 26, 26);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.2);
    doc.rect(metaX, ry, metaLabelW, metaRowH, 'FD');

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(190, 190, 190);
    doc.rect(metaX + metaLabelW, ry, metaValW, metaRowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, metaX + metaLabelW / 2, ry + 2.85, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(17, 17, 17);
    doc.text(String(val).slice(0, 26), metaX + metaLabelW + 2, ry + 2.85);
  });

  // === CLIENT INFO BOX ===
  const clientY = topY + 18.5;
  const clientH = 17.5;
  doc.setFillColor(248, 249, 251);
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.25);
  doc.rect(contentX, clientY, contentW, clientH, 'FD');

  const leftFields: Array<[string, string]> = [
    ['EMPRESA:', quote.companyName || ''],
    ['DOMICILIO:', quote.companyAddress || ''],
    ['CUIT:', quote.companyCuit || ''],
    ['TELEFONO:', quote.companyPhone || ''],
  ];

  const rightFields: Array<[string, string]> = [
    ['ACTIVIDAD:', quote.companyActivity || ''],
    ['ENCARGADO COMPRAS:', quote.buyerName || ''],
    ['E-MAIL:', quote.companyEmail || ''],
  ];

  leftFields.forEach(([lbl, val], idx) => {
    const fy = clientY + 3.6 + idx * 4.05;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, contentX + 2, fy);

    const lineStartX = contentX + 22;
    const lineEndX = contentX + 150;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(String(val).slice(0, 68), lineStartX + 1, fy - 0.3);
    doc.setDrawColor(185, 195, 210);
    doc.setLineWidth(0.2);
    doc.line(lineStartX, fy + 0.6, lineEndX, fy + 0.6);
  });

  const rightColX = contentX + 160;
  rightFields.forEach(([lbl, val], idx) => {
    const fy = clientY + 3.6 + idx * 4.4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, rightColX, fy);

    const lineStartX = rightColX + 31;
    const lineEndX = contentRight - 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(String(val).slice(0, 44), lineStartX + 1, fy - 0.3);
    doc.setDrawColor(140, 140, 140);
    doc.setLineWidth(0.2);
    doc.line(lineStartX, fy + 0.6, lineEndX, fy + 0.6);
  });

  // === MAIN TABLE (4-row multi-size header + body rows) ===
  const tableTopY = clientY + clientH + 2;
  const colWidths = [
    18, // COD.
    79, // DESCRIPCION
    12, // CANT.
    18, // PRECIO
    14, // LOGO
    20, // TOTAL
  ];
  const leftColsTotalW = colWidths.reduce((a, b) => a + b, 0); // 161mm
  const sizeColsTotalW = contentW - leftColsTotalW; // ~110mm
  const sizeColW = sizeColsTotalW / 17; // ~6.47mm per size column
  const hdrRowH = 3.7;

  // Rows 1, 2, 3 (only over the 17 size columns)
  const sizeX0 = contentX + leftColsTotalW;
  const topSizeRows = [EXCEL_QUOTE_SIZE_ROWS.row1, EXCEL_QUOTE_SIZE_ROWS.row2, EXCEL_QUOTE_SIZE_ROWS.row3];
  topSizeRows.forEach((rowArr, rIdx) => {
    const ry = tableTopY + rIdx * hdrRowH;
    rowArr.forEach((lbl, cIdx) => {
      if (!lbl) return;
      const cxCell = sizeX0 + cIdx * sizeColW;
      doc.setFillColor(51, 51, 51);
      doc.setDrawColor(100, 100, 100);
      doc.setLineWidth(0.15);
      doc.rect(cxCell, ry, sizeColW, hdrRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.7);
      doc.setTextColor(255, 255, 255);
      doc.text(lbl, cxCell + sizeColW / 2, ry + 2.65, { align: 'center' });
    });
  });

  // Row 4 (Full width solid black bar)
  const row4Y = tableTopY + 3 * hdrRowH;
  const leftHeaders = ['COD.', 'DESCRIPCION', 'CANT.', 'PRECIO', 'LOGO', 'TOTAL'];
  let curX = contentX;
  leftHeaders.forEach((lbl, idx) => {
    const w = colWidths[idx];
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(60, 60, 60);
    doc.setLineWidth(0.15);
    doc.rect(curX, row4Y, w, hdrRowH + 0.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, curX + w / 2, row4Y + 2.95, { align: 'center' });
    curX += w;
  });

  EXCEL_QUOTE_SIZE_ROWS.row4.forEach((lbl, cIdx) => {
    const cxCell = sizeX0 + cIdx * sizeColW;
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(60, 60, 60);
    doc.setLineWidth(0.15);
    doc.rect(cxCell, row4Y, sizeColW, hdrRowH + 0.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, cxCell + sizeColW / 2, row4Y + 2.95, { align: 'center' });
  });

  // Body rows (minimum 22 rows, scaled slightly if >22 items to fit cleanly on 1 landscape page)
  const items = quote.items || [];
  const totalBodyRows = Math.max(22, items.length);
  const bodyStartY = row4Y + hdrRowH + 0.5;
  const footerHeightReserved = 38;
  const maxBodyH = m + outerH - footerHeightReserved - bodyStartY - 5.5;
  const rowH = Math.min(4.45, Math.max(3.3, maxBodyH / totalBodyRows));

  for (let r = 0; r < totalBodyRows; r++) {
    const ry = bodyStartY + r * rowH;
    const isAlt = r % 2 === 1;
    const item = items[r];

    // Left 6 columns
    let xPos = contentX;
    for (let c = 0; c < 6; c++) {
      const w = colWidths[c];
      doc.setFillColor(isAlt ? 243 : 255, isAlt ? 243 : 255, isAlt ? 243 : 255);
      doc.setDrawColor(215, 215, 215);
      doc.setLineWidth(0.12);
      doc.rect(xPos, ry, w, rowH, 'FD');
      xPos += w;
    }

    // Right 17 size columns (subtly darker gray matching Excel sheet)
    for (let s = 0; s < 17; s++) {
      const sx = sizeX0 + s * sizeColW;
      doc.setFillColor(isAlt ? 228 : 238, isAlt ? 228 : 238, isAlt ? 228 : 238);
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.12);
      doc.rect(sx, ry, sizeColW, rowH, 'FD');
    }

    if (item) {
      const textY = ry + rowH * 0.72;
      doc.setTextColor(17, 17, 17);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.text(String(item.code || '').slice(0, 12), contentX + 1.2, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.text(String(item.name || '').slice(0, 56), contentX + colWidths[0] + 1.2, textY);

      doc.setFont('helvetica', 'bold');
      doc.text(String(item.quantity || 0), contentX + colWidths[0] + colWidths[1] + colWidths[2] / 2, textY, {
        align: 'center',
      });

      doc.setFont('helvetica', 'normal');
      const pxX = contentX + colWidths[0] + colWidths[1] + colWidths[2];
      doc.text(fmtMoney(item.unitPrice || 0), pxX + colWidths[3] - 1, textY, { align: 'right' });

      const logoX = pxX + colWidths[3];
      doc.text(
        Number(item.logoUnitCost || 0) > 0 ? fmtMoney(item.logoUnitCost) : '-',
        logoX + colWidths[4] - 1,
        textY,
        { align: 'right' }
      );

      const totX = logoX + colWidths[4];
      doc.setFont('helvetica', 'bold');
      doc.text(fmtMoney(item.totalLine || 0), totX + colWidths[5] - 1, textY, { align: 'right' });

      // Place size counts in exact 17 columns
      const mappedSizes = mapQuoteLineSizesTo17Cols(item);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6);
      mappedSizes.forEach((qty, sIdx) => {
        if (qty && qty > 0) {
          const sx = sizeX0 + sIdx * sizeColW;
          doc.text(String(qty), sx + sizeColW / 2, textY, { align: 'center' });
        }
      });
    }
  }

  // === TOTAL UNIDADES BAR ===
  const totUnitsY = bodyStartY + totalBodyRows * rowH;
  const totUnitsH = 4.5;
  doc.setFillColor(242, 242, 242);
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.35);
  doc.rect(contentX, totUnitsY, contentW, totUnitsH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(17, 17, 17);
  doc.text('TOTAL UNIDADES', contentX + colWidths[0] + colWidths[1] / 2, totUnitsY + 3.2, { align: 'center' });
  doc.text(
    String(quote.totalUnits || 0),
    contentX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
    totUnitsY + 3.2,
    { align: 'center' }
  );

  // === FOOTER BAND ===
  const footerY = totUnitsY + totUnitsH + 2.5;
  const footerH = Math.max(29, m + outerH - footerY - 2.5);

  // Left: CONDICIONES box
  const condW = 122;
  doc.setFillColor(244, 244, 244);
  doc.setDrawColor(195, 195, 195);
  doc.setLineWidth(0.25);
  doc.rect(contentX, footerY, condW, footerH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(17, 17, 17);
  doc.text('CONDICIONES:', contentX + 2.2, footerY + 4);

  const condText = (quote.conditionsText || DEFAULT_QUOTE_CONDITIONS).trim();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.9);
  const splitCond = doc.splitTextToSize(condText, condW - 4.4);
  doc.text(splitCond.slice(0, 10), contentX + 2.2, footerY + 7.4, { lineHeightFactor: 1.22 });

  // Center: 5-row Financial Box (SUB-TOTAL, IVA, TOTAL [YELLOW], ADELANTO, SALDO ENTREGA)
  const finX = contentX + condW + 7;
  const finLabelW = 28;
  const finValW = 24;
  const finRowH = 4.6;
  const finRows: Array<{ label: string; value: string; isTotal?: boolean }> = [
    { label: 'SUB-TOTAL', value: fmtMoney(quote.subtotal || 0) },
    {
      label: quote.applyIva ? `IVA (${Math.round((quote.ivaRate ?? 0.21) * 100)}%)` : 'IVA',
      value: quote.applyIva ? fmtMoney(quote.ivaAmount || 0) : '$ 0',
    },
    { label: 'TOTAL', value: fmtMoney(quote.total || 0), isTotal: true },
    { label: 'ADELANTO', value: fmtMoney(quote.advanceAmount || 0) },
    { label: 'SALDO ENTREGA', value: fmtMoney(quote.balanceAmount || 0) },
  ];

  finRows.forEach((row, idx) => {
    const ry = footerY + idx * finRowH;
    if (row.isTotal) {
      doc.setFillColor(255, 210, 0);
      doc.setDrawColor(180, 150, 0);
      doc.setLineWidth(0.25);
      doc.rect(finX, ry, finLabelW, finRowH, 'FD');
      doc.rect(finX + finLabelW, ry, finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(17, 17, 17);
      doc.text(row.label, finX + finLabelW / 2, ry + 3.2, { align: 'center' });
      doc.text(row.value, finX + finLabelW + finValW - 1.5, ry + 3.2, { align: 'right' });
    } else {
      doc.setFillColor(51, 51, 51);
      doc.setDrawColor(235, 235, 235);
      doc.setLineWidth(0.2);
      doc.rect(finX, ry, finLabelW, finRowH, 'FD');

      doc.setFillColor(250, 250, 250);
      doc.setDrawColor(195, 195, 195);
      doc.rect(finX + finLabelW, ry, finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(255, 255, 255);
      doc.text(row.label, finX + finLabelW / 2, ry + 3.2, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(17, 17, 17);
      doc.text(row.value, finX + finLabelW + finValW - 1.5, ry + 3.2, { align: 'right' });
    }
  });

  // Right: Signature Blocks
  const sigStartX = finX + finLabelW + finValW + 7;
  const sigAvailW = contentRight - sigStartX - 2;
  const sigLineW = Math.min(36, (sigAvailW - 6) / 2);
  const sigY = footerY + 18;

  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.35);
  doc.line(sigStartX, sigY, sigStartX + sigLineW, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(17, 17, 17);
  doc.text('FIRMA VENDEDOR', sigStartX + sigLineW / 2, sigY + 3.8, { align: 'center' });

  const sig2X = sigStartX + sigLineW + 6;
  doc.line(sig2X, sigY, sig2X + sigLineW, sigY);
  doc.text('FIRMA CLIENTE', sig2X + sigLineW / 2, sigY + 3.8, { align: 'center' });

  return doc.output('datauristring');
}

export interface SalesInvoicePdfParams {
  comprobante: string;
  dateIso: string;
  local: string;
  vendedor: string;
  razonSocial: string;
  cuit: string;
  tipoEmpresa: string;
  items: Array<{ codigo: string; detalle: string; cantidad: number; precioUnitario: number }>;
  total: number;
  payments: {
    efectivo: number;
    debito: number;
    credito: number;
    mercadoPago: number;
    modo: number;
    cheque: number;
    cuentaCorriente: number;
  };
  observaciones?: string;
}

/**
 * Genera un comprobante PDF limpio de Factura Empresa registrada en Ventas
 * para adjuntar automáticamente en la ficha del CRM cuando no se sube un archivo PDF externo.
 */
export function generateSalesInvoicePdfDataUrl(params: SalesInvoicePdfParams): string {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const m = 14;
  const w = 210 - m * 2;

  // Header bar
  doc.setFillColor(24, 35, 28);
  doc.rect(m, m, w, 24, 'F');
  doc.setFillColor(253, 184, 19);
  doc.rect(m, m + 24, w, 2, 'F');

  doc.setTextColor(253, 184, 19);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('PAMPERO GRAN MENDOZA', m + 6, m + 10);
  doc.setTextColor(235, 240, 236);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('COMPROBANTE DE FACTURACIÓN EMPRESAS — REGISTRO SINCRONIZADO', m + 6, m + 17);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`N° ${params.comprobante || 'S/N'}`, m + w - 6, m + 10, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Fecha: ${params.dateIso.split('-').reverse().join('/')}`, m + w - 6, m + 17, { align: 'right' });

  // Client block
  let y = m + 33;
  doc.setFillColor(247, 245, 240);
  doc.setDrawColor(215, 208, 198);
  doc.rect(m, y, w, 24, 'FD');

  doc.setTextColor(24, 35, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Razón Social: ${params.razonSocial}`, m + 4, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`CUIT: ${params.cuit || '-'}`, m + 4, y + 13);
  doc.text(`Clasificación: ${params.tipoEmpresa || 'Empresa'}`, m + 4, y + 19.5);
  doc.text(`Local: ${params.local}`, m + w - 4, y + 6.5, { align: 'right' });
  doc.text(`Vendedor: ${params.vendedor}`, m + w - 4, y + 13, { align: 'right' });

  // Table header
  y += 31;
  doc.setFillColor(24, 35, 28);
  doc.rect(m, y, w, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('CÓDIGO', m + 3, y + 5.3);
  doc.text('DETALLE', m + 32, y + 5.3);
  doc.text('CANT.', m + 122, y + 5.3, { align: 'right' });
  doc.text('PRECIO UNIT.', m + 150, y + 5.3, { align: 'right' });
  doc.text('SUBTOTAL', m + w - 3, y + 5.3, { align: 'right' });

  y += 8;
  doc.setTextColor(24, 35, 28);
  doc.setFont('helvetica', 'normal');
  params.items.slice(0, 28).forEach((it, idx) => {
    const rowH = 7;
    if (idx % 2 === 1) {
      doc.setFillColor(248, 247, 244);
      doc.rect(m, y, w, rowH, 'F');
    }
    doc.setDrawColor(230, 225, 218);
    doc.line(m, y + rowH, m + w, y + rowH);
    const sub = Math.round((Number(it.cantidad) || 0) * (Number(it.precioUnitario) || 0));
    doc.setFontSize(8);
    doc.text(String(it.codigo || '-').slice(0, 14), m + 3, y + 4.8);
    doc.text(String(it.detalle || '').slice(0, 48), m + 32, y + 4.8);
    doc.text(String(it.cantidad || 0), m + 122, y + 4.8, { align: 'right' });
    doc.text(fmtMoney(it.precioUnitario || 0), m + 150, y + 4.8, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(fmtMoney(sub), m + w - 3, y + 4.8, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += rowH;
  });

  // Payment breakdown & Total
  y += 6;
  const payEntries: Array<[string, number]> = [
    ['Efectivo', params.payments.efectivo],
    ['Débito', params.payments.debito],
    ['Crédito', params.payments.credito],
    ['Mercado Pago', params.payments.mercadoPago],
    ['MODO', params.payments.modo],
    ['Cheque', params.payments.cheque],
    ['Cuenta Corriente (Saldo)', params.payments.cuentaCorriente],
  ].filter(([, amt]) => Number(amt) > 0) as Array<[string, number]>;

  doc.setFillColor(247, 245, 240);
  doc.setDrawColor(215, 208, 198);
  const payBoxH = Math.max(22, payEntries.length * 6 + 10);
  doc.rect(m, y, 95, payBoxH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('MEDIOS DE PAGO DECLARADOS', m + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  payEntries.forEach(([lbl, amt], i) => {
    doc.text(`${lbl}: ${fmtMoney(amt)}`, m + 4, y + 12 + i * 5.5);
  });

  // Total box
  doc.setFillColor(253, 184, 19);
  doc.rect(m + w - 74, y, 74, 16, 'F');
  doc.setTextColor(24, 35, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('TOTAL FACTURADO', m + w - 70, y + 6.5);
  doc.setFontSize(13);
  doc.text(fmtMoney(params.total), m + w - 4, y + 12.5, { align: 'right' });

  if (params.observaciones) {
    y += payBoxH + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('Observaciones:', m, y);
    doc.setFont('helvetica', 'normal');
    doc.text(doc.splitTextToSize(params.observaciones, w), m, y + 4.5);
  }

  return doc.output('datauristring');
}
