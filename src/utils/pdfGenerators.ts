import { jsPDF } from 'jspdf';
import { PriceQuoteRecord, PricingModuleConfig } from '../types';
import {
  buildExcelQuoteSizeRows,
  DEFAULT_QUOTE_CONDITIONS,
  ExcelQuoteSizeGrid,
  mapQuoteLineSizesToCols,
  resolveQuoteSheetHeader,
} from './pricingEngine';
import { formatCompactBranchLabel } from './rrhhBranches';
import {
  PAMPERO_QUOTE_BANNER_ASPECT,
  PAMPERO_QUOTE_BANNER_PNG_DATA_URL,
} from './pamperoQuoteLogoAsset';
import {
  buildVerticalSpineChars,
  computeAutoQuotePdfColWidths,
  formatCompactQuoteNumber,
  formatQuoteColorText,
  formatQuoteDateShort,
  formatQuoteHeaderMaker,
  formatQuoteMoneyExcel,
  getPopulatedQuoteItems,
  resolveQuoteConditionsText,
} from './quotePdfHelpers';

const fmtMoney = (n: number): string => {
  const rounded = Math.round(Number(n) || 0);
  return `$ ${rounded.toLocaleString('es-AR')}`;
};

/**
 * Trunca texto de forma segura para que nunca exceda maxW (en mm) en la fuente actual del doc.
 */
function fitTextToWidth(doc: jsPDF, text: string, maxW: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  // Factor de seguridad (0.89) para cubrir fuentes más anchas que Helvetica estándar (Arial/DejaVu)
  const safeMax = maxW * 0.89;
  if (doc.getTextWidth(clean) <= safeMax) return clean;
  let cut = clean.length;
  while (cut > 1 && doc.getTextWidth(clean.slice(0, cut).trimEnd() + '…') > safeMax) {
    cut--;
  }
  return clean.slice(0, Math.max(1, cut)).trimEnd() + '…';
}

/**
 * Dibuja la franja vertical gris oscura (#333333) del borde derecho con el número
 * de presupuesto y nombre de empresa en letras blancas grandes apiladas verticalmente,
 * fiel al formato Google Sheets oficial de Pampero Gran Mendoza.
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

  const usableH = Math.max(24, spineH - 12);
  // Espacios pesan 0.65 de un carácter visible para lograr el respiro característico alrededor del guión
  const totalUnits = chars.reduce((acc, ch) => acc + (ch === ' ' ? 0.65 : 1), 0);
  const rawStep = usableH / Math.max(1, totalUnits);
  const stepMm = Math.min(7.6, Math.max(3.3, rawStep));
  const fontPt = Math.min(13.0, Math.max(7.0, stepMm * 1.95));

  const stackHeight = totalUnits * stepMm;
  let curY = spineY + (spineH - stackHeight) / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontPt);
  doc.setTextColor(255, 255, 255);

  const centerX = spineX + spineW / 2;
  for (const ch of chars) {
    const h = ch === ' ' ? stepMm * 0.65 : stepMm;
    if (ch !== ' ') {
      const baselineY = curY + h * 0.5 + fontPt * 0.125;
      doc.text(ch, centerX, baselineY, { align: 'center' });
    }
    curY += h;
  }
}

/**
 * Dibuja los 4 encabezados de tabla (3 filas de talles sobre columnas de talle + fila 4 negra completa),
 * incluyendo la columna COLOR (solo código y nombre, sin muestras de color).
 */
function drawQuoteTableHeader(
  doc: jsPDF,
  tableTopY: number,
  contentX: number,
  colWidths: number[],
  sizeX0: number,
  sizeColW: number,
  hdrRowH: number,
  sizeGrid: ExcelQuoteSizeGrid
): number {
  const topSizeRows = [sizeGrid.row1, sizeGrid.row2, sizeGrid.row3];
  const topSizeFontPt = sizeGrid.colCount >= 21 ? 4.4 : sizeGrid.colCount >= 19 ? 4.8 : 5.4;
  const row4SizeFontPt = sizeGrid.colCount >= 21 ? 4.1 : sizeGrid.colCount >= 19 ? 4.5 : 5.1;

  topSizeRows.forEach((rowArr, rIdx) => {
    const ry = tableTopY + rIdx * hdrRowH;
    rowArr.forEach((lbl, cIdx) => {
      if (!lbl) return;
      const cxCell = sizeX0 + cIdx * sizeColW;
      doc.setFillColor(51, 51, 51);
      doc.setDrawColor(112, 112, 112);
      doc.setLineWidth(0.14);
      doc.rect(cxCell, ry, sizeColW, hdrRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(topSizeFontPt);
      doc.setTextColor(255, 255, 255);
      doc.text(lbl, cxCell + sizeColW / 2, ry + hdrRowH * 0.72, { align: 'center' });
    });
  });

  const row4Y = tableTopY + 3 * hdrRowH;
  const row4H = hdrRowH + 0.85;
  const leftHeaders = ['COD.', 'DESCRIPCION', 'COLOR', 'CANT.', 'PRECIO', 'LOGO', 'TOTAL'];
  let curX = contentX;
  leftHeaders.forEach((lbl, idx) => {
    const w = colWidths[idx];
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.14);
    doc.rect(curX, row4Y, w, row4H, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, curX + w / 2, row4Y + row4H * 0.71, { align: 'center' });
    curX += w;
  });

  sizeGrid.row4.forEach((lbl, cIdx) => {
    const cxCell = sizeX0 + cIdx * sizeColW;
    doc.setFillColor(17, 17, 17);
    doc.setDrawColor(55, 55, 55);
    doc.setLineWidth(0.14);
    doc.rect(cxCell, row4Y, sizeColW, row4H, 'FD');

    if (lbl) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(lbl.length >= 4 ? Math.max(3.8, row4SizeFontPt - 0.5) : row4SizeFontPt);
      doc.setTextColor(255, 255, 255);
      doc.text(lbl, cxCell + sizeColW / 2, row4Y + row4H * 0.71, { align: 'center' });
    }
  });

  return row4Y + row4H;
}

/**
 * Genera el PDF vectorial A4 Apaisado (Landscape) replicando fielmente la planilla
 * oficial de Google Sheets de Presupuesto Pampero Gran Mendoza:
 * - Sin recuadro gris flotante exterior
 * - Cabecera exacta de 3 bloques alineados (Datos | Logo oficial | Tabla de 4 filas)
 * - Cuadro de cliente blanco limpio con guías alineadas entre izquierda y derecha
 * - Columna COLOR sincronizada (código y nombre únicamente, sin bloques de color)
 * - Sólo filas con contenido real, grilla de talles dinámica y totales sin recortes
 * - Franja vertical derecha (#333333) flush desde el tope hasta la base del pie
 */
export function generateQuoteExcelPdfDataUrl(
  quote: PriceQuoteRecord,
  pricingConfig?: Partial<PricingModuleConfig> | null
): string {
  const sizeGrid = buildExcelQuoteSizeRows(pricingConfig);
  const sheetHeader = resolveQuoteSheetHeader(pricingConfig);
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  // A4 landscape: 297 x 210 mm
  const pageW = 297;
  const pageH = 210;
  const mX = 5.5;
  const topY = 6.0;
  const bottomLimitY = pageH - 6.0;

  const barW = 10.0; // Franja vertical oscura derecha
  const barGap = 1.8; // Separación limpia entre contenido y franja derecha
  const contentX = mX;
  const spineX = pageW - mX - barW;
  const contentRight = spineX - barGap;
  const contentW = contentRight - contentX; // 274.2mm

  // === TOP HEADER (altura unificada 18.8mm: datos izq | logo centro | tabla 4 filas der) ===
  const headerH = 18.8;

  // Izquierda: Datos comerciales Pampero Gran Mendoza (configurables desde Panel de Control)
  doc.setTextColor(17, 17, 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.6);
  doc.text(sheetHeader.companyTitle, contentX + 0.3, topY + 3.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(80, 80, 80);
  doc.text(sheetHeader.addressesLine, contentX + 0.3, topY + 8.6);
  doc.text(sheetHeader.phonesLine, contentX + 0.3, topY + 13.0);
  doc.text(sheetHeader.emailLine, contentX + 0.3, topY + 17.4);

  // Derecha: Tabla de metadatos exacta de 4 filas (alineada al ras con el bloque derecho)
  const metaW = 79.0;
  const metaLabelW = 27.5;
  const metaValW = metaW - metaLabelW;
  const metaX = contentRight - metaW;

  const branchCompact = quote.branch ? formatCompactBranchLabel(quote.branch, '') : '';
  const displayQuoteNum = formatCompactQuoteNumber(quote.quoteNumber);
  const displayDate = formatQuoteDateShort(quote.dateIso);
  const displayMaker = formatQuoteHeaderMaker(quote.createdBySeller, branchCompact);

  const metaRows: Array<[string, string]> = [
    ['PRESUPUESTO N°', displayQuoteNum],
    ['FECHA:', displayDate],
    ['HECHO POR:', displayMaker],
    ['VIGENCIA:', quote.validityText || '15 días'],
  ];
  const metaRowH = headerH / 4; // 4.7mm exactos

  // Centro: Logo Oficial Pampero Gran Mendoza centrado ópticamente y al ras vertical con el header
  const logoBoxH = headerH;
  const logoBoxW = logoBoxH * PAMPERO_QUOTE_BANNER_ASPECT;
  const logoCenterZoneLeft = contentX + 76;
  const logoCenterZoneRight = metaX - 6;
  const logoBoxX = logoCenterZoneLeft + (logoCenterZoneRight - logoCenterZoneLeft - logoBoxW) / 2;
  doc.addImage(PAMPERO_QUOTE_BANNER_PNG_DATA_URL, 'PNG', logoBoxX, topY, logoBoxW, logoBoxH);

  metaRows.forEach(([lbl, val], idx) => {
    const ry = topY + idx * metaRowH;
    doc.setFillColor(24, 24, 24);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.2);
    doc.rect(metaX, ry, metaLabelW, metaRowH, 'FD');

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.18);
    doc.rect(metaX + metaLabelW, ry, metaValW, metaRowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.7);
    doc.setTextColor(255, 255, 255);
    doc.text(lbl, metaX + metaLabelW / 2, ry + metaRowH * 0.69, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(17, 17, 17);
    const fittedVal = fitTextToWidth(doc, String(val || ''), metaValW - 3.5);
    doc.text(fittedVal, metaX + metaLabelW + metaValW / 2, ry + metaRowH * 0.69, {
      align: 'center',
    });
  });

  // === CLIENT INFO BOX (blanco puro, filas 1-3 alineadas entre izquierda y derecha como en Sheets) ===
  const clientY = topY + headerH + 2.4;
  const clientH = 17.2;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(202, 202, 202);
  doc.setLineWidth(0.22);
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

  const clientRowStep = 3.95;
  const clientRow0Y = clientY + 3.55;

  leftFields.forEach(([lbl, val], idx) => {
    const fy = clientRow0Y + idx * clientRowStep;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, contentX + 1.6, fy);

    const lineStartX = contentX + 17.8;
    const lineEndX = contentX + 154.0;
    const lineMidX = (lineStartX + lineEndX) / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(17, 17, 17);
    if (String(val).trim()) {
      doc.text(fitTextToWidth(doc, String(val).trim(), lineEndX - lineStartX - 3), lineMidX, fy - 0.25, {
        align: 'center',
      });
    }
    doc.setDrawColor(197, 212, 230);
    doc.setLineWidth(0.2);
    doc.line(lineStartX, fy + 0.75, lineEndX, fy + 0.75);
  });

  const rightColX = contentX + 168.5;
  rightFields.forEach(([lbl, val], idx) => {
    const fy = clientRow0Y + idx * clientRowStep;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(17, 17, 17);
    doc.text(lbl, rightColX, fy);

    const lineStartX = rightColX + 35.0;
    const lineEndX = contentRight - 2.4;
    const lineMidX = (lineStartX + lineEndX) / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(17, 17, 17);
    if (String(val).trim()) {
      doc.text(fitTextToWidth(doc, String(val).trim(), lineEndX - lineStartX - 2.5), lineMidX, fy - 0.25, {
        align: 'center',
      });
    }
    doc.setDrawColor(174, 174, 174);
    doc.setLineWidth(0.2);
    doc.line(lineStartX, fy + 0.75, lineEndX, fy + 0.75);
  });

  // === MAIN TABLE (ANCHO AUTOMÁTICO POR CONTENIDO + MULTILÍNEA SIN RECORTES + SOLO NOMBRE DE COLOR) ===
  const tableTopY = clientY + clientH + 2.2;
  const populatedItems = getPopulatedQuoteItems(quote.items);

  const measurePdfTextMm = (text: string, fontPt: number, bold: boolean): number => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontPt);
    // Factor de seguridad (1.08) para cubrir sustituciones de fuente (Arial/DejaVu) en visores PDF
    return doc.getTextWidth(String(text || '')) * 1.08;
  };

  const autoLayout = computeAutoQuotePdfColWidths({
    items: populatedItems,
    contentW,
    sizeColCount: sizeGrid.colCount,
    measureTextMm: measurePdfTextMm,
  });

  const colWidths = autoLayout.colWidths;
  const leftColsTotalW = autoLayout.leftColsTotalW;
  const sizeColW = autoLayout.sizeColW;
  const hdrRowH = 3.45;
  const sizeX0 = contentX + leftColsTotalW;

  const condText = resolveQuoteConditionsText(
    quote.conditionsText,
    DEFAULT_QUOTE_CONDITIONS,
    quote.validityText
  );
  const condW = 117.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.75);
  // Margen de seguridad amplio para evitar desbordes si el visor sustituye Helvetica por Arial/DejaVu
  const splitCond = doc.splitTextToSize(condText, condW - 20.0);
  const condLinesCount = Math.min(14, splitCond.length);
  const condLinePitch = 2.58;
  const neededFooterH = Math.max(25.5, 7.6 + condLinesCount * condLinePitch + 1.8);

  const totUnitsH = 4.4;
  const bodyStartY = drawQuoteTableHeader(
    doc,
    tableTopY,
    contentX,
    colWidths,
    sizeX0,
    sizeColW,
    hdrRowH,
    sizeGrid
  );

  const rowsToRender = populatedItems;
  const baseRowH = rowsToRender.length <= 14 ? 4.6 : rowsToRender.length <= 22 ? 4.2 : 3.9;
  const linePitchMm = 2.55;

  interface PreparedBodyRow {
    item: (typeof populatedItems)[number];
    codeLines: string[];
    descLines: string[];
    colorLines: string[];
    rowH: number;
  }

  const wrapCellLines = (
    text: string,
    maxW: number,
    fontPt: number,
    bold: boolean,
    maxLines: number
  ): string[] => {
    const clean = String(text || '').trim();
    if (!clean) return [];
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontPt);
    const safeW = Math.max(6, maxW * 0.91);
    const lines = (doc.splitTextToSize(clean, safeW) as string[]).filter(Boolean);
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fitTextToWidth(doc, kept[maxLines - 1], maxW);
    return kept;
  };

  const preparedRows: PreparedBodyRow[] = rowsToRender.map((item) => {
    const codeLines = wrapCellLines(String(item.code || ''), colWidths[0] - 1.8, 6.2, true, 2);
    const descLines = wrapCellLines(
      String(item.name || '').toUpperCase(),
      colWidths[1] - 2.2,
      6.2,
      true,
      3
    );
    const colorText = formatQuoteColorText(item.color).toUpperCase();
    const colorLines = colorText
      ? wrapCellLines(colorText, colWidths[2] - 2.0, 5.7, false, 2)
      : [];
    const maxLineCount = Math.max(1, codeLines.length, descLines.length, colorLines.length);
    const rowH =
      maxLineCount <= 1 ? baseRowH : Math.max(baseRowH, 1.85 + maxLineCount * linePitchMm);
    return { item, codeLines, descLines, colorLines, rowH };
  });

  const drawWrappedCell = (
    lines: string[],
    x: number,
    ry: number,
    rowH: number,
    fontPt: number,
    bold: boolean
  ) => {
    if (lines.length === 0) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontPt);
    if (lines.length === 1) {
      const baselineY = ry + rowH * 0.5 + fontPt * 0.125;
      doc.text(lines[0], x, baselineY);
      return;
    }
    const totalTextH = (lines.length - 1) * linePitchMm;
    const startBaselineY = ry + (rowH - totalTextH) / 2 + fontPt * 0.125;
    lines.forEach((ln, idx) => {
      doc.text(ln, x, startBaselineY + idx * linePitchMm);
    });
  };

  const drawBodyRow = (prepared: PreparedBodyRow, rIdx: number, ry: number) => {
    const { item, codeLines, descLines, colorLines, rowH } = prepared;
    const isAlt = rIdx % 2 === 1;

    // Fondo izquierda (7 columnas): blanco / gris ultra suave, sin divisiones verticales
    doc.setFillColor(isAlt ? 244 : 255, isAlt ? 244 : 255, isAlt ? 244 : 255);
    doc.rect(contentX, ry, leftColsTotalW, rowH, 'F');
    doc.setDrawColor(218, 218, 218);
    doc.setLineWidth(0.14);
    doc.line(contentX, ry + rowH, contentX + leftColsTotalW, ry + rowH);

    // Derecha (columnas dinámicas de talles): gris clarito limpio con grilla fina como Sheets
    for (let s = 0; s < sizeGrid.colCount; s++) {
      const sx = sizeX0 + s * sizeColW;
      doc.setFillColor(isAlt ? 229 : 241, isAlt ? 229 : 241, isAlt ? 229 : 241);
      doc.setDrawColor(202, 202, 202);
      doc.setLineWidth(0.14);
      doc.rect(sx, ry, sizeColW, rowH, 'FD');
    }

    const singleLineTextY = ry + rowH * 0.5 + 0.8;
    doc.setTextColor(17, 17, 17);

    // 0: COD.
    let colX = contentX;
    drawWrappedCell(codeLines, colX + 0.9, ry, rowH, 6.2, true);
    colX += colWidths[0];

    // 1: DESCRIPCION (completa con salto automático de línea)
    drawWrappedCell(descLines, colX + 1.1, ry, rowH, 6.2, true);
    colX += colWidths[1];

    // 2: COLOR (solo nombre del color, sin código interno)
    if (colorLines.length > 0) {
      doc.setTextColor(38, 38, 38);
      drawWrappedCell(colorLines, colX + 1.0, ry, rowH, 5.7, false);
      doc.setTextColor(17, 17, 17);
    }
    colX += colWidths[2];

    // 3: CANT.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.text(String(item.quantity ?? 0), colX + colWidths[3] / 2, singleLineTextY, { align: 'center' });
    colX += colWidths[3];

    // 4: PRECIO
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.75);
    doc.text(formatQuoteMoneyExcel(item.unitPrice || 0), colX + colWidths[4] - 2.4, singleLineTextY, {
      align: 'right',
    });
    colX += colWidths[4];

    // 5: LOGO (vacío si es 0)
    if (Number(item.logoUnitCost || 0) > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.75);
      doc.text(formatQuoteMoneyExcel(item.logoUnitCost), colX + colWidths[5] - 1.8, singleLineTextY, {
        align: 'right',
      });
    }
    colX += colWidths[5];

    // 6: TOTAL (margen derecho holgado para separar nítidamente de la grilla de talles)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.75);
    doc.text(formatQuoteMoneyExcel(item.totalLine || 0), colX + colWidths[6] - 3.6, singleLineTextY, {
      align: 'right',
    });

    // Columnas dinámicas de talles
    const mappedSizes = mapQuoteLineSizesToCols(item, pricingConfig);
    doc.setFont('helvetica', rIdx === 0 ? 'bold' : 'normal');
    doc.setFontSize(sizeGrid.colCount >= 20 ? 5.6 : 6.2);
    doc.setTextColor(26, 26, 26);
    mappedSizes.forEach((qty, sIdx) => {
      if (qty && qty > 0) {
        const sx = sizeX0 + sIdx * sizeColW;
        doc.text(String(qty), sx + sizeColW / 2, singleLineTextY, { align: 'center' });
      }
    });
  };

  let curBodyY = bodyStartY;
  const totalBodyH = preparedRows.reduce((acc, r) => acc + r.rowH, 0);
  const fitsSinglePage =
    preparedRows.length === 0 ||
    bodyStartY + totalBodyH + totUnitsH + neededFooterH + 2.6 <= bottomLimitY;

  if (fitsSinglePage) {
    preparedRows.forEach((prepared, idx) => {
      drawBodyRow(prepared, idx, curBodyY);
      curBodyY += prepared.rowH;
    });
  } else {
    let idx = 0;
    const page1RowLimitY = bottomLimitY - 2.0;
    while (idx < preparedRows.length) {
      const nextH = preparedRows[idx].rowH;
      if (idx > 0 && curBodyY + nextH > page1RowLimitY) break;
      drawBodyRow(preparedRows[idx], idx, curBodyY);
      curBodyY += nextH;
      idx++;
    }

    // Si todas las filas entraron en página 1 pero no quedó espacio para el pie, abrir página nueva para el pie
    const needsNewPageForRestOrFooter =
      idx < preparedRows.length ||
      curBodyY + totUnitsH + neededFooterH + 2.6 > bottomLimitY;

    if (needsNewPageForRestOrFooter) {
      drawRightVerticalSpine(
        doc,
        spineX,
        topY,
        barW,
        bottomLimitY - topY,
        quote.quoteNumber || '',
        quote.companyName || ''
      );

      while (idx < preparedRows.length) {
        doc.addPage('a4', 'landscape');
        curBodyY = drawQuoteTableHeader(
          doc,
          topY,
          contentX,
          colWidths,
          sizeX0,
          sizeColW,
          hdrRowH,
          sizeGrid
        );

        let drawnOnPage = 0;
        while (idx < preparedRows.length) {
          const remainingAfterThisH = preparedRows
            .slice(idx + 1)
            .reduce((acc, r) => acc + r.rowH, 0);
          const isLastRow = idx === preparedRows.length - 1;
          const limitY =
            isLastRow || remainingAfterThisH === 0
              ? bottomLimitY - neededFooterH - totUnitsH - 3.2
              : bottomLimitY - 2.0;
          if (drawnOnPage > 0 && curBodyY + preparedRows[idx].rowH > limitY) break;
          drawBodyRow(preparedRows[idx], idx, curBodyY);
          curBodyY += preparedRows[idx].rowH;
          idx++;
          drawnOnPage++;
        }

        if (idx < preparedRows.length || curBodyY + totUnitsH + neededFooterH + 2.6 > bottomLimitY) {
          drawRightVerticalSpine(
            doc,
            spineX,
            topY,
            barW,
            bottomLimitY - topY,
            quote.quoteNumber || '',
            quote.companyName || ''
          );
          if (idx >= preparedRows.length) {
            doc.addPage('a4', 'landscape');
            curBodyY = topY + 2;
          }
        }
      }

      if (idx >= preparedRows.length && curBodyY + totUnitsH + neededFooterH + 2.6 > bottomLimitY) {
        doc.addPage('a4', 'landscape');
        curBodyY = topY + 2;
      }
    }
  }

  // === TOTAL UNIDADES BAR (fondo blanco limpio, línea superior gris y base negra nítida) ===
  const totUnitsY = curBodyY;
  doc.setFillColor(255, 255, 255);
  doc.rect(contentX, totUnitsY, contentW, totUnitsH, 'F');
  doc.setDrawColor(120, 120, 120);
  doc.setLineWidth(0.22);
  doc.line(contentX, totUnitsY, contentX + contentW, totUnitsY);
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.38);
  doc.line(contentX, totUnitsY + totUnitsH, contentX + contentW, totUnitsY + totUnitsH);

  const cantColX = contentX + colWidths[0] + colWidths[1] + colWidths[2];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(17, 17, 17);
  doc.text('TOTAL UNIDADES', cantColX - 1.6, totUnitsY + 3.15, { align: 'right' });
  doc.text(String(quote.totalUnits || 0), cantColX + colWidths[3] / 2, totUnitsY + 3.15, {
    align: 'center',
  });

  // === FOOTER BAND (CONDICIONES | TABLA 5 FILAS CON TOTAL AMARILLO | FIRMAS) ===
  const footerY = totUnitsY + totUnitsH + 2.3;
  const footerH = Math.min(neededFooterH, Math.max(24.5, bottomLimitY - footerY));

  // Izquierda: Caja CONDICIONES (#F4F4F4 suave, tipografía regular limpia como Sheets)
  doc.setFillColor(244, 244, 244);
  doc.setDrawColor(204, 204, 204);
  doc.setLineWidth(0.22);
  doc.rect(contentX, footerY, condW, footerH, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.1);
  doc.setTextColor(34, 34, 34);
  doc.text('CONDICIONES:', contentX + 2.4, footerY + 4.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.75);
  doc.setTextColor(34, 34, 34);
  doc.text(splitCond.slice(0, 14), contentX + 2.4, footerY + 7.2, { lineHeightFactor: 1.32 });

  // Centro: Tabla compacta de 5 filas de totales (valores centrados sin desborde jamás)
  const finX = contentX + condW + 6.5;
  const finLabelW = 28.5;
  const finValW = 28.5;
  const finRowH = 4.05;
  const ivaPct = Math.round((quote.ivaRate ?? 0.21) * 1000) / 10;
  const ivaLabel =
    quote.applyIva && ivaPct !== 21 ? `IVA (${ivaPct}%)` : 'IVA';

  const finRows: Array<{ label: string; value: string; isTotal?: boolean }> = [
    { label: 'SUB-TOTAL', value: formatQuoteMoneyExcel(quote.subtotal || 0) },
    {
      label: ivaLabel,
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
    const textMidY = ry + finRowH * 0.69;
    if (row.isTotal) {
      doc.setFillColor(252, 209, 22); // Amarillo oficial Pampero vibrante
      doc.setDrawColor(218, 182, 0);
      doc.setLineWidth(0.2);
      doc.rect(finX, ry, finLabelW + finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(17, 17, 17);
      doc.text(row.label, finX + finLabelW / 2, textMidY, { align: 'center' });
      doc.text(row.value, finX + finLabelW + finValW / 2, textMidY, { align: 'center' });
    } else {
      doc.setFillColor(67, 67, 67);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.18);
      doc.rect(finX, ry, finLabelW, finRowH, 'FD');

      doc.setFillColor(248, 248, 248);
      doc.setDrawColor(204, 204, 204);
      doc.setLineWidth(0.18);
      doc.rect(finX + finLabelW, ry, finValW, finRowH, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.0);
      doc.setTextColor(255, 255, 255);
      doc.text(row.label, finX + finLabelW / 2, textMidY, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.1);
      doc.setTextColor(17, 17, 17);
      if (row.value) {
        doc.text(row.value, finX + finLabelW + finValW / 2, textMidY, { align: 'center' });
      }
    }
  });

  // Derecha: Líneas de firma alineadas con SALDO ENTREGA (exactamente como Google Sheets)
  const sigStartX = finX + finLabelW + finValW + 8.5;
  const sigAvailW = contentRight - sigStartX - 2.0;
  const sigGap = 9.0;
  const sigLineW = Math.min(39.0, (sigAvailW - sigGap) / 2);
  const sigY = footerY + finRows.length * finRowH - 4.0;

  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.26);
  doc.line(sigStartX, sigY, sigStartX + sigLineW, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(17, 17, 17);
  doc.text(sheetHeader.sellerSignatureLabel, sigStartX + sigLineW / 2, sigY + 3.4, { align: 'center' });

  const sig2X = sigStartX + sigLineW + sigGap;
  doc.line(sig2X, sigY, sig2X + sigLineW, sigY);
  doc.text(sheetHeader.clientSignatureLabel, sig2X + sigLineW / 2, sigY + 3.4, { align: 'center' });

  // === FRANJA VERTICAL DERECHA AJUSTADA EXACTAMENTE DESDE EL TOPE HASTA LA BASE DEL PIE ===
  const spineBottomY = Math.max(footerY + footerH, footerY + finRows.length * finRowH);
  drawRightVerticalSpine(
    doc,
    spineX,
    topY,
    barW,
    spineBottomY - topY,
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
