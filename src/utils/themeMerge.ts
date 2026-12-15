import { SiteTextsConfig, ThemeConfig } from '../types';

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

  const mergedSiteTexts: SiteTextsConfig = {
    ...(prevTheme.siteTexts || {}),
    ...(prevTheme.screenTexts || {}),
    ...(remoteTheme?.siteTexts || {}),
    ...(remoteTheme?.screenTexts || {}),
    ...(remoteSiteTexts || {}),
  };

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
