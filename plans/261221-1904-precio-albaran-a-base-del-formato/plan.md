# Precio del albarán convertido a la base del formato

Estado: en curso (fases 1 y 2 hechas). Fases 1 y 2 deben salir en la misma release: la 1 bloquea confirmar líneas dudosas y la 2 da el selector para resolverlas. · Creado 21/12/2026 · Tenant afectado hoy: warynessy

## Problema
Al confirmar un albarán, el precio de la línea se copia tal cual en «Precio de compra», que en la ficha es el precio del FORMATO entero (caja 3×5 L = 15 L). Si el proveedor factura en otra unidad (litro, garrafa), el precio queda en una base equivocada y el €/L de los escandallos se hunde.
- Jet 3×5 L: factura 2,30 €/L → la app guardó 2,30 € como caja de 15 L → 0,15 €/L (corregido a mano 21/12 13:38: 34,50 €/caja).
- Ruiz: factura por garrafa (8,98 ud); si la ficha pasa a «caja 3×5», el siguiente albarán dejaría 8,08 € como precio de caja → 0,54 €/L.

Regla del usuario: el formato es lo que se pide; el proveedor factura como quiera. La app debe adaptarse.

## Idea
El stock ya resuelve esto: `backend/src/common/utils/stock-units.util.ts` (`toReferenceQuantity`) convierte la línea a unidad de referencia (litros/kg exactos; «ud» = formato o unidad suelta según el precio, ±35 %; `certain:false` si duda). Usar la MISMA conversión para el precio:

`precio de formato = importe neto de la línea ÷ cantidad en unidad de referencia × tamaño del formato (unitSize)`

Ejemplos: jet 30 l × 2,231 → 66,93 € / 30 L × 15 = 33,47 €/caja. Ruiz 18 ud × 8,316 con ficha 3×5 → «ud» se parece a garrafa → 18 × 5 = 90 L → 149,69/90 × 15 = 24,95 €/caja.

## Fases
| # | Fase | Archivo | Estado |
|---|---|---|---|
| 1 | Backend: precio de línea → base del formato | [phase-01](phase-01-backend-convertir-precio-linea.md) | hecho (PR) |
| 2 | Frontend: revisión de líneas compara en la misma base | [phase-02](phase-02-frontend-revision-lineas.md) | hecho (PR) |
| 3 | Datos: artículos con precio en base equivocada | [phase-03](phase-03-datos-precios-base-equivocada.md) | auditado; cardo pendiente de OK |
| 4 | Descuento del proveedor en la ficha (investigar) | [phase-04](phase-04-descuento-proveedor-en-ficha.md) | pendiente |
| 5 | Precio pactado en €/unidad de referencia | [phase-05](phase-05-pactado-por-unidad-de-referencia.md) | hecho (PR); falta OK a la lista |

Dependencias: 2 y 3 tras 1. 5 con 1 (la comparación del pacto cambia de base a la vez). 4 independiente.

## Criterios de aceptación
- Jet (3×5 L) con línea «30 l × 2,30»: precio de compra ≈ 33–34,50 €/caja; €/L ≈ 2,23–2,30.
- Ruiz (3×5 L) con línea «18 ud × 9,24»: precio de caja ≈ 25 €; €/L ≈ 1,66.
- Artículo con formato = unidad facturada (1×5 L garrafa, «ud»): sin cambio de comportamiento.
- Línea dudosa: la revisión pide elegir unidad suelta / formato entero; sin respuesta no se confirma.
- Badge de variación de precio, histórico, pactos y aviso de subida comparan en la misma base.

## Aviso inmediato (antes de implementar)
Albarán jet del 17/12 (30 l × 2,30) está REVISADO sin confirmar: si se confirma hoy volverá a poner ~2,23 € como precio de la caja. Confirmarlo y corregir el precio con lápiz a 34,50 €, o esperar a la fase 1.

## Decisiones del usuario (21/12)
1. Línea dudosa («ud» que no se parece ni a garrafa ni a caja): **preguntar en la revisión del albarán** (elegir «unidad suelta» / «formato entero»). No se confirma esa línea sin respuesta.
2. Precio pactado: **guardar en €/unidad de referencia** (€/litro, €/kg, €/ud).
