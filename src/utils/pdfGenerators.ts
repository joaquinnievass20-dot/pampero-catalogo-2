import { jsPDF } from 'jspdf';
import { PriceQuoteRecord } from '../types';
import {
  DEFAULT_QUOTE_CONDITIONS,
  EXCEL_QUOTE_SIZE_ROWS,
  mapQuoteLineSizesTo17Cols,
} from './pricingEngine';
import { formatCompactBranchLabel } from './rrhhBranches';
import {
  PAMPERO_QUOTE_BANNER_ASPECT,
  PAMPERO_QUOTE_BANNER_PNG_DATA_URL,
} from './pamperoQuoteLogoAsset';
import {
  buildVerticalSpineChars,
  formatCompactQuoteNumber,
  formatQuoteDateShort,
  formatQuoteMoneyExcel,
  getPopulatedQuoteItems,
} from './quotePdfHelpers';

const fmtMoney = (n: number): string => {
  const rounded = Math.round(Number(n) || 0);
  return `$ ${rounded.toLocaleString('es-AR')}`;
};

/**
 * Dibuja la franja vertical gris oscura (#333333) del borde derecho con el número
 * de presupuesto y nombre de empresa en letras blancas grandes apiladas verticalmente.
 */
function drawRightVerticalSpine(
  doc: jsPDF,
  spineX: number,
  spineY: number,
  spineW: number,
  spineH: number,
  quoteNumber: string,
  companyName: string
): void {
  doc.setFillColor(51, 51, 51);
  doc.rect(spineX, spineY, spineW, spineH, 'F');

  const chars = buildVerticalSpineChars(quoteNumber, companyName, 26);
  if (chars.length === 0) return;

  const usableH = Math.max(20, spineH - 12);
  // Espacios pesan 0.55 de un carácter visible para mantener un respiro elegante alrededor del guión
  const totalUnits = chars.reduce((acc, ch) => acc + (ch === ' ' ? 0.55 : 1), 0);
  const rawStep = usableH / Math.max(1, totalUnits);
  const stepMm = Math.min(8.2, Math.max(3.4, rawStep));
  const fontPt = Math.min(13.5, Math.max(7.2, stepMm * 2.05));

  const stackHeight = totalUnits * stepMm;
  let curY = spineY + (spineH - stackHeight) / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontPt);
  doc.setTextColor(255, 255, 255);

  const centerX = spineX + spineW / 2;
  for (const ch of chars) {
    const h = ch === ' ' ? stepMm * 0.55 : stepMm;
    if (ch !== ' ') {
      // Centrar ópticamente el glifo dentro de su celda vertical
      const baselineY = curY + h * 0.5 + fontPt * 0.125;
      doc.text(ch, centerX, baselineY, { align: 'center' });
    }
    curY += h;
  }
}

/**
 * Dibuja los 4 encabezados de tabla (3 filas de talles sobre columnas de talle + fila 4 negra completa).
 */
function drawQuoteTableHeader(
  doc: jsPDF,
  tableTopY: number,
  contentX: number,
  colWidths: number[],
  sizeX0: number,
  sizeColW: number,
  hdrRowH: number
): number {
  const topSizeRows = [
    EXCEL_QUOTE_SIZE_ROWS.row1,
    EXCEL_QUOTE_SIZE_ROWS.row2,
    EXCEL_QUOTE_SIZE_ROWS.row3,
  ];
  topSizeRows.forEach((rowArr, rIdx) => {
    const ry = tableTopY + rIdx * hdrRowH;
    rowArr.forEach((lbl, cIdx) => {
      if (!lbl) return;
      const cxCell = sizeX0 + cIdx * sizeColW;
      doc.setFillColor(51, 51, 51);
      doc.setDrawColor(102, 102, 102);
      doc.setLineWidth(0.15);
      doc.rect(cxCell, ry, sizeColW, hdrRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.7);
      doc.setTextColor(255, 255, 255);
      doc.text(lbl, cxCell + sizeColW / 2, ry + hdrRowH * 0.72, { align: 'center' });
    });
  });

  const row4Y = tableTopY + 3 * hdrRowH;
  const row4H = hdrRowH + 0.7;
  const leftHeaders = ['COD.', 'DESCRIPCION', 'CANT.', 'PRECIO', 'LOGO', 'TOTAL'];
  let curX = contentX;
  leftHeaders.forEach((lbl, idx) => {
    const w = colWidths[idx];
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(55, 55, 55);
    doc.setLineWidth(0.15);
    doc.rect(curX, row4Y, w, row4H, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, curX + w / 2, row4Y + row4H * 0.7, { align: 'center' });
    curX += w;
  });

  EXCEL_QUOTE_SIZE_ROWS.row4.forEach((lbl, cIdx) => {
    const cxCell = sizeX0 + cIdx * sizeColW;
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(55, 55, 55);
    doc.setLineWidth(0.15);
    doc.rect(cxCell, row4Y, sizeColW, row4H, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, cxCell + sizeColW / 2, row4Y + row4H * 0.7, { align: 'center' });
  });

  return row4Y + row4H;
}

/**
 * Genera el PDF vectorial A4 Apaisado (Landscape) fiel a la planilla Excel oficial de
 * Presupuesto Pampero Gran Mendoza, con logo oficial, sólo filas con contenido y
 * franja derecha con N° de presupuesto + nombre de empresa.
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
  const m = 6; // margen exterior
  const outerW = pageW - m * 2; // 285mm
  const maxOuterH = pageH - m * 2; // 198mm

  const barW = 9.5; // franja gris oscura derecha para N° + EMPRESA
  const contentX = m + 3;
  const contentRight = m + outerW - barW - 2.8;
  const contentW = contentRight - contentX; // ~269.7mm

  // === TOP HEADER ===
  const topY = m + 2.5;

  // Izquierda: Datos comerciales Pampero Gran Mendoza
  doc.setTextColor(17, 17, 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.text('PAMPERO GRAN MENDOZA', contentX + 0.5, topY + 3.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(68, 68, 68);
  doc.text('San Martín 477, Ciudad - Patricios 384, Lujan de Cuyo.', contentX + 0.5, topY + 8.1);
  doc.text('0261-4933530 / 2615276713', contentX + 0.5, topY + 12.0);
  doc.text('ventas@pamperomaipu.com.ar', contentX + 0.5, topY + 15.9);

  // Centro: Logo Oficial Pampero Gran Mendoza (imagen exacta provista)
  const logoBoxH = 19.2;
  const logoBoxW = logoBoxH * PAMPERO_QUOTE_BANNER_ASPECT; // ~45.68mm
  const logoBoxX = contentX + (contentW - logoBoxW) / 2 - 4;
  doc.addImage(PAMPERO_QUOTE_BANNER_PNG_DATA_URL, 'PNG', logoBoxX, topY - 0.5, logoBoxW, logoBoxH);

  // Derecha: Tabla de metadatos (4 o 5 filas)
  const metaW = 76;
  const metaLabelW = 27;
  const metaValW = metaW - metaLabelW;
  const metaX = contentRight - metaW;
  const branchCompact = quote.branch ? formatCompactBranchLabel(quote.branch, '').toUpperCase() : '';
  const displayQuoteNum = formatCompactQuoteNumber(quote.quoteNumber);
  const displayDate = formatQuoteDateShort(quote.dateIso);

  const metaRows: Array<[string, string]> = [
    ['PRESUPUESTO N°', displayQuoteNum],
    ['FECHA:', displayDate],
    ...(branchCompact ? ([['SUCURSAL:', branchCompact]] as Array<[string, string]>) : []),
    ['HECHO POR:', (quote.createdBySeller || '').toUpperCase()],
    ['VIGENCIA:', quote.validityText || '15 días'],
  ];
  const metaRowH = metaRows.length >= 5 ? 3.75 : 4.55;

  metaRows.forEach(([lbl, val], idx) => {
    const ry = topY + idx * metaRowH;
    doc.setFillColor(26, 26, 26);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.22);
    doc.rect(metaX, ry, metaLabelW, metaRowH, 'FD');

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(196, 196, 196);
    doc.setLineWidth(0.2);
    doc.rect(metaX + metaLabelW, ry, metaValW, metaRowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(metaRows.length >= 5 ? 6.1 : 6.7);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, metaX + metaLabelW / 2, ry + metaRowH * 0.71, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(metaRows.length >= 5 ? 6.7 : 7.3);
    doc.setTextColor(17, 17, 17);
    doc.text(String(val).slice(0, 30), metaX + metaLabelW + metaValW / 2, ry + metaRowH * 0.71, {
      align: 'center',
    });
  });

  // === CLIENT INFO BOX (fondo blanco limpio, valores centrados sobre líneas celeste/gris) ===
  const headerBottomY = Math.max(topY + logoBoxH, topY + metaRows.length * metaRowH);
  const clientY = headerBottomY + 2.2;
  const clientH = 18.0;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(196, 196, 196);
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
    const fy = clientY + 3.8 + idx * 4.15;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, contentX + 1.8, fy);

    const lineStartX = contentX + 19;
    const lineEndX = contentX + 150;
    const lineMidX = (lineStartX + lineEndX) / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(17, 17, 17);
    if (String(val).trim()) {
      doc.text(String(val).trim().slice(0, 66), lineMidX, fy - 0.25, { align: 'center' });
    }
    doc.setDrawColor(194, 208, 228);
    doc.setLineWidth(0.22);
    doc.line(lineStartX, fy + 0.75, lineEndX, fy + 0.75);
  });

  const rightColX = contentX + 162;
  rightFields.forEach(([lbl, val], idx) => {
    const fy = clientY + 3.8 + idx * 4.55;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, rightColX, fy);

    const lineStartX = rightColX + 36;
    const lineEndX = contentRight - 3.5;
    const lineMidX = (lineStartX + lineEndX) / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(17, 17, 17);
    if (String(val).trim()) {
      doc.text(String(val).trim().slice(0, 42), lineMidX, fy - 0.25, { align: 'center' });
    }
    doc.setDrawColor(156, 156, 156);
    doc.setLineWidth(0.22);
    doc.line(lineStartX, fy + 0.75, lineEndX, fy + 0.75);
  });

  // === MAIN TABLE (SOLO FILAS CON CONTENIDO — CERO FILAS VACÍAS DE RELLENO) ===
  const tableTopY = clientY + clientH + 2.2;
  const colWidths = [
    18.5, // COD.
    74.5, // DESCRIPCION
    12.5, // CANT.
    20.5, // PRECIO
    13.5, // LOGO
    23.0, // TOTAL
  ];
  const leftColsTotalW = colWidths.reduce((a, b) => a + b, 0); // 162.5mm
  const sizeColsTotalW = contentW - leftColsTotalW; // ~107.2mm
  const sizeColW = sizeColsTotalW / 17;
  const hdrRowH = 3.65;
  const sizeX0 = contentX + leftColsTotalW;

  const populatedItems = getPopulatedQuoteItems(quote.items);
  const condText = (quote.conditionsText || DEFAULT_QUOTE_CONDITIONS).trim();
  const condW = 114;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  const splitCond = doc.splitTextToSize(condText, condW - 18);
  const condLinesCount = Math.min(13, splitCond.length);
  const neededFooterH = Math.max(31.0, 8.5 + condLinesCount * 2.55);

  const totUnitsH = 4.6;
  const bodyStartY = drawQuoteTableHeader(
    doc,
    tableTopY,
    contentX,
    colWidths,
    sizeX0,
    sizeColW,
    hdrRowH
  );

  // Calculamos alto de fila cómodo y si entra todo en 1 hoja compacta o requiere paginación
  const rowsToRender = populatedItems.length > 0 ? populatedItems : [];
  const availableSinglePageBodyH = m + maxOuterH - neededFooterH - totUnitsH - 5.5 - bodyStartY;
  const preferredRowH = rowsToRender.length <= 14 ? 5.0 : rowsToRender.length <= 20 ? 4.4 : 3.9;
  const rowH =
    rowsToRender.length > 0 && rowsToRender.length * preferredRowH > availableSinglePageBodyH
      ? Math.max(3.8, availableSinglePageBodyH / Math.min(rowsToRender.length, 26))
      : preferredRowH;

  const maxRowsPage1 = Math.max(1, Math.floor((m + maxOuterH - 6 - bodyStartY) / rowH));
  const fitsSinglePage =
    rowsToRender.length === 0 ||
    bodyStartY + rowsToRender.length * rowH + totUnitsH + neededFooterH + 5.5 <= m + maxOuterH;

  const drawBodyRow = (item: (typeof populatedItems)[number], rIdx: number, ry: number) => {
    const isAlt = rIdx % 2 === 1;

    // Fondo izquierda (6 columnas) con líneas horizontales limpias como Excel
    doc.setFillColor(isAlt ? 245 : 255, isAlt ? 245 : 255, isAlt ? 245 : 255);
    doc.rect(contentX, ry, leftColsTotalW, rowH, 'F');
    doc.setDrawColor(214, 214, 214);
    doc.setLineWidth(0.14);
    doc.line(contentX, ry + rowH, contentX + leftColsTotalW, ry + rowH);

    // Derecha (17 columnas de talles) con grilla nítida
    for (let s = 0; s < 17; s++) {
      const sx = sizeX0 + s * sizeColW;
      doc.setFillColor(isAlt ? 223 : 235, isAlt ? 223 : 235, isAlt ? 223 : 235);
      doc.setDrawColor(198, 198, 198);
      doc.setLineWidth(0.14);
      doc.rect(sx, ry, sizeColW, rowH, 'FD');
    }

    const textY = ry + rowH * 0.68;
    doc.setTextColor(17, 17, 17);

    // COD.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(String(item.code || '').slice(0, 12), contentX + 1.0, textY);

    // DESCRIPCION (negrita mayúscula como en la planilla de referencia)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(String(item.name || '').toUpperCase().slice(0, 52), contentX + colWidths[0] + 1.2, textY);

    // CANT.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.7);
    doc.text(
      String(item.quantity ?? 0),
      contentX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
      textY,
      { align: 'center' }
    );

    // PRECIO
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    const pxX = contentX + colWidths[0] + colWidths[1] + colWidths[2];
    doc.text(formatQuoteMoneyExcel(item.unitPrice || 0), pxX + colWidths[3] - 2.0, textY, {
      align: 'right',
    });

    // LOGO (vacío si es 0, sin guión innecesario)
    const logoX = pxX + colWidths[3];
    if (Number(item.logoUnitCost || 0) > 0) {
      doc.setFont('helvetica', 'normal');
      doc.text(formatQuoteMoneyExcel(item.logoUnitCost), logoX + colWidths[4] - 2.0, textY, {
        align: 'right',
      });
    }

    // TOTAL
    const totX = logoX + colWidths[4];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    doc.text(formatQuoteMoneyExcel(item.totalLine || 0), totX + colWidths[5] - 2.0, textY, {
      align: 'right',
    });

    // Talles distribuidos en las 17 columnas exactas
    const mappedSizes = mapQuoteLineSizesTo17Cols(item);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    mappedSizes.forEach((qty, sIdx) => {
      if (qty && qty > 0) {
        const sx = sizeX0 + sIdx * sizeColW;
        doc.text(String(qty), sx + sizeColW / 2, textY, { align: 'center' });
      }
    });
  };

  let curBodyY = bodyStartY;

  if (fitsSinglePage) {
    rowsToRender.forEach((item, idx) => {
      drawBodyRow(item, idx, curBodyY);
      curBodyY += rowH;
    });
  } else {
    // Paginación segura para presupuestos extensos (>24 ítems)
    const firstChunkCount = Math.min(rowsToRender.length, maxRowsPage1);
    for (let i = 0; i < firstChunkCount; i++) {
      drawBodyRow(rowsToRender[i], i, curBodyY);
      curBodyY += rowH;
    }

    // Cerrar marco y franja derecha de la página 1
    doc.setDrawColor(168, 168, 168);
    doc.setLineWidth(0.3);
    doc.rect(m, m, outerW, maxOuterH);
    drawRightVerticalSpine(
      doc,
      m + outerW - barW - 1.0,
      m + 1.5,
      barW,
      maxOuterH - 3.0,
      quote.quoteNumber || '',
      quote.companyName || ''
    );

    let remainingIdx = firstChunkCount;
    while (remainingIdx < rowsToRender.length) {
      doc.addPage('a4', 'landscape');
      const p2HeaderBottom = drawQuoteTableHeader(
        doc,
        m + 3,
        contentX,
        colWidths,
        sizeX0,
        sizeColW,
        hdrRowH
      );
      curBodyY = p2HeaderBottom;
      const maxRowsThisPage = Math.max(
        1,
        Math.floor((m + maxOuterH - neededFooterH - totUnitsH - 8 - curBodyY) / rowH)
      );
      let drawnOnPage = 0;
      while (remainingIdx < rowsToRender.length && drawnOnPage < maxRowsThisPage) {
        drawBodyRow(rowsToRender[remainingIdx], remainingIdx, curBodyY);
        curBodyY += rowH;
        remainingIdx++;
        drawnOnPage++;
      }

      if (remainingIdx < rowsToRender.length) {
        doc.setDrawColor(168, 168, 168);
        doc.setLineWidth(0.3);
        doc.rect(m, m, outerW, maxOuterH);
        drawRightVerticalSpine(
          doc,
          m + outerW - barW - 1.0,
          m + 1.5,
          barW,
          maxOuterH - 3.0,
          quote.quoteNumber || '',
          quote.companyName || ''
        );
      }
    }
  }

  // === TOTAL UNIDADES BAR (alineado a la derecha junto a CANT., igual a referencia) ===
  const totUnitsY = curBodyY;
  doc.setFillColor(250, 250, 250);
  doc.rect(contentX, totUnitsY, contentW, totUnitsH, 'F');
  doc.setDrawColor(110, 110, 110);
  doc.setLineWidth(0.25);
  doc.line(contentX, totUnitsY, contentX + contentW, totUnitsY);
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.45);
  doc.line(contentX, totUnitsY + totUnitsH, contentX + contentW, totUnitsY + totUnitsH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(17, 17, 17);
  doc.text('TOTAL UNIDADES', contentX + colWidths[0] + colWidths[1] - 1.8, totUnitsY + 3.25, {
    align: 'right',
  });
  doc.text(
    String(quote.totalUnits || 0),
    contentX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
    totUnitsY + 3.25,
    { align: 'center' }
  );

  // === FOOTER BAND (compacto justo debajo de TOTAL UNIDADES, sin espacio vacío desperdiciado) ===
  const footerY = totUnitsY + totUnitsH + 2.4;
  const footerH = Math.min(neededFooterH, Math.max(26, m + maxOuterH - footerY - 2.6));

  // Izquierda: Caja CONDICIONES
  doc.setFillColor(244, 244, 244);
  doc.setDrawColor(204, 204, 204);
  doc.setLineWidth(0.25);
  doc.rect(contentX, footerY, condW, footerH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(34, 34, 34);
  doc.text('CONDICIONES:', contentX + 2.2, footerY + 4.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  doc.setTextColor(26, 26, 26);
  doc.text(splitCond.slice(0, 13), contentX + 2.2, footerY + 7.4, { lineHeightFactor: 1.24 });

  // Centro: Tabla de 5 filas de totales (con TOTAL en amarillo Pampero #FFDC00)
  const finX = contentX + condW + 6.5;
  const finLabelW = 27.5;
  const finValW = 29.0;
  const finRowH = 4.65;
  const finRows: Array<{ label: string; value: string; isTotal?: boolean }> = [
    { label: 'SUB-TOTAL', value: formatQuoteMoneyExcel(quote.subtotal || 0) },
    {
      label: quote.applyIva ? `IVA (${Math.round((quote.ivaRate ?? 0.21) * 100)}%)` : 'IVA',
      value: quote.applyIva ? formatQuoteMoneyExcel(quote.ivaAmount || 0) : '$ 0',
    },
    { label: 'TOTAL', value: formatQuoteMoneyExcel(quote.total || 0), isTotal: true },
    {
      label: 'ADELANTO',
      value: Number(quote.advanceAmount || 0) > 0 ? formatQuoteMoneyExcel(quote.advanceAmount) : '',
    },
    { label: 'SALDO ENTREGA', value: formatQuoteMoneyExcel(quote.balanceAmount || 0) },
  ];

  finRows.forEach((row, idx) => {
    const ry = footerY + idx * finRowH;
    if (row.isTotal) {
      doc.setFillColor(255, 220, 0);
      doc.setDrawColor(202, 172, 0);
      doc.setLineWidth(0.25);
      doc.rect(finX, ry, finLabelW, finRowH, 'FD');
      doc.rect(finX + finLabelW, ry, finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(17, 17, 17);
      doc.text(row.label, finX + finLabelW / 2, ry + 3.25, { align: 'center' });
      doc.text(row.value, finX + finLabelW + finValW - 2.6, ry + 3.25, { align: 'right' });
    } else {
      doc.setFillColor(64, 64, 64);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.2);
      doc.rect(finX, ry, finLabelW, finRowH, 'FD');

      doc.setFillColor(249, 249, 249);
      doc.setDrawColor(200, 200, 200);
      doc.rect(finX + finLabelW, ry, finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.3);
      doc.setTextColor(255, 255, 255);
      doc.text(row.label, finX + finLabelW / 2, ry + 3.25, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(17, 17, 17);
      if (row.value) {
        doc.text(row.value, finX + finLabelW + finValW - 2.6, ry + 3.25, { align: 'right' });
      }
    }
  });

  // Derecha: Líneas de firma alineadas con el cierre de la tabla financiera
  const sigStartX = finX + finLabelW + finValW + 7.5;
  const sigAvailW = contentRight - sigStartX - 2;
  const sigLineW = Math.min(36, (sigAvailW - 6) / 2);
  const sigY = footerY + finRows.length * finRowH - 3.5;

  doc.setDrawColor(35, 35, 35);
  doc.setLineWidth(0.32);
  doc.line(sigStartX, sigY, sigStartX + sigLineW, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(17, 17, 17);
  doc.text('FIRMA VENDEDOR', sigStartX + sigLineW / 2, sigY + 3.6, { align: 'center' });

  const sig2X = sigStartX + sigLineW + 7;
  doc.line(sig2X, sigY, sig2X + sigLineW, sigY);
  doc.text('FIRMA CLIENTE', sig2X + sigLineW / 2, sigY + 3.6, { align: 'center' });

  // === MARCO EXTERIOR Y FRANJA VERTICAL DERECHA AJUSTADOS EXACTAMENTE AL ALTO REAL ===
  const sheetBottomY = Math.min(m + maxOuterH, footerY + footerH + 2.6);
  const finalOuterH = Math.max(92, sheetBottomY - m);

  doc.setDrawColor(168, 168, 168);
  doc.setLineWidth(0.3);
  doc.rect(m, m, outerW, finalOuterH);

  drawRightVerticalSpine(
    doc,
    m + outerW - barW - 1.0,
    m + 1.5,
    barW,
    finalOuterH - 3.0,
    quote.quoteNumber || '',
    quote.companyName || ''
  );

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
