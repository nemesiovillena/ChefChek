# Almacenes, inventario y ventas del TPV: guía de uso

El stock de ChefChek cambia por tres vías:

| Qué pasa | Efecto en el stock | Cuándo |
|---|---|---|
| Marcas «Mercancía recibida» en un albarán | Sube | En ese momento, sin esperar a que la oficina lo confirme |
| Vendes un plato o una bebida en Cuiner | Baja | Cada día a las 5:30 y a las 18:30, si el descuento automático está activado |
| Cierras un inventario | Pasa a ser lo contado | Al cerrarlo |

Los traspasos entre almacenes mueven existencias, pero no cambian el total.

## 1. Contar: el inventario

### Dónde se empieza

Hay dos caminos y los dos hacen lo mismo, un inventario de **un** almacén:

- **Almacenes e inventario → Inventarios**, y **Contar** en el almacén. La lista dice cuáles faltan y deja el predeterminado para el final.
- **Almacenes e inventario → Almacenes**, abrir uno y pulsar **Contar este almacén** o tocar un artículo de su lista.

Si ese almacén ya tiene un inventario a medias, se sigue con él. Varias personas pueden contar a la vez desde su móvil: los recuentos de un mismo artículo se suman.

### Contar por piezas y con el contador de platos

- Lo que se compra a peso y se guarda en raciones se puede **contar por piezas**. El peso de cada pieza se escribe la primera vez y queda guardado en el artículo.
- Si el artículo tiene contador de platos, al contarlo se ve lo que marca y, si se cuenta por piezas, un botón para usar esa cifra. Es el total de todos los sitios, no solo el de ese almacén.
- Contar un artículo no cambia su contador, ni el contador cambia el stock.

### Qué pasa al cerrar

No hay que elegir el tipo: depende de si ese almacén ya se ha contado alguna vez. Antes de empezar se explica, con un artículo de ejemplo.

| Tipo | Qué hace al cerrar | Cuándo |
|---|---|---|
| **Primer recuento** | El almacén se queda con lo contado y la diferencia se resta del predeterminado | El almacén no se ha contado nunca |
| **Recuento normal** | El almacén se queda con lo contado. Los demás no cambian | Las demás veces, y siempre en el predeterminado |

Si el almacén ya se contó fuera de ChefChek y su stock es bueno, **Ya lo había contado antes** lo cambia a recuento normal.

El primer recuento **no corrige el total**. Ejemplo: el almacén general figura con 100 botellas y en la bodega hay 40. Al cerrar quedan 40 en la bodega y 60 en el general, aunque esas 60 no existan. Se corrigen al contar el general.

### Orden recomendado la primera vez

1. Cuenta cada almacén pequeño y ciérralo.
2. Cuenta al final el almacén general. Lo que figure y no esté, apúntalo a 0.

Hazlo seguido y sin servicio de por medio, para que no haya ventas entre un recuento y otro.

### Quitar lo que no va en ese almacén

Para un solo artículo, se toca y se pulsa **No se guarda aquí** en la ventana del recuento. **Quitar lo que no va aquí** permite marcar varios. En los dos casos se dice en qué almacén se guardan. Vale para los próximos albaranes y ventas. Con **No lo sé todavía** quedan en **Dónde se guarda → Artículos sin sitio** y se cuentan en el predeterminado.

- Si figuran existencias, se elige entre traspasarlas, apuntar 0 o dejarlas.
- Un negativo pasa al almacén elegido o, si no se sabe, al predeterminado.
- Lo ya contado no se puede quitar sin borrar antes su recuento.

### Artículos en negativo

**Sin constar aquí** indica que ha salido más de lo que figuraba en ese almacén, normalmente porque el albarán entró en otro. Se corrige contando lo que hay, o con **No queda nada**. Al cerrar, ChefChek avisa de los que falten.

### Cerrar o descartar

- **Cerrar inventario** aplica lo contado al stock. Hasta entonces no cambia nada. Hace falta al menos un artículo o un plato elaborado contado.
- **Descartar** borra el recuento y deja el stock como estaba. Es lo que toca con un inventario de prueba.
- **Poner a 0 lo que no he contado** solo se marca si has contado el almacén entero. Si has contado una parte, déjalo sin marcar: lo que no has contado no se toca.

> Un inventario abierto con algo contado detiene el descuento de ventas en **todos** los almacenes. Las ventas no se pierden: esperan a que lo cierres o lo descartes.

### Platos elaborados

Lo que ya está hecho también es inventario. En la ficha del contador de platos de una receta, **Se guarda en** dice en qué congelador o cámara queda el plato hecho: sale solo en el recuento de ese almacén, con lo que marca el contador, aunque sea 0. La cifra es el total de todos los sitios y no cuenta hasta apuntarla.

Para los demás, **Contar un elaborado** permite apuntar raciones o kilos de cualquier receta.

- Salen primero los que tienen contador de platos o etiquetas sin retirar.
- Valen el coste de la receta completa, con su guarnición. Si se guarda solo una parte y tiene receta propia, se cuenta esa.
- Suman valor al inventario y quedan fijos al cerrar. No cambian el stock de los artículos.
- Si lo apuntado no coincide con el contador de platos, se pregunta si se quiere corregir, con el total de todos los sitios a la vista para revisarlo. Solo a quien puede hacer recuentos en el Contador de platos; si el plato se carga en Cuiner, se corrige allí.
- Las ventas posteriores gastan primero lo contado hecho. Conviene contar en el mismo inventario los platos hechos y sus ingredientes.

## 2. Enlazar los platos de Cuiner

Una venta solo descuenta stock si ChefChek sabe qué gasta ese plato. Se le dice en **Cuiner (TPV) → Platos**.

### Por enlazar

Muestra los platos, bebidas y extras vendidos en los últimos 6 meses que aún no están enlazados, los más vendidos primero y con una propuesta:

- **Claros**: la propuesta encaja con el nombre. Dales un vistazo y enlázalos todos con un botón.
- **Por mirar**: hay una duda, escrita debajo de cada uno.
- **Sin propuesta**: no hay receta ni artículo con ese nombre. Elige uno, o crea antes la receta.

En cada fila puedes:

- **Enlazar**: aceptar la propuesta.
- **Cambiar** o **Elegir**: buscar otra receta o artículo.
- **Elegir cantidad**: decir cuánto sale en cada venta. Aparece cuando el nombre no lo dice.
- **No descontar**: para notas como «sin salsa» o «con hielo».

**Deshacer** quita el último enlace guardado, también si enlazaste varios a la vez. Para corregir uno anterior, búscalo en **Toda la carta**.

### ¿Receta o artículo?

| Se vende | Se enlaza con |
|---|---|
| Un plato, un cóctel o cualquier compuesto | Su receta: cada venta gasta sus ingredientes, o lo ya hecho si se contó en el inventario |
| Una botella o un refresco enteros | El artículo, 1 unidad entera |
| Una copa, un chupito o una caña | El artículo, con su medida en centilitros |

### Bebidas por copas

Las botellas se cuentan en **unidades**. Para descontar una copa, la ficha del artículo necesita los **Litros por unidad**: una botella de 0,75 l y una copa de 15 cl descuentan 0,2 botellas. La cerveza de barril se cuenta en litros.

Las medidas (chupito, copa, caña, jarra) se ven y se cambian en **Cuiner (TPV) → Medidas**. Si al enlazar escribes otra cantidad, se guarda allí para la próxima vez.

Si un vino se vende por copas y por botella, en Cuiner son dos platos. Cada uno lleva su enlace: la copa con su medida y la botella entera.

### Platos que se comparten en un menú

Cuiner cuenta un plato por comensal aunque se ponga uno para varios. En Cuiner → Platos → **En menús** se elige el menú y, en cada plato, **Poner reparto**: qué receta sale y para cuántas personas es. Con «4 personas», un menú para 8 resta 2 raciones.

Solo afecta a los platos a 0 € de los tickets con ese menú, y como mucho a uno por comensal. Lo pedido con precio resta como en la carta. Vale para las ventas que aún no se han descontado.

### Enlazar más tarde

Las ventas de un plato sin enlazar quedan en espera. Al enlazarlo, se descuentan en la siguiente pasada, salvo las anteriores al último recuento de ese artículo, que ya estaban contadas.

## 3. Descontar las ventas

En **Cuiner (TPV) → Ventas**:

- **Descontar las ventas automáticamente**: con la casilla marcada, no hay que hacer nada más. Debajo se ve la última vez que se descontó.
- **Aplicar ventas**: descuenta en ese momento, sin esperar a la siguiente pasada.
- **Se descontará del stock** y **Vendido sin enlazar**: lo que bajará en la próxima pasada y lo que aún no puede bajar.

Lo vendido antes de un recuento no se resta, porque ya faltaba al contar.

### Platos que ya estaban hechos

Si en el último inventario se contaron 40 jarretes hechos y se venden 45, los 40 primeros salen de lo ya hecho y los otros 5 gastan ingredientes. Se ve en **Sale de lo ya hecho**.

- Vale también para salsas, fondos y otras bases que van dentro de un plato.
- Un ingrediente que no se ha contado, o que se contó más de 7 días antes que el plato, sí se resta: el almacén aún lo tenía apuntado.
- Un inventario nuevo del mismo almacén en el que se cuente el plato sustituye lo anterior. Con **Poner a 0 lo que no he contado**, los platos sin contar de ese almacén quedan a 0.

### De qué almacén sale cada venta

Por este orden:

1. Los almacenes marcados con **Se vende primero de aquí**, como una cava, mientras les quede.
2. El sitio del artículo o de su categoría en **Dónde se guarda**.
3. El almacén donde se contó por última vez, salvo que el artículo esté en **Artículos sin sitio**.
4. El almacén de ventas elegido en Cuiner o, si no hay, el predeterminado.

El stock puede quedar en negativo. Suele indicar que falta un albarán por marcar como recibido, que alguna de sus líneas no tiene artículo o que toca contar ese artículo.

## 4. Albaranes: la cocina recibe, la oficina confirma

- **Mercancía recibida**: la cantidad entra en el almacén. Las líneas sin artículo enlazado entran al enlazarlas.
- **Confirmar**: se fijan los precios. Si la oficina corrige una cantidad, el stock cambia solo en la diferencia.
- **Con un inventario por medio**: lo recibido antes de contar un artículo no se vuelve a sumar al confirmar. Marca como recibido lo que ya ha llegado antes de contarlo. Lo que llegue después de contarlo, con el inventario abierto, se añade al cerrar.
- **Albaranes recibidos antes del cambio**: entran al confirmarlos, salvo los artículos que ya se hayan contado después.

## 5. Cajas y botellas en los albaranes

Si un artículo se compra en cajas y el albarán dice «ud», ChefChek deduce por el precio si es la caja o la botella. Cuando el precio no lo aclara, por ejemplo en las unidades de regalo, lo pregunta antes de confirmar: elige **Una unidad suelta** si son botellas.

Una respuesta equivocada multiplica la entrada por las botellas de la caja.

## Si algo no cuadra

| Qué ves | Causa probable | Qué hacer |
|---|---|---|
| Las ventas no bajan el stock | Hay un inventario a medias, o la casilla automática está sin marcar | Mira el aviso en Cuiner → Ventas. Cierra o descarta el inventario |
| Un plato concreto no descuenta | No está enlazado, o está en «No descontar» | Búscalo en Cuiner → Platos → Toda la carta |
| Se descuenta una botella por cada copa | Está enlazado como unidad entera, o faltan los «Litros por unidad» | Elige la medida de copa en el enlace y rellena los litros en la ficha del artículo, pestaña Formato y precio |
| Una bebida tiene muchas más unidades de las reales | Una entrada de botellas se guardó como cajas | Cuenta el artículo y revisa su último albarán |
| Un almacén se quedó a 0 | Se marcó «Poner a 0 lo que no he contado» en un recuento parcial | Vuelve a contar lo que falta |
