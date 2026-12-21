import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChatParticipantInfo,
  ChatParticipantRole,
  EmployeeAccount,
  InternalChatMessage,
  InternalChatThread,
  RegisteredUser,
  ThemeConfig,
  UserSession,
} from '../types';
import {
  ensureDirectChatThread,
  getChatParticipantInfoFromSession,
  getChatParticipantKey,
  markChatThreadRead,
  sendInternalChatMessage,
  subscribeToChatMessages,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  uploadImageToStorage,
} from '../services/firebase';
import { compressImage } from '../utils/imageCompressor';
import { fixUtf8Encoding } from '../utils/encodingUtils';
import {
  filterVisibleChatThreads,
  getChatMessageSeenStatus,
  isHiddenGhostChatAccount,
} from '../utils/chatHelpers';
import {
  Building2,
  Check,
  CheckCheck,
  ChevronLeft,
  ImagePlus,
  Loader2,
  Maximize2,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { ContextualHelpTriggerButton } from './shared/ContextualHelpContext';

interface InternalChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  userSession: UserSession | null;
  threads: InternalChatThread[];
  initialThreadId?: string | null;
  theme?: ThemeConfig;
}

const ROLE_META: Record<
  ChatParticipantRole,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  admin: {
    label: 'Administrador',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: ShieldCheck,
  },
  employee: {
    label: 'Colaborador',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    icon: Users,
  },
  client: {
    label: 'Cliente',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    icon: Building2,
  },
};

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return timeStr;
  return `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${timeStr}`;
}

export const InternalChatModal: React.FC<InternalChatModalProps> = ({
  isOpen,
  onClose,
  userSession,
  threads,
  initialThreadId = null,
  theme,
}) => {
  const me = useMemo(() => getChatParticipantInfoFromSession(userSession), [userSession]);
  const myKey = me.id;
  const st = theme?.siteTexts;

  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>([]);
  const [employees, setEmployees] = useState<EmployeeAccount[]>([]);
  const [leftTab, setLeftTab] = useState<'chats' | 'directory'>('chats');
  const [roleFilter, setRoleFilter] = useState<'all' | ChatParticipantRole>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(initialThreadId);
  const [localThreadDraft, setLocalThreadDraft] = useState<InternalChatThread | null>(null);
  const [messages, setMessages] = useState<InternalChatMessage[]>([]);
  const [messageText, setMessageText] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Image attachment & lightbox states
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [pendingImagePreview, setPendingImagePreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name?: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const unsubUsers = subscribeToFirestoreUsers((list) => {
      setRegisteredUsers(Array.isArray(list) ? list : []);
    });
    const unsubEmps = subscribeToFirestoreEmployees((list) => {
      setEmployees(Array.isArray(list) ? list : []);
    });
    return () => {
      unsubUsers();
      unsubEmps();
    };
  }, [isOpen]);

  // Revoke object URL on cleanup / image change
  useEffect(() => {
    return () => {
      if (pendingImagePreview && pendingImagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(pendingImagePreview);
      }
    };
  }, [pendingImagePreview]);

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  // Hide threads with ghost/branch accounts ("Ventas Ciudad", "Ventas Maipú", etc.)
  const visibleThreads = useMemo(
    () => filterVisibleChatThreads(threads, myKey, employees),
    [threads, myKey, employees]
  );

  useEffect(() => {
    if (isOpen && initialThreadId) {
      const existsInVisible = visibleThreads.some((t) => t.id === initialThreadId);
      if (existsInVisible || localThreadDraft?.id === initialThreadId) {
        setActiveThreadId(initialThreadId);
        setLeftTab('chats');
      }
    } else if (isOpen && !activeThreadId && visibleThreads.length > 0) {
      setActiveThreadId(visibleThreads[0].id);
    } else if (
      isOpen &&
      activeThreadId &&
      !visibleThreads.some((t) => t.id === activeThreadId) &&
      localThreadDraft?.id !== activeThreadId
    ) {
      setActiveThreadId(visibleThreads[0]?.id || null);
    }
  }, [isOpen, initialThreadId, visibleThreads, activeThreadId, localThreadDraft]);

  const activeThread = useMemo(() => {
    if (!activeThreadId) return null;
    return (
      visibleThreads.find((t) => t.id === activeThreadId) ||
      (localThreadDraft?.id === activeThreadId ? localThreadDraft : null)
    );
  }, [activeThreadId, visibleThreads, localThreadDraft]);

  useEffect(() => {
    if (!isOpen || !activeThreadId) {
      setMessages([]);
      return;
    }
    const unsub = subscribeToChatMessages(activeThreadId, (list) => {
      setMessages(list);
    });
    markChatThreadRead(activeThreadId, myKey);
    return () => unsub();
  }, [isOpen, activeThreadId, myKey]);

  useEffect(() => {
    if (!isOpen || !activeThread) return;
    const unreadCount = Number(activeThread.unreadCounts?.[myKey] || 0);
    const lastMsgFromOther =
      Boolean(activeThread.lastMessageAt) && activeThread.lastSenderId !== myKey;
    const myLastRead = activeThread.lastReadAt?.[myKey];
    const hasNewIncoming =
      lastMsgFromOther &&
      (!myLastRead || Date.parse(myLastRead) < Date.parse(activeThread.lastMessageAt || ''));

    if (unreadCount > 0 || hasNewIncoming) {
      markChatThreadRead(activeThread.id, myKey);
    }
  }, [isOpen, activeThread, myKey, messages.length]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length, activeThreadId]);

  // Unified contacts directory grouped by Administradores, Colaboradores, Clientes
  // Explicitly excludes branch/ghost accounts ("Ventas Ciudad", "Ventas Maipú", etc.)
  const directoryContacts: ChatParticipantInfo[] = useMemo(() => {
    const map = new Map<string, ChatParticipantInfo>();

    const upsert = (item: ChatParticipantInfo, isBranchAccount?: boolean) => {
      const k = getChatParticipantKey(item);
      if (!k || k === myKey) return;
      if (
        isHiddenGhostChatAccount(
          {
            id: k,
            name: item.name,
            email: item.email,
            role: item.role,
            isBranchAccount,
          },
          employees
        )
      ) {
        return;
      }
      const existing = map.get(k);
      if (!existing || existing.role === 'client') {
        map.set(k, { ...item, id: k });
      }
    };

    // Master Admin always reachable
    upsert({
      id: 'joaquinnievass20@gmail.com',
      name: 'Joaquín Nievas',
      email: 'joaquinnievass20@gmail.com',
      role: 'admin',
      subLabel: 'Administrador General',
    });

    employees.forEach((emp) => {
      if (emp.active === false) return;
      const isEmpAdmin = emp.sellerRole === 'admin' && !emp.isBranchAccount;
      const displayName = fixUtf8Encoding(
        emp.sellerName || emp.name || emp.email?.split('@')[0] || 'Colaborador'
      );
      const roleTag = emp.isBranchAccount
        ? 'Sucursal'
        : emp.sellerRole === 'encargado'
        ? 'Encargado'
        : isEmpAdmin
        ? 'Administrador'
        : 'Colaborador';
      upsert(
        {
          id: getChatParticipantKey(emp),
          name: displayName,
          email: emp.email,
          role: isEmpAdmin ? 'admin' : 'employee',
          subLabel: `${roleTag}${emp.branch ? ` · ${fixUtf8Encoding(emp.branch)}` : ''}`,
        },
        Boolean(emp.isBranchAccount)
      );
    });

    registeredUsers.forEach((u) => {
      if (u.status === 'suspended') return;
      const uRole: ChatParticipantRole =
        (u.role === 'admin' || u.type === 'admin') && !u.isBranchAccount
          ? 'admin'
          : u.role === 'employee' || u.type === 'empleado' || u.type === 'vendedor' || u.isBranchAccount
          ? 'employee'
          : 'client';
      const displayName =
        u.type === 'empresa' && u.name
          ? u.name
          : u.name || u.repName || u.email?.split('@')[0] || 'Usuario';
      const sub =
        u.isBranchAccount
          ? `Sucursal${u.branch ? ` · ${fixUtf8Encoding(u.branch)}` : ''}`
          : uRole === 'admin'
          ? 'Administrador'
          : uRole === 'employee'
          ? `${u.sellerRole === 'encargado' ? 'Encargado' : 'Colaborador'}${u.branch ? ` · ${fixUtf8Encoding(u.branch)}` : ''}`
          : u.type === 'empresa'
          ? `Empresa${u.repName ? ` · ${fixUtf8Encoding(u.repName)}` : ''}`
          : 'Cliente Consumidor Final';

      upsert(
        {
          id: getChatParticipantKey(u),
          name: fixUtf8Encoding(displayName),
          email: u.email,
          role: uRole,
          subLabel: sub,
        },
        Boolean(u.isBranchAccount)
      );
    });

    const roleOrder: Record<ChatParticipantRole, number> = { admin: 0, employee: 1, client: 2 };
    return Array.from(map.values()).sort((a, b) => {
      const ro = roleOrder[a.role] - roleOrder[b.role];
      if (ro !== 0) return ro;
      return a.name.localeCompare(b.name, 'es');
    });
  }, [employees, registeredUsers, myKey]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return directoryContacts.filter((c) => {
      if (roleFilter !== 'all' && c.role !== roleFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.email || '').toLowerCase().includes(q) &&
        !(c.subLabel || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [directoryContacts, roleFilter, searchQuery]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return visibleThreads.filter((t) => {
      const other = t.participants.find((p) => p.id !== myKey) || t.participants[0];
      if (!other) return false;
      if (
        q &&
        !other.name.toLowerCase().includes(q) &&
        !(other.email || '').toLowerCase().includes(q) &&
        !(t.lastMessageText || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleThreads, myKey, searchQuery]);

  const totalUnread = useMemo(
    () => visibleThreads.reduce((acc, t) => acc + (Number(t.unreadCounts?.[myKey]) || 0), 0),
    [visibleThreads, myKey]
  );

  // Identify the latest outgoing message that has been seen so we display a clean "Visto" label on it
  const latestSeenMyMessageId = useMemo(() => {
    if (!activeThread || messages.length === 0) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.senderId === myKey && getChatMessageSeenStatus(m, activeThread, myKey).seen) {
        return m.id;
      }
    }
    return null;
  }, [messages, activeThread, myKey]);

  if (!isOpen || !userSession) return null;

  const getOtherParticipant = (thread: InternalChatThread): ChatParticipantInfo => {
    return (
      thread.participants.find((p) => p.id !== myKey) ||
      thread.participants[0] || { id: 'unknown', name: 'Conversación', role: 'employee' }
    );
  };

  const clearPendingImage = () => {
    if (pendingImagePreview && pendingImagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(pendingImagePreview);
    }
    setPendingImageFile(null);
    setPendingImagePreview(null);
    setUploadError(null);
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  };

  const attachImageFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Seleccioná un archivo de imagen válido (JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('La imagen supera el máximo de 15 MB.');
      return;
    }
    setUploadError(null);
    if (pendingImagePreview && pendingImagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(pendingImagePreview);
    }
    setPendingImageFile(file);
    setPendingImagePreview(URL.createObjectURL(file));
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    attachImageFile(file);
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          attachImageFile(file);
          break;
        }
      }
    }
  };

  const handleStartConversation = async (contact: ChatParticipantInfo) => {
    const thread = await ensureDirectChatThread(me, contact);
    setLocalThreadDraft(thread);
    setActiveThreadId(thread.id);
    setLeftTab('chats');
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread || isSending) return;
    const textToSend = messageText.trim();
    const imageFileToSend = pendingImageFile;
    if (!textToSend && !imageFileToSend) return;

    setUploadError(null);
    setIsSending(true);
    try {
      let uploadedImageUrl: string | undefined;
      let uploadedImageName: string | undefined;

      if (imageFileToSend) {
        uploadedImageName = imageFileToSend.name || 'imagen.jpg';
        try {
          uploadedImageUrl = await uploadImageToStorage(imageFileToSend, 'chat_images');
        } catch {
          // Resilient compressed JPEG data-URL fallback so image sending never blocks
          uploadedImageUrl = await compressImage(imageFileToSend, {
            maxWidth: 1000,
            maxHeight: 1000,
            quality: 0.72,
            format: 'image/jpeg',
          });
        }
      }

      const res = await sendInternalChatMessage(
        activeThread,
        me,
        textToSend,
        uploadedImageUrl
          ? { imageUrl: uploadedImageUrl, imageName: uploadedImageName }
          : undefined
      );
      if (res.success) {
        setMessageText('');
        clearPendingImage();
      } else {
        setUploadError(res.error || 'No se pudo enviar el mensaje. Intentá nuevamente.');
      }
    } catch (err: any) {
      setUploadError(err?.message || 'Error al subir la imagen.');
    } finally {
      setIsSending(false);
    }
  };

  const activeOther = activeThread ? getOtherParticipant(activeThread) : null;
  const activeOtherMeta = activeOther ? ROLE_META[activeOther.role] : null;

  const chatHeaderBg = theme?.chatHeaderBgColor || theme?.primaryColor || '#18231C';
  const chatHeaderText = theme?.chatHeaderTextColor || '#FFFFFF';
  const chatAccent = theme?.chatAccentColor || theme?.accentColor || '#FDB813';
  const chatBodyBg = theme?.chatBgColor || '#FAF8F5';
  const chatMyBg = theme?.chatMyBubbleBg || '#18231C';
  const chatMyText = theme?.chatMyBubbleText || '#FFFFFF';
  const chatOtherBg = theme?.chatOtherBubbleBg || '#FFFFFF';
  const chatSendBg = theme?.chatSendButtonBg || '#18231C';
  const chatSendText = theme?.chatSendButtonText || '#FDB813';

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xs border border-[#DCD4C9] w-full max-w-5xl h-[88vh] max-h-[760px] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Header */}
        <div
          data-help-anchor="chat-modal-header"
          style={{ backgroundColor: chatHeaderBg, color: chatHeaderText }}
          className="px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0 border-b border-black/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ color: chatAccent }}
              className="p-2 rounded-xs bg-white/10 shrink-0"
            >
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display font-bold text-sm sm:text-base uppercase tracking-wider truncate">
                  {st?.chatTitle || 'Chat Interno Pampero'}
                </h3>
                {totalUnread > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-mono font-black tabular-nums">
                    {totalUnread} sin leer
                  </span>
                )}
              </div>
              <p className="text-[11px] opacity-80 truncate">
                {(st?.chatSubtitle ||
                  'Mensajería en tiempo real entre Administradores, Colaboradores y Clientes registrados').replace(/\bempleados\b/gi, 'colaboradores')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ContextualHelpTriggerButton module="chat" variant="dark" />
            <button
              type="button"
              onClick={onClose}
              style={{ color: chatHeaderText }}
              className="opacity-80 hover:opacity-100 p-1.5 rounded-xs hover:bg-white/10 cursor-pointer transition-colors"
              aria-label="Cerrar chat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-Pane Chat Body */}
        <div
          style={{ backgroundColor: chatBodyBg }}
          className="flex-1 flex min-h-0"
        >
          {/* LEFT PANE: Conversations & Recipient Directory */}
          <div
            data-help-anchor="chat-left-pane"
            className={`${
              activeThread ? 'hidden md:flex' : 'flex'
            } w-full md:w-80 lg:w-96 flex-col border-r border-[#DCD4C9] bg-white shrink-0 min-h-0`}
          >
            {/* Mode Switcher */}
            <div className="p-3 border-b border-[#DCD4C9] space-y-2.5 bg-[#FAF8F5]">
              <div className="grid grid-cols-2 gap-1.5 bg-[#ECE5DC]/60 p-1 rounded-xs border border-[#DCD4C9]">
                <button
                  type="button"
                  onClick={() => setLeftTab('chats')}
                  className={`py-1.5 px-2 rounded-xs text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    leftTab === 'chats'
                      ? 'bg-[#18231C] text-[#FDB813] shadow-2xs'
                      : 'text-[#6F6860] hover:text-[#18231C]'
                  }`}
                >
                  <span>Conversaciones</span>
                  {totalUnread > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[9px] font-mono tabular-nums">
                      {totalUnread}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab('directory')}
                  className={`py-1.5 px-2 rounded-xs text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                    leftTab === 'directory'
                      ? 'bg-[#18231C] text-[#FDB813] shadow-2xs'
                      : 'text-[#6F6860] hover:text-[#18231C]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Elegir Contacto</span>
                </button>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    leftTab === 'chats' ? 'Buscar conversación...' : 'Buscar admin, colaborador o cliente...'
                  }
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              {/* Role Filter inside Directory */}
              {leftTab === 'directory' && (
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'admin', label: 'Administradores' },
                      { id: 'employee', label: 'Colaboradores' },
                      { id: 'client', label: 'Clientes' },
                    ] as const
                  ).map((rf) => {
                    const count =
                      rf.id === 'all'
                        ? directoryContacts.length
                        : directoryContacts.filter((c) => c.role === rf.id).length;
                    const active = roleFilter === rf.id;
                    return (
                      <button
                        key={rf.id}
                        type="button"
                        onClick={() => setRoleFilter(rf.id)}
                        className={`px-2 py-1 rounded-xs text-[10px] font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        {rf.label} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#ECE5DC]">
              {leftTab === 'chats' ? (
                filteredThreads.length === 0 ? (
                  <div className="p-6 text-center space-y-2.5">
                    <div className="w-10 h-10 rounded-full bg-[#FAF8F5] border border-[#DCD4C9] text-[#8C827A] flex items-center justify-center mx-auto">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-[#18231C]">Todavía no hay conversaciones</p>
                    <p className="text-[11px] text-[#6F6860]">
                      Elegí un administrador, colaborador o cliente para iniciar un chat en tiempo real.
                    </p>
                    <button
                      type="button"
                      onClick={() => setLeftTab('directory')}
                      className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                    >
                      + Nueva Conversación
                    </button>
                  </div>
                ) : (
                  filteredThreads.map((thread) => {
                    const other = getOtherParticipant(thread);
                    const meta = ROLE_META[other.role] || ROLE_META.employee;
                    const unread = Number(thread.unreadCounts?.[myKey] || 0);
                    const isSelected = activeThreadId === thread.id;
                    const lastMsgWasMine = Boolean(thread.lastMessageAt && thread.lastSenderId === myKey);
                    const lastMsgSeen = lastMsgWasMine
                      ? getChatMessageSeenStatus(
                          { senderId: myKey, createdAt: thread.lastMessageAt || '' },
                          thread,
                          myKey
                        ).seen
                      : false;

                    return (
                      <button
                        key={thread.id}
                        type="button"
                        onClick={() => setActiveThreadId(thread.id)}
                        className={`w-full p-3 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          isSelected
                            ? 'bg-amber-50/80 border-l-4 border-l-[#FDB813]'
                            : 'hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-full bg-[#18231C] text-[#FDB813] font-black text-xs flex items-center justify-center shrink-0">
                          {other.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-bold text-[#18231C] truncate">
                              {fixUtf8Encoding(other.name)}
                            </span>
                            <span className="text-[10px] text-[#8C827A] font-mono shrink-0">
                              {formatTimeShort(thread.lastMessageAt)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-[11px] text-[#6F6860] truncate flex items-center gap-1 min-w-0">
                              {lastMsgWasMine &&
                                (lastMsgSeen ? (
                                  <CheckCheck
                                    className="w-3.5 h-3.5 text-sky-600 shrink-0"
                                    aria-label="Visto"
                                  />
                                ) : (
                                  <Check
                                    className="w-3 h-3 text-[#8C827A] shrink-0"
                                    aria-label="Enviado"
                                  />
                                ))}
                              <span className="truncate">
                                {thread.lastMessageText
                                  ? `${thread.lastSenderId === myKey ? 'Vos: ' : ''}${fixUtf8Encoding(thread.lastMessageText)}`
                                  : other.subLabel || meta.label}
                              </span>
                            </p>
                            {unread > 0 && (
                              <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[9px] font-mono font-black shrink-0 tabular-nums">
                                {unread}
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-block mt-1 px-1.5 py-0.2 rounded-xs text-[9px] font-bold uppercase border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )
              ) : filteredDirectory.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#6F6860]">
                  No se encontraron usuarios con ese criterio.
                </div>
              ) : (
                filteredDirectory.map((contact) => {
                  const meta = ROLE_META[contact.role];
                  const RoleIcon = meta.icon;
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      onClick={() => handleStartConversation(contact)}
                      className="w-full p-3 text-left hover:bg-[#FAF8F5] transition-colors cursor-pointer flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#ECE5DC] text-[#18231C] font-bold text-xs flex items-center justify-center shrink-0">
                          {contact.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#18231C] truncate">
                            {contact.name}
                          </p>
                          <p className="text-[10px] text-[#6F6860] truncate">
                            {contact.subLabel || contact.email}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-xs text-[9px] font-bold uppercase border inline-flex items-center gap-1 shrink-0 ${meta.badgeClass}`}
                      >
                        <RoleIcon className="w-3 h-3" />
                        <span>{meta.label}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANE: Active Conversation */}
          <div
            style={{ backgroundColor: chatBodyBg }}
            className={`${
              activeThread ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-w-0 min-h-0`}
          >
            {activeThread && activeOther ? (
              <>
                {/* Thread Header */}
                <div className="px-4 py-3 bg-white border-b border-[#DCD4C9] flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveThreadId(null)}
                      className="md:hidden p-1.5 rounded-xs hover:bg-[#FAF8F5] text-[#18231C] cursor-pointer"
                      aria-label="Volver a conversaciones"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div
                      style={{ backgroundColor: chatHeaderBg, color: chatAccent }}
                      className="w-9 h-9 rounded-full font-black text-xs flex items-center justify-center shrink-0"
                    >
                      {activeOther.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-bold text-[#18231C] truncate">
                          {fixUtf8Encoding(activeOther.name)}
                        </h4>
                        {activeOtherMeta && (
                          <span
                            className={`px-1.5 py-0.2 rounded-xs text-[9px] font-bold uppercase border ${activeOtherMeta.badgeClass}`}
                          >
                            {activeOtherMeta.label}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6F6860] truncate">
                        {activeOther.subLabel || activeOther.email || 'Chat directo en tiempo real'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Messages Stream */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[#6F6860] space-y-2">
                      <User className="w-8 h-8 text-[#DCD4C9]" />
                      <p className="text-xs font-bold text-[#18231C]">
                        Iniciá la conversación con {fixUtf8Encoding(activeOther.name)}
                      </p>
                      <p className="text-[11px]">
                        Podés escribir mensajes o adjuntar imágenes. Te avisamos con el visto cuando la otra persona los lea.
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderId === myKey;
                      const seenStatus = isMine
                        ? getChatMessageSeenStatus(msg, activeThread, myKey)
                        : { seen: false };
                      const showSeenText = isMine && seenStatus.seen && msg.id === latestSeenMyMessageId;

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            style={
                              isMine
                                ? { backgroundColor: chatMyBg, color: chatMyText, borderColor: chatMyBg }
                                : { backgroundColor: chatOtherBg, color: '#18231C', borderColor: '#DCD4C9' }
                            }
                            className="max-w-[82%] sm:max-w-[70%] rounded-xs px-3.5 py-2.5 shadow-2xs text-xs space-y-1.5 border"
                          >
                            {!isMine && (
                              <span className="text-[10px] font-bold text-[#B9522F] block">
                                {fixUtf8Encoding(msg.senderName)}
                              </span>
                            )}
                            {msg.imageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxImage({
                                    url: msg.imageUrl!,
                                    name: msg.imageName || 'Imagen adjunta',
                                  })
                                }
                                className="group relative block rounded-xs overflow-hidden border border-black/15 cursor-pointer bg-black/5"
                                aria-label="Ampliar imagen del mensaje"
                              >
                                <img
                                  src={msg.imageUrl}
                                  alt={msg.imageName || 'Imagen enviada'}
                                  className="max-h-60 max-w-full object-contain rounded-xs"
                                  loading="lazy"
                                />
                                <span className="absolute bottom-1.5 right-1.5 p-1 rounded-xs bg-black/65 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Maximize2 className="w-3 h-3" />
                                </span>
                              </button>
                            )}
                            {msg.text && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {fixUtf8Encoding(msg.text)}
                              </p>
                            )}
                            <div
                              className={`flex items-center justify-end gap-1 text-[9px] font-mono ${
                                isMine ? 'opacity-85' : 'text-[#8C827A]'
                              }`}
                            >
                              <span>{formatTimeShort(msg.createdAt)}</span>
                              {isMine &&
                                (seenStatus.seen ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-sky-400 font-bold"
                                    title={
                                      seenStatus.seenAt
                                        ? `Visto ${formatTimeShort(seenStatus.seenAt)}`
                                        : 'Visto'
                                    }
                                  >
                                    <CheckCheck className="w-3.5 h-3.5" />
                                    {showSeenText && (
                                      <span className="font-sans text-[9px] tracking-wide">
                                        Visto{seenStatus.seenAt ? ` ${formatTimeShort(seenStatus.seenAt)}` : ''}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center opacity-70"
                                    title="Enviado (pendiente de lectura)"
                                  >
                                    <Check className="w-3 h-3" />
                                  </span>
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Image Preview & Upload Error Bar */}
                {(pendingImagePreview || uploadError) && (
                  <div className="px-3 pt-2 pb-1 bg-white border-t border-[#ECE5DC] space-y-1.5 shrink-0">
                    {uploadError && (
                      <p className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-xs">
                        {uploadError}
                      </p>
                    )}
                    {pendingImagePreview && (
                      <div className="flex items-center justify-between gap-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={pendingImagePreview}
                            alt="Vista previa"
                            className="w-12 h-12 object-cover rounded-xs border border-[#DCD4C9] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#18231C] truncate">
                              {pendingImageFile?.name || 'Imagen adjunta'}
                            </p>
                            <p className="text-[10px] text-[#6F6860]">
                              Lista para enviar · Podés agregar un comentario o presionar Enviar
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={clearPendingImage}
                          disabled={isSending}
                          aria-label="Quitar imagen adjunta"
                          className="p-1.5 rounded-xs text-[#6F6860] hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Composer */}
                <form
                  onSubmit={handleSend}
                  className="p-3 bg-white border-t border-[#DCD4C9] flex items-end gap-2 shrink-0"
                >
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isSending}
                    title="Adjuntar imagen (o pegá una captura con Ctrl+V)"
                    aria-label="Adjuntar imagen"
                    className="p-2 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] disabled:opacity-50 cursor-pointer transition-colors shrink-0"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>
                  <textarea
                    rows={1}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    onPaste={handleComposerPaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={
                      pendingImageFile
                        ? 'Agregá un texto a la imagen (opcional) y presioná Enter...'
                        : st?.chatInputPlaceholder || 'Escribí tu mensaje o pegá una imagen... (Enter para enviar)'
                    }
                    className="flex-1 px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] resize-none max-h-28"
                  />
                  <button
                    type="submit"
                    disabled={(!messageText.trim() && !pendingImageFile) || isSending}
                    style={{ backgroundColor: chatSendBg, color: chatSendText }}
                    className="px-4 py-2 hover:brightness-110 disabled:opacity-50 text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
                  >
                    {isSending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isSending ? 'Enviando...' : st?.chatSendBtnText || 'Enviar'}</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-white border border-[#DCD4C9] text-[#18231C] flex items-center justify-center shadow-2xs">
                  <MessageSquare className="w-7 h-7 text-[#B9522F]" />
                </div>
                <h4 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
                  Seleccioná una conversación o contacto
                </h4>
                <p className="text-xs text-[#6F6860] max-w-sm">
                  Podés chatear de forma directa con Administradores, Colaboradores del equipo o Clientes registrados en la plataforma.
                </p>
                <button
                  type="button"
                  onClick={() => setLeftTab('directory')}
                  className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  Elegir Destinatario
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-screen Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[80] bg-black/85 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxImage(null);
          }}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Cerrar vista ampliada"
              className="self-end p-2 rounded-xs bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name || 'Imagen ampliada'}
              className="max-h-[82vh] max-w-full object-contain rounded-xs shadow-2xl bg-black/20"
            />
            {lightboxImage.name && (
              <p className="text-xs text-white/80 font-mono">{lightboxImage.name}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
