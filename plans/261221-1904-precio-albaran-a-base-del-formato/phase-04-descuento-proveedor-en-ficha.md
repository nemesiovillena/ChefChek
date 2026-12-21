# Fase 4 — Descuento del proveedor en la ficha (investigar)

El usuario: el campo Descuento de la ficha casi nunca muestra nada; debería reflejar el descuento que hace el proveedor (p. ej. Ruiz 10 %).

## Pasos
1. Ver de dónde sale `product.discountPercentage` y si el albarán (`resolveAlbaranLineCost`, `applyDiscountToCost`) lo rellena o solo lo lee.
2. Proponer: guardar en la oferta el último descuento visto en albarán (importe vs bruto) y mostrarlo en la ficha.
3. Decidir con el usuario antes de implementar.
