import type { HelpGuide } from '../help-types';

export const HERRAMIENTAS_GUIDES: HelpGuide[] = [
  {
    id: 'asistente-ia',
    title: 'Asistente IA',
    summary: 'Pregunta con tus palabras sobre precios, compras, recetas y stock.',
    paths: ['/dashboard/asistente'],
    sections: [
      {
        title: 'Cómo preguntar',
        items: [
          'Escribe como hablas. Ejemplo: «¿A cuánto pagamos el tomate este mes?».',
          'Concreta el artículo, el proveedor o las fechas para que acierte más.',
          'También lo tienes en el botón flotante de cualquier pantalla.',
          'Puede equivocarse: comprueba el dato antes de tomar una decisión importante.',
        ],
      },
    ],
  },
  {
    id: 'cuiner',
    title: 'Cuiner (TPV)',
    summary: 'Conecta ChefChek con el TPV: las ventas descuentan stock y los albaranes se envían a Cuiner.',
    paths: ['/dashboard/cuiner'],
    sections: [
      {
        title: 'Enlazar los platos',
        steps: true,
        items: [
          'En **Platos → Por enlazar** están los platos vendidos que aún no descuentan stock, con una propuesta.',
          'Revisa los **Claros** y enlázalos todos con un botón.',
          'En **Por mirar**, resuelve la duda escrita debajo de cada uno.',
          'En **Sin propuesta**, elige una receta o un artículo, o crea antes la receta.',
        ],
      },
      {
        title: '¿Receta o artículo?',
        items: [
          'Un plato, un cóctel o cualquier compuesto va con su **receta**: cada venta gasta sus ingredientes, o lo que ya contaste hecho en el inventario.',
          'Una botella o un refresco enteros van con su **artículo**, 1 unidad por venta.',
          'Una copa, un chupito o una caña van con el artículo y su medida en centilitros. La ficha necesita los **Litros por unidad**.',
          'Las notas como «sin salsa» van en **No descontar**.',
        ],
      },
      {
        title: 'Platos que se comparten en un menú',
        items: [
          'Cuiner cuenta un plato por comensal, aunque en la mesa se ponga uno para varios.',
          'En **Platos → En menús**, elige el menú y pulsa **Poner reparto** en el plato: di qué receta sale y para cuántas personas es.',
          'Con «4 personas», un menú para 8 resta 2 raciones. Lo que se pide con precio en la misma mesa resta como en la carta.',
          'El reparto vale para las ventas que aún no se han descontado. Lo ya descontado no cambia.',
        ],
      },
      {
        title: 'Descontar las ventas',
        items: [
          'En **Ventas**, marca **Descontar las ventas automáticamente**. Se hace cada día a las 5:30 y a las 18:30.',
          'Con **Aplicar ventas** se descuentan en ese momento.',
          'Lo vendido antes del último recuento de un artículo no se resta, porque ya faltaba al contar.',
          'Si contaste un plato ya hecho, sus ventas gastan primero esas raciones. Lo ves en **Sale de lo ya hecho**. Vale también para salsas y fondos que van dentro de otros platos.',
          'Cada venta sale del almacén donde se guarda el artículo. El almacén que se elige en **Conector y envíos** es solo para los que no tienen sitio asignado.',
          'Si enlazas un plato más tarde, sus ventas en espera se descuentan en la siguiente pasada.',
        ],
      },
      {
        title: 'Si no descuenta',
        items: [
          'Mira si hay un inventario a medio contar: hasta que lo cierres o lo descartes no se descuenta nada.',
          'Busca el plato en **Platos → Toda la carta** y comprueba su enlace.',
          'Si cada copa descuenta una botella, falta la medida en el enlace o los litros en la ficha.',
        ],
      },
      {
        title: 'Enviar albaranes',
        items: [
          'Enlaza antes los proveedores y los artículos en sus pestañas.',
          'En **Conector y envíos** ves los últimos envíos y si el modo es de simulación o real. En real se escriben en Cuiner.',
        ],
      },
    ],
  },
  {
    id: 'correo',
    title: 'Correo',
    summary: 'El buzón del restaurante dentro de ChefChek.',
    paths: ['/dashboard/correo'],
    sections: [
      {
        title: 'Leer y responder',
        items: [
          'Abrir un correo aquí no lo marca como leído en Outlook ni en el móvil.',
          'Con **Redactar** o **Responder** escribes en nombre del restaurante.',
          'Si llega un albarán adjunto, usa **Pasar a albarán** y ChefChek lee sus líneas.',
        ],
      },
      {
        title: 'Quién puede usarlo',
        items: ['Gerencia y las personas autorizadas en su ficha de Empleados. Leer y enviar son permisos distintos.'],
      },
    ],
  },
  {
    id: 'notas',
    title: 'Notas',
    summary: 'Notas del equipo para no olvidar nada, con aviso si hace falta.',
    paths: ['/dashboard/notas'],
    sections: [
      {
        title: 'Usar las notas',
        items: [
          'Pulsa **Nueva nota**, escribe el texto y di quién eres.',
          'Puedes ponerle etiqueta, fijarla arriba o pedir un aviso para un día y una hora.',
          'Si marcas **Solo para mí**, no la ve nadie más, tampoco gerencia.',
          'Al marcarla como hecha queda apuntado quién y cuándo.',
        ],
      },
    ],
  },
  {
    id: 'papelera',
    title: 'Papelera',
    summary: 'Lo que se elimina llega aquí primero y se puede recuperar.',
    paths: ['/dashboard/papelera'],
    sections: [
      {
        title: 'Recuperar o borrar',
        items: [
          'Busca el elemento y recupéralo para que vuelva a su sitio.',
          'El borrado definitivo no se puede deshacer.',
        ],
      },
    ],
  },
  {
    id: 'copias-de-seguridad',
    title: 'Copias de seguridad',
    summary: 'Copias de los datos del restaurante, para poder volver atrás si algo falla.',
    paths: ['/dashboard/backups'],
    sections: [
      {
        title: 'Guardar',
        items: [
          'ChefChek hace una copia cada día. También puedes crear una a mano.',
          'Puedes guardar otra copia cifrada en tu propia cuenta. Crea antes la clave de recuperación y guárdala fuera de ChefChek: sin ella, esas copias no se pueden leer.',
        ],
      },
      {
        title: 'Antes de restaurar',
        items: ['Restaurar reemplaza **todos** los datos actuales por los de la copia. Lo hecho después de esa copia se pierde.'],
      },
    ],
  },
  {
    id: 'ajustes',
    title: 'Ajustes',
    summary: 'Datos del restaurante, módulos, accesos y preferencias de ChefChek.',
    paths: ['/dashboard/settings'],
    sections: [
      {
        title: 'Lo que se cambia aquí',
        items: [
          'Los **módulos** que usa el restaurante. Si apagas uno, desaparecen del menú sus pantallas y su guía de esta ayuda.',
          'Qué puede ver cada rol.',
          'La pantalla de inicio de cada dispositivo y de cada tipo de cuenta.',
          'Las claves de inteligencia artificial, la impresora de etiquetas y el correo.',
        ],
      },
      {
        title: 'Quién puede cambiarlos',
        items: ['Las personas con rol Usuario solo ven la configuración de la impresora de etiquetas.'],
      },
    ],
  },
];
