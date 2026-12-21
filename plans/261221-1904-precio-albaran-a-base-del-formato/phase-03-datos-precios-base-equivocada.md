# Fase 3 — Datos: precios guardados en base equivocada

## Detección (prod, solo lectura)
Artículos con `unitSize ≠ 1` cuyo último albarán confirmado venía en unidad de medida (kg/l/g/ml) y cuyo precio de compra ≈ precio de esa línea (±5 %). También ofertas con `agreedPrice` en otra base que `purchasePrice`.

## Pasos
1. Consulta `BEGIN READ ONLY` en prod (contenedor chefchek-db*), tenant warynessy.
2. Lista al usuario: artículo, precio actual, €/L que da, €/L real según albarán, propuesta.
3. Corregir solo con OK, por la ficha o UPDATE puntual con copia previa (tabla backup), registrando histórico.

## Hecho
- 21/12: jet ya corregido a mano (34,50 €/caja). Pacto del jet 2,25 €/L pendiente de la pregunta 2.
