# Fase 3 — Datos: precios guardados en base equivocada

## Detección (prod, solo lectura)
Artículos con `unitSize ≠ 1` cuyo último albarán confirmado venía en unidad de medida (kg/l/g/ml) y cuyo precio de compra ≈ precio de esa línea (±5 %). También ofertas con `agreedPrice` en otra base que `purchasePrice`.

## Pasos
1. Consulta `BEGIN READ ONLY` en prod (contenedor chefchek-db*), tenant warynessy.
2. Lista al usuario: artículo, precio actual, €/L que da, €/L real según albarán, propuesta.
3. Corregir solo con OK, por la ficha o UPDATE puntual con copia previa (tabla backup), registrando histórico.

## Hecho
- 21/12: jet ya corregido a mano (34,50 €/caja). Pacto del jet 2,25 €/L pendiente de la pregunta 2.

## Resultado (21/12, prod solo lectura, warynessy)
Método: último albarán confirmado de cada artículo (384) pasado por `toFormatPrice` (script local, sin escribir en prod) y comparado con el precio de la ficha (±35 %).

La primera pasada destapó dos fallos del propio cambio, corregidos en la rama de la fase 2:
- La «ud» se comparaba con la tarifa bruta y la ficha guarda el neto: cervezas y refrescos en caja (descuentos ~33 %) salían todos dudosos y habrían bloqueado cada albarán de bebidas. Ahora se compara el coste neto.
- «530 gr × 220» (trufa, precio por kilo con cantidad en gramos) daba 220.000 €/kg. Si cantidad × precio no cuadra con el importe del papel por un factor ≥ 5, el precio ya va por unidad de referencia.

Tras corregir quedan 5, y solo uno es de base:
| Artículo | Ficha | Real | Acción |
|---|---|---|---|
| Cardo troceado 480x2,5kg (Jet Extramar) | 2,90 €/caja 2,5 kg = 1,16 €/kg | 2,90 €/kg → 7,25 €/caja | pendiente OK del usuario |
| Q. oveja romero (Grumt) | 19,44 €/kg | línea «3,65 ud» que son kg | lectura OCR; ficha bien |
| Salmón 5-6 kg (Makro) | 8,58 €/kg | línea «1 kg × 106,09» | lectura OCR; ficha bien |
| Tomate Daniela, Col (Frutas Candela) | — | variación real de precio | nada |

Sin código propio: los arreglos van en el PR de la fase 2.
