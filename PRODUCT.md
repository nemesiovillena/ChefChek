# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Dos grupos; el usuario principal depende del módulo:

- **Gerencia** (propietario, administrador, jefe de cocina): costes, compras, albaranes, proveedores, recetas y escandallos, y Gestión (ventas, anulaciones, finanzas). Trabaja en el ordenador o el móvil, revisando cifras y tomando decisiones.
- **Personal de cocina y sala** (cocineros, camareros, cuentas compartidas de pase y cocina): ficha con PIN, rellena hojas SICTED, imprime etiquetas, sigue las tareas de producción y las notificaciones de Sala. Trabaja en la tablet de cocina o en su móvil (iPhone como app instalada), con prisa y con las manos ocupadas o sucias.

Si chocan, manda el dueño del módulo: Check-In, SICTED, etiquetas, tareas de producción y el panel compartido se diseñan para el personal; Gestión, albaranes, compras, artículos, proveedores y escandallos, para la gerencia.

## Product Purpose

ChefChek gestiona una cocina profesional de principio a fin: compras, recepción de mercancía, recetas y costes, producción, seguridad alimentaria (APPCC, alérgenos, etiquetado), calidad turística (SICTED) y personal (fichaje, turnos, ausencias). Éxito: los costes se conocen y son correctos, los registros legales aguantan una inspección o una auditoría, y el equipo lo usa a diario sin ayuda.

## Positioning

SaaS para vender a otros restaurantes. Warynessy es el primer cliente y el banco de pruebas: cada función se construye sobre la operación diaria y los datos reales de una cocina (albaranes leídos con IA, ventas del TPV Cuiner, personal que ficha de verdad). Multi-restaurante: cada uno tiene sus datos aislados y activa solo los módulos que necesita; cada persona ve lo que permite su rol.

## Operating Context

- Los albaranes se fotografían o suben y la IA lee las líneas; al confirmarlos se actualizan precios y se crean artículos nuevos.
- Conector con el TPV Cuiner: envía albaranes y recibe ventas y anulaciones.
- Impresoras térmicas Zebra (ZPL) para etiquetas, además de A4.
- Dispositivos compartidos en cocina y pase con cuentas compartidas; el personal se identifica con PIN.
- Salidas reales: informes de jornada para la Inspección de Trabajo, pack de auditoría SICTED, declaración de alérgenos según el Reglamento UE 1169/2011.

## Capabilities and Constraints

- Módulos por restaurante y roles por usuario (propietario, administrador, jefe de cocina, cocinero…).
- Los datos con valor legal o de auditoría son intocables: fichajes, hojas SICTED firmadas, registros APPCC y alérgenos. La interfaz nunca puede alterarlos sin avisar ni presentarlos de forma ambigua.
- Todo lo que usa el personal debe funcionar bien en la tablet de cocina y en el móvil.
- Las acciones destructivas siempre piden confirmación; no se pierde nada (existe papelera).
- Decisión abierta: idiomas de la interfaz. Hoy la app está en español; no se ha fijado como restricción permanente.

## Brand Commitments

- Nombre: ChefChek. Lema del README: «Control total de tu cocina».
- Voz: lenguaje sencillo y de cocina; nada de jerga técnica o informática en la interfaz.
- Iconos oficiales de alérgenos (.webp del proyecto), nunca emojis.

## Evidence on Hand

- Uso real en producción en Warynessy (datos, flujos, personal).
- No hay testimonios, lista de clientes, precios ni comparativas: no inventarlos.

## Product Principles

1. Diseñar para el dueño del módulo: rápido y táctil para el personal, denso y exacto para la gerencia.
2. Los registros legales son sagrados: claros, inalterables una vez firmados y nunca ambiguos.
3. Hablar el idioma de la cocina, no el del software.
4. Números correctos antes que números bonitos: cada coste y cada precio se puede rastrear hasta su origen.
5. Primero para una cocina real; generalizar para otros restaurantes sin romperla.

## Accessibility & Inclusion

Las pantallas del personal se usan de pie, con prisa, en tablets compartidas, en una cocina luminosa y con ruido: zonas táctiles grandes, legibles a un brazo de distancia y sin depender de la precisión del puntero.
