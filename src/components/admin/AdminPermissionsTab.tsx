import React, { useEffect, useMemo, useState } from 'react';
import {
  CostsTabPermissionKey,
  DashboardHubSectionKey,
  EmployeeAccount,
  FinanceTabPermissionKey,
  PricingTabPermissionKey,
  RegisteredUser,
  SalesTabPermissionKey,
} from '../../types';
import {
  saveFirestoreEmployee,
  saveFirestoreUser,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
} from '../../services/firebase';
import {
  AdminPermissionAccountItem,
  collectAdminAccountsForPermissions,
  filterOutLegacyGhostEmployees,
} from '../../utils/teamAccountsRules';
import {
  ADMIN_PANEL_TAB_DEFINITIONS,
  ADMIN_PANEL_TAB_KEYS,
  ALL_COSTS_TAB_KEYS,
  ALL_CRM_STANDARD_TAB_KEYS,
  ALL_DASHBOARD_SECTION_KEYS,
  ALL_FINANCE_TAB_KEYS,
  ALL_PRICING_TAB_KEYS,
  ALL_SALES_TAB_KEYS,
  COSTS_TAB_DEFINITIONS,
  DASHBOARD_SECTION_DEFINITIONS,
  FINANCE_TAB_DEFINITIONS,
  NON_MASTER_PANEL_TAB_KEYS,
  PRICING_SELLER_DEFAULT_TABS,
  PRICING_TAB_DEFINITIONS,
  PermissionBearingAccount,
  SALES_OPERATOR_DEFAULT_TABS,
  SALES_TAB_DEFINITIONS,
  buildFullAdminPermissionsSnapshot,
  resolveAccountAccountingAccess,
  resolveAccountCanControlTasks,
  resolveAccountCrmTabs,
  resolveAccountPanelTabs,
  resolveEmployeeContactsAccess,
  resolveEmployeeCostsTabs,
  resolveEmployeeDashboardSections,
  resolveEmployeeFinanceTabs,
  resolveEmployeePricingTabs,
  resolveEmployeeRRHHAccess,
  resolveEmployeeSalesTabs,
} from '../../utils/permissions';
import {
  BarChart3,
  BookOpen,
  BookUser,
  Calculator,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Filter,
  Kanban,
  Layers,
  Lock,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { BranchIdleTimeoutCard } from './BranchIdleTimeoutCard';
import { useBranchOperatorIdleTimeoutSeconds } from '../../utils/staffHelpers';
import { formatOperatorIdleTimeoutShort } from '../../utils/branchOperatorTimeout';

interface AdminPermissionsTabProps {
  triggerSaveNotice?: () => void;
}

export type CRMTabPermissionKey = 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers';

export const CRM_TAB_DEFINITIONS: {
  key: CRMTabPermissionKey;
  label: string;
  shortLabel: string;
  description: string;
  badge: string;
}[] = [
  {
    key: 'visits',
    label: '1. Visitas comerciales',
    shortLabel: 'Visitas',
    description: 'Prospección de clientes y visitas en terreno',
    badge: 'Kanban Visitas',
  },
  {
    key: 'board',
    label: '2. Seguimiento empresas',
    shortLabel: 'Empresas',
    description: 'Cotizaciones, seña 50%, taller y entregas',
    badge: 'Kanban Empresas',
  },
  {
    key: 'tasks',
    label: '3. Tareas',
    shortLabel: 'Tareas',
    description: 'Tareas operativas, importancia, tiempos límites y avances',
    badge: 'Kanban Tareas',
  },
  {
    key: 'calendar',
    label: '4. Calendario',
    shortLabel: 'Calendario',
    description: 'Agenda compartida de vencimientos, tareas y eventos',
    badge: 'Calendario',
  },
  {
    key: 'suppliers',
    label: '5. Pedidos proveedor',
    shortLabel: 'Proveedores',
    description: 'Control de reposición y compras mayoristas',
    badge: 'Proveedores',
  },
];

type PermissionModuleKey =
  | 'crm'
  | 'sales'
  | 'pricing'
  | 'costs'
  | 'finance'
  | 'accounting'
  | 'rrhh'
  | 'contacts'
  | 'dashboards'
  | 'panel';

interface ModuleCatalogEntry {
  key: PermissionModuleKey;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}

const MODULE_CATALOG: ModuleCatalogEntry[] = [
  {
    key: 'crm',
    title: 'Gestión (CRM & Tareas)',
    subtitle: 'Visitas, seguimiento empresas, tareas, calendario, proveedores y control fotográfico',
    icon: Kanban,
  },
  {
    key: 'sales',
    title: 'Módulo Ventas',
    subtitle: 'Carga público Dragonfish, empresas, no venta, cierres, cta. cte., liquidaciones y bases',
    icon: TrendingUp,
  },
  {
    key: 'pricing',
    title: 'Precios & Cotizador',
    subtitle: 'Consulta rápida de listas maestras y generador de presupuestos corporativos',
    icon: Calculator,
  },
  {
    key: 'costs',
    title: 'Módulo Costos',
    subtitle: 'Facturas de proveedores, gastos de estructura y márgenes reales de rentabilidad',
    icon: Receipt,
  },
  {
    key: 'finance',
    title: 'Módulo Finanzas',
    subtitle: 'Resumen financiero, ctas. ctes. proveedores/clientes, tarjetas/MP, caja chica y cheques',
    icon: Wallet,
  },
  {
    key: 'accounting',
    title: 'Módulo Contabilidad',
    subtitle: 'Libro de movimientos, conciliación bancaria, balance general y plan de cuentas',
    icon: BookOpen,
  },
  {
    key: 'rrhh',
    title: 'Módulo RRHH',
    subtitle: 'Fichaje GPS y legajo personal, más gestión integral de horarios, licencias y vacaciones',
    icon: Users,
  },
  {
    key: 'contacts',
    title: 'Directorio de Contactos',
    subtitle: 'Agenda unificada de colaboradores, clientes corporativos, proveedores y cuentas clave',
    icon: BookUser,
  },
  {
    key: 'dashboards',
    title: 'Centro de Tableros',
    subtitle: 'Tableros gerenciales y operativos (resumen, ventas, cotizaciones, costos, CRM, RRHH y web)',
    icon: BarChart3,
  },
  {
    key: 'panel',
    title: 'Panel de Control',
    subtitle: 'Configuración general del sistema, catálogo, fórmulas, usuarios y auditoría',
    icon: Sliders,
  },
];

interface UnifiedPermissionAccount {
  key: string;
  id: string;
  name: string;
  email: string;
  branch: string;
  isAdmin: boolean;
  isMaster: boolean;
  isBranchAccount: boolean;
  sellerRole: 'admin' | 'encargado' | 'local' | 'vendedor';
  customPermissionsConfigured: boolean;
  permissions: PermissionBearingAccount;
  sourceAdmin?: AdminPermissionAccountItem;
  sourceEmployee?: EmployeeAccount;
}

function getRoleDisplayLabel(acc: UnifiedPermissionAccount): string {
  if (acc.isMaster) return 'Administrador Maestro';
  if (acc.isAdmin) return acc.customPermissionsConfigured ? 'Administrador (Personalizado)' : 'Administrador (Acceso Total)';
  if (acc.sellerRole === 'encargado') return 'Encargado General';
  if (acc.sellerRole === 'local') return 'Encargado de Local';
  return 'Vendedor';
}

export const AdminPermissionsTab: React.FC<AdminPermissionsTabProps> = ({ triggerSaveNotice }) => {
  const [employees, setEmployees] = useState<EmployeeAccount[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_employees');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return filterOutLegacyGhostEmployees(parsed);
      }
    } catch {}
    return [];
  });

  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_registered_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modo de organización: Por Módulo (desplegables) o Por Cuenta (persona)
  const [viewMode, setViewMode] = useState<'by_module' | 'by_account'>('by_module');

  // Filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('TODOS');
  const [roleFilter, setRoleFilter] = useState<
    'TODOS' | 'admin' | 'vendedor' | 'local' | 'encargado' | 'branch_account'
  >('TODOS');

  // Desplegables abiertos
  const [openModules, setOpenModules] = useState<Record<string, boolean>>({});
  const [openAccounts, setOpenAccounts] = useState<Record<string, boolean>>({});
  const [openPanelDrawers, setOpenPanelDrawers] = useState<Record<string, boolean>>({});
  const [openAccountModuleDrawer, setOpenAccountModuleDrawer] = useState<Record<string, PermissionModuleKey | null>>({});
  const [showIdleTimeoutConfig, setShowIdleTimeoutConfig] = useState(false);

  const idleTimeoutSeconds = useBranchOperatorIdleTimeoutSeconds();
  const idleTimeoutShort = formatOperatorIdleTimeoutShort(idleTimeoutSeconds);

  useEffect(() => {
    const unsub = subscribeToFirestoreEmployees((remote) => {
      if (Array.isArray(remote)) {
        const cleaned = filterOutLegacyGhostEmployees(remote);
        setEmployees(cleaned);
        try {
          localStorage.setItem('pampero_employees', JSON.stringify(cleaned));
        } catch {}
      }
    });
    const unsubUsers = subscribeToFirestoreUsers((remoteUsers) => {
      if (Array.isArray(remoteUsers)) {
        setRegisteredUsers(remoteUsers);
        try {
          localStorage.setItem('pampero_registered_users', JSON.stringify(remoteUsers));
        } catch {}
      }
    });
    return () => {
      unsub();
      unsubUsers();
    };
  }, []);

  const showToast = (msg: string) => {
    setSuccessMsg(msg);
    triggerSaveNotice?.();
    window.setTimeout(() => {
      setSuccessMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const adminAccounts = useMemo(
    () => collectAdminAccountsForPermissions(registeredUsers, employees),
    [registeredUsers, employees]
  );

  const adminEmailSet = useMemo(
    () => new Set(adminAccounts.map((a) => a.email.toLowerCase().trim()).filter(Boolean)),
    [adminAccounts]
  );

  const nonAdminEmployees = useMemo(
    () =>
      employees.filter((emp) => {
        const email = String(emp.email || '').toLowerCase().trim();
        const empRole = (emp as { role?: string }).role;
        if (emp.sellerRole === 'admin' || empRole === 'admin') return false;
        if (email && adminEmailSet.has(email)) return false;
        return true;
      }),
    [employees, adminEmailSet]
  );

  const unifiedAccounts = useMemo<UnifiedPermissionAccount[]>(() => {
    const admins: UnifiedPermissionAccount[] = adminAccounts.map((adm) => {
      const mergedPerms: PermissionBearingAccount = {
        ...(adm.sourceEmployee || {}),
        ...(adm.sourceUser || {}),
      };
      return {
        key: `admin:${adm.email || adm.id}`,
        id: adm.id,
        name: adm.name,
        email: adm.email,
        branch: adm.branch || 'Todas',
        isAdmin: true,
        isMaster: adm.isMaster,
        isBranchAccount: false,
        sellerRole: 'admin',
        customPermissionsConfigured: !adm.isMaster && Boolean(mergedPerms.customPermissionsConfigured),
        permissions: mergedPerms,
        sourceAdmin: adm,
        sourceEmployee: adm.sourceEmployee,
      };
    });

    const staff: UnifiedPermissionAccount[] = nonAdminEmployees.map((emp) => {
      const resolvedRole: 'vendedor' | 'local' | 'encargado' =
        emp.sellerRole === 'encargado'
          ? 'encargado'
          : emp.sellerRole === 'local'
            ? 'local'
            : 'vendedor';
      return {
        key: `emp:${emp.id}`,
        id: emp.id,
        name: emp.name || emp.sellerName || emp.email,
        email: emp.email || '',
        branch: resolvedRole === 'encargado' ? 'Todas' : emp.branch || 'Todas',
        isAdmin: false,
        isMaster: false,
        isBranchAccount: Boolean(emp.isBranchAccount),
        sellerRole: resolvedRole,
        customPermissionsConfigured: false,
        permissions: emp,
        sourceEmployee: emp,
      };
    });

    return [...admins, ...staff];
  }, [adminAccounts, nonAdminEmployees]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    unifiedAccounts.forEach((acc) => {
      const b = String(acc.branch || '').trim();
      if (b && b.toLowerCase() !== 'todas') set.add(b);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [unifiedAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedAccounts.filter((acc) => {
      if (roleFilter === 'admin' && !acc.isAdmin) return false;
      if (roleFilter === 'branch_account' && !acc.isBranchAccount) return false;
      if (
        roleFilter !== 'TODOS' &&
        roleFilter !== 'admin' &&
        roleFilter !== 'branch_account' &&
        (acc.isAdmin || acc.sellerRole !== roleFilter)
      ) {
        return false;
      }

      if (branchFilter !== 'TODOS') {
        if (branchFilter === 'TODAS_SUCURSALES') {
          if (acc.branch !== 'Todas') return false;
        } else if (acc.branch.toLowerCase() !== branchFilter.toLowerCase()) {
          return false;
        }
      }

      if (q) {
        const hay = `${acc.name} ${acc.email} ${acc.branch} ${getRoleDisplayLabel(acc)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [unifiedAccounts, roleFilter, branchFilter, searchQuery]);

  const filteredAdmins = useMemo(
    () => filteredAccounts.filter((a) => a.isAdmin),
    [filteredAccounts]
  );
  const filteredStaff = useMemo(
    () => filteredAccounts.filter((a) => !a.isAdmin),
    [filteredAccounts]
  );

  const panelTabsByCategory = useMemo(() => {
    const groups: Array<{ category: string; tabs: typeof ADMIN_PANEL_TAB_DEFINITIONS }> = [];
    ADMIN_PANEL_TAB_DEFINITIONS.filter((tab) => !tab.masterOnly).forEach((tab) => {
      const existing = groups.find((g) => g.category === tab.category);
      if (existing) existing.tabs.push(tab);
      else groups.push({ category: tab.category, tabs: [tab] });
    });
    return groups;
  }, []);

  // --- Resolvers unificados (Admin + Colaborador) ---
  const getCrmTabs = (acc: UnifiedPermissionAccount): CRMTabPermissionKey[] =>
    acc.isMaster
      ? [...ALL_CRM_STANDARD_TAB_KEYS]
      : (resolveAccountCrmTabs(acc.permissions, acc.isAdmin) as CRMTabPermissionKey[]);

  const getCanControlTasks = (acc: UnifiedPermissionAccount): boolean =>
    acc.isMaster ? true : resolveAccountCanControlTasks(acc.permissions, acc.isAdmin);

  const getSalesTabs = (acc: UnifiedPermissionAccount): SalesTabPermissionKey[] =>
    acc.isMaster
      ? [...ALL_SALES_TAB_KEYS]
      : resolveEmployeeSalesTabs(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            salesTabsConfigured: acc.permissions.salesTabsConfigured,
            salesTabs: acc.permissions.salesTabs,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getPricingTabs = (acc: UnifiedPermissionAccount): PricingTabPermissionKey[] =>
    acc.isMaster
      ? [...ALL_PRICING_TAB_KEYS]
      : resolveEmployeePricingTabs(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            pricingTabsConfigured: acc.permissions.pricingTabsConfigured,
            pricingTabs: acc.permissions.pricingTabs,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getCostsTabs = (acc: UnifiedPermissionAccount): CostsTabPermissionKey[] =>
    acc.isMaster
      ? [...ALL_COSTS_TAB_KEYS]
      : resolveEmployeeCostsTabs(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            costsTabsConfigured: acc.permissions.costsTabsConfigured,
            costsTabs: acc.permissions.costsTabs,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getFinanceTabs = (acc: UnifiedPermissionAccount): FinanceTabPermissionKey[] =>
    acc.isMaster
      ? [...ALL_FINANCE_TAB_KEYS]
      : resolveEmployeeFinanceTabs(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            financeTabsConfigured: acc.permissions.financeTabsConfigured,
            financeTabs: acc.permissions.financeTabs,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getAccountingAccess = (acc: UnifiedPermissionAccount): boolean =>
    acc.isMaster ? true : resolveAccountAccountingAccess(acc.permissions, acc.isAdmin);

  const getRRHHAccess = (acc: UnifiedPermissionAccount): boolean =>
    acc.isMaster
      ? true
      : resolveEmployeeRRHHAccess(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            canManageRRHH: acc.permissions.canManageRRHH,
            panelTabsConfigured: acc.permissions.panelTabsConfigured,
            rrhhConfigured: acc.permissions.rrhhConfigured,
            sellerRole: acc.permissions.sellerRole,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getCanManageRRHH = (acc: UnifiedPermissionAccount): boolean => {
    if (acc.isMaster) return true;
    if (acc.isAdmin && !acc.customPermissionsConfigured) return true;
    return Boolean(acc.permissions.canManageRRHH || getPanelTabs(acc).includes('rrhh_admin'));
  };

  const getContactsAccess = (acc: UnifiedPermissionAccount): boolean =>
    acc.isMaster
      ? true
      : resolveEmployeeContactsAccess(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            contactsConfigured: acc.permissions.contactsConfigured,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getDashboardSections = (acc: UnifiedPermissionAccount): DashboardHubSectionKey[] =>
    acc.isMaster
      ? [...ALL_DASHBOARD_SECTION_KEYS]
      : resolveEmployeeDashboardSections(
          {
            allowedTabs: acc.permissions.allowedTabs || [],
            dashboardsConfigured: acc.permissions.dashboardsConfigured,
            dashboardSections: acc.permissions.dashboardSections,
            salesTabs: acc.permissions.salesTabs,
            salesTabsConfigured: acc.permissions.salesTabsConfigured,
            customPermissionsConfigured: acc.permissions.customPermissionsConfigured,
          },
          acc.isAdmin
        );

  const getPanelTabs = (acc: UnifiedPermissionAccount): string[] =>
    resolveAccountPanelTabs(acc.permissions, acc.isAdmin, acc.isMaster);

  const getModuleStatus = (
    acc: UnifiedPermissionAccount,
    modKey: PermissionModuleKey
  ): { enabled: boolean; activeCount: number; totalCount: number; summary: string } => {
    switch (modKey) {
      case 'crm': {
        const tabs = getCrmTabs(acc);
        const total = CRM_TAB_DEFINITIONS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
      case 'sales': {
        const tabs = getSalesTabs(acc);
        const total = SALES_TAB_DEFINITIONS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
      case 'pricing': {
        const tabs = getPricingTabs(acc);
        const total = PRICING_TAB_DEFINITIONS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
      case 'costs': {
        const tabs = getCostsTabs(acc);
        const total = COSTS_TAB_DEFINITIONS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
      case 'finance': {
        const tabs = getFinanceTabs(acc);
        const total = FINANCE_TAB_DEFINITIONS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
      case 'accounting': {
        const on = getAccountingAccess(acc);
        return { enabled: on, activeCount: on ? 1 : 0, totalCount: 1, summary: on ? 'Activo' : 'Sin acceso' };
      }
      case 'rrhh': {
        const on = getRRHHAccess(acc);
        const manage = getCanManageRRHH(acc);
        const count = (on ? 1 : 0) + (manage ? 1 : 0);
        return {
          enabled: on,
          activeCount: count,
          totalCount: 2,
          summary: !on ? 'Sin acceso' : manage ? 'Gestión total' : 'Fichaje',
        };
      }
      case 'contacts': {
        const on = getContactsAccess(acc);
        return { enabled: on, activeCount: on ? 1 : 0, totalCount: 1, summary: on ? 'Activo' : 'Sin acceso' };
      }
      case 'dashboards': {
        const secs = getDashboardSections(acc);
        const total = DASHBOARD_SECTION_DEFINITIONS.length;
        return {
          enabled: secs.length > 0,
          activeCount: secs.length,
          totalCount: total,
          summary: secs.length === 0 ? 'Sin acceso' : `${secs.length}/${total}`,
        };
      }
      case 'panel': {
        const tabs = getPanelTabs(acc);
        const total = acc.isMaster ? ADMIN_PANEL_TAB_DEFINITIONS.length : NON_MASTER_PANEL_TAB_KEYS.length;
        return {
          enabled: tabs.length > 0,
          activeCount: tabs.length,
          totalCount: total,
          summary: tabs.length === 0 ? 'Sin acceso' : `${tabs.length}/${total}`,
        };
      }
    }
  };

  const countActiveModulesForAccount = (acc: UnifiedPermissionAccount): number =>
    MODULE_CATALOG.reduce((sum, m) => sum + (getModuleStatus(acc, m.key).enabled ? 1 : 0), 0);

  // --- Motor unificado de guardado (Admin no maestro + Colaborador) ---
  const persistAccountPermissions = async (
    acc: UnifiedPermissionAccount,
    buildNext: (base: PermissionBearingAccount) => PermissionBearingAccount,
    toastMessage: string
  ) => {
    if (acc.isMaster) return;

    setSavingKey(acc.key);
    try {
      if (acc.isAdmin) {
        // Materializar snapshot completo la primera vez que se personaliza un Administrador
        const basePerms: PermissionBearingAccount = acc.customPermissionsConfigured
          ? { ...acc.permissions, customPermissionsConfigured: true }
          : { ...acc.permissions, ...buildFullAdminPermissionsSnapshot() };

        const nextPerms = buildNext(basePerms);

        const existingUser: RegisteredUser = acc.sourceAdmin?.sourceUser || {
          id: acc.id,
          type: 'admin',
          role: 'admin',
          name: acc.name,
          email: acc.email,
          phone: '',
          branch: acc.branch || 'Todas',
          sellerRole: 'admin',
          createdAt: new Date().toISOString(),
          status: 'active',
          pricingTier: 'Administrador',
        };

        const updatedUser: RegisteredUser = {
          ...existingUser,
          role: 'admin',
          type: 'admin',
          sellerRole: 'admin',
          customPermissionsConfigured:
            nextPerms.customPermissionsConfigured !== undefined
              ? Boolean(nextPerms.customPermissionsConfigured)
              : true,
          allowedTabs: nextPerms.allowedTabs || [],
          crmTabs: nextPerms.crmTabs,
          crmTasksConfigured: Boolean(nextPerms.crmTasksConfigured),
          crmCalendarConfigured: Boolean(nextPerms.crmCalendarConfigured),
          costsTabs: nextPerms.costsTabs,
          costsTabsConfigured: Boolean(nextPerms.costsTabsConfigured),
          financeTabs: nextPerms.financeTabs,
          financeTabsConfigured: Boolean(nextPerms.financeTabsConfigured),
          salesTabs: nextPerms.salesTabs,
          salesTabsConfigured: Boolean(nextPerms.salesTabsConfigured),
          pricingTabs: nextPerms.pricingTabs,
          pricingTabsConfigured: Boolean(nextPerms.pricingTabsConfigured),
          dashboardSections: nextPerms.dashboardSections,
          dashboardsConfigured: Boolean(nextPerms.dashboardsConfigured),
          contactsConfigured: Boolean(nextPerms.contactsConfigured),
          accountingConfigured: Boolean(nextPerms.accountingConfigured),
          panelTabsConfigured: Boolean(nextPerms.panelTabsConfigured),
          rrhhConfigured: Boolean(nextPerms.rrhhConfigured),
          canManageRRHH: Boolean(nextPerms.canManageRRHH),
          canControlTasks: Boolean(nextPerms.canControlTasks),
          updatedAt: new Date().toISOString(),
        };

        setRegisteredUsers((prev) => {
          const emailLow = (updatedUser.email || '').toLowerCase().trim();
          const next = [
            updatedUser,
            ...prev.filter(
              (u) =>
                u.id !== updatedUser.id &&
                (!emailLow || (u.email || '').toLowerCase().trim() !== emailLow)
            ),
          ];
          try {
            localStorage.setItem('pampero_registered_users', JSON.stringify(next));
          } catch {}
          return next;
        });

        await saveFirestoreUser(updatedUser);

        // Si existe registro espejo en employees, mantener sincronizado
        if (acc.sourceEmployee) {
          const updatedMirror: EmployeeAccount = {
            ...acc.sourceEmployee,
            allowedTabs: updatedUser.allowedTabs || [],
            crmTabs: updatedUser.crmTabs,
            crmTasksConfigured: updatedUser.crmTasksConfigured,
            crmCalendarConfigured: updatedUser.crmCalendarConfigured,
            costsTabs: updatedUser.costsTabs,
            costsTabsConfigured: updatedUser.costsTabsConfigured,
            financeTabs: updatedUser.financeTabs,
            financeTabsConfigured: updatedUser.financeTabsConfigured,
            salesTabs: updatedUser.salesTabs,
            salesTabsConfigured: updatedUser.salesTabsConfigured,
            pricingTabs: updatedUser.pricingTabs,
            pricingTabsConfigured: updatedUser.pricingTabsConfigured,
            dashboardSections: updatedUser.dashboardSections,
            dashboardsConfigured: updatedUser.dashboardsConfigured,
            contactsConfigured: updatedUser.contactsConfigured,
            panelTabsConfigured: updatedUser.panelTabsConfigured,
            rrhhConfigured: updatedUser.rrhhConfigured,
            canManageRRHH: updatedUser.canManageRRHH,
            canControlTasks: updatedUser.canControlTasks,
          };
          await saveFirestoreEmployee(updatedMirror);
        }

        showToast(toastMessage);
      } else if (acc.sourceEmployee) {
        const nextPerms = buildNext(acc.sourceEmployee);
        const updatedEmp: EmployeeAccount = {
          ...acc.sourceEmployee,
          ...nextPerms,
          allowedTabs: nextPerms.allowedTabs || [],
        };

        setEmployees((prev) => {
          const next = prev.map((e) => (e.id === updatedEmp.id ? updatedEmp : e));
          try {
            localStorage.setItem('pampero_employees', JSON.stringify(next));
          } catch {}
          return next;
        });

        await saveFirestoreEmployee(updatedEmp);
        showToast(toastMessage);
      }
    } catch (err) {
      console.error('[PERMISOS] Error guardando permisos:', err);
    } finally {
      setSavingKey(null);
    }
  };

  // --- Handlers de edición de permisos (uniformes para Admin y Colaborador) ---
  const handleToggleCrmTab = (acc: UnifiedPermissionAccount, tabKey: CRMTabPermissionKey) => {
    const current = getCrmTabs(acc);
    const nextTabs = current.includes(tabKey)
      ? current.filter((t) => t !== tabKey)
      : [...current, tabKey];
    persistAccountPermissions(
      acc,
      (base) => ({
        ...base,
        crmTabs: nextTabs,
        crmTasksConfigured: true,
        crmCalendarConfigured: true,
        allowedTabs:
          nextTabs.length > 0
            ? Array.from(new Set([...(base.allowedTabs || []), 'crm']))
            : (base.allowedTabs || []).filter((t) => t !== 'crm'),
      }),
      `Gestión (CRM) actualizado para ${acc.name}`
    );
  };

  const handleSetCrmModule = (acc: UnifiedPermissionAccount, enable: boolean) => {
    const nextTabs: CRMTabPermissionKey[] = enable ? [...ALL_CRM_STANDARD_TAB_KEYS] : [];
    persistAccountPermissions(
      acc,
      (base) => ({
        ...base,
        crmTabs: nextTabs,
        crmTasksConfigured: true,
        crmCalendarConfigured: true,
        canControlTasks: enable ? base.canControlTasks : false,
        allowedTabs: enable
          ? Array.from(new Set([...(base.allowedTabs || []), 'crm']))
          : (base.allowedTabs || []).filter((t) => t !== 'crm'),
      }),
      enable ? `Gestión habilitado completo para ${acc.name}` : `Gestión desactivado para ${acc.name}`
    );
  };

  const handleToggleTaskControl = (acc: UnifiedPermissionAccount) => {
    const next = !getCanControlTasks(acc);
    persistAccountPermissions(
      acc,
      (base) => ({
        ...base,
        canControlTasks: next,
      }),
      next
        ? `${acc.name} puede controlar tareas y subir fotos de respaldo`
        : `Control de tareas desactivado para ${acc.name}`
    );
  };

  const handleToggleSalesTab = (acc: UnifiedPermissionAccount, key: SalesTabPermissionKey) => {
    const current = getSalesTabs(acc);
    const nextTabs = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'sales');
        return {
          ...base,
          salesTabsConfigured: true,
          salesTabs: nextTabs,
          allowedTabs: nextTabs.length > 0 ? [...cleanAllowed, 'sales'] : cleanAllowed,
        };
      },
      `Módulo Ventas actualizado para ${acc.name}`
    );
  };

  const handleSetSalesPreset = (
    acc: UnifiedPermissionAccount,
    nextTabs: SalesTabPermissionKey[],
    label: string
  ) => {
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'sales');
        return {
          ...base,
          salesTabsConfigured: true,
          salesTabs: [...nextTabs],
          allowedTabs: nextTabs.length > 0 ? [...cleanAllowed, 'sales'] : cleanAllowed,
        };
      },
      `${label} en Ventas aplicado a ${acc.name}`
    );
  };

  const handleTogglePricingTab = (acc: UnifiedPermissionAccount, key: PricingTabPermissionKey) => {
    const current = getPricingTabs(acc);
    const nextTabs = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'pricing');
        return {
          ...base,
          pricingTabsConfigured: true,
          pricingTabs: nextTabs,
          allowedTabs: nextTabs.length > 0 ? [...cleanAllowed, 'pricing'] : cleanAllowed,
        };
      },
      `Precios & Cotizador actualizado para ${acc.name}`
    );
  };

  const handleSetPricingModule = (acc: UnifiedPermissionAccount, enable: boolean) => {
    const nextTabs: PricingTabPermissionKey[] = enable ? [...PRICING_SELLER_DEFAULT_TABS] : [];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'pricing');
        return {
          ...base,
          pricingTabsConfigured: true,
          pricingTabs: nextTabs,
          allowedTabs: enable ? [...cleanAllowed, 'pricing'] : cleanAllowed,
        };
      },
      enable ? `Precios & Cotizador habilitado para ${acc.name}` : `Precios & Cotizador desactivado para ${acc.name}`
    );
  };

  const handleToggleCostsTab = (acc: UnifiedPermissionAccount, key: CostsTabPermissionKey) => {
    const current = getCostsTabs(acc);
    const nextTabs = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'costs');
        return {
          ...base,
          costsTabsConfigured: true,
          costsTabs: nextTabs,
          allowedTabs: nextTabs.length > 0 ? [...cleanAllowed, 'costs'] : cleanAllowed,
        };
      },
      `Módulo Costos actualizado para ${acc.name}`
    );
  };

  const handleSetCostsModule = (acc: UnifiedPermissionAccount, enable: boolean) => {
    const nextTabs: CostsTabPermissionKey[] = enable ? [...ALL_COSTS_TAB_KEYS] : [];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'costs');
        return {
          ...base,
          costsTabsConfigured: true,
          costsTabs: nextTabs,
          allowedTabs: enable ? [...cleanAllowed, 'costs'] : cleanAllowed,
        };
      },
      enable ? `Costos habilitado completo para ${acc.name}` : `Costos desactivado para ${acc.name}`
    );
  };

  const handleToggleFinanceTab = (acc: UnifiedPermissionAccount, key: FinanceTabPermissionKey) => {
    const current = getFinanceTabs(acc);
    const nextTabs = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'finance');
        return {
          ...base,
          financeTabsConfigured: true,
          financeTabs: nextTabs,
          allowedTabs: nextTabs.length > 0 ? [...cleanAllowed, 'finance'] : cleanAllowed,
        };
      },
      `Módulo Finanzas actualizado para ${acc.name}`
    );
  };

  const handleSetFinanceModule = (acc: UnifiedPermissionAccount, enable: boolean) => {
    const nextTabs: FinanceTabPermissionKey[] = enable ? [...ALL_FINANCE_TAB_KEYS] : [];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'finance');
        return {
          ...base,
          financeTabsConfigured: true,
          financeTabs: nextTabs,
          allowedTabs: enable ? [...cleanAllowed, 'finance'] : cleanAllowed,
        };
      },
      enable ? `Finanzas habilitado completo para ${acc.name}` : `Finanzas desactivado para ${acc.name}`
    );
  };

  const handleToggleAccounting = (acc: UnifiedPermissionAccount) => {
    const next = !getAccountingAccess(acc);
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'accounting');
        return {
          ...base,
          accountingConfigured: true,
          allowedTabs: next ? [...cleanAllowed, 'accounting'] : cleanAllowed,
        };
      },
      next ? `Contabilidad habilitada para ${acc.name}` : `Contabilidad desactivada para ${acc.name}`
    );
  };

  const handleToggleRRHH = (acc: UnifiedPermissionAccount) => {
    const next = !getRRHHAccess(acc);
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter(
          (t) => t !== 'rrhh' && (next || t !== 'rrhh_admin')
        );
        return {
          ...base,
          rrhhConfigured: true,
          canManageRRHH: next ? Boolean(base.canManageRRHH) : false,
          allowedTabs: next ? [...cleanAllowed, 'rrhh'] : cleanAllowed,
        };
      },
      next ? `RRHH habilitado para ${acc.name}` : `RRHH desactivado para ${acc.name}`
    );
  };

  const handleToggleManageRRHH = (acc: UnifiedPermissionAccount) => {
    const next = !getCanManageRRHH(acc);
    persistAccountPermissions(
      acc,
      (base) => {
        const baseAllowed = base.allowedTabs || [];
        const nextAllowed = next
          ? Array.from(new Set([...baseAllowed, 'rrhh']))
          : baseAllowed.filter((t) => t !== 'rrhh_admin');
        return {
          ...base,
          rrhhConfigured: true,
          canManageRRHH: next,
          allowedTabs: nextAllowed,
        };
      },
      next
        ? `${acc.name} ahora puede gestionar legajos, horarios y vacaciones`
        : `Gestión RRHH removida para ${acc.name}`
    );
  };

  const handleToggleContacts = (acc: UnifiedPermissionAccount) => {
    const next = !getContactsAccess(acc);
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'contacts');
        return {
          ...base,
          contactsConfigured: true,
          allowedTabs: next ? [...cleanAllowed, 'contacts'] : cleanAllowed,
        };
      },
      next ? `Contactos habilitado para ${acc.name}` : `Contactos desactivado para ${acc.name}`
    );
  };

  const handleToggleDashboardSection = (
    acc: UnifiedPermissionAccount,
    key: DashboardHubSectionKey
  ) => {
    const current = getDashboardSections(acc);
    const nextSections = current.includes(key)
      ? current.filter((k) => k !== key)
      : [...current, key];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'dashboards');
        return {
          ...base,
          dashboardsConfigured: true,
          dashboardSections: nextSections,
          allowedTabs: nextSections.length > 0 ? [...cleanAllowed, 'dashboards'] : cleanAllowed,
        };
      },
      `Centro de Tableros actualizado para ${acc.name}`
    );
  };

  const handleSetDashboardsModule = (acc: UnifiedPermissionAccount, enable: boolean) => {
    const nextSections: DashboardHubSectionKey[] = enable ? [...ALL_DASHBOARD_SECTION_KEYS] : [];
    persistAccountPermissions(
      acc,
      (base) => {
        const cleanAllowed = (base.allowedTabs || []).filter((t) => t !== 'dashboards');
        return {
          ...base,
          dashboardsConfigured: true,
          dashboardSections: nextSections,
          allowedTabs: enable ? [...cleanAllowed, 'dashboards'] : cleanAllowed,
        };
      },
      enable ? `Tableros habilitados completos para ${acc.name}` : `Tableros desactivados para ${acc.name}`
    );
  };

  const handleTogglePanelTab = (acc: UnifiedPermissionAccount, panelKey: string) => {
    const current = getPanelTabs(acc);
    const nextPanelTabs = current.includes(panelKey)
      ? current.filter((k) => k !== panelKey)
      : [...current, panelKey];
    persistAccountPermissions(
      acc,
      (base) => {
        const nonPanel = (base.allowedTabs || []).filter((k) => !ADMIN_PANEL_TAB_KEYS.has(k));
        return {
          ...base,
          panelTabsConfigured: true,
          allowedTabs: Array.from(new Set([...nonPanel, ...nextPanelTabs])),
          canManageRRHH: nextPanelTabs.includes('rrhh_admin') ? true : base.canManageRRHH,
        };
      },
      `Panel de Control actualizado para ${acc.name}`
    );
  };

  const handleTogglePanelCategory = (
    acc: UnifiedPermissionAccount,
    categoryKeys: string[],
    grant: boolean
  ) => {
    const current = new Set(getPanelTabs(acc));
    categoryKeys.forEach((k) => {
      if (grant) current.add(k);
      else current.delete(k);
    });
    const nextPanelTabs = Array.from(current);
    persistAccountPermissions(
      acc,
      (base) => {
        const nonPanel = (base.allowedTabs || []).filter((k) => !ADMIN_PANEL_TAB_KEYS.has(k));
        return {
          ...base,
          panelTabsConfigured: true,
          allowedTabs: Array.from(new Set([...nonPanel, ...nextPanelTabs])),
        };
      },
      grant ? `Grupo del Panel habilitado para ${acc.name}` : `Grupo del Panel quitado para ${acc.name}`
    );
  };

  const handleSetAllPanelTabs = (acc: UnifiedPermissionAccount, grant: boolean) => {
    const nextPanelTabs = grant ? [...NON_MASTER_PANEL_TAB_KEYS] : [];
    persistAccountPermissions(
      acc,
      (base) => {
        const nonPanel = (base.allowedTabs || []).filter((k) => !ADMIN_PANEL_TAB_KEYS.has(k));
        return {
          ...base,
          panelTabsConfigured: true,
          allowedTabs: Array.from(new Set([...nonPanel, ...nextPanelTabs])),
        };
      },
      grant
        ? `Todas las ventanas del Panel habilitadas para ${acc.name}`
        : `Panel de Control desactivado para ${acc.name}`
    );
  };

  const handleRestoreFullAdmin = (acc: UnifiedPermissionAccount) => {
    if (!acc.isAdmin || acc.isMaster) return;
    persistAccountPermissions(
      acc,
      () => ({
        ...buildFullAdminPermissionsSnapshot(),
        customPermissionsConfigured: false,
      }),
      `${acc.name} restaurado a Administrador con Acceso Total`
    );
  };

  const handleRevokeAllAccount = (acc: UnifiedPermissionAccount) => {
    if (acc.isMaster) return;
    persistAccountPermissions(
      acc,
      (base) => ({
        ...base,
        customPermissionsConfigured: acc.isAdmin ? true : undefined,
        allowedTabs: [],
        crmTabs: [],
        crmTasksConfigured: true,
        crmCalendarConfigured: true,
        costsTabs: [],
        costsTabsConfigured: true,
        financeTabs: [],
        financeTabsConfigured: true,
        salesTabs: [],
        salesTabsConfigured: true,
        pricingTabs: [],
        pricingTabsConfigured: true,
        dashboardSections: [],
        dashboardsConfigured: true,
        contactsConfigured: true,
        accountingConfigured: true,
        panelTabsConfigured: true,
        rrhhConfigured: true,
        canManageRRHH: false,
        canControlTasks: false,
      }),
      `Todos los módulos desactivados para ${acc.name}`
    );
  };

  const handleGrantAllAccount = (acc: UnifiedPermissionAccount) => {
    if (acc.isMaster) return;
    if (acc.isAdmin) {
      handleRestoreFullAdmin(acc);
      return;
    }
    const snap = buildFullAdminPermissionsSnapshot();
    persistAccountPermissions(
      acc,
      (base) => ({
        ...base,
        allowedTabs: snap.allowedTabs.filter((t) => !ADMIN_PANEL_TAB_KEYS.has(t)),
        crmTabs: snap.crmTabs,
        crmTasksConfigured: true,
        crmCalendarConfigured: true,
        costsTabs: snap.costsTabs,
        costsTabsConfigured: true,
        financeTabs: snap.financeTabs,
        financeTabsConfigured: true,
        salesTabs: snap.salesTabs,
        salesTabsConfigured: true,
        pricingTabs: snap.pricingTabs,
        pricingTabsConfigured: true,
        dashboardSections: snap.dashboardSections,
        dashboardsConfigured: true,
        contactsConfigured: true,
        accountingConfigured: true,
        rrhhConfigured: true,
        canManageRRHH: false,
      }),
      `Módulos operativos habilitados para ${acc.name}`
    );
  };

  const handleChangeRole = async (
    acc: UnifiedPermissionAccount,
    nextRole: 'admin' | 'encargado' | 'local' | 'vendedor'
  ) => {
    if (acc.isMaster) return;
    setSavingKey(acc.key);
    try {
      if (nextRole === 'admin') {
        const existingUser = acc.sourceAdmin?.sourceUser ||
          registeredUsers.find(
            (u) =>
              (acc.email && (u.email || '').toLowerCase().trim() === acc.email.toLowerCase().trim()) ||
              u.id === acc.id
          );
        const promotedUser: RegisteredUser = {
          ...(existingUser || {
            id: acc.id,
            name: acc.name,
            email: acc.email,
            phone: '',
            createdAt: new Date().toISOString(),
            status: 'active' as const,
          }),
          role: 'admin',
          type: 'admin',
          sellerRole: 'admin',
          branch: 'Todas',
          pricingTier: 'Administrador',
          customPermissionsConfigured: false,
        };
        await saveFirestoreUser(promotedUser);
        if (acc.sourceEmployee) {
          await saveFirestoreEmployee({
            ...acc.sourceEmployee,
            sellerRole: 'admin',
            branch: 'Todas',
            crmScope: 'all',
          });
        }
        showToast(`${acc.name} promovido a Administrador`);
      } else {
        const nextBranch =
          nextRole === 'encargado'
            ? 'Todas'
            : acc.branch && acc.branch !== 'Todas'
              ? acc.branch
              : 'Pampero Maipú';
        const existingUser =
          acc.sourceAdmin?.sourceUser ||
          registeredUsers.find(
            (u) =>
              (acc.email && (u.email || '').toLowerCase().trim() === acc.email.toLowerCase().trim()) ||
              u.id === acc.id
          );
        if (existingUser) {
          await saveFirestoreUser({
            ...existingUser,
            role: 'employee',
            type: 'empleado',
            sellerRole: nextRole,
            branch: nextBranch,
            customPermissionsConfigured: false,
          });
        }
        const nextEmp: EmployeeAccount = {
          ...(acc.sourceEmployee || {
            id: acc.id,
            name: acc.name,
            sellerName: acc.name,
            email: acc.email,
            createdAt: new Date().toISOString(),
            active: true,
          }),
          role: 'employee',
          sellerRole: nextRole,
          branch: nextBranch,
          crmScope: nextRole === 'encargado' ? 'all' : 'branch_only',
          canControlTasks:
            nextRole === 'encargado' || nextRole === 'local'
              ? true
              : Boolean(acc.sourceEmployee?.canControlTasks),
          allowedTabs: acc.sourceEmployee?.allowedTabs || ['crm', 'pricing', 'sales'],
        };
        await saveFirestoreEmployee(nextEmp);
        showToast(
          `${acc.name} cambiado a ${
            nextRole === 'encargado'
              ? 'Encargado General'
              : nextRole === 'local'
                ? 'Encargado de Local'
                : 'Vendedor'
          }`
        );
      }
    } catch (err) {
      console.error('[PERMISOS] Error cambiando rol:', err);
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleBranchAccount = async (acc: UnifiedPermissionAccount) => {
    if (acc.isAdmin || !acc.sourceEmployee) return;
    const nextIsBranch = !Boolean(acc.sourceEmployee.isBranchAccount);
    const updatedEmp: EmployeeAccount = {
      ...acc.sourceEmployee,
      isBranchAccount: nextIsBranch,
    };
    setSavingKey(acc.key);
    try {
      await saveFirestoreEmployee(updatedEmp);
      showToast(
        nextIsBranch
          ? `${acc.name} configurada como Cuenta Sucursal (pide clave tras ${idleTimeoutShort})`
          : `${acc.name} configurada como cuenta individual`
      );
    } finally {
      setSavingKey(null);
    }
  };

  const toggleModuleOpen = (key: PermissionModuleKey) => {
    setOpenModules((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAccountOpen = (key: string) => {
    setOpenAccounts((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const anyModuleOpen = MODULE_CATALOG.some((m) => openModules[m.key]);
  const handleToggleAllModules = () => {
    if (anyModuleOpen) {
      setOpenModules({});
    } else {
      const next: Record<string, boolean> = {};
      MODULE_CATALOG.forEach((m) => {
        next[m.key] = true;
      });
      setOpenModules(next);
    }
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' || branchFilter !== 'TODOS' || roleFilter !== 'TODOS';

  // --- Renderer reutilizable de controles de UN módulo para UNA cuenta ---
  const renderModuleControlsForAccount = (
    acc: UnifiedPermissionAccount,
    modKey: PermissionModuleKey
  ) => {
    const isBusy = savingKey === acc.key;
    const status = getModuleStatus(acc, modKey);

    if (acc.isMaster) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6F6860]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#18231C]">
            <Lock className="w-3.5 h-3.5 text-[#B47B00]" />
            Acceso total protegido · Cuenta Maestra
          </span>
          <span className="font-mono text-[11px] tabular-nums text-emerald-800 font-bold">
            {status.summary}
          </span>
        </div>
      );
    }

    const chipClass = (active: boolean) =>
      `px-2.5 py-1 text-[11px] font-semibold rounded-xs border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
        active
          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
          : 'bg-white text-[#57514A] border-[#DCD4C9] hover:border-[#18231C] hover:text-[#18231C]'
      }`;

    const masterToggleBtn = (on: boolean, onClick: () => void, labelOn = 'Activo', labelOff = 'Sin acceso') => (
      <button
        type="button"
        disabled={isBusy}
        onClick={onClick}
        className={`px-2.5 py-1 text-[11px] font-bold rounded-xs border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
          on
            ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
            : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9] hover:bg-[#ECE5DC] hover:text-[#18231C]'
        }`}
      >
        <span
          className={`w-2 h-2 rounded-full ${on ? 'bg-emerald-600' : 'bg-[#B9B0A4]'}`}
          aria-hidden="true"
        />
        <span>{on ? labelOn : labelOff}</span>
      </button>
    );

    switch (modKey) {
      case 'crm': {
        const activeTabs = getCrmTabs(acc);
        const canCtrl = getCanControlTasks(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(
              activeTabs.length > 0,
              () => handleSetCrmModule(acc, activeTabs.length === 0),
              activeTabs.length === CRM_TAB_DEFINITIONS.length
                ? `Completo (${activeTabs.length}/${CRM_TAB_DEFINITIONS.length})`
                : `Parcial (${activeTabs.length}/${CRM_TAB_DEFINITIONS.length})`
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {CRM_TAB_DEFINITIONS.map((tab) => {
                const active = activeTabs.includes(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleCrmTab(acc, tab.key)}
                    title={tab.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{tab.shortLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleToggleTaskControl(acc)}
                title="Permite auditar tareas y subir fotos de respaldo"
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-xs border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  canCtrl
                    ? 'bg-[#B9522F] text-white border-[#B9522F]'
                    : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:border-[#B9522F] hover:text-[#B9522F]'
                }`}
              >
                <Camera className="w-3 h-3" />
                <span>Control Tareas</span>
              </button>
            </div>
          </div>
        );
      }

      case 'sales': {
        const activeTabs = getSalesTabs(acc);
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {masterToggleBtn(
                activeTabs.length > 0,
                () =>
                  handleSetSalesPreset(
                    acc,
                    activeTabs.length === 0 ? [...ALL_SALES_TAB_KEYS] : [],
                    activeTabs.length === 0 ? 'Acceso completo' : 'Acceso quitado'
                  ),
                activeTabs.length === ALL_SALES_TAB_KEYS.length
                  ? `Completo (${activeTabs.length}/${ALL_SALES_TAB_KEYS.length})`
                  : `Parcial (${activeTabs.length}/${ALL_SALES_TAB_KEYS.length})`
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSetSalesPreset(acc, [...SALES_OPERATOR_DEFAULT_TABS], 'Preset Operador')}
                className="px-2 py-1 text-[11px] font-medium text-[#18231C] bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs whitespace-nowrap cursor-pointer"
              >
                Preset Operador (4)
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSetSalesPreset(acc, [...ALL_SALES_TAB_KEYS], 'Todas las pestañas')}
                className="px-2 py-1 text-[11px] font-medium text-[#18231C] bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs whitespace-nowrap cursor-pointer"
              >
                Todas (8)
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SALES_TAB_DEFINITIONS.map((tab) => {
                const active = activeTabs.includes(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleSalesTab(acc, tab.key)}
                    title={tab.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'pricing': {
        const activeTabs = getPricingTabs(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(
              activeTabs.length > 0,
              () => handleSetPricingModule(acc, activeTabs.length === 0),
              `Activo (${activeTabs.length}/${PRICING_TAB_DEFINITIONS.length})`
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {PRICING_TAB_DEFINITIONS.map((tab) => {
                const active = activeTabs.includes(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleTogglePricingTab(acc, tab.key)}
                    title={tab.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{tab.key === 'listas' ? 'Listas de Precios' : 'Cotizador & Presupuestos'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'costs': {
        const activeTabs = getCostsTabs(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(
              activeTabs.length > 0,
              () => handleSetCostsModule(acc, activeTabs.length === 0),
              `Activo (${activeTabs.length}/${COSTS_TAB_DEFINITIONS.length})`
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {COSTS_TAB_DEFINITIONS.map((tab) => {
                const active = activeTabs.includes(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleCostsTab(acc, tab.key)}
                    title={tab.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'finance': {
        const activeTabs = getFinanceTabs(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(
              activeTabs.length > 0,
              () => handleSetFinanceModule(acc, activeTabs.length === 0),
              `Activo (${activeTabs.length}/${FINANCE_TAB_DEFINITIONS.length})`
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {FINANCE_TAB_DEFINITIONS.map((tab) => {
                const active = activeTabs.includes(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleFinanceTab(acc, tab.key)}
                    title={tab.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'accounting': {
        const on = getAccountingAccess(acc);
        return (
          <div className="flex flex-wrap items-center gap-2.5">
            {masterToggleBtn(on, () => handleToggleAccounting(acc), 'Habilitado', 'Sin acceso')}
            <span className="text-[11px] text-[#6F6860]">
              Libro diario, conciliación bancaria, balance y plan de cuentas
            </span>
          </div>
        );
      }

      case 'rrhh': {
        const hasRrhh = getRRHHAccess(acc);
        const canManage = getCanManageRRHH(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(hasRrhh, () => handleToggleRRHH(acc), 'Acceso RRHH', 'Sin acceso')}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleToggleManageRRHH(acc)}
              className={chipClass(canManage)}
            >
              {canManage && <Check className="w-3 h-3" />}
              <span>Gestión RRHH (Legajos, Horarios y Vacaciones)</span>
            </button>
          </div>
        );
      }

      case 'contacts': {
        const on = getContactsAccess(acc);
        return (
          <div className="flex flex-wrap items-center gap-2.5">
            {masterToggleBtn(on, () => handleToggleContacts(acc), 'Habilitado', 'Sin acceso')}
            <span className="text-[11px] text-[#6F6860]">
              Agenda unificada de colaboradores, clientes, proveedores y cuentas clave
            </span>
          </div>
        );
      }

      case 'dashboards': {
        const activeSecs = getDashboardSections(acc);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {masterToggleBtn(
              activeSecs.length > 0,
              () => handleSetDashboardsModule(acc, activeSecs.length === 0),
              `Activo (${activeSecs.length}/${DASHBOARD_SECTION_DEFINITIONS.length})`
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {DASHBOARD_SECTION_DEFINITIONS.map((sec) => {
                const active = activeSecs.includes(sec.key);
                return (
                  <button
                    key={sec.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleDashboardSection(acc, sec.key)}
                    title={sec.description}
                    className={chipClass(active)}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'panel': {
        const activeTabs = getPanelTabs(acc);
        const total = NON_MASTER_PANEL_TAB_KEYS.length;
        const drawerKey = `${viewMode}:${acc.key}`;
        const isDrawerOpen = Boolean(openPanelDrawers[drawerKey]);
        return (
          <div className="space-y-2.5 w-full">
            <div className="flex flex-wrap items-center gap-2">
              {masterToggleBtn(
                activeTabs.length > 0,
                () => handleSetAllPanelTabs(acc, activeTabs.length === 0),
                activeTabs.length === total
                  ? `Todas (${activeTabs.length}/${total})`
                  : `Parcial (${activeTabs.length}/${total})`
              )}
              <button
                type="button"
                onClick={() =>
                  setOpenPanelDrawers((prev) => ({ ...prev, [drawerKey]: !prev[drawerKey] }))
                }
                className="px-2.5 py-1 text-[11px] font-bold text-[#18231C] bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sliders className="w-3 h-3" />
                <span>
                  {isDrawerOpen ? 'Ocultar ventanas' : 'Elegir ventanas del Panel'} ({activeTabs.length}/{total})
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${isDrawerOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {activeTabs.length > 0 && activeTabs.length < total && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSetAllPanelTabs(acc, true)}
                  className="px-2 py-1 text-[11px] font-medium text-[#18231C] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Habilitar todas
                </button>
              )}
            </div>

            {isDrawerOpen && (
              <div className="pt-2.5 border-t border-[#ECE5DC] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {panelTabsByCategory.map((group) => {
                  const groupKeys = group.tabs.map((t) => t.key);
                  const activeInGroup = groupKeys.filter((k) => activeTabs.includes(k)).length;
                  const allGroupOn = activeInGroup === groupKeys.length;
                  return (
                    <div
                      key={group.category}
                      className="bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E7E0D6]">
                        <span className="text-[11px] font-bold text-[#18231C] truncate">
                          {group.category}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTogglePanelCategory(acc, groupKeys, !allGroupOn)}
                          className="text-[10px] font-bold text-[#6F6860] hover:text-[#18231C] whitespace-nowrap cursor-pointer tabular-nums"
                        >
                          {allGroupOn ? 'Quitar' : 'Marcar'} ({activeInGroup}/{groupKeys.length})
                        </button>
                      </div>
                      <div className="space-y-1">
                        {group.tabs.map((tab) => {
                          const on = activeTabs.includes(tab.key);
                          return (
                            <label
                              key={tab.key}
                              className="flex items-start gap-2 text-[11px] cursor-pointer py-0.5 hover:text-[#18231C]"
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={isBusy}
                                onChange={() => handleTogglePanelTab(acc, tab.key)}
                                className="mt-0.5 accent-[#18231C] cursor-pointer shrink-0"
                              />
                              <span className={on ? 'font-semibold text-[#18231C]' : 'text-[#6F6860]'}>
                                {tab.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      }
    }
  };

  // --- Fila de cuenta dentro del desplegable de un módulo ---
  const renderAccountRowInsideModule = (
    acc: UnifiedPermissionAccount,
    modKey: PermissionModuleKey
  ) => {
    const initial = (acc.name || 'U').charAt(0).toUpperCase();
    return (
      <div
        key={`${modKey}:${acc.key}`}
        className="px-4 py-3 flex flex-col lg:flex-row lg:items-start gap-3 hover:bg-[#FAF8F5]/70 transition-colors"
      >
        <div className="flex items-center gap-2.5 lg:w-[270px] shrink-0">
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
              acc.isAdmin
                ? 'bg-[#18231C] text-[#FDB813]'
                : acc.isBranchAccount
                  ? 'bg-teal-900 text-teal-100'
                  : 'bg-[#ECE5DC] text-[#18231C]'
            }`}
          >
            {initial}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-xs text-[#18231C] truncate">{acc.name}</span>
              {acc.isAdmin && acc.customPermissionsConfigured && (
                <span className="text-[10px] font-bold text-[#B45309] whitespace-nowrap">
                  · Personalizado
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#6F6860] truncate">
              {getRoleDisplayLabel(acc)} · {acc.branch}
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          {renderModuleControlsForAccount(acc, modKey)}
        </div>
      </div>
    );
  };

  // --- Tarjeta de cuenta en Vista "Por Cuenta (Persona)" ---
  const renderAccountAccordionCard = (acc: UnifiedPermissionAccount) => {
    const isOpen = Boolean(openAccounts[acc.key]);
    const isBusy = savingKey === acc.key;
    const activeModulesCount = countActiveModulesForAccount(acc);
    const initial = (acc.name || 'U').charAt(0).toUpperCase();
    const selectedSubMod = openAccountModuleDrawer[acc.key] ?? null;

    return (
      <div
        key={acc.key}
        className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden"
      >
        <div className="px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => toggleAccountOpen(acc.key)}
            className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer group"
          >
            <ChevronRight
              className={`w-4 h-4 text-[#6F6860] shrink-0 transition-transform ${
                isOpen ? 'rotate-90 text-[#18231C]' : ''
              }`}
            />
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                acc.isAdmin
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : acc.isBranchAccount
                    ? 'bg-teal-900 text-teal-100'
                    : 'bg-[#ECE5DC] text-[#18231C]'
              }`}
            >
              {initial}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-bold text-sm text-[#18231C] group-hover:underline">
                  {acc.name}
                </span>
                <span className="text-xs text-[#6F6860]">
                  {getRoleDisplayLabel(acc)} · {acc.branch}
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#6F6860] truncate">
                {acc.email || 'Sin correo'} ·{' '}
                <span className="font-sans font-semibold text-[#18231C] tabular-nums">
                  {activeModulesCount}/{MODULE_CATALOG.length} módulos activos
                </span>
              </div>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!acc.isAdmin && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleToggleBranchAccount(acc)}
                title={`Si está activo, exige clave de colaborador tras ${idleTimeoutShort} sin actividad`}
                className={`px-2.5 py-1.5 text-[11px] font-bold rounded-xs border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  acc.isBranchAccount
                    ? 'bg-teal-900 text-white border-teal-900'
                    : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9] hover:text-[#18231C]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{acc.isBranchAccount ? 'Cuenta Suc. ON' : 'Cuenta Individual'}</span>
              </button>
            )}

            {acc.isMaster ? (
              <span className="px-2.5 py-1.5 text-[11px] font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs whitespace-nowrap">
                Cuenta protegida
              </span>
            ) : (
              <select
                aria-label={`Rol de ${acc.name}`}
                disabled={isBusy}
                value={acc.sellerRole}
                onChange={(e) =>
                  handleChangeRole(
                    acc,
                    e.target.value as 'admin' | 'encargado' | 'local' | 'vendedor'
                  )
                }
                className="px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
              >
                <option value="admin">Administrador</option>
                <option value="encargado">Encargado General (Todos)</option>
                <option value="local">Encargado de Local</option>
                <option value="vendedor">Vendedor (Su Local)</option>
              </select>
            )}

            {!acc.isMaster && (
              <button
                type="button"
                onClick={() => toggleAccountOpen(acc.key)}
                className="px-3 py-1.5 text-xs font-bold bg-[#18231C] text-[#FDB813] hover:bg-[#233329] rounded-xs whitespace-nowrap cursor-pointer"
              >
                {isOpen ? 'Cerrar permisos' : 'Editar permisos'}
              </button>
            )}
          </div>
        </div>

        {isOpen && (
          <div className="border-t border-[#ECE5DC] bg-[#FAF8F5] px-4 py-4 space-y-3">
            {!acc.isMaster && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E7E0D6]">
                <span className="text-xs text-[#6F6860]">
                  Hacé clic en cualquier módulo para abrir sus opciones y elegir qué puede ver {acc.name}.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {acc.isAdmin && acc.customPermissionsConfigured && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRestoreFullAdmin(acc)}
                      className="px-2.5 py-1 text-[11px] font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xs whitespace-nowrap cursor-pointer"
                    >
                      Restaurar Acceso Total
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleGrantAllAccount(acc)}
                    className="px-2.5 py-1 text-[11px] font-bold text-[#18231C] bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs whitespace-nowrap cursor-pointer"
                  >
                    Habilitar todo
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRevokeAllAccount(acc)}
                    className="px-2.5 py-1 text-[11px] font-bold text-red-800 bg-white hover:bg-red-50 border border-red-200 rounded-xs whitespace-nowrap cursor-pointer"
                  >
                    Quitar todo
                  </button>
                </div>
              </div>
            )}

            {/* Grilla compacta de los 10 módulos para esta cuenta */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {MODULE_CATALOG.map((mod) => {
                const st = getModuleStatus(acc, mod.key);
                const Icon = mod.icon;
                const isSelected = selectedSubMod === mod.key;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() =>
                      setOpenAccountModuleDrawer((prev) => ({
                        ...prev,
                        [acc.key]: isSelected ? null : mod.key,
                      }))
                    }
                    className={`p-2.5 rounded-xs border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#18231C] text-white border-[#18231C]'
                        : st.enabled
                          ? 'bg-white text-[#18231C] border-[#DCD4C9] hover:border-[#18231C]'
                          : 'bg-[#F3EFE9] text-[#6F6860] border-[#E3DDD4] hover:border-[#18231C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isSelected
                            ? 'text-[#FDB813]'
                            : st.enabled
                              ? 'text-[#18231C]'
                              : 'text-[#8C847A]'
                        }`}
                      />
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          isSelected ? 'rotate-180 text-[#FDB813]' : 'text-[#8C847A]'
                        }`}
                      />
                    </div>
                    <div className="mt-1.5 text-xs font-bold truncate">{mod.title}</div>
                    <div
                      className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                        isSelected
                          ? 'text-[#FDB813]'
                          : st.enabled
                            ? 'text-emerald-800 font-semibold'
                            : 'text-[#8C847A]'
                      }`}
                    >
                      {st.summary}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desplegable del módulo elegido para esta cuenta */}
            {selectedSubMod && (
              <div className="bg-white border border-[#18231C] rounded-xs p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#ECE5DC]">
                  <div>
                    <h5 className="text-xs font-bold text-[#18231C]">
                      {MODULE_CATALOG.find((m) => m.key === selectedSubMod)?.title} — {acc.name}
                    </h5>
                    <p className="text-[11px] text-[#6F6860]">
                      {MODULE_CATALOG.find((m) => m.key === selectedSubMod)?.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenAccountModuleDrawer((prev) => ({ ...prev, [acc.key]: null }))
                    }
                    className="text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer whitespace-nowrap"
                  >
                    Cerrar
                  </button>
                </div>
                {renderModuleControlsForAccount(acc, selectedSubMod)}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fadeIn">
      {/* Encabezado */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] tracking-tight">
              Permisos y Roles por Módulo
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Editá los módulos y ventanas de Administradores y Colaboradores desde desplegables limpios. Solo el Administrador Maestro permanece siempre protegido.
            </p>
          </div>
        </div>

        {successMsg && (
          <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xs flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>

      {/* Tiempo de inactividad en cuentas de sucursal (desplegable compacto para priorizar los módulos) */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowIdleTimeoutConfig((v) => !v)}
          aria-expanded={showIdleTimeoutConfig}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F5] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Clock className="w-4 h-4 text-[#18231C] shrink-0" />
            <span className="text-xs font-bold text-[#18231C] truncate">
              Tiempo de inactividad en Cuentas de Sucursal
            </span>
            <span className="text-xs text-[#6F6860] tabular-nums whitespace-nowrap">
              · Activo: <strong className="text-[#18231C]">{idleTimeoutShort}</strong>
            </span>
          </div>
          <span className="text-[11px] font-bold text-[#6F6860] inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <span>{showIdleTimeoutConfig ? 'Ocultar' : 'Configurar'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showIdleTimeoutConfig ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
        {showIdleTimeoutConfig && (
          <div className="border-t border-[#ECE5DC] p-3 bg-[#FAF8F5]">
            <BranchIdleTimeoutCard
              compact
              onSaved={() => {
                triggerSaveNotice?.();
              }}
            />
          </div>
        )}
      </div>

      {/* Barra de Modo de Vista + Filtros */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Selector de vista principal */}
          <div className="inline-flex items-center p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs gap-1">
            <button
              type="button"
              onClick={() => setViewMode('by_module')}
              className={`px-3 py-1.5 text-xs font-bold rounded-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'by_module'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#57514A] hover:text-[#18231C]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Por Módulo (Desplegables)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('by_account')}
              className={`px-3 py-1.5 text-xs font-bold rounded-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'by_account'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#57514A] hover:text-[#18231C]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Por Cuenta / Persona</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6F6860] tabular-nums">
            <span>
              <strong className="text-[#18231C]">{filteredAdmins.length}</strong> administradores ·{' '}
              <strong className="text-[#18231C]">{filteredStaff.length}</strong> colaboradores
            </span>
            {viewMode === 'by_module' && (
              <button
                type="button"
                onClick={handleToggleAllModules}
                className="px-2.5 py-1 text-[11px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs whitespace-nowrap cursor-pointer"
              >
                {anyModuleOpen ? 'Contraer todos' : 'Expandir todos'}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-[#ECE5DC]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar administrador, colaborador o sucursal..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#6F6860]" />
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] outline-none cursor-pointer"
            >
              <option value="TODOS">Sucursal: Todas</option>
              <option value="TODAS_SUCURSALES">Alcance Global (Todas)</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <select
            value={roleFilter}
            onChange={(e) =>
              setRoleFilter(
                e.target.value as
                  | 'TODOS'
                  | 'admin'
                  | 'vendedor'
                  | 'local'
                  | 'encargado'
                  | 'branch_account'
              )
            }
            className="px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] outline-none cursor-pointer"
          >
            <option value="TODOS">Rol: Todos</option>
            <option value="admin">Solo Administradores</option>
            <option value="encargado">Encargado General</option>
            <option value="local">Encargado de Local</option>
            <option value="vendedor">Vendedor (Su Local)</option>
            <option value="branch_account">Solo Cuentas Sucursal</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('TODOS');
                setRoleFilter('TODOS');
              }}
              className="px-2.5 py-1.5 text-[11px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* VISTA 1: POR MÓDULO (DESPLEGABLES) */}
      {viewMode === 'by_module' && (
        <div className="space-y-2.5">
          {MODULE_CATALOG.map((mod) => {
            const Icon = mod.icon;
            const isOpen = Boolean(openModules[mod.key]);
            const adminsWithAccess = filteredAdmins.filter((a) => getModuleStatus(a, mod.key).enabled).length;
            const staffWithAccess = filteredStaff.filter((a) => getModuleStatus(a, mod.key).enabled).length;
            const totalWithAccess = adminsWithAccess + staffWithAccess;

            return (
              <div
                key={mod.key}
                className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleModuleOpen(mod.key)}
                  aria-expanded={isOpen}
                  className={`w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                    isOpen ? 'bg-[#18231C] text-[#F5F2EC]' : 'bg-white hover:bg-[#FAF8F5] text-[#18231C]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xs flex items-center justify-center shrink-0 ${
                        isOpen ? 'bg-[#FDB813] text-[#18231C]' : 'bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">{mod.title}</div>
                      <div
                        className={`text-xs truncate ${
                          isOpen ? 'text-[#DCD4C9]' : 'text-[#6F6860]'
                        }`}
                      >
                        {mod.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="hidden sm:flex items-center gap-2 text-xs tabular-nums">
                      <span className={isOpen ? 'text-[#FDB813] font-bold' : 'text-[#18231C] font-bold'}>
                        {totalWithAccess}/{filteredAccounts.length} con acceso
                      </span>
                      <span className={isOpen ? 'text-[#B5AEA4]' : 'text-[#8C847A]'}>·</span>
                      <span className={isOpen ? 'text-[#DCD4C9]' : 'text-[#6F6860]'}>
                        {adminsWithAccess}/{filteredAdmins.length} admins · {staffWithAccess}/{filteredStaff.length} colab.
                      </span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-[#FDB813]' : 'text-[#6F6860]'
                      }`}
                    />
                  </div>
                </button>

                {isOpen && (
                  <div className="divide-y divide-[#ECE5DC]">
                    {filteredAccounts.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-[#6F6860]">
                        No hay cuentas que coincidan con los filtros seleccionados.
                      </div>
                    ) : (
                      <>
                        {filteredAdmins.length > 0 && (
                          <div>
                            <div className="px-4 py-2 bg-[#FAF8F5] border-b border-[#ECE5DC] flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#18231C]">
                                Administradores ({filteredAdmins.length})
                              </span>
                              <span className="text-[11px] text-[#6F6860]">
                                Podés personalizar qué ve cada administrador no maestro
                              </span>
                            </div>
                            <div className="divide-y divide-[#ECE5DC]">
                              {filteredAdmins.map((adm) =>
                                renderAccountRowInsideModule(adm, mod.key)
                              )}
                            </div>
                          </div>
                        )}

                        {filteredStaff.length > 0 && (
                          <div>
                            <div className="px-4 py-2 bg-[#FAF8F5] border-b border-[#ECE5DC] flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#18231C]">
                                Colaboradores y Cuentas Sucursal ({filteredStaff.length})
                              </span>
                              <span className="text-[11px] text-[#6F6860]">
                                Clic en el estado o en cada sub-pestaña para guardar al instante
                              </span>
                            </div>
                            <div className="divide-y divide-[#ECE5DC]">
                              {filteredStaff.map((emp) =>
                                renderAccountRowInsideModule(emp, mod.key)
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VISTA 2: POR CUENTA / PERSONA */}
      {viewMode === 'by_account' && (
        <div className="space-y-5">
          {filteredAdmins.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h4 className="text-xs font-bold text-[#18231C]">
                  Administradores del Sistema ({filteredAdmins.length})
                </h4>
                <span className="text-xs text-[#6F6860]">
                  Hacé clic en cualquier administrador no maestro para personalizar sus módulos y ventanas
                </span>
              </div>
              <div className="space-y-2">
                {filteredAdmins.map((adm) => renderAccountAccordionCard(adm))}
              </div>
            </div>
          )}

          {filteredStaff.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h4 className="text-xs font-bold text-[#18231C]">
                  Colaboradores y Cuentas Sucursal ({filteredStaff.length})
                </h4>
                <span className="text-xs text-[#6F6860]">
                  Editá rol, cuenta sucursal y permisos por módulo
                </span>
              </div>
              <div className="space-y-2">
                {filteredStaff.map((emp) => renderAccountAccordionCard(emp))}
              </div>
            </div>
          )}

          {filteredAccounts.length === 0 && (
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-8 text-center text-xs text-[#6F6860]">
              No hay cuentas que coincidan con tu búsqueda o filtro actual.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
