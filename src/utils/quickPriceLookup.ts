import { PriceListItem } from '../types';

export interface QuickPriceHistoryEntry {
  itemId: string;
  code: string;
  name: string;
  sector: string;
  lista: number;
  publico: number;
  empresa: number;
  consultedAt: string; // HH:mm
}

export const QUICK_PRICE_HISTORY_STORAGE_KEY = 'pampero_quick_price_history_v1';
export const DEFAULT_MAX_QUICK_HISTORY = 15;

function normSearch(str?: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Busca artículos en la Lista de Precios por código o nombre (insensible a acentos y mayúsculas),
 * priorizando coincidencia exacta de código, luego prefijo de código, luego palabras en nombre.
 */
export function searchQuickPriceItems(
  items: PriceListItem[],
  rawQuery: string,
  options?: {
    hiddenSectors?: Set<string> | string[];
    includeHiddenItems?: boolean;
    limit?: number;
  }
): PriceListItem[] {
  const q = normSearch(rawQuery);
  if (!q) return [];

  const hiddenSet =
    options?.hiddenSectors instanceof Set
      ? options.hiddenSectors
      : new Set<string>(options?.hiddenSectors || []);
  const includeHiddenItems = Boolean(options?.includeHiddenItems);
  const limit = options?.limit ?? 12;
  const tokens = q.split(/\s+/).filter(Boolean);

  const scored: Array<{ item: PriceListItem; score: number }> = [];

  for (const item of items) {
    if (!includeHiddenItems && item.hidden) continue;
    if (hiddenSet.has(item.sector)) continue;

    const codeNorm = normSearch(item.code);
    const nameNorm = normSearch(item.name);
    const combined = `${codeNorm} ${nameNorm}`;

    const matchesAllTokens = tokens.every((tok) => combined.includes(tok));
    if (!matchesAllTokens) continue;

    let score = 0;
    if (codeNorm === q) score = 1000;
    else if (codeNorm.startsWith(q)) score = 700;
    else if (nameNorm.startsWith(q)) score = 500;
    else if (codeNorm.includes(q)) score = 350;
    else if (nameNorm.includes(q)) score = 250;
    else score = 100;

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.item.name || '').localeCompare(b.item.name || '', 'es', { sensitivity: 'base' });
  });

  return scored.slice(0, limit).map((s) => s.item);
}

export function pushQuickPriceHistory(
  current: QuickPriceHistoryEntry[],
  item: PriceListItem,
  maxItems: number = DEFAULT_MAX_QUICK_HISTORY,
  now: Date = new Date()
): QuickPriceHistoryEntry[] {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const entry: QuickPriceHistoryEntry = {
    itemId: item.id,
    code: item.code,
    name: item.name,
    sector: item.sector,
    lista: Number(item.lista) || 0,
    publico: Number(item.publico) || 0,
    empresa: Number(item.empresa) || 0,
    consultedAt: `${hh}:${mm}`,
  };

  const withoutDup = (current || []).filter((h) => h.itemId !== item.id);
  return [entry, ...withoutDup].slice(0, Math.max(1, maxItems));
}

export function removeQuickPriceHistoryItem(
  current: QuickPriceHistoryEntry[],
  itemId: string
): QuickPriceHistoryEntry[] {
  return (current || []).filter((h) => h.itemId !== itemId);
}
