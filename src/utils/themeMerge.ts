import { SiteTextsConfig, ThemeConfig } from '../types';

/**
 * Normalizes legacy user-facing "CRM" text stored in Firestore `siteTexts`
 * to "Gestión" without producing duplicate "Gestión / Gestión".
 */
export function normalizeCrmLabelToGestion(text: string): string {
  if (!text || !/\bCRM\b/i.test(text)) return text;
  let out = text;
  // Deduplicate combined labels like "Gestión / CRM", "Gestión/CRM", "CRM / Gestión", "CRM - Gestión"
  out = out.replace(/Gesti[oó]n\s*[\/\-·]\s*CRM/gi, (m) =>
    m === m.toUpperCase() ? 'GESTIÓN' : 'Gestión'
  );
  out = out.replace(/CRM\s*[\/\-·]\s*Gesti[oó]n/gi, (m) =>
    m === m.toUpperCase() ? 'GESTIÓN' : 'Gestión'
  );
  // Replace standalone CRM tokens while respecting ALL-CAPS vs Title Case
  out = out.replace(/\bCRM\b/g, 'Gestión');
  out = out.replace(/\bcrm\b/g, 'gestión');
  return out;
}

function sanitizeSiteTextsCrmLabels(texts: SiteTextsConfig): SiteTextsConfig {
  const result: SiteTextsConfig = { ...texts };
  for (const key of Object.keys(result) as Array<keyof SiteTextsConfig>) {
    const val = result[key];
    if (typeof val === 'string' && /\bCRM\b/i.test(val)) {
      (result as Record<string, unknown>)[key] = normalizeCrmLabelToGestion(val);
    }
  }
  return result;
}

/**
 * Merges a remote Firestore store configuration (`theme` and top-level `siteTexts`)
 * onto the current theme without stripping valid user colors (such as dark navbar
 * `#18231C` or light Hub backgrounds) and keeping `siteTexts` and `screenTexts` in sync.
 */
export function mergeRemoteStoreTheme(
  prevTheme: ThemeConfig,
  remoteTheme?: Partial<ThemeConfig> | null,
  remoteSiteTexts?: Partial<SiteTextsConfig> | null
): ThemeConfig {
  if (!remoteTheme && !remoteSiteTexts) {
    return prevTheme;
  }

  const mergedSiteTexts: SiteTextsConfig = sanitizeSiteTextsCrmLabels({
    ...(prevTheme.siteTexts || {}),
    ...(prevTheme.screenTexts || {}),
    ...(remoteTheme?.siteTexts || {}),
    ...(remoteTheme?.screenTexts || {}),
    ...(remoteSiteTexts || {}),
  });

  const hasAnySiteTexts = Object.keys(mergedSiteTexts).length > 0;

  return {
    ...prevTheme,
    ...(remoteTheme || {}),
    ...(hasAnySiteTexts
      ? {
          siteTexts: mergedSiteTexts,
          screenTexts: mergedSiteTexts,
        }
      : {}),
  };
}

/**
 * Checks whether two ThemeConfig snapshots differ meaningfully.
 */
export function hasThemeChanged(prevTheme: ThemeConfig, nextTheme: ThemeConfig): boolean {
  return JSON.stringify(prevTheme) !== JSON.stringify(nextTheme);
}

/**
 * Resolves a section-specific color with clean fallback, never blocking valid light or dark hex values.
 */
export function resolveEditableColor(primary?: string, ...fallbacks: (string | undefined)[]): string {
  const candidates = [primary, ...fallbacks];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return '#18231C';
}
