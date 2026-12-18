# Plan de Implementación: Sistema de Ayuda Contextual (`?`) y Tutorial Rápido por Módulo

## 1. Resumen del Proyecto

El objetivo es incorporar un botón discreto con signo de pregunta **`?`** en la barra superior de **todos los módulos internos** del sistema operativo de Pampero Gran Mendoza.

Al tocar **`?`**, cualquier colaborador, encargado o administrador abre al instante una guía contextual **adaptada exactamente a la pantalla y pestaña donde está parado** (por ejemplo, si está en *Ventas → Cuenta Corriente*, le explica cómo funciona Cuenta Corriente, no todo el sistema mezclado).

El sistema funcionará en **dos modos complementarios**:
1. **Guía Rápida y Mapa de Conexiones (panel visual):** explica en lenguaje claro qué hace el módulo, para qué sirve cada botón y con qué otros módulos se conecta (con accesos directos para saltar).
2. **Recorrido Guiado en Pantalla (Spotlight paso a paso):** oscurece el fondo, recuadra en dorado un botón real a la vez y muestra una tarjetita flotante explicando qué hace ese control (`Paso 1 de 5 · Anterior / Siguiente / Terminar`).

---

> [!IMPORTANT]
> ### Decisiones clave para que revises y apruebes antes de programar
>
> 1. **Ubicación fija del botón `?`:** En la barra superior derecha de **todos los módulos** (al lado de `ALERTAS`, `EDITAR` y `ACCESOS`), siempre en el mismo lugar y con el mismo estilo visual para que el equipo lo encuentre de memoria.
> 2. **Ayuda filtrada según el rol (Admin vs. Sucursal / Colaborador):** Si entra una vendedora de salón, el `?` solo le muestra los botones y flujos que ella tiene habilitados (sin marearla con botones exclusivos de Administración como *Detectar Duplicados* o *Fondo Fijo*). Los Administradores ven la guía completa + notas de control gerencial.
> 3. **Modo Dual (Guía Rápida + Recorrido Guiado):** Al tocar `?` se abre primero el panel ordenado por pestañas, y desde ahí un botón destacado **`▶ Iniciar recorrido paso a paso`** ilumina los botones reales en pantalla. Así no interrumpe a quien solo quiere chequear rápido un botón, pero entrena de cero a un colaborador nuevo.
> 4. **Editable por Administración (opcional recomendado):** Todas las guías vienen pre-cargadas con los procesos reales de Pampero Gran Mendoza, y además el Administrador podrá ajustar o agregar notas/tips propios de cada pantalla (guardados en Firestore) si algún proceso cambia con el tiempo.
>
> *Si te gusta tal cual está planteado abajo, aprobá el plan y lo programo completo. Si querés cambiar ubicación, quitar/agregar algo o ajustar textos de algún módulo, decime antes y lo ajustamos.*

---

## 2. Cómo se va a ver (Bocetos Visuales)

### A. El botón `?` en la barra superior de todos los módulos

Siempre en el mismo rincón superior derecho, integrado con la estética oscura/dorada Pampero sin recargar la pantalla:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [Logo]  1. CARGA PÚBLICO  >  MÓDULO VENTA         [?]  [🔔] [✏ EDITAR] [ACCESOS ▾] │
└────────────────────────────────────────────────────────────────────────────┘
                                                     ▲
                                     Botón circular/cuadrado "?"
                                     con tooltip: "Tutorial rápido de esta pantalla"
```

### B. Panel de "Tutorial Rápido" al hacer clic en `?`

Se abre un panel limpio, liviano y centrado que detecta automáticamente en qué módulo y sub-pestaña estás:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  [?]  TUTORIAL RÁPIDO · MÓDULO VENTA → 1. CARGA PÚBLICO               [ X ]│
│       Cierre diario de salón, escaneo Dragonfish y retiro automático       │
├────────────────────────────────────────────────────────────────────────────┤
│  [ 1. ¿Cómo funciona? ]  [ 2. Botón por botón ]  [ 3. Conexiones (3) ]     │
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│  FLUJO DIARIO EN 4 PASOS                                                   │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ ① Pegá o subí el reporte de Dragonfish del día                       │  │
│  │   El sistema detecta automáticamente cada factura y su vendedor.     │  │
│  │ ② Controlá el efectivo contado en caja                               │  │
│  │   El retiro se calcula solo según el fondo fijo de tu sucursal.      │  │
│  │ ③ Tildá a qué Admin o Encargado le entregás el sobre de retiro       │  │
│  │ ④ Tocá "Guardar Cierre" → impacta en Base General y Caja Chica       │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  TIPS IMPORTANTES DE ESTA PANTALLA                                         │
│  • Si una venta se paga después, pasa a Cuenta Corriente automáticamente.  │
│  • No hace falta calcular a mano cuánto retirar: dejá siempre el fondo.    │
│                                                                            │
├────────────────────────────────────────────────────────────────────────────┤
│  [ ▶ INICIAR RECORRIDO GUIADO EN PANTALLA (5 pasos) ]            [Cerrar]  │
└────────────────────────────────────────────────────────────────────────────┘
```

### C. Pestaña "2. Botón por botón" (Glosario visual de la pantalla)

Lista ordenada con cada botón real de la vista actual, qué hace y qué pasa después de tocarlo:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  BOTONES Y CONTROLES DE ESTA PANTALLA                                      │
│                                                                            │
│  [ Subir Excel / Pegar Dragonfish ]   ● Acción principal                   │
│  Importa facturas del día, separa medio de pago y asigna el vendedor       │
│  que figura en cada comprobante.                                           │
│                                                                            │
│  [ Tildar Entrega de Retiro ]         ● Control de efectivo                │
│  Registra quién recibe el efectivo retirado. Envía aviso automático al     │
│  administrador/encargado para su confirmación en Caja Chica.               │
│                                                                            │
│  [ + Tarea Rápida ] (barra lateral)   ● Acceso rápido global               │
│  Crea un pendiente en Gestión sin salir de esta pantalla.                  │
└────────────────────────────────────────────────────────────────────────────┘
```

### D. Pestaña "3. Conexiones con otros módulos" (Mapa interactivo)

Muestra de forma visual **de dónde vienen los datos** y **hacia dónde viajan** cuando operás en este módulo, con botón directo **`Ir a... →`** para saltar a cada módulo conectado:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  CÓMO SE CONECTA ESTA PANTALLA CON EL RESTO DEL SISTEMA                    │
│                                                                            │
│  RECIBE CONFIGURACIÓN DE:                                                  │
│  ┌──────────────────────────────┐                                          │
│  │ ⚙ Panel de Control           │  Define el Fondo Fijo de cada local      │
│  │   (Caja Chica & Costos)      │  para calcular el retiro automático.     │
│  └──────────────────────────────┘                     [ Ir al módulo → ]   │
│                                                                            │
│  ENVÍA DATOS AUTOMÁTICAMENTE A:                                            │
│  ┌──────────────────────────────┐                                          │
│  │ 📊 Base General & Tableros   │  Suma cada factura y vendedor al         │
│  │                              │  historial anual y gráficos.             │
│  └──────────────────────────────┘                     [ Ir al módulo → ]   │
│  ┌──────────────────────────────┐                                          │
│  │ 💰 Costos → Caja Chica       │  Actualiza el saldo de caja del local    │
│  │                              │  y genera el aviso de retiro a confirmar.│
│  └──────────────────────────────┘                     [ Ir al módulo → ]   │
│  ┌──────────────────────────────┐                                          │
│  │ 🧾 Cuenta Corriente          │  Envía las ventas fiadas/a cobrar para   │
│  │                              │  liquidarlas cuando pague el cliente.    │
│  └──────────────────────────────┘                     [ Ir al módulo → ]   │
└────────────────────────────────────────────────────────────────────────────┘
```

### E. Recorrido Guiado en Pantalla (Spotlight interactivo)

Al tocar **`▶ Iniciar recorrido guiado en pantalla`**, se cierra el modal y aparece el foco interactivo sobre los botones reales de la pantalla:

```text
░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
░░                         ╔════════════════════════╗                       ░░
░░                         ║  [ Liquidar Cobros ]   ║ ◄── Resaltado dorado  ░░
░░                         ╚════════════════════════╝                       ░░
░░                                     ▲                                    ░░
░░                       ┌─────────────┴─────────────────────────┐          ░░
░░                       │ PASO 2 DE 4 · LIQUIDAR COBROS         │          ░░
░░                       │                                       │          ░░
░░                       │ Confirma los cobros marcados y        │          ░░
░░                       │ actualiza medio y fecha de pago       │          ░░
░░                       │ directo en Base General y Costos.     │          ░░
░░                       │                                       │          ░░
░░                       │ [Saltar]    [ ← Ant. ] [ Siguiente → ]│          ░░
░░                       └───────────────────────────────────────┘          ░░
░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
```

---

## 3. Cobertura Completa: Los 10 Módulos y sus Conexiones

Cada módulo (y en **Ventas**, cada una de sus 8 sub-pestañas!) tendrá su propia guía contextual y su propio recorrido guiado:

| Módulo / Pantalla | Qué explica el tutorial (`?`) | Conexiones con otros módulos que muestra |
| :--- | :--- | :--- |
| **1. Hub Principal (Menú Interno)** | Cómo navegar entre áreas, qué significan las notificaciones en `ALERTAS`, uso de `CHAT`, `EDITAR` (editor visual) y cambio de perfil/operador. | Conecta con todos los módulos según los permisos del usuario. |
| **2. Módulo Venta — 1. Carga Público** | Carga de cierre diario desde Dragonfish (escaneo automático de vendedor por factura), cálculo automático de **Retiro** según Fondo Fijo, tilde de entrega a Admin/Encargado y guardado. | ← **Panel de Control** (Fondo Fijo y reglas)<br>→ **Base General**, **Control Cierres**, **Cuenta Corriente**, **Costos (Caja Chica)**, **Tableros**. |
| **2. Módulo Venta — 2. Carga Empresas** | Alta de ventas corporativas B2B, asignación de cliente/CUIT, condición de cobro (contado o cuenta corriente) y comprobante. | ← **Contactos** / **Gestión (CRM)**<br>→ **Base General**, **Cuenta Corriente**, **Costos**, **Tableros**. |
| **2. Módulo Venta — 3. Carga No Venta** | Registro rápido de consultas que no se concretaron (falta de talle, precio, stock) para detectar pérdidas de oportunidad. | → **Base No Ventas** y **Tableros** (indicadores de demanda perdida). |
| **2. Módulo Venta — 4. Control Cierres** | Matriz mensual por sucursal para detectar días sin cierre cargado, ver diferencias de caja y revisar planilla de retiros. | ← **Carga Público**<br>→ **Costos (Caja Chica & Retiros)**. |
| **2. Módulo Venta — 5. Cuenta Corriente** | Gestión de saldos activos (`Activas`) e `Historial de Cobros`, registro de pagos parciales/totales y uso de **Liquidar Cobros** para actualizar fecha y medio de pago exactos. | ← **Carga Público** y **Carga Empresas**<br>→ **Base General** (actualiza medio/fecha de pago) y **Costos**. |
| **2. Módulo Venta — 6. Base General** | Tabla maestra de 25 columnas, filtros tipo Excel por columna, edición en línea (Admin), **Detectar Duplicados** (amarillo original / rojo copias repetidas + selección en 1 clic), auditoría/comparación con Excel e importación histórica. | ← **Carga Público**, **Carga Empresas**, **Cuenta Corriente**<br>→ **Costos**, **Liq. Colaborador**, **Tableros**. |
| **2. Módulo Venta — 7. Base No Ventas** | Historial consolidado de no-ventas, filtros por motivo/sucursal/prenda y exportación. | ← **Carga No Venta**<br>→ **Tableros**. |
| **2. Módulo Venta — 8. Liq. Colaborador** | Cálculo de ventas y comisiones individuales por vendedor y sucursal según las facturas atribuidas. | ← **Base General** (vendedor por factura)<br>→ **RRHH** (liquidación de personal). |
| **3. Gestión / CRM** | Tablero Kanban de pedidos empresas, tablero de **Tareas** (vinculado al botón global `Tarea Rápida`), visitas/leads, calendario compartido y cotizaciones. | ← **Tarea Rápida** (desde cualquier barra lateral), **Costos** (vencimientos en calendario), **Contactos**<br>→ **Ventas (Empresas)**, **Precios**, **Chat Interno**. |
| **4. Costos & Finanzas** | Cruce de Costos vs. Ventas, Rentabilidad y Márgenes, Facturas y Vencimientos, Cheques Emitidos/Recibidos, y **Caja Chica & Retiros** (comparativa saldo real vs. Fondo Fijo objetivo y confirmación de sobres recibidos). | ← **Ventas** (`Base General` + retiros de `Carga Público`), **Precios**, **Panel de Control** (categorías y Fondo Fijo)<br>→ **Gestión (Calendario de vencimientos)** y **Tableros**. |
| **5. Precios & Cotizador** | Lista maestra de precios, cálculo de márgenes/IVA, descuentos por volumen corporativo y armado rápido de presupuestos. | → **Catálogo Público**, **Gestión (Cotizaciones)** y **Costos (Márgenes)**. |
| **6. RRHH** | Legajos de colaboradores, horarios y fichaje por sucursal, vacaciones/licencias, permisos de acceso y liquidaciones. | ← **Ventas (Liq. Colaborador)**<br>→ **Gestión (Calendario)** y **Panel de Control (Usuarios)**. |
| **7. Centro de Tableros** | Lectura de KPIs ejecutivos, comparativos mensuales/anuales por sucursal y cómo interpretar cada gráfico. | ← **Base General**, **Base No Ventas**, **Costos & Finanzas**, **Gestión**. |
| **8. Contactos** | Base unificada de clientes empresas, proveedores, cuentas bancarias/impositivas y filtros rápidos. | → **Gestión (CRM)**, **Ventas (Empresas)** y **Costos (Proveedores)**. |
| **9. Chat Interno** | Mensajería directa y canales por sucursal, recepción de avisos automáticos (retiros de efectivo, tareas asignadas). | ← **Ventas (Retiros)** y **Gestión (Tareas)**<br>→ Acceso rápido desde cualquier barra superior. |
| **10. Panel de Control** | Administración del Catálogo (SKUs/fotos), Sucursales, Usuarios y Permisos, **Caja Chica & Costos** (configuración de **Fondo Fijo** por local y categorías de gastos), reglas de Ventas/Dragonfish y Editor Visual. | → Gobierna reglas de **Catálogo Público**, **Ventas**, **Costos**, **Gestión** y **RRHH**. |

---

## 4. Arquitectura Técnica y Funcionamiento

Todo el sistema se diseñará de forma **centralizada y modular** para que no ensucie el código de los módulos existentes y sea muy fácil de mantener:

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                     MOTOR DE AYUDA CONTEXTUAL (GLOBAL)                   │
│                                                                          │
│  1. Catálogo de Guías por Módulo + Sub-pestaña                           │
│     • Pasos del flujo diario                                             │
│     • Glosario botón por botón (con filtro por rol: Admin / Sucursal)    │
│     • Mapa de conexiones (módulo destino + acción de salto directo)      │
│     • Secuencia de pasos para el Spotlight (anclados con atributo clean) │
│                                                                          │
│  2. Persistencia de Notas Personalizadas (opcional Admin en Firestore)   │
│     • Permite que Admin agregue "Avisos internos del equipo" en          │
│       cualquier guía sin necesidad de programar.                         │
└──────────────────┬───────────────────────────────────┬───────────────────┘
                   │                                   │
                   ▼                                   ▼
   ┌───────────────────────────────┐   ┌──────────────────────────────────┐
   │  Botón "?" Unificado en el    │   │  Overlay Spotlight Interactivo   │
   │  Header de los 10 Módulos     │   │  • Detecta coordenadas reales    │
   │  • Abre Modal de Guía Rápida  │   │    del botón en pantalla         │
   │  • Reconoce módulo + pestaña  │   │  • Scroll suave si está abajo    │
   │  • Navega a módulos conexos   │   │  • Se adapta a desktop y móvil   │
   └───────────────────────────────┘   └──────────────────────────────────┘
```

### Detalles de experiencia de usuario pensados para el equipo
- **Cero invasivo:** Nunca salta solo ni molesta al trabajar; solo aparece cuando alguien toca **`?`** (o presiona la tecla `?` cuando no está escribiendo en un campo).
- **Saltos entre módulos sin perderse:** Al tocar **`Ir al módulo →`** dentro de la pestaña *Conexiones*, el sistema cierra el tutorial y te lleva directo al módulo (e incluso a la pestaña exacta, por ejemplo directo a *Costos → 5. Caja Chica & Retiros* o *Panel de Control → Caja Chica & Costos*).
- **Spotlight inteligente:** Si un botón del recorrido guiado está oculto (por ejemplo porque el usuario no es Admin o la barra lateral está cerrada), el recorrido lo omite limpiamente sin romperse ni mostrar pasos vacíos.
- **Responsive:** Funciona igual de limpio en las PCs de mostrador de Maipú / Ciudad / Luján que en celular.

---

## 5. Plan de Verificación cuando lo programemos

Una vez que apruebes este plan y lo programemos, verificaremos:
1. Pruebas automáticas de resolución de guías (que cada módulo y sub-pestaña devuelva su tutorial correcto y filtre correctamente pasos según rol Admin vs. Sucursal).
2. Verificación visual en navegador en escritorio y móvil:
   - Presencia y alineación del botón **`?`** en todos los módulos.
   - Apertura de la Guía Rápida con las 3 pestañas (*¿Cómo funciona?*, *Botón por botón*, *Conexiones*).
   - Ejecución real del **Recorrido Guiado (Spotlight)** iluminando los botones correctos sin cortes ni desbordes.
   - Navegación directa desde *Conexiones* hacia otro módulo.
