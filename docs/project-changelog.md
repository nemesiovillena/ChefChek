# ChefChek - Project Changelog

## Overview
SaaS multi-tenant modular para gestión de cocinas profesionales con API-first architecture.

**Version:** 0.2.0
**Status:** Development
**Backend:** NestJS + Prisma + PostgreSQL (84 modelos, 30 módulos)
**Frontend:** Next.js 16.2.6 + React 19.2.4 (implementado, compila)

---

## 2027-01-02: La fecha de Hojas de hoy sigue a la jornada

- De 0:00 a 3:00, Hojas de hoy mostraba en la cabecera la fecha del día nuevo, aunque las hojas y las marcas seguían siendo del día anterior. Ahora la fecha es la de esas hojas. La hora de corte no cambia. Sin migración.

---

## 2027-01-01: Horas de más y de menos por semanas

- Registro de jornada e Informes de jornada comparan cada semana, de lunes a domingo, con las horas pactadas. El saldo del mes suma esas semanas y descuenta las que no llegan. En una semana partida entre dos meses, cada día cuenta en el suyo y las horas pactadas se reparten según los turnos del planificador.
- Antes se repartían las horas semanales entre los días naturales del mes, y el resultado no coincidía con la cuenta por semanas.
- El PDF lista las semanas y el Excel lleva una hoja **Semanas**. Las hojas de horas ya aprobadas no cambian. Sin migración.

---

## 2026-12-31: Corregir el contador de platos desde el inventario

- Al apuntar un plato elaborado, si lo contado (en este almacén y en los demás estos días) no coincide con su contador, se pregunta si se quiere corregir. La cifra se puede cambiar antes de confirmar y queda en el historial como Recuento. Sin migración.

---

## 2026-12-30: Los platos hechos salen en el inventario de su congelador

- El contador de platos de una receta tiene **Se guarda en**. El plato hecho sale en el recuento de ese almacén, en Platos elaborados, con lo que marca su contador, aunque sea 0.
- Migración aditiva: `portion_counters.storageWarehouseId`.

---

## 2026-12-30: «No se guarda aquí» al contar un artículo

- La ventana del recuento de un artículo permite decir que no se guarda en ese almacén y elegir dónde va, sin salir a **Quitar lo que no va aquí**. No sale si ya está contado. Sin migración.

---

## 2026-12-28: Inventario guiado y artículos que no van en un almacén

- Almacenes → Inventarios muestra qué almacenes faltan por contar, con el predeterminado al final. Ya no se elige entre reparto y ajuste: es **Primer recuento** si el almacén no se ha contado nunca y **Recuento normal** si ya se contó. Antes de empezar se ve qué pasará con un artículo real.
- **Quitar lo que no va aquí**: desde el recuento se marcan varios artículos y se dice en qué almacén van, o «No lo sé todavía». Estos quedan en Dónde se guarda → **Artículos sin sitio**.
- Los negativos se explican («Sin constar aquí»), se apuntan a 0 con **No queda nada** y se avisa de ellos al cerrar.
- Migración aditiva: `products.storageUndecided`. Endpoints `GET /v1/almacenes/inventarios/almacenes` y `POST /v1/almacenes/inventarios/:id/no-se-guardan-aqui`.

---

## 2026-12-28: El pedido queda enviado al abrir WhatsApp

- «Abrir WhatsApp» y «WhatsApp Web» marcan el pedido como **Enviado**. «No lo he enviado» lo devuelve a Borrador mientras no tenga albarán vinculado, sin necesitar un administrador.
- «Marcar enviado» ya no exige abrir WhatsApp antes.
- Endpoint `PATCH /v1/compras/pedidos/:id/deshacer-envio`. Sin migración.

---

## 2026-12-28: Platos compartidos dentro de un menú

- Cuiner → Platos → «En menús»: para cada menú se dice qué receta sale de cada plato y para cuántas personas es una ración. Cuiner manda uno por comensal, a 0 €, y con el mismo código que en la carta.
- Migración aditiva: tabla `cuiner_menu_dish_shares`.

---

## 2026-12-27: Las ventas gastan primero lo ya hecho

- Al descontar ventas de Cuiner, las raciones contadas como elaboradas en el último inventario se gastan antes que los ingredientes, también dentro de otros platos. Cuiner → Ventas lo muestra en «Sale de lo ya hecho».
- Un inventario abierto con solo platos elaborados también detiene el descuento.

---

## 2026-12-23: Ayuda por módulo

- **Herramientas → Ayuda**: una guía por módulo, con buscador. Solo salen las de los módulos activos que la persona puede abrir (la misma regla que el menú, `use-visible-nav.ts`).
- Enlace «Ayuda» junto al título de las pantallas que usan `PageHeader`, entre ellas Almacenes y Cuiner.
- Los textos están en `frontend/src/features/help/guides/`. La comprobación «Ayuda al día» de GitHub falla si un PR cambia pantallas o módulos sin tocar su guía; un módulo nuevo en el menú sin guía hace fallar `e2e/ayuda-por-modulo.spec.ts`.

---

## 2026-12-23: Platos elaborados en el inventario

- El recuento de cada almacén incluye platos elaborados, por raciones o por kilos ya hechos, valorados con el coste de su receta. El valor queda fijo al cerrar.
- Propone los que tienen contador de platos o etiquetas sin retirar y avisa de lo ya contado en otro almacén. No mueve el stock de los ingredientes.

---

## 2026-12-23: La mercancía entra en el almacén al recibirla

- «Mercancía recibida» suma las cantidades al stock; la confirmación de oficina fija precios y lotes y mueve solo diferencias.
- Lo recibido antes de contar un artículo no se suma de nuevo, y lo que llega a medio contar se conserva al cerrar el inventario.

---

## 2026-12-23: Stock al día con las ventas de Cuiner

- **Enlazar platos**: Cuiner → Platos → «Por enlazar» propone receta o artículo para cada plato, bebida o extra vendido. Sustituye al enlace rápido por marca.
- **Descuento automático** de las ventas a las 5:30 y a las 18:30, opcional por cliente. No resta lo vendido antes del último recuento y espera si hay un inventario a medio contar.
- **Inventario por almacén**: cada almacén se cuenta con sus artículos, también desde su propia lista.
- Ver `almacenes-inventario-ventas-user-guide.md`.

---

## 2026-10-13 — Check-In, Turnos y Portal del empleado (módulos `check-in`, `turnos`, `rrhh`)

- **`check-in`**: fichaje personal, kiosco (contraseña de Equipo o PIN) y sin conexión; registro de jornada inalterable con correcciones documentadas, hojas de horas e informes para la Inspección.
- **`turnos`** (depende de `check-in`): ausencias, vacaciones, bajas y festivos; planificador semanal con arrastrar y soltar, plantillas, copia de semana y publicación; avisos legales al planificar, coste estimado y plan frente a real.
- **`rrhh`** (depende de `check-in`): "Mi espacio", cambio de datos personales con aprobación, bandeja única de solicitudes y documentación laboral con acuse de lectura y caducidad.
- Modelos nuevos (aditivos): `Employee`, `TimePunch` y derivados, `Absence`, `Shift`, `EmployeeRequest`, `EmployeeDocument`, `EmployeeDocumentAck`, entre otros. Las tablas de evidencia llevan trigger `forbid_mutation` y están en `EVIDENCE_TABLES` del backup.
- Fuera de alcance: nóminas, prenómina y reclutamiento.
- Ver `check-in-user-guide.md`, `check-in-guia-inspeccion.md` y `pdr-modulo-check-in.md`.

---

## 2026-09-01 — Sistema de Etiquetado de Alimentos (módulo `etiquetado`)

- Nuevo módulo `etiquetado` (`defaultEnabled: false`, secciones `etiquetado` / `etiquetado.emit`): emite e historifica etiquetas de cocina con trazabilidad para platos elaborados (desde receta) y artículos manipulados (desde artículo + lote de proveedor).
- Modelos nuevos `FoodLabel` + `FoodLabelIngredientLot` (aditivos). Columnas de conservación/vida útil nullable en `Recipe` y `Product`, editables en sus modales.
- Nº de lote autogenerado `PREFIJO-DDMMAA-NN`; consumo preferente calculado (elaboración + vida útil, override por etiqueta).
- PDF con pdfkit: térmica 57×40 / 57×32 + A4 rejilla (70×37 y 63,5×38), QR a la ficha pública.
- Ficha pública `/e/[qrToken]` (Server Component, sin login) — ficha completa salvo el nombre del responsable (iniciales). Endpoint backend público con rate-limit propio.
- Botón "Etiquetar" en la fila de Recetas y en el pie del modal de Artículo.
- Ver `food-labeling-system.md`.

---

## Estado real — 2026-08-10 (Órdenes de Producción: receta decoupled)

- **ProductionOrder contrato actualizado**: `recipeId`, `recipeName`, `quantity`, `unit` ahora son opcionales. `title` (texto libre obligatorio) identifica la orden, sustituyendo `recipeName` como identificador principal. Nuevo campo `description` opcional.
- **Flujo de creación simplificado**: Se retiró por completo la reserva de stock y chequeo de disponibilidad de ingredientes al crear orden (operaciones descargadas al módulo Recetas). Sin dependencia de `WarehousesService` ni `convertToProductReferenceUnit`.
- **Mise en Place**: Genera hojas solo si hay receta vinculada. Sheet captura `orderTitle` (obligatorio) y campos opcionales de receta. Si no hay receta, items=[], checklists básicos solo.
- **Asignación de zona**: `determineRequiredZone` maneja órdenes sin receta usando zona por defecto.
- **Documentación actualizada**: `production-control-system.md`, `mise-en-place-management.md`, `work-batch-architecture.md` reflejan contrato nuevo.

---

## Estado real — 2026-07-25 (precio pactado simplificado: Artículos ↔ Proveedores)

- **Endpoint nuevo**: `GET /api/v1/products/suppliers/:id/offers` — lista todas las ofertas (productos + precios pactados) de un proveedor con acceso multi-rol (ADMIN, USER, VIEWER).
- **UI Artículos** (tab "Proveedor y Stock"): 
  - Nuevo botón "usar precio actual" (1-clic) junto al editor manual de precio pactado — guarda directo sin confirmación intermedia.
  - Nombre de proveedor ahora es clickable y abre ficha de proveedor (modal).
- **UI Proveedores**:
  - Reemplaza el patrón "expandible oculto" por una ficha de proveedor en modal centrado.
  - Dos pestañas visibles: "Precios pactados" (nuevo — lista productos con `agreedPrice` editable/limpiable, VIEWER en modo solo-lectura) y "Productos e histórico" (existente).
  - Reutiliza componente `AgreedPriceCell` en ambas interfaces.
- **Decisiones de alcance (confirmadas con usuario)**:
  - Sin ruta nueva `/dashboard/proveedores/[id]` — modal/drawer reutilizado.
  - Sin exportación masiva de precios pactados.
  - Sin edición masiva de ofertas.
- **Documentación**: API endpoint en `docs/api-documentation.md`; modelo `ProductSupplierOffer` con campo `agreedPrice` documentado en `docs/product-data-model.md`.

---

## Estado real — 2026-07-17 (modelo Lot para trazabilidad de albaranes)

- **Modelo `Lot`** (tabla `lots`): nuevo modelo Prisma 100% aditivo que captura un
  número de lote (`lotNumber`) por línea de albarán recibida (granularidad = evento
  de recepción, no acumulado). Contiene: `id, tenantId, productId, albaranLineId
  (FK única), lotNumber, quantity, warehouseId?, supplierId?, receivedAt, notes?`
  (expiryDate reservado, sin captura UI aún). Especificado en PDR `docs/pdr-modulo-compras.md`.
- **StockMovement.lotId** (FK opcional, `SetNull`): enlaza cada movimiento de
  entrada de mercancía (`ENTRY`) al lote que lo originó (trazabilidad real).
- **Wiring en flujos de albarán**: un registro `Lot` se crea al confirmar un
  albarán (OCR y manual) con líneas que incluyen número de lote. Ambos flujos
  usan el servicio compartido `LotService`.
- **Fix OCR microservice** (`document_processor.py`): se descartaban `lot`,
  `article_number`, `vat_percent`, `price_with_vat` al construir respuesta de IA
  (keyError en formato prompt, imagen binarizada vs original). Corregido.
- **UI**: columna "Lote" editable en tabla de líneas (`dashboard/albaranes/[id]`),
  input de lote en alta manual de línea y en albarán 100% manual (`dashboard/compras`).
- **Modelos Prisma**: 84 (era 83, +1 nuevo `Lot`).
- **Fuera de alcance (YAGNI)**: consumo/decremento de `Lot.quantity` por receta,
  impresión de etiquetas, integración con módulo APPCC existente — infraestructura
  lista para construirse cuando se aborde cada módulo.
- **Tests backend**: 1488 tests / 95 suites (95/95 verdes, sin regresiones).

---

## Estado real — 2026-07-15 (módulo Compras completo, sprints 0-7)

- **Módulo Compras** activable por tenant desde superadmin (igual que el resto):
  pedidos a proveedores, listas de compra (checklist), envío multicanal
  (wa.me + SMTP por tenant + tel: + PDF), conciliación pedido↔albarán, precios
  pactados con detección/notificación de desviaciones, catálogos/tarifas de
  proveedor con extracción por IA (revisión humana obligatoria, nunca escribe
  sin aplicar), comparativa de proveedores con activación de oferta por local,
  programación de pedidos (`@nestjs/schedule`, genera BORRADOR + notificación,
  nunca envía solo) y analítica (top-20 gasto, por proveedor, evolución de
  desviaciones, comparativa de precios). Retira el prototipo roto `orders`.
  PDR: `docs/pdr-modulo-compras.md`; plan/sprints/informes: `plans/260714-1357-modulo-compras/`.
- **Modelos Prisma**: 83 (11 nuevos de Compras: `Location`, `PurchaseOrder`,
  `PurchaseOrderLine`, `PurchaseOrderEvent`, `PurchaseList`, `PurchaseListItem`,
  `PriceDeviation`, `CatalogImport`, `CatalogImportLine`, `OfferLocationSetting`,
  `PurchaseSchedule`). Todas las migraciones puramente aditivas (sin `DROP`),
  probadas sobre copia de la BD antes de aplicarse.
- **Tests backend**: 1475 tests / 94 suites; 263 tests/17 suites fallan —
  preexistentes al módulo Compras (mismo nº antes/después del cambio,
  verificado con `git stash`), no introducidos por este trabajo.
- **Bug de entorno corregido**: el microservicio OCR (`backend/ocr-microservice/`)
  llevaba corriendo con el entorno Python equivocado (`python_env`, sin SDKs de
  IA instalados) — cualquier extracción con IA fallaba con un error de módulo
  ausente en vez de un error real de la API. Corregido usando `venv` (el que
  aprovisiona `start.sh`).

---

## Estado real — 2026-06-29 (verificación contra `develop`)

- **Tests backend (unit)**: 1340 tests / 79 suites (todos verdes).
- **E2E backend**: 29/29 (Supertest, sin cambios).
- **Frontend hydration fix**: eliminado `useSyncExternalStore` de `auth.context.tsx`
  (la suscripción era un no-op y causaba SSR/client mismatch al usar sessionStorage
  como initializer de `useState`). Estado inicializado con valores server-safe (null/false);
  sessionStorage se lee en `useEffect` post-mount. Añadido `suppressHydrationWarning`
  al `<body>` en `layout.tsx` para silenciar modificaciones de extensiones de navegador.
- **Cobertura backend**: última medición formalizada 2026-06-04 (85.15%); revalidar.

---

## Estado real — 2026-06-28 (verificación contra `develop`)

Corrección de cifras desfasadas que aparecían en versiones previas de este
changelog y de `codebase-summary.md`:

- **Modelos Prisma**: 69 (no 33 ni 61 como decían versiones anteriores).
- **Módulos backend**: 26 directorios bajo `src/modules/`.
- **Frontend**: implementado y compilando (`next build` OK, 24+ rutas, 0 errores de tipo). No está "pending".
- **Auth**: Lucia Auth 3.2 session-based + RBAC operativo (migración JWT→Lucia completada en Fase 5).
- **CI**: verde en `develop` y `main` (Backend CI, Frontend CI, Release).
- **E2E backend**: 29/29 (Supertest).

La cifra "1003 tests / 85.15% coverage" corresponde a la medición del
2026-06-04; revalidar antes de citarla. Detalle actualizado en
`docs/codebase-summary.md`.

---

## Phase 1: Module Activation ✅ Completed
**Date:** 2026-05-28
**Status:** Complete

### Changes
- Activated `RecipesModule` with TipTap integration and recursive cost calculation
- Activated `MenusModule` with section-based structure and aggregated costs
- Activated `TechnicalSheetsModule` with PDF generation (pdfkit)
- Updated `backend/src/app.module.ts` with all module imports

### Key Features
- Recipe cost calculation with ingredient recursive evaluation
- Menu cost aggregation from recipes
- Allergen cascade propagation (ingredients → recipes → menus)
- Technical sheet PDF parametrization

### Files Modified
- `backend/src/app.module.ts`
- `backend/src/modules/recipes/*.ts`
- `backend/src/modules/menus/*.ts`
- `backend/src/modules/technical-sheets/*.ts`

---

## Phase 2: Prisma Schema Completion ✅ Completed
**Date:** 2026-05-29
**Status:** Complete

### Changes
- Added missing models: `Supplier`, `Stock`, `Configuration`, `Category`, `UnitConversion`, `DocumentTemplate`
- Added performance indexes on: `tenantId` (all models), `email` (User), `slug` (Menu, Recipe), `name` (Product, Category)
- Created migration: `add_missing_models_and_indexes`
- Regenerated Prisma client with updated types

### Schema Statistics
- **Total Models:** 33
- **Core Multi-tenancy:** Tenant, User, Session
- **Escandallos:** Product, Recipe, RecipeIngredient, RecipeAllergen, Menu, MenuSection, MenuItem, RecipeTranslation
- **Production:** WorkBatch, ProductionOrder, MiseEnPlaceSheet, MiseEnPlaceItem, TaskAssignment, ProgressTracking
- **APPCC:** AppccRecord, TemperatureLog, CleaningPlan, PestControl, ReceivingRecord
- **Almacenes:** Warehouse, Stock, StockMovement, Inventory, InventoryItem
- **Digital Menu:** DigitalMenuConfig, MenuScan
- **Knowledge:** KnowledgeCategory, KnowledgeArticle, KnowledgeVersion, KnowledgeTag, KnowledgeArticleTag
- **Dashboard:** DashboardMetric, DashboardAlert

### Files Modified
- `backend/prisma/schema.prisma`
- `backend/src/modules/products/products.service.ts`

---

## Phase 3: Almacenes Module ✅ Completed
**Date:** 2026-05-29
**Status:** Complete

### Changes
- Created complete warehouse management module
- Implemented stock control with theoretical vs real stock
- Added stock movements (ENTRANCE, EXIT, ADJUSTMENT)
- Implemented physical inventory system with comparison
- Added low stock alerts configuration

### Features
- CRUD operations for warehouses (name, location, capacity, conservation zone)
- Stock reservations for orders
- Stock movement history with filters
- Inventory difference generation
- Conservation zone tracking (AMBIENT, REFRIGERATED, FROZEN)

### Files Created
- `backend/src/modules/almacenes/almacenes.module.ts`
- `backend/src/modules/almacenes/almacenes.controller.ts`
- `backend/src/modules/almacenes/almacenes.service.ts`
- `backend/src/modules/almacenes/dto/almacenes.dto.ts`

---

## Phase 4: Conocimiento (Wiki) Module ✅ Completed
**Date:** 2026-05-30
**Status:** Complete

### Changes
- Created wiki system for operational procedures
- Implemented TipTap editor for rich content articles
- Added category hierarchy with parent/children relationships
- Implemented article versioning with automatic snapshots
- Added tag management with many-to-many relationships

### Features
- Article CRUD with TipTap JSON content
- Category tree structure
- Automatic version creation on edit
- Full-text search capability
- Tag-based article organization

### Files Created
- `backend/src/modules/conocimiento/conocimiento.module.ts`
- `backend/src/modules/conocimiento/conocimiento.controller.ts`
- `backend/src/modules/conocimiento/conocimiento.service.ts`
- `backend/src/modules/conocimiento/dto/conocimiento.dto.ts`

---

## Phase 5: Lucia Auth Migration ✅ Completed
**Date:** 2026-06-04
**Status:** Complete

### Changes
- Migrated from JWT to Lucia Auth v3.2.2 with PrismaAdapter
- Implemented session management in database
- Created granular RBAC system with detailed permissions
- Added secure session cookies (HttpOnly, Secure, SameSite: lax)
- Implemented multi-session support

### Features
- **LuciaAuthService:** Session lifecycle management (create, validate, invalidate, refresh)
- **SessionService:** CRUD operations for user sessions
- **PermissionsService:** Granular RBAC with dynamic permission checks
- **AuthGuard:** Uses SessionService for request validation
- **AuthService:** Session-based login/logout with bcrypt password hashing

### Files Created/Modified
- `backend/src/modules/auth/lucia-auth.service.ts`
- `backend/src/modules/auth/session.service.ts`
- `backend/src/modules/auth/permissions.service.ts`
- `backend/src/modules/auth/auth.service.ts` (updated)
- `backend/src/guards/auth.guard.ts` (updated)
- `backend/src/guards/permission.guard.ts` (created)
- `backend/src/guards/roles.guard.ts` (created)
- `backend/test/e2e/auth-flow.e2e-spec.ts`

---

## Phase 6: Digital Menu QR Module ✅ Completed
**Date:** 2026-05-30
**Status:** Complete

### Changes
- Created QR code generation system for digital menus
- Implemented public multilingual menu view
- Added allergen filtering complying with UE 1169/2011
- Built analytics tracking (scans, language usage, interaction types)
- Implemented customizable branding (colors, fonts, logo)

### Features
- QR code generation (mock URL-based approach)
- Public menu endpoints (bypass auth)
- Real-time allergen filtering
- Multilingual support with dynamic slugs
- Scan analytics with device detection

### Files Created
- `backend/src/modules/digital-menu/digital-menu.module.ts`
- `backend/src/modules/digital-menu/digital-menu.controller.ts`
- `backend/src/modules/digital-menu/digital-menu.service.ts`
- `backend/src/modules/digital-menu/dto/digital-menu.dto.ts`

---

## Phase 7: Ingesta (Telegram + OCR) ✅ Completed
**Date:** 2026-06-04
**Status:** Complete

### Changes
- Implemented Telegram bot integration with secure webhooks
- Created OCR service using Tesseract.js for document data extraction
- Built AI-powered product recognition service
- Implemented Bull-based processing queue for async operations
- Added cost recalculation in cascade on product updates

### Features
- **TelegramBotService:** Bot lifecycle, webhook management, user authorization
- **OcrAiService:** Document OCR with Tesseract.js, data extraction, confidence scoring
- **ProductRecognitionService:** AI-based product identification from extracted data
- **DocumentQueueProcessor:** Bull queue for async document processing
- Multi-format support (PDF, images)
- Automatic product creation on unknown items
- Cost recalculation triggers on product price updates

### Files Created
- `backend/src/modules/ingesta/ingesta.module.ts`
- `backend/src/modules/ingesta/ingesta.controller.ts`
- `backend/src/modules/ingesta/ingesta.service.ts`
- `backend/src/modules/ingesta/telegram-bot.service.ts`
- `backend/src/modules/ingesta/ocr-ai.service.ts`
- `backend/src/modules/ingesta/product-recognition.service.ts`
- `backend/src/modules/ingesta/document-queue.processor.ts`
- `backend/src/modules/ingesta/dto/ingesta.dto.ts`

---

## Phase 8: Dashboard Interactive Module ✅ Completed
**Date:** 2026-05-31
**Status:** Complete

### Changes
- Created comprehensive dashboard with KPIs and metrics
- Implemented cost trend analysis
- Added menu margin analysis with threshold warnings
- Built alert system with statistics
- Implemented alert resolution workflow

### Features
- Real-time KPI calculation (costs, margins, stock, alerts)
- Cost trend analysis with simulated data fallback
- Menu margin analysis with profit warnings
- Alert statistics by type and severity
- Configurable metrics and alerts

### Files Created
- `backend/src/modules/dashboard/dashboard.module.ts`
- `backend/src/modules/dashboard/dashboard.controller.ts`
- `backend/src/modules/dashboard/dashboard.service.ts`
- `backend/src/modules/dashboard/dto/dashboard.dto.ts`

---

## Phase 9: Sala (QR Scanner) Module ✅ Completed
**Date:** 2026-06-04
**Status:** Complete

### Changes
- Implemented QR validation and redirection system
- Created menu access tracking with analytics
- Built customer feedback collection system
- Added incident reporting workflow

### Features
- **QR validation:** Secure code verification, tenant isolation, menu lookup
- **Access tracking:** Scan analytics, language usage, interaction types
- **Feedback system:** Customer satisfaction scores, detailed comments
- **Incident reporting:** Real-time incident logging, severity classification, resolution tracking

### Files Created
- `backend/src/modules/sala/sala.module.ts`
- `backend/src/modules/sala/sala.controller.ts`
- `backend/src/modules/sala/sala.service.ts`
- `backend/src/modules/sala/dto/sala.dto.ts`

---

## Phase 10: Core Utilities Module ✅ Completed
**Date:** 2026-05-31
**Status:** Complete

### Changes
- Created global services shared across modules
- Implemented in-memory cache with TTL
- Added email service with HTML templates
- Created notifications service reusing Alert model

### Features
- **CacheService:** Map-based cache with 5-minute default TTL
  - `set(key, value, ttl?)` - store with optional expiration
  - `get(key)` - retrieve value
  - `delete(key)` - remove value
  - `clear()` - clear all values
  - `clearPattern(prefix)` - clear values matching pattern
  - `getStats()` - get cache statistics

- **EmailService:** Mock email service
  - Notification emails (INFO, WARNING, ERROR)
  - Alert emails with severity color coding
  - Welcome emails for new users

- **NotificationsService:**
  - Individual notifications
  - Bulk notifications by user roles

### Files Created
- `backend/src/modules/core/core.module.ts` (Global scope)
- `backend/src/modules/core/cache.service.ts`
- `backend/src/modules/core/email.service.ts`
- `backend/src/modules/core/notifications.service.ts`

---

## Phase 11: Testing and QA ✅ Completed
**Date:** 2026-06-04
**Status:** Complete

### Changes
- Fixed Jest configuration (CommonJS format, ESM transform for lucia/@oslojs)
- Created comprehensive test suite for all 12 modules
- Implemented E2E auth flow testing
- Achieved 85.15% test coverage (exceeds 70% target by 15.15%)

### Test Statistics
- **Test Suites:** 47 passing
- **Tests:** 1003 passing
- **Coverage:** 85.15% statements, 75.7% branches, 87.38% functions, 85.79% lines
- **Execution Time:** 11.83s

### Module Coverage Highlights
- Core (cache, email, notifications): 100% statements ✅
- Auth (Lucia, session, permissions): 84.33% statements ✅
- Products: 98.43% statements ✅
- Orders: 98.73% statements ✅
- Recipes: 91.25% statements ✅
- Production: 82.45% statements ✅
- Menus: 95.12% statements ✅
- Dashboard: 90.83% statements ✅

### Files Created/Modified
- `backend/jest.config.js` (fixed)
- `backend/test/setup.ts`
- Test files for all 12 modules (47 test suites)
- `backend/test/e2e/auth-flow.e2e-spec.ts`

---

## Phase 12: Documentation and Deployment ✅ Partial
**Date:** 2026-06-01
**Status:** In Progress (Swagger complete, remaining pending)

### Completed Changes
- **Swagger/OpenAPI Documentation:**
  - Configured Swagger in `backend/src/main.ts`
  - Added Swagger decorators to all controllers:
    - Core: tenants, auth, users
    - Business Logic: products, recipes, menus
    - Specialized: production, appcc, allergens, orders
    - New Modules: almacenes, digital-menu, dashboard
  - Swagger UI available at: http://localhost:3001/api/docs

### Swagger Documentation Details
- All endpoints documented with `@ApiOperation`, `@ApiResponse`
- Authentication configured with Bearer JWT
- API tags organized by module
- Parameters documented with `@ApiParam`, `@ApiQuery`, `@ApiHeader`
- Response codes and descriptions included

### Files Modified
- `backend/src/main.ts` (Swagger setup)
- All controller files (added Swagger decorators)

### Pending Documentation Tasks
- Create user guides and tutorials
- Write API usage examples
- Document authentication flow
- Create deployment guide
- Add environment variables documentation
- Document database backup strategies

---

## Current Project Status

### Completed Phases: 11/12 (92%)
- ✅ Fase 1: Module Activation
- ✅ Fase 2: Prisma Schema Completion
- ✅ Fase 3: Almacenes Module
- ✅ Fase 4: Conocimiento Wiki Module
- ✅ Fase 5: Lucia Auth Migration
- ✅ Fase 6: Digital Menu QR Module
- ✅ Fase 7: Ingesta Module (Telegram + OCR)
- ✅ Fase 8: Dashboard Interactive Module
- ✅ Fase 9: Sala Module (QR Scanner)
- ✅ Fase 10: Core Utilities Module
- ✅ Fase 11: Testing (85.15% coverage achieved)
- ✅ Fase 12: Documentation (Swagger complete, user guides pending)

### Backend Compilation Status
- **Errors:** 0
- **Warnings:** None
- **Status:** ✅ Compilation Successful
- **Tests:** 1003/1003 passing (47 suites)

### Database Status
- **Total Models:** 69 models (verificado 2026-06-28)
- **Multi-tenant:** All models isolated by tenantId
- **Seeded Data:** ✅ Complete (tenant, users, categories, suppliers, products, recipes, menus, sprints, tasks)
- **Performance:** Indexes on tenantId and frequently queried fields

### Key Technologies
- **Backend:** NestJS 10.x, TypeScript 5.x
- **Database:** PostgreSQL 14 with Prisma ORM v5.22.0
- **Authentication:** Lucia Auth v3.2.2 with session-based auth
- **RBAC:** Granular permissions system
- **Documentation:** Swagger/OpenAPI 3.0
- **Testing:** Jest with 85.15% coverage
- **Editor:** TipTap (rich content)
- **PDF Generation:** pdfkit, pdf-lib
- **QR Codes:** qrcode library
- **OCR:** Tesseract.js
- **Queue:** Bull (Redis-based)
- **Telegram:** Telegraf v4.16.3

---

## Next Steps

### Immediate Priorities
1. ✅ Fix Jest configuration to enable test execution - DONE
2. ✅ Database seeding with synthetic data - DONE
3. ⏳ Create user guides and API usage documentation (PENDING)
4. ⏳ Document deployment process and environment variables (PENDING)

### Quality Improvements
1. ✅ Achieve >80% test coverage - DONE (85.15%)
2. ✅ Implement E2E tests - DONE
3. ⏳ Add security audit (PENDING)
4. ⏳ Performance testing and optimization (PENDING)
5. ⏳ Frontend development (Next.js) (PENDING)

---

## Contributors
- ChefChek Team

## License
MIT

---

**Last Updated:** 2026-06-28
**Backend Version:** 0.2.0
**Documentation Version:** 0.2.0