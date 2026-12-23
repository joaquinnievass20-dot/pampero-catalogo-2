import { PriceQuoteLineItem, Product } from '../types';
import { getSavedColorCodes, resolveColorDef } from './colorUtils';

/**
 * Filtra exclusivamente las filas que tienen contenido real (código, descripción,
 * cantidad o total), evitando imprimir filas vacías de relleno.
 */
export function getPopulatedQuoteItems(
  items: PriceQuoteLineItem[] | undefined | null
): PriceQuoteLineItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => {
    if (!item) return false;
    const hasCode = String(item.code || '').trim().length > 0;
    const hasName = String(item.name || '').trim().length > 0;
    const hasQty = Number(item.quantity) > 0;
    const hasTotal = Number(item.totalLine) > 0;
    return hasCode || hasName || hasQty || hasTotal;
  });
}

/**
 * Quita ceros a la izquierda innecesarios en números puramente numéricos
 * (ej. "000035" -> "35", "001076" -> "1076"), preservando alfanuméricos.
 */
export function formatCompactQuoteNumber(quoteNumber: string | undefined | null): string {
  const raw = String(quoteNumber || '').trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) {
    const stripped = raw.replace(/^0+/, '');
    return stripped || '0';
  }
  return raw;
}

/**
 * Construye el texto vertical que se imprime bien visible en la franja gris oscura
 * derecha del presupuesto (ej. "35 - ILREP" o "1076 - CAVAGNARO").
 */
export function buildVerticalSpineLabel(
  quoteNumber: string | undefined | null,
  companyName: string | undefined | null,
  maxChars = 28
): string {
  const num = formatCompactQuoteNumber(quoteNumber);
  const comp = String(companyName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

  let combined = '';
  if (num && comp) {
    combined = `${num} - ${comp}`;
  } else if (num) {
    combined = num;
  } else if (comp) {
    combined = comp;
  }

  if (combined.length <= maxChars) return combined;
  return combined.slice(0, maxChars).trimEnd();
}

/**
 * Separa la etiqueta vertical en sus caracteres individuales (conservando espacios
 * cortos como separadores visuales entre número, guión y palabras).
 */
export function buildVerticalSpineChars(
  quoteNumber: string | undefined | null,
  companyName: string | undefined | null,
  maxChars = 28
): string[] {
  const label = buildVerticalSpineLabel(quoteNumber, companyName, maxChars);
  if (!label) return [];
  return Array.from(label);
}

/**
 * Formatea importes en pesos argentinos al estilo planilla Excel de Pampero:
 * muestra centavos si el monto no es entero ("$ 26.142,72") o entero limpio ("$ 28.296").
 */
export function formatQuoteMoneyExcel(amount: number | undefined | null): string {
  const val = Number(amount) || 0;
  const rounded2 = Math.round(val * 100) / 100;
  const hasCents = Math.abs(rounded2 - Math.round(rounded2)) > 0.001;
  return `$ ${rounded2.toLocaleString('es-AR', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

/**
 * Formatea fecha ISO YYYY-MM-DD a DD/MM/YY (o DD/MM/YYYY si se solicita),
 * coincidiendo con la planilla impresa de referencia.
 */
export function formatQuoteDateShort(dateIso: string | undefined | null): string {
  const raw = String(dateIso || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return raw;
  const [, yyyy, mm, dd] = match;
  return `${dd}/${mm}/${yyyy.slice(2)}`;
}

/**
 * Inyecta dinámicamente la vigencia actual si el texto de condiciones contiene
 * el marcador vacío "Validez de la oferta: .", replicando la fórmula de Google Sheets.
 */
export function resolveQuoteConditionsText(
  conditionsText: string | undefined | null,
  fallbackDefault: string,
  validityText: string | undefined | null
): string {
  const base = String(conditionsText || '').trim() || fallbackDefault;
  const validity = String(validityText || '').trim() || '15 días';
  return base.replace(/Validez de la oferta:\s*\./gi, `Validez de la oferta: ${validity}.`);
}

/**
 * Combina el nombre del vendedor y la sucursal de forma compacta para la fila
 * "HECHO POR:" de la cabecera de 4 filas estilo Google Sheets.
 */
export function formatQuoteHeaderMaker(
  createdBySeller: string | undefined | null,
  compactBranch: string | undefined | null
): string {
  const seller = String(createdBySeller || '').trim().toUpperCase();
  const branch = String(compactBranch || '').trim().toUpperCase();
  if (seller && branch) {
    if (seller.includes(branch)) return seller;
    return `${seller} · ${branch}`;
  }
  return seller || branch || '';
}

/**
 * Formatea el color del artículo mostrando ÚNICAMENTE el nombre limpio del color
 * (sin código interno como "A1 -" o "C4 -", ni bloques visuales de color),
 * para optimizar espacio en el presupuesto y hacerlo claro para el cliente.
 */
export function formatQuoteColorText(rawColor: string | undefined | null): string {
  const clean = String(rawColor || '').trim();
  if (!clean) return '';

  // 1. Si viene en formato "CÓDIGO - NOMBRE" (ej. "A1 - Beige", "C4 · Azul Francia", "01 - Marino")
  const splitMatch = clean.match(/^(?:[A-Za-z]{1,3}\d{1,3}|\d{1,3})\s*[·\-–:]\s*(.+)$/);
  if (splitMatch) {
    const rawName = splitMatch[1].trim();
    if (rawName) return rawName;
  }

  // 2. Si viene solo como código interno (ej. "C4", "C8", "A1"), resolver al nombre humano del catálogo
  if (/^[A-Za-z]{1,3}\d{1,3}$/i.test(clean)) {
    const resolved = resolveColorDef(clean);
    if (resolved.name && resolved.name.toUpperCase() !== clean.toUpperCase()) {
      return resolved.name.trim();
    }
    return clean;
  }

  // 3. Ya es un nombre limpio (ej. "Beige", "Azul Francia") -> conservarlo tal cual
  return clean;
}

export interface QuoteSyncedColorOption {
  value: string;
  label: string;
  isProductColor: boolean;
}

/**
 * Construye el listado de colores sincronizados para una línea de cotización:
 * prioriza los colores configurados del artículo en Catálogo y luego el diccionario global de colores.
 * Siempre retorna únicamente el nombre del color (sin códigos internos ni bloques de color).
 */
export function buildSyncedColorOptionsForLine(
  lineCode: string | undefined | null,
  lineName: string | undefined | null,
  products: Product[] | undefined | null
): QuoteSyncedColorOption[] {
  const catalogDefs = getSavedColorCodes();
  const list: QuoteSyncedColorOption[] = [];
  const seen = new Set<string>();

  const addOption = (rawVal: string, isProductColor: boolean) => {
    const formatted = formatQuoteColorText(rawVal);
    if (!formatted) return;
    const key = formatted.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ value: formatted, label: formatted, isProductColor });
  };

  const codeClean = String(lineCode || '').trim().toLowerCase();
  const nameClean = String(lineName || '').trim().toLowerCase();
  const matchedProduct = Array.isArray(products)
    ? products.find((p) => {
        const pCode = String(p.code || '').trim().toLowerCase();
        const pName = String(p.name || '').trim().toLowerCase();
        return (codeClean && pCode === codeClean) || (nameClean && pName === nameClean);
      })
    : undefined;

  if (matchedProduct) {
    const productColors: string[] = [
      ...(Array.isArray(matchedProduct.availableColors) ? matchedProduct.availableColors : []),
      ...(matchedProduct.imagesByColor ? Object.keys(matchedProduct.imagesByColor) : []),
    ];
    productColors.forEach((c) => {
      if (String(c || '').trim().toLowerCase() !== 'estándar') {
        addOption(c, true);
      }
    });
  }

  catalogDefs.forEach((def) => {
    const raw = def.name || def.code;
    addOption(raw, false);
  });

  return list;
}

export interface AutoQuotePdfColumnsLayout {
  /** Anchos en mm para [COD., DESCRIPCION, COLOR, CANT., PRECIO, LOGO, TOTAL] */
  colWidths: [number, number, number, number, number, number, number];
  leftColsTotalW: number;
  sizeColsTotalW: number;
  sizeColW: number;
}

/**
 * Calcula automáticamente el ancho óptimo (en mm) de COD., DESCRIPCION, COLOR y columnas numéricas
 * según el contenido real de las filas del presupuesto, evitando recortes en artículos largos
 * sin sacrificar la legibilidad de precios ni de la grilla dinámica de talles.
 */
export function computeAutoQuotePdfColWidths(params: {
  items: PriceQuoteLineItem[];
  contentW: number;
  sizeColCount: number;
  measureTextMm?: (text: string, fontPt: number, bold: boolean) => number;
}): AutoQuotePdfColumnsLayout {
  const { items, contentW, sizeColCount } = params;
  const safeSizeCols = Math.max(1, Number(sizeColCount) || 17);
  const measure =
    params.measureTextMm ||
    ((text: string, fontPt: number, bold: boolean) =>
      String(text || '').length * fontPt * (bold ? 0.245 : 0.22));

  const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

  const populated = getPopulatedQuoteItems(items);

  // 1. Columnas numéricas ajustadas automáticamente al contenido real
  let maxCantW = measure('CANT.', 6.2, true);
  let maxPrecioW = measure('PRECIO', 6.2, true);
  let maxLogoW = measure('LOGO', 6.2, true);
  let maxTotalW = measure('TOTAL', 6.2, true);
  let hasAnyLogo = false;

  populated.forEach((it) => {
    maxCantW = Math.max(maxCantW, measure(String(it.quantity ?? 0), 6.6, true));
    maxPrecioW = Math.max(maxPrecioW, measure(formatQuoteMoneyExcel(it.unitPrice || 0), 5.8, true));
    if (Number(it.logoUnitCost || 0) > 0) {
      hasAnyLogo = true;
      maxLogoW = Math.max(maxLogoW, measure(formatQuoteMoneyExcel(it.logoUnitCost), 5.8, false));
    }
    maxTotalW = Math.max(maxTotalW, measure(formatQuoteMoneyExcel(it.totalLine || 0), 5.8, true));
  });

  const cantW = clamp(maxCantW + 2.8, 9.5, 13.0);
  const precioW = clamp(maxPrecioW + 4.4, 17.5, 22.5);
  const logoW = hasAnyLogo ? clamp(maxLogoW + 3.8, 11.5, 17.5) : 9.5;
  const totalW = clamp(maxTotalW + 5.8, 21.0, 26.5);
  const numericColsW = cantW + precioW + logoW + totalW;

  // 2. Presupuesto de ancho para la grilla de talles (preferido vs mínimo seguro)
  const minSizeColW = safeSizeCols >= 21 ? 4.15 : safeSizeCols >= 19 ? 4.35 : 4.65;
  const preferredSizeColW = safeSizeCols >= 21 ? 4.45 : safeSizeCols >= 19 ? 4.75 : 5.15;
  const minSizeColsTotalW = safeSizeCols * minSizeColW;
  let sizeColsTotalW = safeSizeCols * preferredSizeColW;

  // 3. Medición real de COD., DESCRIPCION y COLOR (solo nombre limpio, sin códigos)
  let maxCodeW = measure('COD.', 6.2, true);
  let maxDescW = measure('DESCRIPCION', 6.2, true);
  let maxColorW = measure('COLOR', 6.2, true);
  let hasAnyColor = false;

  populated.forEach((it) => {
    const codeTxt = String(it.code || '').trim();
    if (codeTxt) {
      maxCodeW = Math.max(maxCodeW, measure(codeTxt, 6.3, true));
    }
    const descTxt = String(it.name || '').trim().toUpperCase();
    if (descTxt) {
      maxDescW = Math.max(maxDescW, measure(descTxt, 6.3, true));
    }
    const colorTxt = formatQuoteColorText(it.color).toUpperCase();
    if (colorTxt) {
      hasAnyColor = true;
      maxColorW = Math.max(maxColorW, measure(colorTxt, 5.7, false));
    }
  });

  const codeW = clamp(maxCodeW + 3.0, 12.5, 23.5);
  const colorW = hasAnyColor ? clamp(maxColorW + 3.2, 14.0, 27.5) : 12.5;

  // 4. Todo el espacio restante va directo a DESCRIPCION; si un artículo es largo,
  //    se puede tomar un poco de aire de la grilla de talles respetando minSizeColW.
  let textPoolW = contentW - sizeColsTotalW - numericColsW;
  let descW = textPoolW - codeW - colorW;
  const neededDescW = maxDescW + 3.8;

  if (neededDescW > descW && sizeColsTotalW > minSizeColsTotalW) {
    const borrowable = sizeColsTotalW - minSizeColsTotalW;
    const extra = Math.min(borrowable, neededDescW - descW);
    sizeColsTotalW -= extra;
    descW += extra;
  }

  // Asegurar mínimo saludable para DESCRIPCION incluso con muchas columnas de talle
  if (descW < 58 && sizeColsTotalW > minSizeColsTotalW) {
    const extra = Math.min(sizeColsTotalW - minSizeColsTotalW, 58 - descW);
    sizeColsTotalW -= extra;
    descW += extra;
  }

  const colWidths: [number, number, number, number, number, number, number] = [
    codeW,
    Math.max(48, descW),
    colorW,
    cantW,
    precioW,
    logoW,
    totalW,
  ];
  const leftColsTotalW = colWidths.reduce((a, b) => a + b, 0);
  const finalSizeColsTotalW = Math.max(20, contentW - leftColsTotalW);
  const sizeColW = finalSizeColsTotalW / safeSizeCols;

  return {
    colWidths,
    leftColsTotalW,
    sizeColsTotalW: finalSizeColsTotalW,
    sizeColW,
  };
}



