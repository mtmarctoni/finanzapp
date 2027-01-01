/** The lines of a group. A group without lines is left out. */
type Lines = [string, ...string[]];

export type Release = {
  /** The day it goes live, as `YYYY-MM-DD`. */
  date: string;
  title: string;
  /** The screen it is about, when there is one. */
  href?: string;
  added?: Lines;
  improved?: Lines;
  fixed?: Lines;
};

/**
 * What each release brought, for the page "Novedades". The newest is first.
 *
 * One merged pull request is one release, and its branch adds the entry here.
 * `scripts/ci/whats-new.mjs` stops a pull request that forgets it, and
 * AGENTS.md says how to write one. The list begins with version 2.0.0.
 */
export const WHATS_NEW: Release[] = [
  {
    date: '2027-01-01',
    title: 'Recurrentes, mes a mes',
    href: '/recurring',
    added: [
      'Recurrentes te enseña qué entra, qué sale y qué queda este mes. Lo corriges y lo guardas de una vez.',
      'Cada pago dice cuándo viene: cada mes, dos veces al mes, cada año o cada tantas semanas.',
      'Abre un registro y pulsa «Se repite» para ponerlo en Recurrentes.',
    ],
    improved: ['Un pago compartido enseña su importe entero y tu parte.'],
    fixed: ['Lo que ya estaba en Registros no se guarda dos veces.'],
  },
  {
    date: '2026-12-29',
    title: 'Gastos compartidos al céntimo',
    href: '/records',
    fixed: [
      'Un gasto compartido de 12,51 € ya no se guarda como 12,52 €. Los de antes no cambian.',
      'En el Excel ya puedes sumar la columna Cantidad.',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Página de novedades',
    added: ['Esta página cuenta qué trae cada versión. La abres desde Perfil.'],
  },
  {
    date: '2026-12-26',
    title: 'Arreglos en la API',
    fixed: [
      'Un texto muy largo ya no puede bloquear la API. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-12-26',
    title: 'Historial de cada registro',
    href: '/records',
    added: [
      'Abre un registro y mira en Historial cómo se creó y qué cambió después.',
      'Si lo guardó un agente, verás qué le dijiste y qué envió.',
    ],
    improved: ['En Capturas ves qué agente guardó cada registro.'],
  },
  {
    date: '2026-12-26',
    title: 'Caja débil por billetes',
    href: '/cash',
    added: [
      'Cuenta el efectivo por billetes. La app suma y te dice si cuadra.',
      'Cada recuento se guarda, aunque cuadre.',
    ],
    improved: [
      'Los importes empiezan ocultos. Pulsa Mostrar, o la tecla M, para verlos.',
      'En Ingresar y Retirar también cuentas por billetes.',
      'La Caja fuerte se llama ahora Caja débil.',
    ],
  },
  {
    date: '2026-12-26',
    title: 'Registros desde tu agente',
    href: '/records/captures',
    added: [
      'Cuéntale un gasto a tu agente personal y lo guarda en FinanzApp.',
      'Si hay algo que revisar, el gasto espera en Capturas con el motivo.',
      'Para darle acceso, crea una llave en Perfil, en Claves API.',
    ],
    improved: ['La IA y las capturas tardan unos segundos menos.'],
  },
  {
    date: '2026-12-25',
    title: 'Retoques al escribir y editar',
    href: '/records',
    improved: ['Después de editar, vuelves a la misma búsqueda.'],
    fixed: [
      'La app entiende los importes como se escriben en España: 1.234,50.',
      'Un registro nuevo guarda la fecha que escribes.',
      'Deshacer sigue en pantalla sus 8 segundos, aunque salga otro aviso.',
      'En Safari, la tecla Tab llega a todos los botones de una ventana.',
    ],
  },
  {
    date: '2026-12-25',
    title: 'Muévete con el teclado',
    added: [
      'Pulsa G y después una letra para ir a otra página: con G y R abres Registros.',
      'Las flechas marcan un registro. Con Intro lo abres, con E lo editas y con D lo duplicas.',
      'B lleva al buscador y ⌘Z (Ctrl Z fuera de un Mac) deshace un borrado.',
      'Pulsa ? para ver todas las teclas.',
    ],
    fixed: [
      'Duplicar en Cripto ya no guarda dos copias si lo pulsas dos veces.',
    ],
  },
  {
    date: '2026-12-25',
    title: 'Añade registros sin ratón',
    added: [
      'Pulsa N en cualquier página para abrir Nuevo registro.',
      'Pulsa ⌘↵ (Ctrl ↵ fuera de un Mac) para guardar.',
    ],
    improved: [
      'El cursor empieza en el primer campo. Si falta algo al guardar, salta a ese campo.',
    ],
    fixed: [
      'Pulsar Guardar dos veces ya no guarda el registro dos veces.',
      'En Registros ves al momento lo que añades en Nuevo registro.',
    ],
  },
  {
    date: '2026-12-24',
    title: 'Capturas clasificadas como lo harías tú',
    href: '/records/captures',
    added: [
      'En una captura o la foto de un ticket, la app pone la categoría y la plataforma de pago que usas en ese comercio.',
      'Si el comercio es nuevo, la app propone una categoría y te avisa.',
    ],
    improved: [
      'Cada captura espera en Capturas hasta que la confirmes.',
      'Para cambiar lo que propone, corrige los registros de ese comercio. La lista Comercios aprendidos ya no está en Perfil.',
    ],
  },
  {
    date: '2026-12-24',
    title: 'Límite diario de capturas',
    fixed: [
      'Si llegas al límite del día, el aviso te dice a partir de qué hora puedes probar otra vez.',
    ],
  },
  {
    date: '2026-12-24',
    title: 'Las capturas vuelven a leerse',
    href: '/records/captures',
    improved: ['Ahora tus imágenes van a un solo servicio de IA.'],
    fixed: [
      'Las capturas que envías desde el iPhone vuelven a guardarse.',
      'Si la captura no dice el año, la app pone el correcto.',
    ],
  },
  {
    date: '2026-12-19',
    title: 'Deshacer un borrado',
    href: '/records',
    added: ['Al borrar un registro tienes 8 segundos para pulsar Deshacer.'],
    improved: [
      'El aviso dice qué registro has borrado.',
      'Antes de borrar varios a la vez, la app te pide confirmación.',
    ],
  },
  {
    date: '2026-12-19',
    title: 'Registros a todo lo ancho',
    href: '/records',
    added: ['La tabla tiene dos columnas más: Etiquetas y Dato.'],
    improved: [
      'En el ordenador, la tabla usa todo el ancho y ya no esconde columnas.',
      'Editar, duplicar y eliminar aparecen al pasar el ratón por una fila.',
    ],
  },
  {
    date: '2026-12-19',
    title: 'Busca por etiquetas',
    href: '/records',
    added: [
      'Filtra los registros por una o varias etiquetas.',
      'El buscador te propone etiquetas mientras escribes.',
    ],
    improved: [
      'El buscador admite varias palabras, con o sin acentos.',
      'La lista muestra las etiquetas de cada registro.',
    ],
    fixed: ['El Excel ya no sale vacío cuando filtras por gastos o ingresos.'],
  },
  {
    date: '2026-12-08',
    title: 'Etiquetas, datos y número de pago',
    href: '/records',
    added: [
      'Pon etiquetas a un registro, y un dato con su unidad, como 42 km.',
      'Contar pagos, en Recurrentes, dice qué número de pago es y cuánto llevas pagado.',
    ],
    improved: [
      'El comercio tiene su propio campo, que te propone los que ya usas.',
      'El Excel incluye las etiquetas y el dato.',
    ],
  },
  {
    date: '2026-12-08',
    title: 'Calendario de Análisis',
    href: '/analytics',
    fixed: ['El calendario marca otra vez el periodo elegido y el día de hoy.'],
  },
  {
    date: '2026-12-07',
    title: 'Abrir la app en Safari',
    fixed: [
      'En Safari, abrir la app después de cambiar un registro ya no acaba en una página que no existe.',
    ],
  },
  {
    date: '2026-12-07',
    title: 'Capturas repetidas',
    href: '/records/captures',
    fixed: [
      'La app reconoce un pago repetido incluso en un día con muchos gastos o en la cuenta compartida.',
      'Guardar una captura ya no afecta a las demás de la lista.',
    ],
  },
  {
    date: '2026-12-06',
    title: 'Capturas del banco desde el iPhone',
    href: '/records/captures',
    added: [
      'Comparte la captura de un pago desde el iPhone y la app lo guarda.',
      'Si algo no está claro, el pago espera en Capturas con el motivo.',
      'En Perfil tienes los pasos para crear el atajo en el iPhone.',
    ],
    fixed: [
      'Editar un registro hecho justo después de medianoche ya no lo pasa al día anterior.',
    ],
  },
  {
    date: '2026-12-06',
    title: 'Actualización de seguridad',
    fixed: [
      'Next.js, la base de la app, está al día. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-12-06',
    title: 'Dos piezas internas al día',
    fixed: [
      'Se corrigen varios fallos de seguridad conocidos. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-24',
    title: 'Actualización de seguridad',
    fixed: ['Varias piezas internas están al día. En pantalla no cambia nada.'],
  },
  {
    date: '2026-10-11',
    title: 'Instala FinanzApp en el móvil',
    href: '/user',
    added: [
      'Añade FinanzApp a la pantalla de inicio y ábrela como cualquier otra app. En Perfil tienes los pasos.',
    ],
    fixed: [
      'Abrir la app sin haber iniciado sesión ya no puede acabar en un error.',
    ],
  },
  {
    date: '2026-10-11',
    title: 'Caja fuerte',
    href: '/cash',
    added: [
      'Apunta el efectivo que metes y sacas, y la app sabe cuánto debería haber.',
      'Cuenta el dinero y mira la diferencia.',
    ],
  },
  {
    date: '2026-10-11',
    title: 'Instalación de versiones nuevas',
    fixed: [
      'Las versiones nuevas se instalan sin errores en el servidor. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Borrar varios registros',
    href: '/records',
    fixed: ['Borrar varios registros a la vez vuelve a funcionar.'],
  },
  {
    date: '2026-10-10',
    title: 'Límite de uso de la IA',
    fixed: [
      'El servidor informa del límite correcto. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Más seguridad al guardar',
    fixed: [
      'El servidor comprueba por sí mismo quién guarda cada registro. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Pruebas antes de publicar',
    improved: [
      'Cada cambio se puede probar con datos inventados antes de publicarlo. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Recurrentes en su día',
    href: '/recurring',
    fixed: [
      'Los registros que genera Recurrentes llevan el día correcto. Antes salían un día tarde.',
      'Si un recurrente no se puede borrar, la app te lo dice.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Más fiable cuando algo falla',
    href: '/dashboard',
    fixed: [
      'Si cambias rápido de mes en Inicio, ya no aparece un mes equivocado.',
      'Si el resumen no carga, puedes pulsar Reintentar.',
      'Si un borrado falla, el registro vuelve y la app te avisa.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Análisis más ágil y claro',
    href: '/analytics',
    improved: ['La búsqueda espera a que termines de escribir.'],
    fixed: [
      'Si los datos no cargan, la página lo dice en vez de mostrar ceros.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Más accesible',
    href: '/records',
    improved: [
      'También puedes abrir el detalle de un registro con el teclado.',
      'Los lectores de pantalla dicen el nombre de cada filtro de Análisis.',
    ],
    fixed: [
      'El enlace a la documentación de la API lleva a la página correcta.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Actualizaciones automáticas',
    fixed: [
      'El robot que propone actualizaciones repite las pruebas que fallaron. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Protección en el navegador',
    fixed: [
      'Ninguna otra web puede cargar código en la app ni mostrarla dentro de la suya. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-10',
    title: 'Actualización de seguridad',
    fixed: [
      'Se corrigen fallos conocidos en las piezas internas. En pantalla no cambia nada.',
    ],
  },
  {
    date: '2026-10-03',
    title: 'Diseño nuevo',
    href: '/dashboard',
    added: [
      'La app tiene un diseño oscuro, pensado primero para el móvil.',
      'El botón + abre Nuevo registro en cualquier página: importe, categoría y listo.',
      'El menú está a un lado en el ordenador y abajo en el móvil.',
      'La app se abre en Inicio, con el saldo del mes.',
    ],
    fixed: ['Si tu sesión caduca, la app te lleva a iniciar sesión.'],
  },
];
