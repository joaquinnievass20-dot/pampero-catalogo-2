import type { PriceQuotePriceMode, PriceQuoteRecord } from '../types';

export interface QuoteIvaSummary {
  /** True si la cotización tiene IVA discriminado/sumado (applyIva === true). */
  hasIva: boolean;
  /** Alícuota porcentual (ej: 21 o 10.5). 0 cuando hasIva es false. */
  ivaPct: number;
  /** Monto de IVA calculado en ARS. */
  ivaAmount: number;
  /** Etiqueta corta principal para badges: "CON IVA 21%" o "SIN IVA". */
  shortLabel: string;
  /** Etiqueta descriptiva para tooltips o subtítulos. */
  detailLabel: string;
  /** Clases Tailwind de alto contraste para el badge de estado IVA. */
  badgeClass: string;
  /** True si la tarifa seleccionada parte de Precio Lista (que habitualmente ya trae IVA) y además se tildó Discriminar IVA. */
  possibleDoubleIvaWarning: boolean;
}

const GROSS_LISTA_PRICE_MODES: ReadonlySet<PriceQuotePriceMode> = new Set<PriceQuotePriceMode>([
  'lista_final',
  'lista_menos_5',
  'lista_menos_10',
  'lista_menos_15',
  'lista_menos_20',
  'lista_menos_pct',
]);

/**
 * Normaliza el porcentaje de IVA (ej. 0.21 -> 21, 0.105 -> 10.5).
 */
export function formatIvaPercentNumber(ivaRate?: number): number {
  const raw = Number(ivaRate ?? 0.21);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.round(raw * 1000) / 10;
}

/**
 * Resuelve de forma consistente en todo el Cotizador y Gestión si una cotización
 * incluye IVA discriminado o fue armada SIN IVA.
 */
export function resolveQuoteIvaSummary(
  quote: Pick<PriceQuoteRecord, 'applyIva' | 'ivaRate' | 'ivaAmount' | 'subtotal' | 'priceMode'>
): QuoteIvaSummary {
  const applyIva = Boolean(quote.applyIva);
  const ivaPct = applyIva ? formatIvaPercentNumber(quote.ivaRate ?? 0.21) : 0;
  const computedIvaAmount = applyIva
    ? Number.isFinite(Number(quote.ivaAmount)) && Number(quote.ivaAmount) > 0
      ? Math.round(Number(quote.ivaAmount))
      : Math.round((Number(quote.subtotal) || 0) * (Number(quote.ivaRate ?? 0.21) || 0))
    : 0;

  const pctStr = ivaPct > 0 ? `${String(ivaPct).replace('.', ',')}%` : '21%';

  if (applyIva) {
    return {
      hasIva: true,
      ivaPct,
      ivaAmount: computedIvaAmount,
      shortLabel: `CON IVA ${pctStr}`,
      detailLabel: `IVA ${pctStr} incluido`,
      badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-400',
      possibleDoubleIvaWarning: Boolean(
        quote.priceMode && GROSS_LISTA_PRICE_MODES.has(quote.priceMode)
      ),
    };
  }

  return {
    hasIva: false,
    ivaPct: 0,
    ivaAmount: 0,
    shortLabel: 'SIN IVA',
    detailLabel: 'IVA no incluido (neto)',
    badgeClass: 'bg-red-50 text-red-800 border-red-300',
    possibleDoubleIvaWarning: false,
  };
}
