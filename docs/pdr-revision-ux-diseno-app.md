# PDR - Revisión de UX y diseño de app.chefchek.com

**Fecha**: 2026-12-15
**Estado**: Aprobado el alcance (las 8 fases) el 2026-12-15. Fases 0-6 en producción (release #869, 2026-12-16). Fase 7 implementada (rama `feat/ux-fase-7-lenguaje-acceso`). Decisiones cerradas: D6 = a (2026-12-16), D8 = a, D9 = a
**Prioridad**: Alta (fases 1-2), Media (3-5), Baja (6-7)
**Origen**: crítica Impeccable del 2026-12-15 (19/40 en Nielsen; 0 P0 · 6 P1 · 36 P2 · 13 P3)
- Informe completo: `.impeccable/critique/2026-12-15T16-16-53Z__app-chefchek-com.md`
- Evaluación A (diseño): `plans/reports/critica-a-diseno-261215-1706-app-chefchek-web-completa-report.md`
- Evaluación B (detector): `plans/reports/critica-b-detector-261215-1706-app-chefchek-web-completa-report.md`

Los IDs `F1…F55` remiten a la tabla «Todos los hallazgos» del informe. Este documento no cambia código: fija qué se va a cambiar, en qué orden y cómo se valida.

---

## Contexto

- Las superficies del personal (fichar, lista de cocina, SICTED, Raciones) están bien resueltas y se toman como referencia.
- Lo que baja la nota es la gerencia (Albaranes, Artículos, Recetas, Ajustes, Gestión) y el armazón común (cabecera, avisos, colores).
- Hay tres riesgos sobre registros y datos: el fichaje, confirmar un albarán y la merma desde una receta.
- Conviven dos generaciones de color: los tokens oscuros y los pasteles claros heredados. Los pasteles aparecen justo en los momentos de más riesgo.

**Límite de la evidencia**: la parte con sesión se revisó sobre el código (commit `3b72178d`) y con el detector a 1384 px. No se ha visto renderizado a 390×844 ni a 1024×768. La fase 0 lo cubre antes de tocar nada.

---

## Objetivos

1. Ningún registro legal ni cambio de precios o stock se produce sin una acción explícita y entendida.
2. Los avisos y los errores se leen y no deslumbran en el tema oscuro.
3. La navegación dice dónde estás, y el móvil del personal llega a Fichar, Hojas y Etiquetar en un toque.
4. Un solo vocabulario de estilo (los tokens de `docs/design.md`), vigilado por lint.
5. Textos en español de cocina, sin jerga de software.

**Métrica**: volver a pasar la crítica tras las fases 1-4, con objetivo ≥ 28/40 y 0 P1.

## Fuera de alcance

- Rediseño visual completo o nueva identidad (depende de la decisión D2).
- Cambios de backend salvo los necesarios: traducir los errores de validación (F28) y trazar las mediciones de SICTED (F8).
- Nuevas funciones (atajos de teclado completos, confirmación de albaranes por lotes): se anotan como ideas, no forman parte de esta PDR.

---

## Decisiones

Confirmadas por el usuario el 2026-12-15:
- **Alcance**: toda la PDR (fases 0-7), con un PR por fase. Orden: fase 0 y después fase 1 (registros y datos).
- **D1 = b**: las mediciones de SICTED siguen precargadas; se guarda si el valor se tocó y se muestra en el pack de auditoría.
- **D2 = a**: se mantiene la dirección de `docs/design.md` y solo se unifica su aplicación.
- **D3 = a** (2026-12-15): sin acción preseleccionada en el fichaje cuando hay dos o más posibles.
- **F59** (2026-12-15): `/fichar` en tema claro no era intencionado; sigue el tema guardado del panel.

Abiertas (se preguntan al llegar a su fase):

| ID | Decisión | Opciones | Recomendación |
|---|---|---|---|
| ~~D1~~ ✔ b | Mediciones de SICTED precargadas con el «valor habitual» (F8). **Lo decidiste tú; está en producción desde el release #722.** | a) Mantenerlo sin cambios · b) Mantenerlo y guardar si el valor se tocó, visible en el pack de auditoría · c) Que el valor habitual sea una sugerencia que hay que tocar | b): no cambia el uso diario y da trazabilidad ante un auditor |
| ~~D2~~ ✔ a | Dirección de `docs/design.md` («influida por herramientas de desarrollador», rótulos mono en mayúsculas), que choca con «idioma de cocina» de PRODUCT.md | a) Mantenerla y solo unificar · b) Ajustarla: menos rótulos mono, lenguaje de cocina | a) en esta PDR; b) como trabajo aparte |
| ~~D3~~ ✔ a | Fichaje (F1): cómo evitar una salida por error | a) Sin preselección cuando hay 2 o más acciones · b) Mantener la preselección y quitar el envío automático del PIN (toque en «Fichar salida») | a): un toque más solo cuando hay ambigüedad |
| D4 | Barra inferior del móvil según el rol (F14) | a) Por rol (personal: Inicio · Fichar · Hojas · Etiquetar · Más) · b) La misma para todos, con Fichar añadido | a) |
| D5 | Albaranes en escritorio (F24) | a) Tabla ordenable desde 1024 px y tarjetas en móvil · b) Mantener las tarjetas y añadir orden | a) |
| D6 | Login (F11) | a) «Restaurante» recordado en el dispositivo y acceso de plataforma en `/superadmin/login` · b) Solo cambiar los textos | a) |
| D7 | «Sprint» en el menú de cliente (F13) | a) Solo visible para superadmin · b) Quitarlo del todo | a) |
| D8 | Un inicio o varios (F36) | a) Dos modelos (personal y gerencia) que se adaptan al ancho · b) Mantener los cinco modos | a) |
| D9 | Rótulo «Calidad» sobre «SICTED» (detector) | a) Se queda como seña de identidad (design.md) · b) Quitarlo | a) |

---

## Fases y cambios previstos

### Fase 0: verificación en vivo (sin cambios) · HECHA 2026-12-15

Resultado: `plans/reports/verificacion-fase-0-261215-1732-pdr-revision-ux-diseno-app-report.md`. Producción (`eee6d136`) ya corrige F18, F25, F27 y F31, y en parte F2, F6, F7, F23, F32, F38 y F48. Nuevos: **F56 (P1)**, F57, F58 y F59 (por confirmar). F52 pasa a P3. Quitar de las fases siguientes lo que ya está arreglado.

- Con sesión en producción, revisar a 390×844, 1024×768 y 1440×900: inicio, albaranes (listado y líneas), recetas (modal), SICTED de hoy, fichar y cabecera.
- Confirmar F52 (cabecera desbordada a 1024 px), F35, F14 y F15 viéndolos en pantalla.
- Comprobar que producción coincide con el commit revisado (`3b72178d`).
- **Aceptación**: cada hallazgo de las fases 1-3 queda marcado como confirmado o descartado.

### Fase 1: registros y datos (P1) · IMPLEMENTADA 2026-12-15

| Hallazgo | Cambio | Ficheros |
|---|---|---|
| F56 | Inicio de gerencia entre 768 y 1279 px: las secciones se pisan. Limitar `min-h-0`/`flex-1` a `xl:` o añadir scroll propio desde `md:` | `app/dashboard/manager-list-screen.tsx:38,60,97` |
| F59 | `/fichar` aplica el tema guardado (helper común `lib/saved-theme.ts`) | `app/fichar/page.tsx`, `app/dashboard/layout.tsx` |
| F1 | Según D3: sin acción preseleccionada con 2 o más permitidas, o envío del PIN solo con un toque explícito | `frontend/src/app/fichar/page.tsx` |
| F2 | Ya en producción: resumen siempre visible y diálogo solo si hay subidas grandes o artículos nuevos (decisión existente: «un clic salvo que merezca una segunda mirada»). Queda el aviso persistente tras confirmar, que se resuelve con F4 | `albaranes/[id]/lineas/page.tsx` |
| F3 | Retirar Idioma y Moneda de Ajustes. Moneda «Euro (€)» en solo lectura | `dashboard/settings/page.tsx` |
| F5 | Merma de solo lectura en la receta, con el enlace «Cambiar en el artículo», o un aviso visible «Cambiará en N recetas» y su confirmación | `dashboard/recipes/page.tsx` |
| F8 | D1 = b: guardar por medición si el valor precargado se modificó y mostrarlo en el pack de auditoría | `sicted/components/sicted-run-checklist.tsx`, backend de SICTED (campo nuevo, migración aditiva) |

**Aceptación**: una prueba e2e por cada flujo (fichar con 2 acciones, confirmar albarán con resumen, merma). Ninguna acción irreversible sin un paso explícito.

### Fase 2: avisos, color y contraste (base para el resto)

| Hallazgo | Cambio |
|---|---|
| F4 | Rehacer `components/notification-system.tsx`: errores persistentes, éxito 5 s, `role="status"`/`role="alert"`, tokens, botón de cerrar de 44 px con `aria-label`, abajo en móvil y bajo la cabecera en escritorio |
| F6 | Componente `Notice` (`success / warning / error / info`) sobre tokens. Sustituir los pasteles empezando por albaranes, recepción, ajustes, `api-error` y `stock-badge` |
| F33 | Regla de lint que rechace `bg-(red\|green\|amber\|yellow\|blue)-(50\|100)` sin `dark:`, los grises de Tailwind y `text-[var(--…)]` en código nuevo. Migración por módulo |
| F12, F25, F27 | Contrastes: placeholder del login, contador ámbar, botón verde de confirmar → `bg-primary` |
| F49 | Regla global `:focus-visible` (`globals.css`) |
| F51 | Borrar `ui/confirmation-dialog.tsx` (sin uso). `ui/confirm-dialog.tsx` **sí se usa** (lo monta `useConfirm`): pasar sus colores a tokens en vez de borrarlo |
| F53 | Cambiar `#121212`/`#e5e2e1` fijos por `bg-background text-foreground` |

**Aceptación**: 0 pasteles sin variante oscura en `frontend/src` (lint en verde). Contraste ≥ 4,5:1 en textos y ≥ 3:1 en controles, medido con el comprobador de antislop.

### Fase 3: navegación y armazón

| Hallazgo | Cambio |
|---|---|
| F9 | Estado activo (`aria-current`) en el grupo de la cabecera y en la pestaña inferior |
| F13 | Reagrupar `nav-config.ts`: «Seguridad y calidad» (APPCC + SICTED), «Equipo» y «Fichajes» por separado, Sprint según D7, un icono por concepto y siempre «Ajustes» |
| F14 | Barra inferior según D4, «Dashboard» → «Inicio», entradas de «Más» de 48 px |
| F15, F16 | Campana en todos los anchos. Avisos como `button`/`Link`, hora relativa con fecha, la misma política de «marcar todas» que la tarjeta del inicio |
| F10 | Mapa de roles en español |
| F17, F18, F19 | Tema con `Sun`/`Moon` de Lucide sin rotación. Logo como `Link`, sin `h1`. Desplegables con el `DropdownMenu` de `components/ui` |
| F43 | Asistente flotante en estilo secundario, oculto en `/dashboard/asistente` y `/fichar` y donde haya acción fija abajo. «ChefChek» bien escrito |
| F52 | Logo de 20-24 px en la cabecera y un único «Menú» por debajo de xl (si la fase 0 lo confirma) |
| F55 | Encabezados correlativos (inicio h2→h3, SICTED h1→h2) |
| F37 | «Inicio», «tarjetas», «Panel de cifras» |

**Aceptación**: navegación completa con teclado (Tab, Escape, flechas). El personal llega a Fichar, Hojas y Etiquetar en un toque en el móvil. Sin desbordes a 1024 px.

### Fase 4: albaranes

| Hallazgo | Cambio |
|---|---|
| F7 | Un solo término: «Mercancía recibida» en el badge, el botón y el aviso |
| F20 | Acciones fuera del `Link` de la tarjeta (menú «⋯» de 44 px), siempre visibles en táctil, con tokens |
| F21 | Textos veraces: «Irá a la Papelera…». Revisar las 16 apariciones de «no se puede deshacer» |
| F22 | Tres estados vacíos: todo confirmado, sin resultados con «Limpiar filtros», sin datos |
| F23 | Etiquetas visibles «Desde» y «Hasta» |
| F24 | Según D5: tabla ordenable con `data-table-classes.ts` |
| F26 | Cabecera común en el detalle: «← Albaranes · Proveedor · Nº · Fecha · Estado» |

**Aceptación**: la e2e de albaranes pasa. Se borra con teclado y en táctil. Los textos coinciden en todo el flujo.

### Fase 5: formularios, validación y errores

| Hallazgo | Cambio |
|---|---|
| F28 | `exceptionFactory` en el `ValidationPipe` que traduzca los mensajes por regla y campo (backend) |
| F29 | Errores junto al campo y todos a la vez, con foco en el primero: SICTED y Etiquetado |
| F30 | Pasar el modal de receta a `components/ui/dialog`, con aviso de cambios sin guardar, `htmlFor` en las 15 etiquetas, radio de 10 px y Lucide |
| F31 | Precios de Artículos con nombre completo, ayuda táctil y el precio de referencia destacado |
| F45 | Componentes `PageLoading` (esqueleto) y `PageError` (con «Reintentar»), y «Cargando…» unificado |

**Aceptación**: ningún mensaje en inglés al forzar errores de validación. La pestaña de la receta funciona con teclado. Los campos tienen nombre accesible.

### Fase 6: coherencia visual e inicio

| Hallazgo | Cambio |
|---|---|
| F32 | `PageHeader` en todas las páginas (hoy son 28 `h1` propios) |
| F34 | Quitar los adornos y las teselas «no disponible» del inicio |
| F35 | Botones de tarea de 44 px con `aria-label` (o la fila de la lista de cocina) |
| F36 | Según D8 |
| F44 | Mayúscula solo al principio de la frase en toda la interfaz |
| F46 | Texto mínimo de 11 px |
| F48 | Quitar los subtítulos de relleno o cambiarlos por un dato útil |
| F54 | Matriz de rentabilidad: color en el encabezado o fondo tenue en vez de franja lateral |

### Fase 7: lenguaje y acceso · IMPLEMENTADA 2026-12-16 (D6 = a)

| Hallazgo | Cambio |
|---|---|
| F11 | Login según D6 |
| F38 | Una sola fuente para los menús de Gestión. «Rentabilidad de la carta» y pestañas con nombre de pregunta |
| F39 | «Lectura de albaranes»: «Básica, sin IA» o «Con IA» (no «Rápida / Precisa»: no hay pruebas de qué modelo lee mejor). Modelo y claves en bloques «Avanzado» plegados |
| F40 | Check-In: «Fichar desde este móvil» frente a «Tablet de fichaje para todo el equipo», con los enlaces de gestión agrupados |
| F41, F42 | Errores del kiosco en lenguaje llano. `role="status"` en la confirmación del fichaje |
| F47 | «Equipo de producción» y pestañas de 44 px |
| F50 | Plurales reales en SICTED |

---

## Dependencias y orden

- La fase 0 va antes que todo.
- La fase 2 (componentes `Notice` y avisos) va antes que las fases 4-6, que los reutilizan.
- Las fases 1 y 2 pueden ir en paralelo porque tocan ficheros distintos, salvo `albaranes/[id]/lineas/page.tsx`, que es de la fase 1 y luego de la 2.
- Las decisiones D1, D3 y D5-D8 bloquean sus filas, no la fase entera.

## Validación común

- Tras cada fase: typecheck, lint, e2e del módulo tocado y la puerta de entrega de antislop (UI y textos).
- Al terminar las fases 1-4: repetir `/impeccable critique` contra `https://app.chefchek.com/` con sesión y a 390, 1024 y 1440 px.

## Riesgos

- **Fase 2**: la migración de color es amplia (159 apariciones) y puede descuadrar pantallas. Se hace por módulo, con captura antes y después.
- **F1 y F8**: el personal ya tiene costumbres. Hay que avisarle del cambio y actualizar la ayuda de SICTED y del fichaje.
- **F28**: cambia el texto de los errores que devuelve la API. Hay que revisar si algún cliente compara textos de error.

## Preguntas sin resolver

- Las decisiones D4-D9.
- ¿Producción está en el commit `3b72178d`? Si no, la fase 0 debe volver a ubicar las líneas citadas.
