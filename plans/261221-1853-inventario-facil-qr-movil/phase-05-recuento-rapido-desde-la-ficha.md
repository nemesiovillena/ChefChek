---
phase: 5
title: "Recuento rápido desde la ficha"
status: pending
priority: P3
dependencies: [2, 4]
---

# Phase 5: Recuento rápido desde la ficha

**Opcional**, va con la fase 4. Usa el mismo diálogo de cantidad de la fase 2 (cajas + sueltas).

## Overview
Desde la ficha (al escanear el QR), contar lo que hay en un almacén y corregir el stock. Reutiliza el inventario existente.

## Requirements
- Contar con el diálogo de la fase 2 (cajas + sueltas, total visible). Sucio/limpio por separado.
- Ver la diferencia antes de guardar: «Figura 5 · Contado 2 · Ajuste −3».
- **Hay inventario abierto en ese almacén** → lo contado se apunta en él como un recuento más, con el nombre de quien cuenta (fase 1). No se cierra.
- **No hay inventario abierto** → *pendiente de que el usuario lo confirme*. Recomendado: corregir al momento. Por dentro se crea un inventario «Recuento rápido · {artículo}», se apunta y se cierra, y queda como ajuste en el historial.
- Confirmación con `useConfirm()` antes de corregir. Cualquiera con acceso a Almacenes.

## Architecture
```
POST /v1/almacenes/inventarios/recuento-rapido
body: { warehouseId, productId, boxes?, loose?, state? }
→ abierto ? addEntry(abierto)                 → { modo: "apuntado" }
          : create(ADJUST) → addEntry → complete → { modo: "corregido", diferencia }
```
Si `complete` falla tras `create`, llamar a `discard()` para no dejar borradores huérfanos (o extraer el núcleo de `complete` para que reciba `tx`).

## Related Code Files
- Modify: `backend/src/modules/almacenes/inventory.service.ts` (`quickCount`)
- Modify: `backend/src/modules/almacenes/almacenes.controller.ts` (ruta antes de `inventarios/:id`)
- Modify: `backend/src/modules/almacenes/dto/almacenes.dto.ts` (`QuickCountDto`)
- Modify: `frontend/src/hooks/use-inventory.ts`, ficha de la fase 4
- Reutilizar: diálogo `inventory-quantity-dialog.tsx` de la fase 2
- Create: `backend/src/modules/almacenes/inventory-quick-count.spec.ts`

## Implementation Steps
1. DTO y `quickCount` con las dos ramas.
2. Ruta con los mismos guards que `inventarios`.
3. Tests jest: con inventario abierto (no cierra), sin inventario (crea, cierra, movimiento ADJUSTMENT), fallo al cerrar (sin huérfano), otro tenant (404).
4. Formulario en la ficha con diferencia en vivo y confirmación.
5. Invalidar en la caché el stock y el inventario.

## Success Criteria
- [ ] Sin inventario abierto: el stock queda en lo contado y aparece en el historial.
- [ ] Con inventario abierto: la línea queda contada en él, que sigue abierto.
- [ ] 3 cajas de 6 ud → 18 ud.

## Risk Assessment
- Los «Recuento rápido» llenarán el listado de inventarios → etiqueta o filtro; no ocultarlos.
