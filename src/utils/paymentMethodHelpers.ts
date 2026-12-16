import { PriceQuotePriceMode, QuoteExpectedPaymentMethod } from '../types';

export type PaymentCommercialTier = 'favorable' | 'neutral' | 'financed';

export interface ExpectedPaymentMethodOption {
  value: QuoteExpectedPaymentMethod;
  label: string;
  shortLabel: string;
  commercialTier: PaymentCommercialTier;
  commercialHeadline: string;
  commercialHint: string;
  badgeClass: string;
  panelClass: string;
  crmPaymentLabel: string;
}

export const EXPECTED_PAYMENT_METHOD_OPTIONS: ExpectedPaymentMethodOption[] = [
  {
    value: 'a_definir',
    label: 'A definir con la empresa',
    shortLabel: 'Pago a definir',
    commercialTier: 'neutral',
    commercialHeadline: 'Sin definir',
    commercialHint:
      'Conviene consultar el medio de pago antes de aprobar descuentos adicionales o definir recargos.',
    badgeClass: 'bg-gray-100 text-gray-700 border-gray-200',
    panelClass: 'bg-gray-50 border-gray-200 text-gray-700',
    crmPaymentLabel: '',
  },
  {
    value: 'efectivo',
    label: 'Efectivo',
    shortLabel: 'Efectivo',
    commercialTier: 'favorable',
    commercialHeadline: 'Contado favorable · Permite mayor margen comercial',
    commercialHint:
      'Cobro inmediato sin costo financiero. Apto para evaluar mayor descuento comercial si el volumen lo justifica.',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    panelClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    crmPaymentLabel: 'Efectivo',
  },
  {
    value: 'transferencia',
    label: 'Transferencia bancaria',
    shortLabel: 'Transferencia',
    commercialTier: 'favorable',
    commercialHeadline: 'Contado favorable · Permite evaluar descuento',
    commercialHint:
      'Acreditación rápida sin arancel de tarjeta. Permite sostener precios competitivos o bonificación por volumen.',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    panelClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    crmPaymentLabel: 'Transferencia',
  },
  {
    value: 'cheque_al_dia',
    label: 'Cheque / E-cheq al día',
    shortLabel: 'Cheque al día',
    commercialTier: 'neutral',
    commercialHeadline: 'Estándar · Respetar escala de lista',
    commercialHint:
      'Acreditación sujeta a clearing bancario. Se recomienda mantener la escala comercial estándar sin descuentos extra.',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    panelClass: 'bg-sky-50 border-sky-200 text-sky-900',
    crmPaymentLabel: 'Cheque al día',
  },
  {
    value: 'tarjeta_debito',
    label: 'Tarjeta de Débito',
    shortLabel: 'Débito',
    commercialTier: 'neutral',
    commercialHeadline: 'Estándar · Con comisión bancaria baja',
    commercialHint:
      'Tiene arancel de tarjeta de débito. Mantener precios de escala o contemplar el costo operativo antes de bonificar.',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    panelClass: 'bg-sky-50 border-sky-200 text-sky-900',
    crmPaymentLabel: 'Tarjeta de Débito',
  },
  {
    value: 'cheque_diferido',
    label: 'Cheque / E-cheq diferido (30 / 60 / 90 días)',
    shortLabel: 'Cheque diferido',
    commercialTier: 'financed',
    commercialHeadline: 'Financiado · Evaluar recargo / no dar descuento extra',
    commercialHint:
      'Implica plazo financiero y riesgo de tasa. Revisar si corresponde recargo sobre lista o limitar descuentos adicionales.',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    panelClass: 'bg-amber-50 border-amber-300 text-amber-950',
    crmPaymentLabel: 'Cheque diferido',
  },
  {
    value: 'tarjeta_credito',
    label: 'Tarjeta de Crédito',
    shortLabel: 'Crédito',
    commercialTier: 'financed',
    commercialHeadline: 'Con costo financiero · Evaluar recargo por cuotas',
    commercialHint:
      'Conlleva arancel de tarjeta y costo financiero por cuotas. Evitar descuentos extra y evaluar aumento de valor si hay financiación.',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    panelClass: 'bg-amber-50 border-amber-300 text-amber-950',
    crmPaymentLabel: 'Tarjeta de Crédito',
  },
  {
    value: 'cuenta_corriente',
    label: 'Cuenta Corriente (plazo acordado)',
    shortLabel: 'Cta. Corriente',
    commercialTier: 'financed',
    commercialHeadline: 'Financiado en cuenta · Validar plazo y recargo',
    commercialHint:
      'Requiere financiación de capital de trabajo. Verificar saldo, días de pago acordados y si corresponde ajustar el precio.',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    panelClass: 'bg-amber-50 border-amber-300 text-amber-950',
    crmPaymentLabel: 'Cuenta Corriente',
  },
  {
    value: 'mixto',
    label: 'Mixto (ej. anticipo transferencia + saldo cheque/crédito)',
    shortLabel: 'Pago mixto',
    commercialTier: 'neutral',
    commercialHeadline: 'Combinado · Detallar proporción y plazos',
    commercialHint:
      'Especificar en el detalle cuánto se cobra al contado y cuánto financiado para definir el margen comercial real.',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    panelClass: 'bg-indigo-50 border-indigo-200 text-indigo-900',
    crmPaymentLabel: 'Mixto',
  },
];

const OPTION_MAP = new Map<QuoteExpectedPaymentMethod, ExpectedPaymentMethodOption>(
  EXPECTED_PAYMENT_METHOD_OPTIONS.map((opt) => [opt.value, opt])
);

export function normalizeExpectedPaymentMethod(
  raw?: string | null
): QuoteExpectedPaymentMethod {
  const key = String(raw || '').trim().toLowerCase() as QuoteExpectedPaymentMethod;
  if (OPTION_MAP.has(key)) return key;
  if (!key) return 'a_definir';
  if (key.includes('efectivo')) return 'efectivo';
  if (key.includes('transfer')) return 'transferencia';
  if (key.includes('diferid') || key.includes('30') || key.includes('60') || key.includes('90')) {
    return 'cheque_diferido';
  }
  if (key.includes('cheque') || key.includes('echeq') || key.includes('e-cheq')) {
    return 'cheque_al_dia';
  }
  if (key.includes('debito') || key.includes('débito')) return 'tarjeta_debito';
  if (key.includes('credito') || key.includes('crédito') || key.includes('cuota')) {
    return 'tarjeta_credito';
  }
  if (key.includes('corriente') || key.includes('cta')) return 'cuenta_corriente';
  if (key.includes('mixto')) return 'mixto';
  return 'a_definir';
}

export function getExpectedPaymentOption(
  method?: QuoteExpectedPaymentMethod | string | null
): ExpectedPaymentMethodOption {
  const normalized = normalizeExpectedPaymentMethod(method);
  return OPTION_MAP.get(normalized) || EXPECTED_PAYMENT_METHOD_OPTIONS[0];
}

export function formatExpectedPaymentSummary(
  method?: QuoteExpectedPaymentMethod | string | null,
  notes?: string | null
): string {
  const opt = getExpectedPaymentOption(method);
  const cleanNotes = String(notes || '').trim();
  if (opt.value === 'a_definir') {
    return cleanNotes ? `A definir (${cleanNotes})` : 'A definir';
  }
  return cleanNotes ? `${opt.label} · ${cleanNotes}` : opt.label;
}

export function mapExpectedPaymentToCrmPaymentMethod(
  method?: QuoteExpectedPaymentMethod | string | null
): string {
  return getExpectedPaymentOption(method).crmPaymentLabel;
}

export interface PaymentCommercialEvaluation {
  tier: PaymentCommercialTier;
  level: 'ok' | 'info' | 'warning';
  headline: string;
  message: string;
}

/**
 * Evalúa la combinación entre el medio de pago previsto y el descuento/modo de precio
 * para asistir a ventas y dirección en el análisis comercial.
 */
export function evaluatePaymentCommercialImpact(params: {
  method?: QuoteExpectedPaymentMethod | string | null;
  diffVsScalePct?: number;
  priceMode?: PriceQuotePriceMode;
  notes?: string;
}): PaymentCommercialEvaluation {
  const opt = getExpectedPaymentOption(params.method);
  const diff = Number(params.diffVsScalePct || 0);
  const isDiscountedBelowScale = diff < -0.5;
  const isStrongDiscount = diff <= -5;
  const isListaFinalOrManualSurcharge = params.priceMode === 'lista_final' || diff >= 3;

  if (opt.value === 'a_definir') {
    return {
      tier: 'neutral',
      level: isDiscountedBelowScale ? 'warning' : 'info',
      headline: isDiscountedBelowScale
        ? 'Descuento aplicado sin medio de pago informado'
        : opt.commercialHeadline,
      message: isDiscountedBelowScale
        ? 'Se está cotizando por debajo de la escala sin indicar cómo pagará la empresa. Definí el medio de pago antes de aprobar descuentos.'
        : opt.commercialHint,
    };
  }

  if (opt.commercialTier === 'financed') {
    if (isDiscountedBelowScale) {
      return {
        tier: 'financed',
        level: 'warning',
        headline: 'Alerta comercial: pago financiado con descuento bajo escala',
        message: `${opt.shortLabel} tiene costo financiero/plazo y la cotización está ${Math.abs(diff).toFixed(1)}% por debajo de la escala. Evaluá quitar descuento o aplicar recargo.`,
      };
    }
    if (isListaFinalOrManualSurcharge) {
      return {
        tier: 'financed',
        level: 'ok',
        headline: 'Pago financiado contemplado en precio',
        message: `${opt.shortLabel} con precio en Lista Final o superior a escala (${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%). Margen cubierto frente al costo financiero.`,
      };
    }
    return {
      tier: 'financed',
      level: 'warning',
      headline: opt.commercialHeadline,
      message: `${opt.commercialHint}${params.notes?.trim() ? ` Detalle: ${params.notes.trim()}.` : ''}`,
    };
  }

  if (opt.commercialTier === 'favorable') {
    if (isStrongDiscount) {
      return {
        tier: 'favorable',
        level: 'info',
        headline: `${opt.shortLabel} favorece bonificación (revisar tope de margen)`,
        message: `El pago al contado (${opt.shortLabel}) respalda un descuento comercial, aunque conviene validar la rentabilidad con ${diff.toFixed(1)}% vs escala.`,
      };
    }
    return {
      tier: 'favorable',
      level: 'ok',
      headline: opt.commercialHeadline,
      message: opt.commercialHint,
    };
  }

  // neutral (cheque_al_dia, tarjeta_debito, mixto)
  if (isStrongDiscount) {
    return {
      tier: 'neutral',
      level: 'warning',
      headline: `${opt.shortLabel} con descuento relevante (${diff.toFixed(1)}% vs escala)`,
      message: `Revisar si el costo bancario/plazo de ${opt.shortLabel} permite sostener este descuento o si conviene exigir pago al contado.`,
    };
  }

  return {
    tier: 'neutral',
    level: 'info',
    headline: opt.commercialHeadline,
    message: opt.commercialHint,
  };
}
