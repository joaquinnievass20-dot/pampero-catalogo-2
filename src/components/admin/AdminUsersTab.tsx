import React, { useState, useEffect, useMemo } from 'react';
import { RegisteredUser, BranchLocation, UserSession } from '../../types';
import { MASTER_ADMIN_USER, MASTER_ADMIN_EMAIL } from '../../utils/authInit';
import {
  subscribeToFirestoreUsers,
  saveFirestoreUser,
  deleteFirestoreUser,
  seedInitialFirestoreUsersIfEmpty,
  createFirebaseAuthAndFirestoreUser,
  sendUserPasswordResetEmail,
  syncAllRegisteredUsersToFirebase,
  isMasterAdminSession,
} from '../../services/firebase';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { branchMatches } from '../../utils/rrhhBranches';
import { useBranchOperatorIdleTimeoutSeconds } from '../../utils/staffHelpers';
import { formatOperatorIdleTimeoutShort } from '../../utils/branchOperatorTimeout';
import { 
  Users, 
  Building2, 
  User, 
  Search, 
  Download, 
  Trash2, 
  MessageCircle, 
  Mail, 
  Phone, 
  MapPin, 
  ShieldCheck, 
  Plus, 
  CheckCircle2, 
  Filter,
  RefreshCw,
  UserCheck,
  Eye,
  EyeOff,
  X,
  Key,
  Briefcase,
  AlertCircle
} from 'lucide-react';

interface AdminUsersTabProps {
  triggerSaveNotice: () => void;
  branches?: BranchLocation[];
  userSession?: UserSession | null;
}

export const FICTIONAL_SEED_USER_IDS = new Set<string>([
  'sel-1',
  'sel-2',
  'sel-3',
  'sel-4',
  'sel-5',
  'emp-ventas',
  'user-edemsa',
  'user-ypf',
  'user-catena',
  'user-construcciones-cuyo',
  'user-rossi',
  'user-morales',
]);

export const FICTIONAL_SEED_EMAILS = new Set<string>([
  'itati@pamperomaipu.com.ar',
  'guada@pampero.com.ar',
  'carolina@pampero.com.ar',
  'gustavo@pampero.com.ar',
  'martin@pampero.com.ar',
  'ventas@pamperomaipu.com.ar',
  'compras.operativas@edemsa.com.ar',
  'licitaciones.pampero@ypf.com',
  'abastecimiento.cosecha@catenazapata.com',
  'administracion@construccionescuyo.com.ar',
  'jmrossi.mza@gmail.com',
  'laura.morales@hotmail.com',
]);

export const INITIAL_REGISTERED_USERS: RegisteredUser[] = [
  {
    ...MASTER_ADMIN_USER,
    password: 'Pampero2026',
    initialPassword: 'Pampero2026',
  },
];

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({ triggerSaveNotice, branches, userSession }) => {
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();
  const idleTimeoutShort = formatOperatorIdleTimeoutShort(useBranchOperatorIdleTimeoutSeconds());
  const branchOptions = useMemo(
    () => (configuredBranchNames.length > 0 ? configuredBranchNames : (branches || []).map((b) => b.name).filter(Boolean)),
    [configuredBranchNames, branches]
  );

  // Sincronización completa con Firestore y Local Storage (sin regenerar cuentas ficticias)
  const [users, setUsers] = useState<RegisteredUser[]>(() => {
    try {
      const stored = localStorage.getItem('pampero_registered_users');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {}
    return INITIAL_REGISTERED_USERS;
  });

  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRole, setFilterRole] = useState<'all' | 'empresa' | 'consumidor' | 'empleado' | 'admin'>('all');
  const [filterBranch, setFilterBranch] = useState<string>('todas');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal para Crear Nueva Cuenta con Asignación de Clave
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newAccountType, setNewAccountType] = useState<'empresa' | 'consumidor' | 'empleado' | 'encargado' | 'admin'>('empresa');
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountRepName, setNewAccountRepName] = useState('');
  const [newAccountEmail, setNewAccountEmail] = useState('');
  const [newAccountPhone, setNewAccountPhone] = useState('');
  const [newAccountCuit, setNewAccountCuit] = useState('');
  const [newAccountAddress, setNewAccountAddress] = useState('');
  const [newAccountCity, setNewAccountCity] = useState('Gran Mendoza');
  const [newAccountLocation, setNewAccountLocation] = useState('');
  const [newAccountLocationUrl, setNewAccountLocationUrl] = useState('');
  const [newAccountBranch, setNewAccountBranch] = useState(() => branchOptions[0] || 'Pampero Maipú');
  const [newAccountIsBranch, setNewAccountIsBranch] = useState(false);
  const [newAccountPassword, setNewAccountPassword] = useState('Pampero2026');
  const [showPassword, setShowPassword] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdSuccessUser, setCreatedSuccessUser] = useState<RegisteredUser | null>(null);

  // Avisos de envío oficial de restablecimiento de contraseña
  const [resetEmailNotice, setResetEmailNotice] = useState<string | null>(null);
  const [isSendingReset, setIsSendingReset] = useState<string | null>(null);

  const handleSendPasswordReset = async (u: RegisteredUser) => {
    const targetEmail = (u.email || '').trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      alert('La cuenta no tiene un correo electrónico válido configurado para recibir el enlace de acceso.');
      return;
    }
    setIsSendingReset(u.id);
    try {
      const res = await sendUserPasswordResetEmail(targetEmail);
      if (res.success) {
        setResetEmailNotice(`¡Enlace oficial de Firebase Authentication enviado a ${targetEmail}! El usuario puede hacer clic en ese enlace para definir o actualizar su propia contraseña de forma directa y 100% segura.`);
        setTimeout(() => setResetEmailNotice(null), 8000);
        triggerSaveNotice();
      } else {
        alert(res.error || 'No se pudo enviar el correo de restablecimiento.');
      }
    } catch (err: any) {
      alert(`Error al enviar correo de restablecimiento: ${err?.message || err}`);
    } finally {
      setIsSendingReset(null);
    }
  };

  // Sincronización masiva con Firebase Authentication y Firestore
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ current: number; total: number } | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const handleSyncAllUsers = async () => {
    if (isSyncingAll) return;
    setIsSyncingAll(true);
    setSyncFeedback(null);
    setSyncProgress({ current: 0, total: users.length });
    try {
      const res = await syncAllRegisteredUsersToFirebase(users, (current, total) => {
        setSyncProgress({ current, total });
      });
      if (res.success) {
        setSyncFeedback({
          type: 'success',
          message: `¡Padrón 100% Sincronizado! Se procesaron ${res.syncedFirestore} cuentas en Firebase Authentication y Cloud Firestore. Ahora todos los clientes, empresas y vendedores pueden iniciar sesión sin trabas.`,
        });
        triggerSaveNotice();
      } else {
        setSyncFeedback({
          type: 'error',
          message: `Se sincronizaron ${res.syncedFirestore} cuentas con advertencias en ${res.errors.length} usuarios.`,
        });
      }
    } catch (err: any) {
      setSyncFeedback({
        type: 'error',
        message: err?.message || 'Error al ejecutar sincronización masiva.',
      });
    } finally {
      setIsSyncingAll(false);
      setTimeout(() => setSyncFeedback(null), 10000);
    }
  };

  // 1. Suscripción en tiempo real a Cloud Firestore usando onSnapshot
  useEffect(() => {
    // Asegurar únicamente la cuenta administradora maestra si faltara, sin regenerar cuentas ficticias
    seedInitialFirestoreUsersIfEmpty([MASTER_ADMIN_USER]).catch(() => {});

    // SDK onSnapshot Listener directo sin retener usuarios eliminados
    const unsubscribe = subscribeToFirestoreUsers((remoteUsers) => {
      if (Array.isArray(remoteUsers)) {
        setUsers(remoteUsers);
      }
      setIsLoading(false);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const fictionalUsersRemaining = useMemo(() => {
    return users.filter((u) => {
      const em = (u.email || '').toLowerCase().trim();
      return FICTIONAL_SEED_USER_IDS.has(u.id) || FICTIONAL_SEED_EMAILS.has(em);
    });
  }, [users]);

  const [isPurgingFictional, setIsPurgingFictional] = useState(false);

  const handlePurgeFictionalUsers = async () => {
    if (fictionalUsersRemaining.length === 0 || isPurgingFictional) return;
    if (!confirm(`¿Eliminar permanentemente las ${fictionalUsersRemaining.length} cuentas ficticias de ejemplo? No volverán a generarse.`)) {
      return;
    }
    setIsPurgingFictional(true);
    try {
      const targets = [...fictionalUsersRemaining];
      const targetIds = new Set(targets.map((t) => t.id));
      const targetEmails = new Set(targets.map((t) => (t.email || '').toLowerCase().trim()).filter(Boolean));
      setUsers((prev) => {
        const updated = prev.filter((u) => !targetIds.has(u.id) && !targetEmails.has((u.email || '').toLowerCase().trim()));
        try {
          localStorage.setItem(
            'pampero_registered_users',
            JSON.stringify(
              updated.map(({ password: _p, initialPassword: _ip, ...safe }: any) => safe)
            )
          );
        } catch {}
        return updated;
      });
      await Promise.all(targets.map((t) => deleteFirestoreUser(t.id, t.email)));
      triggerSaveNotice();
    } finally {
      setIsPurgingFictional(false);
    }
  };

  // Copiar mensaje oficial de acceso para enviar por WhatsApp (link limpio sin sesión previa)
  const handleCopyCredentialsMessage = (u: RegisteredUser) => {
    const cleanAccessUrl = `${window.location.origin}/?acceso=login`;
    const msg = `¡Hola ${u.name}! Ya tenés habilitada tu cuenta en el Catálogo Oficial Pampero Gran Mendoza.\n\n👤 Usuario / Email: ${u.email}\nTe enviamos un correo oficial para que configures tu contraseña de acceso directamente en Firebase Authentication de forma segura.\n🔗 Ingresá desde aquí (acceso limpio sin sesión abierta): ${cleanAccessUrl}`;
    navigator.clipboard.writeText(msg);
    setCopiedId(`msg-${u.id}`);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // Real-time Delete from Cloud Firestore + Revocación definitiva de acceso
  const handleDeleteUser = async (id: string, name: string) => {
    const targetUser = users.find((u) => u.id === id);
    const targetEmail = (targetUser?.email || '').toLowerCase().trim();
    if (
      id === 'admin-master' ||
      id === MASTER_ADMIN_USER.id ||
      targetEmail === 'joaquinnievass20@gmail.com' ||
      targetEmail.includes('joaquinnievass20')
    ) {
      alert('La cuenta administradora maestra (joaquinnievass20@gmail.com) y su documento están blindados por seguridad y no pueden ser eliminados bajo ningún concepto.');
      return;
    }
    if (confirm(`¿Estás seguro de eliminar permanentemente la cuenta de "${name}"? Se revocará su acceso y no podrá volver a ingresar.`)) {
      setUsers((prev) => {
        const updated = prev.filter((u) => u.id !== id && (!targetEmail || (u.email || '').toLowerCase().trim() !== targetEmail));
        try {
          localStorage.setItem(
            'pampero_registered_users',
            JSON.stringify(
              updated.map(({ password: _p, initialPassword: _ip, ...safe }: any) => safe)
            )
          );
        } catch {}
        return updated;
      });
      await deleteFirestoreUser(id, targetEmail || undefined);
      triggerSaveNotice();
    }
  };

  // Cambiar estado activo / suspendido
  const handleToggleStatus = async (user: RegisteredUser) => {
    if (
      user.id === 'admin-master' ||
      user.id === MASTER_ADMIN_USER.id ||
      user.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com' ||
      user.email?.toLowerCase().includes('joaquinnievass20')
    ) {
      return;
    }
    const newStatus = user.status === 'active' ? 'suspended' : 'active';
    const updatedUser: RegisteredUser = {
      ...user,
      status: newStatus,
    };
    setUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    await saveFirestoreUser(updatedUser);
    triggerSaveNotice();
  };

  // Cambiar rol de usuario en tiempo real e impactar en Firestore
  const handleUpdateRole = async (
    user: RegisteredUser,
    newRoleType: 'admin' | 'encargado' | 'empleado' | 'empresa' | 'consumidor'
  ) => {
    if (
      user.id === 'admin-master' ||
      user.id === MASTER_ADMIN_USER.id ||
      user.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com' ||
      user.email?.toLowerCase().includes('joaquinnievass20')
    ) {
      return;
    }
    const isEncargado = newRoleType === 'encargado';
    const isStaffNew = newRoleType === 'empleado' || isEncargado;
    const determinedRole: 'admin' | 'employee' | 'client' =
      newRoleType === 'admin' ? 'admin' : isStaffNew ? 'employee' : 'client';
    const updatedUser: RegisteredUser = {
      ...user,
      type: isEncargado ? 'empleado' : newRoleType,
      role: determinedRole,
      isBranchAccount: determinedRole === 'employee' ? Boolean(user.isBranchAccount) : false,
      sellerRole: isEncargado
        ? 'encargado'
        : newRoleType === 'empleado'
        ? (user.sellerRole === 'local' ? 'local' : 'vendedor')
        : undefined,
      crmScope: isEncargado ? 'all' : newRoleType === 'empleado' ? (user.crmScope === 'all' ? 'branch_only' : user.crmScope || 'branch_only') : undefined,
      branch: isEncargado ? 'Todas' : user.branch,
      canControlTasks: isEncargado ? true : user.canControlTasks,
      pricingTier:
        newRoleType === 'admin'
          ? 'Administrador'
          : newRoleType === 'empresa'
          ? 'Corporativo / Mayorista'
          : 'Consumidor Final',
      notes:
        newRoleType === 'admin'
          ? 'Cuenta con permisos de Administrador'
          : isEncargado
          ? 'Encargado General (Colaborador con visibilidad en todos los locales)'
          : user.notes,
    };
    setUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    await saveFirestoreUser(updatedUser);
    triggerSaveNotice();
  };

  const handleUpdateUserBranch = async (user: RegisteredUser, newBranch: string) => {
    if (
      user.id === 'admin-master' ||
      user.id === MASTER_ADMIN_USER.id ||
      user.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com' ||
      user.email?.toLowerCase().includes('joaquinnievass20')
    ) {
      return;
    }
    const cleanBranch = newBranch.trim() || 'Rotativo';
    const updatedUser: RegisteredUser = {
      ...user,
      branch: cleanBranch,
    };
    setUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    await saveFirestoreUser(updatedUser);
    triggerSaveNotice();
  };

  // Activar o desactivar explícitamente "Cuenta Suc." en cuentas de colaboradores/sucursales (nunca admin/clientes)
  const handleToggleBranchAccount = async (user: RegisteredUser) => {
    if (
      user.id === 'admin-master' ||
      user.id === MASTER_ADMIN_USER.id ||
      user.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com' ||
      user.email?.toLowerCase().includes('joaquinnievass20') ||
      user.role === 'admin' ||
      user.type === 'admin'
    ) {
      return;
    }
    const isStaff = user.role === 'employee' || user.type === 'empleado' || user.type === 'vendedor';
    if (!isStaff) return;

    const updatedUser: RegisteredUser = {
      ...user,
      isBranchAccount: !Boolean(user.isBranchAccount),
    };
    setUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    await saveFirestoreUser(updatedUser);
    triggerSaveNotice();
  };

  // Manejar creación de nueva cuenta
  const handleCreateAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const emailTrimmed = newAccountEmail.trim().toLowerCase();
    const nameTrimmed = newAccountName.trim();

    if (!nameTrimmed) {
      setCreateError('El nombre o razón social es obligatorio.');
      return;
    }
    if (!emailTrimmed || !emailTrimmed.includes('@')) {
      setCreateError('El email es obligatorio y debe tener un formato válido (ej: usuario@empresa.com).');
      return;
    }

    const passTrimmed = newAccountPassword.trim();
    if (!passTrimmed || passTrimmed.length < 6) {
      setCreateError('La contraseña inicial debe tener al menos 6 caracteres para Firebase Authentication.');
      return;
    }

    // Verificar si ya existe el email
    const exists = users.some((u) => u.email.toLowerCase().trim() === emailTrimmed);
    if (exists) {
      setCreateError(`Ya existe una cuenta registrada con el email "${emailTrimmed}".`);
      return;
    }

    const userId = `usr-${Date.now()}`;
    const isEncargado = newAccountType === 'encargado';
    const isStaffNew = newAccountType === 'empleado' || isEncargado;
    const determinedRole: 'admin' | 'employee' | 'client' = 
      newAccountType === 'admin' ? 'admin' : (isStaffNew ? 'employee' : 'client');

    const newUser: RegisteredUser = {
      id: userId,
      type: isEncargado ? 'empleado' : newAccountType,
      role: determinedRole,
      name: nameTrimmed,
      repName: newAccountType === 'empresa' ? newAccountRepName.trim() : undefined,
      email: emailTrimmed,
      password: passTrimmed,
      initialPassword: passTrimmed,
      phone: newAccountPhone.trim() || '261-0000000',
      cuitOrDni: newAccountCuit.trim() || 'Sin registrar',
      address: newAccountAddress.trim() || 'Gran Mendoza',
      city: newAccountCity.trim() || 'Gran Mendoza',
      nearestBranch: isEncargado
        ? 'Todas'
        : newAccountType === 'empleado' && !newAccountIsBranch && newAccountBranch === 'Rotativo'
          ? 'Rotativo'
          : resolveConfiguredBranch(newAccountBranch, false),
      companyLocation: newAccountLocation.trim() || undefined,
      locationUrl: newAccountLocationUrl.trim() || undefined,
      branch: isEncargado
        ? 'Todas'
        : newAccountType === 'empleado'
          ? newAccountIsBranch
            ? resolveConfiguredBranch(newAccountBranch, false)
            : newAccountBranch === 'Rotativo'
              ? 'Rotativo'
              : resolveConfiguredBranch(newAccountBranch, true)
          : newAccountType === 'admin'
            ? 'Administración Central'
            : resolveConfiguredBranch(newAccountBranch, false),
      sellerRole: isEncargado ? 'encargado' : (newAccountType === 'empleado' ? (newAccountIsBranch ? 'local' : 'vendedor') : undefined),
      isBranchAccount: isStaffNew ? newAccountIsBranch : false,
      crmScope: isEncargado ? 'all' : (newAccountType === 'empleado' ? 'branch_only' : undefined),
      canControlTasks: isEncargado ? true : undefined,
      allowedTabs: isStaffNew ? ['crm'] : undefined,
      crmTabs: isStaffNew ? ['visits', 'board', 'tasks', 'calendar', 'suppliers'] : undefined,
      panelTabsConfigured: isStaffNew ? true : undefined,
      rrhhConfigured: isStaffNew ? true : undefined,
      canManageRRHH: undefined,
      pricingTier: newAccountType === 'empresa' ? 'Corporativo / Mayorista' : (newAccountType === 'admin' ? 'Administrador' : 'Consumidor Final'),
      status: 'active',
      createdAt: new Date().toISOString().split('T')[0],
      notes: newAccountType === 'admin' 
        ? 'Cuenta administradora con acceso y permisos totales' 
        : isEncargado
        ? 'Encargado General (Colaborador con acceso a todos los locales, sin permisos admin)'
        : (newAccountType === 'empleado'
            ? (newAccountIsBranch
                ? `Cuenta Suc. (${newAccountBranch}) — solicita contraseña de colaborador según horarios RRHH`
                : newAccountBranch === 'Rotativo'
                  ? 'Colaborador rotativo — asignado por horarios en RRHH'
                  : `Operador en sucursal ${newAccountBranch}`)
            : 'Cuenta creada por administrador'),
    };

    try {
      // 1. Crear en Firebase Authentication y Cloud Firestore con UID sincronizado y contraseña exacta
      const authResult = await createFirebaseAuthAndFirestoreUser(newUser, passTrimmed, { allowRestoreRevoked: true });
      if (!authResult.success) {
        setCreateError(authResult.error || 'Error al crear la cuenta en Firebase Authentication.');
        return;
      }

      // 2. Enviar automáticamente el enlace oficial de Firebase Auth para que el usuario establezca su contraseña
      try {
        await sendUserPasswordResetEmail(emailTrimmed);
      } catch (emailErr) {
        console.warn('Aviso al despachar enlace de bienvenida:', emailErr);
      }

      const finalUserId = authResult.uid || userId;
      const finalUser: RegisteredUser = { 
        ...newUser, 
        id: finalUserId,
      };

      // Actualizar estado local inmediatamente con el UID unificado de Auth y Firestore
      setUsers((prev) => [finalUser, ...prev.filter((u) => u.id !== finalUserId && u.email?.toLowerCase() !== emailTrimmed)]);
      triggerSaveNotice();

      // Mostrar feedback de éxito
      setCreatedSuccessUser(finalUser);

      // Limpiar formulario
      setNewAccountName('');
      setNewAccountRepName('');
      setNewAccountEmail('');
      setNewAccountPhone('');
      setNewAccountCuit('');
      setNewAccountAddress('');
      setNewAccountIsBranch(false);
    } catch (err: any) {
      console.error('[CREATE USER ERROR]:', err);
      setCreateError(`Error al crear la cuenta en Firebase: ${err?.message || err}`);
    }
  };

  // Exportar a CSV (Seguridad: SIN campo de contraseñas)
  const handleExportCSV = () => {
    const headers = [
      'ID', 
      'Rol / Tipo', 
      'Nombre / Razón Social', 
      'Representante', 
      'Email', 
      'Teléfono', 
      'Sucursal', 
      'CUIT / DNI', 
      'Dirección', 
      'Ciudad', 
      'Tarifa', 
      'Estado', 
      'Fecha Registro'
    ];
    const rows = users.map((u) => [
      u.id,
      u.type.toUpperCase(),
      `"${(u.name || '').replace(/"/g, '""')}"`,
      `"${(u.repName || '').replace(/"/g, '""')}"`,
      u.email,
      u.phone,
      u.branch || '-',
      u.cuitOrDni || '',
      `"${(u.address || '').replace(/"/g, '""')}"`,
      u.city || 'Gran Mendoza',
      u.pricingTier || '',
      u.status === 'active' ? 'ACTIVO' : 'SUSPENDIDO',
      u.createdAt,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `padron_usuarios_pampero_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filtrado de usuarios
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      // Filtro de rol
      if (filterRole === 'empresa' && u.type !== 'empresa') return false;
      if (filterRole === 'consumidor' && u.type !== 'consumidor') return false;
      if (filterRole === 'empleado' && (u.type !== 'empleado' && u.type !== 'vendedor' && u.role !== 'employee')) return false;
      if (filterRole === 'admin' && u.type !== 'admin') return false;

      // Filtro de sucursal
      if (filterBranch !== 'todas') {
        if (!u.branch || !branchMatches(u.branch, filterBranch)) return false;
      }

      // Filtro de búsqueda (sin incluir contraseñas)
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        (u.repName && u.repName.toLowerCase().includes(q)) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.includes(q) ||
        (u.cuitOrDni && u.cuitOrDni.includes(q)) ||
        (u.branch && u.branch.toLowerCase().includes(q))
      );
    });
  }, [users, filterRole, filterBranch, searchQuery]);

  // Contadores
  const totalEmpresas = users.filter((u) => u.type === 'empresa').length;
  const totalConsumidores = users.filter((u) => u.type === 'consumidor').length;
  const totalStaff = users.filter((u) => u.type === 'empleado' || u.type === 'vendedor' || u.role === 'employee').length;
  const totalAdmins = users.filter((u) => u.type === 'admin').length;

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Top Banner & Header Centralizado */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DCD4C9] pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
              <Users className="w-6 h-6 text-[#B9522F]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                  Padrón General de Cuentas y Vendedores
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-black uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Sincronizado Firestore onSnapshot
                </span>
              </div>
              <p className="text-xs text-[#6F6860] mt-0.5">
                Tabla unificada en tiempo real de todos los usuarios registrados: Administradores, Vendedores, Colaboradores y Clientes (Empresas y Particulares).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {fictionalUsersRemaining.length > 0 && (
              <button
                type="button"
                onClick={handlePurgeFictionalUsers}
                disabled={isPurgingFictional}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                title="Elimina de forma definitiva las cuentas de ejemplo pre-cargadas"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isPurgingFictional
                    ? 'Eliminando...'
                    : `Eliminar ${fictionalUsersRemaining.length} ficticias`}
                </span>
              </button>
            )}

            {/* Botón Sincronizar Padrón con Firebase (Auth & Firestore) */}
            <button
              type="button"
              onClick={handleSyncAllUsers}
              disabled={isSyncingAll}
              className={`px-3.5 py-2 ${
                isSyncingAll
                  ? 'bg-emerald-700 cursor-wait'
                  : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
              } text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-2 transition-all shadow-xs`}
              title="Sincroniza y da de alta a todos los usuarios del padrón en Firebase Authentication y Cloud Firestore con su contraseña"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingAll ? 'animate-spin' : ''}`} />
              <span>
                {isSyncingAll
                  ? `Sincronizando (${syncProgress?.current || 0}/${syncProgress?.total || users.length})...`
                  : 'Sincronizar Padrón con Firebase'}
              </span>
            </button>

            {/* Botón Principal: Crear Nueva Cuenta */}
            <button
              type="button"
              onClick={() => {
                setShowCreateModal(true);
                setCreatedSuccessUser(null);
                setCreateError(null);
              }}
              className="px-3.5 py-2 bg-[#B9522F] hover:bg-[#A04526] text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-2 transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Cuenta</span>
            </button>

            {/* Exportar CSV */}
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3 py-2 bg-[#18231C] hover:bg-black text-[#F5F2EC] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
              title="Descargar padrón completo en Excel"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Exportar Excel</span>
            </button>
          </div>
        </div>

        {/* Feedback Banner de Sincronización Masiva */}
        {syncFeedback && (
          <div
            className={`mt-3 p-3.5 rounded-xs border text-xs font-medium flex items-center justify-between gap-3 ${
              syncFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {syncFeedback.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <span>{syncFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncFeedback(null)}
              className="text-stone-500 hover:text-stone-800 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick Stats: Tarjetas de Resumen de Cuentas */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4">
          <div 
            onClick={() => setFilterRole('all')}
            className={`p-3 border rounded-xs cursor-pointer transition-all ${
              filterRole === 'all' ? 'bg-[#FAF8F5] border-[#B9522F] shadow-xs' : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <span className="text-[10px] uppercase tracking-wider font-bold text-[#6F6860]">Total Cuentas</span>
            <div className="text-xl font-bold font-display text-[#18231C]">{users.length}</div>
          </div>

          <div 
            onClick={() => setFilterRole('empresa')}
            className={`p-3 border rounded-xs cursor-pointer transition-all ${
              filterRole === 'empresa' ? 'bg-emerald-50/50 border-emerald-500 shadow-xs' : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold text-emerald-800">Clientes Empresa</span>
              <Building2 className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-xl font-bold font-display text-emerald-950">{totalEmpresas}</div>
          </div>

          <div 
            onClick={() => setFilterRole('consumidor')}
            className={`p-3 border rounded-xs cursor-pointer transition-all ${
              filterRole === 'consumidor' ? 'bg-blue-50/50 border-blue-500 shadow-xs' : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold text-blue-800">Particulares</span>
              <User className="w-4 h-4 text-blue-700" />
            </div>
            <div className="text-xl font-bold font-display text-blue-950">{totalConsumidores}</div>
          </div>

          <div 
            onClick={() => setFilterRole('empleado')}
            className={`p-3 border rounded-xs cursor-pointer transition-all ${
              filterRole === 'empleado' ? 'bg-amber-50/50 border-amber-500 shadow-xs' : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold text-amber-800">Vendedores / Staff</span>
              <UserCheck className="w-4 h-4 text-amber-700" />
            </div>
            <div className="text-xl font-bold font-display text-amber-950">{totalStaff}</div>
          </div>

          <div 
            onClick={() => setFilterRole('admin')}
            className={`p-3 border rounded-xs cursor-pointer transition-all ${
              filterRole === 'admin' ? 'bg-neutral-900 border-[#FDB813] text-white shadow-xs' : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-[10px] uppercase tracking-wider font-bold ${filterRole === 'admin' ? 'text-[#FDB813]' : 'text-[#6F6860]'}`}>Admins</span>
              <ShieldCheck className={`w-4 h-4 ${filterRole === 'admin' ? 'text-[#FDB813]' : 'text-neutral-700'}`} />
            </div>
            <div className={`text-xl font-bold font-display ${filterRole === 'admin' ? 'text-white' : 'text-[#18231C]'}`}>{totalAdmins}</div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] flex flex-col lg:flex-row items-center justify-between gap-3 shadow-2xs">
        {/* Search Input */}
        <div className="relative w-full lg:w-96">
          <Search className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, CUIT, email, sucursal..."
            className="w-full pl-9 pr-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#B9522F]"
          />
        </div>

        {/* Role Filters + Branch Filter */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="flex items-center gap-1 overflow-x-auto py-1">
            <button
              type="button"
              onClick={() => setFilterRole('all')}
              className={`px-2.5 py-1 text-xs font-bold uppercase rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                filterRole === 'all' ? 'bg-[#18231C] text-[#F5F2EC]' : 'bg-[#FAF8F5] text-[#6F6860] hover:bg-[#ECE5DC]'
              }`}
            >
              Todos ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('empresa')}
              className={`px-2.5 py-1 text-xs font-bold uppercase rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                filterRole === 'empresa' ? 'bg-emerald-700 text-white' : 'bg-[#FAF8F5] text-[#6F6860] hover:bg-[#ECE5DC]'
              }`}
            >
              Empresas ({totalEmpresas})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('consumidor')}
              className={`px-2.5 py-1 text-xs font-bold uppercase rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                filterRole === 'consumidor' ? 'bg-blue-700 text-white' : 'bg-[#FAF8F5] text-[#6F6860] hover:bg-[#ECE5DC]'
              }`}
            >
              Particulares ({totalConsumidores})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('empleado')}
              className={`px-2.5 py-1 text-xs font-bold uppercase rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                filterRole === 'empleado' ? 'bg-amber-600 text-white' : 'bg-[#FAF8F5] text-[#6F6860] hover:bg-[#ECE5DC]'
              }`}
            >
              Vendedores ({totalStaff})
            </button>
          </div>

          {/* Selector de Sucursal */}
          <select
            value={filterBranch}
            onChange={(e) => setFilterBranch(e.target.value)}
            className="px-2.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C] outline-none cursor-pointer"
          >
            <option value="todas">Todas las sucursales</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Aviso de Contraseña Temporal Generada */}
      {resetEmailNotice && (
        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold flex items-center justify-between shadow-xs animate-fadeIn">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{resetEmailNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setResetEmailNotice(null)}
            className="text-emerald-800 hover:text-emerald-950 text-xs font-bold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Unified Centralized Users Table */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#18231C] text-[#F5F2EC] uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4">Usuario / Razón Social</th>
                <th className="py-3 px-4">Rol & Perfil</th>
                <th className="py-3 px-4">Contacto Directo</th>
                <th className="py-3 px-4">Identificación</th>
                <th className="py-3 px-4">Acceso & Seguridad (Firebase Auth)</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#6F6860]">
                    No se encontraron cuentas con el criterio de búsqueda "{searchQuery}".
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isEmpresa = u.type === 'empresa';
                  const isStaff = u.type === 'empleado' || u.type === 'vendedor' || u.role === 'employee';
                  const isAdmin = u.type === 'admin';
                  const isMasterAdmin = 
                    u.id === 'admin-master' || 
                    u.id === MASTER_ADMIN_USER.id || 
                    u.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com' ||
                    u.email?.toLowerCase().trim() === MASTER_ADMIN_EMAIL.toLowerCase() ||
                    (u.email || '').toLowerCase().includes('joaquinnievass20');
                  const viewerIsMaster = isMasterAdminSession(userSession);
                  const hideMasterPrivateDetails = isMasterAdmin && !viewerIsMaster;
                  const isMsgCopied = copiedId === `msg-${u.id}`;

                  return (
                    <tr key={u.id} className="hover:bg-[#FAF8F5] transition-colors">
                      {/* Usuario / Nombre */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`p-2 rounded-xs shrink-0 ${
                              isAdmin
                                ? 'bg-[#18231C] text-[#FDB813]'
                                : isEmpresa
                                ? 'bg-emerald-100 text-emerald-800'
                                : isStaff
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {isAdmin ? (
                              <ShieldCheck className="w-4 h-4" />
                            ) : isEmpresa ? (
                              <Building2 className="w-4 h-4" />
                            ) : isStaff ? (
                              <UserCheck className="w-4 h-4" />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                          </span>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#18231C] text-xs leading-snug">{u.name}</span>
                              {isAdmin && (
                                <span className="px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] text-[9px] font-mono font-bold uppercase tracking-wider">
                                  ADMINISTRADOR
                                </span>
                              )}
                            </div>
                            {u.repName && (
                              <div className="text-[10px] text-[#6F6860]">
                                Representante: <span className="font-semibold text-[#18231C]">{u.repName}</span>
                              </div>
                            )}
                            {u.branch && (
                              <div className="text-[10px] text-amber-900 font-semibold flex items-center gap-1">
                                <Briefcase className="w-3 h-3 text-amber-700" /> Sucursal: {u.branch}
                              </div>
                            )}
                            {u.notes && (
                              <div className="text-[9px] text-[#6F6860] line-clamp-1 italic max-w-xs">{u.notes}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Rol & Perfil */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase tracking-wider ${
                              isAdmin
                                ? 'bg-purple-100 text-purple-900 border border-purple-300'
                                : isEmpresa
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isStaff
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-blue-100 text-blue-800 border border-blue-300'
                            }`}
                          >
                            {isAdmin
                              ? 'Administrador'
                              : isEmpresa
                              ? 'Cliente Empresa'
                              : isStaff && u.sellerRole === 'encargado'
                              ? 'Encargado (Todos los locales)'
                              : isStaff
                              ? `Vendedor (${u.branch || 'Staff'})`
                              : 'Consumidor Final'}
                          </span>

                          {!isMasterAdmin && (
                            <select
                              value={isStaff && u.sellerRole === 'encargado' ? 'encargado' : u.type}
                              onChange={(e) => handleUpdateRole(u, e.target.value as any)}
                              className="text-[9px] font-semibold text-[#18231C] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-1 py-0.5 cursor-pointer outline-none hover:bg-white"
                              title="Cambiar rol y permisos en Firebase"
                            >
                              <option value="admin">Cambiar a: Administrador</option>
                              <option value="encargado">Cambiar a: Encargado (Todos los locales)</option>
                              <option value="empleado">Cambiar a: Colaborador/Ventas</option>
                              <option value="empresa">Cambiar a: Cliente Empresa</option>
                              <option value="consumidor">Cambiar a: Consumidor Final</option>
                            </select>
                          )}

                          {isStaff && !isAdmin && !isMasterAdmin && (
                            <>
                              <select
                                aria-label={`Sucursal de ${u.name}`}
                                value={u.branch || 'Rotativo'}
                                onChange={(e) => handleUpdateUserBranch(u, e.target.value)}
                                className="text-[9px] font-semibold text-[#18231C] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-1 py-0.5 cursor-pointer outline-none hover:bg-white"
                                title="Cambiar local asignado (Rotativo permite operar en todos los locales)"
                              >
                                <option value="Rotativo">Local: Rotativo (Todos)</option>
                                {branchOptions.map((b) => (
                                  <option key={b} value={b}>
                                    Local: {b}
                                  </option>
                                ))}
                                <option value="Todas">Local: Todas</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => handleToggleBranchAccount(u)}
                                className={`mt-0.5 inline-flex items-center justify-between gap-1.5 px-2 py-1 rounded-xs border text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                                  u.isBranchAccount
                                    ? 'bg-teal-700 border-teal-800 text-white hover:bg-teal-800'
                                    : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-teal-50 hover:border-teal-300 hover:text-teal-900'
                                }`}
                                title={`Activar solo en cuentas compartidas de sucursal (Suc.) para pedir contraseña de colaborador tras ${idleTimeoutShort} sin actividad`}
                              >
                                <span>Cuenta Suc.</span>
                                <span className={`px-1.5 py-0.2 rounded-xs text-[9px] font-black ${u.isBranchAccount ? 'bg-white text-teal-900' : 'bg-[#DCD4C9]/60 text-[#6F6860]'}`}>
                                  {u.isBranchAccount ? 'SÍ' : 'NO'}
                                </span>
                              </button>
                            </>
                          )}

                          <div className="text-[9px] text-[#6F6860]">
                            Alta: {u.createdAt || 'Registrado'}
                          </div>
                        </div>
                      </td>

                      {/* Contacto Directo */}
                      <td className="py-3 px-4 space-y-1">
                        {hideMasterPrivateDetails ? (
                          <div className="flex items-center gap-1.5 text-[#6F6860] italic text-[11px]">
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                            <span>Correo protegido · Solo Administrador Maestro</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 text-[#18231C]">
                              <Mail className="w-3.5 h-3.5 text-[#B9522F]" />
                              <a href={`mailto:${u.email}`} className="hover:underline font-mono text-[11px]">
                                {u.email}
                              </a>
                            </div>
                            <div className="flex items-center gap-1.5 text-[#18231C]">
                              <Phone className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="font-mono text-[11px]">{u.phone}</span>
                            </div>
                          </>
                        )}
                      </td>

                      {/* Identificación & Ubicación */}
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-[#18231C] bg-[#FAF8F5] px-2 py-0.5 rounded-xs border border-[#DCD4C9] inline-block">
                          {u.cuitOrDni || 'Sin CUIT/DNI'}
                        </div>
                        {u.address && (
                          <div className="text-[10px] text-[#6F6860] flex items-center gap-1 mt-1 truncate max-w-[180px]" title={u.address}>
                            <MapPin className="w-3 h-3 text-[#B9522F] shrink-0" />
                            <span>{u.address}</span>
                          </div>
                        )}
                        {(u.companyLocation || u.locationUrl) && (
                          <div className="text-[10px] text-emerald-800 flex items-center gap-1 mt-0.5 truncate max-w-[180px]">
                            <span>{u.companyLocation || 'Ubicación Maps'}</span>
                            {u.locationUrl && (
                              <a
                                href={u.locationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline font-bold text-[#B9522F] shrink-0"
                              >
                                [Mapa]
                              </a>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Contraseña Asignada + Generar Clave Temporal */}
                      {/* Acceso & Seguridad (Firebase Authentication) */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-xs border border-emerald-200 w-fit">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Firebase Auth Activo
                          </span>

                          {!isMasterAdmin && (
                            <button
                              type="button"
                              disabled={isSendingReset === u.id}
                              onClick={() => handleSendPasswordReset(u)}
                              className="text-[11px] font-bold text-[#B9522F] hover:text-[#933D20] flex items-center gap-1 cursor-pointer hover:underline disabled:opacity-50 text-left transition-colors"
                              title="Enviar enlace oficial de Firebase Auth al correo del usuario"
                            >
                              <Mail className="w-3 h-3 text-[#B9522F] shrink-0" />
                              <span>{isSendingReset === u.id ? 'Enviando...' : 'Enviar enlace para crear clave'}</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Estado: Activo / Suspendido */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={isMasterAdmin}
                          onClick={() => handleToggleStatus(u)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all ${
                            isMasterAdmin
                              ? 'bg-neutral-100 text-neutral-600 cursor-default'
                              : u.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-red-100 hover:text-red-800 cursor-pointer'
                              : 'bg-red-100 text-red-800 hover:bg-emerald-100 hover:text-emerald-800 cursor-pointer'
                          }`}
                          title={isMasterAdmin ? 'Cuenta maestra protegida' : 'Click para cambiar estado'}
                        >
                          {u.status === 'active' ? '● Activa' : '✕ Suspendida'}
                        </button>
                      </td>

                      {/* Acciones */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {!hideMasterPrivateDetails && (
                            <>
                              {/* Copiar mensaje WhatsApp completo */}
                              <button
                                type="button"
                                onClick={() => handleCopyCredentialsMessage(u)}
                                className={`p-1.5 rounded-xs transition-colors cursor-pointer ${
                                  isMsgCopied ? 'bg-emerald-700 text-white' : 'text-emerald-700 hover:bg-emerald-50'
                                }`}
                                title="Copiar mensaje con usuario para WhatsApp"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>

                              {/* Botón WhatsApp directo */}
                              {u.phone && (
                                <a
                                  href={`https://wa.me/549${u.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                                    `¡Hola ${u.name}! Tu cuenta en Pampero Catálogo está activa. Usuario: ${u.email}. Ingresá con tu clave desde este acceso limpio: ${window.location.origin}/?acceso=login`
                                  )}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-xs transition-colors"
                                  title="Abrir chat de WhatsApp"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </>
                          )}

                          {/* Eliminar cuenta */}
                          {isMasterAdmin ? (
                            <span 
                              className="px-2 py-0.5 text-amber-700 bg-amber-50 border border-amber-200 rounded-xs text-[10px] font-bold"
                              title="Cuenta Maestra Protegida"
                            >
                              Maestro
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u.id, u.name)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-xs transition-colors cursor-pointer"
                              title="Eliminar cuenta"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL: CREACIÓN DE CUENTA CON ASIGNACIÓN MANUAL DE CLAVE */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl w-full max-w-lg overflow-hidden my-auto animate-fadeIn">
            {/* Header Modal */}
            <div className="bg-[#18231C] text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-[#B9522F] rounded-xs text-white">
                  <Plus className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-sm uppercase tracking-wider">Crear Nueva Cuenta de Usuario</h4>
                  <p className="text-[10px] text-neutral-300">Asigná el rol, perfil y contraseña inicial para el usuario</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-neutral-400 hover:text-white rounded-xs cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Success Notification if already created */}
            {createdSuccessUser ? (
              <div className="p-6 space-y-4">
                <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xs flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h5 className="font-bold text-emerald-950 text-xs uppercase tracking-wider">
                      ¡Cuenta Creada y Sincronizada con Éxito!
                    </h5>
                    <p className="text-xs text-emerald-800 mt-1">
                      El perfil de <strong>{createdSuccessUser.name}</strong> se ha guardado en Cloud Firestore y en el sistema de autenticación.
                    </p>
                  </div>
                </div>

                {/* Resumen de credenciales para entregar al usuario */}
                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                  <span className="text-[10px] uppercase font-bold text-[#6F6860] tracking-wider block">
                    Datos de Acceso Oficiales:
                  </span>
                  <div className="font-mono text-xs space-y-1 bg-white p-2.5 rounded-xs border border-[#DCD4C9]">
                    <div><strong>Usuario / Email:</strong> {createdSuccessUser.email}</div>
                    <div><strong>Rol Asignado:</strong> {createdSuccessUser.type.toUpperCase()}</div>
                    {createdSuccessUser.branch && <div><strong>Sucursal:</strong> {createdSuccessUser.branch}</div>}
                    <div className="text-[11px] text-emerald-700 font-sans mt-1">✓ Enlace oficial de Firebase Auth enviado a {createdSuccessUser.email} para establecer contraseña</div>
                    <div className="text-[11px] text-[#544E47] font-sans mt-1">
                      🔗 Link seguro para compartir: <span className="font-mono font-bold text-[#18231C]">{window.location.origin}/?acceso=login</span> (cierra cualquier sesión previa y abre directamente el inicio de sesión limpio).
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSendPasswordReset(createdSuccessUser)}
                    className="flex-1 py-2 px-3 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Mail className="w-4 h-4 text-[#FDB813]" />
                    <span>Reenviar Enlace de Clave</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyCredentialsMessage(createdSuccessUser)}
                    className="flex-1 py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Copiar Aviso WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedSuccessUser(null);
                      setShowCreateModal(false);
                    }}
                    className="py-2 px-4 border border-[#DCD4C9] hover:bg-[#FAF8F5] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateAccountSubmit} className="p-5 space-y-4">
                {createError && (
                  <div className="p-3 bg-red-50 border border-red-300 rounded-xs text-xs text-red-900 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{createError}</span>
                  </div>
                )}

                {/* 1. Selector de Rol / Tipo */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1.5">
                    1. Elegir Rol de la Cuenta:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewAccountType('empresa')}
                      className={`p-2.5 border rounded-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all ${
                        newAccountType === 'empresa'
                          ? 'border-[#B9522F] bg-emerald-50 text-emerald-950 font-bold shadow-xs'
                          : 'border-[#DCD4C9] bg-[#FAF8F5] text-[#6F6860] hover:bg-white'
                      }`}
                    >
                      <Building2 className="w-5 h-5 text-emerald-700" />
                      <span className="text-[11px] leading-tight">Cliente Empresa</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewAccountType('consumidor')}
                      className={`p-2.5 border rounded-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all ${
                        newAccountType === 'consumidor'
                          ? 'border-[#B9522F] bg-blue-50 text-blue-950 font-bold shadow-xs'
                          : 'border-[#DCD4C9] bg-[#FAF8F5] text-[#6F6860] hover:bg-white'
                      }`}
                    >
                      <User className="w-5 h-5 text-blue-700" />
                      <span className="text-[11px] leading-tight">Consumidor Final</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNewAccountType('empleado');
                        if (!newAccountIsBranch) {
                          setNewAccountBranch('Rotativo');
                        }
                      }}
                      className={`p-2.5 border rounded-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all ${
                        newAccountType === 'empleado'
                          ? 'border-[#B9522F] bg-amber-50 text-amber-950 font-bold shadow-xs'
                          : 'border-[#DCD4C9] bg-[#FAF8F5] text-[#6F6860] hover:bg-white'
                      }`}
                    >
                      <UserCheck className="w-5 h-5 text-amber-700" />
                      <span className="text-[11px] leading-tight">Colaborador / Ventas</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewAccountType('encargado')}
                      className={`p-2.5 border rounded-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all ${
                        newAccountType === 'encargado'
                          ? 'border-[#B9522F] bg-indigo-50 text-indigo-950 font-bold shadow-xs ring-1 ring-indigo-400'
                          : 'border-[#DCD4C9] bg-[#FAF8F5] text-[#6F6860] hover:bg-white'
                      }`}
                    >
                      <Briefcase className="w-5 h-5 text-indigo-700" />
                      <span className="text-[11px] leading-tight">Encargado (Todos Locales)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewAccountType('admin')}
                      className={`p-2.5 border rounded-xs flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all ${
                        newAccountType === 'admin'
                          ? 'border-[#B9522F] bg-purple-50 text-purple-950 font-bold shadow-xs ring-1 ring-purple-400'
                          : 'border-[#DCD4C9] bg-[#FAF8F5] text-[#6F6860] hover:bg-white'
                      }`}
                    >
                      <ShieldCheck className="w-5 h-5 text-purple-700" />
                      <span className="text-[11px] leading-tight">Administrador</span>
                    </button>
                  </div>
                  {newAccountType === 'encargado' && (
                    <p className="text-[11px] text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-xs p-2 mt-2">
                      <strong>Rol Encargado (Colaborador):</strong> Ingresa en categoría Colaborador con permisos de colaborador, pero visualiza y gestiona información de <strong>todos los locales</strong> (sin privilegios de Administrador).
                    </p>
                  )}
                </div>

                {/* 2. Datos Generales de la Cuenta */}
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                        {newAccountType === 'empresa' ? 'Razón Social / Empresa *' : 'Nombre Completo *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={newAccountName}
                        onChange={(e) => setNewAccountName(e.target.value)}
                        placeholder={newAccountType === 'empresa' ? 'Razón Social o Empresa' : 'Ingresar nombre completo'}
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                      />
                    </div>

                    {newAccountType === 'empresa' ? (
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                          Representante / Contacto
                        </label>
                        <input
                          type="text"
                          value={newAccountRepName}
                          onChange={(e) => setNewAccountRepName(e.target.value)}
                          placeholder="Nombre del representante"
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                    ) : newAccountType === 'empleado' ? (
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                          {newAccountIsBranch ? 'Sucursal de Cuenta Suc. *' : 'Sucursal / Rotación RRHH'}
                        </label>
                        <select
                          value={newAccountBranch}
                          onChange={(e) => setNewAccountBranch(e.target.value)}
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-semibold text-[#18231C] outline-none focus:border-[#B9522F]"
                        >
                          {!newAccountIsBranch && (
                            <option value="Rotativo">Rotativo (según horarios RRHH)</option>
                          )}
                          {branchOptions.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}
                  </div>

                  {(newAccountType === 'empleado' || newAccountType === 'encargado') && (
                    <div className="p-3 bg-teal-50/70 border border-teal-300 rounded-xs flex items-center justify-between gap-3">
                      <div className="text-xs text-[#18231C]">
                        <span className="font-bold block">¿Es Cuenta Sucursal ("Suc.")?</span>
                        <span className="text-[11px] text-[#6F6860]">
                          Activalo únicamente en cuentas compartidas de local (Suc. Maipú, Luján o Ciudad). Los empleados individuales rotan según los horarios de RRHH.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNewAccountIsBranch((v) => {
                            const next = !v;
                            if (next && (newAccountBranch === 'Rotativo' || !newAccountBranch)) {
                              setNewAccountBranch(branchOptions[0] || 'Pampero Maipú');
                            } else if (!next && newAccountType === 'empleado') {
                              setNewAccountBranch('Rotativo');
                            }
                            return next;
                          });
                        }}
                        className={`px-3 py-1.5 rounded-xs border text-xs font-black uppercase tracking-wider shrink-0 cursor-pointer transition-colors ${
                          newAccountIsBranch
                            ? 'bg-teal-700 border-teal-800 text-white'
                            : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:bg-teal-100/50'
                        }`}
                      >
                        {newAccountIsBranch ? 'SÍ · Cuenta Suc.' : 'NO · Individual'}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                        Email / Usuario de Acceso *
                      </label>
                      <input
                        type="email"
                        required
                        value={newAccountEmail}
                        onChange={(e) => setNewAccountEmail(e.target.value)}
                        placeholder="correo@empresa.com"
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] font-mono outline-none focus:border-[#B9522F]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                        Teléfono / WhatsApp *
                      </label>
                      <input
                        type="tel"
                        required
                        value={newAccountPhone}
                        onChange={(e) => setNewAccountPhone(e.target.value)}
                        placeholder="Ej: 2612345678"
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                        {newAccountType === 'empresa' ? 'CUIT *' : 'DNI / CUIT *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={newAccountCuit}
                        onChange={(e) => setNewAccountCuit(e.target.value)}
                        placeholder={newAccountType === 'empresa' ? '30-XXXXXXXX-X' : 'XX.XXX.XXX'}
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] font-mono outline-none focus:border-[#B9522F]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                        Dirección / Domicilio
                      </label>
                      <input
                        type="text"
                        value={newAccountAddress}
                        onChange={(e) => setNewAccountAddress(e.target.value)}
                        placeholder="Calle y número"
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                      />
                    </div>
                  </div>

                  {(newAccountType === 'empresa' || newAccountType === 'consumidor') && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                          Sucursal Cercana
                        </label>
                        <select
                          value={newAccountBranch}
                          onChange={(e) => setNewAccountBranch(e.target.value)}
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                        >
                          {branchOptions.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                          Ubicación / Referencia
                        </label>
                        <input
                          type="text"
                          value={newAccountLocation}
                          onChange={(e) => setNewAccountLocation(e.target.value)}
                          placeholder="Parque Ind. / Zona"
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#18231C] mb-1">
                          Link Google Maps
                        </label>
                        <input
                          type="url"
                          value={newAccountLocationUrl}
                          onChange={(e) => setNewAccountLocationUrl(e.target.value)}
                          placeholder="https://maps.google.com/..."
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#B9522F]"
                        />
                      </div>
                    </div>
                  )}

                  {/* 3. CONFIGURACIÓN SEGURA DE CONTRASEÑA VÍA FIREBASE AUTH */}
                  <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xs space-y-2.5 mt-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-950">
                        <Key className="w-4 h-4 text-emerald-700" />
                        <span>Contraseña Inicial de Acceso (Firebase Auth) *</span>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-xs">
                        Mínimo 6 caracteres
                      </span>
                    </div>

                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newAccountPassword}
                        onChange={(e) => setNewAccountPassword(e.target.value)}
                        placeholder="Ingresar contraseña inicial (ej: Pampero2026)"
                        className="w-full px-3 py-2 pr-10 bg-white border border-emerald-300 rounded-xs text-xs font-mono text-[#18231C] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-2 text-neutral-400 hover:text-neutral-700 p-0.5 cursor-pointer"
                        title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <p className="text-[11px] text-emerald-900 leading-relaxed">
                      Esta contraseña se creará directamente en <strong>Firebase Authentication</strong> vinculada al correo <strong>{newAccountEmail || 'indicado'}</strong>. El usuario podrá iniciar sesión inmediatamente con esta clave.
                    </p>
                  </div>
                </div>

                {/* Footer Modal */}
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCD4C9]">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 border border-[#DCD4C9] text-xs font-bold uppercase text-[#6F6860] hover:bg-[#FAF8F5] rounded-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#B9522F] hover:bg-[#A04526] text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Guardar y Habilitar Cuenta</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
