---
title: "Inventario fácil con el móvil"
description: "Contar cada almacén por baldas, estilo contador de platos, varias personas con su nombre, cajas y unidades sin confusión y escáner de código de barras; QR opcional"
status: in-progress
priority: P2
branch: "develop"
tags: [inventario, almacenes, movil, codigo-de-barras, qr, zebra]
blockedBy: []
blocks: []
created: "2026-12-21T17:54:30.481Z"
createdBy: "ck:plan"
source: skill
---

# Inventario fácil con el móvil

Informe y plan. No hay código cambiado. Revisado el 21/12 con dos rondas de respuestas del usuario.

## Decisiones del usuario (21/12)

- Un artículo puede estar en **varios almacenes** (vino y Coca-Cola en General y Barra; chipirones sucios en Congelador General y limpios en Congelador 2).
- La ubicación es **almacén + número de balda**.
- Cada persona cuenta **desde su móvil con su cuenta**, y se ve **su nombre** en lo que contó. Cualquiera con acceso a Almacenes puede contar.
- La pantalla tiene que parecerse al **contador de platos**.
- **Miedo a confundir cajas con unidades** → hay que impedirlo.
- **Escanear el código de barras del envase** para encontrar el artículo → entra en el plan.
- Etiquetas, si se hacen, en la **Zebra** de cocina. Hoy no hay QR impresos.
- Las baldas se numeran **dentro de cada almacén** («General · balda 1» y «Barra · balda 1» son distintas). Cada inventario muestra solo las baldas de su almacén.
- **Librería de cámara aprobada** para el escáner (fase 3).
- **Solo el código de barras del artículo.** No se guarda el de la caja.
- **Inventarios a medias el día del despliegue** de la fase 1: siguen abiertos y lo ya contado pasa solo al sistema nuevo, a nombre de quien abrió el inventario.

## Veredicto

1. **Contar por baldas** con tarjetas como el contador de platos, varias personas a la vez, cada recuento con su nombre y **sumados, sin pisarse**. Hoy, si dos cuentan lo mismo, el segundo borra al primero.
2. **Cajas y unidades en dos campos separados** («Cajas de 24 latas [2] + Latas sueltas [5] = 53 latas»), con aviso si el número parece de la otra unidad. Se quita el selector actual, que se queda cambiado sin que se note.
3. **Escanear el código de barras del envase** para ir directo al artículo. Sin etiquetas. Necesita una librería nueva (iPhone no trae lector).

Con eso el inventario queda resuelto. El **QR propio** (fases 4-6) pasa a ser solo para consultar o corregir un artículo suelto fuera del inventario. Además, el escáner de la fase 3 también lee QR. **Recomendación: no hacerlo hasta usar las fases 1-3.**

## Fases

| # | Fase | ¿Hace falta? | Tamaño |
|---|------|--------------|--------|
| 1 | [Recuento por balda, estilo contador de platos, con nombre](./phase-01-recuento-por-balda-con-nombre.md) | **Hecha, en producción (#880, release #888)** | Media-grande (migración aditiva) |
| 2 | [Cantidad sin confusión entre cajas y unidades](./phase-02-cantidad-sin-confusion-cajas-y-unidades.md) | **Hecha, en producción (#882, release #888)** | Media |
| 3 | [Escanear el código de barras para buscar](./phase-03-escanear-codigo-de-barras-para-buscar.md) | **Hecha, en producción (#885, release #888)** | Media |
| 4 | [Enlace QR y ficha de stock](./phase-04-enlace-qr-y-ficha-de-stock.md) | Opcional | Pequeña |
| 5 | [Recuento rápido desde la ficha](./phase-05-recuento-rapido-desde-la-ficha.md) | Opcional, con la 4 | Media |
| 6 | [Etiquetas QR en la Zebra](./phase-06-etiquetas-qr-en-la-zebra.md) | Opcional, con la 4 | Pequeña |

Orden: 1 → 2 → 3. Las fases 1 y 2 pueden salir juntas a producción: la tarjeta nueva y el diálogo de cantidad son la misma pantalla.

## Cómo se hará el inventario (fases 1-3)

1. Antes: confirmar los albaranes pendientes, para que lo que figura sea real.
2. **Almacenes e inventario → Inventarios**: abrir uno por almacén (General, Barra, Congelador 2…). Cada persona lo abre en su móvil con su cuenta.
3. La pantalla sale como el contador de platos: **grupos «Balda 1», «Balda 2»…** con su contador de pendientes. Repartíos por baldas o por almacenes.
4. Tocar un artículo, o **escanear su código de barras**, abre el diálogo: cajas por un lado, sueltas por otro, y el total en grande con la unidad escrita. Si el número parece de la otra unidad, la app avisa.
5. La tarjeta muestra quién contó qué: «Ana 2 cajas + 5 latas · Luis 12 latas = 65». Lo de cada persona se suma. Si alguien se equivoca, borra su línea.
6. La primera vez, al contar, se apunta la balda de cada artículo. El siguiente inventario ya sale ordenado.
7. **Cerrar inventario**: el stock de ese almacén pasa a ser lo contado. Lo no contado no se toca.

## Criterios de aceptación (fases 1-3)

- Cada almacén sale agrupado por sus baldas, con el aspecto del contador de platos.
- Dos personas cuentan el mismo artículo → se suman, con el nombre de cada una.
- Contar en cajas o en unidades no puede dar un total equivocado sin que se vea: dos campos con nombre, total visible y aviso.
- Escanear el EAN de un envase abre ese artículo en el inventario. Un código desconocido se puede asignar al momento.

## Preguntas abiertas

1. **(Solo si se hace el QR, fase 5.)** Escaneas el QR de las Coca-Colas en Barra, cuentas 8, el sistema dice 12 y no hay ningún inventario de Barra abierto. **A (recomendado):** se corrige a 8 al momento y queda en el historial. **B:** no deja corregir hasta abrir un inventario de Barra.
