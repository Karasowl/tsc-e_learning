import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "jefe-de-turno",
  title: "Jefe de turno: relevo, supervisión y liderazgo",
  kind: "COURSE",
  excerpt: "Recibe el turno en orden, supervisa en el puesto y guía a tu gente con respeto y decisiones claras.",
  cover: "portada-jefe.webp",
  settings: {
    description:
      "<p>El jefe de turno responde por los puestos, por las consignas y por su gente. Este curso es para quien ya tiene personal a su cargo o está por tenerlo.</p><p>Practicas cómo recibir el turno, cubrir una falta, revisar un puesto, corregir sin humillar y dar órdenes claras cuando hay una emergencia.</p>",
    objectives: [
      "Recibir el turno sin firmar lo que no revisaste",
      "Cubrir una falta sin dejar solo un puesto importante",
      "Comprobar en el puesto que cada elemento conoce su consigna",
      "Corregir un error en privado y cerrar con un acuerdo",
      "Decidir en una emergencia: vida, aviso, lugar y registro"
    ],
    minutes: 34,
    audience: "SELECTED",
    defaultDueDays: 30,
    certificateEnabled: true,
    certificateValidityMonths: null,
    certificateHours: 3,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Relevo del turno",
      lessons: [
        {
          title: "Recibe el turno en orden",
          minutes: 6,
          body: `
<p>Revisa todo antes de firmar. Lo que firmas ya es tu responsabilidad.</p>
<h2>El relevo en cinco pasos</h2>
<ol>
<li>Llega con tiempo y pregunta al jefe de turno que sale qué quedó pendiente.</li>
<li>Lee las novedades de la bitácora.</li>
<li>Cuenten juntos radios, llaves, lámparas y gafetes.</li>
<li>Anota lo que falta o está dañado.</li>
<li>Firmen los dos y recorre los puestos.</li>
</ol>
<h2>Cuatro preguntas que no pueden faltar</h2>
<table>
<thead><tr><th>Pregunta</th><th>Para qué te sirve</th></tr></thead>
<tbody>
<tr><td>¿Quién sigue adentro?</td><td>En una evacuación sabes a quién buscar</td></tr>
<tr><td>¿Cambió alguna consigna?</td><td>Tu gente la conoce antes de empezar</td></tr>
<tr><td>¿Qué está descompuesto?</td><td>Pones más atención donde hace falta</td></tr>
<tr><td>¿Quién faltó o se va temprano?</td><td>Te da tiempo de cubrir el puesto</td></tr>
</tbody>
</table>
<h2>Si algo no cuadra</h2>
<p>Búsquenlo juntos antes de que se vaya el turno anterior. Si no aparece, escríbelo con la hora y avisa a tu supervisor. No lo dejes "para mañana": en unas horas ya nadie se acuerda de quién lo tenía.</p>
<blockquote><p>Nadie deja su puesto hasta que llega su relevo.</p></blockquote>`
        },
        {
          title: "Cubre las faltas y reparte los puestos",
          minutes: 6,
          body: `
<p>Cubre primero los puestos que no se pueden quedar solos. Después acomoda los demás.</p>
<h2>Cuando falta alguien</h2>
<ol>
<li>Pide al elemento que sale que te espere, y dile cuánto vas a tardar.</li>
<li>Avisa a tu supervisor y pide un comodín.</li>
<li>Mientras llega, mueve a alguien de un puesto con menos riesgo.</li>
<li>Explícale al comodín la consigna antes de dejarlo solo.</li>
<li>Anota quién faltó, quién cubrió y desde qué hora.</li>
</ol>
<p>El comodín es el elemento que cubre faltas y descansos. Muchas veces no conoce el lugar, así que enséñale por dónde se sale, a quién se le avisa y qué está prohibido.</p>
<h2>A quién pones en cada puesto</h2>
<table>
<thead><tr><th>Puesto</th><th>Busca a alguien que</th></tr></thead>
<tbody>
<tr><td>Acceso principal</td><td>Trate bien a la gente y se sepa la consigna</td></tr>
<tr><td>Andenes</td><td>Sea cuidadoso con números y papeles</td></tr>
<tr><td>Rondín de noche</td><td>Conozca todo el lugar y venga descansado</td></tr>
<tr><td>Cámaras</td><td>Se fije en los detalles y sepa explicarlos</td></tr>
</tbody>
</table>
<p>Rota los puestos pesados. Si siempre le tocan al mismo, se cansa y se va.</p>
<blockquote><p>Si un puesto se va a quedar solo, tu supervisor lo sabe antes, no después.</p></blockquote>`
        }
      ]
    },
    {
      title: "Supervisión",
      lessons: [
        {
          title: "Supervisa en el puesto, no desde la caseta",
          minutes: 6,
          body: `
<p>Visita todos los puestos durante el turno, a distinta hora y sin avisar. Así ves cómo se trabaja de verdad.</p>
<table>
<thead><tr><th>Qué revisas</th><th>Cómo te das cuenta</th></tr></thead>
<tbody>
<tr><td>Consigna</td><td>Pregúntale un caso: "¿Qué haces si llega un proveedor sin cita?"</td></tr>
<tr><td>Bitácora</td><td>Las novedades tienen hora y no hay renglones en blanco</td></tr>
<tr><td>Equipo</td><td>Radio prendido, lámpara con pila y uniforme completo</td></tr>
<tr><td>Lugar</td><td>Luces, chapas y extintor de ese punto</td></tr>
<tr><td>La persona</td><td>Se ve cansada, enferma o preocupada</td></tr>
</tbody>
</table>
<h2>Pregunta para enseñar</h2>
<ul>
<li>No preguntes "¿todo bien?", porque casi siempre te van a decir que sí.</li>
<li>Si no sabe la respuesta, explícasela ahí mismo.</li>
<li>Regresa más tarde y vuelve a preguntar.</li>
<li>Dile también lo que hace bien.</li>
</ul>
<h2>Si encuentras a alguien dormido</h2>
<p>Despiértalo y ve si está bien de salud. Cubre el puesto. Después habla con él en privado, anota lo que pasó y avisa a tu supervisor. No le tomes fotos para burlarte.</p>
<p>De cada visita anota la hora, el puesto, lo que encontraste y lo que acordaron.</p>
<blockquote><p>Tu gente cuida lo que tú revisas.</p></blockquote>`
        },
        {
          title: "Corrige sin humillar",
          minutes: 5,
          body: `
<p>Habla en privado, el mismo día y de lo que pasó. No de cómo es la persona.</p>
<h2>Cuatro pasos</h2>
<ol>
<li><strong>El hecho.</strong> "Hoy entraron dos proveedores sin registro."</li>
<li><strong>Lo que provoca.</strong> "En una emergencia no sabríamos que están adentro."</li>
<li><strong>Su versión.</strong> "¿Qué pasó?" Escucha hasta el final.</li>
<li><strong>El acuerdo.</strong> "Desde hoy nadie pasa sin registro. Mañana lo vemos juntos."</li>
</ol>
<h2>Cambia la frase</h2>
<table>
<thead><tr><th>Evita</th><th>Mejor di</th></tr></thead>
<tbody>
<tr><td>"Siempre haces todo mal."</td><td>"Hoy faltó anotar la hora de salida."</td></tr>
<tr><td>"Se hace porque lo digo yo."</td><td>"Se hace así para saber quién sigue adentro."</td></tr>
<tr><td>"Contigo no se puede."</td><td>"Te lo explico otra vez y mañana lo revisamos."</td></tr>
</tbody>
</table>
<h2>Cuando no basta con platicar</h2>
<p>Si alguien llegó tomado, si hubo golpes o acoso, o si falta dinero, no lo arregles tú solo. Cubre el puesto, anota los hechos y avisa a tu supervisor. A quien llegó tomado no lo pongas en ningún puesto ni lo dejes irse manejando.</p>
<blockquote><p>Se corrige en privado. Se felicita enfrente de todos.</p></blockquote>`
        }
      ]
    },
    {
      title: "Liderazgo",
      lessons: [
        {
          title: "Decide en una emergencia",
          minutes: 6,
          body: `
<p>Sigue siempre este orden: vida, aviso, lugar y registro. Te ayuda cuando todo pasa al mismo tiempo.</p>
<table>
<thead><tr><th>Orden</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td><strong>1. Vida</strong></td><td>Aleja a la gente del peligro y pide que atiendan a los lesionados.</td></tr>
<tr><td><strong>2. Aviso</strong></td><td>Llama al 911, a tu supervisor y al responsable del lugar.</td></tr>
<tr><td><strong>3. Lugar</strong></td><td>Cierra el paso. Que nadie mueva ni limpie nada.</td></tr>
<tr><td><strong>4. Registro</strong></td><td>Anota horas, hechos y quién llegó. Hazlo el mismo día.</td></tr>
</tbody>
</table>
<h2>Reparte el trabajo</h2>
<p>Da órdenes cortas. Di quién, qué y dónde:</p>
<ul>
<li>"Puesto 1, abre la puerta y espera la ambulancia."</li>
<li>"Puesto 2, nadie entra por el patio."</li>
<li>"Puesto 3, llama al 911 y no cuelgues."</li>
</ul>
<p>Pide que te repitan la orden. Si dices "que alguien vaya", casi siempre no va nadie.</p>
<h2>Qué le dices al cliente</h2>
<p>Qué pasó, dónde, a qué hora y quién viene en camino. Di también lo que todavía no sabes. No adivines la causa ni culpes a nadie.</p>
<blockquote><p>Si no sabes qué hacer, aleja a la gente y pide ayuda. Eso nunca está de más.</p></blockquote>`
        },
        {
          title: "Cuida a tu gente",
          minutes: 5,
          body: `
<p>Empieza el turno con una plática de cinco minutos, de pie y con todos juntos.</p>
<h2>Qué dices en la plática</h2>
<ol>
<li>Las novedades del turno anterior.</li>
<li>Lo especial de hoy: visitas, obras o embarques.</li>
<li>Un riesgo y cómo cuidarse: "Va a hacer calor. Tomen agua seguido."</li>
<li>Una pregunta para ellos: "¿Qué les hace falta para trabajar bien?"</li>
</ol>
<h2>Señales de que alguien necesita apoyo</h2>
<table>
<thead><tr><th>Qué ves</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Se le cierran los ojos o contesta tarde</td><td>Relévalo un rato para que camine y se moje la cara</td></tr>
<tr><td>Lleva horas bajo el sol</td><td>Releva el puesto y dale agua en la sombra</td></tr>
<tr><td>Se siente mal</td><td>No lo dejes solo. Pide un relevo y atención médica</td></tr>
<tr><td>Anda callado o enojado</td><td>Pregúntale en privado cómo está</td></tr>
</tbody>
</table>
<h2>En tu turno no se permite</h2>
<p>Burlas, apodos que ofenden, acoso, ni cobrar por dar un buen puesto o un día de descanso. Reparte igual lo pesado y lo fácil.</p>
<blockquote><p>Quien se siente respetado te avisa a tiempo cuando algo anda mal.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de jefe de turno",
        instructions: "Contesta como si tú llevaras el turno. Tienes tres intentos. Al terminar ves la respuesta correcta de cada pregunta y por qué.",
        status: "PUBLISHED",
        timeLimitMin: 20,
        passingPercent: 80,
        maxAttempts: 3,
        lockOnFail: false,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "FULL"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Relevo",
          points: 2,
          prompt: "Vas a recibir el turno y falta un radio. Quien sale te dice que luego lo busca y te pide la firma. ¿Qué haces?",
          options: [
            { label: "Firmas, porque ya te dijo que él lo va a buscar." },
            { label: "Firmas y pides otro radio para no quedarte sin equipo." },
            { label: "Lo buscan juntos. Si no aparece, lo anotas y firmas.", correct: true },
            { label: "No firmas y dejas que se vaya sin anotar lo que pasó." }
          ],
          explanation: "Lo que firmas ya es tu responsabilidad. Si queda escrito con la hora, se sabe en qué turno faltó."
        },
        {
          type: "ORDERING",
          topic: "Relevo",
          prompt: "Ordena los pasos para recibir el turno.",
          options: [
            { label: "Llegas con tiempo y preguntas qué quedó pendiente" },
            { label: "Cuentas el equipo junto con quien sale" },
            { label: "Anotas lo que falta o está dañado" },
            { label: "Firman los dos" }
          ],
          explanation: "La firma va al final, cuando ya revisaste y ya quedó escrito lo que falta."
        },
        {
          type: "SHORT_TEXT",
          topic: "Relevo",
          prompt: "¿Cómo se le dice al elemento que cubre faltas y descansos? Escribe una sola palabra.",
          options: [
            { label: "comodín" },
            { label: "comodines" },
            { label: "el comodín" },
            { label: "un comodín" },
            { label: "cubreturnos" },
            { label: "cubre turnos" },
            { label: "cubredescansos" },
            { label: "cubre descansos" }
          ],
          explanation: "Es el comodín. Como a veces no conoce el lugar, explícale la consigna antes de dejarlo solo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Relevo",
          prompt: "No llegó el elemento del acceso principal. ¿Qué haces primero?",
          options: [
            { label: "Le pides a quien sale que te espere y pides un comodín.", correct: true },
            { label: "Cierras el acceso principal hasta que llegue alguien." },
            { label: "Te quedas tú en el acceso y dejas de ver los demás." },
            { label: "Dejas el acceso con la pluma abierta y lo anotas." }
          ],
          explanation: "El acceso principal no se puede quedar solo. Quien sale te da tiempo y el comodín lo resuelve."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Supervisión",
          prompt: "Quieres saber si un elemento de verdad conoce su consigna. ¿Qué le dices?",
          options: [
            { label: "\"¿Ya leíste la consigna completa?\"" },
            { label: "\"¿Todo bien por aquí? ¿Tienes alguna duda?\"" },
            { label: "\"Fírmame aquí de que ya la conoces.\"" },
            { label: "\"¿Qué haces si llega alguien sin cita?\"", correct: true }
          ],
          explanation: "A las otras preguntas casi todos contestan que sí. Con un caso ves si sabe qué hacer."
        },
        {
          type: "TRUE_FALSE",
          topic: "Supervisión",
          prompt: "Conviene visitar los puestos siempre a la misma hora, para que el personal esté listo.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Si siempre vas a la misma hora, ves lo que prepararon, no cómo trabajan el resto del turno."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Supervisión",
          prompt: "Encuentras a un elemento dormido en su puesto. ¿Qué haces primero?",
          options: [
            { label: "Le tomas una foto y la mandas al grupo del turno." },
            { label: "Lo despiertas, ves si está bien y cubres el puesto.", correct: true },
            { label: "Lo dejas dormir y anotas su nombre en la bitácora." },
            { label: "Lo regañas fuerte, para que lo oigan los demás." }
          ],
          explanation: "Puede estar enfermo. Primero la persona y el puesto. Después hablas en privado, lo anotas y avisas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Supervisión",
          prompt: "Un elemento llega a trabajar tomado. ¿Qué haces?",
          options: [
            { label: "Lo pones en el puesto más tranquilo del servicio." },
            { label: "Le das un café y lo dejas descansar en la caseta." },
            { label: "Lo mandas a su casa en su moto y cubres el puesto." },
            { label: "Cubres el puesto con otro y avisas a tu supervisor.", correct: true }
          ],
          explanation: "Así no puede cuidar ningún puesto, ni el más tranquilo. Tampoco puede irse manejando."
        },
        {
          type: "MATCHING",
          topic: "Trato al personal",
          prompt: "Vas a corregir a un compañero. Une cada paso con su ejemplo.",
          options: [
            { label: "El hecho", match: "\"Hoy entraron dos proveedores sin registro.\"" },
            { label: "Lo que provoca", match: "\"En una emergencia no sabríamos que están adentro.\"" },
            { label: "Su versión", match: "\"¿Qué pasó?\"" },
            { label: "El acuerdo", match: "\"Desde hoy nadie pasa sin registro.\"" }
          ],
          explanation: "Se habla de lo que pasó, se escucha y se cierra con un acuerdo que puedas revisar mañana."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Trato al personal",
          prompt: "Un elemento comete un error y hay más compañeros enfrente. ¿Cómo lo corriges?",
          options: [
            { label: "Ahí mismo, para que todos aprendan de su error." },
            { label: "Por mensaje en el grupo, para que quede escrito." },
            { label: "Lo llamas aparte y hablas de lo que pasó.", correct: true },
            { label: "No le dices nada y mañana le cambias el puesto." }
          ],
          explanation: "Enfrente de todos, la persona se defiende y ya no escucha. En privado se puede llegar a un acuerdo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Trato al personal",
          prompt: "Hace mucho calor y un elemento lleva horas en la pluma, bajo el sol. ¿Qué haces?",
          options: [
            { label: "Le dices que aguante, porque ya casi llega su relevo." },
            { label: "Le permites sentarse y dejar la pluma abierta." },
            { label: "Le mandas agua y le dices que no se mueva de ahí." },
            { label: "Lo relevas un rato para que tome agua en la sombra.", correct: true }
          ],
          explanation: "Con tanto sol la gente se marea y comete errores. Un relevo corto cuida a la persona y también el puesto."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Decisiones en emergencia",
          points: 2,
          prompt: "Un montacargas golpeó a una persona. El cliente te pide el reporte en ese momento. ¿Qué haces primero?",
          options: [
            { label: "Pides que atiendan a la persona y que llamen al 911.", correct: true },
            { label: "Escribes el reporte, porque el cliente lo está pidiendo." },
            { label: "Tomas fotos antes de que alguien mueva el montacargas." },
            { label: "Buscas testigos para saber quién tuvo la culpa." }
          ],
          explanation: "Primero la vida, luego el aviso, el lugar y el registro. Al cliente dile que le informas en cuanto atiendan a la persona."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Decisiones en emergencia",
          prompt: "¿Cuál de estas órdenes se entiende mejor en una emergencia?",
          options: [
            { label: "\"Que alguien vaya a ver qué pasa en la entrada.\"" },
            { label: "\"Puesto 1, abre la puerta y espera la ambulancia.\"", correct: true },
            { label: "\"Todos estén listos, porque ya viene la ayuda.\"" },
            { label: "\"Hagan lo que ya saben y me van avisando.\"" }
          ],
          explanation: "Dice quién, qué y dónde. Cuando se le pide a \"alguien\", casi siempre no va nadie."
        },
        {
          type: "TRUE_FALSE",
          topic: "Decisiones en emergencia",
          prompt: "Si hay un lesionado, primero cierras el paso y tomas fotos. La ambulancia se pide después.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "El orden es vida, aviso, lugar y registro. Las fotos y el reporte van al final."
        }
      ]
    }
  ]
};
