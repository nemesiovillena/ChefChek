# Fase 1 — Backend: precio de línea a base del formato

## Contexto
- `backend/src/modules/albaranes/services/albaran-stock.service.ts` ~l.411-600: `lineCost()` → `offerLinePrice` → oferta (`upsertOffer`), aviso de subida, histórico, pacto (`evaluateAndRecord`).
- Heurística actual `createdInlineFromThisAlbaran` (l.~465): solo cubre artículos creados en el mismo albarán. Se sustituye por la conversión general.
- `backend/src/modules/albaranes/albaranes.service.ts` `correctConfirmedLinePrice` (l.638, `effectivePrice` l.687) y l.~980 `receivedPrice: unitPrice * unitsPerFormat` (pedido vinculado): misma conversión.
- `backend/src/common/utils/stock-units.util.ts` `toReferenceQuantity` (ya probado con stock).
- `withSupplierFormat` (supplier-stock-format.ts): usar el formato de la oferta del proveedor que entrega.

## Pasos
1. Nueva función pura en `stock-units.util.ts` (junto a la conversión de cantidad, mismo criterio): `toFormatPrice(product, quantity, unit, unitPrice, netLineAmount)` → `{ price, certain, rule }`.
   - refQty = `toReferenceQuantity(...)`; price = netLineAmount / refQty.quantity × unitSize.
   - Sin cantidad o refQty 0 → devuelve el precio de línea tal cual con `certain:false`.
2. En la confirmación: `offerLinePrice = toFormatPrice(stockProduct, …)`. Se mantiene `createdInlineFromThisAlbaran` (cubre «ud» = unidad de referencia en artículos de formato 1, que la conversión no puede deducir).
3. Línea dudosa (decisión: preguntar): nuevo campo opcional en `albaran_lines`, p. ej. `unitBasis` (`FORMAT` | `SINGLE` | null). Migración aditiva (sin DROP; ojo migrate diff con BD compartida). Si `toReferenceQuantity` da `certain:false` y `unitBasis` es null, la confirmación rechaza esa línea con mensaje claro; con `unitBasis` fijado, se usa ese factor para stock y precio. El GET de líneas devuelve `unitDoubtful: true` para que el frontend pregunte.
4. `correctConfirmedLinePrice` / cantidad: misma función (`AlbaranStockService.formatPriceForLine`). `receivedPrice` del pedido NO se toca: sigue la conversión de la conciliación.
5. Pacto: comparar €/unidad de referencia (precio de formato ÷ unitSize) contra `agreedPrice` (ya por referencia, fase 5).

## Tests (jest, no bun test)
- Unit `toFormatPrice`: jet (l, 3×5), Ruiz ud garrafa en 3×5, ud caja en 3×5, ud en 1×5, kg en artículo por kg, dudosa ±35 %.
- Spec existente de albaran-stock: confirmación jet y Ruiz; artículo creado inline sigue dando 31,73 €/caja (caso «72 ud × 1,3221»).
- `cd backend && npx jest stock-units albaran-stock`.

## Riesgos
- Artículos con `unitSize` mal (dato huérfano, ver recuerdo precio-ref-unitsize) darán precios raros: la fase 3 los lista antes del despliegue.
- Rollback: revertir PR; los precios guardados con la nueva base son correctos también para el código viejo (precio por formato).

## Hecho (21/12)
- `toFormatPrice` + elección `LineUnitBasis` en `stock-units.util.ts`; migración `20261221200000_albaran_line_unit_basis` (enum + columna nullable).
- Confirmación, correcciones de precio/cantidad, devoluciones y corrección de stock pasan `unitBasis`.
- `findLinesNeedingUnitBasis` + bloqueo en `albaran-status.service.ts` al pasar a CONFIRMADO.
- `unitBasis` se borra al cambiar artículo (matchLine, unmatch, re-match automático, updateLine) o unidad.
- Pacto: compara el precio de formato convertido contra `agreedPrice` (aún por formato hasta la fase 5).
- Tests: 3720 OK.
