export type HelpModuleKey =
  | 'hub'
  | 'sales'
  | 'crm'
  | 'costs'
  | 'finance'
  | 'accounting'
  | 'pricing'
  | 'rrhh'
  | 'dashboards'
  | 'contacts'
  | 'chat'
  | 'admin';

export type HelpTargetRole = 'all' | 'admin';

export interface HelpNavigationTarget {
  module: HelpModuleKey;
  subTab?: string;
}

export interface HelpNavPermissions {
  canSeeSales: boolean;
  canSeeCRM: boolean;
  canSeeCosts: boolean;
  canSeeFinance?: boolean;
  canSeeAccounting?: boolean;
  canSeePricing: boolean;
  canSeeRRHH: boolean;
  canSeeDashboards: boolean;
  canSeeContacts: boolean;
  canSeeAdmin: boolean;
  canSeeChat: boolean;
}

export interface HelpFlowStep {
  stepNumber: number;
  title: string;
  detail: string;
  role?: HelpTargetRole;
}

export interface HelpButtonDoc {
  id: string;
  buttonLabel: string;
  badge: string;
  description: string;
  result?: string;
  role?: HelpTargetRole;
}

export interface HelpConnectionDoc {
  id: string;
  direction: 'in' | 'out';
  targetModuleLabel: string;
  targetSubLabel?: string;
  reason: string;
  navigateTo: HelpNavigationTarget;
  role?: HelpTargetRole;
}

export interface HelpSpotlightStep {
  id: string;
  title: string;
  description: string;
  selectors: string[];
  placement?: 'bottom' | 'top' | 'left' | 'right';
  role?: HelpTargetRole;
}

export interface HelpGuideEntry {
  id: string;
  module: HelpModuleKey;
  subTab?: string;
  moduleLabel: string;
  screenTitle: string;
  subtitle: string;
  summary: string;
  flowSteps: HelpFlowStep[];
  buttons: HelpButtonDoc[];
  tips: string[];
  connections: HelpConnectionDoc[];
  spotlightSteps: HelpSpotlightStep[];
}

export const MODULE_HELP_LABELS: Record<HelpModuleKey, string> = {
  hub: 'Hub Principal',
  sales: 'Módulo Venta',
  crm: 'Gestión / CRM',
  costs: 'Costos',
  finance: 'Finanzas',
  accounting: 'Contabilidad',
  pricing: 'Precios & Cotizador',
  rrhh: 'Recursos Humanos',
  dashboards: 'Centro de Tableros',
  contacts: 'Contactos',
  chat: 'Chat Interno',
  admin: 'Panel de Control',
};

const SHARED_SIDEBAR_SPOTLIGHT_STEPS: HelpSpotlightStep[] = [
  {
    id: 'shared-sidebar',
    title: 'Menú lateral de pestañas',
    description:
      'Desde acá cambiás entre las distintas secciones del módulo. Podés ocultarlo con la X de arriba a la derecha para ganar ancho en tablas.',
    selectors: ['[data-help-anchor="module-sidebar"]', 'aside'],
    placement: 'right',
  },
  {
    id: 'shared-quick-task',
    title: 'Botón + Tarea Rápida',
    description:
      'Te permite cargar una tarea o recordatorio urgente en Gestión sin salir de la pantalla donde estás trabajando. Podés asignártela a vos o a cualquier colaborador.',
    selectors: ['[data-help-anchor="sidebar-quick-task"]'],
    placement: 'right',
  },
  {
    id: 'shared-header-access',
    title: 'Accesos rápidos y Volver al Hub',
    description:
      'Desde este rincón superior saltás directo a módulos conectados, abrís alertas o volvés al Hub Principal.',
    selectors: ['[data-help-anchor="header-actions"]'],
    placement: 'bottom',
  },
];

export const CONTEXTUAL_HELP_GUIDES: HelpGuideEntry[] = [
  // =========================================================================
  // 1. HUB PRINCIPAL
  // =========================================================================
  {
    id: 'hub:main',
    module: 'hub',
    moduleLabel: 'Hub Principal',
    screenTitle: 'Menú Interno de Trabajo',
    subtitle: 'Centro de acceso a todos los módulos operativos de Pampero Gran Mendoza',
    summary:
      'Es la pantalla de inicio del sistema interno. Desde acá ingresás a cada área habilitada para tu perfil, revisás alertas pendientes, abrís el chat del equipo y cambiás de operador en las PCs de mostrador.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Revisá la campana de Alertas',
        detail:
          'Arriba a la derecha verás avisos de tareas asignadas, entregas de retiros por confirmar y pedidos corporativos pendientes.',
      },
      {
        stepNumber: 2,
        title: 'Elegí el módulo de trabajo',
        detail:
          'Tocá cualquiera de las tarjetas principales (Ventas, Costos, Gestión, Precios, RRHH, Tableros, Contactos o Panel de Control).',
      },
      {
        stepNumber: 3,
        title: 'Usá el Chat Interno o el menú de tu perfil',
        detail:
          'Desde la barra superior podés escribirle al equipo en tiempo real, ver novedades del sistema o cambiar de colaborador activo.',
      },
    ],
    buttons: [
      {
        id: 'hub-alerts',
        buttonLabel: 'Alertas',
        badge: 'Notificaciones',
        description:
          'Reúne pendientes clave: sobres de retiro a confirmar, presupuestos por aprobar, tareas vencidas y resúmenes de cierre.',
        result: 'Al tocar una alerta te lleva directo al módulo correspondiente.',
      },
      {
        id: 'hub-chat',
        buttonLabel: 'Chat',
        badge: 'Comunicación',
        description: 'Abre la ventana de mensajería interna en tiempo real sin salir del Hub.',
        result: 'Muestra conversaciones activas y directorio de administradores y colaboradores.',
      },
      {
        id: 'hub-edit',
        buttonLabel: 'Editar',
        badge: 'Solo Administración',
        description:
          'Activa el Editor Visual en Vivo para cambiar colores, textos, orden de tarjetas y visibilidad de bloques.',
        result: 'Los cambios se guardan en la nube para todo el equipo.',
        role: 'admin',
      },
      {
        id: 'hub-profile',
        buttonLabel: 'Menú de Usuario (arriba a la derecha)',
        badge: 'Cuenta y seguridad',
        description:
          'Permite ver qué operador está activo, consultar Novedades, gestionar 2FA y cerrar sesión.',
      },
    ],
    tips: [
      'Cada tarjeta que ves depende de los permisos de tu usuario: si necesitás acceso a otro módulo, Administración lo habilita desde Panel de Control → Usuarios y Permisos.',
      'En cualquier pantalla del sistema podés tocar el signo ? arriba a la derecha para ver la guía exacta de ese lugar.',
    ],
    connections: [
      {
        id: 'hub-to-sales',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: 'Cierres, Cta. Cte. y Base General',
        reason: 'Carga diaria de salón con Dragonfish, ventas empresas, cobranzas y bases históricas.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'hub-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: 'Caja Chica, Gastos y Rentabilidad',
        reason: 'Control de gastos fijos/variables, cheques, vencimientos y confirmación de retiros.',
        navigateTo: { module: 'costs', subTab: 'costs' },
      },
      {
        id: 'hub-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos Empresas y Tareas',
        reason: 'Seguimiento comercial de empresas, visitas, calendario y tablero de tareas.',
        navigateTo: { module: 'crm', subTab: 'overview' },
      },
      {
        id: 'hub-to-admin',
        direction: 'out',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Configuración general',
        reason: 'Catálogo, sucursales, Fondo Fijo de caja chica, usuarios y permisos.',
        navigateTo: { module: 'admin', subTab: 'cost_categories' },
        role: 'admin',
      },
    ],
    spotlightSteps: [
      {
        id: 'hub-spot-header',
        title: 'Barra superior del Hub',
        description:
          'Acá tenés las Alertas, el Chat Interno, el modo Edición (Admin), este botón de ayuda ? y tu perfil de operador.',
        selectors: ['[data-help-anchor="hub-header-actions"]', 'header'],
        placement: 'bottom',
      },
      {
        id: 'hub-spot-grid',
        title: 'Tarjetas de módulos operativos',
        description:
          'Cada tarjeta te lleva a un área distinta de Pampero Gran Mendoza. Solo aparecen las que tenés habilitadas.',
        selectors: ['[data-help-anchor="hub-modules-grid"]', 'main'],
        placement: 'top',
      },
    ],
  },

  // =========================================================================
  // 2. MÓDULO VENTA — 8 SUB-PESTAÑAS
  // =========================================================================
  {
    id: 'sales:carga_publico',
    module: 'sales',
    subTab: 'carga_publico',
    moduleLabel: 'Módulo Venta',
    screenTitle: '1. Carga Público',
    subtitle: 'Cierre diario de salón, escaneo Dragonfish y retiro automático por Fondo Fijo',
    summary:
      'Es la pantalla que usan los locales (Maipú, Ciudad, Luján) al cerrar la jornada. Al subir o pegar el reporte de Dragonfish, el sistema extrae cada factura con su vendedor, separa medios de pago y calcula automáticamente el retiro de efectivo dejando siempre el Fondo Fijo configurado en caja.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Pegá o subí el reporte de Dragonfish del día',
        detail:
          'El escáner detecta automáticamente cada comprobante, sus artículos, medio de pago y el vendedor que figura en la factura.',
      },
      {
        stepNumber: 2,
        title: 'Verificá el efectivo y el Retiro Automático',
        detail:
          'El sistema toma el efectivo en caja y descuenta el Fondo Fijo objetivo de tu sucursal: la diferencia queda calculada sola como monto a retirar.',
      },
      {
        stepNumber: 3,
        title: 'Tildá a quién le entregás el retiro',
        detail:
          'Seleccioná el administrador o encargado que recibe el efectivo para generar el comprobante de entrega y su aviso de confirmación.',
      },
      {
        stepNumber: 4,
        title: 'Confirmá y guardá el cierre',
        detail:
          'Al guardar, todas las facturas impactan automáticamente en Base General, Control Cierres, Cuenta Corriente (si hubo ventas fiadas) y Caja Chica.',
      },
    ],
    buttons: [
      {
        id: 'sales-cp-import',
        buttonLabel: 'Subir Excel / Pegar Dragonfish',
        badge: 'Acción principal',
        description:
          'Procesa el listado de Dragonfish y arma automáticamente las filas de venta con su vendedor asignado por comprobante.',
        result: 'Completa medios de pago, montos y detalle sin carga manual.',
      },
      {
        id: 'sales-cp-retiro',
        buttonLabel: 'Retiro Automático + Tilde de Entrega',
        badge: 'Control de efectivo',
        description:
          'Calcula el excedente por encima del Fondo Fijo del local y registra qué Admin o Encargado recibe el sobre.',
        result: 'Genera una alerta de confirmación en el Hub y actualiza Caja Chica en Costos.',
      },
      {
        id: 'sales-cp-save',
        buttonLabel: 'Guardar Cierre',
        badge: 'Cierre diario',
        description:
          'Guarda el lote del día en la nube e impacta en todos los reportes conectados.',
        result: 'Visible al instante en Base General, Control Cierres y Tableros.',
      },
      {
        id: 'sales-cp-quicktask',
        buttonLabel: '+ Tarea Rápida (barra lateral)',
        badge: 'Acceso global',
        description:
          'Si surge un faltante, cambio o reclamo durante el cierre, cargás la tarea directo en Gestión sin perder lo que estás haciendo.',
      },
    ],
    tips: [
      'Ya no hace falta tipear manualmente cuánta plata retirar: dejá en caja el Fondo Fijo que definió Administración y el sistema calcula el retiro exacto.',
      'No cargues dos veces el mismo cierre del mismo día: si ocurre por error, Administración puede detectarlo y limpiar la copia repetida desde Base General.',
    ],
    connections: [
      {
        id: 'cp-from-admin-floor',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Caja Chica & Costos (Fondo Fijo)',
        reason: 'Define cuánta plata fija debe quedar siempre en la caja de cada sucursal.',
        navigateTo: { module: 'admin', subTab: 'cost_categories' },
        role: 'admin',
      },
      {
        id: 'cp-to-base-general',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '6. Base General',
        reason: 'Cada factura escaneada con su vendedor y medio de pago se guarda automáticamente en la tabla maestra.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
      {
        id: 'cp-to-petty-cash',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '5. Caja Chica & Retiros',
        reason: 'Actualiza el saldo de efectivo del local y registra los retiros pendientes de confirmación.',
        navigateTo: { module: 'costs', subTab: 'petty_cash' },
      },
      {
        id: 'cp-to-cc',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '5. Cuenta Corriente',
        reason: 'Las ventas marcadas como Cuenta Corriente aparecen allí para cobrarlas y liquidarlas luego.',
        navigateTo: { module: 'sales', subTab: 'cuenta_corriente' },
      },
    ],
    spotlightSteps: [
      ...SHARED_SIDEBAR_SPOTLIGHT_STEPS,
      {
        id: 'cp-spot-main',
        title: 'Área de Carga de Cierre Diario',
        description:
          'Acá pegás o subís el reporte de Dragonfish, revisás el retiro automático según Fondo Fijo y tildás a quién entregás el efectivo.',
        selectors: ['[data-help-anchor="module-main"]'],
        placement: 'top',
      },
    ],
  },

  {
    id: 'sales:carga_empresas',
    module: 'sales',
    subTab: 'carga_empresas',
    moduleLabel: 'Módulo Venta',
    screenTitle: '2. Carga Empresas',
    subtitle: 'Registro de facturas corporativas B2B, CUIT y condición de cobro',
    summary:
      'Se utiliza para cargar ventas a empresas, organismos y cuentas corporativas (Facturas A/B, remitos, canjes). Permite indicar si se cobró en el acto o si queda pendiente en Cuenta Corriente.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Cargá los datos del cliente empresa',
        detail: 'Ingresá razón social, CUIT, comprobante, monto total y vendedor responsable.',
      },
      {
        stepNumber: 2,
        title: 'Elegí la condición de pago',
        detail:
          'Si ya está abonada elegís el medio (MP, Cheque, Efectivo, Débito, Canje). Si paga a plazo, marcá Cuenta Corriente.',
      },
      {
        stepNumber: 3,
        title: 'Guardá la venta',
        detail:
          'La factura se suma al instante en Base General y, si es a cobrar, queda abierta en Cuenta Corriente.',
      },
    ],
    buttons: [
      {
        id: 'sales-emp-save',
        buttonLabel: 'Guardar Venta Empresa',
        badge: 'Alta B2B',
        description: 'Registra el comprobante corporativo en la base de ventas.',
        result: 'Impacta en Base General, Cuenta Corriente (si corresponde) y Tableros.',
      },
    ],
    tips: [
      'Cargar el número de comprobante completo (ej. F A 0001-00000043) facilita cruzar los pagos cuando liquidás desde Cuenta Corriente.',
    ],
    connections: [
      {
        id: 'emp-from-crm',
        direction: 'in',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos Empresas',
        reason: 'Los pedidos corporativos cerrados en el Kanban se facturan y registran acá.',
        navigateTo: { module: 'crm', subTab: 'board' },
      },
      {
        id: 'emp-to-cc',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '5. Cuenta Corriente',
        reason: 'Las facturas con saldo pendiente se siguen y liquidan desde Cuenta Corriente.',
        navigateTo: { module: 'sales', subTab: 'cuenta_corriente' },
      },
      {
        id: 'emp-to-base',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '6. Base General',
        reason: 'Todas las facturas corporativas integran el libro maestro de ventas.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:carga_no_venta',
    module: 'sales',
    subTab: 'carga_no_venta',
    moduleLabel: 'Módulo Venta',
    screenTitle: '3. Carga No Venta',
    subtitle: 'Registro rápido de consultas que no se concretaron en salón',
    summary:
      'Permite anotar en segundos por qué un cliente se fue sin comprar (falta de talle, falta de stock, precio, modelo buscado). Esa información sirve para reponer mejor mercadería.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Seleccioná sucursal y motivo principal',
        detail: 'Indicá rápidamente si faltó talle, stock, color o precio.',
      },
      {
        stepNumber: 2,
        title: 'Detallá la prenda o consulta',
        detail: 'Anotá el artículo o talle que buscaba el cliente y guardá el registro.',
      },
    ],
    buttons: [
      {
        id: 'sales-nv-save',
        buttonLabel: 'Registrar No Venta',
        badge: 'Demanda perdida',
        description: 'Guarda el evento en la base histórica de no-ventas para análisis de compras.',
        result: 'Alimenta Base No Ventas y el gráfico de motivos en Tableros.',
      },
    ],
    tips: [
      'Cargar cada faltante de talle en el momento ayuda a decidir qué curva pedir en la próxima reposición.',
    ],
    connections: [
      {
        id: 'nv-to-base',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '7. Base No Ventas',
        reason: 'Acumula todo el historial filtrable por sucursal, prenda y motivo.',
        navigateTo: { module: 'sales', subTab: 'base_no_ventas' },
      },
      {
        id: 'nv-to-dash',
        direction: 'out',
        targetModuleLabel: 'Centro de Tableros',
        targetSubLabel: 'Tablero de Ventas',
        reason: 'Muestra los motivos más frecuentes de venta perdida.',
        navigateTo: { module: 'dashboards', subTab: 'ventas' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:control_cierres',
    module: 'sales',
    subTab: 'control_cierres',
    moduleLabel: 'Módulo Venta',
    screenTitle: '4. Control Cierres',
    subtitle: 'Calendario mensual de cierres por sucursal y planilla de retiros',
    summary:
      'Muestra de un vistazo qué días del mes ya tienen cierre cargado en Maipú, Ciudad y Luján, qué días faltan cargar y el detalle completo de retiros de efectivo entregados y confirmados.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí el mes y revisá la matriz por sucursal',
        detail: 'Cada casillero muestra si el día está cerrado, el total facturado y si hubo diferencias.',
      },
      {
        stepNumber: 2,
        title: 'Controlá la planilla de retiros',
        detail: 'Verificá quién retiró el efectivo, cuándo y si el administrador ya confirmó la recepción.',
      },
    ],
    buttons: [
      {
        id: 'sales-cc-month',
        buttonLabel: 'Selector de Mes / Sucursal',
        badge: 'Auditoría',
        description: 'Filtra el calendario diario para detectar rápidamente días faltantes.',
      },
      {
        id: 'sales-cc-withdrawals',
        buttonLabel: 'Planilla de Retiros',
        badge: 'Tesorería',
        description: 'Lista todos los sobres retirados con su estado de confirmación.',
        result: 'Sincronizado en vivo con Caja Chica & Retiros en Costos.',
      },
    ],
    tips: [
      'Si ves un día vacío cuando el local estuvo abierto, pedile al encargado que suba ese cierre desde 1. Carga Público.',
    ],
    connections: [
      {
        id: 'ctrl-from-cp',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público',
        reason: 'Cada cierre diario guardado aparece automáticamente en el calendario.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'ctrl-to-petty',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '5. Caja Chica & Retiros',
        reason: 'Los retiros registrados acá se confirman e impactan en la tesorería del local.',
        navigateTo: { module: 'costs', subTab: 'petty_cash' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:cuenta_corriente',
    module: 'sales',
    subTab: 'cuenta_corriente',
    moduleLabel: 'Módulo Venta',
    screenTitle: '5. Cuenta Corriente',
    subtitle: 'Cobranzas pendientes, historial de pagos y liquidación directa a Base General',
    summary:
      'Administra todas las ventas fiadas de Salón y Empresas. Cuando un cliente paga, registrás la fecha y el medio de pago real y usás Liquidar Cobros para que esa factura se actualice exacta en Base General y Costos.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Revisá la pestaña Activas',
        detail: 'Muestra todos los comprobantes con saldo pendiente de cobro filtrables por cliente, origen o fecha.',
      },
      {
        stepNumber: 2,
        title: 'Registrá el pago recibido',
        detail:
          'Indicá la fecha exacta de pago y el medio real (MP, Cheque, Efectivo, Débito, Canje o Anulada).',
      },
      {
        stepNumber: 3,
        title: 'Liquidá el cobro hacia Base General',
        detail:
          'Al confirmar Liquidar Cobros, el sistema reemplaza "Cuenta Corriente" en Base General por el medio y fecha de pago reales sin duplicar la factura.',
      },
      {
        stepNumber: 4,
        title: 'Consultá el Historial de Cobros',
        detail:
          'Todo comprobante saldado queda guardado con trazabilidad completa de cuándo y cómo se cobró.',
      },
    ],
    buttons: [
      {
        id: 'cc-activas',
        buttonLabel: 'Activas / Historial de Cobros',
        badge: 'Vistas',
        description: 'Alterna entre deudas pendientes de cobro y comprobantes ya cobrados.',
      },
      {
        id: 'cc-liquidar',
        buttonLabel: 'Liquidar Cobros',
        badge: 'Sincronización clave',
        description:
          'Aplica el medio de pago y fecha real sobre el comprobante correspondiente en Base General.',
        result: 'Corrige el medio de pago en Base General y refleja el ingreso real en Costos y Tableros.',
      },
      {
        id: 'cc-export',
        buttonLabel: 'Exportar / Importar Planilla',
        badge: 'Control',
        description: 'Permite bajar el detalle a Excel o conciliar cobranzas masivas.',
        role: 'admin',
      },
    ],
    tips: [
      'Siempre verificá la fecha de pago y el medio antes de liquidar para que coincida 100% con el ingreso bancario o de caja.',
      'Si una factura se anuló, elegí el medio ANULADA para que quede trazada sin sumar ingresos falsos.',
    ],
    connections: [
      {
        id: 'cc-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público / 2. Carga Empresas',
        reason: 'Las ventas emitidas en cuenta corriente ingresan automáticamente acá.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'cc-to-base',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '6. Base General',
        reason: 'Al liquidar un cobro, actualiza el medio y fecha de pago exactos de esa factura.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
      {
        id: 'cc-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '1. Costos y Ventas',
        reason: 'Los cobros liquidados actualizan los ingresos reales en los cruces financieros.',
        navigateTo: { module: 'costs', subTab: 'costs' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:base_general',
    module: 'sales',
    subTab: 'base_general',
    moduleLabel: 'Módulo Venta',
    screenTitle: '6. Base General',
    subtitle: 'Tabla maestra de 25 columnas, filtros tipo Excel y detector de duplicados',
    summary:
      'Es el libro maestro de todas las ventas de Pampero Gran Mendoza. Las sucursales pueden consultar, buscar, filtrar por columna y exportar en modo solo lectura; la edición, importación y limpieza quedan reservadas a Administración.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Filtrá por fecha, sucursal, vendedor o medio de pago',
        detail:
          'Usá la barra de búsqueda o los filtros desplegables en cada encabezado de columna para revisar comprobantes sin modificar datos.',
      },
      {
        stepNumber: 2,
        title: 'Exportá la vista filtrada a Excel',
        detail:
          'Usá "Exportar Excel" para descargar los registros visibles según tus filtros activos.',
      },
      {
        stepNumber: 3,
        title: 'Controlá copias repetidas o auditá contra Excel',
        detail:
          'El detector marca en amarillo la factura original y en rojo las copias idénticas cargadas dos veces, con selección automática en 1 clic.',
        role: 'admin',
      },
    ],
    buttons: [
      {
        id: 'bg-filters',
        buttonLabel: 'Filtros de Columna (tipo Excel)',
        badge: 'Consulta rápida',
        description:
          'Permite combinar múltiples filtros (sucursal, vendedor, cliente, comprobante, medio de pago) y ver totales en vivo.',
      },
      {
        id: 'bg-export',
        buttonLabel: 'Exportar Excel',
        badge: 'Solo lectura',
        description:
          'Descarga en formato Excel los registros actualmente filtrados sin alterar la base.',
      },
      {
        id: 'bg-dups',
        buttonLabel: 'Detectar Duplicados',
        badge: 'Solo Administración',
        description:
          'Identifica cierres o comprobantes cargados dos veces exactamente iguales, diferenciando original (amarillo) de copia extra (rojo).',
        result: 'Habilita el botón "Seleccionar solo copias repetidas" para limpiarlas en 1 clic sin borrar el original.',
        role: 'admin',
      },
      {
        id: 'bg-edit',
        buttonLabel: 'Edición directa de filas',
        badge: 'Solo Administración',
        description: 'Permite corregir un vendedor, medio de pago o monto puntual directo en la tabla.',
        role: 'admin',
      },
    ],
    tips: [
      'En cuentas de sucursal, la tabla abre en Modo Consulta (Solo Lectura): podés buscar, filtrar y exportar con tranquilidad sin riesgo de modificar ni borrar ventas.',
      'Cada fila muestra el vendedor que figuraba en la factura escaneada de Dragonfish, lo que alimenta automáticamente Liq. Colaborador.',
    ],
    connections: [
      {
        id: 'bg-from-all-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: 'Carga Público, Empresas y Cta. Cte.',
        reason: 'Recibe automáticamente todos los cierres, facturas B2B y cobros liquidados.',
        navigateTo: { module: 'sales', subTab: 'cuenta_corriente' },
      },
      {
        id: 'bg-to-liq',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '8. Liq. Colaborador',
        reason: 'Calcula las ventas por vendedor usando las facturas de esta tabla.',
        navigateTo: { module: 'sales', subTab: 'liq_colaborador' },
      },
      {
        id: 'bg-to-dash',
        direction: 'out',
        targetModuleLabel: 'Centro de Tableros',
        targetSubLabel: 'Tablero de Ventas',
        reason: 'Alimenta los gráficos mensuales, interanuales y participación por sucursal.',
        navigateTo: { module: 'dashboards', subTab: 'ventas' },
      },
      {
        id: 'bg-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '1. Costos y Ventas',
        reason: 'Cruza la facturación total con los gastos fijos y variables para calcular rentabilidad neta.',
        navigateTo: { module: 'costs', subTab: 'costs' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:base_no_ventas',
    module: 'sales',
    subTab: 'base_no_ventas',
    moduleLabel: 'Módulo Venta',
    screenTitle: '7. Base No Ventas',
    subtitle: 'Historial completo de consultas no concretadas para decisiones de compra',
    summary:
      'Reúne todas las no-ventas registradas por los locales para analizar qué talles o prendas faltan con mayor frecuencia y exportar reportes.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Filtrá por período, sucursal o motivo',
        detail: 'Detectá rápidamente qué artículos generan más ventas perdidas.',
      },
      {
        stepNumber: 2,
        title: 'Exportá el listado para compras',
        detail: 'Descargá la tabla filtrada para armar reposiciones de stock.',
      },
    ],
    buttons: [
      {
        id: 'bnv-export',
        buttonLabel: 'Exportar Excel',
        badge: 'Reporte',
        description: 'Descarga el detalle filtrado de consultas no concretadas.',
      },
    ],
    tips: [
      'Revisar esta base antes de hacer pedidos a fábrica evita volver a quedarte sin talles críticos.',
    ],
    connections: [
      {
        id: 'bnv-from-carga',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '3. Carga No Venta',
        reason: 'Recibe cada registro cargado desde los locales.',
        navigateTo: { module: 'sales', subTab: 'carga_no_venta' },
      },
      {
        id: 'bnv-to-dash',
        direction: 'out',
        targetModuleLabel: 'Centro de Tableros',
        targetSubLabel: 'Tablero de Ventas',
        reason: 'Resume los motivos principales en gráficos ejecutivos.',
        navigateTo: { module: 'dashboards', subTab: 'ventas' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'sales:liq_colaborador',
    module: 'sales',
    subTab: 'liq_colaborador',
    moduleLabel: 'Módulo Venta',
    screenTitle: '8. Liq. Colaborador',
    subtitle: 'Liquidación de ventas y comisiones individuales por vendedor',
    summary:
      'Calcula automáticamente el volumen de ventas y comisiones de cada colaborador según las facturas atribuidas a su nombre en Base General.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí el período y la sucursal',
        detail: 'El sistema agrupa automáticamente las facturas por vendedor.',
      },
      {
        stepNumber: 2,
        title: 'Revisá objetivos y porcentajes',
        detail: 'Verificá el total vendido, la escala alcanzada y la comisión resultante de cada persona.',
      },
    ],
    buttons: [
      {
        id: 'liq-profiles',
        buttonLabel: 'Configurar Perfil / Escalas',
        badge: 'Comisiones',
        description: 'Define metas y porcentajes de comisión por colaborador.',
        role: 'admin',
      },
    ],
    tips: [
      'Como cada factura ahora guarda automáticamente el vendedor que figuraba en Dragonfish, la liquidación sale directa sin repartos manuales.',
    ],
    connections: [
      {
        id: 'liq-from-bg',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '6. Base General',
        reason: 'Toma las ventas reales por vendedor directamente de la tabla maestra.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
      {
        id: 'liq-to-rrhh',
        direction: 'out',
        targetModuleLabel: 'Recursos Humanos',
        targetSubLabel: 'Liquidaciones',
        reason: 'Complementa el cálculo de haberes y bonos del equipo.',
        navigateTo: { module: 'rrhh' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 3. GESTIÓN / CRM
  // =========================================================================
  {
    id: 'crm:overview',
    module: 'crm',
    subTab: 'overview',
    moduleLabel: 'Gestión / CRM',
    screenTitle: 'Resumen de Gestión',
    subtitle: 'Pedidos corporativos, tablero de tareas, visitas, proveedores y calendario',
    summary:
      'Centraliza toda la operación comercial y operativa diaria: pedidos de empresas en formato Kanban, tareas del equipo (conectadas al botón global Tarea Rápida), seguimiento de visitas, pedidos a proveedores y calendario compartido.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Controlá el Resumen General',
        detail: 'Mirá tareas vencidas o urgentes, pedidos empresas activos y próximos eventos del calendario.',
      },
      {
        stepNumber: 2,
        title: 'Mové tarjetas en Pedidos Empresas o Tareas',
        detail:
          'Actualizá el estado de cada pedido (Presupuesto, Bordado/Estampado, Listo para entrega) o marcá avance de tareas.',
      },
      {
        stepNumber: 3,
        title: 'Cargá tareas desde cualquier lugar con Tarea Rápida',
        detail:
          'El botón amarillo de la barra lateral crea tareas que aterrizan directamente acá en Gestión → Tareas.',
      },
    ],
    buttons: [
      {
        id: 'crm-new-order',
        buttonLabel: '+ Nueva Empresa / Pedido',
        badge: 'Alta comercial',
        description: 'Crea una nueva tarjeta de pedido corporativo con cliente, prendas, bordado y fecha estimada.',
        result: 'Aparece en el tablero Kanban y genera historial de seguimiento.',
      },
      {
        id: 'crm-tabs',
        buttonLabel: 'Pestañas laterales (Empresas, Tareas, Visitas, Calendario, Proveedores)',
        badge: 'Navegación',
        description: 'Separa el seguimiento comercial de las tareas internas y vencimientos.',
      },
      {
        id: 'crm-notifs',
        buttonLabel: 'Campana de Notificaciones',
        badge: 'Avisos',
        description: 'Muestra menciones, nuevas tareas asignadas y cambios en pedidos.',
      },
    ],
    tips: [
      'En Tarea Rápida podés elegirte a vos mismo ("(Yo)") para dejarte recordatorios personales sin depender de terceros.',
      'El Calendario de Gestión también muestra vencimientos de facturas cargadas en Costos.',
    ],
    connections: [
      {
        id: 'crm-from-contacts',
        direction: 'in',
        targetModuleLabel: 'Contactos',
        targetSubLabel: 'Clientes y Proveedores',
        reason: 'Usa la agenda unificada de clientes empresas y contactos clave.',
        navigateTo: { module: 'contacts' },
      },
      {
        id: 'crm-from-costs',
        direction: 'in',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '3. Facturas y Vencimientos',
        reason: 'Los vencimientos de facturas de proveedores se reflejan en el Calendario.',
        navigateTo: { module: 'costs', subTab: 'invoices' },
      },
      {
        id: 'crm-to-sales',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '2. Carga Empresas',
        reason: 'Cuando se cierra y factura un pedido corporativo, se carga la venta en Empresas.',
        navigateTo: { module: 'sales', subTab: 'carga_empresas' },
      },
      {
        id: 'crm-to-pricing',
        direction: 'out',
        targetModuleLabel: 'Precios & Cotizador',
        targetSubLabel: 'Cotizador Corporativo',
        reason: 'Permite armar presupuestos formales con descuentos por volumen.',
        navigateTo: { module: 'pricing' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'crm:tasks',
    module: 'crm',
    subTab: 'tasks',
    moduleLabel: 'Gestión / CRM',
    screenTitle: 'Tablero de Tareas',
    subtitle: 'Organización de pendientes por sucursal, responsable, prioridad y fecha límite',
    summary:
      'Acá se concentran todas las tareas operativas creadas en Gestión o desde el botón global "+ Tarea Rápida" presente en la barra lateral de todos los módulos.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Filtrá por tus tareas o por sucursal',
        detail: 'Enfocate rápido en lo urgente o lo que vence hoy.',
      },
      {
        stepNumber: 2,
        title: 'Actualizá progreso y comentarios',
        detail: 'Abrí la tarjeta para dejar notas, subir fotos de respaldo o marcar avance.',
      },
      {
        stepNumber: 3,
        title: 'Mové la tarjeta a Completadas al terminar',
        detail: 'Queda registro automático de quién la resolvió y cuándo.',
      },
    ],
    buttons: [
      {
        id: 'crm-task-new',
        buttonLabel: '+ Nueva Tarea / + Tarea Rápida',
        badge: 'Creación',
        description: 'Permite usar plantillas preestablecidas, asignar uno o varios responsables y elegir prioridad.',
      },
      {
        id: 'crm-task-tags',
        buttonLabel: 'Filtros de Etiquetas y Prioridad',
        badge: 'Orden',
        description: 'Separa Stock, Control de pedidos, Salón, Logística y Administración.',
      },
    ],
    tips: [
      'Usá las plantillas preestablecidas para tareas repetitivas semanales (control de stock, vidriera, seguimiento de bordados).',
    ],
    connections: [
      {
        id: 'tasks-to-chat',
        direction: 'out',
        targetModuleLabel: 'Chat Interno',
        targetSubLabel: 'Avisos de equipo',
        reason: 'Podés coordinar detalles de una tarea en vivo por el chat interno.',
        navigateTo: { module: 'chat' },
      },
      {
        id: 'tasks-from-admin',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Configuración de Kanban y Plantillas',
        reason: 'Define las etiquetas, columnas y plantillas disponibles para todo el equipo.',
        navigateTo: { module: 'admin', subTab: 'kanban_config' },
        role: 'admin',
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 4. COSTOS & FINANZAS
  // =========================================================================
  {
    id: 'costs:costs',
    module: 'costs',
    subTab: 'costs',
    moduleLabel: 'Costos & Finanzas',
    screenTitle: '1. Costos y Ventas',
    subtitle: 'Cruce en vivo de ingresos de ventas contra gastos fijos y variables',
    summary:
      'Muestra la salud financiera real de Pampero Gran Mendoza cruzando automáticamente las ventas de Base General contra todos los gastos fijos y variables cargados por sucursal.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí el mes y la sucursal arriba',
        detail: 'Los KPIs de Ingresos, Costos Totales, Rentabilidad Neta y Punto de Equilibrio se recalculan solos.',
      },
      {
        stepNumber: 2,
        title: 'Registrá un nuevo costo o gasto',
        detail: 'Indicá fecha, local, tipo (Fijo/Variable), categoría, naturaleza (Indirecto/Directo), monto y detalle.',
      },
      {
        stepNumber: 3,
        title: 'Auditá el listado inferior',
        detail: 'Buscá, editá o eliminá gastos cargados con total trazabilidad.',
      },
    ],
    buttons: [
      {
        id: 'costs-load-sales',
        buttonLabel: '$ Cargar Ventas',
        badge: 'Acceso directo',
        description: 'Salta directo al Módulo Venta si falta cargar algún cierre antes de analizar rentabilidad.',
        result: 'Abre Módulo Venta sin pasar por el Hub.',
      },
      {
        id: 'costs-save-expense',
        buttonLabel: '+ Guardar Gasto en Firestore',
        badge: 'Registro',
        description: 'Impacta el costo al instante en los totales y en el Dashboard de Costos.',
      },
      {
        id: 'costs-nature',
        buttonLabel: 'Indirecto (Estructura) / Directo (A Productos)',
        badge: 'Costeo',
        description: 'Define si el gasto es estructura general (ej. alquiler) o costo directo asociado a mercadería.',
      },
    ],
    tips: [
      'Las categorías de gastos fijos y variables se personalizan desde Panel de Control → Caja Chica & Costos.',
    ],
    connections: [
      {
        id: 'costs-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '6. Base General',
        reason: 'Trae automáticamente los ingresos totales por período y sucursal.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
      {
        id: 'costs-from-admin',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Caja Chica & Costos',
        reason: 'Configura las categorías de gastos y el Fondo Fijo de caja de cada local.',
        navigateTo: { module: 'admin', subTab: 'cost_categories' },
        role: 'admin',
      },
      {
        id: 'costs-to-petty',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '5. Caja Chica & Retiros',
        reason: 'Muestra el saldo físico de efectivo de cada local frente al Fondo Fijo configurado.',
        navigateTo: { module: 'costs', subTab: 'petty_cash' },
      },
      {
        id: 'costs-to-dash',
        direction: 'out',
        targetModuleLabel: 'Centro de Tableros',
        targetSubLabel: 'Tablero de Costos',
        reason: 'Visualiza evolución de liquidez, márgenes y punto de equilibrio.',
        navigateTo: { module: 'dashboards', subTab: 'costos' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'costs:petty_cash',
    module: 'costs',
    subTab: 'petty_cash',
    moduleLabel: 'Costos & Finanzas',
    screenTitle: '5. Caja Chica & Retiros',
    subtitle: 'Control de efectivo por sucursal, Fondo Fijo objetivo y confirmación de sobres',
    summary:
      'Muestra cuánta plata física tiene cada local (Maipú, Ciudad, Luján) comparada contra el Fondo Fijo configurado en Panel de Control, y permite a Administradores y Encargados confirmar los retiros recibidos.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Compará Saldo Actual vs. Fondo Fijo Objetivo',
        detail:
          'Cada tarjeta de sucursal muestra si el efectivo está justo en el fondo objetivo, con excedente a retirar o por debajo.',
      },
      {
        stepNumber: 2,
        title: 'Confirmá los retiros recibidos',
        detail:
          'Cuando el local te entrega un sobre en el cierre, tildalo como confirmado para cerrar el circuito.',
      },
      {
        stepNumber: 3,
        title: 'Registrá movimientos menores de caja chica',
        detail: 'Anotá gastos chicos de mostrador o reposiciones de cambio para que el saldo siempre dé exacto.',
      },
    ],
    buttons: [
      {
        id: 'petty-confirm',
        buttonLabel: 'Confirmar Retiro Recibido',
        badge: 'Tesorería',
        description: 'Valida que el administrador o encargado recibió físicamente el dinero retirado del local.',
        result: 'Actualiza el estado en Control Cierres y limpia la alerta pendiente.',
      },
      {
        id: 'petty-mov',
        buttonLabel: 'Registrar Movimiento de Caja Chica',
        badge: 'Operación',
        description: 'Suma reposiciones o descuenta gastos menores pagados en efectivo desde el local.',
      },
    ],
    tips: [
      'Si necesitás subir o bajar el Fondo Fijo que queda siempre en un local, cambialo desde Panel de Control → Caja Chica & Costos: el cálculo de Retiro Automático en Ventas se actualiza solo.',
    ],
    connections: [
      {
        id: 'petty-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público',
        reason: 'Recibe los retiros automáticos y entregas tildadas en cada cierre diario.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'petty-from-admin',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Caja Chica & Costos (Fondo Fijo)',
        reason: 'Define el monto fijo objetivo que siempre debe quedar en caja por sucursal.',
        navigateTo: { module: 'admin', subTab: 'cost_categories' },
        role: 'admin',
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  {
    id: 'costs:invoices',
    module: 'costs',
    subTab: 'invoices',
    moduleLabel: 'Costos & Finanzas',
    screenTitle: '3. Facturas y Vencimientos',
    subtitle: 'Control de facturas de proveedores, pagos parciales y agenda de vencimientos',
    summary:
      'Permite cargar facturas de compra y servicios con fecha de vencimiento para anticipar salidas de dinero y evitar recargos.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Cargá la factura del proveedor y su vencimiento',
        detail: 'Indicá proveedor, número de comprobante, monto y fecha límite de pago.',
      },
      {
        stepNumber: 2,
        title: 'Seguí las alertas de próximos vencimientos',
        detail: 'Las fechas aparecen también en el Calendario de Gestión y en la campana superior.',
      },
    ],
    buttons: [
      {
        id: 'inv-new',
        buttonLabel: 'Cargar Factura / Marcar Pagada',
        badge: 'Proveedores',
        description: 'Registra obligaciones y actualiza el estado cuando se cancelan.',
      },
      {
        id: 'inv-quick-supplier',
        buttonLabel: '+ Proveedor (en la casilla Proveedor)',
        badge: 'Guía rápida',
        description:
          'Permite cargar un proveedor nuevo directamente en Contactos con Razón Social, CUIT y rubro sin salir de la factura, detectando duplicados automáticamente.',
        result: 'Guarda el proveedor en Contactos y completa nombre y CUIT en la factura al instante.',
      },
    ],
    tips: [
      'Si el proveedor todavía no existe, tocá el botón + al lado de la casilla Proveedor para cargarlo en Contactos y usarlo enseguida sin duplicarlo.',
    ],
    connections: [
      {
        id: 'inv-from-contacts',
        direction: 'in',
        targetModuleLabel: 'Contactos',
        targetSubLabel: 'Proveedores',
        reason: 'Trae los datos de CUIT y cuentas de pago de proveedores.',
        navigateTo: { module: 'contacts' },
      },
      {
        id: 'inv-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Calendario',
        reason: 'Refleja las fechas de vencimiento para que no se pase ningún pago.',
        navigateTo: { module: 'crm', subTab: 'calendar' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 5. PRECIOS & COTIZADOR
  // =========================================================================
  {
    id: 'pricing:listas',
    module: 'pricing',
    subTab: 'listas',
    moduleLabel: 'Precios & Cotizador',
    screenTitle: 'Listas de Precios y Cotizador',
    subtitle: 'Consulta de precios oficiales, márgenes, IVA y presupuestos corporativos',
    summary:
      'Concentra la lista maestra de productos, costos de proveedores, recargos/descuentos por volumen y el armador de cotizaciones PDF para clientes empresas.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Buscá productos en Listas de Precios',
        detail: 'Filtrá por SKU, categoría o nombre para verificar precio público, mayorista o costo.',
      },
      {
        stepNumber: 2,
        title: 'Armá presupuestos en Cotizador',
        detail: 'Agregá prendas, cantidades y descuentos por volumen; si supera el límite, solicita aprobación.',
      },
      {
        stepNumber: 3,
        title: 'Aprobá o exportá la cotización',
        detail: 'Generá el detalle listo para enviar al cliente y pasarlo luego a Gestión como pedido.',
      },
    ],
    buttons: [
      {
        id: 'price-tabs',
        buttonLabel: 'Listas / Cotizador / Aprobaciones',
        badge: 'Navegación',
        description: 'Alterna entre consulta de precios, armado de presupuestos y bandeja de aprobaciones.',
      },
      {
        id: 'price-admin',
        buttonLabel: 'Editar en Panel de Control',
        badge: 'Solo Administración',
        description: 'Abre la edición masiva de precios y listas en el Panel de Control.',
        role: 'admin',
      },
    ],
    tips: [
      'Los presupuestos que superan el margen de descuento estándar notifican automáticamente al aprobador en el Hub.',
    ],
    connections: [
      {
        id: 'price-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos Empresas',
        reason: 'Una cotización aprobada se transforma en pedido corporativo.',
        navigateTo: { module: 'crm', subTab: 'board' },
      },
      {
        id: 'price-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '2. Rentabilidad & Márgenes',
        reason: 'Aporta costos unitarios y precios de lista para analizar márgenes.',
        navigateTo: { module: 'costs', subTab: 'margins' },
      },
      {
        id: 'price-from-admin',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'Precios y Catálogo',
        reason: 'Sincroniza actualizaciones masivas de precios y nuevos artículos.',
        navigateTo: { module: 'admin', subTab: 'prices' },
        role: 'admin',
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 6. RRHH
  // =========================================================================
  {
    id: 'rrhh:checkin',
    module: 'rrhh',
    subTab: 'checkin',
    moduleLabel: 'Recursos Humanos',
    screenTitle: 'Fichaje, Legajos, Horarios y Liquidaciones',
    subtitle: 'Control diario de ingresos/egresos, turnos por sucursal y documentación de personal',
    summary:
      'Permite a cada colaborador fichar su entrada y salida desde el local, consultar su legajo, ver horarios asignados y a Administración gestionar turnos y liquidaciones.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Registrá tu fichaje diario',
        detail: 'Marcá entrada y salida desde la pestaña de Fichaje en el horario de tu turno.',
      },
      {
        stepNumber: 2,
        title: 'Consultá tu Legajo y Horarios',
        detail: 'Revisá días asignados, licencias, vacaciones e historial de asistencia.',
      },
      {
        stepNumber: 3,
        title: 'Gestioná turnos y liquidaciones (Admin / Encargado)',
        detail: 'Organizá la grilla semanal de cada local y controlá liquidaciones mensuales.',
        role: 'admin',
      },
    ],
    buttons: [
      {
        id: 'rrhh-checkin-btn',
        buttonLabel: 'Registrar Entrada / Salida',
        badge: 'Asistencia',
        description: 'Graba fecha, hora y ubicación/sucursal del fichaje.',
      },
      {
        id: 'rrhh-admin-btn',
        buttonLabel: 'Configurar RRHH en Panel',
        badge: 'Solo Administración',
        description: 'Abre la configuración avanzada de legajos, sueldos y parámetros de fichaje.',
        role: 'admin',
      },
    ],
    tips: [
      'Mantener los nombres de colaboradores prolijos en RRHH asegura que coincidan automáticamente con las comisiones de Liq. Colaborador.',
    ],
    connections: [
      {
        id: 'rrhh-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '8. Liq. Colaborador',
        reason: 'Aporta el cálculo de ventas y comisiones individuales por vendedor.',
        navigateTo: { module: 'sales', subTab: 'liq_colaborador' },
      },
      {
        id: 'rrhh-from-admin',
        direction: 'in',
        targetModuleLabel: 'Panel de Control',
        targetSubLabel: 'RRHH y Usuarios',
        reason: 'Administra altas de personal, sucursales asignadas y permisos de acceso.',
        navigateTo: { module: 'admin', subTab: 'rrhh_admin' },
        role: 'admin',
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 7. CENTRO DE TABLEROS
  // =========================================================================
  {
    id: 'dashboards:resumen',
    module: 'dashboards',
    subTab: 'resumen',
    moduleLabel: 'Centro de Tableros',
    screenTitle: 'Tableros Ejecutivos Unificados',
    subtitle: 'KPIs gerenciales de Ventas, Costos, Gestión y Analíticas Web en vivo',
    summary:
      'Reúne todos los indicadores visuales del negocio en un solo lugar para tomar decisiones rápidas comparando meses, años y sucursales.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí el área en la barra lateral',
        detail: 'Cambiá entre Resumen General, Ventas, Costos & Márgenes, Gestión o Analíticas Web.',
      },
      {
        stepNumber: 2,
        title: 'Aplicá filtros de fecha y sucursal',
        detail: 'Compará el rendimiento de Maipú, Ciudad y Luján o analizá el consolidado completo.',
      },
      {
        stepNumber: 3,
        title: 'Saltá al detalle operativo con 1 clic',
        detail: 'Desde cada tablero podés ir directo al módulo origen si ves algún número que querés auditar.',
      },
    ],
    buttons: [
      {
        id: 'dash-sections',
        buttonLabel: 'Secciones del Menú Lateral',
        badge: 'Vistas KPI',
        description: 'Permite pasar de la foto global a gráficos específicos de cada área.',
      },
      {
        id: 'dash-shortcuts',
        buttonLabel: 'Accesos Directos a Módulos',
        badge: 'Auditoría',
        description: 'Te lleva sin vueltas a Base General, Facturas de Costos o Configuración de Ventas.',
      },
    ],
    tips: [
      'Todos los números de los tableros se calculan en vivo desde las bases reales: si corregís una factura o cargás un gasto, el gráfico se actualiza al instante.',
    ],
    connections: [
      {
        id: 'dash-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: 'Base General y No Ventas',
        reason: 'Alimenta facturación, ticket promedio, vendedores y demanda perdida.',
        navigateTo: { module: 'sales', subTab: 'base_general' },
      },
      {
        id: 'dash-from-costs',
        direction: 'in',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: 'Costos, Cheques y Caja Chica',
        reason: 'Alimenta liquidez, rentabilidad neta y estructura de gastos.',
        navigateTo: { module: 'costs', subTab: 'costs' },
      },
      {
        id: 'dash-from-crm',
        direction: 'in',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos y Tareas',
        reason: 'Alimenta métricas de conversión comercial y cumplimiento operativo.',
        navigateTo: { module: 'crm', subTab: 'overview' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 8. CONTACTOS
  // =========================================================================
  {
    id: 'contacts:main',
    module: 'contacts',
    moduleLabel: 'Contactos',
    screenTitle: 'Agenda Unificada de Contactos',
    subtitle: 'Clientes empresas, proveedores, colaboradores y cuentas importantes (ARCA, bancos, servicios)',
    summary:
      'Centraliza todos los teléfonos, correos, CUITs, CBU/alias y datos clave del negocio en una sola agenda sincronizada en tiempo real.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Filtrá por categoría o buscá por nombre / CUIT',
        detail: 'Encontrá al instante clientes, proveedores, bancos o servicios.',
      },
      {
        stepNumber: 2,
        title: 'Creá o actualizá una ficha',
        detail: 'Usá el botón de alta arriba a la derecha para agregar nuevos contactos accesibles para el equipo.',
      },
    ],
    buttons: [
      {
        id: 'contacts-new',
        buttonLabel: '+ Nuevo Contacto',
        badge: 'Alta',
        description: 'Crea una ficha con CUIT, teléfono, WhatsApp, email, datos bancarios y notas.',
      },
      {
        id: 'contacts-cats',
        buttonLabel: 'Filtros por Categoría',
        badge: 'Búsqueda',
        description: 'Separa Clientes, Proveedores, Colaboradores y Cuentas Importantes.',
      },
    ],
    tips: [
      'Cargar los datos fiscales y bancarios de un proveedor acá ahorra tiempo al pagar facturas en Costos.',
    ],
    connections: [
      {
        id: 'contacts-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos Empresas y Visitas',
        reason: 'Aporta los contactos corporativos para cotizaciones y seguimiento.',
        navigateTo: { module: 'crm', subTab: 'board' },
      },
      {
        id: 'contacts-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '3. Facturas y Vencimientos',
        reason: 'Facilita identificar proveedores y datos de transferencia al cargar facturas.',
        navigateTo: { module: 'costs', subTab: 'invoices' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // 9. CHAT INTERNO
  // =========================================================================
  {
    id: 'chat:main',
    module: 'chat',
    moduleLabel: 'Chat Interno',
    screenTitle: 'Mensajería en Tiempo Real',
    subtitle: 'Comunicación directa entre Administración, locales y clientes registrados',
    summary:
      'Permite chatear al instante con cualquier administrador, colaborador o cliente sin salir del sistema, manteniendo el historial guardado y avisos de mensajes sin leer.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí una conversación activa o tocá "Elegir Contacto"',
        detail: 'Podés filtrar el directorio por Administradores, Colaboradores o Clientes.',
      },
      {
        stepNumber: 2,
        title: 'Escribí y enviá mensajes en vivo',
        detail: 'Los mensajes se sincronizan en el acto y suman contador en la barra superior si el destinatario está en otro módulo.',
      },
    ],
    buttons: [
      {
        id: 'chat-tabs',
        buttonLabel: 'Conversaciones / Elegir Contacto',
        badge: 'Navegación',
        description: 'Alterna entre tus chats abiertos y la lista completa de personas disponibles para escribir.',
      },
      {
        id: 'chat-search',
        buttonLabel: 'Buscador y Filtros de Rol',
        badge: 'Búsqueda',
        description: 'Encuentra rápido a cualquier integrante del equipo o cliente empresa.',
      },
    ],
    tips: [
      'El chat está disponible desde el Hub Principal y desde Gestión para resolver dudas de stock, talles o retiros al instante.',
    ],
    connections: [
      {
        id: 'chat-to-hub',
        direction: 'in',
        targetModuleLabel: 'Hub Principal',
        targetSubLabel: 'Barra superior',
        reason: 'Muestra el globo rojo con la cantidad de mensajes sin leer.',
        navigateTo: { module: 'hub' },
      },
      {
        id: 'chat-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Pedidos Empresas y Tareas',
        reason: 'Ideal para coordinar entregas, bordados o resolver consultas de un pedido.',
        navigateTo: { module: 'crm', subTab: 'tasks' },
      },
    ],
    spotlightSteps: [
      {
        id: 'chat-spot-header',
        title: 'Encabezado del Chat Interno',
        description:
          'Muestra tus mensajes sin leer y te permite cerrar el chat o abrir esta ayuda rápida cuando lo necesites.',
        selectors: ['[data-help-anchor="chat-modal-header"]'],
        placement: 'bottom',
      },
      {
        id: 'chat-spot-pane',
        title: 'Conversaciones y Directorio',
        description:
          'Desde la columna izquierda alternás entre chats activos y el directorio de Administradores, Colaboradores y Clientes.',
        selectors: ['[data-help-anchor="chat-left-pane"]'],
        placement: 'right',
      },
    ],
  },

  // =========================================================================
  // 10. PANEL DE CONTROL (ADMIN)
  // =========================================================================
  {
    id: 'admin:main',
    module: 'admin',
    moduleLabel: 'Panel de Control',
    screenTitle: 'Administración General del Sistema',
    subtitle: 'Catálogo, Sucursales, Usuarios, Permisos, Fondo Fijo de Caja Chica y Reglas',
    summary:
      'Es el centro de configuración de todo Pampero Gran Mendoza. Desde acá se administra el catálogo público, precios, sucursales, permisos por usuario, categorías de costos, Fondo Fijo de caja chica y reglas de escaneo de Ventas.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Elegí la sección en la barra lateral',
        detail:
          'Las herramientas están agrupadas por Catálogo/Tienda, Operaciones (Ventas, Caja Chica, Kanban, RRHH) y Seguridad/Usuarios.',
      },
      {
        stepNumber: 2,
        title: 'Hacé los ajustes necesarios',
        detail:
          'Configurá por ejemplo el Fondo Fijo de cada local en Caja Chica & Costos o los permisos de un colaborador en Usuarios.',
      },
      {
        stepNumber: 3,
        title: 'Tocá Guardar arriba a la derecha',
        detail: 'Confirma y sincroniza los cambios en tiempo real para todas las sucursales.',
      },
    ],
    buttons: [
      {
        id: 'admin-save',
        buttonLabel: 'Guardar (verde arriba a la derecha)',
        badge: 'Confirmación',
        description: 'Guarda los cambios globales de configuración en Firestore.',
        result: 'Aparece el tilde verde "Guardado" cuando impactó en la nube.',
      },
      {
        id: 'admin-cost-cat',
        buttonLabel: 'Caja Chica & Costos',
        badge: 'Retiros Automáticos',
        description:
          'Permite fijar cuánta plata debe quedar siempre en la caja de Maipú, Ciudad y Luján, además de editar categorías de gastos.',
        result: 'Impacta directo en el cálculo de Retiro Automático de Ventas y en Costos → Caja Chica.',
      },
      {
        id: 'admin-users',
        buttonLabel: 'Usuarios y Permisos',
        badge: 'Accesos',
        description: 'Define qué módulos y sub-pestañas puede ver cada colaborador o encargado.',
      },
      {
        id: 'admin-sales-studio',
        buttonLabel: 'Venta, Tableros & Códigos',
        badge: 'Dragonfish',
        description: 'Administra reglas del escáner de comprobantes y plantillas del módulo de ventas.',
      },
    ],
    tips: [
      'Cualquier cambio en el Fondo Fijo por local se aplica automáticamente en el próximo cierre diario de Carga Público.',
      'Como Administrador, dentro de cualquier tutorial "?" también podés escribir una Nota Interna propia para dejar instrucciones fijas a tu equipo.',
    ],
    connections: [
      {
        id: 'admin-to-sales',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público',
        reason: 'Envía el Fondo Fijo por local y las reglas del escáner Dragonfish.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'admin-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '5. Caja Chica & Retiros',
        reason: 'Envía las categorías de gastos y los objetivos de caja por sucursal.',
        navigateTo: { module: 'costs', subTab: 'petty_cash' },
      },
      {
        id: 'admin-to-crm',
        direction: 'out',
        targetModuleLabel: 'Gestión / CRM',
        targetSubLabel: 'Tablero de Tareas',
        reason: 'Envía columnas Kanban, etiquetas y plantillas de tareas rápidas.',
        navigateTo: { module: 'crm', subTab: 'tasks' },
      },
    ],
    spotlightSteps: [
      ...SHARED_SIDEBAR_SPOTLIGHT_STEPS,
      {
        id: 'admin-spot-save',
        title: 'Botón Guardar Global',
        description:
          'Cada vez que ajustes configuración de tienda, textos o parámetros generales, tocá este botón verde para confirmar en la nube.',
        selectors: ['#btn-global-save-admin'],
        placement: 'bottom',
      },
    ],
  },

  {
    id: 'admin:cost_categories',
    module: 'admin',
    subTab: 'cost_categories',
    moduleLabel: 'Panel de Control',
    screenTitle: 'Caja Chica & Categorías de Costos',
    subtitle: 'Configuración del Fondo Fijo por sucursal (Retiro Automático) y rubros de gastos',
    summary:
      'Desde acá definís exactamente cuánto efectivo debe quedar siempre en la caja de Maipú, Ciudad y Luján para que el Retiro Automático en Ventas calcule solo el excedente. También gestionás las categorías de Costos Fijos y Variables.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Configurá el Fondo Fijo por sucursal',
        detail:
          'Escribí el monto objetivo que querés dejar siempre en cada local (por ejemplo $100.000) y tocá Guardar Fondo Fijo.',
      },
      {
        stepNumber: 2,
        title: 'Organizá las categorías de gastos',
        detail:
          'Agregá, renombrá o archivá rubros de Costo Fijo y Costo Variable que luego aparecen al cargar gastos en Costos & Finanzas.',
      },
    ],
    buttons: [
      {
        id: 'admin-cc-floor',
        buttonLabel: 'Guardar Fondo Fijo por Local',
        badge: 'Retiro Automático',
        description:
          'Fija el piso de efectivo de cada sucursal. Todo efectivo por encima de este monto se sugiere retirar automáticamente al cerrar caja.',
        result: 'Se refleja de inmediato en Ventas → Carga Público y en Costos → Caja Chica.',
      },
      {
        id: 'admin-cc-cats',
        buttonLabel: 'Agregar / Editar Categoría de Costo',
        badge: 'Contabilidad',
        description: 'Mantiene prolijo el plan de rubros en Costos & Finanzas.',
      },
    ],
    tips: [
      'Cada local puede tener su propio Fondo Fijo distinto según el movimiento de cambio que necesite.',
    ],
    connections: [
      {
        id: 'admin-cc-to-sales',
        direction: 'out',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público',
        reason: 'Usa este Fondo Fijo para calcular automáticamente cuánto efectivo retirar en cada cierre.',
        navigateTo: { module: 'sales', subTab: 'carga_publico' },
      },
      {
        id: 'admin-cc-to-costs',
        direction: 'out',
        targetModuleLabel: 'Costos & Finanzas',
        targetSubLabel: '5. Caja Chica & Retiros',
        reason: 'Muestra el objetivo de caja en cada tarjeta de sucursal.',
        navigateTo: { module: 'costs', subTab: 'petty_cash' },
      },
    ],
    spotlightSteps: [
      ...SHARED_SIDEBAR_SPOTLIGHT_STEPS,
      {
        id: 'admin-cc-spot-save',
        title: 'Botón Guardar Global',
        description:
          'Confirmá los cambios de configuración general del Panel de Control cuando termines.',
        selectors: ['#btn-global-save-admin'],
        placement: 'bottom',
      },
    ],
  },

  // =========================================================================
  // FINANZAS (CTAS. CTES., TARJETAS & MP, CAJA CHICA Y CHEQUES)
  // =========================================================================
  {
    id: 'finance:overview',
    module: 'finance',
    subTab: 'overview',
    moduleLabel: 'Finanzas',
    screenTitle: 'Finanzas y Tesorería',
    subtitle: 'Cuentas corrientes de proveedores y clientes, cupones de tarjetas/MP, caja chica y cheques',
    summary:
      'Centraliza el flujo financiero real de Pampero Gran Mendoza: saldos a pagar a proveedores, cobranzas pendientes de clientes, acreditaciones y comisiones de tarjetas bancarias / Mercado Pago, pisos de caja chica por sucursal, retiros firmados y cheques.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Controlá el Resumen Financiero',
        detail:
          'Mirá en un solo vistazo lo que tenés por cobrar (Cta. Cte. Clientes + Tarjetas/MP a acreditar) frente a lo que debés pagar (Facturas Proveedores + Cheques).',
      },
      {
        stepNumber: 2,
        title: 'Gestioná pagos a proveedores y cobros de clientes',
        detail:
          'En Cta. Cte. Proveedores podés registrar pagos (descontando Caja Chica o emitiendo un Cheque al instante). En Cta. Cte. Clientes seguís los saldos pendientes de Ventas.',
      },
      {
        stepNumber: 3,
        title: 'Traé cupones desde Ventas y liquidalos',
        detail:
          'En Tarjetas & Mercado Pago usá "Traer de Ventas" para importar automáticamente los cierres con tarjeta/MP, calcular aranceles/comisiones y acreditar cuando entra la plata.',
      },
      {
        stepNumber: 4,
        title: 'Auditá Caja Chica, Retiros y Cheques',
        detail:
          'Controlá los pisos mínimos de efectivo por sucursal, confirmá los sobres de retiro y seguí los cheques emitidos/recibidos con exportación a Excel.',
      },
    ],
    buttons: [
      {
        id: 'fin-sync-sales',
        buttonLabel: 'Traer de Ventas (Tarjetas & MP)',
        badge: 'Sincronización',
        description:
          'Detecta los cierres de Ventas que tuvieron cobros con tarjetas o Mercado Pago y los precarga con su regla de comisión y fecha estimada de acreditación.',
        result: 'Evita doble carga manual y registra automáticamente el gasto de comisión en Costos.',
      },
      {
        id: 'fin-pay-supplier',
        buttonLabel: 'Registrar Pago a Proveedor',
        badge: 'Tesorería',
        description:
          'Cancela total o parcialmente una factura de proveedor con opción de descontar Caja Chica o generar un Cheque en el mismo paso.',
        result: 'Actualiza el saldo de la factura, el gasto asociado y la Contabilidad.',
      },
      {
        id: 'fin-cash-floors',
        buttonLabel: 'Editar Pisos de Caja Chica',
        badge: 'Control',
        description:
          'Permite ajustar el fondo fijo objetivo de cada sucursal y ver la diferencia real de efectivo.',
        role: 'admin',
      },
    ],
    tips: [
      'Configurá tus reglas de arancel y plazo por pasarela (Mercado Pago, Visa, Mastercard, Naranja, Débito) para que los costos financieros se calculen solos.',
      'Cuando pagues una factura de proveedor en efectivo desde un local, tildá "Descontar de Caja Chica" para que el saldo del local quede exacto sin doble conteo en Contabilidad.',
    ],
    connections: [
      {
        id: 'fin-from-sales',
        direction: 'in',
        targetModuleLabel: 'Módulo Venta',
        targetSubLabel: '1. Carga Público / 5. Cuenta Corriente',
        reason: 'Alimenta Cta. Cte. Clientes, Retiros de efectivo y cupones de Tarjetas / Mercado Pago.',
        navigateTo: { module: 'sales', subTab: 'cuenta_corriente' },
      },
      {
        id: 'fin-from-costs',
        direction: 'in',
        targetModuleLabel: 'Costos',
        targetSubLabel: 'Facturas y Compras',
        reason: 'Todas las facturas de proveedores aparecen acá para controlar su cuenta corriente y registrar pagos.',
        navigateTo: { module: 'costs', subTab: 'invoices' },
      },
      {
        id: 'fin-to-accounting',
        direction: 'out',
        targetModuleLabel: 'Contabilidad',
        targetSubLabel: 'Libro Diario y Conciliación',
        reason: 'Cada pago, cobro, retiro y acreditación genera automáticamente su asiento contable.',
        navigateTo: { module: 'accounting', subTab: 'ledger' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },

  // =========================================================================
  // CONTABILIDAD INDEPENDIENTE
  // =========================================================================
  {
    id: 'accounting:ledger',
    module: 'accounting',
    subTab: 'ledger',
    moduleLabel: 'Contabilidad',
    screenTitle: 'Contabilidad y Conciliación',
    subtitle: 'Plan de cuentas, libro de movimientos en partida doble, balance y conciliación bancaria',
    summary:
      'Reúne automáticamente todos los movimientos del sistema (Ventas, Facturas y pagos a Proveedores, Gastos, Cta. Cte. Clientes, Retiros de efectivo, Tarjetas/MP, Caja Chica y Cheques) organizados por Plan de Cuentas para conciliar de a poco sin duplicaciones.',
    flowSteps: [
      {
        stepNumber: 1,
        title: 'Filtrá por período, cuenta contable u origen',
        detail:
          'Elegí el mes o buscá por número de factura, proveedor o cliente para revisar movimientos puntuales.',
      },
      {
        stepNumber: 2,
        title: 'Tildá cada movimiento conciliado',
        detail:
          'Al contrastar contra tu banco o caja, marcá el movimiento como Conciliado para llevar control real del avance.',
      },
      {
        stepNumber: 3,
        title: 'Consultá Balance por Cuenta o personalizá el Plan',
        detail:
          'Revisá Activos, Pasivos (incluyendo Proveedores a Pagar 2.1.01), Ingresos y Egresos, o agregá cuentas propias y exportá a Excel.',
      },
    ],
    buttons: [
      {
        id: 'acc-reconcile',
        buttonLabel: 'Conciliar / Desconciliar',
        badge: 'Auditoría',
        description: 'Marca cada asiento revisado con fecha y usuario que lo validó.',
      },
      {
        id: 'acc-export',
        buttonLabel: 'Exportar Excel Contable',
        badge: 'Estudio contable',
        description: 'Descarga el libro filtrado y el balance por cuenta listos para compartir con tu contador.',
      },
    ],
    tips: [
      'Los pagos de facturas realizados desde Caja Chica se consolidan sin duplicar el egreso: podés conciliar tranquilo.',
      'Las facturas de proveedores sin pagar se reflejan en el pasivo 2.1.01 Proveedores a Pagar hasta que se registra su cancelación.',
    ],
    connections: [
      {
        id: 'acc-from-costs',
        direction: 'in',
        targetModuleLabel: 'Costos',
        targetSubLabel: 'Facturas y Gastos',
        reason: 'Envía automáticamente compras, servicios, fletes y gastos indirectos.',
        navigateTo: { module: 'costs', subTab: 'invoices' },
      },
      {
        id: 'acc-from-finance',
        direction: 'in',
        targetModuleLabel: 'Finanzas',
        targetSubLabel: 'Tesorería y Tarjetas/MP',
        reason: 'Envía acreditaciones, comisiones, cheques, caja chica y pagos a proveedores.',
        navigateTo: { module: 'finance', subTab: 'overview' },
      },
    ],
    spotlightSteps: SHARED_SIDEBAR_SPOTLIGHT_STEPS,
  },
];

/**
 * Normaliza sub-pestañas alternativas hacia la guía más pertinente dentro del mismo módulo.
 */
const SUBTAB_ALIAS_MAP: Record<string, string> = {
  // CRM aliases
  board: 'overview',
  visits: 'overview',
  calendar: 'overview',
  suppliers: 'overview',
  // Costs aliases
  dashboard: 'costs',
  margins: 'costs',
  checks: 'invoices',
  // Finance aliases
  cc_suppliers: 'overview',
  cc_clients: 'overview',
  cards_mp: 'overview',
  treasury: 'overview',
  // Accounting aliases
  accounts: 'ledger',
  balance: 'ledger',
  // Pricing aliases
  cotizador: 'listas',
  // RRHH aliases
  my_legajo: 'checkin',
  team_schedules: 'checkin',
  payroll: 'checkin',
  // Dashboards aliases
  ventas: 'resumen',
  costos: 'resumen',
  crm: 'resumen',
  web: 'resumen',
};

/**
 * Resuelve la guía contextual exacta para (module, subTab), con fallback limpio al módulo.
 */
export function resolveHelpGuide(
  module: HelpModuleKey,
  subTab?: string
): HelpGuideEntry {
  const cleanSub = (subTab || '').trim().toLowerCase();

  if (cleanSub) {
    const exact = CONTEXTUAL_HELP_GUIDES.find(
      (g) => g.module === module && (g.subTab || '').toLowerCase() === cleanSub
    );
    if (exact) return exact;

    const aliased = SUBTAB_ALIAS_MAP[cleanSub];
    if (aliased) {
      const aliasMatch = CONTEXTUAL_HELP_GUIDES.find(
        (g) => g.module === module && (g.subTab || '').toLowerCase() === aliased
      );
      if (aliasMatch) return aliasMatch;
    }
  }

  const moduleDefault = CONTEXTUAL_HELP_GUIDES.find((g) => g.module === module);
  return moduleDefault || CONTEXTUAL_HELP_GUIDES[0];
}

/**
 * Filtra pasos, botones, conexiones y spotlight según rol (Admin vs. Sucursal/Colaborador)
 * y renumera los pasos del flujo diario para que nunca queden saltos (1, 2, 3...).
 */
export function filterGuideForRole(
  guide: HelpGuideEntry,
  isAdmin: boolean
): HelpGuideEntry {
  if (isAdmin) return guide;

  const keep = <T extends { role?: HelpTargetRole }>(item: T) =>
    !item.role || item.role === 'all';

  const filteredFlow = guide.flowSteps.filter(keep).map((s, idx) => ({
    ...s,
    stepNumber: idx + 1,
  }));

  return {
    ...guide,
    flowSteps: filteredFlow,
    buttons: guide.buttons.filter(keep),
    connections: guide.connections.filter(keep),
    spotlightSteps: guide.spotlightSteps.filter(keep),
  };
}

/**
 * Devuelve todas las guías disponibles para un módulo dado (útil para saltar entre sub-guías dentro del modal).
 */
export function getModuleGuides(
  module: HelpModuleKey,
  isAdmin: boolean
): HelpGuideEntry[] {
  return CONTEXTUAL_HELP_GUIDES.filter((g) => g.module === module).map((g) =>
    filterGuideForRole(g, isAdmin)
  );
}

/**
 * Determina si el usuario actual puede saltar directamente al módulo destino de una conexión.
 */
export function canNavigateToHelpTarget(
  target: HelpNavigationTarget,
  permissions: HelpNavPermissions
): boolean {
  switch (target.module) {
    case 'hub':
      return true;
    case 'sales':
      return permissions.canSeeSales;
    case 'crm':
      return permissions.canSeeCRM;
    case 'costs':
      return permissions.canSeeCosts;
    case 'finance':
      return Boolean(permissions.canSeeFinance);
    case 'accounting':
      return Boolean(permissions.canSeeAccounting);
    case 'pricing':
      return permissions.canSeePricing;
    case 'rrhh':
      return permissions.canSeeRRHH;
    case 'dashboards':
      return permissions.canSeeDashboards;
    case 'contacts':
      return permissions.canSeeContacts;
    case 'chat':
      return permissions.canSeeChat;
    case 'admin':
      return permissions.canSeeAdmin;
    default:
      return false;
  }
}
