---
phase: 2
title: "Cantidad sin confusión entre cajas y unidades"
status: completed
priority: P1
dependencies: [1]
---

# Phase 2: Cantidad sin confusión entre cajas y unidades

## Overview
Que al contar sea imposible confundir cajas con unidades. Hoy cada línea tiene un selector «unidad / caja» (`inventory-count-line.tsx:93`) que se queda cambiado y no se ve al escribir: contar 3 cajas con el selector en unidades guarda 3 en vez de 18.

## Requirements
- **Diálogo de cantidad con dos campos separados y con nombre propio**, nunca un selector:
  ```
  Coca-Cola 33 cl                      General · balda 3
  Cajas de 24 latas   [  2  ]
  Latas sueltas       [  5  ]
  ──────────────────────────
  Total               53 latas         (figura 50)
  ```
  - La palabra de la unidad sale del artículo: «latas», «botellas», «kg», «L». Si `referenceUnit` es «und», se usa el nombre del formato o «unidades».
  - Si el artículo no tiene formato de caja (tamaño 1), solo aparece el campo de sueltas.
  - Decimales permitidos en sueltas para kg/L (media garrafa, saco empezado).
- **Total grande y en vivo** antes de guardar, con la unidad escrita.
- **Aviso de posible confusión** al guardar, si lo figurado es mayor que 0 y:
  - total × tamaño de caja ≈ figura (±15 %): «Figuraban 48 latas y has puesto 2. ¿Has contado cajas como latas?»;
  - total ≈ figura × tamaño de caja: el caso contrario.
  Botones: «Corregir» / «Está bien». Nunca bloquea.
- **La entrada guarda lo que se escribió** (`boxes`, `loose`) además del total. En la tarjeta: «Ana · 2 cajas + 5 latas = 53».
- Mismo diálogo en la ficha del QR (fase 5) si se hace.

## Architecture
- Componente nuevo `inventory-quantity-dialog.tsx`; calcula el total con `formatSize` y `purchaseFormat`, que `findOne` ya devuelve.
- El servidor recalcula `quantity = boxes × formatSize + loose` con el tamaño actual del artículo. No se fía del total del cliente.
- Función pura `detectUnitMixup(total, systemQty, formatSize)` en `frontend/src/lib/`, con test.

## Related Code Files
- Create: `frontend/src/app/dashboard/warehouse/components/inventory-quantity-dialog.tsx`
- Create: `frontend/src/lib/inventory-unit-mixup.ts` (+ test)
- Modify: `backend/src/modules/almacenes/inventory.service.ts` (recalcular total en servidor)
- Delete: selector unidad/caja de `inventory-count-line.tsx` (se sustituye por la tarjeta de la fase 1)

## Implementation Steps
1. Nombre de la unidad: resolver «latas/botellas/kg» desde `referenceUnit` y `purchaseFormat`. Revisar los formatos reales en la BD para cubrir los casos.
2. Diálogo con dos campos, total en vivo y teclado decimal.
3. Detector de confusión + aviso con `useConfirm()`.
4. Servidor: total recalculado y entrada con `boxes`/`loose`.
5. Tarjeta: mostrar el desglose de cada entrada.
6. antislop copy: textos cortos, unidad siempre escrita.

## Success Criteria
- [ ] 2 cajas de 24 + 5 sueltas → 53 latas guardadas y «2 cajas + 5 latas» visible.
- [ ] Artículo sin caja → solo un campo.
- [ ] Figura 48 y se escribe 2 en sueltas → aviso.
- [ ] Un total manipulado en el cliente no cambia lo guardado.

## Risk Assessment
- Si el tamaño de caja de un artículo está mal en la ficha, el total sale mal → el diálogo muestra «caja de 24 latas» para que salte a la vista. Para corregir datos existe ya la revisión de unidades de stock (`stock-unit-review`).
