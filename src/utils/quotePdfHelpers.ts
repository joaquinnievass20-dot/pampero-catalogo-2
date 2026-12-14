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
 * Formatea un color sincronizado exclusivamente como "CÓDIGO - NOMBRE" (sin muestra visual de color),
 * evitando discrepancias entre tonos digitales y el color real de la prenda en la cotización.
 */
export function formatQuoteColorText(rawColor: string | undefined | null): string {
  const clean = String(rawColor || '').trim();
  if (!clean) return '';

  const splitMatch = clean.match(/^([A-Za-z]+\d+)\s*[·\-–]\s*(.+)$/);
  if (splitMatch) {
    const [, rawCode, rawName] = splitMatch;
    const resolved = resolveColorDef(rawCode);
    if (resolved.code && resolved.name && resolved.name.toUpperCase() !== resolved.code.toUpperCase()) {
      return `${resolved.code} - ${resolved.name}`;
    }
    return `${rawCode.toUpperCase()} - ${rawName.trim()}`;
  }

  const resolved = resolveColorDef(clean);
  if (resolved.code && resolved.name && resolved.name.toUpperCase() !== resolved.code.toUpperCase()) {
    return `${resolved.code} - ${resolved.name}`;
  }
  return resolved.name || clean;
}

export interface QuoteSyncedColorOption {
  value: string;
  label: string;
  isProductColor: boolean;
}

/**
 * Construye el listado de colores sincronizados para una línea de cotización:
 * prioriza los colores configurados del artículo en Catálogo y luego el diccionario global de colores.
 * Siempre retorna solo código y nombre (sin hex ni bloques de color).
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
    const raw = def.code ? `${def.code} - ${def.name}` : def.name;
    addOption(raw, false);
  });

  return list;
}


