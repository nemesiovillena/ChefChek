---
phase: 6
title: "Etiquetas QR en la Zebra"
status: pending
priority: P3
dependencies: [1, 4]
---

# Phase 6: Etiquetas QR en la Zebra

**Opcional**, va con la fase 4. La etiqueta muestra almacén y número de balda (fase 1).

## Overview
Imprimir en la Zebra de cocina las etiquetas para las baldas: nombre del artículo, almacén y ubicación, y el QR. Se imprime una tanda por almacén.

## Requirements
- Una etiqueta por artículo y almacén, con QR `/i/{productId}?a={warehouseId}`.
- Tanda filtrable por almacén (artículos con stock o con ubicación ahí) y por ubicación; también una etiqueta suelta desde la ficha.
- Nombre en grande, legible a un metro; almacén y ubicación debajo.
- Mismo tamaño de etiqueta y misma forma de enviar a la Zebra que el etiquetado de alimentos.

## Architecture
Reutilizar el etiquetado:
- Maquetación ZPL y ajuste de texto: `backend/src/modules/etiquetado/util/food-label-zpl-layout.util.ts` (`computeZplLayout`, `fitTextToField`).
- Cálculo del QR en ZPL de `backend/src/modules/etiquetado/services/food-label-zpl.service.ts`.
- Envío a la impresora y estado: el que usan `frontend/src/app/dashboard/etiquetado/[id]/page.tsx` y `zebra-ready-badge.tsx`.

```
GET /v1/almacenes/etiquetas-qr.zpl?warehouseId=&spot=
→ ZPL de N etiquetas → frontend lo envía a la Zebra como en Etiquetado
```

## Related Code Files
- Create: `backend/src/modules/almacenes/shelf-qr-labels-zpl.service.ts` (+ spec)
- Modify: `backend/src/modules/almacenes/almacenes.controller.ts`, `almacenes.module.ts`
- Modify: `frontend/src/app/dashboard/warehouse/components/inventory-tab.tsx` (botón «Imprimir etiquetas» con filtro)
- Modify: `frontend/src/app/dashboard/articulos/page.tsx:499` (el botón QR actual usa la misma URL o se retira; DRY)

## Implementation Steps
1. Servicio ZPL: nombre (2 líneas como mucho), almacén · ubicación, QR.
2. Endpoint con filtros y tenant.
3. Botón en Inventarios y en la ficha; envío con el cliente Zebra existente.
4. Test: N etiquetas → N bloques `^XA…^XZ` con la URL correcta.

## Success Criteria
- [ ] La Zebra de cocina imprime la tanda de un almacén.
- [ ] El QR impreso abre la ficha con ese almacén delante.
- [ ] Nombres largos no se salen.

## Risk Assessment
- La Zebra está en cocina y se imprime desde allí: comprobar que el envío funciona desde ese PC (antecedente: Zebra no detectada en KDSCOCINA).
- Frío y humedad despegan la etiqueta → usar etiqueta sintética o funda. Es material, no código.
