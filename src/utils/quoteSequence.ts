import { PriceQuoteRecord, PricingModuleConfig } from '../types';
import { branchMatches } from './rrhhBranches';

/**
 * Normaliza un nombre de sucursal a una clave estable e independiente
 * para la numeración correlativa de presupuestos por sucursal.
 */
export function normalizeBranchSeqKey(rawBranch?: string): string {
  const clean = String(rawBranch || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean || clean === 'todas' || clean === 'todos' || clean === 'general') {
    return 'general';
  }
  if (clean.includes('maip')) return 'maipu';
  if (clean.includes('lujan')) return 'lujan_de_cuyo';
  if (clean.includes('ciudad') || clean === 'mendoza' || clean === 'pampero mendoza') {
    return 'ciudad_de_mendoza';
  }
  return clean.replace(/\s+/g, '_');
}

export function parseQuoteSequenceNumber(quoteNumber?: string | number): number | null {
  const digits = String(quoteNumber ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const parsed = parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function formatQuoteSequenceNumber(seq: number): string {
  const safe = Number.isFinite(seq) && seq > 0 ? Math.floor(seq) : 1;
  return String(safe).padStart(6, '0');
}

/**
 * Obtiene el próximo número correlativo EXCLUSIVO de la sucursal indicada.
 * Nunca se contamina con presupuestos ni modificaciones manuales de otras sucursales.
 */
export function resolveNextQuoteSeqForBranch(
  branchName: string | undefined,
  quotes: PriceQuoteRecord[],
  config: Pick<PricingModuleConfig, 'nextQuoteSeq' | 'nextQuoteSeqByBranch'>
): number {
  const branchKey = normalizeBranchSeqKey(branchName);
  const byBranch = config.nextQuoteSeqByBranch || {};

  // Buscar coincidencia directa o equivalente en nextQuoteSeqByBranch
  let configuredSeq = 0;
  if (typeof byBranch[branchKey] === 'number' && Number.isFinite(byBranch[branchKey])) {
    configuredSeq = Math.max(configuredSeq, Math.floor(byBranch[branchKey]));
  } else {
    for (const [k, val] of Object.entries(byBranch)) {
      if (normalizeBranchSeqKey(k) === branchKey && typeof val === 'number' && Number.isFinite(val)) {
        configuredSeq = Math.max(configuredSeq, Math.floor(val));
      }
    }
  }

  // Calcular máximo SOLO sobre presupuestos de esta sucursal
  let maxExistingInBranch = 0;
  for (const q of quotes) {
    const sameBranch =
      branchKey === 'general'
        ? normalizeBranchSeqKey(q.branch) === 'general'
        : normalizeBranchSeqKey(q.branch) === branchKey ||
          (Boolean(branchName) && Boolean(q.branch) && branchMatches(q.branch, branchName!));
    if (!sameBranch) continue;
    const n = parseQuoteSequenceNumber(q.quoteNumber);
    if (n !== null && n > maxExistingInBranch) {
      maxExistingInBranch = n;
    }
  }

  if (configuredSeq > 0) {
    return Math.max(configuredSeq, maxExistingInBranch + 1);
  }
  if (maxExistingInBranch > 0) {
    return maxExistingInBranch + 1;
  }
  // Primera vez que esta sucursal cotiza sin historial propio: arranca en 1 (o global solo si es 'general')
  return branchKey === 'general' ? Math.max(1, Number(config.nextQuoteSeq || 1)) : 1;
}

/**
 * Actualiza únicamente el contador correlativo de la sucursal del presupuesto guardado,
 * dejando intactos los contadores de las demás sucursales.
 */
export function buildUpdatedQuoteSeqConfig(
  config: PricingModuleConfig,
  branchName: string | undefined,
  usedQuoteNumber: string | number
): PricingModuleConfig {
  const branchKey = normalizeBranchSeqKey(branchName);
  const parsed = parseQuoteSequenceNumber(usedQuoteNumber);
  const currentMap: Record<string, number> = { ...(config.nextQuoteSeqByBranch || {}) };
  const prevBranchSeq = Number(currentMap[branchKey] || 1);
  const nextForBranch = parsed !== null ? Math.max(parsed + 1, prevBranchSeq) : prevBranchSeq + 1;

  currentMap[branchKey] = nextForBranch;

  return {
    ...config,
    nextQuoteSeqByBranch: currentMap,
    // Mantener nextQuoteSeq global solo para retrocompatibilidad si no hay sucursal
    nextQuoteSeq:
      branchKey === 'general'
        ? Math.max(Number(config.nextQuoteSeq || 1), nextForBranch)
        : Number(config.nextQuoteSeq || 1),
  };
}
