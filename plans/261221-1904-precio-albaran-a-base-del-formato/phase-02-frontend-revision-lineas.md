# Fase 2 — Frontend: revisión de líneas en la misma base

## Archivos
- `frontend/src/components/albaranes/line-price-change-badge.tsx`: compara precio de línea con `purchasePrice` en crudo → con jet marca −93 % falso. Comparar €/unidad de referencia en ambos lados.
- `frontend/src/app/dashboard/albaranes/[id]/lineas/page.tsx`: mostrar bajo el precio de la línea «= 33,47 €/caja · 2,23 €/L» cuando la unidad facturada ≠ formato.
- `frontend/src/components/albaranes/correct-price-dialog.tsx`: mismo cálculo.
- `create-product-inline.tsx`: ya convierte; comprobar que usa la misma regla.
- Línea con `unitDoubtful`: selector en la línea «¿Qué es 1 ud? · Una garrafa de 5 l / La caja de 15 l» (texto con el formato real del artículo); guarda `unitBasis`. Confirmar bloqueado hasta responder.
- Precio pactado mostrado en €/L en `agreed-price-cell.tsx`, `tab-proveedor-stock.tsx`, `supplier-comparison-table.tsx`, `supplier-offers-ficha-dialog.tsx`, `price-deviation-panel.tsx`.

## Reglas
- antislop activo (UI + copy). Lucide 1,5, tokens, design.md. Delivery Gate.
- Conversión duplicada en frontend: mínima; preferible que el backend devuelva el precio convertido por línea en el GET de líneas.

## Validación
- Navegador con datos clonados: albarán jet 17/12 sin badge falso; Ruiz 09/12 con €/L correcto.

## Hecho (21/12)
- Backend: `GET /albaranes/:id` devuelve `pricePreview` por línea (`AlbaranStockService.linePricePreviews`, misma cuenta que la confirmación vía `lineFormatPrice`; ofertas del proveedor en una sola consulta con `applySupplierOffer`).
- Frontend: `linePriceChange` (badge + resumen de confirmación comparan € por formato); `LinePricePreviewNote` («= 34,50 € Caja 3x5 l · 2,30 €/l»); `LineUnitBasisChoice` (grupo de dos botones, aria-pressed, 44 px en móvil).
- Pactado en €/L: queda para la fase 5.
- Verificado en local (albarán ALB-0488 con precio dudoso temporal, restaurado): selector, cambio de elección con ratón y teclado, foco visible, tema claro y oscuro (contraste 7,88 y 5,08; tamaños y nota sin gris para pasar AA), móvil 390 px sin desbordar.
