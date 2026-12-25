import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "consignas-residencial",
  title: "Consignas de Los Encinos",
  kind: "SITE_ORDERS",
  excerpt: "Casetas, visitas, obras, avisos y lo que no se hace en el fraccionamiento Los Encinos.",
  serviceLine: "Seguridad intramuros",
  cover: "portada-consignas.webp",
  settings: {
    description:
      "<p>Estas consignas valen solo en el fraccionamiento Los Encinos. Son las mismas para todas las casas y para todos los turnos. Léelas completas antes de tu primer turno.</p>",
    objectives: [
      "Mandar a cada persona por la caseta que le toca",
      "Confirmar con la casa antes de abrir la pluma",
      "Avisar a la extensión correcta y saber cuándo llamar al 911",
      "Cuidar los datos de los residentes y negar favores con amabilidad"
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
      title: "Casetas y visitas",
      lessons: [
        {
          title: "Casetas y horarios",
          minutes: 4,
          body: `
<p>Manda a cada quien por su caseta, aunque haya fila. La principal es para residentes y visitas. La de servicio es para quien viene a trabajar.</p>
<table>
<thead><tr><th>Quién llega</th><th>Por dónde</th><th>Horario</th></tr></thead>
<tbody>
<tr><td>Residentes y visitas</td><td>Caseta principal</td><td>Todos los días, las 24 horas</td></tr>
<tr><td>Comida a domicilio</td><td>Caseta principal</td><td>Hasta las 23:00</td></tr>
<tr><td>Limpieza, jardín y proveedores</td><td>Caseta de servicio</td><td>Lunes a sábado, de 07:00 a 19:00</td></tr>
<tr><td>Obra</td><td>Caseta de servicio</td><td>Lunes a viernes, de 08:00 a 18:00. Sábado, de 08:00 a 14:00</td></tr>
<tr><td>Camión de la basura</td><td>Caseta de servicio</td><td>Martes, jueves y sábado</td></tr>
</tbody>
</table>
<h2>Días y horas especiales</h2>
<ul>
<li>Domingos y días festivos no entra obra ni mudanza.</li>
<li>La mudanza se avisa un día antes a Administración, extensión 202.</li>
<li>Después de las 23:00, el residente recoge su comida en la caseta.</li>
</ul>
<h2>La pluma</h2>
<p>Pasa un vehículo a la vez y la pluma baja después de cada uno. Si se descompone, pon la cadena y avisa a Mantenimiento, extensión 204.</p>
<blockquote><p>La pluma no se queda arriba, ni en la hora de más gente.</p></blockquote>`
        },
        {
          title: "Cómo se autoriza una visita",
          minutes: 5,
          body: `
<p>Llama a la casa antes de abrir, aunque la persona diga que la están esperando.</p>
<h2>Con cada visita</h2>
<ol>
<li>Saluda: "Buenas tardes, bienvenido a Los Encinos. ¿A qué casa va?"</li>
<li>Pide su nombre.</li>
<li>Llama a la casa y espera a que te digan que sí.</li>
<li>Anota nombre, casa, placas y hora. Después abre.</li>
<li>Anota también la hora de salida.</li>
</ol>
<h2>Según quién llega</h2>
<table>
<thead><tr><th>Quién</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Residente con tarjetón</td><td>Revisa que el número sea de sus placas y abre.</td></tr>
<tr><td>Residente sin tarjetón</td><td>Pide identificación y búscalo en la lista de la caseta.</td></tr>
<tr><td>Personal de limpieza o jardín</td><td>Pide su credencial y revisa la fecha.</td></tr>
<tr><td>Trabajadores de obra</td><td>Entra solo quien está en la lista de esa casa.</td></tr>
</tbody>
</table>
<h2>Si en la casa no contestan</h2>
<p>Vuelve a llamar a los cinco minutos. Si tampoco contestan, la visita no entra. Puede esperar en la bahía o regresar más tarde.</p>
<blockquote><p>Nunca digas si la familia está, si salió o si anda de viaje. Di solo: "No me contestan en la casa."</p></blockquote>`
        }
      ]
    },
    {
      title: "Avisos y límites del puesto",
      lessons: [
        {
          title: "A quién avisas y qué haces",
          minutes: 5,
          body: `
<p>Avisa al jefe de turno, por radio o a la extensión 201. Si alguien está en peligro, primero llama al 911.</p>
<table>
<thead><tr><th>Qué pasa</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Alguien brinca la barda</td><td>No lo persigas. Llama al 911 y a la 201, y di por dónde iba.</td></tr>
<tr><td>Fiesta con ruido después de las 23:00</td><td>Llama a la casa y pídelo con amabilidad. Si sigue, avisa a la 201 y anótalo.</td></tr>
<tr><td>Choque en una calle de adentro</td><td>Ve si hay lesionados. Si los hay, llama al 911.</td></tr>
<tr><td>Un niño solo en la caseta</td><td>Quédate con él y llama a su casa. No lo dejes salir.</td></tr>
<tr><td>Fuga de agua o falla de luz</td><td>Avisa a Mantenimiento, 204.</td></tr>
<tr><td>Perro suelto</td><td>No lo agarres. Avisa a Administración, 202.</td></tr>
</tbody>
</table>
<h2>Qué le dices al 911</h2>
<p>"Hablo del fraccionamiento Los Encinos, Paseo de los Encinos 100. Entren por la caseta principal, ahí los esperamos."</p>
<h2>Rondín de noche</h2>
<p>Haz tres entre las 22:00 y las 06:00, a distinta hora cada noche. Revisa la barda, la casa club, la alberca y las casas que están solas. Esa lista la tiene el jefe de turno y no se deja a la vista.</p>
<blockquote><p>Mientras haces el rondín, la caseta principal se queda con otro elemento. Nunca sola.</p></blockquote>`
        },
        {
          title: "Favores que no se hacen",
          minutes: 5,
          body: `
<p>Di que no con amabilidad y ofrece otra salida. Un favor parece chico, pero deja sola la caseta o te mete en un problema.</p>
<table>
<thead><tr><th>Te piden</th><th>Contesta</th></tr></thead>
<tbody>
<tr><td>"Guárdeme mis llaves."</td><td>"No las puedo guardar. Administración le ayuda en la 202."</td></tr>
<tr><td>"Recíbame un paquete."</td><td>"No podemos recibirlos. Le llamo cuando llegue."</td></tr>
<tr><td>"Tenga el dinero del gas."</td><td>"No puedo recibir dinero. Le aviso cuando lleguen."</td></tr>
<tr><td>"Ayúdeme a bajar el súper."</td><td>"No puedo dejar la caseta. Con gusto le abro la pluma."</td></tr>
<tr><td>"Páseme el teléfono de mi vecino."</td><td>"No doy datos de nadie. Le paso su recado."</td></tr>
</tbody>
</table>
<h2>Está prohibido</h2>
<ul>
<li>Dar horarios, fotos o datos de residentes, casas o autos.</li>
<li>Mover autos ajenos.</li>
<li>Entrar a una casa, aunque veas la puerta abierta. Avisa y espera afuera.</li>
<li>Aceptar dinero o regalos por dejar pasar a alguien.</li>
<li>Recibir a tus amigos o familiares en la caseta.</li>
</ul>
<h2>Quién te da órdenes</h2>
<p>Tu jefe de turno. Si un residente quiere cambiar una consigna, dile: "Con gusto paso su petición a Administración."</p>
<blockquote><p>La regla es igual para todas las casas, también para las del comité.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de consignas de Los Encinos",
        instructions:
          "Son las reglas de este fraccionamiento. Se aprueba con 90. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 12,
        passingPercent: 90,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "TOPICS"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Casetas y horarios",
          prompt: "Es sábado, son las 15:00 y llegan unos albañiles a seguir una obra en Los Encinos. ¿Qué haces?",
          options: [
            { label: "Los dejas pasar, porque el residente ya les pagó." },
            { label: "No los dejas pasar, porque su horario ya terminó.", correct: true },
            { label: "Los mandas por la caseta principal, que no cierra." },
            { label: "Los dejas pasar si te prometen no hacer ruido." }
          ],
          explanation: "El sábado se trabaja hasta las 14:00 y el domingo no entra obra. La regla es igual para todas las casas."
        },
        {
          type: "TRUE_FALSE",
          topic: "Casetas y horarios",
          prompt: "Si la caseta de servicio tiene mucha fila, el jardinero puede entrar por la principal.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Quien viene a trabajar entra siempre por la caseta de servicio. Ahí están su registro y su lista."
        },
        {
          type: "ORDERING",
          topic: "Autorizar visitas",
          prompt: "Llega una visita a Los Encinos. Ordena lo que haces.",
          options: [
            { label: "Saludas y preguntas a qué casa va" },
            { label: "Llamas a la casa y esperas a que te digan que sí" },
            { label: "Anotas nombre, casa, placas y hora" },
            { label: "Abres la pluma" }
          ],
          explanation: "La pluma se abre al final, cuando ya hay autorización y ya quedó anotado."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Autorizar visitas",
          points: 2,
          prompt: "Un señor dice que es hermano del residente. En la casa no contestan. ¿Qué haces?",
          options: [
            { label: "Lo dejas pasar, porque se sabe el nombre completo." },
            { label: "Le dices que la familia salió y que venga más tarde." },
            { label: "Lo dejas pasar y sigues marcando a la casa." },
            { label: "Vuelves a llamar. Si no contestan, no lo dejas pasar.", correct: true }
          ],
          explanation: "Saberse el nombre no es una autorización. Y nunca digas si la familia salió: le sirve a quien quiere robar."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Autorizar visitas",
          prompt: "Llegan cuatro trabajadores de obra y uno no está en la lista de la casa. ¿Qué haces?",
          options: [
            { label: "Entran tres y el que no está en la lista espera afuera.", correct: true },
            { label: "Entran los cuatro, porque vienen en la misma camioneta." },
            { label: "Entran los cuatro y tú apuntas al que falta en la lista." },
            { label: "No entra ninguno hasta que la lista esté completa." }
          ],
          explanation: "Entra solo quien está en la lista de esa casa. Avisa a Administración, extensión 202, para que vea si lo agrega."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Avisos y límites",
          points: 2,
          prompt: "Ves que una persona brinca la barda y corre hacia las casas. ¿Qué haces?",
          options: [
            { label: "Corres detrás de ella para no perderla de vista." },
            { label: "Vas de casa en casa para avisar a los residentes." },
            { label: "Llamas al 911 y a la 201, y dices por dónde iba.", correct: true },
            { label: "Subes la pluma y sales a buscar una patrulla." }
          ],
          explanation: "Si la persigues, te arriesgas y dejas sola la caseta. Con tu aviso, el apoyo sabe a dónde ir."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Avisos y límites",
          prompt: "Un residente sale de viaje y te pide que le guardes las llaves de su casa. ¿Qué haces?",
          options: [
            { label: "Se las guardas en un cajón, con su nombre y la fecha." },
            { label: "Se las guardas solo si te firma una hoja." },
            { label: "Le dices que no puedes y lo mandas a Administración.", correct: true },
            { label: "Le dices que las deje escondidas cerca de la puerta." }
          ],
          explanation: "Si algo falta en esa casa, al primero que le preguntan es a quien tenía las llaves. Administración está en la 202."
        },
        {
          type: "FILL_IN_THE_BLANK",
          topic: "Avisos y límites",
          prompt: "Completa con un número. En Los Encinos, el jefe de turno contesta en la extensión ___.",
          options: [{ label: "201" }, { label: "2 0 1" }, { label: "doscientos uno" }, { label: "dos cero uno" }],
          explanation: "Es la 201. Administración está en la 202 y Mantenimiento en la 204."
        }
      ]
    }
  ]
};
