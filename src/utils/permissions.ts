import {
  CostsTabPermissionKey,
  CRMTabKey,
  DashboardHubSectionKey,
  EmployeeAccount,
  FinanceTabPermissionKey,
  PricingTabPermissionKey,
  RegisteredUser,
  SalesTabPermissionKey,
  UserSession,
} from '../types';

export type { DashboardHubSectionKey, CostsTabPermissionKey, FinanceTabPermissionKey };

export type CRMStandardTabKey = 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers';
export const ALL_CRM_STANDARD_TAB_KEYS: CRMStandardTabKey[] = [
  'visits',
  'board',
  'tasks',
  'calendar',
  'suppliers',
];
export const CRM_STANDARD_TAB_KEY_SET = new Set<string>(ALL_CRM_STANDARD_TAB_KEYS);

const MASTER_ADMIN_EMAIL_LOWER = 'joaquinnievass20@gmail.com';

export function isMasterAdminUserSession(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  const email = String(userSession.email || '').toLowerCase().trim();
  const id = String(userSession.id || '').toLowerCase().trim();
  return email === MASTER_ADMIN_EMAIL_LOWER || id === 'admin-master';
}

export type PermissionBearingAccount = Partial<
  Pick<
    EmployeeAccount,
    | 'id'
    | 'email'
    | 'allowedTabs'
    | 'crmTabs'
    | 'crmTasksConfigured'
    | 'crmCalendarConfigured'
    | 'costsTabs'
    | 'costsTabsConfigured'
    | 'financeTabs'
    | 'financeTabsConfigured'
    | 'salesTabs'
    | 'salesTabsConfigured'
    | 'pricingTabs'
    | 'pricingTabsConfigured'
    | 'dashboardSections'
    | 'dashboardsConfigured'
    | 'contactsConfigured'
    | 'panelTabsConfigured'
    | 'rrhhConfigured'
    | 'canManageRRHH'
    | 'canControlTasks'
    | 'sellerRole'
  >
> & {
  accountingConfigured?: boolean;
  customPermissionsConfigured?: boolean;
};

export function resolveAdminRecord(userSession: UserSession | null | undefined): RegisteredUser | null {
  if (!userSession || userSession.role !== 'admin') return null;
  if (isMasterAdminUserSession(userSession)) return null;
  try {
    const cleanEmail = (userSession.email || '').toLowerCase().trim();
    const saved = localStorage.getItem('pampero_registered_users');
    if (saved) {
      const list = JSON.parse(saved);
      if (Array.isArray(list)) {
        const found = list.find(
          (u: any) =>
            (cleanEmail && String(u?.email || '').toLowerCase().trim() === cleanEmail) ||
            (userSession.id && u?.id === userSession.id)
        );
        if (found) return found as RegisteredUser;
      }
    }
  } catch {}
  return null;
}

export function isCustomRestrictedAdmin(
  userSession: UserSession | null | undefined,
  adminRecord?: RegisteredUser | null
): boolean {
  if (!userSession || userSession.role !== 'admin') return false;
  if (isMasterAdminUserSession(userSession)) return false;
  const rec = adminRecord !== undefined ? adminRecord : resolveAdminRecord(userSession);
  return Boolean(rec?.customPermissionsConfigured || userSession.customPermissionsConfigured);
}

function getEffectiveAccountForSession(
  userSession: UserSession
): { isAdmin: boolean; isMaster: boolean; record: PermissionBearingAccount } {
  const isMaster = isMasterAdminUserSession(userSession);
  if (userSession.role === 'admin') {
    const rec = isMaster ? null : resolveAdminRecord(userSession);
    return {
      isAdmin: true,
      isMaster,
      record: rec ? { ...userSession, ...rec } : userSession,
    };
  }
  const emp = resolveEmployeeRecord(userSession);
  return {
    isAdmin: false,
    isMaster: false,
    record: emp ? { ...userSession, ...emp } : userSession,
  };
}

export interface AdminPanelTabDefinition {
  key: string;
  label: string;
  category: string;
  description: string;
  masterOnly?: boolean;
}

export const ADMIN_PANEL_TAB_DEFINITIONS: AdminPanelTabDefinition[] = [
  // Catálogo & Productos
  { key: 'products', label: 'Productos & SKU', category: 'Catálogo & Productos', description: 'Crear, editar y eliminar artículos del catálogo' },
  { key: 'variants', label: 'Talles & Especiales', category: 'Catálogo & Productos', description: 'Colores, talles estándar y rangos especiales' },
  { key: 'categories', label: 'Categorías y Árbol', category: 'Catálogo & Productos', description: 'Secciones y subcategorías de tienda' },
  { key: 'mass_images', label: 'Carga Masiva Fotos', category: 'Catálogo & Productos', description: 'Subida y asignación masiva de imágenes' },
  { key: 'lookbook', label: 'Lookbook & Estilos', category: 'Catálogo & Productos', description: 'Campañas interactivas con puntos de compra' },
  { key: 'uniform_simulator', label: 'Simulador Dotación', category: 'Catálogo & Productos', description: 'Configuración del armador de uniformes' },

  // Ventas & Operaciones
  { key: 'promos', label: 'Promociones & Banners', category: 'Ventas & Operaciones', description: 'Banners principales y descuentos promocionales' },
  { key: 'calendar', label: 'Calendario, Feriados & Banners', category: 'Ventas & Operaciones', description: 'Feriados, fechas comerciales y activación central' },
  { key: 'coupons', label: 'Cupones de Descuento', category: 'Ventas & Operaciones', description: 'Códigos promocionales y reglas de uso' },
  { key: 'quotes', label: 'Solicitudes y Cotizaciones', category: 'Ventas & Operaciones', description: 'Bandeja de cotizaciones web recibidas' },
  { key: 'kanban_config', label: 'Gestión & Etapas Kanban', category: 'Ventas & Operaciones', description: 'Columnas, plantillas de tareas y etiquetas' },
  { key: 'sales_studio', label: 'Venta, Tableros & Códigos', category: 'Ventas & Operaciones', description: 'Constructor de gráficos, botones, colores y reglas Dragonfish' },
  { key: 'closing_auditor', label: 'Auditor de Cierres (Dragonfish)', category: 'Ventas & Operaciones', description: 'Subir cierre y detectar automáticamente comprobantes con diferencias de caja' },
  { key: 'branches', label: 'Sucursales Mendoza', category: 'Ventas & Operaciones', description: 'Locales, direcciones y horarios de atención' },

  // RRHH & Personal
  { key: 'rrhh_admin', label: 'RRHH, Legajos y Horarios', category: 'RRHH & Personal', description: 'Legajos, horarios por local, vacaciones y fichajes GPS' },

  // Precios, Costos, Finanzas & Contabilidad
  { key: 'prices', label: 'Precios & Listas Maestras', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Listas de precios, Excel, proveedores y descuentos por volumen' },
  { key: 'pricing_formulas', label: 'Fórmulas & Reglas de Precios', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Fórmulas Excel vs Porcentajes, Lista 1 %, Trabajo x, Dólar, Escala F18 y plantillas' },
  { key: 'cost_categories', label: 'Caja Chica & Rubros de Costos', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Mínimo de caja chica por local y rubros de costos fijos y variables' },
  { key: 'supplier_cost_profiles', label: 'Proveedores & Fletes (Costos)', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Parámetros por proveedor, fletes, comprobantes y cuentas sugeridas de Costos' },
  { key: 'finance_gateways', label: 'Tarjetas, MP & Comisiones', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Aranceles de tarjetas bancarias, cuotas, Mercado Pago, retenciones y plazos de acreditación' },
  { key: 'accounting_chart', label: 'Contabilidad & Plan de Cuentas', category: 'Precios, Costos, Finanzas & Contabilidad', description: 'Alta y edición de cuentas de Activo, Pasivo, Patrimonio, Ingresos y Egresos' },

  // Configuración del Sitio
  { key: 'theme', label: 'Logo & Estilos Visuales', category: 'Configuración del Sitio', description: 'Colores, tipografía, logo y editor visual' },
  { key: 'site_texts', label: 'Textos de la Interfaz', category: 'Configuración del Sitio', description: 'Edición de títulos, botones y mensajes' },
  { key: 'sizing_portal', label: 'Portal Curva de Talles', category: 'Configuración del Sitio', description: 'Configuración de relevamiento corporativo' },
  { key: 'notifications', label: 'Notificaciones', category: 'Configuración del Sitio', description: 'Reglas de alertas y recordatorios de Gestión' },

  // Usuarios & Seguridad
  { key: 'users', label: 'Usuarios & Clientes', category: 'Usuarios & Seguridad', description: 'Cuentas registradas, clientes y vendedores' },
  { key: 'permissions', label: 'Permisos & Roles', category: 'Usuarios & Seguridad', description: 'Matriz de acceso a Gestión, RRHH y Panel de Control' },
  { key: 'security', label: 'Seguridad & 2FA', category: 'Usuarios & Seguridad', description: 'Configuración de autenticación y claves (Solo Administrador Maestro)', masterOnly: true },

  // Auditoría & Analítica
  { key: 'audit_logs', label: 'Registro de Auditoría', category: 'Auditoría & Analítica', description: 'Historial completo de acciones del sistema' },
  { key: 'analytics', label: 'Métricas & Estadísticas', category: 'Auditoría & Analítica', description: 'Búsquedas, clics y rendimiento comercial' },
];

export const ADMIN_PANEL_TAB_KEYS = new Set(ADMIN_PANEL_TAB_DEFINITIONS.map((t) => t.key));

export function resolveEmployeeRecord(userSession: UserSession | null | undefined): EmployeeAccount | null {
  if (!userSession || userSession.role !== 'employee') return null;
  try {
    const saved = localStorage.getItem('pampero_employees');
    if (saved) {
      const list = JSON.parse(saved);
      if (Array.isArray(list)) {
        const cleanEmail = (userSession.email || '').toLowerCase().trim();
        const found = list.find(
          (e: any) =>
            (cleanEmail && (e.email || '').toLowerCase().trim() === cleanEmail) ||
            (userSession.id && e.id === userSession.id)
        );
        if (found) return found as EmployeeAccount;
      }
    }
  } catch {}
  return null;
}

export const NON_MASTER_PANEL_TAB_KEYS: string[] = ADMIN_PANEL_TAB_DEFINITIONS.filter(
  (t) => !t.masterOnly
).map((t) => t.key);

/**
 * Construye una instantánea explícita con todos los permisos de Administrador (excepto masterOnly)
 * para usar como base cuando se edita por primera vez a un Administrador no maestro.
 */
export function buildFullAdminPermissionsSnapshot(): Required<
  Pick<
    RegisteredUser,
    | 'customPermissionsConfigured'
    | 'allowedTabs'
    | 'crmTabs'
    | 'crmTasksConfigured'
    | 'crmCalendarConfigured'
    | 'costsTabs'
    | 'costsTabsConfigured'
    | 'financeTabs'
    | 'financeTabsConfigured'
    | 'salesTabs'
    | 'salesTabsConfigured'
    | 'pricingTabs'
    | 'pricingTabsConfigured'
    | 'dashboardSections'
    | 'dashboardsConfigured'
    | 'contactsConfigured'
    | 'accountingConfigured'
    | 'panelTabsConfigured'
    | 'rrhhConfigured'
    | 'canManageRRHH'
    | 'canControlTasks'
  >
> {
  return {
    customPermissionsConfigured: true,
    allowedTabs: [
      'crm',
      'rrhh',
      'costs',
      'finance',
      'accounting',
      'contacts',
      'sales',
      'pricing',
      'dashboards',
      ...NON_MASTER_PANEL_TAB_KEYS,
    ],
    crmTabs: [...ALL_CRM_STANDARD_TAB_KEYS],
    crmTasksConfigured: true,
    crmCalendarConfigured: true,
    costsTabs: [...ALL_COSTS_TAB_KEYS],
    costsTabsConfigured: true,
    financeTabs: [...ALL_FINANCE_TAB_KEYS],
    financeTabsConfigured: true,
    salesTabs: [...ALL_SALES_TAB_KEYS],
    salesTabsConfigured: true,
    pricingTabs: [...ALL_PRICING_TAB_KEYS],
    pricingTabsConfigured: true,
    dashboardSections: [...ALL_DASHBOARD_SECTION_KEYS],
    dashboardsConfigured: true,
    contactsConfigured: true,
    accountingConfigured: true,
    panelTabsConfigured: true,
    rrhhConfigured: true,
    canManageRRHH: true,
    canControlTasks: true,
  };
}

export function resolveAccountCrmTabs(
  target: PermissionBearingAccount,
  isAdmin = false
): CRMStandardTabKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_CRM_STANDARD_TAB_KEYS];
  }
  if (!target.crmTabs) {
    if (isAdmin) return [];
    return [...ALL_CRM_STANDARD_TAB_KEYS];
  }
  const list = target.crmTabs.filter((t): t is CRMStandardTabKey =>
    CRM_STANDARD_TAB_KEY_SET.has(t)
  );
  if (!isAdmin && list.length > 0 && !target.crmTasksConfigured && !list.includes('tasks')) {
    list.push('tasks');
  }
  if (!isAdmin && list.length > 0 && !target.crmCalendarConfigured && !list.includes('calendar')) {
    list.push('calendar');
  }
  return list;
}

export function resolveAccountPanelTabs(
  target: PermissionBearingAccount,
  isAdmin = false,
  isMaster = false
): string[] {
  if (isMaster) return ADMIN_PANEL_TAB_DEFINITIONS.map((t) => t.key);
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...NON_MASTER_PANEL_TAB_KEYS];
  }
  if (!target.panelTabsConfigured) return [];
  return (target.allowedTabs || []).filter(
    (t) => ADMIN_PANEL_TAB_KEYS.has(t) && t !== 'security' && t !== 'data_reset'
  );
}

export function resolveAccountAccountingAccess(
  target: PermissionBearingAccount,
  isAdmin = false
): boolean {
  if (isAdmin && !target.customPermissionsConfigured) return true;
  return Boolean((target.allowedTabs || []).includes('accounting'));
}

export function resolveAccountCanControlTasks(
  target: PermissionBearingAccount,
  isAdmin = false
): boolean {
  if (isAdmin && !target.customPermissionsConfigured) return true;
  if (isAdmin) return Boolean(target.canControlTasks);
  return Boolean(
    target.canControlTasks || target.sellerRole === 'local' || target.sellerRole === 'encargado'
  );
}

export function getEmployeePanelTabs(userSession: UserSession | null | undefined): string[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) {
      return ADMIN_PANEL_TAB_DEFINITIONS.map((t) => t.key);
    }
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) {
      return [...NON_MASTER_PANEL_TAB_KEYS];
    }
    return resolveAccountPanelTabs(record, true, false);
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const isConfigured = Boolean(emp?.panelTabsConfigured || userSession.panelTabsConfigured);
  const rawTabs = emp?.allowedTabs || userSession.allowedTabs;

  // Si aún no fue configurado explícitamente desde Permisos, ningún empleado hereda acceso al Panel de Control por defecto
  if (!isConfigured) {
    return [];
  }

  if (!Array.isArray(rawTabs)) return [];
  // Seguridad & 2FA es estrictamente exclusivo del Administrador Maestro (nunca delegable a colaboradores)
  return rawTabs.filter((t) => ADMIN_PANEL_TAB_KEYS.has(t) && t !== 'security' && t !== 'data_reset');
}

export function hasAdminPanelAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    return getEmployeePanelTabs(userSession).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  return getEmployeePanelTabs(userSession).length > 0;
}

export function getCrmAllowedTabs(userSession: UserSession | null | undefined): CRMStandardTabKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_CRM_STANDARD_TAB_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_CRM_STANDARD_TAB_KEYS];
    return resolveAccountCrmTabs(record, true);
  }
  if (userSession.role !== 'employee') return [];
  const emp = resolveEmployeeRecord(userSession);
  const target: PermissionBearingAccount = emp || userSession;
  if (Array.isArray(target.crmTabs)) {
    if (target.crmTabs.length === 0 && (target.crmTasksConfigured || target.crmCalendarConfigured)) {
      return [];
    }
    return resolveAccountCrmTabs(target, false);
  }
  if (Array.isArray(target.allowedTabs) && !target.allowedTabs.includes('crm')) {
    return [];
  }
  return [...ALL_CRM_STANDARD_TAB_KEYS];
}

export function hasCRMAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return true;
    return resolveAccountCrmTabs(record, true).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  const emp = resolveEmployeeRecord(userSession);
  if (emp) {
    if (Array.isArray(emp.crmTabs) && emp.crmTabs.length > 0) return true;
    if (Array.isArray(emp.crmTabs) && emp.crmTabs.length === 0 && (emp.crmTasksConfigured || emp.crmCalendarConfigured)) {
      return false;
    }
    if (Array.isArray(emp.allowedTabs)) return emp.allowedTabs.includes('crm');
  }
  if (Array.isArray(userSession.crmTabs) && userSession.crmTabs.length > 0) return true;
  if (Array.isArray(userSession.allowedTabs)) {
    return userSession.allowedTabs.includes('crm');
  }
  return false;
}

export function isEncargadoUser(
  userSession: UserSession | null | undefined,
  activePcOperator?: string,
  employees?: EmployeeAccount[]
): boolean {
  if (!userSession || userSession.role !== 'employee') return false;

  const cleanEmail = String(userSession.email || '').toLowerCase().trim();
  const staffList: EmployeeAccount[] =
    Array.isArray(employees) && employees.length > 0
      ? employees
      : (() => {
          try {
            const raw = localStorage.getItem('pampero_employees');
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })();

  const emp =
    staffList.find(
      (e) =>
        (userSession.id && e.id === userSession.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    ) || resolveEmployeeRecord(userSession);

  if (emp?.isBranchAccount || userSession.isBranchAccount) {
    const cleanActive = String(activePcOperator || '').trim().toLowerCase();
    if (!cleanActive) return false;
    const matchedOp = staffList.find((e) => {
      const n1 = String(e.name || '').trim().toLowerCase();
      const n2 = String(e.sellerName || '').trim().toLowerCase();
      return (n1 && n1 === cleanActive) || (n2 && n2 === cleanActive);
    });
    return matchedOp?.sellerRole === 'encargado';
  }

  const sellerRole = emp?.sellerRole || userSession.sellerRole;
  return sellerRole === 'encargado';
}

export function canManageRRHHSchedules(
  userSession: UserSession | null | undefined,
  activePcOperator?: string,
  employees?: EmployeeAccount[]
): boolean {
  if (!userSession) return false;
  if (canManageRRHH(userSession)) return true;
  return isEncargadoUser(userSession, activePcOperator, employees);
}

export function resolveEmployeeRRHHAccess(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'canManageRRHH' | 'panelTabsConfigured' | 'rrhhConfigured' | 'sellerRole'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): boolean {
  if (isAdmin && !target.customPermissionsConfigured) return true;
  const tabs = target.allowedTabs || [];
  const hasExplicit = Boolean(
    tabs.includes('rrhh') ||
      target.canManageRRHH ||
      (target.panelTabsConfigured && tabs.includes('rrhh_admin'))
  );
  if (hasExplicit) return true;
  if (target.rrhhConfigured || isAdmin) return false;
  return target.sellerRole === 'encargado';
}

export function hasRRHHAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return true;
    return resolveEmployeeRRHHAccess(
      {
        allowedTabs: record.allowedTabs || [],
        canManageRRHH: record.canManageRRHH,
        panelTabsConfigured: record.panelTabsConfigured,
        rrhhConfigured: record.rrhhConfigured,
        sellerRole: record.sellerRole,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return false;
  const emp = resolveEmployeeRecord(userSession);
  const rawTabs = emp?.allowedTabs || userSession.allowedTabs || [];
  const panelTabs = getEmployeePanelTabs(userSession);
  const isConfigured = Boolean(emp?.rrhhConfigured || userSession.rrhhConfigured);
  const sellerRole = emp?.sellerRole || userSession.sellerRole;
  const hasExplicit = Boolean(
    rawTabs.includes('rrhh') ||
      emp?.canManageRRHH ||
      userSession.canManageRRHH ||
      panelTabs.includes('rrhh_admin')
  );
  if (hasExplicit) return true;
  if (isConfigured) return false;
  return sellerRole === 'encargado';
}

export function canManageRRHH(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return true;
    if (record.canManageRRHH) return true;
    return getEmployeePanelTabs(userSession).includes('rrhh_admin');
  }
  if (userSession.role !== 'employee') return false;
  const emp = resolveEmployeeRecord(userSession);
  if (emp?.canManageRRHH || userSession.canManageRRHH) return true;
  const panelTabs = getEmployeePanelTabs(userSession);
  return panelTabs.includes('rrhh_admin');
}

export interface CostsModuleTabDefinition {
  key: CostsTabPermissionKey;
  label: string;
  badge: string;
  description: string;
}

export const COSTS_TAB_DEFINITIONS: CostsModuleTabDefinition[] = [
  {
    key: 'invoices',
    label: '1. Facturas & Proveedores',
    badge: 'Operativo',
    description: 'Carga de facturas, escáner IA, Excel masivo, fletes a compras y parámetros de proveedores',
  },
  {
    key: 'costs',
    label: '2. Gastos & Estructura',
    badge: 'Gestión',
    description: 'Gastos fijos y variables por sucursal y rubros de estructura',
  },
  {
    key: 'margins',
    label: '3. Márgenes Reales',
    badge: 'Gerencial',
    description: 'Rentabilidad real por producto, costo directo/flete y rentabilidad neta',
  },
];

export const ALL_COSTS_TAB_KEYS: CostsTabPermissionKey[] = COSTS_TAB_DEFINITIONS.map((t) => t.key);
export const COSTS_TAB_KEY_SET = new Set<string>(ALL_COSTS_TAB_KEYS);

export function resolveEmployeeCostsTabs(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'costsTabsConfigured' | 'costsTabs'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): CostsTabPermissionKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_COSTS_TAB_KEYS];
  }
  const hasFlag = Boolean((target.allowedTabs || []).includes('costs'));
  if (target.costsTabsConfigured || isAdmin) {
    return (target.costsTabs || []).filter((t): t is CostsTabPermissionKey =>
      COSTS_TAB_KEY_SET.has(t)
    );
  }
  if (!hasFlag) return [];
  if (Array.isArray(target.costsTabs) && target.costsTabs.length > 0) {
    return target.costsTabs.filter((t): t is CostsTabPermissionKey => COSTS_TAB_KEY_SET.has(t));
  }
  return [...ALL_COSTS_TAB_KEYS];
}

export function getCostsAllowedTabs(
  userSession: UserSession | null | undefined
): CostsTabPermissionKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_COSTS_TAB_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_COSTS_TAB_KEYS];
    return resolveEmployeeCostsTabs(
      {
        allowedTabs: record.allowedTabs || [],
        costsTabsConfigured: record.costsTabsConfigured,
        costsTabs: record.costsTabs,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const rawAllowed = emp?.allowedTabs || userSession.allowedTabs || [];
  const hasModuleFlag = Array.isArray(rawAllowed) && rawAllowed.includes('costs');
  const isConfigured = Boolean(emp?.costsTabsConfigured || userSession.costsTabsConfigured);
  const explicitTabs = emp?.costsTabs || userSession.costsTabs;

  if (isConfigured) {
    if (!Array.isArray(explicitTabs) || explicitTabs.length === 0) return [];
    return explicitTabs.filter((t): t is CostsTabPermissionKey => COSTS_TAB_KEY_SET.has(t));
  }
  if (!hasModuleFlag) return [];
  if (Array.isArray(explicitTabs) && explicitTabs.length > 0) {
    return explicitTabs.filter((t): t is CostsTabPermissionKey => COSTS_TAB_KEY_SET.has(t));
  }
  return [...ALL_COSTS_TAB_KEYS];
}

/**
 * Acceso al Módulo independiente de Costos (Facturas, Parámetros Proveedores, Gastos y Márgenes).
 * Restringido exclusivamente a Administradores o empleados explícitamente autorizados.
 */
export function hasCostsAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    return getCostsAllowedTabs(userSession).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  return getCostsAllowedTabs(userSession).length > 0;
}

export interface FinanceModuleTabDefinition {
  key: FinanceTabPermissionKey;
  label: string;
  badge: string;
  description: string;
}

export const FINANCE_TAB_DEFINITIONS: FinanceModuleTabDefinition[] = [
  {
    key: 'overview',
    label: '1. Resumen Financiero',
    badge: 'Gerencial',
    description: 'Posición neta consolidada (a cobrar, a pagar y caja chica)',
  },
  {
    key: 'cc_suppliers',
    label: '2. Cta. Cte. Proveedores',
    badge: 'Pagos',
    description: 'Saldos por proveedor, vencimientos y registro de pagos parciales/totales',
  },
  {
    key: 'cc_clients',
    label: '3. Cta. Cte. Clientes',
    badge: 'Cobros',
    description: 'Deudas de clientes/empresas y liquidación de cobros sincronizada con Ventas',
  },
  {
    key: 'cards_mp',
    label: '4. Tarjetas & Mercado Pago',
    badge: 'Acreditaciones',
    description: 'Cupones, lotes, importación desde Ventas, aranceles y costos de cobro',
  },
  {
    key: 'treasury',
    label: '5. Caja Chica & Cheques',
    badge: 'Tesorería',
    description: 'Fondos fijos por sucursal, pisos mínimos, retiros firmados y cheques',
  },
];

export const ALL_FINANCE_TAB_KEYS: FinanceTabPermissionKey[] = FINANCE_TAB_DEFINITIONS.map(
  (t) => t.key
);
export const FINANCE_TAB_KEY_SET = new Set<string>(ALL_FINANCE_TAB_KEYS);

export function resolveEmployeeFinanceTabs(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'financeTabsConfigured' | 'financeTabs'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): FinanceTabPermissionKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_FINANCE_TAB_KEYS];
  }
  const hasFlag = Boolean((target.allowedTabs || []).includes('finance'));
  if (target.financeTabsConfigured || isAdmin) {
    return (target.financeTabs || []).filter((t): t is FinanceTabPermissionKey =>
      FINANCE_TAB_KEY_SET.has(t)
    );
  }
  if (!hasFlag) return [];
  if (Array.isArray(target.financeTabs) && target.financeTabs.length > 0) {
    return target.financeTabs.filter((t): t is FinanceTabPermissionKey =>
      FINANCE_TAB_KEY_SET.has(t)
    );
  }
  return [...ALL_FINANCE_TAB_KEYS];
}

export function getFinanceAllowedTabs(
  userSession: UserSession | null | undefined
): FinanceTabPermissionKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_FINANCE_TAB_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_FINANCE_TAB_KEYS];
    return resolveEmployeeFinanceTabs(
      {
        allowedTabs: record.allowedTabs || [],
        financeTabsConfigured: record.financeTabsConfigured,
        financeTabs: record.financeTabs,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const rawAllowed = emp?.allowedTabs || userSession.allowedTabs || [];
  const hasModuleFlag = Array.isArray(rawAllowed) && rawAllowed.includes('finance');
  const isConfigured = Boolean(emp?.financeTabsConfigured || userSession.financeTabsConfigured);
  const explicitTabs = emp?.financeTabs || userSession.financeTabs;

  if (isConfigured) {
    if (!Array.isArray(explicitTabs) || explicitTabs.length === 0) return [];
    return explicitTabs.filter((t): t is FinanceTabPermissionKey => FINANCE_TAB_KEY_SET.has(t));
  }
  if (!hasModuleFlag) return [];
  if (Array.isArray(explicitTabs) && explicitTabs.length > 0) {
    return explicitTabs.filter((t): t is FinanceTabPermissionKey => FINANCE_TAB_KEY_SET.has(t));
  }
  return [...ALL_FINANCE_TAB_KEYS];
}

/**
 * Acceso al Módulo independiente de Finanzas (Ctas. Ctes. Proveedores/Clientes, Tarjetas/MP, Caja Chica y Cheques).
 * Controlado explícitamente desde Panel de Control → Permisos & Roles ('finance').
 */
export function hasFinanceAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    return getFinanceAllowedTabs(userSession).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  return getFinanceAllowedTabs(userSession).length > 0;
}

/**
 * Acceso al Módulo independiente de Contabilidad (Libro de Movimientos, Conciliación, Balance y Plan de Cuentas).
 * Controlado explícitamente desde Panel de Control → Permisos & Roles ('accounting').
 */
export function hasAccountingAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return true;
    return resolveAccountAccountingAccess(record, true);
  }
  if (userSession.role !== 'employee') return false;
  const emp = resolveEmployeeRecord(userSession);
  const rawTabs = emp?.allowedTabs || userSession.allowedTabs || [];
  return Array.isArray(rawTabs) && rawTabs.includes('accounting');
}

/**
 * Acceso al Directorio Unificado de Contactos (Colaboradores, Clientes, Proveedores, Cuentas Importantes).
 * Controlado explícitamente desde Panel de Control → Permisos & Roles.
 */
export function resolveEmployeeContactsAccess(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'contactsConfigured'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): boolean {
  if (isAdmin && !target.customPermissionsConfigured) return true;
  const tabs = target.allowedTabs || [];
  return Array.isArray(tabs) && tabs.includes('contacts');
}

export function hasContactsAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return true;
    return resolveEmployeeContactsAccess(
      {
        allowedTabs: record.allowedTabs || [],
        contactsConfigured: record.contactsConfigured,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return false;
  const emp = resolveEmployeeRecord(userSession);
  const rawTabs = emp?.allowedTabs || userSession.allowedTabs || [];
  return Array.isArray(rawTabs) && rawTabs.includes('contacts');
}

export interface SalesModuleTabDefinition {
  key: SalesTabPermissionKey;
  label: string;
  badge: string;
  description: string;
}

export const SALES_TAB_DEFINITIONS: SalesModuleTabDefinition[] = [
  {
    key: 'carga_publico',
    label: 'Carga_Público',
    badge: 'Operador',
    description: 'Pegar/subir reporte diario Dragonfish (ENVIAR / NO USAR)',
  },
  {
    key: 'carga_empresas',
    label: 'Carga_Empresas',
    badge: 'Operador',
    description: 'Facturas corporativas, IVA, adelanto 50% y remitos',
  },
  {
    key: 'carga_no_venta',
    label: 'Carga_No_Venta',
    badge: 'Operador',
    description: 'Registro rápido de oportunidades perdidas y motivos',
  },
  {
    key: 'control_cierres',
    label: 'Control_Cierres',
    badge: 'Encargado',
    description: 'Auditoría diaria de cierres cargados y faltantes por sucursal',
  },
  {
    key: 'cuenta_corriente',
    label: 'Cuenta_Corriente',
    badge: 'Admin / Fin.',
    description: 'Deudas de clientes, liquidación de cobros e historial',
  },
  {
    key: 'liq_colaborador',
    label: 'Liq_Colaborador',
    badge: 'Admin',
    description: 'Liquidación privada de rentabilidad, amortización USD, comisiones, descuentos e historial de pagos',
  },
  {
    key: 'bases',
    label: 'Bases (General / No Venta)',
    badge: 'Consulta / Admin',
    description: 'Consulta, filtros y exportación en Base_General y Base_No_Ventas (edición, importación y borrado exclusivos de Admin)',
  },
  {
    key: 'tableros',
    label: 'Tableros Data Studio',
    badge: 'Admin / Dir.',
    description: 'Gráficos gerenciales de facturación, rankings y ventas por hora',
  },
];

export const ALL_SALES_TAB_KEYS: SalesTabPermissionKey[] = SALES_TAB_DEFINITIONS.map((t) => t.key);
export const SALES_OPERATOR_DEFAULT_TABS: SalesTabPermissionKey[] = [
  'carga_publico',
  'carga_empresas',
  'carga_no_venta',
  'bases',
];
export const SALES_TAB_KEY_SET = new Set<string>(ALL_SALES_TAB_KEYS);

export function resolveEmployeeSalesTabs(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'salesTabsConfigured' | 'salesTabs'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): SalesTabPermissionKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_SALES_TAB_KEYS];
  }
  const hasFlag = Boolean((target.allowedTabs || []).includes('sales'));

  if (target.salesTabsConfigured || isAdmin) {
    return (target.salesTabs || []).filter((t): t is SalesTabPermissionKey =>
      SALES_TAB_KEY_SET.has(t)
    );
  }
  if (!hasFlag) return [];
  if (Array.isArray(target.salesTabs) && target.salesTabs.length > 0) {
    return target.salesTabs.filter((t): t is SalesTabPermissionKey =>
      SALES_TAB_KEY_SET.has(t)
    );
  }
  // Por seguridad, Liq_Colaborador es solo para Admin salvo habilitación explícita
  return ALL_SALES_TAB_KEYS.filter((k) => k !== 'liq_colaborador');
}

/**
 * Devuelve las pestañas habilitadas del Módulo Venta para la sesión actual.
 * Controlado 100% desde Panel de Control → Permisos & Roles (sin forzar pestañas ocultas).
 */
export function getSalesAllowedTabs(userSession: UserSession | null | undefined): SalesTabPermissionKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_SALES_TAB_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_SALES_TAB_KEYS];
    return resolveEmployeeSalesTabs(
      {
        allowedTabs: record.allowedTabs || [],
        salesTabsConfigured: record.salesTabsConfigured,
        salesTabs: record.salesTabs,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const rawAllowed = emp?.allowedTabs || userSession.allowedTabs || [];
  const hasModuleFlag = Array.isArray(rawAllowed) && rawAllowed.includes('sales');
  const isConfigured = Boolean(emp?.salesTabsConfigured || userSession.salesTabsConfigured);
  const explicitTabs = emp?.salesTabs || userSession.salesTabs;

  if (isConfigured) {
    if (!Array.isArray(explicitTabs) || explicitTabs.length === 0) return [];
    return explicitTabs.filter((t): t is SalesTabPermissionKey => SALES_TAB_KEY_SET.has(t));
  }

  if (!hasModuleFlag) return [];
  if (Array.isArray(explicitTabs) && explicitTabs.length > 0) {
    return explicitTabs.filter((t): t is SalesTabPermissionKey => SALES_TAB_KEY_SET.has(t));
  }
  // Por seguridad, Liq_Colaborador es solo para Admin salvo habilitación explícita
  return ALL_SALES_TAB_KEYS.filter((k) => k !== 'liq_colaborador');
}

/**
 * Acceso al Módulo independiente de Venta (Carga Público Dragonfish, Empresas, No Venta, Cierres, Cta Cte y Tableros).
 * Habilitado inicialmente solo para Administrador Maestro o colaboradores autorizados.
 */
export function hasSalesAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    return getSalesAllowedTabs(userSession).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  return getSalesAllowedTabs(userSession).length > 0;
}

export interface PricingModuleTabDefinition {
  key: PricingTabPermissionKey;
  label: string;
  badge: string;
  description: string;
}

export const PRICING_TAB_DEFINITIONS: PricingModuleTabDefinition[] = [
  {
    key: 'listas',
    label: '1. Listas de Precios (Buscador Rápido y Consulta)',
    badge: 'Consulta',
    description: 'Buscador rápido de precios y consulta por rubro sin acceso a costos ni edición (la edición vive en Panel de Control)',
  },
  {
    key: 'cotizador',
    label: '2. Cotizador & Presupuestos',
    badge: 'Vendedor',
    description: 'Armar presupuestos con escala por cantidad, talles, bordado, PDF y envío a Gestión',
  },
];

export const ALL_PRICING_TAB_KEYS: PricingTabPermissionKey[] = PRICING_TAB_DEFINITIONS.map((t) => t.key);
export const PRICING_SELLER_DEFAULT_TABS: PricingTabPermissionKey[] = ['listas', 'cotizador'];
export const PRICING_TAB_KEY_SET = new Set<string>(ALL_PRICING_TAB_KEYS);

export function resolveEmployeePricingTabs(
  target: Pick<EmployeeAccount, 'allowedTabs' | 'pricingTabsConfigured' | 'pricingTabs'> & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): PricingTabPermissionKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_PRICING_TAB_KEYS];
  }
  const hasFlag = Boolean((target.allowedTabs || []).includes('pricing'));
  if (target.pricingTabsConfigured || isAdmin) {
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
}

export function getPricingAllowedTabs(userSession: UserSession | null | undefined): PricingTabPermissionKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_PRICING_TAB_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_PRICING_TAB_KEYS];
    return resolveEmployeePricingTabs(
      {
        allowedTabs: record.allowedTabs || [],
        pricingTabsConfigured: record.pricingTabsConfigured,
        pricingTabs: record.pricingTabs,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const rawAllowed = emp?.allowedTabs || userSession.allowedTabs || [];
  const hasModuleFlag = Array.isArray(rawAllowed) && rawAllowed.includes('pricing');
  const isConfigured = Boolean(emp?.pricingTabsConfigured || userSession.pricingTabsConfigured);
  const explicitTabs = emp?.pricingTabs || userSession.pricingTabs;

  if (isConfigured) {
    if (!Array.isArray(explicitTabs) || explicitTabs.length === 0) return [];
    return explicitTabs.filter((t): t is PricingTabPermissionKey => PRICING_TAB_KEY_SET.has(t));
  }

  if (!hasModuleFlag) return [];
  if (Array.isArray(explicitTabs) && explicitTabs.length > 0) {
    return explicitTabs.filter((t): t is PricingTabPermissionKey => PRICING_TAB_KEY_SET.has(t));
  }
  return [...PRICING_SELLER_DEFAULT_TABS];
}

export function hasPricingAccess(userSession: UserSession | null | undefined): boolean {
  if (!userSession) return false;
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return true;
    return getPricingAllowedTabs(userSession).length > 0;
  }
  if (userSession.role !== 'employee') return false;
  return getPricingAllowedTabs(userSession).length > 0;
}

/**
 * Determina si el usuario actual puede controlar y aprobar cotizaciones
 * antes de que puedan enviarse a clientes o a Gestión / CRM.
 * Habilitado exclusivamente para Administradores y Encargados (General o de Local).
 */
export function canApprovePriceQuotes(
  userSession: UserSession | null | undefined,
  activePcOperator?: string,
  employees?: EmployeeAccount[]
): boolean {
  if (!userSession) return false;
  const cleanEmail = String(userSession.email || '').toLowerCase().trim();
  if (userSession.role === 'admin' || cleanEmail === 'joaquinnievass20@gmail.com') {
    return true;
  }
  if (userSession.role !== 'employee') return false;

  const staffList: EmployeeAccount[] = Array.isArray(employees) && employees.length > 0
    ? employees
    : (() => {
        try {
          const raw = localStorage.getItem('pampero_employees');
          const parsed = raw ? JSON.parse(raw) : [];
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })();

  const emp =
    staffList.find(
      (e) =>
        (userSession.id && e.id === userSession.id) ||
        (cleanEmail && String(e.email || '').toLowerCase().trim() === cleanEmail)
    ) || resolveEmployeeRecord(userSession);

  // En cuentas compartidas de sucursal, valida el rol del colaborador actualmente desbloqueado
  if (emp?.isBranchAccount || userSession.isBranchAccount) {
    const cleanActive = String(activePcOperator || '').trim().toLowerCase();
    if (!cleanActive) return false;
    if (cleanActive.includes('joaquin') || cleanActive.includes('administrador')) return true;
    const matchedOp = staffList.find((e) => {
      const n1 = String(e.name || '').trim().toLowerCase();
      const n2 = String(e.sellerName || '').trim().toLowerCase();
      return (n1 && n1 === cleanActive) || (n2 && n2 === cleanActive);
    });
    if (!matchedOp) return false;
    return (
      matchedOp.sellerRole === 'admin' ||
      matchedOp.sellerRole === 'encargado' ||
      matchedOp.sellerRole === 'local'
    );
  }

  const sellerRole = emp?.sellerRole || userSession.sellerRole;
  return sellerRole === 'admin' || sellerRole === 'encargado' || sellerRole === 'local';
}

export interface DashboardSectionDefinition {
  key: DashboardHubSectionKey;
  label: string;
  badge: string;
  description: string;
}

export const DASHBOARD_SECTION_DEFINITIONS: DashboardSectionDefinition[] = [
  {
    key: 'resumen',
    label: 'Resumen General',
    badge: 'Gerencial',
    description: 'KPIs globales combinados de ventas, liquidez, gestión y equipo',
  },
  {
    key: 'ventas',
    label: 'Tablero Ventas',
    badge: 'Comercial',
    description: 'Facturación, tickets, rankings por local/vendedor y No Ventas',
  },
  {
    key: 'cotizaciones',
    label: 'Tablero Cotizaciones',
    badge: 'Presupuestos',
    description: 'Volumen cotizado, tasa de cierre y seguimiento de presupuestos',
  },
  {
    key: 'costos',
    label: 'Costos & Márgenes',
    badge: 'Finanzas',
    description: 'Rentabilidad neta, costos fijos/variables, cheques y liquidez',
  },
  {
    key: 'crm',
    label: 'Tablero Gestión (CRM)',
    badge: 'Operativo',
    description: 'Avance de visitas, empresas, pedidos y cumplimiento de tareas',
  },
  {
    key: 'rrhh',
    label: 'Tablero RRHH',
    badge: 'Personal',
    description: 'Presentismo, horas trabajadas, llegadas tarde y vacaciones',
  },
  {
    key: 'catalogo',
    label: 'Analíticas Web / Catálogo',
    badge: 'Web',
    description: 'Búsquedas de productos, clics y rendimiento del catálogo digital',
  },
];

export const ALL_DASHBOARD_SECTION_KEYS: DashboardHubSectionKey[] =
  DASHBOARD_SECTION_DEFINITIONS.map((d) => d.key);
export const DASHBOARD_SECTION_KEY_SET = new Set<string>(ALL_DASHBOARD_SECTION_KEYS);

export function resolveEmployeeDashboardSections(
  target: Pick<
    EmployeeAccount,
    'allowedTabs' | 'dashboardsConfigured' | 'dashboardSections' | 'salesTabs' | 'salesTabsConfigured'
  > & {
    customPermissionsConfigured?: boolean;
  },
  isAdmin = false
): DashboardHubSectionKey[] {
  if (isAdmin && !target.customPermissionsConfigured) {
    return [...ALL_DASHBOARD_SECTION_KEYS];
  }
  if (target.dashboardsConfigured || isAdmin) {
    return (target.dashboardSections || []).filter((s): s is DashboardHubSectionKey =>
      DASHBOARD_SECTION_KEY_SET.has(s)
    );
  }
  const tabs = target.allowedTabs || [];
  if (Array.isArray(target.dashboardSections) && target.dashboardSections.length > 0) {
    return target.dashboardSections.filter((s): s is DashboardHubSectionKey =>
      DASHBOARD_SECTION_KEY_SET.has(s)
    );
  }
  if (tabs.includes('dashboards')) {
    return ['resumen', 'ventas', 'cotizaciones'];
  }
  const salesTabs = resolveEmployeeSalesTabs(target);
  if (salesTabs.includes('tableros')) {
    return ['resumen', 'ventas'];
  }
  return [];
}

export function getDashboardsAllowedSections(
  userSession: UserSession | null | undefined
): DashboardHubSectionKey[] {
  if (!userSession) return [];
  if (userSession.role === 'admin') {
    if (isMasterAdminUserSession(userSession)) return [...ALL_DASHBOARD_SECTION_KEYS];
    const { record } = getEffectiveAccountForSession(userSession);
    if (!record.customPermissionsConfigured) return [...ALL_DASHBOARD_SECTION_KEYS];
    return resolveEmployeeDashboardSections(
      {
        allowedTabs: record.allowedTabs || [],
        dashboardsConfigured: record.dashboardsConfigured,
        dashboardSections: record.dashboardSections,
        salesTabs: record.salesTabs,
        salesTabsConfigured: record.salesTabsConfigured,
        customPermissionsConfigured: record.customPermissionsConfigured,
      },
      true
    );
  }
  if (userSession.role !== 'employee') return [];

  const emp = resolveEmployeeRecord(userSession);
  const isConfigured = Boolean(emp?.dashboardsConfigured || userSession.dashboardsConfigured);
  const explicitSections = emp?.dashboardSections || userSession.dashboardSections;

  if (isConfigured) {
    if (!Array.isArray(explicitSections) || explicitSections.length === 0) return [];
    return explicitSections.filter((s): s is DashboardHubSectionKey =>
      DASHBOARD_SECTION_KEY_SET.has(s)
    );
  }

  if (Array.isArray(explicitSections) && explicitSections.length > 0) {
    return explicitSections.filter((s): s is DashboardHubSectionKey =>
      DASHBOARD_SECTION_KEY_SET.has(s)
    );
  }

  const rawAllowed = emp?.allowedTabs || userSession.allowedTabs || [];
  if (Array.isArray(rawAllowed) && rawAllowed.includes('dashboards')) {
    return ['resumen', 'ventas', 'cotizaciones'];
  }

  // Solo si tiene explícitamente habilitada la pestaña "Tableros Data Studio" en Módulo Venta
  const salesTabs = getSalesAllowedTabs(userSession);
  if (salesTabs.includes('tableros')) {
    return ['resumen', 'ventas'];
  }

  return [];
}

export function hasDashboardsAccess(userSession: UserSession | null | undefined): boolean {
  return getDashboardsAllowedSections(userSession).length > 0;
}


