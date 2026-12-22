# Traspasos entre almacenes y destino desde el albarán

22/12/2026. Fuentes: código (rama = develop), producción en solo lectura, 2 búsquedas web. Sin cambios de código ni de datos.

## Resumen
- Ventana de traspaso confusa y con un fallo: la unidad es texto libre y no se convierte.
- Traspasar hoy no sirve: el stock de General es la suma de lo comprado, nunca se ha descontado una venta.
- Propuesta: inventario → arreglar ventana → destino por artículo y por línea de albarán → mover al etiquetar.

## Hechos en producción
| Dato | Valor |
|---|---|
| Almacenes de Warynessy | General (385 artículos con stock) y Congelador 1 (0). No hay Congelador 2 |
| Traspasos hechos | 0 |
| Ventas Cuiner | 15.781 PENDIENTE, 0 aplicadas al stock |
| Albaranes REVISADO («Mercancía recibida») sin movimiento de stock | 125 (513 líneas) |
| Inventario General 21/12 | abierto, 0 artículos contados |
| Bacalao lomos | General 72 «unidad» (6+6+30+30 comprados). Contador: 8 raciones |
| Calamar P Maruecos | General 108,35 «unidad», que son kilos. Contador: 19 |
| Calamar de hoy, ALB-0523 | 6,1 ud a 14,75 €, REVISADO: aún no está en el stock |

## Fallos y huecos
1. `transfer-stock-panel.tsx`: Unidad es texto libre; `transferStock` resta `dto.quantity` tal cual. «1 caja» de un artículo de 24 mueve 1. «Nuevo movimiento» sí convierte (`toStockEntry`).
2. Al cambiar de artículo se conserva la unidad anterior (`if (!unit && ...)`).
3. «Disponible» sale sin unidad.
4. El almacén es del albarán entero, no de la línea; bloqueado al confirmar.
5. Las ventas de Cuiner se descuentan de un solo almacén (`CuinerConfig.warehouseId` o General; hoy sin elegir). Lo que esté en Congelador 1 no bajaría y General quedaría en negativo.
6. Fichas: calamar en «unidad» cuando se compra por kilo. Bacalao en «unidad» es correcto: 10,79 € por lomo (confirmado por el usuario 22/12), escandallo bien.

## Propuesta
1. Inventario de General y Congelador 1 («Ajustar a lo contado»). Contar también los ceros: lo no contado no cambia.
2. Ventana de traspaso: unidad fija del artículo, cajas + sueltas (reutilizar `inventory-count-units.ts`), disponible con unidad, «Mover todo», «quedarán X / habrá Y», conversión en backend.
3. «Se guarda en» en la ficha del artículo; cada línea del albarán lo propone y se puede cambiar. Lote, corrección y devolución deben usar el almacén de la línea.
4. Al etiquetar un manipulado: «¿De dónde sale? ¿Cuánto? ¿Dónde lo guardas?». Mueve el stock con la merma y suma raciones. Encaja con «registrar limpieza» (fase 4 del plan de inventario valorado).
5. Ventas: descontar del almacén «Se guarda en».

Las 3 y 5 van juntas; si no, General queda en negativo.

Referencia: Odoo resuelve el destino al recibir con reglas por artículo o categoría:
https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/inventory/shipping_receiving/daily_operations/putaway.html

## Caso para diseñar: ALB-0505 (Jet, 424200752)
REVISADO, sin confirmar a propósito: 12 líneas de pescado, carne, lácteos, mojama y aceite, todas a General. Línea 10 «QUESO RALLADO EMMENTAL» enlazada a «Mozzarella rallada 1 kg bocatel»: revisar.
Idea: «Se guarda en» por categoría (38 en uso), con excepción por artículo.

## Preguntas abiertas
1. Lista de almacenes: el usuario los va a crear.

## Dibujos y hallazgo (22/12, 14:35)
Pantallas (A/B del albarán, categorías, traspaso): https://claude.ai/artifact/BwSBRB9KauxNsapDbgHxDv
Almacenes ya creados: General, Congelador 1-5, Congelador General, Congelador Helados, Cámara General, Cámara Verdura.

Precio suelto guardado como precio de caja: salmón (caja 15, ficha 3,70 €) y mascarpone (caja 6, ficha 4,46 €). `priceBasis` compara con ese precio y lee «ud» = caja: ALB-0505 metería 900 lomos (son 60) y 36 kg (son 6), comprobado con `toReferenceQuantity`. El coste por lomo sale a 0,25 €. No avisa porque lo da por seguro. Falta buscar más artículos iguales.

## Decisiones y revisión de precios (22/12, 14:45)
Usuario: opción A. Emmental es otro queso, no la mozzarella Bocatel.
Revisados 86 artículos con formato de varias unidades. Precio suelto como precio de caja, seguros: salmón c/piel (3,70→53,83 neto de la última compra confirmada), salmón s/piel (2,50→48,50 neto), mascarpone (4,46→26,77), Mahou sin gluten (1,90→45,52 bruto con 25 % dto), Traslascuesta (7,15→85,80), Verdejo Cyatho (5,05→60,60).
Espinacas manojo parece correcto (10 raciones por manojo en las recetas). Por confirmar: garbanzos Lozano, azúcar en sobre, leche Puleva 1,5 l (cuenta 6 l y no 9), Heineken 0,0 (38 en vez de 24).
Sin corregir nada.
