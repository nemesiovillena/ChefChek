# Fase 5 — Precio pactado en €/unidad de referencia

Decisión del usuario 21/12: el pacto se guarda en €/litro (€/kg, €/ud).

## Datos en prod (21/12, warynessy+prueba)
352 ofertas con `agreedPrice`; 256 = copia del precio de formato; 138 con `unitSize ≠ 1`; solo 1 ya parece por referencia (jet: 2,25 €/L con caja 34,50).

## Pasos
1. Migración de datos con copia previa (tabla `agreed_price_ref_backup_261221`: offerId, agreedPrice viejo, unitSize). Por oferta con unitSize ≠ 1: si agreedPrice ≈ purchasePrice/unitSize (±2 %) ya está por referencia → no tocar; si no → agreedPrice / unitSize. Listar al usuario antes de aplicar en prod ([[zero-data-loss]]).
2. Backend: `product-supplier-offers.service.ts` l.175 (`agreedPrice ?? purchasePrice` al crear) → `purchasePrice / unitSize`. `price-agreement.service.ts` `evaluateAndRecord` recibe €/referencia. `offer-resolution.service.ts`, `pending-price-deviations.tool.ts` (asistente): textos en €/unidad de referencia.
3. Frontend: input y textos del pactado en €/L (ver fase 2).
4. Si cambia `unitSize` de una oferta, el pacto por referencia no cambia (ventaja del cambio).

## Tests
- price-agreement spec: desviación con pacto por referencia. products/offers spec: alta copia purchasePrice/unitSize.

## Hecho (PR, sin fusionar)
- Migración `20261221220000_agreed_price_per_reference_unit`: copia en `agreed_price_ref_backups` y `price_deviation_ref_backups` (con tenantId, entran en la copia por restaurante). Regla: de los dos candidatos (pacto tal cual / pacto ÷ unitSize) queda el más cercano a purchasePrice ÷ unitSize; la regla ±2 % se cambió porque dejaba fuera pactos ya por referencia con precio que ha cambiado desde entonces.
- Prod (21/12, solo lectura): 138 ofertas con unitSize ≠ 1 → 135 se dividen, 3 se quedan (aceite jet 2,25 €/l, entre ellas). 115 claras; 20 dudosas (a más de ±35 % del precio de hoy con cualquier regla) = fichas con formato o precio mal, no fallo de la regla. 43 desviaciones pasan a €/ref (el % no cambia).
- Desviaciones nuevas: lo recibido (€/formato) se pasa a €/ref antes de comparar; aviso «pactado 2.25€/l / recibido 2.30€/l».
- Front: «Pactado: 1,62 €/l», el campo pide €/l, el botón copiar usa el precio por unidad; comparativa y panel de desviaciones con «/l».
- Pendiente: OK del usuario a la lista antes de publicar.
