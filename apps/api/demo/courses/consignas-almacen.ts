import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "consignas-almacen",
  title: "Consignas de Almacén Cerro Alto",
  kind: "SITE_ORDERS",
  excerpt: "Puertas, andenes, unidades, sellos y salidas del personal en Almacén Cerro Alto.",
  serviceLine: "Seguridad intramuros",
  cover: "portada-consignas.webp",
  settings: {
    description:
      "<p>Estas consignas valen solo en Almacén Cerro Alto. Léelas completas antes de tu primer turno y ten a la mano la lista de extensiones.</p>",
    objectives: [
      "Saber qué unidad entra, a qué hora y por dónde",
      "Recibir y despachar una unidad sin brincarte pasos",
      "Revisar las salidas del personal con respeto y sin tocar a nadie",
      "Avisar a la extensión correcta y conocer lo que está prohibido"
    ],
    minutes: 19,
    audience: "SERVICE",
    defaultDueDays: 7,
    certificateEnabled: true,
    certificateValidityMonths: null,
    certificateHours: 1,
    requiresSession: false,
    surveyMode: "NEVER"
  },
  modules: [
    {
      title: "Accesos y unidades",
      lessons: [
        {
          title: "Puertas, andenes y horarios",
          minutes: 4,
          body: `
<p>Pregunta si la unidad viene a dejar o a recoger mercancía. De eso depende la hora en que puede entrar.</p>
<table>
<thead><tr><th>Puerta</th><th>Quién la usa</th><th>Horario</th></tr></thead>
<tbody>
<tr><td><strong>Puerta A</strong>, a pie</td><td>Personal</td><td>Todos los días, las 24 horas</td></tr>
<tr><td><strong>Puerta A</strong>, a pie</td><td>Visitantes con cita</td><td>Lunes a viernes, de 09:00 a 17:00</td></tr>
<tr><td><strong>Puerta B</strong>, patio</td><td>Unidades que traen mercancía</td><td>Lunes a sábado, de 07:00 a 15:00</td></tr>
<tr><td><strong>Puerta B</strong>, patio</td><td>Unidades que recogen mercancía</td><td>Lunes a sábado, de 15:00 a 21:00</td></tr>
</tbody>
</table>
<h2>Domingos y días festivos</h2>
<p>No hay operación. La Puerta B se queda cerrada. Si llega una unidad no entra, aunque traiga papeles. Avisa al jefe de turno, extensión 301.</p>
<h2>En el patio</h2>
<ul>
<li>Hay seis andenes. Entra una unidad por andén y las demás esperan afuera.</li>
<li>La velocidad máxima es de 10 kilómetros por hora.</li>
<li>Se camina por el pasillo amarillo, nunca entre las unidades.</li>
<li>Todos usan chaleco reflejante, también tú.</li>
</ul>
<blockquote><p>Andén que no se usa, cortina cerrada. De noche se revisan las seis en cada rondín.</p></blockquote>`
        },
        {
          title: "La unidad, de la llegada a la salida",
          minutes: 6,
          body: `
<p>Detén la unidad en la Puerta B y confirma la cita antes de abrir.</p>
<h2>Al llegar</h2>
<ol>
<li>Pide al operador su identificación y su número de cita.</li>
<li>Confirma con Recibo, extensión 302, si viene a dejar. Con Embarques, extensión 303, si viene a recoger.</li>
<li>Anota operador, empresa, placas, número de caja y sello.</li>
<li>Si el sello no coincide con los documentos, la unidad no pasa. Avisa a la 301.</li>
<li>Dile su andén y recoge las llaves del tractor.</li>
</ol>
<h2>Mientras cargan o descargan</h2>
<table>
<thead><tr><th>Qué</th><th>Dónde se queda</th></tr></thead>
<tbody>
<tr><td>Llaves del tractor</td><td>En la caseta, con el número de su andén</td></tr>
<tr><td>Operador</td><td>En la sala de operadores</td></tr>
<tr><td>Acompañantes</td><td>Afuera del patio</td></tr>
</tbody>
</table>
<h2>Al salir</h2>
<ol>
<li>Pide los documentos firmados por Embarques o por Recibo.</li>
<li>Si va cargada, compara el sello con el número del documento.</li>
<li>Regresa las llaves y anota la hora.</li>
</ol>
<blockquote><p>Ninguna unidad cargada sale sin sello ni sin documentos firmados.</p></blockquote>`
        }
      ]
    },
    {
      title: "Personal, avisos y límites",
      lessons: [
        {
          title: "Entrada y salida del personal",
          minutes: 4,
          body: `
<p>Haz la misma revisión a todos, del gerente al ayudante. Si escoges a quién revisar, la gente lo toma como una acusación.</p>
<h2>A la entrada</h2>
<ul>
<li>Credencial vigente y a la vista.</li>
<li>Mochila, celular y comida se quedan en el casillero.</li>
<li>Chaleco y zapato de seguridad para pasar al almacén.</li>
</ul>
<h2>A la salida</h2>
<ol>
<li>Pide que abran su mochila o su lonchera. Tú solo miras, no metes la mano.</li>
<li>Da las gracias y el paso.</li>
<li>Si no la quiere abrir, no lo obligues. Anota nombre y hora, y avisa a la 301.</li>
<li>Si ves mercancía, no acuses ni forcejees. Pídele que espere y avisa a la 301.</li>
</ol>
<h2>Qué sale y con qué papel</h2>
<table>
<thead><tr><th>Sale</th><th>Necesita</th></tr></thead>
<tbody>
<tr><td>Mercancía o muestras</td><td>Pase firmado por Jefatura de almacén, 304</td></tr>
<tr><td>Herramienta propia</td><td>Que esté anotada desde la entrada</td></tr>
<tr><td>Cartón y basura</td><td>Que la revises antes de que la suban al camión</td></tr>
</tbody>
</table>
<blockquote><p>Se revisan las cosas, no a las personas. Nunca toques a nadie.</p></blockquote>`
        },
        {
          title: "A quién avisas y qué está prohibido",
          minutes: 5,
          body: `
<p>Avisa al jefe de turno, por radio o a la extensión 301. Si hay fuego, un lesionado o un asalto, primero va el 911.</p>
<table>
<thead><tr><th>Qué pasa</th><th>A quién avisas</th></tr></thead>
<tbody>
<tr><td>Una cita no aparece</td><td>Recibo, 302, o Embarques, 303</td></tr>
<tr><td>Sello roto o distinto</td><td>Jefe de turno, 301</td></tr>
<tr><td>Caja abierta o mercancía tirada</td><td>Jefatura de almacén, 304</td></tr>
<tr><td>Falla una cortina, la luz o la alarma</td><td>Mantenimiento, 305</td></tr>
</tbody>
</table>
<h2>Si hay un asalto</h2>
<p>No te enfrentes ni te pongas delante de la unidad. Fíjate en la ropa, las placas y hacia dónde se van. En cuanto estés a salvo, llama al 911: "Almacén Cerro Alto, Carretera al Cerro, kilómetro 8."</p>
<h2>Te está prohibido</h2>
<ul>
<li>Mover montacargas o tractores, aunque sepas manejarlos.</li>
<li>Decir por teléfono qué mercancía hay, a qué hora sale o por dónde se va.</li>
<li>Tomar fotos de andenes, sellos o documentos con tu celular.</li>
<li>Recibir dinero o regalos de los operadores.</li>
<li>Fumar en el patio o en los andenes.</li>
</ul>
<blockquote><p>Ninguna mercancía vale más que tu vida ni que la de tus compañeros.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de consignas de Almacén Cerro Alto",
        instructions:
          "Son las reglas de este almacén. Se aprueba con 90. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 12,
        passingPercent: 90,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "FULL"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Puertas y horarios",
          prompt: "Es martes, son las 10:00 y llega una unidad a recoger mercancía a Almacén Cerro Alto. ¿Qué haces?",
          options: [
            { label: "La dejas entrar, si hay algún andén libre." },
            { label: "La dejas esperar en el patio hasta que den las 15:00." },
            { label: "La mandas por la Puerta A para que se registre." },
            { label: "No la dejas entrar todavía, porque no es su hora.", correct: true }
          ],
          explanation: "Quien recoge entra de 15:00 a 21:00. Antes solo entra quien trae mercancía, para no mezclar lo que llega con lo que sale."
        },
        {
          type: "TRUE_FALSE",
          topic: "Puertas y horarios",
          prompt: "El domingo, una unidad con todos sus papeles puede entrar por la Puerta B.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "El domingo no hay operación y la Puerta B no se abre. Avisa al jefe de turno, extensión 301."
        },
        {
          type: "ORDERING",
          topic: "Unidades y sellos",
          prompt: "Llega una unidad a la Puerta B. Ordena lo que haces.",
          options: [
            { label: "Pides la identificación y el número de cita" },
            { label: "Confirmas la cita con Recibo o con Embarques" },
            { label: "Anotas placas, número de caja y sello" },
            { label: "Le dices su andén y recoges las llaves" }
          ],
          explanation: "El andén se da al final, cuando ya confirmaste la cita y ya quedó anotada la unidad."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Unidades y sellos",
          points: 2,
          prompt: "Una unidad cargada va de salida y todavía no tiene sello. ¿Qué haces?",
          options: [
            { label: "No la dejas salir y avisas al jefe de turno.", correct: true },
            { label: "La dejas salir y le pones el sello mañana." },
            { label: "Le pones un candado de la caseta y la dejas salir." },
            { label: "La dejas salir si el operador te firma." }
          ],
          explanation: "Sin sello, nadie puede comprobar si abrieron la caja en el camino. Se queda hasta que se lo pongan."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Unidades y sellos",
          prompt: "Están descargando una unidad. ¿Dónde deben estar el operador y las llaves del tractor?",
          options: [
            { label: "El operador en su cabina y las llaves puestas." },
            { label: "El operador en el andén y las llaves con él." },
            { label: "El operador en la sala y las llaves en la caseta.", correct: true },
            { label: "El operador en la caseta y las llaves en Recibo." }
          ],
          explanation: "Así la unidad no se mueve por error mientras hay gente adentro, y el operador no anda entre montacargas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Personal y avisos",
          points: 2,
          prompt: "A la salida, un ayudante no quiere abrir su mochila. ¿Qué haces?",
          options: [
            { label: "Se la quitas y la revisas enfrente de los demás." },
            { label: "No lo obligas, anotas su nombre y avisas a la 301.", correct: true },
            { label: "Lo dejas encerrado hasta que acepte abrirla." },
            { label: "Lo dejas ir y no lo comentas, para no tener problemas." }
          ],
          explanation: "La revisión se pide, no se obliga, y a nadie se le toca. El jefe de turno decide qué sigue."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Personal y avisos",
          prompt: "Llaman a la caseta y preguntan a qué hora sale la carga de hoy. ¿Qué contestas?",
          options: [
            { label: "\"Sale a las siete, pero no le diga a nadie.\"" },
            { label: "\"Todavía no sé. Márqueme al rato y le digo.\"" },
            { label: "\"No doy esa información. Déjeme su recado.\"", correct: true },
            { label: "\"Ya salió. Va por la carretera de siempre.\"" }
          ],
          explanation: "La hora y la ruta de una carga le sirven a quien la quiere robar. No se dicen por teléfono, aunque insistan."
        },
        {
          type: "FILL_IN_THE_BLANK",
          topic: "Personal y avisos",
          prompt: "Completa con un número. En Almacén Cerro Alto, el jefe de turno contesta en la extensión ___.",
          options: [{ label: "301" }, { label: "3 0 1" }, { label: "trescientos uno" }, { label: "tres cero uno" }],
          explanation: "Es la 301. Recibo está en la 302 y Embarques en la 303."
        }
      ]
    }
  ]
};
