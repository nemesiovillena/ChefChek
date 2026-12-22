---
phase: 1
title: "Recuento por balda, estilo contador de platos, con nombre de quien cuenta"
status: completed
priority: P1
dependencies: []
---

# Phase 1: Recuento por balda, estilo contador de platos, con nombre de quien cuenta

## Overview
La pantalla de recuento pasa a verse como el **contador de platos** (`/dashboard/raciones`): tarjetas por artículo agrupadas por **balda** del almacén, cifra grande con la unidad debajo y nombre de quien contó. Varias personas cuentan a la vez desde su móvil, cada una con su cuenta, y ningún recuento pisa a otro.

## Requirements
- **Balda con número por artículo y almacén; cada almacén numera sus baldas desde 1.** Un artículo puede estar en varios almacenes (vino y Coca-Cola en General y Barra; chipirones sucios en Congelador General y limpios en Congelador 2). Cada almacén tiene su balda. Se muestra «General · balda 3». Opcional.
- **Aspecto del contador de platos** (`frontend/src/app/dashboard/raciones/page.tsx`, `components/portion-counter-card.tsx`):
  - grupos con cabecera «Balda 3» y su contador «contados / total»; «Sin balda» al final;
  - buscador con botón para borrar, objetivos táctiles de 44 px o más, rejilla de 2-3 columnas en pantalla grande;
  - tarjeta: nombre del artículo; a la derecha, la **cifra contada en grande** con la **unidad debajo** («18 / botellas»), y «figura 20» en pequeño;
  - estado con color, como «Quedan pocas»: *Sin contar* (neutro), *Contado* (normal), *Diferencia* (borde aviso si se aparta de lo que figura).
  - tocar la tarjeta abre el diálogo de cantidad (fase 2).
- **Nombre de quien cuenta.** Cada recuento guarda el usuario de la sesión. La tarjeta muestra «Ana · 18 botellas · 10:42».
- **Varias personas sin pisarse.** Cada recuento es una entrada aparte y el total del artículo es la suma de las entradas: «Ana 24 + Luis 12 = 36». Cada entrada se puede borrar (con confirmación) si alguien se equivoca. Hoy el segundo recuento sustituye al primero (`inventory.service.ts`, `upsert … update: { quantity: counted }`); esto lo elimina.
- **Refresco** cada pocos segundos mientras el inventario está abierto, para ver lo que cuentan los demás.
- **Asignar balda sin salir**: desde la tarjeta, «Balda: [ 3 ]». Se rellena durante el primer inventario.
- Sin permisos nuevos: cualquiera con acceso a Almacenes.

## Architecture
Prisma (migración aditiva, sin tocar datos):
```prisma
model ProductShelf {            // balda del artículo en cada almacén
  id          String @id @default(cuid())
  tenantId    String
  productId   String
  warehouseId String
  shelf       Int
  @@unique([productId, warehouseId])
}

model InventoryCountEntry {     // un recuento de una persona
  id          String   @id @default(cuid())
  tenantId    String
  inventoryId String
  productId   String
  state       String   // RAW | CLEAN
  boxes       Float?   // cajas contadas (fase 2)
  loose       Float?   // sueltas contadas, en unidad de referencia
  quantity    Float    // total en unidad de referencia = boxes*formatSize + loose
  userId      String
  createdAt   DateTime @default(now())
  @@index([inventoryId, productId, state])
}
```
- `InventoryItem.actualQuantity` = suma de sus entradas, recalculada en la misma transacción al añadir o borrar una entrada. `complete()` no cambia: sigue leyendo `InventoryItem`.
- Inventarios ya cerrados no tienen entradas: se muestran como hoy (sin nombre).
- `findOne` devuelve por línea: balda del almacén del inventario, entradas con nombre de usuario y hora. Orden: `shelf NULLS LAST, name`.

## Related Code Files
- Modify: `backend/prisma/schema.prisma` + migración (`migrate diff`; limpiar DROP de otras ramas)
- Modify: `backend/src/modules/almacenes/inventory.service.ts` (`findOne`; `addEntry`, `deleteEntry` en lugar de sobrescribir)
- Modify: `backend/src/modules/almacenes/almacenes.controller.ts` (`POST/DELETE inventarios/:id/recuentos`, `PUT :warehouseId/balda/:productId`)
- Modify: `backend/src/modules/almacenes/dto/almacenes.dto.ts`
- Rewrite: `frontend/src/app/dashboard/warehouse/components/inventory-count.tsx` (grupos por balda, buscador, rejilla)
- Replace: `frontend/src/app/dashboard/warehouse/components/inventory-count-line.tsx` → `inventory-count-card.tsx` (estilo `portion-counter-card.tsx`)
- Modify: `frontend/src/hooks/use-inventory.ts` (`refetchInterval` mientras PENDING; mutaciones de entradas)
- Create: specs jest de suma de entradas, borrado de una entrada y dos entradas simultáneas

## Implementation Steps
1. Migración: `ProductShelf` + `InventoryCountEntry`.
2. Migración de datos: una entrada por cada `InventoryItem` de inventarios PENDING, con `userId = createdBy`.
3. Servicio: añadir/borrar entrada recalculando `InventoryItem` en transacción. Mantener `setCount` solo si algo más lo usa; si no, retirarlo.
4. Endpoint de balda (vacío = quitar).
5. `findOne` con balda, entradas y nombres.
6. UI estilo contador de platos: cabeceras por balda, tarjetas, estados con color, rejilla.
7. Refresco periódico con el inventario abierto.
8. antislop (UI + móvil + contraste de estados). Prueba con dos móviles y dos cuentas en el mismo inventario.

## Success Criteria
- [ ] Inventario de General agrupado por sus baldas; el de Barra, por las suyas.
- [ ] Ana cuenta 24 y Luis 12 del mismo artículo → total 36, con los dos nombres.
- [ ] Borrar la entrada de Luis → total 24.
- [ ] Un móvil ve lo contado por otro en menos de 15 s.
- [ ] Sin baldas asignadas, un solo grupo alfabético.
- [ ] Sin scroll horizontal a 375 px.

## Risk Assessment
- Contar dos veces el mismo hueco suma de más → el nombre en cada entrada lo deja a la vista y se borra la que sobra.
- Cambio del modelo de recuento → migración solo aditiva. Inventarios abiertos al desplegar: la migración crea una entrada por cada línea ya contada, a nombre de quien abrió el inventario (`createdBy`). Decidido el 21/12.
