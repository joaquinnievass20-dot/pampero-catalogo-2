export type OnlinePresenceCategory = 'admin' | 'encargado' | 'sucursal' | 'colaborador';

export interface OnlinePresenceRecord {
  sessionId: string;
  userId?: string;
  userName: string;
  userEmail: string;
  category: OnlinePresenceCategory;
  roleLabel: string;
  branch?: string;
  activeView: string;
  activeViewLabel: string;
  activeOperatorName?: string;
  lastSeenAt: string; // ISO timestamp
  lastSeenMs: number;
  deviceType?: 'desktop' | 'mobile';
}

export const ONLINE_PRESENCE_TTL_MS = 95_000; // 95s window (heartbeat every 35s)

const VIEW_LABELS: Record<string, string> = {
  hub: 'Hub Principal',
  sales: 'Módulo Venta',
  crm: 'Gestión / CRM',
  costs: 'Módulo Costos',
  finance: 'Módulo Finanzas',
  accounting: 'Módulo Contabilidad',
  pricing: 'Precios & Cotizador',
  rrhh: 'Recursos Humanos',
  dashboards: 'Centro de Tableros',
  contacts: 'Contactos',
  admin: 'Panel de Control',
  catalog: 'Catálogo Público',
  landing: 'Inicio Público',
  lookbook: 'Lookbook',
};

export function resolvePresenceViewLabel(viewMode?: string): string {
  const key = String(viewMode || '').trim().toLowerCase();
  return VIEW_LABELS[key] || (key ? key.toUpperCase() : 'Sistema Interno');
}

export function classifyPresenceCategory(input: {
  role?: string;
  sellerRole?: string;
  isBranchAccount?: boolean;
  email?: string;
  name?: string;
  activeOperatorName?: string;
}): { category: OnlinePresenceCategory; roleLabel: string } {
  const role = String(input.role || '').toLowerCase().trim();
  const sellerRole = String(input.sellerRole || '').toLowerCase().trim();
  const email = String(input.email || '').toLowerCase().trim();
  const name = String(input.name || '').toLowerCase().trim();

  if (role === 'admin' || sellerRole === 'admin') {
    return { category: 'admin', roleLabel: 'Administrador' };
  }
  if (sellerRole === 'encargado' || role === 'encargado') {
    return { category: 'encargado', roleLabel: 'Encargado' };
  }
  const looksLikeBranchAccount =
    Boolean(input.isBranchAccount) ||
    sellerRole === 'sucursal' ||
    /\b(sucursal|local|maipu|maipú|ciudad|lujan|luján|caja|mostrador)\b/i.test(name) ||
    /^(maipu|ciudad|lujan|sucursal|local)/i.test(email);

  if (looksLikeBranchAccount) {
    return {
      category: 'sucursal',
      roleLabel: input.activeOperatorName
        ? `Sucursal (${input.activeOperatorName})`
        : 'Cuenta de Sucursal',
    };
  }
  return { category: 'colaborador', roleLabel: 'Colaborador' };
}

/**
 * Filtra sesiones realmente activas dentro del TTL y ordena por jerarquía + última actividad.
 */
export function filterActiveOnlinePresence(
  records: OnlinePresenceRecord[],
  nowMs: number = Date.now(),
  ttlMs: number = ONLINE_PRESENCE_TTL_MS
): OnlinePresenceRecord[] {
  const priority: Record<OnlinePresenceCategory, number> = {
    admin: 0,
    encargado: 1,
    sucursal: 2,
    colaborador: 3,
  };

  return records
    .filter((r) => {
      const seenMs =
        typeof r.lastSeenMs === 'number' && !isNaN(r.lastSeenMs)
          ? r.lastSeenMs
          : Date.parse(r.lastSeenAt || '');
      if (isNaN(seenMs)) return false;
      return nowMs - seenMs <= ttlMs;
    })
    .sort((a, b) => {
      const pDiff = (priority[a.category] ?? 9) - (priority[b.category] ?? 9);
      if (pDiff !== 0) return pDiff;
      return (b.lastSeenMs || 0) - (a.lastSeenMs || 0);
    });
}

export function summarizeOnlinePresenceByCategory(
  activeRecords: OnlinePresenceRecord[]
): Record<OnlinePresenceCategory, number> & { total: number } {
  const counts = {
    total: activeRecords.length,
    admin: 0,
    encargado: 0,
    sucursal: 0,
    colaborador: 0,
  };
  for (const r of activeRecords) {
    if (r.category in counts) {
      counts[r.category] += 1;
    }
  }
  return counts;
}

export function formatPresenceRelativeTime(
  lastSeenMs: number,
  nowMs: number = Date.now()
): string {
  const diffSec = Math.max(0, Math.round((nowMs - lastSeenMs) / 1000));
  if (diffSec <= 40) return 'Activo ahora';
  if (diffSec < 60) return `Hace ${diffSec}s`;
  const mins = Math.round(diffSec / 60);
  return `Hace ${mins} min`;
}
