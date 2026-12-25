import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "bitacora-y-reportes",
  title: "Bitácora y reportes",
  kind: "COURSE",
  excerpt: "Escribe novedades que se entiendan, avisa a tiempo y entrega el turno sin dejar pendientes sueltos.",
  cover: "portada-bitacora.webp",
  settings: {
    description:
      "<p>Una buena nota en la bitácora te protege a ti y protege el servicio. En este curso aprendes qué se anota, cómo se escribe para que cualquiera lo entienda, a quién se le avisa primero y cómo se entrega un turno.</p><p>No hace falta escribir bonito. Hace falta escribir claro, con hora, lugar y hechos.</p>",
    objectives: [
      "Decidir qué se anota y qué no se anota en la bitácora",
      "Escribir una novedad completa en cinco datos",
      "Separar los hechos de las opiniones",
      "Dar un aviso claro por radio y saber qué no puede esperar",
      "Entregar y recibir el turno revisando antes de firmar"
    ],
    minutes: 29,
    audience: "EVERYONE",
    defaultDueDays: 15,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 1.5,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Escribir la bitácora",
      lessons: [
        {
          title: "Qué se anota y a qué hora",
          minutes: 5,
          body: `
<p>Anota en el momento, no al final del turno. Con las horas se te olvidan los detalles, y la hora exacta es lo que más se busca después.</p>
<img src="demo:bitacora-hoja.webp" alt="Hoja de bitácora con renglones llenos a mano, cada uno con su hora">
<h2>Siempre se anota</h2>
<ul>
<li>Tu entrada y tu salida, con nombre y firma.</li>
<li>Las llaves y el equipo que recibes y que entregas.</li>
<li>Cada rondín, con la hora en que sales y la hora en que regresas.</li>
<li>Toda novedad: una puerta abierta, una lámpara fundida, una fuga, una persona o un vehículo que no conoces.</li>
<li>Cada aviso que das, a quién y a qué hora.</li>
</ul>
<h2>Si no pasó nada</h2>
<p>También se escribe. "03:00. Terminé el rondín sin novedad" demuestra que sí hiciste el recorrido. Un renglón vacío no demuestra nada.</p>
<h2>Nunca se anota</h2>
<ul>
<li>Chismes, apodos o lo que opinas de alguien.</li>
<li>Claves de alarma ni contraseñas. La hoja la puede ver cualquiera que pase por la caseta.</li>
</ul>
<blockquote><p>Lo que no está en la bitácora, para los demás no pasó.</p></blockquote>`
        },
        {
          title: "Los cinco datos de una novedad",
          minutes: 5,
          body: `
<p>Antes de firmar, revisa que tu nota conteste estas cinco preguntas. Si falta una, complétala.</p>
<table>
<thead><tr><th>Pregunta</th><th>Ejemplo</th></tr></thead>
<tbody>
<tr><td>¿Cuándo?</td><td>22:15</td></tr>
<tr><td>¿Dónde?</td><td>Puerta 3 del almacén, lado norte</td></tr>
<tr><td>¿Qué pasó?</td><td>Encontré la puerta abierta y la luz prendida</td></tr>
<tr><td>¿Quién?</td><td>No vi a nadie</td></tr>
<tr><td>¿Qué hiciste?</td><td>Avisé por radio al jefe de turno a las 22:17</td></tr>
</tbody>
</table>
<h2>Así queda escrita</h2>
<p><em>22:15. En el rondín encontré abierta la puerta 3 del almacén, lado norte, con la luz prendida. No vi a nadie y la chapa no tiene golpes. 22:17. Avisé por radio al jefe de turno. 22:30. El encargado de almacén revisó que no faltara nada y cerró.</em></p>
<h2>Detalles que ayudan</h2>
<ul>
<li>Usa la hora de 24. Son las 21:40, no las 9:40.</li>
<li>Nombra el lugar con número o señas. "Por allá atrás" no le sirve a nadie.</li>
<li>De una persona, anota ropa, estatura aproximada y hacia dónde se fue.</li>
<li>De un vehículo, anota placas, marca y color.</li>
</ul>
<blockquote><p>Escribe para alguien que no estuvo ahí y que lo va a leer dentro de un mes.</p></blockquote>`
        },
        {
          title: "Escribe hechos, no opiniones",
          minutes: 4,
          body: `
<p>Escribe solo lo que viste, lo que oíste y lo que hiciste. Lo que te imaginas se queda fuera.</p>
<table>
<thead><tr><th>Opinión</th><th>Hecho</th></tr></thead>
<tbody>
<tr><td>"Estaba borracho."</td><td>"Olía a alcohol y caminaba con dificultad."</td></tr>
<tr><td>"Se quería robar una caja."</td><td>"Salía con una caja y sin pase de salida."</td></tr>
<tr><td>"Se portó muy grosero."</td><td>"Gritó y golpeó el mostrador dos veces."</td></tr>
<tr><td>"Vi un carro sospechoso."</td><td>"Auto gris sin placas, 40 minutos frente al portón."</td></tr>
</tbody>
</table>
<h2>Si te equivocas</h2>
<ol>
<li>Pasa una sola línea encima, para que todavía se pueda leer.</li>
<li>Escribe a un lado lo correcto.</li>
<li>Firma junto a la corrección.</li>
</ol>
<h2>Cuida la hoja</h2>
<ul>
<li>Escribe con pluma, nunca con lápiz.</li>
<li>No uses corrector y no arranques hojas.</li>
<li>No dejes renglones en blanco. Si sobra espacio, cruza una línea.</li>
<li>No la prestes. Si alguien quiere leerla, mándalo con tu jefe de turno.</li>
</ul>
<blockquote><p>La bitácora la puede leer el cliente, tu jefe o una autoridad. Pon solo lo que puedas sostener.</p></blockquote>`
        }
      ]
    },
    {
      title: "Reportar novedades",
      lessons: [
        {
          title: "A quién avisas y qué tan rápido",
          minutes: 5,
          body: `
<p>Primero avisa y después escribe. Lo urgente se dice por radio o por teléfono en ese momento.</p>
<table>
<thead><tr><th>Qué pasa</th><th>Cuándo avisas</th></tr></thead>
<tbody>
<tr><td>Fuego, una persona herida, un robo o alguien armado</td><td>Ya. Llama al 911 y avisa a tu jefe de turno.</td></tr>
<tr><td>Puerta forzada, una persona donde no debe estar o una fuga de agua grande</td><td>Ya, por radio, a tu jefe de turno.</td></tr>
<tr><td>Lámpara fundida con otra luz cerca, chapa floja o baño tapado</td><td>Al terminar el rondín, y queda anotado para quien lo arregla.</td></tr>
</tbody>
</table>
<h2>Cómo se da el aviso por radio</h2>
<ol>
<li>Di a quién llamas y quién eres: "Jefe de turno, aquí caseta 2."</li>
<li>Espera a que te contesten.</li>
<li>Di dónde estás y qué pasa.</li>
<li>Di qué necesitas: apoyo, una ambulancia o que revisen una cámara.</li>
<li>Repite la instrucción que te dan, para confirmar que la entendiste.</li>
</ol>
<p>Habla corto y claro. No digas claves ni datos personales por radio, porque otros pueden estar escuchando.</p>
<blockquote><p>Si dudas entre avisar y esperar, avisa. Nadie se molesta por un aviso de más.</p></blockquote>`
        },
        {
          title: "El reporte de un incidente",
          minutes: 5,
          body: `
<p>Escríbelo el mismo día, en cuanto todo esté bajo control. Cuenta lo que pasó en el orden en que pasó.</p>
<h2>Las partes del reporte</h2>
<table>
<thead><tr><th>Parte</th><th>Qué lleva</th></tr></thead>
<tbody>
<tr><td>Datos</td><td>Fecha, hora, lugar, tu nombre y tu puesto</td></tr>
<tr><td>Qué pasó</td><td>Los hechos en orden, con la hora de cada uno</td></tr>
<tr><td>Quiénes</td><td>Personas que intervinieron y testigos, con su área o empresa</td></tr>
<tr><td>Qué se hizo</td><td>A quién avisaste, quién llegó y a qué hora</td></tr>
<tr><td>Cómo quedó</td><td>Daños, cosas que faltan y lo que sigue pendiente</td></tr>
</tbody>
</table>
<h2>Fotos y pruebas</h2>
<ul>
<li>No muevas ni limpies nada hasta que te lo indiquen.</li>
<li>Toma fotos solo si tu consigna lo permite. Son del lugar y de los daños, no de una persona herida.</li>
<li>Pide que guarden la grabación de las cámaras y anota desde qué hora hay que buscar.</li>
</ul>
<h2>Con quién se comparte</h2>
<p>Con tu jefe de turno y con quien él te indique. No lo mandes a grupos de mensajes ni lo platiques afuera.</p>
<blockquote><p>Si tú no lo viste, escribe quién te lo dijo. Así nadie cree que te consta algo que solo te contaron.</p></blockquote>`
        },
        {
          title: "Entrega y recibe el turno",
          minutes: 5,
          documents: [{ file: "formato-bitacora.pdf", title: "Formato de bitácora para imprimir" }],
          body: `
<p>Revisa todo antes de firmar. Con tu firma aceptas que recibiste las cosas como están escritas.</p>
<h2>Si recibes</h2>
<ol>
<li>Llega con tiempo para revisar, con tu uniforme completo.</li>
<li>Lee lo que pasó desde tu último turno.</li>
<li>Cuenta llaves, radios, lámparas y gafetes. Prueba que los radios funcionen.</li>
<li>Pregunta qué quedó pendiente y quién sigue adentro.</li>
<li>Anota lo que falta o lo que está dañado.</li>
<li>Firma.</li>
</ol>
<h2>Si entregas</h2>
<ul>
<li>Deja la bitácora al día y la caseta limpia.</li>
<li>Explica los pendientes de frente, no solo por escrito.</li>
<li>Espera a que tu relevo termine de revisar.</li>
</ul>
<h2>Si tu relevo no llega</h2>
<p>Avisa a tu jefe de turno en cuanto pase la hora. Él decide si manda un comodín o quién cubre. Mientras tanto, sigues en tu puesto.</p>
<p>Descarga el formato de bitácora de esta clase y practica con las novedades de tu último turno.</p>
<blockquote><p>El puesto nunca se queda solo, ni cinco minutos.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de bitácora y reportes",
        instructions: "Piensa en tu puesto y contesta lo que harías. Tienes tres intentos. Al terminar ves en qué fallaste y la respuesta correcta.",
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
          topic: "Cómo se escribe",
          points: 2,
          prompt: "¿Cuál de estas novedades está mejor escrita?",
          options: [
            { label: "En la noche se vio a alguien raro por la barda, pero al parecer ya se fue y no pasó nada." },
            { label: "23:10. Un ratero se quería brincar la barda norte, pero se asustó cuando me vio llegar." },
            { label: "23:10. Vi a una persona junto a la barda norte. Avisé al jefe de turno. Se fue a las 23:14.", correct: true },
            { label: "Barda norte sin novedad, solo lo de siempre. Le dije al jefe de turno lo que había visto." }
          ],
          explanation: "Tiene hora, lugar, lo que vio y a quién avisó. Las otras no dicen la hora o ponen como hecho algo que solo se imagina."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Cómo se escribe",
          prompt: "Te equivocaste al escribir una hora en la bitácora. ¿Cómo la corriges?",
          options: [
            { label: "La tapas con corrector y escribes encima la hora buena." },
            { label: "Pasas una línea encima, escribes la correcta y firmas.", correct: true },
            { label: "Arrancas la hoja y vuelves a escribir todo en limpio." },
            { label: "Remarcas los números hasta que ya no se vea el error." }
          ],
          explanation: "El error debe poder leerse. Si se tapa o se arranca la hoja, parece que se quiso esconder algo."
        },
        {
          type: "TRUE_FALSE",
          topic: "Qué se anota",
          prompt: "Si en el rondín no hubo novedades, el renglón se deja vacío.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Se anota la hora y \"sin novedad\". Así queda demostrado que sí hiciste el recorrido."
        },
        {
          type: "FILL_IN_THE_BLANK",
          topic: "Cómo se escribe",
          prompt: "En la bitácora se usa la hora de 24. Las 9:40 de la noche se escriben ___.",
          options: [
            { label: "21:40" },
            { label: "21.40" },
            { label: "21 40" },
            { label: "2140" },
            { label: "las 21:40" },
            { label: "21:40 horas" },
            { label: "21:40 hrs" },
            { label: "21:40hrs" },
            { label: "21:40 h" }
          ],
          explanation: "Después del mediodía se suman 12 horas: 9 más 12 son 21. Así nadie confunde la mañana con la noche."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué se anota",
          prompt: "Un auto que no conoces se queda 10 minutos frente al portón y se va. ¿Lo anotas?",
          options: [
            { label: "Sí, con la hora, las placas, la marca y el color.", correct: true },
            { label: "No, porque ya se fue y no pasó nada malo." },
            { label: "Solo si regresa otra vez durante la semana." },
            { label: "Sí, pero al final del turno y sin tanto detalle." }
          ],
          explanation: "Hoy parece poca cosa. Si después pasa algo, esa hora y esas placas pueden ser la única pista."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Reporte de novedades",
          points: 2,
          prompt: "Son las 3 de la mañana y encuentras una puerta con la chapa forzada. ¿Qué haces primero?",
          options: [
            { label: "Entras rápido para revisar si falta algo." },
            { label: "La cierras como puedas y sigues con tu rondín." },
            { label: "Lo anotas y lo dices en el cambio de turno." },
            { label: "Te pones en un lugar seguro y avisas por radio.", correct: true }
          ],
          explanation: "Puede haber alguien adentro todavía. Primero avisa desde un lugar seguro, y después se escribe."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Reporte de novedades",
          prompt: "Vas a dar un aviso por radio. ¿Cómo empiezas?",
          options: [
            { label: "Dices rápido qué pasa y qué necesitas que te manden." },
            { label: "Dices que es urgente y que todos dejen libre el canal." },
            { label: "Dices a quién llamas y quién eres, y esperas respuesta.", correct: true },
            { label: "Dices dónde estás y lo repites hasta que contesten." }
          ],
          explanation: "Si hablas antes de que te contesten, se pierde el principio del aviso. Después di dónde estás, qué pasa y qué necesitas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Reporte de novedades",
          prompt: "¿Cuál de estas novedades puede esperar a que termines el rondín?",
          options: [
            { label: "Humo que sale del cuarto de máquinas" },
            { label: "Un foco fundido en un pasillo con otra luz", correct: true },
            { label: "Una persona desconocida en el patio" },
            { label: "Un compañero que se cayó de la escalera" }
          ],
          explanation: "El foco se anota y se reporta al terminar. Fuego, heridos y personas extrañas se avisan en ese momento."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Entrega de turno",
          points: 2,
          prompt: "Estás recibiendo el turno. La bitácora dice que hay 12 llaves, pero cuentas 10. ¿Qué haces?",
          options: [
            { label: "Lo anotas antes de firmar y avisas a tu jefe de turno.", correct: true },
            { label: "Firmas de recibido y las buscas con calma más tarde." },
            { label: "Le pides al que sale que las traiga en su próximo turno." },
            { label: "Corriges el 12, pones que son 10 y firmas de recibido." }
          ],
          explanation: "Si firmas sin anotar el faltante, aceptas que recibiste 12. Primero se escribe lo que falta y se avisa."
        },
        {
          type: "TRUE_FALSE",
          topic: "Entrega de turno",
          prompt: "Si tu relevo no llega, puedes irte a tu hora si dejas la bitácora lista y la caseta cerrada.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "El puesto no se queda solo. Avisa a tu jefe de turno para que mande un comodín o decida quién cubre."
        },
        {
          type: "MATCHING",
          topic: "Cómo se escribe",
          prompt: "Une cada opinión con el hecho que se debió escribir.",
          options: [
            { label: "\"Estaba borracho.\"", match: "\"Olía a alcohol y caminaba con dificultad.\"" },
            { label: "\"Se quería robar una caja.\"", match: "\"Salía con una caja y sin pase de salida.\"" },
            { label: "\"Se portó muy grosero.\"", match: "\"Gritó y golpeó el mostrador dos veces.\"" }
          ],
          explanation: "El hecho dice lo que viste u oíste. Quien lo lee puede sacar su propia conclusión."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué se anota",
          prompt: "Un empleado te pide la bitácora para ver a qué hora entró su compañero. ¿Qué haces?",
          options: [
            { label: "Se la prestas, pero solo un momento y frente a ti." },
            { label: "No se la prestas y lo mandas con tu jefe de turno.", correct: true },
            { label: "Buscas tú el renglón y le dices la hora que viene." },
            { label: "Le tomas una foto a la hoja y se la mandas." }
          ],
          explanation: "La bitácora tiene datos de otras personas. Quien necesite un dato lo pide a tu jefe de turno."
        }
      ]
    }
  ]
};
