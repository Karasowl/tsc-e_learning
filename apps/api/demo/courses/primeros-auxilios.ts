import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "primeros-auxilios",
  title: "Primeros auxilios en el servicio",
  kind: "COURSE",
  excerpt: "Qué hacer mientras llega la ambulancia: pedir ayuda, dar RCP y atender las lesiones más comunes.",
  cover: "portada-auxilios.webp",
  settings: {
    description:
      "<p>Muchas veces el guardia es el primero en llegar. Este curso te enseña a cuidar el lugar, llamar al 911, dar RCP y atender lo que más se ve en un servicio: atragantamientos, sangrados, quemaduras, desmayos y golpes de calor.</p><p>Lleva una práctica en sitio, porque las manos aprenden haciéndolo. El examen se abre cuando tu instructor registra que ya la tomaste. Este curso no te hace paramédico: te enseña a ayudar mientras llegan ellos.</p>",
    objectives: [
      "Revisar que el lugar sea seguro antes de acercarte",
      "Llamar al 911 y dar los datos que hacen falta",
      "Dar RCP con las manos en el lugar y con el ritmo correctos",
      "Ayudar a una persona que se atraganta o que sangra mucho",
      "Saber qué no se debe hacer en quemaduras, convulsiones y golpes de calor"
    ],
    minutes: 40,
    audience: "SELECTED",
    defaultDueDays: 30,
    certificateEnabled: true,
    certificateValidityMonths: 24,
    certificateHours: 6,
    requiresSession: true,
    surveyMode: "ALWAYS"
  },
  modules: [
    {
      title: "Pedir ayuda y dar RCP",
      lessons: [
        {
          title: "Cuida el lugar y llama al 911",
          minutes: 6,
          body: `
<p>Detente y mira antes de acercarte. Si tú también te lastimas, ya son dos las personas que necesitan ayuda.</p>
<h2>Antes de tocar a la persona</h2>
<ol>
<li>Busca peligros: cables, fuego, gas, autos o alguien agresivo.</li>
<li>Si no puedes quitar el peligro, no entres. Pide ayuda y aleja a los demás.</li>
<li>Ponte guantes.</li>
<li>Tócale los hombros y háblale fuerte: "¿Me escucha?"</li>
<li>Pídele a alguien, señalándolo, que llame al 911. Si estás solo, llama tú y pon el altavoz para tener las manos libres.</li>
</ol>
<h2>Qué le dices al 911</h2>
<table>
<thead><tr><th>Dato</th><th>Ejemplo</th></tr></thead>
<tbody>
<tr><td>Quién llama</td><td>Tu nombre y el número desde donde hablas</td></tr>
<tr><td>Qué pasó</td><td>"Un hombre se cayó de una escalera."</td></tr>
<tr><td>Dónde</td><td>Calle, número, colonia y por qué puerta se entra</td></tr>
<tr><td>Cuántas personas</td><td>"Es una. Está despierto y le sangra la cabeza."</td></tr>
</tbody>
</table>
<p>Contesta con calma, haz lo que te indiquen y no cuelgues hasta que te lo digan. Manda a alguien a la entrada para guiar a la ambulancia.</p>
<h2>El botiquín</h2>
<p>Debe estar a la vista y sin candado, con guantes, gasas, vendas, tela adhesiva y tijeras.</p>
<blockquote><p>No des medicinas por tu cuenta. Tú cuidas, avisas y acompañas.</p></blockquote>`
        },
        {
          title: "RCP: fuerte y rápido en el centro del pecho",
          minutes: 8,
          body: `
<p>Si no responde y no respira normal, empieza las compresiones ya. No esperes a la ambulancia.</p>
<h2>Confírmalo en menos de 10 segundos</h2>
<ul>
<li>Tócale los hombros y háblale fuerte.</li>
<li>Mira si su pecho sube y baja.</li>
<li>Si solo jala aire de vez en cuando, con la boca abierta, no es respirar normal. También necesita RCP.</li>
</ul>
<p>Pide que llamen al 911 y que traigan el desfibrilador, si hay uno en el lugar. Es el aparato que da descargas al corazón.</p>
<img src="demo:rcp-posicion.webp" alt="Persona dando RCP con los brazos rectos y las dos manos en el centro del pecho">
<h2>Cómo se hace</h2>
<table>
<tbody>
<tr><td><strong>Lugar</strong></td><td>Boca arriba, en piso firme</td></tr>
<tr><td><strong>Manos</strong></td><td>El talón de una mano, que es la parte dura junto a la muñeca, en el centro del pecho. La otra mano va encima</td></tr>
<tr><td><strong>Brazos</strong></td><td>Rectos, con tus hombros arriba de tus manos</td></tr>
<tr><td><strong>Fuerza</strong></td><td>Hunde el pecho unos 5 centímetros y deja que suba completo</td></tr>
<tr><td><strong>Ritmo</strong></td><td>De 100 a 120 por minuto, casi dos por segundo</td></tr>
<tr><td><strong>Relevo</strong></td><td>Cambien de persona cada 2 minutos, sin tardarse</td></tr>
</tbody>
</table>
<p>Si no tienes entrenamiento, solo comprime. Si lo tienes, da 30 compresiones y 2 respiraciones.</p>
<p>Cuando llegue el desfibrilador, préndelo y sigue sus instrucciones.</p>
<blockquote><p>No pares hasta que respire o llegue la ambulancia. Si te cansas, que siga otra persona.</p></blockquote>`
        },
        {
          title: "No responde, pero sí respira",
          minutes: 5,
          body: `
<p>Acuéstala de lado. Boca arriba, la lengua o el vómito le pueden tapar la respiración.</p>
<img src="demo:posicion-seguridad.webp" alt="Persona acostada de lado, con una rodilla doblada y la mano debajo de la mejilla">
<h2>Cómo se acomoda</h2>
<ol>
<li>Arrodíllate a su lado. Abre hacia afuera el brazo que está junto a ti y dóblale el codo, con la palma hacia arriba.</li>
<li>Cruza el otro brazo sobre su pecho y pon la parte de atrás de esa mano en la mejilla que queda de tu lado.</li>
<li>Dobla la rodilla que queda más lejos de ti.</li>
<li>Jala esa rodilla despacio, para girar todo el cuerpo hacia ti.</li>
<li>Inclina un poco su cabeza hacia atrás, para que le entre el aire.</li>
</ol>
<h2>Mientras llega la ayuda</h2>
<ul>
<li>Llama al 911 y no la dejes sola.</li>
<li>Revisa cada 2 minutos que siga respirando.</li>
<li>No le des de beber, no le eches agua y no le pongas almohada.</li>
<li>Si deja de respirar, ponla boca arriba y empieza RCP.</li>
</ul>
<h2>Cuándo no moverla</h2>
<p>Si se cayó de alto, la atropellaron o se pegó en el cuello o la espalda, déjala como está. Muévela solo si hay peligro en el lugar o si está vomitando.</p>
<blockquote><p>De lado si respira. Boca arriba y RCP si no respira.</p></blockquote>`
        }
      ]
    },
    {
      title: "Lesiones y malestares",
      lessons: [
        {
          title: "Cuando alguien se atraganta",
          minutes: 4,
          body: `
<p>Pregúntale: "¿Puede hablar?" Lo que haga te dice cómo ayudarle.</p>
<table>
<thead><tr><th>Cómo está</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Habla o tose fuerte</td><td>Deja que siga tosiendo y quédate a su lado.</td></tr>
<tr><td>No puede hablar, toser ni respirar</td><td>Pide que llamen al 911. Dale 5 golpes en la espalda y 5 compresiones en el abdomen.</td></tr>
<tr><td>Deja de responder</td><td>Acuéstala boca arriba en el piso y empieza RCP.</td></tr>
</tbody>
</table>
<h2>Cinco y cinco</h2>
<ol>
<li>Ponte a un lado e inclínala hacia adelante.</li>
<li>Dale 5 golpes firmes en la espalda, en medio de los hombros, con el talón de la mano.</li>
<li>Si no sale, ponte detrás y abrázala por la cintura.</li>
<li>Pon un puño cerrado arriba del ombligo y tápalo con la otra mano.</li>
<li>Aprieta 5 veces, hacia adentro y hacia arriba.</li>
<li>Repite los 5 golpes y las 5 compresiones hasta que salga.</li>
</ol>
<p>Si está embarazada o no alcanzas a rodearle el abdomen, aprieta en el centro del pecho.</p>
<blockquote><p>No le metas los dedos en la boca a ciegas. Puedes empujar más adentro lo que la tapa.</p></blockquote>`
        },
        {
          title: "Sangrado fuerte",
          minutes: 4,
          body: `
<p>Aprieta directo sobre la herida y no sueltes. Eso es lo que más ayuda.</p>
<h2>Paso a paso</h2>
<ol>
<li>Ponte guantes.</li>
<li>Cubre la herida con una gasa o una tela limpia.</li>
<li>Aprieta fuerte con la palma. No levantes la tela para ver.</li>
<li>Si se empapa, pon otra encima. No quites la primera.</li>
<li>Pide que llamen al 911 y sigue apretando hasta que lleguen.</li>
<li>Si sigue sangrando y no parece fractura, levanta el brazo o la pierna, sin dejar de apretar.</li>
</ol>
<h2>Casos con cuidado especial</h2>
<table>
<thead><tr><th>Qué ves</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Algo quedó clavado</td><td>No lo saques. Aprieta alrededor y evita que se mueva.</td></tr>
<tr><td>El hueso se ve chueco o salido</td><td>No lo acomodes ni lo muevas. Déjalo como está.</td></tr>
<tr><td>Está pálida, fría y sudorosa</td><td>Acuéstala, tápala con una cobija y dile al 911 que empeoró.</td></tr>
</tbody>
</table>
<h2>El torniquete</h2>
<p>Es el último recurso y solo lo pone quien está entrenado, anotando la hora. Si no lo estás, sigue apretando.</p>
<blockquote><p>Mientras aprietas, no quites la mano para revisar. Cada vez que la quitas, vuelve a sangrar.</p></blockquote>`
        },
        {
          title: "Quemaduras y descargas eléctricas",
          minutes: 5,
          body: `
<p>Pon la quemadura bajo agua corriente fresca durante 20 minutos. Empieza lo antes posible.</p>
<h2>Paso a paso</h2>
<ol>
<li>Aleja a la persona de lo que la quemó.</li>
<li>Quítale anillos, reloj y pulseras antes de que se hinche.</li>
<li>Deja correr el agua 20 minutos. Que esté fresca, no helada.</li>
<li>Cubre con una tela limpia, sin apretar.</li>
</ol>
<h2>Lo que no se hace</h2>
<ul>
<li>No pongas hielo, pasta de dientes, aceite, manteca ni pomadas.</li>
<li>No revientes las ampollas.</li>
<li>No jales la ropa que quedó pegada.</li>
</ul>
<h2>Cuándo llamas al 911</h2>
<table>
<thead><tr><th>Quemadura</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Grande, o en cara, manos o genitales</td><td>911 o urgencias, aunque diga que no le duele</td></tr>
<tr><td>Por químicos</td><td>911 o urgencias. Ponte guantes antes de ayudar</td></tr>
<tr><td>Por electricidad</td><td>911 o urgencias, aunque se vea chica</td></tr>
</tbody>
</table>
<h2>Descarga eléctrica</h2>
<p>Si puedes hacerlo sin riesgo, corta la corriente en el tablero o desconecta el cable. Cuando ya no haya peligro, revisa si respira. Si no respira normal, empieza RCP.</p>
<p>Si es un cable de la calle, quédate a más de 6 metros. Llama al 911 y aleja a los demás.</p>
<blockquote><p>No toques a una persona que sigue pegada a la corriente. La descarga también te llega a ti.</p></blockquote>`
        },
        {
          title: "Desmayo, convulsión, calor, infarto y embolia",
          minutes: 8,
          body: `
<p>Quédate con la persona, háblale tranquilo y fíjate en las señales. De eso depende lo que sigue.</p>
<table>
<thead><tr><th>Qué ves</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td><strong>Desmayo.</strong> Se cae, pero respira</td><td>Acuéstala, levántale las piernas unos 30 centímetros y afloja su ropa. Si no despierta en un par de minutos, llama al 911.</td></tr>
<tr><td><strong>Convulsión.</strong> Se sacude sin control</td><td>Quita lo que la pueda golpear, protege su cabeza y toma el tiempo. No la sujetes ni le metas nada en la boca.</td></tr>
<tr><td><strong>Golpe de calor.</strong> Piel muy caliente, confusión, mareo</td><td>Llama al 911. Llévala a la sombra, mójala, échale aire y pon trapos fríos en cuello, axilas e ingles.</td></tr>
<tr><td><strong>Infarto.</strong> Dolor o presión en el pecho, sudor frío, falta de aire</td><td>Llama al 911 de inmediato. Siéntala, afloja su ropa y que no camine.</td></tr>
<tr><td><strong>Embolia.</strong> Boca chueca, brazo sin fuerza, habla enredada</td><td>Llama al 911 de inmediato y anota a qué hora empezó.</td></tr>
</tbody>
</table>
<h2>Convulsión: llama al 911 si</h2>
<ul>
<li>Es la primera vez, o no sabes si ya le había pasado.</li>
<li>Dura más de 5 minutos.</li>
<li>Se repite o no despierta al terminar.</li>
<li>Se golpeó, está embarazada o tiene diabetes.</li>
</ul>
<h2>Que el calor no te gane a ti</h2>
<p>Toma agua seguido, sin esperar a tener sed, y busca la sombra a mediodía.</p>
<blockquote><p>Un infarto y una embolia no se esperan a ver si se pasan. Se llama de inmediato.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de primeros auxilios",
        instructions:
          "Contesta lo que harías mientras llega la ambulancia. Lee la pregunta hasta el final antes de escoger. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 25,
        passingPercent: 80,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "FULL"
      },
      questions: [
        {
          type: "SHORT_TEXT",
          topic: "Llamar y asegurar",
          prompt: "¿A qué número llamas cuando alguien está en peligro? Escríbelo con números.",
          options: [
            { label: "911" },
            { label: "9 1 1" },
            { label: "9-1-1" },
            { label: "al 911" },
            { label: "el 911" },
            { label: "nueve once" },
            { label: "nueve uno uno" }
          ],
          explanation: "El 911 contesta las 24 horas en todo el país. Di qué pasó, dónde y cuántas personas necesitan ayuda."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Llamar y asegurar",
          points: 2,
          prompt: "Un compañero está tirado junto a un cable pelado que saca chispas. ¿Qué haces primero?",
          options: [
            { label: "Lo jalas rápido de la ropa para alejarlo del cable." },
            { label: "Cortas la corriente o pides que la corten, sin tocarlo.", correct: true },
            { label: "Te agachas junto a él para revisar si todavía respira." },
            { label: "Le echas agua en la cara para que reaccione." }
          ],
          explanation: "Si lo tocas, la descarga también te llega a ti. Primero se quita el peligro y después se ayuda."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Llamar y asegurar",
          prompt: "Estás hablando con el 911 por una persona lesionada. ¿Cuándo cuelgas?",
          options: [
            { label: "Cuando ya dijiste la dirección completa." },
            { label: "Cuando ya les diste tu nombre y tu número." },
            { label: "Cuando la persona que contesta te lo indica.", correct: true },
            { label: "Cuando llega tu jefe de turno a apoyarte." }
          ],
          explanation: "Todavía te pueden pedir datos o decirte cómo ayudar. No cuelgues hasta que te lo digan."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "RCP e inconsciencia",
          points: 2,
          prompt: "Un visitante cae de repente al piso. No responde y solo jala aire de vez en cuando, con la boca abierta. ¿Qué haces?",
          options: [
            { label: "Lo pones de lado y esperas a que respire mejor." },
            { label: "Le levantas las piernas y le echas aire fresco." },
            { label: "Esperas unos minutos para ver si despierta solo." },
            { label: "Pides que llamen al 911 y empiezas compresiones.", correct: true }
          ],
          explanation: "Jalar aire así no es respirar normal. Necesita RCP de inmediato."
        },
        {
          type: "ORDERING",
          topic: "RCP e inconsciencia",
          prompt: "Encuentras a una persona tirada en el patio. Al revisarla ves que no respira. Ordena todo lo que haces.",
          options: [
            { label: "Revisas que no haya peligro cerca" },
            { label: "Le tocas los hombros, le hablas y ves si respira" },
            { label: "Pides que llamen al 911" },
            { label: "Pones las manos en el centro del pecho" },
            { label: "Comprimes fuerte y rápido" }
          ],
          explanation: "Primero tu seguridad, luego confirmar que no responde, pedir ayuda y empezar las compresiones."
        },
        {
          type: "FILL_IN_THE_BLANK",
          topic: "RCP e inconsciencia",
          prompt: "Completa con números. En la RCP se dan de 100 a ___ compresiones por minuto, y el pecho se hunde unos ___ centímetros.",
          options: [{ label: "120 / ciento veinte" }, { label: "5 / cinco" }],
          explanation: "Es casi dos por segundo. Si vas más lento o hundes menos, la sangre no circula bien."
        },
        {
          type: "TRUE_FALSE",
          topic: "RCP e inconsciencia",
          prompt: "Una persona sin entrenamiento puede ayudar haciendo solo compresiones.",
          options: [{ label: "Verdadero", correct: true }, { label: "Falso" }],
          explanation: "Las compresiones solas ya ayudan mucho a un adulto. Lo peor es no hacer nada."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "RCP e inconsciencia",
          image: "posicion-seguridad.webp",
          prompt: "¿En qué caso acomodas a una persona como en la imagen?",
          options: [
            { label: "No responde, pero sí respira bien", correct: true },
            { label: "No responde y tampoco respira" },
            { label: "Se cayó de alto y le duele el cuello" },
            { label: "Está despierta y le duele el pecho" }
          ],
          explanation: "De lado no se ahoga con la lengua ni con el vómito. Si no respira, va boca arriba y con RCP."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Atragantamiento y sangrado",
          points: 2,
          prompt: "Un compañero se atraganta en el comedor. Tose fuerte y puede hablar. ¿Qué haces?",
          options: [
            { label: "Le das un vaso de agua para que le baje." },
            { label: "Lo dejas toser y te quedas a su lado.", correct: true },
            { label: "Lo abrazas por atrás y le aprietas el abdomen." },
            { label: "Le metes los dedos para sacar la comida." }
          ],
          explanation: "Mientras tose, le está entrando aire. Los golpes y las compresiones son para cuando ya no puede toser, hablar ni respirar."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Atragantamiento y sangrado",
          prompt: "Aprietas una herida con una gasa y la sangre ya la empapó. ¿Qué haces?",
          options: [
            { label: "Quitas la gasa y pones una limpia y seca." },
            { label: "Sueltas un momento para ver qué tan honda es." },
            { label: "Amarras un cinturón arriba de la herida." },
            { label: "Pones otra gasa encima y sigues apretando.", correct: true }
          ],
          explanation: "Si quitas la primera gasa, la herida vuelve a sangrar. Se agrega otra encima, sin dejar de apretar."
        },
        {
          type: "TRUE_FALSE",
          topic: "Atragantamiento y sangrado",
          prompt: "Si una persona tiene un vidrio clavado en la pierna, hay que sacarlo antes de apretar.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Lo clavado no se saca, porque puede sangrar más. Aprieta alrededor y evita que se mueva."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Quemaduras y malestares",
          prompt: "Una persona se quemó la mano con agua hirviendo. ¿Qué haces?",
          options: [
            { label: "Le pones hielo envuelto en un trapo limpio." },
            { label: "Le untas pomada y le cubres la mano." },
            { label: "Le pones la mano bajo agua fresca 20 minutos.", correct: true },
            { label: "Le revientas la ampolla y le lavas la mano." }
          ],
          explanation: "El agua corriente fresca detiene la quemadura. El hielo, las pomadas y reventar ampollas la empeoran. Por ser en la mano, también se atiende en urgencias."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Quemaduras y malestares",
          prompt: "Una persona tiene una convulsión en el pasillo. ¿Qué haces?",
          options: [
            { label: "Quitas lo que la pueda golpear y ves cuánto dura.", correct: true },
            { label: "La sujetas fuerte, para que ya no se mueva tanto." },
            { label: "Le pones algo en la boca, para que no se muerda." },
            { label: "Le echas agua en la cara, para que reaccione." }
          ],
          explanation: "Sujetarla o meterle algo en la boca la puede lastimar. Llama al 911 si dura más de 5 minutos o si no sabes si ya le había pasado."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Quemaduras y malestares",
          points: 2,
          prompt: "Tu compañero siente que le aprieta el pecho, suda frío y dice que ahorita se le pasa. ¿Qué haces?",
          options: [
            { label: "Lo dejas descansar y lo revisas en una hora." },
            { label: "Llamas al 911 y lo sientas a descansar.", correct: true },
            { label: "Le das una pastilla para el dolor y agua." },
            { label: "Lo acompañas caminando hasta el doctor." }
          ],
          explanation: "Son señales de infarto. Se llama de inmediato, sin esperar a ver si se pasa y sin que la persona camine."
        }
      ]
    }
  ]
};
