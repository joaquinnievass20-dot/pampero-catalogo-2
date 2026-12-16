/**
 * Strict URL allowlist for Pampero Gran Mendoza Firebase Storage media proxy.
 * Only permits HTTPS downloads from Pampero's own Firebase Storage buckets,
 * preventing any arbitrary host, protocol, credential, or path traversal access.
 */

const ALLOWED_FIREBASE_STORAGE_PREFIXES = [
  '/v0/b/pampero-catalogo.firebasestorage.app/o/',
  '/v0/b/pampero-catalogo.appspot.com/o/',
] as const;

const ALLOWED_GCS_PREFIXES = [
  '/pampero-catalogo.firebasestorage.app/',
  '/pampero-catalogo.appspot.com/',
] as const;

export const MAX_MEDIA_PROXY_BYTES = 15 * 1024 * 1024; // 15 MB safety cap

export function validateAllowedPamperoMediaUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // Reject path traversal patterns in raw or percent-encoded forms
  if (
    pathname.includes('..') ||
    /%2e%2e/i.test(pathname) ||
    pathname.includes('\\') ||
    /%5c/i.test(pathname)
  ) {
    return null;
  }

  if (host === 'firebasestorage.googleapis.com') {
    const allowed = ALLOWED_FIREBASE_STORAGE_PREFIXES.some((prefix) =>
      pathname.startsWith(prefix)
    );
    if (!allowed) return null;
    // Must specify an actual object after /o/
    const afterO = pathname.split('/o/')[1] || '';
    if (!afterO.trim()) return null;
    return parsed.toString();
  }

  if (host === 'storage.googleapis.com') {
    const allowed = ALLOWED_GCS_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    if (!allowed) return null;
    return parsed.toString();
  }

  return null;
}

export function isAllowedMediaContentType(contentType: string | null | undefined): boolean {
  const ct = String(contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!ct) return false;
  if (ct.startsWith('image/')) return true;
  if (ct === 'application/pdf') return true;
  if (ct === 'application/octet-stream') return true;
  return false;
}
