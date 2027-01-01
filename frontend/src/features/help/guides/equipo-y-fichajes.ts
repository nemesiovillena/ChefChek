import type { HelpGuide } from '../help-types';

export const EQUIPO_GUIDES: HelpGuide[] = [
  {
    id: 'empleados',
    title: 'Empleados',
    summary: 'Las personas del equipo, sus cuentas, sus puestos y lo que puede ver cada una.',
    paths: ['/dashboard/users'],
    sections: [
      {
        title: 'Dar de alta',
        steps: true,
        items: [
          'Pulsa **Nueva persona** y rellena su nombre, su acceso, su rol y su puesto.',
          'Completa sus datos laborales si vais a usar Fichajes o Turnos.',
        ],
      },
      {
        title: 'Permisos',
        items: [
          'El **rol** marca lo máximo que puede ver una persona. El **puesto** puede ocultarle más cosas, pero nunca enseñarle más.',
          'Una **cuenta compartida** es para un dispositivo de cocina, no para una persona. Al registrar tareas hay que elegir quién las hace.',
          'Si alguien se va, desactiva su cuenta: deja de poder entrar y se conserva lo que registró.',
        ],
      },
    ],
  },
  {
    id: 'mi-espacio',
    title: 'Portal del empleado',
    summary: 'Cada persona consulta lo suyo y pide cambios; gerencia responde desde una sola bandeja.',
    paths: ['/dashboard/mi-espacio', '/dashboard/rrhh'],
    sections: [
      {
        title: 'Mi espacio',
        items: [
          'Consulta tus próximos turnos, tus ausencias y tus documentos.',
          'Para cambiar un dato personal, envía una solicitud. No cambia hasta que se aprueba.',
          'Confirma la lectura de los documentos que lo pidan y sube tus justificantes en PDF o foto.',
        ],
      },
      {
        title: 'Para gerencia',
        items: [
          '**Solicitudes del equipo** reúne los cambios de datos, las correcciones de fichaje y las ausencias pendientes.',
          '**Documentos del equipo** permite enviar un documento a una o varias personas, con caducidad y acuse de lectura.',
          'Las nóminas no se gestionan en ChefChek.',
        ],
      },
    ],
  },
  {
    id: 'turnos-y-ausencias',
    title: 'Turnos y ausencias',
    summary: 'La semana del equipo, las vacaciones, los permisos y las bajas.',
    paths: ['/dashboard/turnos'],
    sections: [
      {
        title: 'Planificar la semana',
        steps: true,
        items: [
          'Toca **+** en el día de una persona para crear su turno, o copia la semana anterior.',
          'Arrastra un turno para cambiarlo de día o de persona.',
          'Mira los avisos de descanso y de horas. Son orientativos y no impiden publicar.',
          'Pulsa **Publicar**. Hasta entonces el turno es un borrador y el equipo no lo ve.',
        ],
      },
      {
        title: 'Vacaciones y ausencias',
        items: [
          'Cada persona ve su saldo y solicita los días desde su cuenta.',
          'Gerencia aprueba o rechaza, y registra las bajas. No anotes diagnósticos.',
          'Los festivos hay que darlos de alta cada año.',
        ],
      },
      {
        title: 'Plan frente a real',
        items: ['Compara los turnos publicados con lo fichado: retrasos, salidas antes de hora y quién no ha fichado.'],
      },
    ],
  },
  {
    id: 'fichajes',
    title: 'Fichajes',
    summary: 'Fichar la entrada, las pausas y la salida, y llevar el registro de jornada que exige la ley.',
    paths: ['/dashboard/check-in'],
    sections: [
      {
        title: 'Fichar',
        items: [
          'Entra en **Fichar** y pulsa entrada, pausa o salida.',
          'En la tablet, toca tu nombre y escribe tu clave.',
          'Sin conexión también se puede fichar desde la pantalla de fichaje: se envía al volver la red.',
        ],
      },
      {
        title: 'Si te has olvidado',
        items: [
          'Ve a **Registro de jornada** y solicita la corrección con su motivo.',
          'Un fichaje nunca se borra ni se modifica. La corrección se añade aparte y queda en el informe.',
        ],
      },
      {
        title: 'Horas de más y de menos',
        items: [
          'En **Registro de jornada**, cada semana de lunes a domingo se compara con las horas semanales de la ficha de la persona.',
          'El **Saldo del mes** suma esas semanas: lo que falta en una se descuenta de lo que sobra en otra.',
          'En una semana partida entre dos meses, cada día cuenta en el suyo. Las horas pactadas se reparten según los turnos del planificador o, si no hay turnos, por días.',
          'La semana en curso no cuenta hasta que acaba.',
          'Las ausencias aprobadas bajan las horas pactadas de su semana. Una semana sin ninguna hora trabajada no resta.',
        ],
      },
      {
        title: 'Para gerencia',
        items: [
          'En **Fichar** están las incidencias: quién no ha fichado, quién llega tarde y qué falta por corregir o aprobar.',
          '**Informes de jornada** saca los registros para la gestoría o la Inspección de Trabajo, con las horas de más o de menos de cada semana y del mes en el PDF y el Excel.',
          'En **Ajustes de fichaje** se eligen el convenio, los centros y las pausas. Hasta validar los textos legales, nadie puede fichar.',
          'Publica los turnos cada semana. Sin turno, ChefChek no sabe si alguien ha olvidado fichar la entrada.',
        ],
      },
    ],
  },
];
