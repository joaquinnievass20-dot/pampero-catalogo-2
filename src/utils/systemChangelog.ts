export interface SystemReleaseItem {
  area: string;
  title: string;
  detail: string;
}

export interface SystemReleaseNote {
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: SystemReleaseItem[];
}

// Convención de versiones Pampero:
// Primer número = cantidad de módulos principales (6 → 7 cuando se suma un módulo nuevo)
// Dos dígitos después del punto = número de actualización (ej: 6.06 → 6.07 → 6.08)
export const CURRENT_APP_VERSION = '6.10';
export const CURRENT_RELEASE_DATE = '10/12/2026';

export const SYSTEM_CHANGELOG: SystemReleaseNote[] = [
  {
    version: '6.10',
    date: '10/12/2026',
    title: 'Buscador Rápido de Precios con Historial & Responsables Reales en Tareas',
    summary:
      'Se reemplazó la primera pestaña de Listas de Precios por un Buscador Rápido con cuadrito de precios e historial de corto plazo, y se depuró el listado de responsables en Gestión → Tareas para mostrar únicamente cuentas activas.',
    highlights: [
      {
        area: 'Lista de Precios',
        title: '1. Listas de Precios abre primero con Buscador Rápido e historial corto',
        detail:
          'Al entrar a Precios & Cotizaciones se abre directamente "1. Listas de Precios" (antes que "2. Cotizador & Presupuestos") con un buscador por código o artículo que muestra el precio al instante y guarda tus consultas recientes con botón de "Borrar historial".',
      },
      {
        area: 'Gestión / Tareas',
        title: 'Responsables asignados filtrados solo a cuentas reales activas',
        detail:
          'Se quitaron cuentas de sucursal y nombres viejos que no existían. Ahora aparecen únicamente Empleados, Encargados y Administradores activos (incluyendo Joaquín Nievas y Gustavo Nievas).',
      },
    ],
  },
  {
    version: '6.09',
    date: '10/12/2026',
    title: 'Control de Retiros: Correcciones con Historial & Bloqueo de Eliminación',
    summary:
      'Se reforzó la validez de la planilla de retiros de efectivo bloqueando el borrado para sucursales y sumando edición auditada antes de la entrega y al momento de confirmar la recepción.',
    highlights: [
      {
        area: 'Retiros de Caja',
        title: 'Bloqueo de eliminación para sucursales y colaboradores',
        detail:
          'Quienes cargan un retiro ya no pueden eliminarlo; el borrado excepcional quedó restringido exclusivamente a cuentas Administradoras.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Corrección auditada antes de entregar y al confirmar recepción',
        detail:
          'El local puede corregir un error de tipeo antes de entregar el sobre, y el Admin o Encargado puede ajustar el monto real recibido al confirmar. Cada cambio exige motivo, conserva el monto original y queda visible en el historial del comprobante y en el Excel.',
      },
    ],
  },
  {
    version: '6.08',
    date: '10/12/2026',
    title: 'Herradura Giratoria de Carga, Efectos GPU & Resumen de Cierre Editable',
    summary:
      'Se sumó la herradura minimalista giratoria en blanco y negro (con 4 estilos elegibles en vivo desde Panel de Control), efectos visuales fluidos sin peso extra y plantilla editable para el resumen del cierre de caja.',
    highlights: [
      {
        area: 'Diseño & Carga',
        title: 'Herradura minimalista giratoria en B&N (4 estilos elegibles)',
        detail:
          'Al cargar módulos ahora gira una herradura minimalista en blanco y negro. Desde Panel de Control → Logo, Colores & Fuentes podés ver las 4 opciones girando en vivo y elegir tu favorita, además de activar o pausar efectos suaves GPU.',
      },
      {
        area: 'Módulo Venta',
        title: 'Resumen de cierre corregido ("Apartado por") y 100% editable',
        detail:
          'El resumen al enviar el reporte ahora aclara que los retiros del primer cierre fueron apartados en caja (pendiente de entrega) en lugar de "Se lo llevó", y podés editar todo el formato del resumen desde Panel de Control → Venta → Dragonfish & Resumen Cierre.',
      },
    ],
  },
  {
    version: '6.07',
    date: '09/12/2026',
    title: 'Calendarios Rediseñados & Optimización Profunda de Velocidad',
    summary:
      'Rediseño completo de los calendarios de Gestión, RRHH y Configuración a ancho completo sin panel lateral fijo, junto con una optimización profunda de carga, caché local y sincronización en tiempo real.',
    highlights: [
      {
        area: 'Calendario de Gestión',
        title: 'Ancho completo, vistas Mes / Semana / Pendientes y acciones reales',
        detail:
          'Se eliminó la ficha fija lateral. Ahora al hacer clic en cualquier evento o día se abre una ventana flotante donde podés completar tareas o recordatorios, editar, reprogramar fecha (+1 día / +1 semana), eliminar o abrir directo la Visita, Pedido o Tarea.',
      },
      {
        area: 'RRHH & Configuración',
        title: 'Horarios RRHH y Configuración de Calendario simplificados',
        detail:
          'El calendario de turnos de RRHH pasó a pantalla completa con edición rápida al hacer clic y ventana separada para Semana Habitual. La configuración del calendario quedó dividida en dos pestañas claras.',
      },
      {
        area: 'Velocidad & Rendimiento',
        title: 'Carga modular por pantalla y caché local persistente',
        detail:
          'El sistema ahora descarga solo el módulo que abrís, guarda caché local persistente para abrir más rápido en recargas, evita descargas duplicadas al iniciar y comparte conexiones en vivo con la base de datos.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Todas las cuentas administradoras habilitadas para recibir retiros',
        detail:
          'Se corrigió el listado de receptores para que figuren todos los administradores configurados en el sistema.',
      },
    ],
  },
  {
    version: '6.06',
    date: '09/12/2026',
    title: 'Tableros Unificados, Horarios RRHH en Sucursales & Kanban Alineado',
    summary:
      'Todos los tableros gerenciales adoptaron el diseño oscuro de Ventas con nuevos indicadores clave, las PCs de sucursal se sincronizan con la grilla de RRHH y los tableros Kanban quedaron centrados y parejos.',
    highlights: [
      {
        area: 'Centro de Tableros',
        title: 'Diseño oscuro unificado y nuevos tableros',
        detail:
          'Resumen General, Costos & Márgenes, Gestión / CRM, Catálogo Web y los nuevos tableros de Cotizaciones & Precios y RRHH & Asistencia adoptaron el estilo oscuro de Ventas con barras de desplazamiento negras.',
      },
      {
        area: 'Dashboard Ventas',
        title: 'Nueva Plantilla 4 (Conversión, Cartera y Baja Rotación por Local)',
        detail:
          'Suma tasa de conversión real y monto perdido por No Ventas, ticket promedio, mix Salón vs Empresas, antigüedad de Cuenta Corriente y lista de productos sin venta o de baja rotación por local.',
      },
      {
        area: 'RRHH & Sucursales',
        title: 'Claves de sucursal sincronizadas con horarios diarios',
        detail:
          'Los empleados individuales quedan como Rotativo por defecto y las cuentas Suc. muestran automáticamente quiénes tienen turno hoy según RRHH.',
      },
      {
        area: 'Gestión / CRM',
        title: 'Columnas Kanban centradas y encabezados alineados',
        detail:
          'Visitas Comerciales, Seguimiento Empresas y Tareas ajustan sus columnas de forma pareja al ancho del tablero con encabezados uniformes.',
      },
    ],
  },
  {
    version: '6.05',
    date: '05/12/2026',
    title: 'Control de Cotizaciones, Liq_Colaborador y Retiros Confirmados',
    summary:
      'Refuerzo de controles comerciales y financieros antes de emitir presupuestos, liquidación automatizada de comisiones y trazabilidad de entregas de efectivo.',
    highlights: [
      {
        area: 'Precios & Cotizaciones',
        title: 'Aprobación obligatoria de Administradores / Encargados',
        detail:
          'Cada cotización creada pasa primero a revisión gerencial mostrando acuerdos, descuentos y márgenes antes de habilitar el envío a clientes o a Gestión / CRM.',
      },
      {
        area: 'Módulo Venta',
        title: 'Planilla Liq_Colaborador sincronizada',
        detail:
          'Integración directa con ventas sin IVA, facturas de Cuenta Corriente, cálculo de rentabilidad, amortización en USD e historial de pagos registrados.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Entrega con notificación y confirmación del receptor',
        detail:
          'El equipo tilda los retiros entregados con fecha automática y el Administrador o Encargado receptor recibe una alerta en el Hub para confirmar la recepción.',
      },
    ],
  },
  {
    version: '6.04',
    date: '01/12/2026',
    title: 'Sincronización Lista ↔ Base Producto, Permisos Fijos y Visitas',
    summary:
      'Mejoras operativas en carga de productos, administración de accesos y depuración del historial comercial.',
    highlights: [
      {
        area: 'Precios & Ventas',
        title: 'Sincronización Lista de Precios ↔ Base Producto',
        detail:
          'Los productos cargados o actualizados en Lista de Precios se reflejan automáticamente en Base Producto del Módulo Venta.',
      },
      {
        area: 'Permisos & Roles',
        title: 'Fila de encabezados fija y búsqueda',
        detail:
          'La matriz de permisos mantiene fijos los títulos al desplazarse y permite filtrar usuarios rápidamente.',
      },
      {
        area: 'Visitas Comerciales',
        title: 'Eliminación en Historial y lectura de gráficos',
        detail:
          'Se habilitó eliminar visitas archivadas en caso de error y se optimizó el formato de montos largos en todos los gráficos.',
      },
    ],
  },
];

export const LAST_SEEN_VERSION_STORAGE_KEY = 'pampero_last_seen_version_v1';

export function hasUnseenSystemUpdate(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY) !== CURRENT_APP_VERSION;
  } catch {
    return false;
  }
}

export function markSystemUpdateAsSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_SEEN_VERSION_STORAGE_KEY, CURRENT_APP_VERSION);
  } catch {}
}
