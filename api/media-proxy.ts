import type { IncomingMessage, ServerResponse } from 'http';

const ALLOWED_FIREBASE_STORAGE_PREFIXES = [
  '/v0/b/pampero-catalogo.firebasestorage.app/o/',
  '/v0/b/pampero-catalogo.appspot.com/o/',
] as const;

const ALLOWED_GCS_PREFIXES = [
  '/pampero-catalogo.firebasestorage.app/',
  '/pampero-catalogo.appspot.com/',
] as const;

const MAX_MEDIA_PROXY_BYTES = 15 * 1024 * 1024;

function validateAllowedPamperoMediaUrl(rawUrl: unknown): string | null {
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

function isAllowedMediaContentType(contentType: string | null | undefined): boolean {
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

type VercelRequestLike = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
};

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelRequestLike, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  let rawUrl = '';
  if (req.query && typeof req.query.url === 'string') {
    rawUrl = req.query.url;
  } else if (req.url) {
    try {
      const parsedReqUrl = new URL(req.url, 'https://localhost');
      rawUrl = parsedReqUrl.searchParams.get('url') || '';
    } catch {
      rawUrl = '';
    }
  }

  const safeUrl = validateAllowedPamperoMediaUrl(rawUrl);
  if (!safeUrl) {
    return sendJson(res, 403, { error: 'URL de archivo no autorizada.' });
  }

  try {
    const upstream = await fetch(safeUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok) {
      return sendJson(res, upstream.status === 404 ? 404 : 502, {
        error: `No se pudo descargar el archivo (${upstream.status}).`,
      });
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    if (!isAllowedMediaContentType(contentType)) {
      return sendJson(res, 415, { error: 'Tipo de archivo no admitido.' });
    }

    const declaredLen = Number(upstream.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_MEDIA_PROXY_BYTES) {
      return sendJson(res, 413, { error: 'Archivo demasiado grande para el respaldo.' });
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_MEDIA_PROXY_BYTES) {
      return sendJson(res, 413, { error: 'Tamaño de archivo fuera de rango.' });
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(arrayBuffer.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(Buffer.from(arrayBuffer));
  } catch {
    return sendJson(res, 502, { error: 'No se pudo obtener el archivo desde Firebase Storage.' });
  }
}
