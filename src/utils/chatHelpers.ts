import { EmployeeAccount, InternalChatMessage, InternalChatThread } from '../types';
import { MASTER_ADMIN_EMAIL } from './authInit';
import { fixUtf8Encoding } from './encodingUtils';

function normalizeToken(raw?: string): string {
  return fixUtf8Encoding(String(raw || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Patrones exclusivos de cuentas viejas / fantasma que no pertenecen a ninguna persona ni
 * a las cuentas operativas actuales de sucursal (`Suc. Ciudad`, `Suc. Maipú`, `Suc. Luján`).
 * Solo oculta cuentas legacy del tipo "Ventas Ciudad", "Ventas Maipú", "Ventas Luján" u "Operador ...".
 */
const GHOST_LEGACY_PATTERNS: RegExp[] = [
  /^ventas[._\-\s]+(ciudad|maipu|lujan|centro|pampero|local|suc|sucursal)/,
  /^ventas(ciudad|maipu|lujan|centro)$/,
  /^(ciudad|maipu|lujan)[._\-\s]+(ventas|operador)$/,
  /^operador[._\-\s]+(ciudad|maipu|lujan|centro|pampero|local|suc|sucursal|general)$/,
  /^operador(ciudad|maipu|lujan)$/,
];

export interface ChatAccountCandidate {
  id?: string;
  name?: string;
  email?: string;
  isBranchAccount?: boolean;
  role?: string;
}

/**
 * Devuelve true únicamente si una cuenta/participante del chat es una cuenta fantasma legacy
 * ("Ventas Ciudad", "Ventas Maipú", "Ventas Luján", "Operador Ciudad", etc.) que no pertenece a nadie.
 * IMPORTANTE: Las cuentas activas de sucursal (`Suc. Ciudad`, `Suc. Maipú`, `Suc. Luján`,
 * `isBranchAccount: true`) SIEMPRE permanecen visibles para enviar/recibir mensajes y conservar su historial.
 */
export function isHiddenGhostChatAccount(
  candidate: ChatAccountCandidate | null | undefined,
  _employees?: EmployeeAccount[]
): boolean {
  if (!candidate) return true;

  const cleanEmail = normalizeToken(candidate.email);
  const cleanId = normalizeToken(candidate.id);
  const cleanName = normalizeToken(candidate.name);

  if (cleanEmail === MASTER_ADMIN_EMAIL.toLowerCase() || cleanId === MASTER_ADMIN_EMAIL.toLowerCase()) {
    return false;
  }

  // Verificar únicamente patrones legacy de "Ventas Ciudad / Maipú / Luján" y "Operador ..."
  if (cleanName) {
    const compactName = cleanName.replace(/[^a-z0-9._\-\s]/g, '').trim();
    if (GHOST_LEGACY_PATTERNS.some((rx) => rx.test(compactName))) {
      return true;
    }
  }

  const identifiersToInspect = [cleanEmail, cleanId].filter(Boolean);
  for (const ident of identifiersToInspect) {
    const localPart = ident.includes('@') ? ident.split('@')[0] : ident;
    const compact = localPart.replace(/[^a-z0-9._\-\s]/g, '').trim();
    if (GHOST_LEGACY_PATTERNS.some((rx) => rx.test(compact))) {
      return true;
    }
  }

  return false;
}

/**
 * Filtra los hilos de chat para ocultar conversaciones con cuentas fantasma/de sucursal
 * ("Ventas Ciudad", "Ventas Maipú", etc.) tanto en la lista de conversaciones como en el contador de no leídos.
 */
export function filterVisibleChatThreads(
  threads: InternalChatThread[],
  myKey: string,
  employees?: EmployeeAccount[]
): InternalChatThread[] {
  const normalizedMyKey = normalizeToken(myKey);
  return (threads || []).filter((thread) => {
    const participants = Array.isArray(thread?.participants) ? thread.participants : [];
    const other =
      participants.find((p) => normalizeToken(p?.id) !== normalizedMyKey) || participants[0];
    if (!other) return false;
    return !isHiddenGhostChatAccount(other, employees);
  });
}

export interface ChatMessageSeenStatus {
  seen: boolean;
  seenAt?: string;
}

/**
 * Determina si un mensaje enviado por el usuario actual fue visto ("Visto") por el destinatario,
 * usando `thread.lastReadAt[otherParticipantId]` con fallback seguro para hilos legacy.
 */
export function getChatMessageSeenStatus(
  msg: Pick<InternalChatMessage, 'senderId' | 'createdAt'>,
  thread: Pick<InternalChatThread, 'participantIds' | 'lastReadAt' | 'unreadCounts' | 'lastMessageAt'> | null,
  myKey: string
): ChatMessageSeenStatus {
  const normalizedMyKey = normalizeToken(myKey);
  if (!thread || !normalizedMyKey) return { seen: false };
  if (normalizeToken(msg.senderId) !== normalizedMyKey) return { seen: false };

  const otherIds = (thread.participantIds || []).filter(
    (pid) => pid && normalizeToken(pid) !== normalizedMyKey
  );
  if (otherIds.length === 0) return { seen: false };

  const msgTs = Date.parse(msg.createdAt || '');

  for (const otherId of otherIds) {
    const readAt = thread.lastReadAt?.[otherId];
    if (readAt) {
      const readTs = Date.parse(readAt);
      if (!Number.isNaN(readTs) && (Number.isNaN(msgTs) || readTs + 1000 >= msgTs)) {
        return { seen: true, seenAt: readAt };
      }
      // Explicitly have a lastReadAt older than this message -> NOT seen yet
      continue;
    }

    // Legacy fallback: thread predates `lastReadAt`, only mark seen if recipient unreadCount is strictly 0
    if (
      thread.unreadCounts &&
      Object.prototype.hasOwnProperty.call(thread.unreadCounts, otherId) &&
      Number(thread.unreadCounts[otherId]) === 0
    ) {
      return { seen: true };
    }
  }

  return { seen: false };
}
