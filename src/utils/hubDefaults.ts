export interface HubCardVisualDefaults {
  id:
    | 'accounting'
    | 'admin'
    | 'catalog'
    | 'chat'
    | 'contacts'
    | 'costs'
    | 'crm'
    | 'dashboards'
    | 'finance'
    | 'pricing'
    | 'rrhh'
    | 'sales';
  label: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultBtnText: string;
  defaultBtnBg: string;
  defaultBtnTextColor: string;
  defaultArrowColor: string;
  defaultCardBg: string;
  defaultCardBorder: string;
  defaultIconBg: string;
  defaultIconColor: string;
  defaultIconBorder: string;
}

export const HUB_CARD_DEFINITIONS: HubCardVisualDefaults[] = [
  {
    id: 'dashboards',
    label: 'Centro de Tableros',
    defaultTitle: 'Centro de Tableros',
    defaultDescription:
      'Todos los dashboards reunidos en un solo lugar: Resumen General, Ventas, Costos & Márgenes, Gestión y Analíticas Web con accesos directos.',
    defaultBtnText: 'Ver Tableros',
    defaultBtnBg: '#18231C',
    defaultBtnTextColor: '#FDB813',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FFFBEB',
    defaultIconColor: '#18231C',
    defaultIconBorder: '#FCD34D',
  },
  {
    id: 'crm',
    label: 'Gestión',
    defaultTitle: 'Gestión',
    defaultDescription:
      'Tablero Kanban con cotizaciones entrantes, pedidos en curso, visitas a empresas y seguimiento comercial.',
    defaultBtnText: 'Ir a Gestión',
    defaultBtnBg: '#B9522F',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FFFFFF',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FFFBEB',
    defaultIconColor: '#B9522F',
    defaultIconBorder: '#FDE68A',
  },
  {
    id: 'rrhh',
    label: 'RRHH',
    defaultTitle: 'RRHH',
    defaultDescription:
      'Legajos de personal, fichaje de llegada con horario y GPS exacto por local, horarios y vacaciones.',
    defaultBtnText: 'Ir a RRHH',
    defaultBtnBg: '#047857',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FFFFFF',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#ECFDF5',
    defaultIconColor: '#065F46',
    defaultIconBorder: '#A7F3D0',
  },
  {
    id: 'costs',
    label: 'Costos',
    defaultTitle: 'Costos',
    defaultDescription:
      'Facturas de compra, fletes prorrateados a productos, parámetros de proveedores, carga masiva Excel, gastos y márgenes reales.',
    defaultBtnText: 'Ir a Costos',
    defaultBtnBg: '#18231C',
    defaultBtnTextColor: '#F5F2EC',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FAF8F5',
    defaultIconColor: '#18231C',
    defaultIconBorder: '#DCD4C9',
  },
  {
    id: 'finance',
    label: 'Finanzas',
    defaultTitle: 'Finanzas',
    defaultDescription:
      'Cuentas corrientes de proveedores y clientes, cupones de tarjetas bancarias y Mercado Pago, costos de cobro, caja chica y cheques.',
    defaultBtnText: 'Ir a Finanzas',
    defaultBtnBg: '#0F4C5C',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#F0F9FF',
    defaultIconColor: '#0F4C5C',
    defaultIconBorder: '#BAE6FD',
  },
  {
    id: 'accounting',
    label: 'Contabilidad',
    defaultTitle: 'Contabilidad',
    defaultDescription:
      'Módulo contable independiente: libro unificado automático de movimientos, conciliación gradual, balance por cuenta y plan de cuentas.',
    defaultBtnText: 'Ir a Contabilidad',
    defaultBtnBg: '#4C1D95',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#F5F3FF',
    defaultIconColor: '#4C1D95',
    defaultIconBorder: '#DDD6FE',
  },
  {
    id: 'pricing',
    label: 'Precios & Cotizador',
    defaultTitle: 'Precios & Cotizaciones',
    defaultDescription:
      'Cotizador empresarial por escala y talles con PDF/Gestión y consulta protegida de listas de precios (edición en Panel de Control).',
    defaultBtnText: 'Ir a Precios & Cotizador',
    defaultBtnBg: '#B45309',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FEF3C7',
    defaultIconColor: '#B45309',
    defaultIconBorder: '#FCD34D',
  },
  {
    id: 'sales',
    label: 'Venta',
    defaultTitle: 'Venta',
    defaultDescription:
      'Carga diaria Dragonfish, facturación de empresas, registro de no venta, control de cierres, retiros y cuenta corriente.',
    defaultBtnText: 'Ir a Venta',
    defaultBtnBg: '#18231C',
    defaultBtnTextColor: '#FDB813',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FFFBEB',
    defaultIconColor: '#B9522F',
    defaultIconBorder: '#FCD34D',
  },
  {
    id: 'contacts',
    label: 'Contactos & Directorio',
    defaultTitle: 'Contactos',
    defaultDescription:
      'Base unificada con filtros dinámicos para colaboradores, clientes, proveedores y cuentas importantes (ARCA, ATM, bancos y servicios).',
    defaultBtnText: 'Ir a Contactos',
    defaultBtnBg: '#0F766E',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FFFFFF',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#F0FDFA',
    defaultIconColor: '#115E59',
    defaultIconBorder: '#99F6E4',
  },
  {
    id: 'chat',
    label: 'Chat Interno',
    defaultTitle: 'Chat Interno',
    defaultDescription:
      'Mensajería directa en tiempo real entre administradores, colaboradores de locales y clientes registrados.',
    defaultBtnText: 'Abrir Chat',
    defaultBtnBg: '#1D4ED8',
    defaultBtnTextColor: '#FFFFFF',
    defaultArrowColor: '#FFFFFF',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#EFF6FF',
    defaultIconColor: '#1D4ED8',
    defaultIconBorder: '#BFDBFE',
  },
  {
    id: 'admin',
    label: 'Panel de Control',
    defaultTitle: 'Panel de Control',
    defaultDescription:
      'Administración de catálogo, precios, promociones, operadores, locales y configuración integral.',
    defaultBtnText: 'Panel de Control',
    defaultBtnBg: '#18231C',
    defaultBtnTextColor: '#F5F2EC',
    defaultArrowColor: '#FDB813',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#F5F5F5',
    defaultIconColor: '#18231C',
    defaultIconBorder: '#D4D4D4',
  },
  {
    id: 'catalog',
    label: 'Catálogo Público',
    defaultTitle: 'Catálogo Público',
    defaultDescription:
      'Acceso directo a la tienda y catálogo de productos para consultar prendas, precios y visualización desde la vista del cliente.',
    defaultBtnText: 'Ver Catálogo',
    defaultBtnBg: '#FDB813',
    defaultBtnTextColor: '#18231C',
    defaultArrowColor: '#18231C',
    defaultCardBg: '#FFFFFF',
    defaultCardBorder: '#DCD4C9',
    defaultIconBg: '#FFFBEB',
    defaultIconColor: '#FDB813',
    defaultIconBorder: '#FCD34D',
  },
];

export const HUB_CARD_DEFAULTS_MAP: Record<string, HubCardVisualDefaults> =
  HUB_CARD_DEFINITIONS.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<string, HubCardVisualDefaults>);

export const DEFAULT_HUB_ORDER: string[] = [
  'dashboards',
  'accounting',
  'admin',
  'catalog',
  'chat',
  'contacts',
  'costs',
  'crm',
  'finance',
  'pricing',
  'rrhh',
  'sales',
];
