import type { HelpGuide } from '../help-types';

export const ALMACEN_GUIDES: HelpGuide[] = [
  {
    id: 'compras',
    title: 'Compras',
    summary: 'Pedidos a proveedores: listas, envío, recepción y control de precios.',
    paths: ['/dashboard/compras'],
    sections: [
      {
        title: 'Hacer un pedido desde una lista',
        steps: true,
        items: [
          'En **Listas**, crea una lista por proveedor y marca los artículos que sueles pedirle.',
          'Cuando toque pedir, escribe las cantidades y genera el pedido.',
          'Revísalo en **Pedidos** y envíalo al proveedor por el canal que tenga configurado.',
        ],
      },
      {
        title: 'Enviar el pedido por WhatsApp',
        items: [
          'En el pedido, pulsa **Enviar al proveedor** y después **Abrir WhatsApp**. Se abre el chat con el mensaje escrito y el pedido queda en **Enviado**.',
          'ChefChek no puede saber si el mensaje salió. Si no llegaste a mandarlo, pulsa **No lo he enviado** y el pedido vuelve a **Borrador**. El botón está en esa ventana y en el pedido, hasta que tenga un albarán vinculado.',
          'Si el mensaje ya se mandó y el pedido sigue en **Borrador**, pulsa **Enviar al proveedor** y **Marcar enviado**. No hace falta abrir WhatsApp. Queda con la fecha de hoy.',
          'La fila de WhatsApp solo sale si el proveedor lo tiene entre sus canales de pedido.',
        ],
      },
      {
        title: 'Precio previsto del pedido',
        items: [
          '**Precio est.** es lo que se calcula que costará cada caja, saco o pieza que pides. Sale del precio de compra del artículo con ese proveedor.',
          'Si las últimas entregas costaron bastante más o menos que eso, se usa lo que pagaste por cada una. Así, una caja de yogur sale por el precio de la caja aunque el proveedor facture por bote.',
          'Para que esto funcione, el albarán tiene que estar vinculado a su pedido y el artículo, pedido antes en la misma unidad.',
          'Lo que pides en kilos o litros, y lo que pides por primera vez, sale siempre con el precio de compra del artículo.',
          'Mientras el pedido no esté enviado puedes cambiar el precio a mano. Si lo borras y guardas, se vuelve a calcular.',
        ],
      },
      {
        title: 'Recibir la mercancía',
        items: [
          'Vincula el albarán al pedido: ChefChek compara lo pedido con lo recibido.',
          'Si algo ha fallado, anota una incidencia. Queda pendiente hasta que la cierres.',
          'Si el proveedor no va a traer el resto, pulsa **Cerrar pedido**.',
        ],
      },
      {
        title: 'Programaciones',
        items: ['El día y la hora que elijas se crea un pedido en borrador y te avisa. Nunca se envía nada solo.'],
      },
      {
        title: 'Precios',
        items: [
          '**Precios pactados** avisa si un proveedor cobra más de lo acordado, a partir del margen que fijes.',
          'En **Precios pactados**, **Por repasar** reúne los artículos cuyo pactado no coincide con lo que pagas ahora. Puedes usar el precio de ahora, mantener el pactado o escribir otro, y deshacer lo último.',
          'Si corriges a mano el formato de un artículo, su precio pactado se ajusta solo.',
          '**Catálogos** lee la tarifa de un proveedor y permite comparar varias.',
          '**Analítica** resume el gasto por artículo y por proveedor.',
        ],
      },
    ],
  },
  {
    id: 'albaranes',
    title: 'Albaranes',
    summary: 'Sube el albarán y marca la mercancía como recibida: entra en el almacén. La oficina lo revisa y confirma los precios.',
    paths: ['/dashboard/albaranes'],
    sections: [
      {
        title: 'Del papel al stock',
        steps: true,
        items: [
          'Pulsa **Nuevo albarán** y sube la foto o el PDF. Si tiene varias hojas, haz una foto de cada una.',
          'Comprueba el proveedor, la fecha y el total.',
          'Pulsa **Marcar mercancía recibida** cuando haya llegado: las cantidades entran en el almacén en ese momento.',
          'Revisa cada línea: que el artículo, la cantidad y el precio sean los del papel. Si el artículo no existe, créalo desde la línea.',
          'Confirma las líneas y después el albarán. Este paso puede hacerlo la oficina más tarde.',
        ],
      },
      {
        title: 'Recibido y sin confirmar',
        items: [
          'Lo recibido ya cuenta en el almacén y en los inventarios, aunque la oficina tarde en confirmarlo.',
          'Una línea sin artículo entra cuando la enlazas. Si falta aclarar qué es «1 ud», entra al aclararlo.',
          'Si corriges una cantidad, el artículo o el almacén, el stock cambia solo en la diferencia.',
          'Si eliminas el albarán, su mercancía sale del stock.',
          'En los albaranes que se marcaron como recibidos antes del 24/12/2026, la cantidad entra al confirmarlos.',
        ],
      },
      {
        title: 'Antes de confirmar',
        items: [
          'Confirmar actualiza los precios, y no se puede deshacer.',
          'Si un precio cambia mucho, ChefChek te avisa. Suele ser un error de lectura o de unidad.',
          'Si pregunta si una «ud» es la caja o la botella, mira el papel. Una respuesta equivocada multiplica la entrada por las unidades de la caja.',
        ],
      },
      {
        title: 'Otras opciones',
        items: [
          'Vincula el albarán a su pedido para comparar lo pedido y lo recibido.',
          'Si has devuelto algo al repartidor, anótalo en **Devoluciones al proveedor**.',
          'Los albaranes de más de dos meses pasan a **Archivados**.',
        ],
      },
    ],
  },
  {
    id: 'articulos',
    title: 'Artículos',
    summary: 'Todo lo que compras, con su formato, su precio, su proveedor y sus alérgenos.',
    paths: ['/dashboard/articulos', '/dashboard/historico-precios'],
    sections: [
      {
        title: 'Formato y precio',
        items: [
          'El **formato de compra** dice cómo llega el artículo. Ejemplo: una caja de 6 botellas.',
          'La unidad de referencia dice cómo se cuenta y se usa en las recetas: kilos, litros o unidades.',
          'En las bebidas, rellena los **Litros por unidad**. Sin ese dato no se puede descontar una copa.',
          'La **merma** es la parte que no se aprovecha y encarece el coste en las recetas.',
        ],
      },
      {
        title: 'Lo demás de la ficha',
        items: [
          '**Proveedor y Stock**: quién lo vende, a qué precio y cuándo avisar de stock bajo.',
          '**Hist. Precios**: cómo ha cambiado lo que pagas.',
          '**Conservación** y **Alérgenos**: se usan en las etiquetas y en las recetas.',
        ],
      },
      {
        title: 'Mantener el catálogo limpio',
        items: [
          'Si hay dos fichas del mismo producto, usa **Fusionar**: las recetas, el stock y los precios pasan a una sola.',
          'Agrupa los artículos por categorías. También sirven para decidir en qué almacén se guarda cada cosa.',
          'Marca varios artículos para cambiarles la categoría o desactivarlos de una vez.',
        ],
      },
    ],
  },
  {
    id: 'proveedores',
    title: 'Proveedores',
    summary: 'Datos de cada proveedor, lo que te vende y cómo evolucionan sus precios.',
    paths: ['/dashboard/proveedores'],
    sections: [
      {
        title: 'La ficha',
        items: [
          'Guarda los datos fiscales, el contacto, las condiciones y por dónde se le envían los pedidos.',
          'Si en los albaranes sale con otro nombre, escríbelo en **Razón social**: así se le reconoce al subir el papel.',
          'En la ficha ves sus artículos, sus precios pactados y el histórico.',
        ],
      },
      {
        title: 'Eliminar un proveedor',
        items: ['Si tiene artículos, puedes pasarlos antes a otro proveedor. El eliminado va a la Papelera y se puede recuperar.'],
      },
    ],
  },
  {
    id: 'almacenes-e-inventario',
    title: 'Almacenes e inventario',
    summary: 'Qué hay y dónde está: almacenes, movimientos, traspasos y recuentos.',
    paths: ['/dashboard/warehouse'],
    sections: [
      {
        title: 'Qué cambia el stock',
        items: [
          'Marcar la mercancía de un albarán como recibida lo sube. Confirmarlo después solo cambia los precios y las cantidades que se corrijan.',
          'Las ventas de Cuiner lo bajan, si está activado el módulo y los platos están enlazados.',
          'Cerrar un inventario lo deja en lo contado.',
          'Un traspaso mueve existencias de un almacén a otro, pero no cambia el total.',
        ],
      },
      {
        title: 'Hacer inventario',
        steps: true,
        items: [
          'Entra en **Inventarios** y pulsa **Contar** en un almacén. También puedes abrir el almacén y pulsar **Contar este almacén**: es lo mismo.',
          'La primera vez, haz los almacenes pequeños y deja el predeterminado para el final. La lista te dice cuáles faltan.',
          'Lee qué pasará al cerrar y pulsa **Empezar a contar**.',
          'Apunta lo que hay de cada artículo. Varias personas pueden contar a la vez: los recuentos se suman.',
          'Pulsa **Cerrar inventario**. Hasta entonces el stock no cambia.',
        ],
      },
      {
        title: 'Contar más rápido',
        items: [
          'Dentro de un almacén, toca un artículo de su lista para contarlo directamente.',
          'Lo que compras a peso y guardas en raciones se puede **Contar por piezas**. Escribe lo que pesa cada una la primera vez y queda guardado.',
          'Si el artículo tiene contador de platos, ves lo que marca y puedes usar esa cifra. Es el total de todos los sitios, no solo de este almacén.',
        ],
      },
      {
        title: 'Platos elaborados',
        items: [
          'Lo que ya está hecho también cuenta. Salen solos los platos que se guardan en ese almacén, según **Se guarda en** de su contador de platos, y los que contaste ahí la última vez. Tócalos para apuntar cuántos hay.',
          'Para los demás, pulsa **Contar un elaborado**. Salen primero los que tienen contador de platos o etiquetas sin retirar. Con el buscador encuentras cualquier receta, también fondos y salsas.',
          'Apunta raciones o kilos ya hechos. Arriba ves cuánto pesa y cuánto cuesta una ración: compruébalo antes de contar piezas sueltas.',
          'Valen lo que cuesta la receta completa, con su guarnición. Si guardas solo una parte y tiene receta propia, cuenta esa.',
          'La cifra del contador es una ayuda: no cuenta hasta que la apuntas. Es el total de todos los sitios.',
          'Suman su valor al inventario, que queda fijo al cerrar. No cambian el stock de los artículos.',
          'Si lo que apuntas no coincide con el contador de platos, te pregunta si quieres corregirlo. El contador suma todos los sitios: comprueba **Raciones que hay en total** antes de confirmar. Con **Dejarlo como está** el contador no cambia.',
          'La pregunta solo sale a quien puede hacer recuentos en el Contador de platos. Si ese plato se carga en Cuiner, te dice que lo corrijas allí.',
          'Al descontar las ventas de Cuiner se gasta primero lo que contaste hecho. Cuando se acaba, cada venta vuelve a gastar ingredientes.',
          'Cuenta en el mismo inventario los platos hechos y sus ingredientes: así no se resta dos veces lo mismo.',
          'Si ya lo has contado en otro almacén estos días, te lo dice para que no lo repitas.',
        ],
      },
      {
        title: 'Qué pasa al cerrar',
        items: [
          'El almacén se queda con lo que has contado. Lo que no cuentes no se toca.',
          '**Primer recuento**: la diferencia se resta del almacén predeterminado, donde figura lo comprado. ChefChek lo hace así cuando ese almacén no se ha contado nunca.',
          '**Recuento normal**: las demás veces, y siempre en el predeterminado. Los demás almacenes no cambian.',
          'El primer recuento no corrige el total. Si el general figura con 100 botellas y cuentas 40 en la bodega, quedan 60 en el general aunque no existan. Se corrige al contar el general: lo que no esté, apúntalo a 0.',
          'Si ya habías contado ese almacén fuera de ChefChek y su stock es bueno, pulsa **Ya lo había contado antes**.',
        ],
      },
      {
        title: 'Si sale algo que no va en ese almacén',
        items: [
          'Si es uno solo, tócalo y pulsa **No se guarda aquí**.',
          'Si son varios, pulsa **Quitar lo que no va aquí** en el recuento, márcalos y pulsa **No se guardan aquí**.',
          'Elige su almacén. Desde entonces entran ahí sus albaranes y salen de ahí sus ventas, aunque su categoría vaya a otro.',
          'Si no lo sabes, elige **No lo sé todavía**. Quedan en **Dónde se guarda**, en **Artículos sin sitio**, y mientras tanto se cuentan en el almacén predeterminado.',
          'Si aún figuran existencias, decides si traspasarlas, apuntar 0 o dejarlas. Si las dejas, el artículo sigue saliendo.',
          'Lo que ya has contado no se puede quitar: borra antes su recuento.',
        ],
      },
      {
        title: 'Artículos en negativo',
        items: [
          '**Sin constar aquí** quiere decir que ha salido más de lo que figuraba en ese almacén. Suele pasar si el albarán entró en otro.',
          'Cuenta lo que hay. Si no queda, pulsa **No queda nada**. Al cerrar se corrige.',
          'Si cierras y falta alguno, ChefChek te avisa. **Contar los que faltan** deja solo esos en la lista.',
        ],
      },
      {
        title: 'Cuidado con esto',
        items: [
          'Marca como recibidos los albaranes de lo que ya ha llegado antes de contarlo. Así no se suma otra vez.',
          'Si llega más de un artículo que ya habías contado, se añade a lo contado al cerrar.',
          'Un inventario a medias detiene el descuento de ventas en todos los almacenes. Las ventas no se pierden: esperan a que lo cierres o lo descartes.',
          'Marca **Poner a 0 lo que no he contado** solo si has contado el almacén entero. También pone a 0 los platos elaborados sin contar y lo que haya llegado mientras tanto y no hayas contado.',
          'Si era una prueba, pulsa **Descartar**: se borra el recuento y el stock no cambia.',
        ],
      },
      {
        title: 'Dónde se guarda cada cosa',
        items: [
          'En **Dónde se guarda** eliges el almacén de cada categoría. Ahí entran sus albaranes y de ahí salen sus ventas.',
          'Un artículo puede ir a un almacén distinto del de su categoría, o quedar en **Artículos sin sitio** hasta que lo elijas.',
          'Una cava puede marcarse para vender primero de ella. Cuando se vacía, se descuenta del almacén general.',
        ],
      },
    ],
  },
];
