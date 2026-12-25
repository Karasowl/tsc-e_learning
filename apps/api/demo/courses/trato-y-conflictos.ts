import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "trato-y-conflictos",
  title: "Trato al público y personas conflictivas",
  kind: "COURSE",
  excerpt: "Atiende bien desde el saludo, baja la tensión con palabras y cuida tu seguridad cuando alguien se altera.",
  cover: "portada-trato.webp",
  settings: {
    description:
      "<p>El guardia es la primera cara que ve la gente. En este curso practicas cómo recibir, escuchar y explicar, y qué hacer cuando alguien se enoja, te grita o te amenaza.</p><p>Vas a encontrar frases que puedes usar hoy mismo en tu caseta.</p>",
    objectives: [
      "Recibir a todas las personas con el mismo respeto",
      "Escuchar, confirmar lo que entendiste y decir qué sigue",
      "Bajar la tensión con la voz, las palabras y la distancia",
      "Reconocer cuándo dejar de discutir y pedir apoyo"
    ],
    minutes: 31,
    audience: "SELECTED",
    defaultDueDays: 20,
    certificateEnabled: true,
    certificateValidityMonths: null,
    certificateHours: 2,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Trato al público",
      lessons: [
        {
          title: "Recibe bien desde el saludo",
          minutes: 4,
          body: `
<p>Ponte de pie, mira a la persona y salúdala antes de que ella hable. Así sabe que la vas a atender.</p>
<h2>Lo que la gente ve primero</h2>
<table>
<thead><tr><th>Cuida</th><th>Cómo se ve bien</th></tr></thead>
<tbody>
<tr><td>Uniforme</td><td>Completo, limpio y con tu identificación a la vista</td></tr>
<tr><td>Postura</td><td>De frente, con las manos libres</td></tr>
<tr><td>Celular</td><td>Guardado. Si lo usas para el servicio, dilo</td></tr>
<tr><td>Voz</td><td>Tranquila y clara, sin gritar</td></tr>
</tbody>
</table>
<h2>Trata igual a todos</h2>
<p>Usa el mismo saludo con el gerente, con el chofer y con la persona de limpieza. La ropa, la edad, el color de piel, la forma de hablar o el coche no cambian ni el trato ni las reglas.</p>
<h2>Si alguien necesita apoyo</h2>
<ul>
<li>Pregunta antes de ayudar: "¿Cómo le puedo ayudar?"</li>
<li>No la tomes del brazo ni muevas su silla de ruedas sin permiso.</li>
<li>Háblale a la persona, no a quien la acompaña.</li>
<li>Si no oye bien, ponte de frente y habla despacio, o escríbelo.</li>
</ul>
<blockquote><p>Se trata de "usted" a todos, también a quien llega de malas.</p></blockquote>`
        },
        {
          title: "Escucha, repite y di qué sigue",
          minutes: 5,
          body: `
<p>Deja que la persona termine de hablar. Después repite con tus palabras lo que entendiste. Así evitas muchos malentendidos.</p>
<h2>Tres pasos para entenderse</h2>
<ol>
<li><strong>Escucha.</strong> No interrumpas ni adivines el final.</li>
<li><strong>Repite.</strong> "Entonces viene a dejar unos papeles a Recursos Humanos, ¿verdad?"</li>
<li><strong>Di qué sigue.</strong> "Les llamo y en cuanto me contesten le aviso."</li>
</ol>
<h2>Palabras que ayudan</h2>
<table>
<thead><tr><th>Evita</th><th>Mejor di</th></tr></thead>
<tbody>
<tr><td>"Eso no es mi problema."</td><td>"Eso lo ve Mantenimiento. Le digo cómo encontrarlos."</td></tr>
<tr><td>"Cálmese."</td><td>"Veo que está molesto. Cuénteme qué pasó."</td></tr>
<tr><td>"Espérese."</td><td>"Deme cinco minutos. Yo le aviso."</td></tr>
<tr><td>"A mí nadie me dijo nada."</td><td>"No me ha llegado el aviso. Déjeme preguntar."</td></tr>
</tbody>
</table>
<h2>Por teléfono</h2>
<p>Di el nombre del servicio, saluda y pregunta en qué ayudas. Anota nombre, hora y recado. No digas quién está, quién salió ni a qué hora regresa.</p>
<blockquote><p>Si prometes avisar, avisa, aunque todavía no tengas respuesta.</p></blockquote>`
        },
        {
          title: "Atiende una queja sin tomarla personal",
          minutes: 5,
          body: `
<p>Escucha la queja completa, anótala y di qué vas a hacer con ella. No te defiendas ni busques culpables.</p>
<h2>Paso a paso</h2>
<ol>
<li>Agradece: "Gracias por decírmelo."</li>
<li>Pregunta lo que falta: qué pasó, dónde y a qué hora.</li>
<li>Di lo que sí puedes hacer.</li>
<li>Pasa el aviso a quien lo resuelve.</li>
<li>Anótalo en la bitácora.</li>
</ol>
<h2>Quejas que se repiten</h2>
<table>
<thead><tr><th>Te dicen</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>"Llevo media hora esperando."</td><td>Vuelve a llamar a quien lo recibe y dile a la persona qué te contestaron.</td></tr>
<tr><td>"Su compañero me trató mal."</td><td>No lo discutas ni lo niegues. Anota los datos y avisa a tu jefe de turno.</td></tr>
<tr><td>"Me rayaron el coche aquí adentro."</td><td>Anota placas, lugar y hora. Pide que revisen las cámaras. No prometas que alguien va a pagar.</td></tr>
<tr><td>"Quiero hablar con el responsable."</td><td>Avisa a tu jefe de turno y dile a la persona cómo la van a atender.</td></tr>
</tbody>
</table>
<blockquote><p>No prometas lo que no depende de ti. Promete solo lo que vas a hacer tú.</p></blockquote>`
        }
      ]
    },
    {
      title: "Personas conflictivas",
      lessons: [
        {
          title: "Baja la tensión con la voz y las palabras",
          minutes: 6,
          body: `
<p>Baja la voz, habla despacio y dale tiempo. Una persona enojada primero necesita sentir que la escuchan.</p>
<h2>Qué haces, en orden</h2>
<ol>
<li>Respira antes de contestar.</li>
<li>Deja ver tus manos abiertas y párate un poco de lado, no cara a cara.</li>
<li>Escucha sin interrumpir, aunque no tenga razón.</li>
<li>Dile que entiendes: "Veo que está molesto por la espera."</li>
<li>Dale dos opciones que sí puedas cumplir: "Puede esperar aquí o dejarme su teléfono."</li>
<li>Si sigue gritando, pon el límite: "Quiero ayudarle. Le pido que hablemos sin gritos."</li>
</ol>
<h2>Señales de que va subiendo</h2>
<table>
<thead><tr><th>Qué ves</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Sube la voz y repite lo mismo</td><td>Déjalo hablar. Contesta corto y tranquilo.</td></tr>
<tr><td>Camina de un lado a otro o golpea cosas</td><td>Toma más distancia y pide apoyo por radio.</td></tr>
<tr><td>Aprieta los puños, se te acerca o amenaza</td><td>Deja de discutir, ve a un lugar seguro y avisa.</td></tr>
</tbody>
</table>
<h2>Lo que prende más el pleito</h2>
<p>Señalar con el dedo, reírte, dar la espalda, decir "cálmese" o querer tener la última palabra.</p>
<blockquote><p>No se trata de ganar la discusión. Se trata de que nadie salga lastimado.</p></blockquote>`
        },
        {
          title: "Cuida tu distancia y tu salida",
          minutes: 5,
          body: `
<p>Mantén por lo menos dos brazos de distancia y ten siempre una salida libre.</p>
<h2>Dónde te paras</h2>
<ul>
<li>Cerca de una puerta o un pasillo, nunca arrinconado.</li>
<li>Con un mostrador, una reja o la pluma entre los dos, si se puede.</li>
<li>Donde te vean las cámaras y tus compañeros.</li>
<li>Sin taparle el paso. Si la persona quiere irse, deja que se vaya.</li>
</ul>
<h2>Cuándo pides ayuda</h2>
<table>
<thead><tr><th>Qué pasa</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Grita o insulta</td><td>Avisa por radio a tu jefe de turno.</td></tr>
<tr><td>Empuja, amenaza o rompe cosas</td><td>Retírate, pide apoyo y llama al 911.</td></tr>
<tr><td>Trae un arma o dice que la trae</td><td>No la enfrentes. Aléjate en cuanto puedas y llama al 911.</td></tr>
</tbody>
</table>
<h2>Lo que nunca haces</h2>
<ul>
<li>Golpear, empujar o jalonear.</li>
<li>Perseguir a alguien fuera de tu puesto.</li>
<li>Encerrar a una persona.</li>
<li>Contestar insultos o burlarte.</li>
</ul>
<blockquote><p>Ninguna puerta y ningún objeto valen más que tu vida.</p></blockquote>`
        },
        {
          title: "Casos que pasan seguido",
          minutes: 6,
          body: `
<p>Decide desde hoy qué vas a hacer. Estos casos se repiten en casetas, plantas y fraccionamientos.</p>
<table>
<thead><tr><th>Caso</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Llega alguien tomado y quiere entrar</td><td>Háblale tranquilo y no discutas. Sigue tu consigna y avisa. Ofrece llamar a un familiar o pedirle un taxi para que no maneje.</td></tr>
<tr><td>Dos personas se pelean</td><td>No te metas en medio. Pide apoyo, aleja a los demás y llama al 911 si hay golpes.</td></tr>
<tr><td>Te graban con el celular</td><td>Sigue igual de tranquilo. No tapes la cámara ni quites el teléfono.</td></tr>
<tr><td>Un exempleado exige pasar</td><td>No entra sin autorización. Avisa a Recursos Humanos y a tu jefe de turno.</td></tr>
<tr><td>Un vecino te insulta cada noche</td><td>No le contestes. Anota día, hora y lo que dijo, y repórtalo.</td></tr>
<tr><td>Una persona mayor está confundida o perdida</td><td>Ofrécele sentarse, pregúntale a quién puedes llamar y avisa.</td></tr>
</tbody>
</table>
<h2>Cuando ya pasó</h2>
<ol>
<li>Revisa si alguien está lastimado.</li>
<li>Avisa a tu jefe de turno.</li>
<li>Anota los hechos, con hora y testigos.</li>
<li>Toma agua y respira antes de atender al siguiente.</li>
</ol>
<blockquote><p>El siguiente que llega no tiene la culpa de lo que te dijo el anterior.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de trato y conflictos",
        instructions: "Lee cada caso y escoge lo que harías en tu puesto. Tienes tres intentos. Al terminar ves cuáles preguntas fallaste.",
        status: "PUBLISHED",
        timeLimitMin: 20,
        passingPercent: 80,
        maxAttempts: 3,
        lockOnFail: false,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "ERRORS"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Trato",
          prompt: "Llega una señora en silla de ruedas con su hijo. ¿Cómo la atiendes?",
          options: [
            { label: "Empujas su silla para que pase más rápido." },
            { label: "Le preguntas a su hijo qué necesita la señora." },
            { label: "La saludas a ella y le preguntas cómo ayudarle.", correct: true },
            { label: "Le pides que espere a que haya menos gente." }
          ],
          explanation: "Se le habla a la persona, no a quien la acompaña. Y se pregunta antes de tocar su silla."
        },
        {
          type: "TRUE_FALSE",
          topic: "Trato",
          prompt: "A una persona con ropa vieja se le piden más datos que a una persona de traje.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Las reglas son las mismas para todos. La ropa no dice si alguien está autorizado."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Trato",
          prompt: "Una persona se queja de que tu compañero la trató mal ayer. ¿Qué haces?",
          options: [
            { label: "Le das las gracias, anotas los datos y avisas.", correct: true },
            { label: "Le dices que tu compañero nunca se porta así." },
            { label: "Le prometes que mañana lo van a sancionar." },
            { label: "Le pides que venga cuando esté tu compañero." }
          ],
          explanation: "No te toca defender ni castigar a nadie. Te toca escuchar, anotar y pasar el aviso a quien lo resuelve."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Comunicación",
          prompt: "Un visitante lleva 20 minutos esperando y te reclama. ¿Qué le dices?",
          options: [
            { label: "\"Yo no tengo la culpa. Así son en esa oficina.\"" },
            { label: "\"Cálmese, por favor. Todos tienen que esperar.\"" },
            { label: "\"Si no quiere esperar, puede venir otro día.\"" },
            { label: "\"Ya es mucho rato. Vuelvo a llamar y le aviso.\"", correct: true }
          ],
          explanation: "Reconoces la molestia y dices qué vas a hacer. Culpar a otros o pedirle que se calme lo enoja más."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Comunicación",
          prompt: "Llaman a la caseta y preguntan si un vecino está en su casa. ¿Qué contestas?",
          options: [
            { label: "\"No está. Regresa como a las ocho de la noche.\"" },
            { label: "\"No doy esa información. ¿Gusta dejar un recado?\"", correct: true },
            { label: "\"Sí, llegó hace rato. ¿De parte de quién?\"" },
            { label: "\"No sé, pero le paso su número de celular.\"" }
          ],
          explanation: "No sabes quién llama. Toma el recado y no digas quién está, quién salió ni a qué hora."
        },
        {
          type: "MATCHING",
          topic: "Comunicación",
          prompt: "Une cada frase con una mejor manera de decirla.",
          options: [
            { label: "\"Cálmese.\"", match: "\"Veo que está molesto. Cuénteme qué pasó.\"" },
            { label: "\"Eso no es mi problema.\"", match: "\"Eso lo ve Mantenimiento. Le digo cómo encontrarlos.\"" },
            { label: "\"Espérese.\"", match: "\"Deme cinco minutos. Yo le aviso.\"" }
          ],
          explanation: "La segunda frase dice lo mismo, pero le da a la persona una respuesta y un siguiente paso."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Manejo del conflicto",
          prompt: "Una persona llega gritando porque ayer no la dejaron pasar. ¿Qué haces primero?",
          options: [
            { label: "Le explicas las reglas, para que vea su error." },
            { label: "Le pides que se calme o ya no la vas a atender." },
            { label: "La escuchas sin interrumpir, aunque no tenga razón.", correct: true },
            { label: "Le das dos opciones, para que escoja de una vez." }
          ],
          explanation: "Enojada no va a oír razones. Cuando siente que la escuchas baja la voz, y ya le puedes dar opciones."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Manejo del conflicto",
          points: 2,
          prompt: "Un chofer enojado golpea la ventanilla y camina de un lado a otro. ¿Qué haces?",
          options: [
            { label: "Sales de la caseta para enfrentarlo de cerca." },
            { label: "Le hablas más fuerte, para que sepa que mandas tú." },
            { label: "Tomas más distancia y pides apoyo por radio.", correct: true },
            { label: "Subes la pluma para que se vaya y se acabe." }
          ],
          explanation: "Golpear cosas es señal de que va subiendo. Aléjate, pide apoyo y no cambies la consigna por el enojo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Manejo del conflicto",
          prompt: "Una persona te graba con su celular mientras te reclama. ¿Qué haces?",
          options: [
            { label: "La sigues atendiendo igual de tranquilo.", correct: true },
            { label: "Tapas la cámara con la mano o la gorra." },
            { label: "Le pides el celular para borrar el video." },
            { label: "Te metes a la caseta y ya no le contestas." }
          ],
          explanation: "Un video donde te ves tranquilo te protege. Quitar el celular o tapar la cámara empeora todo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Seguridad personal",
          points: 2,
          prompt: "Dos trabajadores se empiezan a golpear en el patio y tú estás solo. ¿Qué haces primero?",
          options: [
            { label: "Te metes entre los dos para separarlos." },
            { label: "Sujetas al más agresivo hasta que llegue alguien." },
            { label: "Esperas a que terminen y anotas quién empezó." },
            { label: "Pides apoyo y alejas a los demás, sin meterte.", correct: true }
          ],
          explanation: "Si te metes en medio, te pueden golpear a ti. Pide apoyo y, como hay golpes, que llamen al 911."
        },
        {
          type: "TRUE_FALSE",
          topic: "Seguridad personal",
          prompt: "Si una persona muy enojada se quiere ir, te paras en la puerta para que no salga.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Si le tapas la salida, se siente encerrada y puede reaccionar peor. Hazte a un lado y deja que se vaya."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Seguridad personal",
          points: 2,
          prompt: "Una persona te reclama y te dice que trae una pistola. ¿Qué haces?",
          options: [
            { label: "Le pides que te la enseñe, para saber si es cierto." },
            { label: "Te alejas en cuanto puedes y llamas al 911.", correct: true },
            { label: "Le agarras las manos antes de que la saque." },
            { label: "Le sigues la plática, para que no se enoje más." }
          ],
          explanation: "No compruebes si es cierto ni la enfrentes. Aléjate, aleja a los demás y llama desde un lugar seguro."
        }
      ]
    }
  ]
};
