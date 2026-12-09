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

export const CURRENT_APP_VERSION = 'v2.8.0';
export const CURRENT_RELEASE_DATE = '09/12/2026';

export const SYSTEM_CHANGELOG: SystemReleaseNote[] = [
  {
    version: 'v2.8.0',
    date: '09/12/2026',
    title: 'Tableros Unificados, Horarios RRHH en Sucursales & Kanban Alineado',
    summary:
      'Todos los tableros gerenciales ahora comparten el diseño oscuro de Ventas con nuevos indicadores clave, las PCs de sucursal se sincronizan con la grilla de RRHH y los tableros Kanban quedaron centrados y parejos.',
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
          'Suma tasa de conversión real y monto perdido por No Ventas, ticket promedio y prendas por operación, mix Salón vs Empresas, antigüedad de Cuenta Corriente (Aging/DSO), gráfico y lista exportable de productos sin venta o con muy poca venta por local, y evolución de Liq_Colaborador.',
      },
      {
        area: 'RRHH & Sucursales',
        title: 'Claves de sucursal sincronizadas con horarios diarios',
        detail:
          'Los empleados individuales quedan como Rotativo por defecto y las cuentas Suc. muestran automáticamente quiénes tienen turno hoy según RRHH (manteniendo Administración/Encargados y opción para reemplazos).',
      },
      {
        area: 'Gestión / CRM',
        title: 'Columnas Kanban centradas y encabezados alineados',
        detail:
          'Visitas Comerciales, Seguimiento Empresas y Tareas ahora ajustan sus columnas de forma pareja al ancho del tablero con encabezados de altura uniforme.',
      },
      {
        area: 'Sistema',
        title: 'Control de versión y novedades',
        detail:
          'Se incorporó este panel de actualización visible desde el Hub para consultar en todo momento qué versión está activa y qué cambios trae cada entrega.',
      },
    ],
  },
  {
    version: 'v2.7.0',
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
    version: 'v2.6.0',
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
