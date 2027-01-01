import type { HelpGuide } from '../help-types';

export const SEGURIDAD_GUIDES: HelpGuide[] = [
  {
    id: 'appcc',
    title: 'APPCC',
    summary: 'Los controles sanitarios de la cocina y el registro de cada medición.',
    paths: ['/dashboard/appcc'],
    sections: [
      {
        title: 'Crear un control',
        steps: true,
        items: [
          'Pulsa **Nuevo Control** y di qué se mide. Ejemplo: la temperatura de una cámara.',
          'Escribe su límite crítico y cada cuánto se comprueba.',
        ],
      },
      {
        title: 'Registrar una medición',
        steps: true,
        items: [
          'En **Mediciones**, pulsa **Nueva Medición**.',
          'Elige el control y escribe el valor real.',
          'Si está fuera del límite, explica en las notas qué has hecho.',
        ],
      },
    ],
  },
  {
    id: 'alergenos',
    title: 'Alérgenos',
    summary: 'La lista de alérgenos según el Reglamento UE 1169/2011.',
    paths: ['/dashboard/allergens'],
    sections: [
      {
        title: 'Cómo llegan a los platos',
        items: [
          'Los alérgenos se marcan en la ficha de cada artículo.',
          'Las recetas los toman de sus ingredientes y las etiquetas, de la receta o del artículo.',
          'Si un proveedor cambia la composición de un producto, corrige el artículo.',
        ],
      },
    ],
  },
  {
    id: 'etiquetado',
    title: 'Etiquetado y caducidades',
    summary: 'Etiquetas con lote y fecha para lo que elaboras o manipulas, y aviso de lo que va a caducar.',
    paths: ['/dashboard/etiquetado', '/dashboard/appcc/caducidades'],
    sections: [
      {
        title: 'Emitir una etiqueta',
        steps: true,
        items: [
          'Pulsa **Nueva etiqueta** y elige un plato con receta, un plato sin receta o un artículo manipulado.',
          'Indica quién la hace, la cantidad y las raciones.',
          'Elige el lote de cada ingrediente. Si no aparece, escríbelo como figura en el envase.',
          'Comprueba el consumo preferente e imprime.',
        ],
      },
      {
        title: 'Después',
        items: [
          'Si te has equivocado, corrígela el mismo día o anúlala. No se borra: queda en el histórico.',
          'Si congelas algo ya etiquetado, usa **Congelar**. Se mantiene el lote y se recalcula la fecha.',
          'Cuando se gaste o se tire, márcala como **Consumida** o **Desechada**. Así deja de avisar.',
        ],
      },
      {
        title: 'Caducidades',
        items: [
          'Muestra las etiquetas activas. Selecciona una o varias y pulsa **Consumidas** o **Desechadas** para retirarlas. No se borran: quedan en el registro sanitario.',
          'Si la etiqueta suma en el contador de platos, al retirarla se restan las raciones que le queden. Da igual si se han consumido o desechado.',
          'Las raciones sumadas sin etiqueta no salen aquí. Corrígelas en **Contador de platos** con **Ajustar ±** o **Recuento**.',
          'Si te equivocas, abre la etiqueta el mismo día y pulsa **Deshacer retirada**. Las raciones vuelven al contador.',
        ],
      },
    ],
  },
  {
    id: 'sicted',
    title: 'SICTED',
    summary: 'Los registros y evidencias que pide el sistema de calidad turística.',
    paths: ['/dashboard/sicted'],
    more: { label: 'Guía completa de SICTED', href: '/dashboard/sicted/ayuda' },
    sections: [
      {
        title: 'Cada día',
        steps: true,
        items: [
          'Abre **Hojas de hoy** y elige quién eres, aunque uses una cuenta compartida.',
          'Marca cada tarea cuando la hagas. Si algo no se ha podido hacer, anota el motivo.',
          'La persona responsable valida las hojas que lo pidan.',
        ],
      },
      {
        title: 'Si terminas después de medianoche',
        items: [
          'El día de las hojas acaba a las **3:00**. Hasta esa hora, **Hojas de hoy** sigue mostrando la fecha y las hojas del día anterior, y lo que marques cuenta para ese día.',
          'A las 3:00 salen las hojas del día nuevo. Las diarias que queden sin completar pasan a **Atrasadas**.',
        ],
      },
      {
        title: 'Ten en cuenta',
        items: [
          'Lo registrado no se puede borrar ni cambiar. Un error se corrige con una anotación nueva.',
          'ChefChek no concede el distintivo: prepara las evidencias que revisa el evaluador.',
          'Las averías se anotan en **Mantenimiento** y las quejas, en **Cliente**.',
        ],
      },
    ],
  },
];
