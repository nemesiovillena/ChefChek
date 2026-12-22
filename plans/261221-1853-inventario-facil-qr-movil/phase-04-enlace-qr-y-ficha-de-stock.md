---
phase: 4
title: "Enlace QR y ficha de stock"
status: pending
priority: P3
dependencies: []
---

# Phase 4: Enlace QR y ficha de stock

**Opcional.** Hacer solo si, tras usar las fases 1-3, se quiere consultar o corregir artículos sueltos sin abrir el inventario. El escáner de la fase 3 ya lee QR, así que esta ficha también puede abrirse desde él.

## Overview
Que el QR pegado en una balda, leído con la cámara normal del móvil, abra la ficha del artículo con el stock de cada almacén y el de esa balda ya destacado.

## Requirements
- Una etiqueta por **artículo y almacén**: el QR de la Coca-Cola en Barra abre la ficha con Barra seleccionada.
- URL corta y estable, que no cambie nunca: `/i/{productId}?a={warehouseId}`.
- Sin sesión: login y vuelta a la ficha.
- Solo artículos del tenant del usuario. Sin permisos nuevos.
- Sin librerías: el enlace lo abre la cámara del sistema.
- No hay QR impresos: no hace falta redirigir `/productos/{id}`.

## Architecture
```
Cámara → /i/{productId}?a={warehouseId}
  → redirect /dashboard/warehouse/articulo/{productId}?a=...
     → (sin sesión) /login?next=... → vuelve
     → ficha: artículo, formato; una tarjeta por almacén (sucio/limpio, ubicación); la de ?a primero
```
Datos: `GET /v1/almacenes/stock/consulta` (`almacenes.controller.ts:149`) por `productId`, más la balda de la fase 1 si existe.

## Related Code Files
- Create: `frontend/src/app/i/[productId]/page.tsx`
- Create: `frontend/src/app/dashboard/warehouse/articulo/[productId]/page.tsx`
- Modify: `backend/src/modules/qr/qr.service.ts:454` (URL de PRODUCT → `/i/{id}`)
- Modify: `frontend/src/app/dashboard/layout.tsx:136` (`/login?next=`)
- Modify: `frontend/src/app/login/page.tsx:68` (aceptar `next` solo si es ruta interna)

## Implementation Steps
1. Ruta `/i/[productId]` con redirección.
2. `next` en login, validado (empieza por `/`, no por `//`).
3. Ficha móvil con tarjetas por almacén y el botón «Contar» (fase 5).
4. Artículo de otro tenant o borrado → «Artículo no encontrado».

## Success Criteria
- [ ] El QR abre la ficha desde iPhone y Android, con el almacén de la etiqueta delante.
- [ ] Sin sesión, vuelve a la ficha tras el login.
- [ ] `next` externo se ignora; un id de otro tenant no muestra datos.

## Risk Assessment
- Apuntado, fuera de alcance: `qr.service.ts` `validateEntityExists` busca el producto sin filtrar por tenant.
