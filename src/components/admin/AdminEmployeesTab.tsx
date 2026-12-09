import React, { useState, useEffect } from 'react';
import { EmployeeAccount } from '../../types';
import { ADMIN_PANEL_TAB_DEFINITIONS } from '../../utils/permissions';
import {
  subscribeToFirestoreEmployees,
  saveFirestoreEmployee,
  deleteFirestoreEmployee,
  createFirebaseAuthAndFirestoreUser,
} from '../../services/firebase';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { 
  UserCheck, 
  UserPlus, 
  ShieldAlert, 
  Check, 
  Trash2, 
  Edit3, 
  Lock, 
  Mail, 
  User, 
  ShieldCheck, 
  Sparkles,
  Search,
  Building2
} from 'lucide-react';

interface AdminEmployeesTabProps {
  triggerSaveNotice: () => void;
}

export const AVAILABLE_TABS_FOR_EMPLOYEE = [
  { id: 'crm', label: 'Tablero de Gestión / CRM (Pedidos y Empresas)' },
  { id: 'rrhh', label: 'Módulo RRHH (Fichaje de Llegada, Horarios y Legajo)' },
  { id: 'costs', label: 'Módulo Costos & Finanzas (Liquidez, Cheques y Caja Chica — Uso Restringido)' },
  { id: 'sales', label: 'Módulo Venta (Cierres Diarios Dragonfish, Empresas, No Venta y Tableros)' },
  ...ADMIN_PANEL_TAB_DEFINITIONS.map((t) => ({ id: t.key, label: `Panel · ${t.label}` })),
];

export const INITIAL_EMPLOYEES: EmployeeAccount[] = [
  {
    id: 'emp-1',
    name: 'Ventas Pampero Maipú',
    email: 'ventas@pamperomaipu.com.ar',
    password: 'ventas_pampero',
    role: 'employee',
    branch: 'Maipú',
    sellerName: 'Ventas Maipú',
    crmScope: 'branch_only',
    allowedTabs: ['products', 'variants', 'prices', 'mass_images', 'promos', 'quotes', 'crm'],
    createdAt: '2025-01-10',
    active: true,
  },
  {
    id: 'emp-2',
    name: 'Operador Ciudad Mendoza',
    email: 'ventas.ciudad@pampero.com.ar',
    password: 'pampero_ciudad',
    role: 'employee',
    branch: 'Ciudad',
    sellerName: 'Ventas Ciudad',
    crmScope: 'branch_only',
    allowedTabs: ['products', 'variants', 'prices', 'quotes', 'crm'],
    createdAt: '2025-02-15',
    active: true,
  },
  {
    id: 'emp-3',
    name: 'Operador Luján de Cuyo',
    email: 'ventas.lujan@pampero.com.ar',
    password: 'pampero_lujan',
    role: 'employee',
    branch: 'Luján',
    sellerName: 'Ventas Luján',
    crmScope: 'branch_only',
    allowedTabs: ['products', 'variants', 'prices', 'quotes', 'crm'],
    createdAt: '2025-03-01',
    active: true,
  },
];

export const AdminEmployeesTab: React.FC<AdminEmployeesTabProps> = ({ triggerSaveNotice }) => {
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();
  const [employees, setEmployees] = useState<EmployeeAccount[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_employees');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  // Subscribe to Cloud Firestore collection 'empleados'
  useEffect(() => {
    const unsubscribe = subscribeToFirestoreEmployees((remote) => {
      if (Array.isArray(remote)) {
        setEmployees(remote);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const [search, setSearch] = useState('');
  const [isEditing, setIsEditing] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [branch, setBranch] = useState(() => configuredBranchNames[0] || 'Pampero Maipú');
  const [sellerName, setSellerName] = useState('');
  const [sellerRole, setSellerRole] = useState<'encargado' | 'local' | 'vendedor'>('vendedor');
  const [isBranchAccount, setIsBranchAccount] = useState(false);
  const [crmScope, setCrmScope] = useState<'all' | 'branch_only' | 'own_only'>('branch_only');
  const [canControlTasks, setCanControlTasks] = useState(false);
  const [allowedTabs, setAllowedTabs] = useState<string[]>(['crm']);

  const handleToggleTab = (tabId: string) => {
    setAllowedTabs((prev) =>
      prev.includes(tabId) ? prev.filter((t) => t !== tabId) : [...prev, tabId]
    );
  };

  const handleSelectAllTabs = () => {
    setAllowedTabs(AVAILABLE_TABS_FOR_EMPLOYEE.filter((t) => t.id !== 'costs').map((t) => t.id));
  };

  const handleDeselectAllTabs = () => {
    setAllowedTabs([]);
  };

  const handleApplyLocalPreset = () => {
    setSellerRole('local');
    setIsBranchAccount(true);
    if (!branch || branch === 'Rotativo' || branch === 'Todas') {
      setBranch(configuredBranchNames[0] || 'Pampero Maipú');
    }
    setCrmScope('branch_only');
    setCanControlTasks(false);
    setAllowedTabs(['crm', 'rrhh']);
  };

  const handleOpenCreate = () => {
    setIsEditing(null);
    setModalError(null);
    setName('');
    setEmail('');
    setPassword('Pampero2026');
    setBranch('Rotativo');
    setSellerName('');
    setSellerRole('vendedor');
    setIsBranchAccount(false);
    setCrmScope('branch_only');
    setCanControlTasks(false);
    setAllowedTabs(['crm']);
    setShowCreateModal(true);
  };

  const handleOpenEdit = (emp: EmployeeAccount) => {
    setIsEditing(emp.id);
    setModalError(null);
    setName(emp.name);
    setEmail(emp.email);
    setPassword(emp.password || '');
    setBranch(resolveConfiguredBranch(emp.branch, true));
    setSellerName(emp.sellerName || '');
    setSellerRole(
      emp.sellerRole === 'encargado'
        ? 'encargado'
        : emp.sellerRole === 'local'
          ? 'local'
          : 'vendedor'
    );
    setIsBranchAccount(Boolean(emp.isBranchAccount));
    setCrmScope(emp.crmScope || (emp.sellerRole === 'encargado' ? 'all' : 'branch_only'));
    setCanControlTasks(Boolean(emp.canControlTasks));
    setAllowedTabs(emp.allowedTabs || []);
    setShowCreateModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    const passClean = password.trim() || (isEditing ? '' : 'Pampero2026');
    if (!isEditing && passClean.length < 6) {
      setModalError('La contraseña debe tener al menos 6 caracteres para Firebase Authentication.');
      return;
    }

    setIsSaving(true);
    setModalError(null);

    try {
      if (isEditing) {
        const existing = employees.find((emp) => emp.id === isEditing);
        const updated: EmployeeAccount = {
          ...existing,
          id: isEditing,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password: passClean || existing?.password || 'Pampero2026',
          role: 'employee',
          sellerRole,
          isBranchAccount,
          branch,
          sellerName: sellerName.trim() || name.trim(),
          crmScope,
          canControlTasks,
          allowedTabs,
          panelTabsConfigured: true,
          rrhhConfigured: true,
          canManageRRHH: Boolean(existing?.canManageRRHH || allowedTabs.includes('rrhh_admin')),
          createdAt: existing?.createdAt || new Date().toISOString().split('T')[0],
          active: existing ? existing.active : true,
        };
        await saveFirestoreEmployee(updated);
      } else {
        // 1. Ejecutar creación atómica en Firebase Authentication
        const newUserPayload = {
          id: `emp-${Date.now()}`,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password: passClean,
          initialPassword: passClean,
          role: 'employee' as const,
          type: 'empleado' as const,
          branch,
          sellerRole,
          isBranchAccount,
          crmScope,
          canControlTasks,
          status: 'active' as const,
          allowedTabs,
          panelTabsConfigured: true,
          rrhhConfigured: true,
          canManageRRHH: allowedTabs.includes('rrhh_admin'),
          crmTabs: ['visits', 'board', 'tasks', 'calendar', 'suppliers'],
        };

        const authResult = await createFirebaseAuthAndFirestoreUser(newUserPayload, passClean, { allowRestoreRevoked: true });
        if (!authResult.success) {
          setModalError(authResult.error || 'Error al crear la cuenta en Firebase Authentication.');
          setIsSaving(false);
          return;
        }

        const assignedId = authResult.uid || newUserPayload.id;
        const newEmp: EmployeeAccount = {
          id: assignedId,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password: passClean,
          role: 'employee',
          sellerRole,
          isBranchAccount,
          branch,
          sellerName: sellerName.trim() || name.trim(),
          crmScope,
          canControlTasks,
          crmTabs: ['visits', 'board', 'tasks', 'calendar', 'suppliers'],
          allowedTabs,
          panelTabsConfigured: true,
          rrhhConfigured: true,
          canManageRRHH: allowedTabs.includes('rrhh_admin'),
          createdAt: new Date().toISOString().split('T')[0],
          active: true,
        };
        await saveFirestoreEmployee(newEmp);
      }

      triggerSaveNotice();
      setShowCreateModal(false);
    } catch (err: any) {
      setModalError(err?.message || 'Error al guardar la cuenta de colaborador.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (id: string) => {
    const emp = employees.find((e) => e.id === id);
    if (emp) {
      await saveFirestoreEmployee({ ...emp, active: !emp.active });
      triggerSaveNotice();
    }
  };

  const handleToggleBranchAccount = async (id: string) => {
    const emp = employees.find((e) => e.id === id);
    if (emp) {
      await saveFirestoreEmployee({ ...emp, isBranchAccount: !Boolean(emp.isBranchAccount) });
      triggerSaveNotice();
    }
  };

  const handleDelete = async (id: string) => {
    const targetEmp = employees.find((e) => e.id === id);
    if (confirm('¿Seguro que deseás dar de baja la cuenta de este operador? No podrá volver a ingresar al sistema.')) {
      setEmployees((prev) => {
        const updated = prev.filter((e) => e.id !== id);
        try {
          localStorage.setItem('pampero_employees', JSON.stringify(updated));
        } catch {}
        return updated;
      });
      await deleteFirestoreEmployee(id, targetEmp?.email);
      triggerSaveNotice();
    }
  };

  const filtered = employees.filter(
    (e) =>
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.email.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
            <Building2 className="w-6 h-6 text-[#FDB813]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                Operadores y Locales
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-black uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Cloud Firestore SDK
              </span>
            </div>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Administración de operadores y colaboradores, asignación de locales/sucursales y configuración de permisos en tiempo real.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="px-4 py-2 bg-[#B9522F] hover:bg-[#A84323] text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Nuevo Operador
        </button>
      </div>

      {/* Search & List */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por nombre o correo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
            />
          </div>
          <span className="text-xs font-bold text-[#6F6860] uppercase">
            {filtered.length} {filtered.length === 1 ? 'Colaborador activo' : 'Colaboradores activos'}
          </span>
        </div>

        {/* Table of employees */}
        <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF8F5] text-[#18231C] uppercase font-bold tracking-wider border-b border-[#DCD4C9]">
              <tr>
                <th className="p-3">Colaborador</th>
                <th className="p-3">Email de Acceso</th>
                <th className="p-3 text-center">Cuenta Suc.</th>
                <th className="p-3">Permisos Habilitados</th>
                <th className="p-3 text-center">Estado</th>
                <th className="p-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[#6F6860]">
                    No se encontraron colaboradores registrados.
                  </td>
                </tr>
              ) : (
                filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#FAF8F5]">
                    <td className="p-3 font-bold text-[#18231C] flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#18231C] text-white flex items-center justify-center font-bold text-xs">
                        {emp.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div>{emp.name}</div>
                        <div className="text-[10px] text-[#6F6860] font-normal">
                          Alta: {emp.createdAt}
                        </div>
                      </div>
                    </td>
                    <td className="p-3 font-mono text-[#6F6860]">
                      <div>{emp.email}</div>
                      <div className="flex flex-wrap items-center gap-1 mt-1 font-sans">
                        <span className="px-1.5 py-0.2 rounded-xs bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-bold">
                          {emp.sellerRole === 'encargado' ? 'Todas' : (emp.branch || 'Maipú')}
                        </span>
                        {emp.isBranchAccount && (
                          <span className="px-1.5 py-0.2 rounded-xs bg-teal-50 text-teal-900 border border-teal-300 text-[10px] font-bold">
                            Cuenta Suc.
                          </span>
                        )}
                        {emp.sellerRole === 'encargado' || emp.crmScope === 'all' ? (
                          <span className="px-1.5 py-0.2 rounded-xs bg-purple-50 text-purple-800 border border-purple-200 text-[10px] font-semibold">
                            Encargado (Todos los locales)
                          </span>
                        ) : emp.crmScope === 'own_only' ? (
                          <span className="px-1.5 py-0.2 rounded-xs bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-semibold">
                            Solo sus pedidos
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 rounded-xs bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                            Solo su local
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleBranchAccount(emp.id)}
                        className={`px-2.5 py-1 rounded-xs text-[10px] font-black uppercase tracking-wider cursor-pointer border transition-colors ${
                          emp.isBranchAccount
                            ? 'bg-teal-700 text-white border-teal-800 hover:bg-teal-800'
                            : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9] hover:bg-teal-50 hover:border-teal-300 hover:text-teal-900'
                        }`}
                        title="Activar/Desactivar modo Cuenta Suc. (pide contraseña de colaborador al operar)"
                      >
                        {emp.isBranchAccount ? 'SÍ · Suc.' : 'NO'}
                      </button>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1 max-w-md">
                        {emp.allowedTabs?.map((t) => {
                          const tabDef = AVAILABLE_TABS_FOR_EMPLOYEE.find((x) => x.id === t);
                          return (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[10px] font-semibold text-[#18231C]"
                            >
                              {tabDef ? tabDef.label.split(' ')[0] : t}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(emp.id)}
                        className={`px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase cursor-pointer ${
                          emp.active
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-neutral-100 text-neutral-600 border border-neutral-300'
                        }`}
                      >
                        {emp.active ? 'Activo' : 'Suspendido'}
                      </button>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(emp)}
                          className="p-1 text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                          title="Editar permisos"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(emp.id)}
                          className="p-1 text-red-500 hover:text-red-700 cursor-pointer"
                          title="Dar de baja"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal create / edit */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <h4 className="font-display text-base uppercase tracking-wider font-bold">
                {isEditing ? 'Editar Colaborador y Permisos' : 'Crear Cuenta de Colaborador'}
              </h4>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-white/60 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-300 rounded-xs text-xs text-red-800 flex items-start gap-2 animate-fadeIn">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-bold block">Error en autenticación / Firestore:</span>
                    <span>{modalError}</span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                  Nombre Completo del Colaborador *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ingresar nombre completo"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                  Correo Electrónico de Ingreso *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@empresa.com"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                  {isEditing ? 'Nueva Contraseña (dejar en blanco para no cambiar)' : 'Contraseña de Acceso *'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required={!isEditing}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresar contraseña"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                    {isBranchAccount ? 'Sucursal de Cuenta Suc. *' : 'Sucursal / Rotación RRHH'}
                  </label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none cursor-pointer"
                  >
                    {!isBranchAccount && (
                      <option value="Rotativo">Rotativo (según horarios RRHH — sin local fijo)</option>
                    )}
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    {!isBranchAccount && (
                      <option value="Todas">Todas (Supervisor / Gerente)</option>
                    )}
                  </select>
                  {!isBranchAccount && (
                    <span className="text-[10px] text-[#6F6860] block mt-1">
                      Los colaboradores individuales rotan según la grilla de horarios de RRHH y operan desde las Cuentas Suc.
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                    Rol Operativo (Tareas y Local) *
                  </label>
                  <select
                    value={sellerRole}
                    onChange={(e) => {
                      const next = e.target.value as 'encargado' | 'local' | 'vendedor';
                      setSellerRole(next);
                      if (next === 'encargado') {
                        setCrmScope('all');
                        setIsBranchAccount(false);
                        setBranch('Todas');
                        setCanControlTasks(true);
                      } else if (next === 'local') {
                        setCrmScope('branch_only');
                        setIsBranchAccount(true);
                        if (branch === 'Todas' || branch === 'Rotativo') {
                          setBranch(configuredBranchNames[0] || 'Pampero Maipú');
                        }
                        setCanControlTasks(true);
                      } else {
                        setCrmScope('branch_only');
                        setIsBranchAccount(false);
                        setBranch('Rotativo');
                      }
                    }}
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none cursor-pointer font-semibold"
                  >
                    <option value="vendedor">Colaborador Individual / Vendedor (Rotativo)</option>
                    <option value="local">Cuenta de Local / Sucursal ("Suc.")</option>
                    <option value="encargado">Encargado General (Ve todos los locales)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                    Identificador de Vendedor (opcional)
                  </label>
                  <input
                    type="text"
                    value={sellerName}
                    onChange={(e) => setSellerName(e.target.value)}
                    placeholder="Nombre o alias de vendedor"
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
                  />
                </div>
              </div>

              <div className="p-3 bg-emerald-50/80 border border-emerald-300 rounded-xs flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-emerald-950">
                  <strong className="block uppercase tracking-wide">Perfil Rápido: Usuario por Local</strong>
                  <span>Ve todo lo de su sucursal asignada (sin ver otros locales ni privilegios admin).</span>
                </div>
                <button
                  type="button"
                  onClick={handleApplyLocalPreset}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer shrink-0"
                >
                  Aplicar Usuario de Local
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] mb-1">
                  Alcance de Privacidad en Gestión / CRM *
                </label>
                <select
                  value={crmScope}
                  onChange={(e) => setCrmScope(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none cursor-pointer font-medium"
                >
                  <option value="branch_only">
                    Solo su Local y los colaboradores de su sucursal (Recomendado para locales)
                  </option>
                  <option value="own_only">
                    Solo sus propios clientes y cotizaciones asignadas (Vendedor individual)
                  </option>
                  <option value="all">
                    Ver todas las empresas y sucursales (Dirección / Supervisor)
                  </option>
                </select>
                <span className="text-[11px] text-[#6F6860] block mt-1">
                  Garantiza que una sucursal no acceda a los pedidos ni clientes privados de las demás sucursales.
                </span>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xs border border-teal-300 bg-teal-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isBranchAccount}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsBranchAccount(checked);
                    if (checked && (!branch || branch === 'Rotativo' || branch === 'Todas')) {
                      setBranch(configuredBranchNames[0] || 'Pampero Maipú');
                    } else if (!checked && sellerRole === 'vendedor') {
                      setBranch('Rotativo');
                    }
                  }}
                  className="mt-0.5 rounded-xs accent-teal-700"
                />
                <div className="text-xs text-[#18231C]">
                  <span className="font-bold block">Cuenta de Local / PC Compartida (Suc. Maipú, Luján o Ciudad)</span>
                  <span className="text-[11px] text-[#6F6860]">
                    Centraliza la operación en la PC de sucursal: exige contraseña del colaborador que está en turno según los horarios de RRHH.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xs border border-amber-300 bg-amber-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={canControlTasks}
                  onChange={(e) => setCanControlTasks(e.target.checked)}
                  className="mt-0.5 rounded-xs accent-[#B9522F]"
                />
                <div className="text-xs text-[#18231C]">
                  <span className="font-bold block">Permiso Controlador de Tareas (Auditoría y Fotos)</span>
                  <span className="text-[11px] text-[#6F6860]">
                    Permite controlar el avance del equipo, ajustar plazos y subir fotos de respaldo en las tareas completadas.
                  </span>
                </div>
              </label>

              {/* Granular permissions checklist */}
              <div className="border-t border-[#DCD4C9] pt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C]">
                    Permisos de Acceso al Panel
                  </label>
                  <div className="flex items-center gap-2 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={handleSelectAllTabs}
                      className="text-[#B9522F] hover:underline cursor-pointer"
                    >
                      Marcar Todos
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={handleDeselectAllTabs}
                      className="text-[#6F6860] hover:underline cursor-pointer"
                    >
                      Desmarcar Todos
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#6F6860]">
                  Elegí exactamente qué secciones del panel podrá ver y editar este usuario.
                </p>

                <div className="space-y-1.5 pt-1">
                  {AVAILABLE_TABS_FOR_EMPLOYEE.map((tab) => {
                    const isChecked = allowedTabs.includes(tab.id);
                    return (
                      <label
                        key={tab.id}
                        className={`flex items-center gap-2.5 p-2 rounded-xs border cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-[#FAF8F5] border-[#B9522F]/40'
                            : 'bg-white border-[#DCD4C9] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleTab(tab.id)}
                          className="rounded-xs accent-[#B9522F]"
                        />
                        <span className="text-xs text-[#18231C] font-semibold">{tab.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="pt-4 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#B9522F] hover:bg-[#A84323] text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Guardar Colaborador
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
