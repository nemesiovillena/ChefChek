import type { HelpGuide } from '../help-types';

export const GESTION_Y_CONTENIDO_GUIDES: HelpGuide[] = [
  {
    id: 'gestion',
    title: 'Gestión',
    summary: 'Ventas, costes y resultados del restaurante con los datos del TPV.',
    paths: ['/dashboard/gestion'],
    sections: [
      {
        title: 'Qué hay en cada apartado',
        items: [
          '**Panel de cifras**: ventas y evolución del periodo que elijas.',
          '**Costes y márgenes**: lo que cuesta la materia prima frente a lo que vendes.',
          '**Rentabilidad de la carta**: qué platos se venden y dejan margen, y cuáles conviene revisar.',
          '**Calendario**: ventas día a día.',
          '**Resultados**: ingresos y gastos, con el balance del gestor si lo importas.',
          '**Informes**: ventas, caja, IVA, compras, personal y otros listados para descargar.',
          '**Tickets** y **Anulaciones**: el detalle de lo cobrado, lo anulado y lo invitado.',
        ],
      },
      {
        title: 'Para leer bien las cifras',
        items: [
          'Las fechas son días de caja: lo cobrado después de medianoche cuenta en el día de esa caja.',
          'Los márgenes dependen de que los platos tengan receta y estén enlazados en Cuiner.',
          'Compara meses completos y la misma temporada. Un mes suelto puede engañar.',
        ],
      },
    ],
  },
  {
    id: 'menus',
    title: 'Menús',
    summary: 'Los menús del restaurante, para reutilizarlos en la carta digital.',
    paths: ['/dashboard/menus'],
    sections: [
      {
        title: 'Crear un menú',
        steps: true,
        items: [
          'Escribe el nombre y la descripción, y pulsa **Crear Menú**.',
          'Actívalo cuando esté en uso y desactívalo cuando deje de servirse.',
        ],
      },
    ],
  },
  {
    id: 'menu-digital',
    title: 'Menú digital',
    summary: 'Cartas que el cliente abre en su móvil con un código QR.',
    paths: ['/dashboard/digital-menu'],
    sections: [
      {
        title: 'Publicar una carta',
        steps: true,
        items: [
          'Pulsa **Nueva Carta**, ponle nombre y elige el menú que enseña.',
          'Marca **Activar carta** para que el público pueda verla.',
          'En **Código QR**, genera el código y descárgalo para imprimirlo.',
        ],
      },
      {
        title: 'Todavía no disponible',
        items: ['Las traducciones y las estadísticas detalladas aún están en desarrollo.'],
      },
    ],
  },
  {
    id: 'wiki',
    title: 'Wiki',
    summary: 'Procedimientos de la cocina y documentos para que los consulte el equipo.',
    paths: ['/dashboard/wiki-procedimientos'],
    sections: [
      {
        title: 'Escribir un procedimiento',
        steps: true,
        items: [
          'Pulsa **Nuevo Artículo** y ponle un título que se entienda.',
          'Escribe el contenido y añade una categoría o etiquetas para encontrarlo después.',
        ],
      },
    ],
  },
  {
    id: 'web',
    title: 'Web',
    summary: 'La web pública del restaurante: carta, menús e información, gestionada desde ChefChek.',
    paths: ['/dashboard/web'],
    sections: [
      {
        title: 'Preparar la carta',
        steps: true,
        items: [
          'Crea las categorías: entrantes, carnes, vinos…',
          'Pulsa **Añadir desde el TPV** y elige los platos. Entran ocultos.',
          'Ponles nombre, foto y alérgenos, y enciéndelos. En la web solo sale lo que está encendido.',
        ],
      },
      {
        title: 'Precios y publicación',
        items: [
          'El precio viene del TPV, salvo que escribas otro en ChefChek.',
          'En **Configuración** eliges la dirección, las secciones y los idiomas.',
          'Mientras la web esté en borrador, solo se ve con el enlace de vista previa.',
        ],
      },
    ],
  },
];
