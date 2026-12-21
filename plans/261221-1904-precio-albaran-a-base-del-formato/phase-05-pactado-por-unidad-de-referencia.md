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
