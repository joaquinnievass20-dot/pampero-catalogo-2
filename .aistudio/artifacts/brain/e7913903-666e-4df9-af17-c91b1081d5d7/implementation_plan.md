# Plan de Costos Directos, Indirectos y Rentabilidad Real por Producto

Este plan incorpora precisión contable al módulo de **Costos & Finanzas** sin cambiar la forma actual de cargar gastos ni tocar tus **Listas de Precios**. Permite imputar gastos directos (como distintos transportes, fletes, bordados o empaques) únicamente a los productos, rubros o proveedores que corresponden —repartidos por cantidad de unidades del envío, acumulando capas entre sí y con opción de descontar 21% de IVA— y contrastar el **Margen Bruto Real** (cruzado contra ventas reales) frente a los **Gastos Indirectos** separados para conocer la ganancia neta real del negocio.

---

## Decisiones Confirmadas y Cerradas

> [!IMPORTANT]
> Todas las definiciones de negocio y criterios contables quedaron confirmados. Al aprobar este plan comenzamos con la implementación completa.

- **Vínculo de costos directos (Confirmado):** Al cargar un gasto o factura directa (ej. un transporte), podrás asignarlo a **productos puntuales**, a un **proveedor** o a un **rubro completo**.
- **Capas acumulativas de costos directos (Confirmado):** Los costos directos imputados en distintos niveles **siempre se suman entre sí y nunca se pisan** (ej. un flete imputado por **Proveedor** + un bordado imputado por **Producto puntual** + un gasto de **Rubro** se acumulan todos en el Costo Real Unitario, con desglose transparente por concepto).
- **Criterio de reparto (Confirmado):** El monto del gasto directo se reparte **siempre por cantidad de unidades del envío** (`Costo directo unitario = Monto computable ÷ Total de unidades del envío`).
- **Tilde opcional de IVA en gastos directos (Confirmado):** Cada gasto o factura directa incluirá un tilde opcional **"Descontar 21% IVA (usar monto neto)"**. Cuando esté tildado, el cálculo unitario usa el monto neto (`Monto ÷ 1,21`) para comparar parejo contra costos y precios sin IVA, mostrando en vivo tanto el importe facturado como el neto por unidad.
- **Cruce con Ventas Reales y "Sin vincular" (Confirmado):** El tablero cruza las ventas reales registradas (con su detalle, cantidad y precio unitario real vendido) vinculándolas por código/nombre normalizado con las **Listas de Precios**. Si alguna venta no coincide con ningún artículo de la lista, **nunca rompe ni distorsiona el cálculo**: se aísla y se muestra aparte en un bloque transparente **"Ventas sin vincular"** con su monto, unidades y listado para revisarla o corregirla.
- **Costos indirectos separados (Confirmado):** Se muestran el **Margen Bruto Real** y los **Gastos Indirectos** (alquiler, sueldos, servicios, impuestos, etc.) **por separado**, sin deformar el costo unitario del producto, para ver la ganancia neta real y la cobertura de estructura.
- **Interacción con Listas de Precios (Confirmado):** Todo el cálculo de costo real unitario y rentabilidad vive **exclusivamente dentro del tablero de Costos**, sin modificar ni sobrescribir tus Listas de Precios.
- **Múltiples envíos en el tiempo (Confirmado):** Por defecto se aplica **promedio ponderado por unidades del período**, con selector rápido a **"Último envío registrado"** dentro de cada nivel de imputación.
- **Integración con Facturas con Vencimiento (Confirmado):** Tanto **Gastos** como **Facturas de Costos** permiten clasificar `Directo / Indirecto` y cargar la imputación directa (incluido el tilde de 21% IVA neto); al marcar una factura como pagada, traspasa automáticamente toda su asignación al gasto generado sin duplicar cálculos.

---

## 1. Visión General y Concepto Contable

### Qué resuelve
Hoy el módulo de Costos clasifica los egresos únicamente como **Fijos** o **Variables** por categoría y sucursal, mientras que el análisis de márgenes compara el precio de venta solo contra el **Costo Base** de compra de las Listas de Precios. Con esta evolución se incorporan costos directos reales por envío (sin mezclar transportes de distintos proveedores), se acumulan múltiples conceptos directos sobre un mismo artículo (flete + bordado + empaque), se cruzan con las ventas reales protegiendo el cálculo frente a artículos no vinculados, y se separa limpiamente el **Margen Bruto Real** de los **Gastos Indirectos** de estructura.

### Fórmula exacta de cálculo
```
  Monto Computable del Gasto Directo:
    · Sin tilde IVA: Monto Total Facturado
    · Con tilde "Descontar 21% IVA": Monto Total ÷ 1,21 (Neto)

  Costo Directo Unitario de cada capa (siempre por unidades del envío):
    · Capa Producto puntual  = Suma(o Último) de directos asignados al artículo ÷ unidades
    · Capa Proveedor         = Suma(o Último) de directos asignados al proveedor ÷ unidades
    · Capa Rubro / Lista     = Suma(o Último) de directos asignados al rubro ÷ unidades
    ────────────────────────────────────────────────────────────────────────────────
    Total Directos Unitarios = Capa Producto + Capa Proveedor + Capa Rubro  (ADITIVO)

  Costo Real Unitario del Artículo = Costo Base (Lista de Precios) + Total Directos Unitarios

  ══════════════════════════════════════════════════════════════════════════════════
  Estado de Resultados Real del Período (sobre Ventas Reales vinculadas):

    Ventas Reales Vinculadas (Precio Unitario Real × Unidades Vendidas)
  - Costo Base de Mercadería Vendida
  - Costos Directos Unitarios × Unidades Vendidas
  ══════════════════════════════════════════════════════════════════════════════════
  = MARGEN BRUTO REAL ($ y %)
  - Gastos Indirectos Separados (Alquiler, Sueldos, Servicios, Impuestos, Otros)
  ══════════════════════════════════════════════════════════════════════════════════
  = GANANCIA NETA REAL (Resultado Operativo) + Cobertura de Estructura (%)

  [Aparte, sin romper ni distorsionar porcentajes]:
    Ventas Sin Vincular ($ y unidades de líneas vendidas que no matchean Lista de Precios)
```

---

## 2. Experiencia de Usuario y Diseño Visual

### Flujos Principales de Uso

#### Flujo 1 — Cargar un Gasto o Factura Directa (ej. Transporte o Bordado)
1. En **Costos y Ventas** y en **Facturas y Vencimientos**, se mantiene el mismo flujo de carga habitual sumando un selector de **Naturaleza del Costo**: `Indirecto (Estructura)` | `Directo (Imputable a Mercadería)`.
2. Las categorías de costos preseleccionan su naturaleza por defecto (ej. *Fletes y Logística* → `Directo`, *Alquiler y expensas* → `Indirecto`), siempre editable en el momento.
3. Al seleccionar **Directo**, se despliega el bloque **Imputación Directa por Unidades**:
   - **Tilde opcional:** `Descontar 21% IVA (usar monto neto)` con cálculo en vivo del monto neto computable (`$121.000 facturado → $100.000 neto`).
   - **Transporte / Concepto (opcional):** Ej. *Transporte Andino*, *Vía Cargo*, *Bordado Taller*, para diferenciar distintos transportes y servicios directos.
   - **Alcance de asignación (acumulables entre sí):**
     - **Productos puntuales:** Buscador de artículos de tus Listas de Precios donde agregás cada artículo y sus unidades en el envío.
     - **Por Proveedor:** Elegís el proveedor y las unidades totales del lote/envío.
     - **Por Rubro / Lista:** Elegís el rubro (ej. *Pampero*, *Calzado*, *Taller Maipú*) y las unidades totales del envío.
   - **Vista previa instantánea:** Muestra el costo unitario exacto antes de guardar (ej.: *"$100.000 neto ÷ 80 unidades = +$1.250,00 / u"*).

#### Flujo 2 — Tablero de Rentabilidad Real dentro de Costos
Dentro de **Costos & Finanzas → Rentabilidad & Márgenes**, la pantalla se organiza en 4 zonas claras de una sola elevación plana:
1. **Barra de Controles y Estado de Resultados Real:**
   - Selectores de **Período** (Mes actual, Últimos 90 días, Histórico, o Mes específico), **Sucursal** y **Criterio de directos** (`Promedio ponderado del período` | `Último envío por capa`).
   - 4 indicadores principales con cifras tabulares (`tabular-nums`): **Ventas Reales Vinculadas**, **Margen Bruto Real** (`$` y `%`), **Gastos Indirectos del Período** (separados) y **Ganancia Neta Real** con texto explícito de cobertura de estructura.
   - **Aviso dedicado de "Ventas sin vincular"** (si existen en el período): tarjeta/panel desplegable separado mostrando cuántas líneas, unidades y monto de ventas reales no coincidieron con ningún artículo de las Listas de Precios, sin romper ni contaminar el cálculo de márgenes.
2. **Matriz de Costo Real Unitario por Producto:**
   - Tabla de alta densidad alineada a derecha para importes y porcentajes:
     `Artículo` | `Rubro / Proveedor` | `Costo Base` | `+ Directos/u` | `= Costo Real` | `Precio Venta` | `Ganancia Bruta Real` | `Mg. Real vs. Base`
   - Al hacer clic en cualquier fila se despliega el **desglose acumulativo por capas** (`Producto puntual` + `Proveedor` + `Rubro`), indicando fecha, transporte/concepto, si se descontó 21% IVA, unidades del envío y monto unitario exacto de cada gasto que compone el total.
   - Filtros interactivos: búsqueda por código/nombre, **Rubro**, **Proveedor**, **"Solo con costos directos imputados"** y **"Solo alertas margen real < 20%"**.
3. **Gastos Indirectos Separados & Comparativa de Transportes / Directos:**
   - **Izquierda:** Desglose completo de **Gastos Indirectos** agrupados por categoría (Fijos vs. Variables) y su incidencia porcentual sobre las ventas del período.
   - **Derecha:** Ranking de **Costos Directos por Transporte / Concepto, Proveedor y Rubro** (total neto computable, unidades transportadas y costo promedio por unidad).

### Identidad Visual y Criterios de Interfaz
- **Coherencia con Pampero Gran Mendoza:** Lienzo cálido neutro `#F5F2EC`, superficies planas `#FFFFFF` con borde `#DCD4C9`, tipografía principal `#18231C` y acento `#FDB813` / `#B9522F` (regla 60-30-10) preservando la barra lateral unificada.
- **Rigor numérico y legibilidad:** `font-mono tabular-nums` en todas las cifras financieras y porcentuales, alineación derecha en columnas numéricas, metadatos sin cápsulas decorativas (texto limpio separado por `·`), y alertas de rentabilidad acompañadas siempre por ícono + texto descriptivo.
- **Estados completos:** Vista poblada con datos reales, estado vacío guiado cuando aún no hay gastos directos imputados, sección clara para ventas sin vincular y filtros instantáneos en cliente.

---

## 3. Decisiones Clave de Producto y Trade-Offs

- **Acumulación Aditiva por Capas (`Rubro + Proveedor + Producto`)**
  - *Enfoque elegido:* Evaluar cada capa de imputación directa por separado (aplicando promedio ponderado o último envío dentro de cada capa) y sumar todas las capas que aplican al artículo.
  - *Por qué:* Permite combinar sin fricción un flete general del proveedor con un costo puntual de bordado o transporte especial de un artículo concreto, sin que uno borre al otro.

- **Descuento Opcional de 21% IVA por Gasto Directo**
  - *Enfoque elegido:* Guardar `excludeVat21` junto al monto original facturado, calculando el monto computable neto (`amount / 1.21`) al momento de imputar.
  - *Por qué:* El monto contable pagado en caja/gastos sigue coincidiendo al centavo con la factura real, mientras que el análisis unitario de rentabilidad descuenta el 21% solo en los comprobantes donde corresponde comparar contra precios sin IVA.

- **Aislamiento Seguro de "Ventas sin vincular"**
  - *Enfoque elegido:* Emparejar ventas reales primero por código exacto normalizado y luego por nombre normalizado contra las Listas de Precios; las líneas sin coincidencia se excluyen del costo base y se reportan aparte con su detalle completo.
  - *Por qué:* Evita márgenes falsos del 100% (cuando faltaría costo) y te da visibilidad inmediata de códigos viejos o descripciones manuales que conviene normalizar.

---

## 4. Arquitectura Técnica y Estrategia de Datos

### Diagrama de Flujo y Componentes
```
┌────────────────────────────────────────────────────────────────────────────┐
│                     FUENTES DE DATOS EN TIEMPO REAL                        │
├──────────────────────┬───────────────────────┬─────────────────────────────┤
│  Gastos & Facturas   │   Listas de Precios   │  Ventas Reales Detalladas   │
│  (Directo/Indirecto  │  (Costo Base, Rubro,  │  (Código, Detalle, Cant.,   │
│   + IVA 21% + Capas) │   Proveedor, Precios) │   P. Unitario, Sucursal)    │
└──────────┬───────────┴───────────┬───────────┴──────────────┬──────────────┘
           │                       │                          │
           ▼                       ▼                          ▼
┌────────────────────────────────────────────────────────────────────────────┐
│              MOTOR PURO DE COSTEO REAL (Lógica desacoplada)                │
│  1. Separa egresos en Directos (computables c/ o s/ IVA 21%) vs Indirectos │
│  2. Calcula $/u = Monto Computable ÷ Unidades del Envío en cada gasto      │
│  3. Acumula capas ADITIVAS por producto: Producto + Proveedor + Rubro      │
│     (con modo Promedio Ponderado del período o Último Envío por capa)      │
│  4. Cruza Ventas Reales por código/nombre → Vinculadas vs "Sin vincular"   │
│  5. Calcula Margen Bruto Real (-) Gastos Indirectos = Ganancia Neta Real   │
└──────────────────────────┬──────────────────────────┬──────────────────────┘
                           │                          │
                           ▼                          ▼
┌────────────────────────────────────┐  ┌────────────────────────────────────┐
│   CARGA EN COSTOS Y FACTURAS       │  │ TABLERO DE RENTABILIDAD REAL       │
│  · Selector Directo / Indirecto    │  │ · Estado de Resultados Real        │
│  · Tilde "Descontar 21% IVA neto"  │  │ · Panel aparte "Sin vincular"      │
│  · Imputador: Producto/Prov./Rubro │  │ · Matriz Costo Real + Desglose     │
│  · Traspaso automático Fact.→Gasto │  │ · Indirectos Separados & Fletes    │
└────────────────────────────────────┘  └────────────────────────────────────┘
```

### Modelo de Datos (Retrocompatible con Firestore)
- **Gasto y Factura de Costos (campos opcionales):**
  - `costNature`: `'directo' | 'indirecto'` (históricos sin campo se interpretan como `'indirecto'`).
  - `directAllocation`: presente cuando `costNature === 'directo'`:
    - `scope`: `'products' | 'supplier' | 'sector'`
    - `excludeVat21`: booleano opcional (`true` → usa `amount / 1.21` como monto neto computable).
    - `computableAmount`: monto efectivo usado para el reparto (`excludeVat21 ? amount / 1.21 : amount`).
    - `totalUnits`: unidades totales del envío (`> 0`).
    - `unitCost`: costo directo unitario (`computableAmount / totalUnits`).
    - `transportOrConcept`: etiqueta opcional (ej. nombre del transporte o servicio).
    - `supplierName` (cuando `scope === 'supplier'`), `sectorKey` (cuando `scope === 'sector'`), `products` (`priceItemId`, `code`, `name`, `units` cuando `scope === 'products'`).
- **Categoría de Costo:** `defaultNature`: `'directo' | 'indirecto'`.

### Validaciones y Pruebas
- **Validaciones en formularios:** Un gasto o factura marcado como `Directo` exige al menos un destino válido y unidades mayores a 0; calcula y previsualiza el neto (si aplica 21% IVA) y el `$/unidad` en tiempo real antes de guardar.
- **Sin doble conteo Factura ↔ Gasto:** Al pagar una factura directa se transfieren `costNature` y `directAllocation` al gasto vinculado; el motor ignora facturas que ya generaron un gasto pagado para no duplicar montos.
- **Cobertura de pruebas unitarias:** El motor puro verificará matemáticamente reparto por unidades, descuento de 21% IVA, acumulación aditiva de capas (`Proveedor + Producto + Rubro`), promedio ponderado vs. último envío, cruce de ventas reales con aislamiento de `"Sin vincular"`, y cálculo separado de Margen Bruto Real vs. Gastos Indirectos.
