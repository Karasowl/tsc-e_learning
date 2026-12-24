import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "rondines",
  title: "Rondines bien hechos",
  kind: "COURSE",
  excerpt: "Prepara el recorrido, revisa lo que importa y avisa lo que encuentres sin ponerte en riesgo.",
  serviceLine: "Seguridad intramuros",
  cover: "portada-rondines.webp",
  settings: {
    description:
      "<p>Un rondín sirve cuando encuentras el problema antes de que crezca. Aquí aprendes a prepararte, a cambiar tu rutina, a saber qué mirar en cada punto y qué hacer si encuentras algo raro.</p><p>Trae una lista de rondín para imprimir y usar en tu puesto.</p>",
    objectives: [
      "Revisar tu equipo y avisar antes de salir",
      "Cambiar la hora y el camino sin dejar puntos sin revisar",
      "Saber qué buscar en bardas, puertas, luces, extintores e instalaciones",
      "Actuar en cinco pasos cuando encuentras algo"
    ],
    minutes: 25,
    audience: "SELECTED",
    defaultDueDays: 15,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 1.5,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Preparar el rondín",
      lessons: [
        {
          title: "Antes de salir de la caseta",
          minutes: 5,
          documents: [{ file: "lista-rondin.pdf", title: "Lista de rondín para imprimir" }],
          body: `
<p>Revisa tu equipo y avisa que sales. Si algo te pasa, alguien debe saber por dónde andas.</p>
<h2>Lo que llevas</h2>
<table>
<thead><tr><th>Equipo</th><th>Qué revisas</th></tr></thead>
<tbody>
<tr><td>Radio</td><td>Pila cargada y canal correcto. Haz una prueba.</td></tr>
<tr><td>Lámpara</td><td>Que prenda bien. Llévala también de día, para cuartos oscuros.</td></tr>
<tr><td>Llaves</td><td>Completas y contadas.</td></tr>
<tr><td>Lista y pluma</td><td>Con todos los puntos de tu recorrido.</td></tr>
<tr><td>Ropa</td><td>Zapato cerrado, y chaleco reflejante donde pasan vehículos.</td></tr>
</tbody>
</table>
<h2>Antes de caminar</h2>
<ol>
<li>Lee las novedades del turno anterior. Empieza por donde hubo problemas.</li>
<li>Asegura la caseta. Si te quedas sin quien la cuide, sigue lo que diga tu consigna.</li>
<li>Avisa por radio: "Inicio rondín. Regreso en 40 minutos."</li>
<li>Anota la hora de salida.</li>
</ol>
<p>Descarga la lista de rondín de esta clase y llévala contigo. Marca cada punto cuando estés ahí, no al regresar.</p>
<blockquote><p>Nadie sale a rondín sin radio y sin avisar.</p></blockquote>`
        },
        {
          title: "Cambia la hora y el camino",
          minutes: 4,
          body: `
<p>No salgas siempre a la misma hora ni por el mismo lado. Quien quiere entrar primero observa, y aprende tu rutina.</p>
<h2>Cómo cambiar sin faltar a la consigna</h2>
<ul>
<li>Haz todos los rondines que te tocan, pero mueve la hora de inicio.</li>
<li>Un día empieza por la barda y otro por las oficinas.</li>
<li>De vez en cuando, regresa a un punto que ya revisaste.</li>
<li>Pasa por todos los puntos, aunque cambies el orden.</li>
</ul>
<h2>Ejemplo de una noche</h2>
<table>
<thead><tr><th>Rondín</th><th>Sales</th><th>Empiezas por</th></tr></thead>
<tbody>
<tr><td>1</td><td>22:20</td><td>Patio de carga</td></tr>
<tr><td>2</td><td>00:45</td><td>Barda norte</td></tr>
<tr><td>3</td><td>02:30</td><td>Oficinas</td></tr>
<tr><td>4</td><td>04:50</td><td>Estacionamiento</td></tr>
</tbody>
</table>
<p>Si tu consigna marca horas fijas, respétalas y cambia solo el camino.</p>
<h2>Cómo caminas</h2>
<ul>
<li>Despacio, y parándote a escuchar en cada esquina.</li>
<li>Sin audífonos y sin ir viendo el celular.</li>
<li>Con una mano libre.</li>
</ul>
<blockquote><p>Pasar por un punto no es revisarlo. Párate, mira y jala la puerta.</p></blockquote>`
        }
      ]
    },
    {
      title: "Recorrer y revisar",
      lessons: [
        {
          title: "Qué buscas en cada punto",
          minutes: 6,
          body: `
<p>Párate, mira, toca y sigue. En cada punto busca lo que está diferente a la última vez.</p>
<table>
<thead><tr><th>Punto</th><th>Qué buscas</th></tr></thead>
<tbody>
<tr><td>Barda o malla</td><td>Hoyos, cortes, y escaleras o tarimas recargadas</td></tr>
<tr><td>Puertas y ventanas</td><td>Que estén cerradas, sin golpes en la chapa y con los vidrios completos</td></tr>
<tr><td>Luces</td><td>Lámparas fundidas y rincones oscuros</td></tr>
<tr><td>Extintores</td><td>En su lugar, sin nada enfrente y con la aguja en verde</td></tr>
<tr><td>Salidas de emergencia</td><td>Libres por los dos lados y sin candado mientras haya gente adentro</td></tr>
<tr><td>Agua, gas y luz</td><td>Fugas, olores raros, zumbidos y cables pelados. Los cables no se tocan</td></tr>
<tr><td>Vehículos</td><td>Los que no conoces, los que llevan días y los que tienen gente adentro</td></tr>
</tbody>
</table>
<h2>Por qué importa una tarima recargada</h2>
<p>Una tarima, un tambo o una escalera junto a la barda sirven para brincarla. Quítalos si puedes hacerlo sin lastimarte. Si no, repórtalo.</p>
<h2>Al regresar</h2>
<ol>
<li>Avisa por radio que terminaste.</li>
<li>Anota la hora, por dónde anduviste y las novedades.</li>
<li>Reporta lo que hay que arreglar, con el lugar exacto.</li>
</ol>
<blockquote><p>Lo que se descompone y nadie reporta, mañana es tu problema.</p></blockquote>`
        },
        {
          title: "Usa los ojos, el oído y la nariz",
          minutes: 4,
          body: `
<p>Detente, quédate callado y pon atención. De noche muchas veces oyes o hueles el problema antes de verlo.</p>
<table>
<thead><tr><th>Qué notas</th><th>Qué puede ser</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Olor a gas</td><td>Una fuga</td><td>No prendas ni apagues nada. Aléjate y avisa desde lejos.</td></tr>
<tr><td>Olor a quemado</td><td>Fuego que empieza</td><td>Da la alarma y di el lugar.</td></tr>
<tr><td>Un perro que no deja de ladrar</td><td>Alguien cerca de la barda</td><td>Quédate donde estás, observa y avisa.</td></tr>
<tr><td>Agua corriendo</td><td>Una fuga o una llave abierta</td><td>Busca de dónde viene y repórtalo.</td></tr>
<tr><td>Una luz que ayer no estaba</td><td>Alguien adentro, o se quedó prendida</td><td>No entres solo. Avisa.</td></tr>
</tbody>
</table>
<h2>Para ver más y que te vean menos</h2>
<ul>
<li>Al salir a lo oscuro, espera un momento a que tus ojos se acostumbren.</li>
<li>Alumbra el piso para no tropezar.</li>
<li>Antes de dar vuelta en una esquina, asómate con calma.</li>
<li>No te quedes parado debajo de una lámpara.</li>
</ul>
<blockquote><p>Si algo no te gusta, detente y avisa. No necesitas pruebas para pedir apoyo.</p></blockquote>`
        },
        {
          title: "Si encuentras algo",
          minutes: 6,
          body: `
<p>Párate, ve a un lugar seguro y avisa por radio. No entres solo a ver qué pasó.</p>
<h2>Los cinco pasos</h2>
<ol>
<li><strong>Detente.</strong> No toques nada.</li>
<li><strong>Cúbrete.</strong> Busca un lugar desde donde veas sin que te vean.</li>
<li><strong>Avisa.</strong> Di dónde estás, qué ves y cuántas personas hay.</li>
<li><strong>Espera el apoyo.</strong> Sigue observando.</li>
<li><strong>Anota.</strong> Hora, lugar, lo que viste y quién llegó.</li>
</ol>
<h2>Según lo que encuentres</h2>
<table>
<thead><tr><th>Encuentras</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Una puerta forzada</td><td>No entres. Puede haber alguien adentro todavía.</td></tr>
<tr><td>Una persona que no conoces</td><td>Guarda tu distancia, pregúntale en qué le ayudas y avisa. No la sujetes.</td></tr>
<tr><td>Una mochila o un paquete sin dueño</td><td>No lo toques. Aléjate antes de usar el radio o el celular.</td></tr>
<tr><td>Una persona lesionada</td><td>Revisa que no haya peligro, llama al 911 y quédate con ella.</td></tr>
<tr><td>Vidrios, herramienta o huellas</td><td>No los levantes ni los barras. Sirven para investigar.</td></tr>
</tbody>
</table>
<blockquote><p>Tu trabajo es ver y avisar a tiempo. No tienes que atrapar a nadie.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de rondines",
        instructions: "Imagina que estás en tu recorrido. Contesta lo que harías. Tienes tres intentos. Al terminar ves en qué fallaste y la respuesta correcta.",
        status: "PUBLISHED",
        timeLimitMin: 15,
        passingPercent: 80,
        maxAttempts: 3,
        lockOnFail: false,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "FULL"
      },
      questions: [
        {
          type: "MULTIPLE_CHOICE",
          topic: "Preparación",
          prompt: "¿Qué revisas antes de salir al rondín? Marca todas las correctas.",
          options: [
            { label: "Que el radio tenga pila y esté en su canal", correct: true },
            { label: "Que tu recorrido sea idéntico al de ayer" },
            { label: "Que la lámpara prenda bien", correct: true },
            { label: "Que las llaves estén completas", correct: true }
          ],
          explanation: "El recorrido conviene cambiarlo, para que nadie aprenda tu rutina. El equipo se revisa siempre."
        },
        {
          type: "TRUE_FALSE",
          topic: "Preparación",
          prompt: "Si el rondín es corto, puedes salir sin avisar por radio.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Si te pasa algo, alguien debe saber que saliste y a qué hora regresas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Recorrido",
          prompt: "Te tocan cuatro rondines por noche y tu consigna no marca horas fijas. ¿Cómo los haces?",
          options: [
            { label: "Los cuatro seguidos, al empezar el turno." },
            { label: "Dos largos, para terminar más temprano." },
            { label: "Los cuatro, siempre a la hora en punto." },
            { label: "Los cuatro, cambiando la hora y el camino.", correct: true }
          ],
          explanation: "Se hacen todos, repartidos en la noche. Si siempre sales igual, quien te observa sabe cuándo no estás."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Recorrido",
          prompt: "Un compañero marcó todos los puntos en 10 minutos. El recorrido normal dura 40. ¿Qué es lo más probable?",
          options: [
            { label: "Que ya conoce muy bien el lugar." },
            { label: "Que pasó por los puntos sin revisarlos.", correct: true },
            { label: "Que esa noche no hubo novedades." },
            { label: "Que el recorrido tiene pocos puntos." }
          ],
          explanation: "Marcar no es revisar. En cada punto hay que pararse, mirar y jalar la puerta."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Recorrido",
          points: 2,
          prompt: "Vas solo de noche y oyes un ruido detrás del almacén. ¿Qué haces?",
          options: [
            { label: "Te detienes, observas y avisas por radio.", correct: true },
            { label: "Corres hacia allá para sorprender a quien sea." },
            { label: "Gritas quién anda ahí y caminas hacia el ruido." },
            { label: "Sigues tu recorrido y lo anotas al regresar." }
          ],
          explanation: "Desde donde estás puedes ver sin que te vean. Avisa primero, para que el apoyo ya venga en camino."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué revisar",
          prompt: "Encuentras unas tarimas recargadas en la barda. ¿Por qué es importante?",
          options: [
            { label: "Porque con la lluvia se echan a perder." },
            { label: "Porque estorban para pintar la barda." },
            { label: "Porque sirven para brincar la barda.", correct: true },
            { label: "Porque hacen que el patio se vea sucio." }
          ],
          explanation: "Una tarima funciona como escalera. Se quita si puedes hacerlo sin lastimarte, o se reporta."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué revisar",
          prompt: "En la malla hay un hoyo por donde cabe una persona. Tu compañero dice que así está desde hace meses. ¿Qué haces?",
          options: [
            { label: "Lo dejas así, porque todos ya lo conocen." },
            { label: "Lo tapas con una tarima y sigues caminando." },
            { label: "Lo reportas si ves que alguien se mete." },
            { label: "Lo reportas hoy y dices el lugar exacto.", correct: true }
          ],
          explanation: "Que lleve meses así no lo hace seguro. Si nadie lo reporta, nadie lo arregla."
        },
        {
          type: "TRUE_FALSE",
          topic: "Qué revisar",
          prompt: "Una salida de emergencia con cajas enfrente se reporta, aunque la puerta sí abra.",
          options: [{ label: "Verdadero", correct: true }, { label: "Falso" }],
          explanation: "En una evacuación nadie tiene tiempo de mover cajas. La salida debe estar libre por los dos lados."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Hallazgos",
          points: 2,
          prompt: "Ves una ventana rota y luz adentro de una oficina que debe estar vacía. ¿Qué haces primero?",
          options: [
            { label: "Tocas la puerta y preguntas quién está adentro." },
            { label: "Entras con tu lámpara para revisar si falta algo." },
            { label: "Te vas a un lugar seguro y avisas por radio.", correct: true },
            { label: "Apagas la luz desde afuera y sigues tu rondín." }
          ],
          explanation: "Puede haber alguien adentro. Primero ponte a salvo y avisa, y espera a que llegue el apoyo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Hallazgos",
          points: 2,
          prompt: "Te llega un olor a gas cerca de los tanques. ¿Qué haces?",
          options: [
            { label: "Prendes la luz para buscar bien de dónde sale." },
            { label: "Te alejas sin prender nada y avisas desde lejos.", correct: true },
            { label: "Prendes un ventilador para sacar el olor." },
            { label: "Avisas por radio, parado junto a los tanques." }
          ],
          explanation: "Cualquier chispa puede prender el gas, también la de un apagador o un radio. Primero aléjate y después avisa."
        },
        {
          type: "ORDERING",
          topic: "Hallazgos",
          prompt: "Encuentras una puerta forzada. Ordena lo que haces.",
          options: [
            { label: "Te detienes y no tocas nada" },
            { label: "Vas a un lugar desde donde veas sin que te vean" },
            { label: "Avisas por radio dónde estás y qué ves" },
            { label: "Esperas el apoyo y sigues observando" },
            { label: "Anotas lo que pasó en la bitácora" }
          ],
          explanation: "Detente, cúbrete, avisa, espera y anota. Son los mismos cinco pasos para casi todo lo que encuentres."
        }
      ]
    }
  ]
};
