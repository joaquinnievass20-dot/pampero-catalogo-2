import React, { useState, useEffect, useMemo } from 'react';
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
  ALL_DASHBOARD_SECTION_KEYS,
  ALL_FINANCE_TAB_KEYS,
  ALL_PRICING_TAB_KEYS,
  ALL_SALES_TAB_KEYS,
  COSTS_TAB_DEFINITIONS,
  DASHBOARD_SECTION_DEFINITIONS,
  FINANCE_TAB_DEFINITIONS,
  PRICING_SELLER_DEFAULT_TABS,
  PRICING_TAB_DEFINITIONS,
  PRICING_TAB_KEY_SET,
  SALES_OPERATOR_DEFAULT_TABS,
  SALES_TAB_DEFINITIONS,
  resolveEmployeeContactsAccess,
  resolveEmployeeCostsTabs,
  resolveEmployeeDashboardSections,
  resolveEmployeeFinanceTabs,
  resolveEmployeeRRHHAccess,
  resolveEmployeeSalesTabs,
} from '../../utils/permissions';
import {
  ShieldCheck,
  Check,
  X,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Sliders,
  Users,
  Clock,
  Wallet,
  Receipt,
  BookOpen,
  TrendingUp,
  Calculator,
  Search,
  Filter,
  RotateCcw,
  BarChart3,
  BookUser,
} from 'lucide-react';
import { BranchIdleTimeoutCard } from './BranchIdleTimeoutCard';
import { useBranchOperatorIdleTimeoutSeconds } from '../../utils/staffHelpers';
import { formatOperatorIdleTimeoutShort } from '../../utils/branchOperatorTimeout';

interface AdminPermissionsTabProps {
  triggerSaveNotice?: () => void;
}

export type CRMTabPermissionKey = 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers';

export const CRM_TAB_DEFINITIONS: { key: CRMTabPermissionKey; label: string; description: string; badge: string }[] = [
  {
    key: 'visits',
    label: '1. Visitas comerciales',
    description: 'Prospección de clientes y visitas en terreno',
    badge: 'Kanban Visitas',
  },
  {
    key: 'board',
    label: '2. Seguimiento empresas',
    description: 'Cotizaciones, seña 50%, taller y entregas',
    badge: 'Kanban Empresas',
  },
  {
    key: 'tasks',
    label: '3. Tareas',
    description: 'Tareas operativas, importancia, tiempos límites y avances',
    badge: 'Kanban Tareas',
  },
  {
    key: 'calendar',
    label: '4. Calendario',
    description: 'Agenda compartida de vencimientos, tareas y eventos',
    badge: 'Calendario',
  },
  {
    key: 'suppliers',
    label: 'Pedidos proveedor',
    description: 'Control de reposición y compras mayoristas',
    badge: 'Proveedores',
  },
];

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

  const [savingId, setSavingId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [expandedPanelEmpId, setExpandedPanelEmpId] = useState<string | null>(null);
  const [expandedCostsEmpId, setExpandedCostsEmpId] = useState<string | null>(null);
  const [expandedFinanceEmpId, setExpandedFinanceEmpId] = useState<string | null>(null);
  const [expandedSalesEmpId, setExpandedSalesEmpId] = useState<string | null>(null);
  const [expandedPricingEmpId, setExpandedPricingEmpId] = useState<string | null>(null);
  const [expandedDashboardsEmpId, setExpandedDashboardsEmpId] = useState<string | null>(null);
  const idleTimeoutSeconds = useBranchOperatorIdleTimeoutSeconds();
  const idleTimeoutShort = formatOperatorIdleTimeoutShort(idleTimeoutSeconds);

  // Filtros de matriz de permisos
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('TODOS');
  const [roleFilter, setRoleFilter] = useState<'TODOS' | 'admin' | 'vendedor' | 'local' | 'encargado' | 'branch_account'>('TODOS');
  const [columnGroup, setColumnGroup] = useState<'all' | 'crm' | 'rrhh' | 'finanzas' | 'panel'>('all');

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
      }
    });
    return () => {
      unsub();
      unsubUsers();
    };
  }, []);

  const adminAccounts = useMemo(
    () => collectAdminAccountsForPermissions(registeredUsers, employees),
    [registeredUsers, employees]
  );

  const adminEmailSet = useMemo(
    () => new Set(adminAccounts.map((a) => a.email.toLowerCase().trim()).filter(Boolean)),
    [adminAccounts]
  );

  const filteredAdmins = useMemo(() => {
    if (roleFilter !== 'TODOS' && roleFilter !== 'admin') return [];
    const q = searchQuery.trim().toLowerCase();
    return adminAccounts.filter((adm) => {
      if (!q) return true;
      const hay = `${adm.name} ${adm.email} administrador`.toLowerCase();
      return hay.includes(q);
    });
  }, [adminAccounts, roleFilter, searchQuery]);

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

  const panelTabsByCategory = useMemo(() => {
    const groups: Array<{ category: string; tabs: typeof ADMIN_PANEL_TAB_DEFINITIONS }> = [];
    ADMIN_PANEL_TAB_DEFINITIONS.filter((tab) => !tab.masterOnly).forEach((tab) => {
      const existing = groups.find((g) => g.category === tab.category);
      if (existing) existing.tabs.push(tab);
      else groups.push({ category: tab.category, tabs: [tab] });
    });
    return groups;
  }, []);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    nonAdminEmployees.forEach((emp) => {
      const b = String(emp.branch || '').trim();
      if (b && b.toLowerCase() !== 'todas') set.add(b);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [nonAdminEmployees]);

  const filteredEmployees = useMemo(() => {
    if (roleFilter === 'admin') return [];
    const q = searchQuery.trim().toLowerCase();
    return nonAdminEmployees.filter((emp) => {
      const resolvedRole: 'vendedor' | 'local' | 'encargado' =
        emp.sellerRole === 'encargado'
          ? 'encargado'
          : emp.sellerRole === 'local'
            ? 'local'
            : 'vendedor';

      if (roleFilter === 'branch_account' && !emp.isBranchAccount) return false;
      if (roleFilter !== 'TODOS' && roleFilter !== 'branch_account' && resolvedRole !== roleFilter) {
        return false;
      }

      if (branchFilter !== 'TODOS') {
        const empBranch = resolvedRole === 'encargado' ? 'Todas' : emp.branch || 'Todas';
        if (branchFilter === 'TODAS_SUCURSALES') {
          if (empBranch !== 'Todas') return false;
        } else if (empBranch.toLowerCase() !== branchFilter.toLowerCase()) {
          return false;
        }
      }

      if (q) {
        const hay = `${emp.name || ''} ${emp.email || ''} ${emp.branch || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [nonAdminEmployees, searchQuery, branchFilter, roleFilter]);

  const handleDemoteAdminToCollaborator = async (
    adm: AdminPermissionAccountItem,
    nextSellerRole: 'encargado' | 'local' | 'vendedor'
  ) => {
    if (adm.isMaster) return;
    setSavingId(adm.id);
    try {
      const nextBranch = nextSellerRole === 'encargado' ? 'Todas' : adm.branch || 'Pampero Maipú';
      if (adm.sourceUser) {
        const updatedUser: RegisteredUser = {
          ...adm.sourceUser,
          role: 'employee',
          type: 'empleado',
          sellerRole: nextSellerRole,
          branch: nextBranch,
        };
        await saveFirestoreUser(updatedUser);
      }
      const nextEmp: EmployeeAccount = {
        ...(adm.sourceEmployee || {
          id: adm.id,
          name: adm.name,
          sellerName: adm.name,
          email: adm.email,
          createdAt: new Date().toISOString(),
          active: true,
        }),
        role: 'employee',
        sellerRole: nextSellerRole,
        branch: nextBranch,
        crmScope: nextSellerRole === 'encargado' ? 'all' : 'branch_only',
        allowedTabs: adm.sourceEmployee?.allowedTabs || ['crm', 'pricing', 'sales'],
      };
      await saveFirestoreEmployee(nextEmp);
      setSuccessMsg(`${adm.name} actualizado a ${nextSellerRole === 'encargado' ? 'Encargado General' : nextSellerRole === 'local' ? 'Encargado de Local' : 'Vendedor'}`);
      triggerSaveNotice?.();
      setTimeout(() => setSuccessMsg(null), 3500);
    } finally {
      setSavingId(null);
    }
  };

  const showCrmCols = columnGroup === 'all' || columnGroup === 'crm';
  const showRrhhCols = columnGroup === 'all' || columnGroup === 'rrhh';
  const showFinanzasCols = columnGroup === 'all' || columnGroup === 'finanzas';
  const showPanelCols = columnGroup === 'all' || columnGroup === 'panel';

  const visibleColSpan =
    4 +
    (showCrmCols ? CRM_TAB_DEFINITIONS.length + 1 : 0) +
    (showRrhhCols ? 2 : 0) +
    (showFinanzasCols ? 7 : 0) +
    (showPanelCols ? 1 : 0);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'TODOS' ||
    roleFilter !== 'TODOS' ||
    columnGroup !== 'all';

  const getResolvedTabs = (target: EmployeeAccount): CRMTabPermissionKey[] => {
    if (!target.crmTabs) return ['visits', 'board', 'tasks', 'calendar', 'suppliers'];
    const list = target.crmTabs.filter((t) => (t as string) !== 'costs') as CRMTabPermissionKey[];
    if (list.length > 0 && !target.crmTasksConfigured && !list.includes('tasks')) {
      list.push('tasks');
    }
    if (list.length > 0 && !target.crmCalendarConfigured && !list.includes('calendar')) {
      list.push('calendar');
    }
    return list;
  };

  const getResolvedPanelTabs = (target: EmployeeAccount): string[] => {
    if (!target.panelTabsConfigured) return [];
    return (target.allowedTabs || []).filter((t) => ADMIN_PANEL_TAB_KEYS.has(t));
  };

  const getResolvedRRHHAccess = (target: EmployeeAccount): boolean =>
    resolveEmployeeRRHHAccess(target);

  const getResolvedCostsTabs = (target: EmployeeAccount): CostsTabPermissionKey[] =>
    resolveEmployeeCostsTabs(target);

  const getResolvedFinanceTabs = (target: EmployeeAccount): FinanceTabPermissionKey[] =>
    resolveEmployeeFinanceTabs(target);

  const getResolvedAccountingAccess = (target: EmployeeAccount): boolean => {
    return Boolean((target.allowedTabs || []).includes('accounting'));
  };

  const getResolvedContactsAccess = (target: EmployeeAccount): boolean =>
    resolveEmployeeContactsAccess(target);

  const getResolvedDashboardSections = (target: EmployeeAccount): DashboardHubSectionKey[] =>
    resolveEmployeeDashboardSections(target);

  const getResolvedSalesTabs = (target: EmployeeAccount): SalesTabPermissionKey[] =>
    resolveEmployeeSalesTabs(target);

  const getResolvedPricingTabs = (target: EmployeeAccount): PricingTabPermissionKey[] => {
    const hasFlag = Boolean((target.allowedTabs || []).includes('pricing'));
    if (target.pricingTabsConfigured) {
      return (target.pricingTabs || []).filter((t): t is PricingTabPermissionKey =>
        PRICING_TAB_KEY_SET.has(t)
      );
    }
    if (!hasFlag) return [];
    if (Array.isArray(target.pricingTabs) && target.pricingTabs.length > 0) {
      return target.pricingTabs.filter((t): t is PricingTabPermissionKey =>
        PRICING_TAB_KEY_SET.has(t)
      );
    }
    return [...PRICING_SELLER_DEFAULT_TABS];
  };

  const persistEmployeeUpdate = async (empId: string, updatedEmp: EmployeeAccount, msg: string) => {
    const nextList = employees.map((e) => (e.id === empId ? updatedEmp : e));
    setEmployees(nextList);
    try {
      localStorage.setItem('pampero_employees', JSON.stringify(nextList));
    } catch {}

    setSavingId(empId);
    try {
      await saveFirestoreEmployee(updatedEmp);
      if (triggerSaveNotice) triggerSaveNotice();
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(null), 2600);
    } catch (err) {
      console.error('[PERMISOS] Error guardando en Firestore:', err);
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleTab = async (empId: string, tabKey: CRMTabPermissionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentTabs = getResolvedTabs(target);
    const hasTab = currentTabs.includes(tabKey);
    const updatedTabs: CRMTabPermissionKey[] = hasTab
      ? currentTabs.filter((t) => t !== tabKey)
      : [...currentTabs, tabKey];

    const updatedEmp: EmployeeAccount = {
      ...target,
      crmTabs: updatedTabs,
      crmTasksConfigured: true,
      crmCalendarConfigured: true,
      allowedTabs:
        updatedTabs.length > 0
          ? Array.from(new Set([...(target.allowedTabs || []), 'crm']))
          : (target.allowedTabs || []).filter((t) => t !== 'crm'),
    };

    await persistEmployeeUpdate(empId, updatedEmp, `Permisos de Gestión actualizados para ${updatedEmp.name}`);
  };

  const handleToggleTaskControl = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const nextCanControl = !Boolean(
      target.canControlTasks || target.sellerRole === 'local' || target.sellerRole === 'encargado'
    );
    const updatedEmp: EmployeeAccount = {
      ...target,
      canControlTasks: nextCanControl,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextCanControl
        ? `${updatedEmp.name} ahora puede controlar tareas y subir fotos de respaldo`
        : `Permiso de controlador removido para ${updatedEmp.name}`
    );
  };

  const handleToggleRRHH = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentlyHas = getResolvedRRHHAccess(target);
    const nextHas = !currentlyHas;
    const baseAllowed = target.allowedTabs || [];
    const nextAllowed = nextHas
      ? Array.from(new Set([...baseAllowed, 'rrhh']))
      : baseAllowed.filter((t) => t !== 'rrhh');

    const updatedEmp: EmployeeAccount = {
      ...target,
      rrhhConfigured: true,
      canManageRRHH: nextHas ? target.canManageRRHH : false,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextHas ? `Acceso a RRHH habilitado para ${updatedEmp.name}` : `Acceso a RRHH deshabilitado para ${updatedEmp.name}`
    );
  };

  const handleToggleManageRRHH = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const nextManage = !Boolean(target.canManageRRHH);
    const baseAllowed = target.allowedTabs || [];
    const nextAllowed = nextManage
      ? Array.from(new Set([...baseAllowed, 'rrhh']))
      : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      rrhhConfigured: true,
      canManageRRHH: nextManage,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextManage
        ? `${updatedEmp.name} ahora puede gestionar legajos, horarios y vacaciones de RRHH`
        : `Gestión RRHH removida para ${updatedEmp.name}`
    );
  };

  const handleToggleCostsTab = async (empId: string, tabKey: CostsTabPermissionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentTabs = getResolvedCostsTabs(target);
    const exists = currentTabs.includes(tabKey);
    const nextTabs = exists
      ? currentTabs.filter((k) => k !== tabKey)
      : [...currentTabs, tabKey];

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'costs');
    const nextAllowed = nextTabs.length > 0 ? [...baseAllowed, 'costs'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      costsTabsConfigured: true,
      costsTabs: nextTabs,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Pestañas de Costos actualizadas para ${updatedEmp.name}`
    );
  };

  const handleSetCostsPreset = async (
    empId: string,
    nextTabs: CostsTabPermissionKey[],
    presetLabel: string
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'costs');
    const nextAllowed = nextTabs.length > 0 ? [...baseAllowed, 'costs'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      costsTabsConfigured: true,
      costsTabs: [...nextTabs],
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `${presetLabel} aplicado a ${updatedEmp.name}`
    );
  };

  const handleToggleFinanceTab = async (empId: string, tabKey: FinanceTabPermissionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentTabs = getResolvedFinanceTabs(target);
    const exists = currentTabs.includes(tabKey);
    const nextTabs = exists
      ? currentTabs.filter((k) => k !== tabKey)
      : [...currentTabs, tabKey];

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'finance');
    const nextAllowed = nextTabs.length > 0 ? [...baseAllowed, 'finance'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      financeTabsConfigured: true,
      financeTabs: nextTabs,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Pestañas de Finanzas actualizadas para ${updatedEmp.name}`
    );
  };

  const handleSetFinancePreset = async (
    empId: string,
    nextTabs: FinanceTabPermissionKey[],
    presetLabel: string
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'finance');
    const nextAllowed = nextTabs.length > 0 ? [...baseAllowed, 'finance'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      financeTabsConfigured: true,
      financeTabs: [...nextTabs],
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `${presetLabel} aplicado a ${updatedEmp.name}`
    );
  };

  const handleToggleAccounting = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;
    const currentlyHas = getResolvedAccountingAccess(target);
    const nextHas = !currentlyHas;
    const baseAllowed = target.allowedTabs || [];
    const nextAllowed = nextHas
      ? Array.from(new Set([...baseAllowed, 'accounting']))
      : baseAllowed.filter((t) => t !== 'accounting');
    const updatedEmp: EmployeeAccount = { ...target, allowedTabs: nextAllowed };
    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextHas
        ? `Acceso al Módulo Contabilidad habilitado para ${updatedEmp.name}`
        : `Acceso al Módulo Contabilidad removido para ${updatedEmp.name}`
    );
  };

  const handleToggleContacts = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentlyHas = getResolvedContactsAccess(target);
    const nextHas = !currentlyHas;
    const baseAllowed = target.allowedTabs || [];
    const nextAllowed = nextHas
      ? Array.from(new Set([...baseAllowed, 'contacts']))
      : baseAllowed.filter((t) => t !== 'contacts');

    const updatedEmp: EmployeeAccount = {
      ...target,
      contactsConfigured: true,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextHas
        ? `Acceso al Módulo Contactos habilitado para ${updatedEmp.name}`
        : `Acceso al Módulo Contactos removido para ${updatedEmp.name}`
    );
  };

  const handleToggleDashboardSection = async (empId: string, sectionKey: DashboardHubSectionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentSections = getResolvedDashboardSections(target);
    const exists = currentSections.includes(sectionKey);
    const nextSections = exists
      ? currentSections.filter((s) => s !== sectionKey)
      : [...currentSections, sectionKey];

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'dashboards');
    const nextAllowed = nextSections.length > 0 ? [...baseAllowed, 'dashboards'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      dashboardsConfigured: true,
      dashboardSections: nextSections,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Permisos de Centro de Tableros actualizados para ${updatedEmp.name}`
    );
  };

  const handleSetDashboardPreset = async (
    empId: string,
    nextSections: DashboardHubSectionKey[],
    presetLabel: string
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'dashboards');
    const nextAllowed = nextSections.length > 0 ? [...baseAllowed, 'dashboards'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      dashboardsConfigured: true,
      dashboardSections: [...nextSections],
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `${presetLabel} aplicado a ${updatedEmp.name}`
    );
  };

  const handleToggleSalesTab = async (empId: string, salesTabKey: SalesTabPermissionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentSalesTabs = getResolvedSalesTabs(target);
    const exists = currentSalesTabs.includes(salesTabKey);
    const nextSalesTabs = exists
      ? currentSalesTabs.filter((k) => k !== salesTabKey)
      : [...currentSalesTabs, salesTabKey];

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'sales');
    const nextAllowed = nextSalesTabs.length > 0 ? [...baseAllowed, 'sales'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      salesTabsConfigured: true,
      salesTabs: nextSalesTabs,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Pestañas del Módulo Venta actualizadas para ${updatedEmp.name}`
    );
  };

  const handleSetSalesPreset = async (
    empId: string,
    nextSalesTabs: SalesTabPermissionKey[],
    presetLabel: string
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'sales');
    const nextAllowed = nextSalesTabs.length > 0 ? [...baseAllowed, 'sales'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      salesTabsConfigured: true,
      salesTabs: [...nextSalesTabs],
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `${presetLabel} aplicado a ${updatedEmp.name}`
    );
  };

  const handleTogglePricingTab = async (empId: string, pricingTabKey: PricingTabPermissionKey) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentTabs = getResolvedPricingTabs(target);
    const exists = currentTabs.includes(pricingTabKey);
    const nextTabs = exists
      ? currentTabs.filter((k) => k !== pricingTabKey)
      : [...currentTabs, pricingTabKey];

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'pricing');
    const nextAllowed = nextTabs.length > 0 ? [...baseAllowed, 'pricing'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      pricingTabsConfigured: true,
      pricingTabs: nextTabs,
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Permisos de Precios & Cotizador actualizados para ${updatedEmp.name}`
    );
  };

  const handleSetPricingPreset = async (
    empId: string,
    nextPricingTabs: PricingTabPermissionKey[],
    presetLabel: string
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const baseAllowed = (target.allowedTabs || []).filter((t) => t !== 'pricing');
    const nextAllowed = nextPricingTabs.length > 0 ? [...baseAllowed, 'pricing'] : baseAllowed;

    const updatedEmp: EmployeeAccount = {
      ...target,
      pricingTabsConfigured: true,
      pricingTabs: [...nextPricingTabs],
      allowedTabs: nextAllowed,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `${presetLabel} aplicado a ${updatedEmp.name}`
    );
  };

  const handleTogglePanelTab = async (empId: string, panelTabKey: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const currentPanelTabs = getResolvedPanelTabs(target);
    const exists = currentPanelTabs.includes(panelTabKey);
    const nextPanelTabs = exists
      ? currentPanelTabs.filter((k) => k !== panelTabKey)
      : [...currentPanelTabs, panelTabKey];

    const nonPanelTabs = (target.allowedTabs || []).filter((k) => !ADMIN_PANEL_TAB_KEYS.has(k));
    const nextAllowedTabs = Array.from(new Set([...nonPanelTabs, ...nextPanelTabs]));

    const updatedEmp: EmployeeAccount = {
      ...target,
      panelTabsConfigured: true,
      allowedTabs: nextAllowedTabs,
      canManageRRHH: nextPanelTabs.includes('rrhh_admin') ? true : target.canManageRRHH,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      `Ventanas de Panel de Control actualizadas para ${updatedEmp.name}`
    );
  };

  const handleSetAllPanelTabs = async (empId: string, grant: boolean) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const nonPanelTabs = (target.allowedTabs || []).filter((k) => !ADMIN_PANEL_TAB_KEYS.has(k));
    const nextPanelTabs = grant
      ? ADMIN_PANEL_TAB_DEFINITIONS.filter((t) => !t.masterOnly).map((t) => t.key)
      : [];
    const nextAllowedTabs = Array.from(new Set([...nonPanelTabs, ...nextPanelTabs]));

    const updatedEmp: EmployeeAccount = {
      ...target,
      panelTabsConfigured: true,
      allowedTabs: nextAllowedTabs,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      grant
        ? `Todas las ventanas del Panel habilitadas para ${updatedEmp.name}`
        : `Acceso al Panel de Control removido para ${updatedEmp.name}`
    );
  };

  const handleChangeEmployeeRole = async (
    empId: string,
    nextSellerRole: 'vendedor' | 'local' | 'encargado'
  ) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const nextScope: 'all' | 'branch_only' = nextSellerRole === 'encargado' ? 'all' : 'branch_only';
    const nextBranch =
      nextSellerRole === 'encargado'
        ? 'Todas'
        : target.branch && target.branch !== 'Todas'
          ? target.branch
          : 'Maipú';
    const nextCanControl =
      nextSellerRole === 'encargado' || nextSellerRole === 'local'
        ? true
        : Boolean(target.canControlTasks);

    const updatedEmp: EmployeeAccount = {
      ...target,
      role: 'employee',
      sellerRole: nextSellerRole,
      crmScope: nextScope,
      branch: nextBranch,
      canControlTasks: nextCanControl,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextSellerRole === 'encargado'
        ? `${updatedEmp.name} ahora es Encargado General (Rol Colaborador · Ve todos los locales)`
        : nextSellerRole === 'local'
          ? `${updatedEmp.name} asignado como Encargado de Local (${nextBranch})`
          : `${updatedEmp.name} asignado como Vendedor (${nextBranch})`
    );
  };

  const handleToggleBranchAccount = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const nextIsBranch = !Boolean(target.isBranchAccount);
    const updatedEmp: EmployeeAccount = {
      ...target,
      isBranchAccount: nextIsBranch,
    };

    await persistEmployeeUpdate(
      empId,
      updatedEmp,
      nextIsBranch
        ? `${updatedEmp.name} activada como Cuenta Suc. (exige clave de colaborador tras ${idleTimeoutShort} sin actividad)`
        : `${updatedEmp.name} configurada como cuenta individual (sin bloqueo de sucursal)`
    );
  };

  const handleGrantAll = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const allTabs: CRMTabPermissionKey[] = ['visits', 'board', 'tasks', 'calendar', 'suppliers'];
    const updatedEmp: EmployeeAccount = {
      ...target,
      crmTabs: allTabs,
      crmTasksConfigured: true,
      crmCalendarConfigured: true,
      rrhhConfigured: true,
      allowedTabs: Array.from(new Set([...(target.allowedTabs || []), 'crm', 'rrhh'])),
    };

    await persistEmployeeUpdate(empId, updatedEmp, `Se otorgó acceso completo a Gestión y RRHH para ${updatedEmp.name}`);
  };

  const handleRevokeAll = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target) return;

    const updatedEmp: EmployeeAccount = {
      ...target,
      crmTabs: [],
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
      crmTasksConfigured: true,
      crmCalendarConfigured: true,
      panelTabsConfigured: true,
      rrhhConfigured: true,
      canManageRRHH: false,
      canControlTasks: false,
      allowedTabs: [],
    };

    await persistEmployeeUpdate(empId, updatedEmp, `Se revocaron todos los accesos para ${updatedEmp.name}`);
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
              Permisos & Roles · Gestión, RRHH y Panel de Control
            </h3>
            <p className="text-xs text-[#6F6860]">
              Definí qué módulos ve cada colaborador en el Hub (RRHH y Panel de Control solo aparecen si los autorizás acá) y elegí exactamente qué ventanas puede abrir.
            </p>
          </div>
        </div>

        {successMsg && (
          <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold rounded-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>

      {/* Configuración editable de tiempo de inactividad para Cuentas de Sucursal */}
      <BranchIdleTimeoutCard
        compact
        onSaved={() => {
          triggerSaveNotice?.();
        }}
      />

      {/* Barra de Filtros y Vista de Columnas */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar colaborador, email o sucursal..."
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
                e.target.value as 'TODOS' | 'admin' | 'vendedor' | 'local' | 'encargado' | 'branch_account'
              )
            }
            className="px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] outline-none cursor-pointer"
          >
            <option value="TODOS">Rol: Todos</option>
            <option value="admin">Solo Administradores</option>
            <option value="vendedor">Vendedor (Su Local)</option>
            <option value="local">Encargado de Local</option>
            <option value="encargado">Encargado General</option>
            <option value="branch_account">Solo Cuentas Sucursal</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('TODOS');
                setRoleFilter('TODOS');
                setColumnGroup('all');
              }}
              className="px-2.5 py-1.5 text-[11px] font-bold uppercase bg-neutral-100 hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </button>
          )}

          <span className="ml-auto text-[11px] font-bold text-[#6F6860] tabular-nums">
            <strong className="text-[#18231C]">{filteredAdmins.length}</strong> admin{filteredAdmins.length === 1 ? '' : 's'} ·{' '}
            <strong className="text-[#18231C]">{filteredEmployees.length}</strong> de{' '}
            {nonAdminEmployees.length} colaboradores
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#ECE5DC]">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] mr-1">
            Columnas visibles:
          </span>
          {(
            [
              { id: 'all', label: 'Todas las columnas' },
              { id: 'crm', label: 'Gestión & Tareas' },
              { id: 'rrhh', label: 'RRHH' },
              { id: 'finanzas', label: 'Ventas, Costos, Finanzas, Contab. & Tableros' },
              { id: 'panel', label: 'Panel de Control' },
            ] as const
          ).map((grp) => (
            <button
              key={grp.id}
              type="button"
              onClick={() => setColumnGroup(grp.id)}
              className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border transition-colors cursor-pointer ${
                columnGroup === grp.id
                  ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
              }`}
            >
              {grp.label}
            </button>
          ))}
        </div>
      </div>

      {/* Administradores del Sistema (Acceso Total) */}
      {filteredAdmins.length > 0 && (
        <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
          <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#FDB813]" />
              <h4 className="text-xs font-black uppercase tracking-wider">
                Administradores del Sistema ({filteredAdmins.length})
              </h4>
            </div>
            <span className="text-[11px] text-[#DCD4C9]">
              Acceso total a Gestión, Ventas, Precios, Costos, Finanzas, Contabilidad, RRHH y Panel de Control
            </span>
          </div>
          <div className="divide-y divide-[#ECE5DC]">
            {filteredAdmins.map((adm) => {
              const initial = (adm.name || 'A').charAt(0).toUpperCase();
              const isSaving = savingId === adm.id;
              return (
                <div
                  key={adm.id || adm.email}
                  className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#FAF8F5]"
                >
                  <div className="flex items-center gap-3 lg:w-[270px] shrink-0">
                    <div className="w-9 h-9 rounded-full bg-[#18231C] text-[#FDB813] flex items-center justify-center font-black text-sm shrink-0">
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-xs text-[#18231C]">{adm.name}</span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded-xs border ${
                            adm.isMaster
                              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          }`}
                        >
                          {adm.isMaster ? 'Administrador Maestro' : 'Administrador'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#6F6860] mt-0.5 truncate">
                        {adm.email || 'Sin correo'} · Todas las sucursales
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 flex-1">
                    {['Gestión', 'Ventas', 'Precios', 'Costos', 'Finanzas', 'Contabilidad', 'RRHH', 'Panel de Control'].map(
                      (mod) => (
                        <span
                          key={mod}
                          className="px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-bold rounded-xs"
                        >
                          ✓ {mod}
                        </span>
                      )
                    )}
                    {adm.isMaster && (
                      <span className="px-2 py-0.5 bg-amber-50 border border-amber-300 text-amber-950 text-[10px] font-black rounded-xs">
                        ✓ Seguridad & 2FA
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {adm.isMaster ? (
                      <span className="text-[11px] font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2.5 py-1 rounded-xs">
                        Cuenta protegida
                      </span>
                    ) : (
                      <select
                        aria-label={`Rol de ${adm.name}`}
                        disabled={isSaving}
                        value="admin"
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === 'encargado' || val === 'local' || val === 'vendedor') {
                            handleDemoteAdminToCollaborator(adm, val);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
                      >
                        <option value="admin">Administrador (Acceso Total)</option>
                        <option value="encargado">Cambiar a Encargado General</option>
                        <option value="local">Cambiar a Encargado de Local</option>
                        <option value="vendedor">Cambiar a Vendedor</option>
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Permissions Matrix */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
        <div className="overflow-auto max-h-[68vh] relative">
          <table className="w-full text-left text-xs border-separate border-spacing-0">
            <thead className="text-[#18231C] font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3.5 px-4 sticky left-0 top-0 z-30 bg-[#FAF8F5] min-w-[230px] shadow-[inset_-1px_0_0_#DCD4C9,inset_0_-2px_0_#DCD4C9]">
                  Colaborador / Sucursal
                </th>
                <th className="py-3.5 px-3 sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                  Rol / Alcance
                </th>
                <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                  <div className="text-teal-800">Cuenta Suc.</div>
                  <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                    clave x mov.
                  </span>
                </th>
                {showCrmCols &&
                  CRM_TAB_DEFINITIONS.map((tab) => (
                    <th
                      key={tab.key}
                      className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]"
                    >
                      <div>{tab.label}</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        {tab.badge}
                      </span>
                    </th>
                  ))}
                {showCrmCols && (
                  <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                    <div className="text-[#B9522F]">Control Tareas</div>
                    <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                      fotos/control
                    </span>
                  </th>
                )}
                {showRrhhCols && (
                  <>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#18231C]">Módulo RRHH</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        fichaje/legajo
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#18231C]">Gestión RRHH</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        horarios/vac.
                      </span>
                    </th>
                  </>
                )}
                {showFinanzasCols && (
                  <>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#18231C]">Módulo Costos</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        facturas/márgenes
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#0F4C5C]">Módulo Finanzas</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        ctas ctes/tarj/caja
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#4C1D95]">Contabilidad</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        libro/conciliación
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#18231C]">Módulo Venta</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        cierres/tableros
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-teal-800">Precios & Cotiz.</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        listas/cotizador
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-indigo-900">Centro Tableros</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        dashboards
                      </span>
                    </th>
                    <th className="py-3.5 px-2.5 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                      <div className="text-[#18231C]">Contactos</div>
                      <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                        prov/cuentas
                      </span>
                    </th>
                  </>
                )}
                {showPanelCols && (
                  <th className="py-3.5 px-3 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                    <div className="text-[#18231C]">Panel de Control</div>
                    <span className="text-[9px] font-normal text-[#6F6860] lowercase">
                      ventanas permitidas
                    </span>
                  </th>
                )}
                <th className="py-3.5 px-4 text-right sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]">
              {filteredEmployees.length === 0 && (
                <tr>
                  <td colSpan={visibleColSpan} className="py-10 text-center text-xs text-[#6F6860]">
                    No se encontraron colaboradores con los filtros seleccionados.
                  </td>
                </tr>
              )}
              {filteredEmployees.map((emp) => {
                const assignedTabs = getResolvedTabs(emp);
                const resolvedPanelTabs = getResolvedPanelTabs(emp);
                const resolvedCostsTabs = getResolvedCostsTabs(emp);
                const resolvedFinanceTabs = getResolvedFinanceTabs(emp);
                const resolvedSalesTabs = getResolvedSalesTabs(emp);
                const resolvedPricingTabs = getResolvedPricingTabs(emp);
                const resolvedDashboardSections = getResolvedDashboardSections(emp);
                const hasRRHH = getResolvedRRHHAccess(emp);
                const hasAccounting = getResolvedAccountingAccess(emp);
                const hasContacts = getResolvedContactsAccess(emp);
                const managesRRHH = Boolean(emp.canManageRRHH || resolvedPanelTabs.includes('rrhh_admin'));
                const isPanelExpanded = expandedPanelEmpId === emp.id;
                const isCostsExpanded = expandedCostsEmpId === emp.id;
                const isFinanceExpanded = expandedFinanceEmpId === emp.id;
                const isSalesExpanded = expandedSalesEmpId === emp.id;
                const isPricingExpanded = expandedPricingEmpId === emp.id;
                const isDashboardsExpanded = expandedDashboardsEmpId === emp.id;

                const resolvedSellerRole: 'vendedor' | 'local' | 'encargado' =
                  emp.sellerRole === 'encargado'
                    ? 'encargado'
                    : emp.sellerRole === 'local'
                      ? 'local'
                      : 'vendedor';
                const isController = Boolean(
                  emp.canControlTasks || resolvedSellerRole === 'local' || resolvedSellerRole === 'encargado'
                );
                const isSaving = savingId === emp.id;

                return (
                  <React.Fragment key={emp.id}>
                    <tr className="group hover:bg-[#FAF8F5]/70 transition-colors">
                      {/* User Info (Sticky Left Column) */}
                      <td className="py-3.5 px-4 sticky left-0 z-10 bg-white group-hover:bg-[#FAF8F5] border-b border-[#ECE5DC] shadow-[inset_-1px_0_0_#DCD4C9] min-w-[230px]">
                        <div className="flex items-center gap-3">
                          <div className="size-8 rounded-full bg-[#18231C] text-[#FDB813] font-bold text-xs grid place-items-center uppercase shrink-0">
                            {emp.name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-[#18231C] text-xs flex items-center gap-1.5 flex-wrap">
                              <span>{emp.name}</span>
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded-xs border font-semibold ${
                                  resolvedSellerRole === 'encargado'
                                    ? 'bg-purple-50 border-purple-300 text-purple-900'
                                    : 'bg-neutral-100 border-[#DCD4C9] text-neutral-700'
                                }`}
                              >
                                {resolvedSellerRole === 'encargado' ? 'Todos los locales' : emp.branch || 'Todas'}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#6F6860] font-mono truncate max-w-[200px]">
                              {emp.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Rol / Alcance Selector */}
                      <td className="py-3.5 px-3 border-b border-[#ECE5DC]">
                        <select
                          value={resolvedSellerRole}
                          disabled={isSaving}
                          onChange={(e) =>
                            handleChangeEmployeeRole(
                              emp.id,
                              e.target.value as 'vendedor' | 'local' | 'encargado'
                            )
                          }
                          className={`px-2 py-1.5 rounded-xs border text-[11px] font-bold outline-none cursor-pointer ${
                            resolvedSellerRole === 'encargado'
                              ? 'bg-purple-50 border-purple-300 text-purple-900'
                              : resolvedSellerRole === 'local'
                                ? 'bg-amber-50 border-amber-300 text-amber-900'
                                : 'bg-white border-[#DCD4C9] text-[#18231C]'
                          }`}
                        >
                          <option value="vendedor">Vendedor (Su Local)</option>
                          <option value="local">Encargado de Local</option>
                          <option value="encargado">Encargado (Todos Locales)</option>
                        </select>
                      </td>

                      {/* Cuenta Sucursal (Suc.) Toggle */}
                      <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleToggleBranchAccount(emp.id)}
                          className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                            emp.isBranchAccount
                              ? 'bg-teal-700 border-teal-800 text-white hover:bg-teal-800'
                              : 'bg-neutral-100 border-[#DCD4C9] text-neutral-500 hover:bg-teal-50 hover:border-teal-300 hover:text-teal-900'
                          }`}
                          title={
                            emp.isBranchAccount
                              ? `Cuenta Suc. ACTIVA: solicita contraseña de colaborador tras ${idleTimeoutShort} de inactividad`
                              : 'Cuenta individual (click para marcar como Cuenta Suc.)'
                          }
                        >
                          {emp.isBranchAccount ? 'SÍ · Suc.' : 'NO'}
                        </button>
                      </td>

                      {/* Checkboxes for CRM Tabs */}
                      {showCrmCols &&
                        CRM_TAB_DEFINITIONS.map((tab) => {
                          const isGranted = assignedTabs.includes(tab.key);
                          return (
                            <td key={tab.key} className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleToggleTab(emp.id, tab.key)}
                                className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                                  isGranted
                                    ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                                    : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                                }`}
                                title={isGranted ? `Habilitado: ${tab.label}` : `Deshabilitado: ${tab.label}`}
                              >
                                {isGranted ? <Check className="w-4 h-4 stroke-[3]" /> : <X className="w-4 h-4" />}
                              </button>
                            </td>
                          );
                        })}

                      {/* Task Controller Toggle */}
                      {showCrmCols && (
                        <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleToggleTaskControl(emp.id)}
                            className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                              isController
                                ? 'bg-[#B9522F] border-[#9E3E1E] text-white hover:bg-[#9E3E1E]'
                                : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                            }`}
                            title={
                              isController
                                ? 'Puede controlar tareas y subir fotos de respaldo'
                                : 'Sin permiso de controlador'
                            }
                          >
                            <Camera className="w-4 h-4" />
                          </button>
                        </td>
                      )}

                      {/* RRHH Access & Manager Toggles */}
                      {showRrhhCols && (
                        <>
                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleToggleRRHH(emp.id)}
                              className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                                hasRRHH
                                  ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                                  : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                              }`}
                              title={hasRRHH ? 'Módulo RRHH habilitado (Fichaje y Legajo)' : 'Sin acceso a RRHH'}
                            >
                              <Clock className="w-4 h-4" />
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleToggleManageRRHH(emp.id)}
                              className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                                managesRRHH
                                  ? 'bg-[#18231C] border-[#18231C] text-[#FDB813] hover:bg-black'
                                  : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                              }`}
                              title={
                                managesRRHH
                                  ? 'Puede gestionar legajos, horarios y vacaciones del equipo'
                                  : 'Solo registra su fichaje de llegada'
                              }
                            >
                              <Users className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}

                      {/* Costos, Venta & Precios */}
                      {showFinanzasCols && (
                        <>
                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              onClick={() => setExpandedCostsEmpId(isCostsExpanded ? null : emp.id)}
                              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                resolvedCostsTabs.length > 0
                                  ? 'bg-[#18231C] border-[#18231C] text-[#FDB813] hover:bg-black'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                              }`}
                              title="Elegir pestañas del Módulo Costos permitidas"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {resolvedCostsTabs.length > 0
                                  ? `Costos (${resolvedCostsTabs.length}/${ALL_COSTS_TAB_KEYS.length})`
                                  : 'Sin Costos'}
                              </span>
                              {isCostsExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              onClick={() => setExpandedFinanceEmpId(isFinanceExpanded ? null : emp.id)}
                              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                resolvedFinanceTabs.length > 0
                                  ? 'bg-[#0F4C5C] border-[#0F4C5C] text-[#FDB813] hover:bg-[#0B3945]'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                              }`}
                              title="Elegir pestañas del Módulo Finanzas permitidas"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {resolvedFinanceTabs.length > 0
                                  ? `Finanzas (${resolvedFinanceTabs.length}/${ALL_FINANCE_TAB_KEYS.length})`
                                  : 'Sin Finanzas'}
                              </span>
                              {isFinanceExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleToggleAccounting(emp.id)}
                              className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                                hasAccounting
                                  ? 'bg-[#4C1D95] border-[#4C1D95] text-[#FDB813] hover:bg-[#3B0764]'
                                  : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                              }`}
                              title={
                                hasAccounting
                                  ? 'Acceso autorizado al Módulo Contabilidad (Libro, Conciliación y Plan de Cuentas)'
                                  : 'Sin acceso al Módulo Contabilidad'
                              }
                            >
                              <BookOpen className="w-4 h-4" />
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              onClick={() => setExpandedSalesEmpId(isSalesExpanded ? null : emp.id)}
                              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                resolvedSalesTabs.length > 0
                                  ? 'bg-[#18231C] border-[#18231C] text-[#FDB813] hover:bg-black'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                              }`}
                              title="Elegir pestañas del Módulo Venta permitidas"
                            >
                              <TrendingUp className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {resolvedSalesTabs.length > 0
                                  ? `Venta (${resolvedSalesTabs.length}/${ALL_SALES_TAB_KEYS.length})`
                                  : 'Sin Venta'}
                              </span>
                              {isSalesExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              onClick={() => setExpandedPricingEmpId(isPricingExpanded ? null : emp.id)}
                              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                resolvedPricingTabs.length > 0
                                  ? 'bg-teal-800 border-teal-900 text-white hover:bg-teal-900'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                              }`}
                              title="Elegir pestañas del Módulo Precios, Proveedores & Cotizador permitidas"
                            >
                              <Calculator className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {resolvedPricingTabs.length > 0
                                  ? `Precios (${resolvedPricingTabs.length}/${ALL_PRICING_TAB_KEYS.length})`
                                  : 'Sin Precios'}
                              </span>
                              {isPricingExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDashboardsEmpId(isDashboardsExpanded ? null : emp.id)
                              }
                              className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                resolvedDashboardSections.length > 0
                                  ? 'bg-indigo-950 border-indigo-950 text-amber-300 hover:bg-indigo-900'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                              }`}
                              title="Elegir tableros habilitados en Centro de Tableros"
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {resolvedDashboardSections.length > 0
                                  ? `Tableros (${resolvedDashboardSections.length}/${ALL_DASHBOARD_SECTION_KEYS.length})`
                                  : 'Sin Tableros'}
                              </span>
                              {isDashboardsExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>

                          <td className="py-3.5 px-2.5 text-center border-b border-[#ECE5DC]">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleToggleContacts(emp.id)}
                              className={`p-2 rounded-xs border transition-colors cursor-pointer inline-flex items-center justify-center ${
                                hasContacts
                                  ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                                  : 'bg-neutral-100 border-[#DCD4C9] text-neutral-400 hover:bg-neutral-200'
                              }`}
                              title={
                                hasContacts
                                  ? 'Acceso autorizado al Directorio de Contactos (Clientes, Proveedores, Cuentas)'
                                  : 'Sin acceso al Directorio de Contactos'
                              }
                            >
                              <BookUser className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}

                      {/* Panel de Control Dropdown Checklist Trigger */}
                      {showPanelCols && (
                        <td className="py-3.5 px-3 text-center border-b border-[#ECE5DC]">
                          <button
                            type="button"
                            onClick={() => setExpandedPanelEmpId(isPanelExpanded ? null : emp.id)}
                            className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                              resolvedPanelTabs.length > 0
                                ? 'bg-[#18231C] border-[#18231C] text-[#FDB813] hover:bg-black'
                                : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#6F6860] hover:bg-neutral-100'
                            }`}
                            title="Elegir ventanas del Panel de Control"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span className="tabular-nums">
                              {resolvedPanelTabs.length > 0
                                ? `Panel (${resolvedPanelTabs.length})`
                                : 'Sin Panel'}
                            </span>
                            {isPanelExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                      )}

                      {/* Quick bulk actions */}
                      <td className="py-3.5 px-4 text-right border-b border-[#ECE5DC]">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleGrantAll(emp.id)}
                            className="px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-400 text-emerald-800 rounded-xs text-[10px] font-bold uppercase transition-colors cursor-pointer"
                            title="Habilitar todas las pestañas de Gestión y RRHH"
                          >
                            Gestión+RRHH
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleRevokeAll(emp.id)}
                            className="px-2.5 py-1 bg-white hover:bg-red-50 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase transition-colors cursor-pointer"
                            title="Revocar todos los accesos"
                          >
                            Ninguna
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expandable Checklist Dropdown for Panel de Control Windows */}
                    {isPanelExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                                  <Sliders className="w-4 h-4 text-[#B9522F]" />
                                  <span>
                                    Ventanas del Panel de Control habilitadas para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Si no hay ninguna ventana tildada, "Panel de Control" no aparecerá en su menú Hub.
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSetAllPanelTabs(emp.id, true)}
                                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Marcar Todas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSetAllPanelTabs(emp.id, false)}
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Desmarcar Todas
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedPanelEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                              {panelTabsByCategory.map((group) => (
                                <div
                                  key={group.category}
                                  className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2"
                                >
                                  <span className="text-[10px] font-black uppercase tracking-wider text-[#B9522F] block">
                                    {group.category}
                                  </span>
                                  <div className="space-y-1.5">
                                    {group.tabs.map((tab) => {
                                      const checked = resolvedPanelTabs.includes(tab.key);
                                      return (
                                        <label
                                          key={tab.key}
                                          className={`flex items-start gap-2 p-2 rounded-xs border cursor-pointer transition-colors ${
                                            checked
                                              ? 'bg-white border-[#18231C]'
                                              : 'bg-white/60 border-[#DCD4C9] hover:bg-white'
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            disabled={isSaving}
                                            checked={checked}
                                            onChange={() => handleTogglePanelTab(emp.id, tab.key)}
                                            className="mt-0.5 accent-[#B9522F] cursor-pointer"
                                          />
                                          <div className="min-w-0">
                                            <span className="text-xs font-bold text-[#18231C] block leading-tight">
                                              {tab.label}
                                            </span>
                                            <span className="text-[10px] text-[#6F6860] block leading-tight mt-0.5">
                                              {tab.description}
                                            </span>
                                          </div>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Expandable Checklist Dropdown for Módulo Costos Sub-Tabs */}
                    {isCostsExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                                  <Receipt className="w-4 h-4 text-[#B9522F]" />
                                  <span>
                                    Pestañas del Módulo Costos habilitadas para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Elegí exactamente qué pantallas de Costos puede ver. Si no hay ninguna tildada, &ldquo;Costos&rdquo; no aparecerá en su Hub.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetCostsPreset(
                                      emp.id,
                                      ['invoices'],
                                      'Solo Carga de Facturas y Proveedores'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Solo Facturas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetCostsPreset(
                                      emp.id,
                                      ALL_COSTS_TAB_KEYS,
                                      'Acceso completo a Costos'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-[#18231C]/10 hover:bg-[#18231C]/20 border border-[#18231C]/30 text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Todas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetCostsPreset(emp.id, [], 'Módulo Costos deshabilitado')
                                  }
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Ninguna
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedCostsEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              {COSTS_TAB_DEFINITIONS.map((tab) => {
                                const checked = resolvedCostsTabs.includes(tab.key);
                                return (
                                  <label
                                    key={tab.key}
                                    className={`flex items-start gap-2.5 p-3 rounded-xs border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-[#18231C] shadow-2xs'
                                        : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isSaving}
                                      checked={checked}
                                      onChange={() => handleToggleCostsTab(emp.id, tab.key)}
                                      className="mt-0.5 accent-[#B9522F] cursor-pointer"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-xs font-bold text-[#18231C] leading-tight">
                                          {tab.label}
                                        </span>
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-50 border border-amber-200 text-amber-900 shrink-0">
                                          {tab.badge}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-[#6F6860] block leading-tight mt-1">
                                        {tab.description}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Expandable Checklist Dropdown for Módulo Finanzas Sub-Tabs */}
                    {isFinanceExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#0F4C5C] flex items-center gap-2">
                                  <Wallet className="w-4 h-4 text-[#0F4C5C]" />
                                  <span>
                                    Pestañas del Módulo Finanzas habilitadas para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Definí qué áreas de tesorería puede ver u operar. Si no hay ninguna tildada, &ldquo;Finanzas&rdquo; no aparecerá en su Hub.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetFinancePreset(
                                      emp.id,
                                      ['overview', 'treasury'],
                                      'Solo Tesorería y Caja Chica'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-cyan-50 hover:bg-cyan-100 border border-cyan-300 text-cyan-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Solo Caja/Cheques
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetFinancePreset(
                                      emp.id,
                                      ALL_FINANCE_TAB_KEYS,
                                      'Acceso completo a Finanzas'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-[#0F4C5C]/10 hover:bg-[#0F4C5C]/20 border border-[#0F4C5C]/30 text-[#0F4C5C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Todas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetFinancePreset(
                                      emp.id,
                                      [],
                                      'Módulo Finanzas deshabilitado'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Ninguna
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedFinanceEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              {FINANCE_TAB_DEFINITIONS.map((tab) => {
                                const checked = resolvedFinanceTabs.includes(tab.key);
                                return (
                                  <label
                                    key={tab.key}
                                    className={`flex items-start gap-2.5 p-3 rounded-xs border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-[#0F4C5C] shadow-2xs'
                                        : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isSaving}
                                      checked={checked}
                                      onChange={() => handleToggleFinanceTab(emp.id, tab.key)}
                                      className="mt-0.5 accent-[#0F4C5C] cursor-pointer"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-xs font-bold text-[#18231C] leading-tight">
                                          {tab.label}
                                        </span>
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-cyan-50 border border-cyan-200 text-cyan-900 shrink-0">
                                          {tab.badge}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-[#6F6860] block leading-tight mt-1">
                                        {tab.description}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Expandable Checklist Dropdown for Módulo Venta Sub-Tabs */}
                    {isSalesExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                                  <TrendingUp className="w-4 h-4 text-[#B9522F]" />
                                  <span>
                                    Pestañas del Módulo Venta habilitadas para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Elegí exactamente qué puede cargar o consultar cada operador. Si no hay ninguna tildada, "Venta" no aparecerá en su Hub.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetSalesPreset(emp.id, SALES_OPERATOR_DEFAULT_TABS, 'Perfil Solo Carga (Operador)')
                                  }
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Solo Carga (Operador)
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetSalesPreset(
                                      emp.id,
                                      [...SALES_OPERATOR_DEFAULT_TABS, 'control_cierres'],
                                      'Perfil Encargado (+Control Cierres)'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Encargado (+Control)
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetSalesPreset(emp.id, ALL_SALES_TAB_KEYS, 'Acceso completo a Venta')
                                  }
                                  className="px-2.5 py-1 bg-[#18231C]/10 hover:bg-[#18231C]/20 border border-[#18231C]/30 text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Todas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSetSalesPreset(emp.id, [], 'Módulo Venta deshabilitado')}
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Ninguna
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedSalesEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                              {SALES_TAB_DEFINITIONS.map((tab) => {
                                const checked = resolvedSalesTabs.includes(tab.key);
                                return (
                                  <label
                                    key={tab.key}
                                    className={`flex items-start gap-2.5 p-3 rounded-xs border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-[#18231C] shadow-2xs'
                                        : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isSaving}
                                      checked={checked}
                                      onChange={() => handleToggleSalesTab(emp.id, tab.key)}
                                      className="mt-0.5 accent-[#B9522F] cursor-pointer"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-xs font-bold text-[#18231C] leading-tight">
                                          {tab.label}
                                        </span>
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-50 border border-amber-200 text-amber-900 shrink-0">
                                          {tab.badge}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-[#6F6860] block leading-tight mt-1">
                                        {tab.description}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Expandable Checklist Dropdown for Precios, Proveedores & Cotizador */}
                    {isPricingExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                                  <Calculator className="w-4 h-4 text-teal-700" />
                                  <span>
                                    Permisos de Precios, Proveedores & Cotizador para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Los costos internos de compra solo son visibles si habilitás &ldquo;Proveedores & Costos&rdquo;.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetPricingPreset(
                                      emp.id,
                                      ['listas'],
                                      'Solo Consulta de Listas de Precios'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Solo Listas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetPricingPreset(
                                      emp.id,
                                      PRICING_SELLER_DEFAULT_TABS,
                                      'Perfil Vendedor (Listas + Cotizador)'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Listas + Cotizador
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetPricingPreset(
                                      emp.id,
                                      [],
                                      'Módulo Precios & Cotizador deshabilitado'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Ninguna
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedPricingEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              {PRICING_TAB_DEFINITIONS.map((tab) => {
                                const checked = resolvedPricingTabs.includes(tab.key);
                                return (
                                  <label
                                    key={tab.key}
                                    className={`flex items-start gap-2.5 p-3 rounded-xs border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-teal-700 shadow-2xs'
                                        : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isSaving}
                                      checked={checked}
                                      onChange={() => handleTogglePricingTab(emp.id, tab.key)}
                                      className="mt-0.5 accent-teal-700 cursor-pointer"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-xs font-bold text-[#18231C] leading-tight">
                                          {tab.label}
                                        </span>
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-teal-50 border border-teal-200 text-teal-900 shrink-0">
                                          {tab.badge}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-[#6F6860] block leading-tight mt-1">
                                        {tab.description}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Expandable Checklist Dropdown for Centro de Tableros */}
                    {isDashboardsExpanded && (
                      <tr className="bg-[#FAF8F5]">
                        <td colSpan={visibleColSpan} className="p-4 border-b border-[#DCD4C9]">
                          <div className="sticky left-4 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4 w-[min(1040px,calc(100vw-20rem))] max-w-full">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#DCD4C9]">
                              <div>
                                <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                                  <BarChart3 className="w-4 h-4 text-indigo-800" />
                                  <span>
                                    Secciones de Centro de Tableros habilitadas para {emp.name}
                                  </span>
                                </h4>
                                <p className="text-[11px] text-[#6F6860] mt-0.5">
                                  Elegí exactamente qué dashboards puede ver. Si no hay ninguno tildado, &ldquo;Centro de Tableros&rdquo; queda completamente oculto en su Hub y accesos.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetDashboardPreset(
                                      emp.id,
                                      ['resumen', 'ventas'],
                                      'Tablero Ventas + Resumen'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Solo Ventas
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetDashboardPreset(
                                      emp.id,
                                      ALL_DASHBOARD_SECTION_KEYS,
                                      'Acceso completo a Centro de Tableros'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Todos
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleSetDashboardPreset(
                                      emp.id,
                                      [],
                                      'Centro de Tableros deshabilitado'
                                    )
                                  }
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Ninguno
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedDashboardsEmpId(null)}
                                  className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Cerrar
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                              {DASHBOARD_SECTION_DEFINITIONS.map((sec) => {
                                const checked = resolvedDashboardSections.includes(sec.key);
                                return (
                                  <label
                                    key={sec.key}
                                    className={`flex items-start gap-2.5 p-3 rounded-xs border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-indigo-900 shadow-2xs'
                                        : 'bg-[#FAF8F5] border-[#DCD4C9] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isSaving}
                                      checked={checked}
                                      onChange={() => handleToggleDashboardSection(emp.id, sec.key)}
                                      className="mt-0.5 accent-indigo-900 cursor-pointer"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="text-xs font-bold text-[#18231C] leading-tight">
                                          {sec.label}
                                        </span>
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-indigo-50 border border-indigo-200 text-indigo-900 shrink-0">
                                          {sec.badge}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-[#6F6860] block leading-tight mt-1">
                                        {sec.description}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Legend Footer */}
        <div className="p-4 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 text-xs text-[#6F6860]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="size-3 bg-emerald-600 rounded-xs inline-block" />
              <span>Habilitado (Gestión / RRHH)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 bg-[#B9522F] rounded-xs inline-block" />
              <span>Controlador de Tareas</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 bg-[#18231C] rounded-xs inline-block" />
              <span>Gestión RRHH / Ventanas Panel</span>
            </span>
          </div>
          <div className="text-[11px] font-bold text-[#18231C]">
            * Los cambios se sincronizan en vivo en Cloud Firestore y aplican al instante.
          </div>
        </div>
      </div>
    </div>
  );
};

