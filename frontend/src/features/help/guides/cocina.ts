import type { HelpGuide } from '../help-types';

export const COCINA_GUIDES: HelpGuide[] = [
  {
    id: 'produccion',
    title: 'Producción',
    summary: 'Organiza lo que hay que preparar: lotes de trabajo con sus órdenes, responsables y fechas.',
    paths: ['/dashboard/production'],
    sections: [
      {
        title: 'Preparar un lote',
        steps: true,
        items: [
          'Pulsa **Nuevo lote** y ponle título, fecha, prioridad y zona de cocina.',
          'Añade dentro cada tarea con **Nueva orden**.',
          'Marca cada orden cuando esté hecha. Con **Completar lote** se cierra el lote entero.',
        ],
      },
      {
        title: 'En el día a día',
        items: [
          'Si algo no da tiempo, usa **Posponer o trasladar** para cambiar la fecha o pasarlo a otro lote.',
          'Las tareas pendientes también pueden salir en la pantalla de inicio, según cómo esté configurada.',
          'En **Historial** están los lotes anteriores.',
        ],
      },
    ],
  },
  {
    id: 'recetas',
    title: 'Recetas',
    summary: 'Recetas de platos y bebidas con su elaboración, su coste (escandallo) y sus alérgenos.',
    paths: ['/dashboard/recipes'],
    sections: [
      {
        title: 'Crear una receta',
        steps: true,
        items: [
          'Pulsa **Crear Receta** y escribe el nombre y las raciones que salen.',
          'Añade los ingredientes eligiendo el artículo, la cantidad y la unidad.',
          'Si lleva otra receta dentro, como una salsa, añádela en **Sub-recetas**.',
          'Escribe los pasos en **Elaboración**.',
        ],
      },
      {
        title: 'Coste y precio',
        items: [
          'El coste sale solo del precio de los artículos. Si cambia un precio de compra, cambia el coste de la receta.',
          'La **merma** es del artículo: si la cambias en una receta, cambia en todas las que lo usan.',
          'Con el margen que quieras ganar, ChefChek calcula el precio de venta con IVA y sin IVA.',
        ],
      },
      {
        title: 'Alérgenos y documentos',
        items: [
          'Los alérgenos salen de los artículos. Revísalos si cambias un ingrediente.',
          'Desde la receta puedes imprimirla, sacar su ficha técnica, ver su coste o emitir una etiqueta.',
          'Marca **Es bebida** en cócteles y otras bebidas: salen en su propia pestaña.',
        ],
      },
    ],
  },
  {
    id: 'contador-de-platos',
    title: 'Contador de platos',
    summary: 'Cuántas raciones quedan de cada plato, con aviso cuando quedan pocas.',
    paths: ['/dashboard/raciones'],
    sections: [
      {
        title: 'Cómo se mueve el número',
        items: [
          'Sube al etiquetar, con las raciones que pongas en la etiqueta.',
          'Baja con los platos de Cuiner enlazados: al pedirlos si el plato tiene contador en Cuiner, o al llegar la venta cobrada si no lo tiene.',
          'A veces el TPV apunta dos veces el mismo plato. Cuando llega el ticket cobrado, ChefChek compara lo pedido en la mesa con lo cobrado y devuelve lo que sobra, también en Cuiner. En el historial sale como «Pedido repetido en el TPV».',
          'Lo que sale de cocina sin pasar por el TPV no se resta solo: apúntalo con **Ajustar ±** o haz un **Recuento**. Los menús concertados tampoco restan, porque el ticket no dice qué platos llevan.',
          'Baja también al marcar una etiqueta como **Consumida** o **Desechada**, o al anularla: se restan las raciones que le queden, no las ya vendidas. En el historial, las dos primeras salen como «Etiqueta retirada».',
          'También puedes corregirlo a mano: **Recuento** pone la cantidad que hay y **Ajustar ±** suma o resta.',
        ],
      },
      {
        title: 'No contar dos veces la misma tanda',
        items: [
          'Si vas a etiquetar la tanda, no la sumes antes con **Ajustar ±**: la etiqueta ya la suma.',
          'Si ya la sumaste a mano o en el TPV, al etiquetar ChefChek pregunta **¿Son las raciones que ya se sumaron?** Con **Sí, son las mismas** no se suman otra vez.',
          'Si la etiqueta es reciente y sumas con **Ajustar ±**, tienes que marcar **Son otras raciones, sin etiqueta**.',
          'Se tiene en cuenta lo cargado en las últimas 12 horas. Lo cambias en Configuración → Contador de platos.',
        ],
      },
      {
        title: 'Crear un contador',
        steps: true,
        items: [
          'Pulsa **Nuevo contador** y elige la receta o el artículo que se cuenta.',
          'Enlaza los platos de Cuiner que lo gastan y cuántas raciones gasta cada venta.',
          'Indica en **Avisar cuando queden** a partir de cuántas quieres el aviso.',
          'Si cuenta una receta, elige en **Se guarda en** el congelador o la cámara donde dejas el plato hecho.',
        ],
      },
      {
        title: 'Contador e inventario',
        items: [
          'Con **Se guarda en** elegido, el plato hecho sale en el inventario de ese almacén, en **Platos elaborados**, con lo que marca el contador. Sale aunque marque 0.',
          'Los contadores de artículos no tienen ese campo: su sitio se elige en **Dónde se guarda**, en Almacenes.',
          'Al hacer inventario puedes usar la cifra del contador, pero son cuentas aparte: el contador no cambia el stock, y el inventario solo cambia el contador si tú lo confirmas.',
          'Eso pasa con los platos elaborados: si lo que apuntas no coincide con el contador, ChefChek pregunta **¿Corregir el contador de platos?** En el historial queda como «Recuento», con el nombre del almacén.',
        ],
      },
      {
        title: 'Si no cuadra',
        items: [
          'Cuenta lo que hay y usa **Recuento**. Si cargas en ChefChek y en el TPV, el cambio pasa también a Cuiner.',
          'Haz el **Recuento** aunque la cifra coincida: queda en el historial. Las ventas de mesas servidas antes de contar ya no se restan después.',
          'Cuenta sin servicio en marcha: mientras hay mesas pidiendo, el número sigue cambiando.',
          '**Vendido sin raciones** muestra lo que se vendió de más. Suele ser una etiqueta sin raciones o un recuento pendiente.',
          'Si hay etiquetas caducadas con raciones, ChefChek pregunta si siguen disponibles o se han tirado.',
        ],
      },
    ],
  },
  {
    id: 'captura-de-recetas',
    title: 'Captura de recetas',
    summary: 'Trae una receta de una web, un texto o una foto, y la inteligencia artificial la pasa al formato de ChefChek.',
    paths: ['/dashboard/captura-recetas'],
    sections: [
      {
        title: 'Capturar',
        steps: true,
        items: [
          'Elige el origen: **Enlace**, **Pegar texto** o **Foto o PDF** (hasta 5 MB).',
          'Espera a que ponga **Lista para revisar**.',
          'Revisa los ingredientes y asigna a cada uno su artículo.',
          'Pásala a Recetas.',
        ],
      },
      {
        title: 'Ten en cuenta',
        items: [
          'Las redes sociales, los vídeos y las webs de pago no se pueden leer. En ese caso, pega el texto.',
          'Si quedan ingredientes sin asignar, la receta se crea inactiva: su coste y sus alérgenos están incompletos hasta que los añadas.',
        ],
      },
    ],
  },
  {
    id: 'fichas-tecnicas',
    title: 'Fichas técnicas',
    summary: 'Documentos en PDF generados a partir de las recetas.',
    paths: ['/dashboard/technical-sheets'],
    sections: [
      {
        title: 'Generar una ficha',
        steps: true,
        items: [
          'Completa antes la receta: ingredientes, pasos, foto y raciones.',
          'Pulsa **Nueva Ficha** y elige la receta.',
          'Ábrela con **Ver / descargar PDF**.',
        ],
      },
    ],
  },
  {
    id: 'notificaciones-de-sala',
    title: 'Notificaciones de Sala',
    summary: 'Reservas, menús y encargos que sala comunica a cocina, ordenados por fecha.',
    paths: ['/dashboard/sala-notificaciones'],
    sections: [
      {
        title: 'Avisar a cocina',
        steps: true,
        items: [
          'Pulsa **Crear** y rellena el nombre, la fecha del evento y el servicio.',
          'Añade los comensales, el menú, las observaciones y las alergias.',
          'Guárdala. Aparece en **Pendiente**, agrupada por semana.',
        ],
      },
      {
        title: 'Seguimiento',
        items: [
          'Si pone **Falta menú**, el cliente aún no lo ha elegido: complétalo cuando lo sepas.',
          'Al terminar, cambia su estado a completado. En el ordenador también puedes arrastrarla a **Completado**.',
        ],
      },
    ],
  },
];
