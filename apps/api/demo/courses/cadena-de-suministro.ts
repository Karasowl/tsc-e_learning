import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "cadena-de-suministro",
  title: "Revisión de unidades, sellos y C-TPAT",
  kind: "COURSE",
  excerpt: "Revisa remolques, operadores y sellos punto por punto para que nadie esconda nada en la carga que cuidas.",
  serviceLine: "Custodia de mercancía",
  cover: "portada-cadena.webp",
  settings: {
    description:
      "<p>Una caja mal revisada puede llevar droga, contrabando o personas escondidas sin que la empresa lo sepa. En este curso practicas la revisión de siete puntos, los datos del operador, el control de los sellos y lo que haces cuando algo no cuadra.</p><p>Es para quien trabaja en andenes, patios de maniobras y plantas que mandan mercancía a Estados Unidos.</p>",
    objectives: [
      "Revisar una caja vacía en siete puntos y siempre en el mismo orden",
      "Comparar al operador, la unidad y los documentos con la cita",
      "Comprobar un sello con los ojos y con las manos",
      "Poner un sello y dejarlo anotado",
      "Detener una unidad sospechosa sin ponerte en riesgo"
    ],
    minutes: 36,
    audience: "SELECTED",
    defaultDueDays: 20,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 3,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Revisión de unidades",
      lessons: [
        {
          title: "Los siete puntos del remolque",
          minutes: 8,
          body: `
<p>Revisa la caja vacía antes de que la carguen, siempre en el mismo orden. Así no se te pasa ningún punto.</p>
<img src="demo:puntos-inspeccion.webp" alt="Remolque visto de lado, con siete puntos de revisión numerados">
<table>
<thead><tr><th>Punto</th><th>Cómo debe estar</th></tr></thead>
<tbody>
<tr><td><strong>1. Por fuera y por abajo</strong></td><td>Las vigas se ven todas. Ninguna placa las tapa.</td></tr>
<tr><td><strong>2. Puertas</strong></td><td>Cierran bien. Bisagras, barras y remaches están firmes.</td></tr>
<tr><td><strong>3. Lado derecho</strong></td><td>Sin parches ni remaches nuevos junto a viejos.</td></tr>
<tr><td><strong>4. Lado izquierdo</strong></td><td>Igual que el derecho.</td></tr>
<tr><td><strong>5. Pared del frente</strong></td><td>Del mismo color y material que las demás.</td></tr>
<tr><td><strong>6. Techo</strong></td><td>Sin hoyos. Desde adentro no se ve entrar luz.</td></tr>
<tr><td><strong>7. Piso</strong></td><td>Plano y parejo, sin escalones.</td></tr>
</tbody>
</table>
<p>Si es una caja refrigerada, revisa también el hueco del ventilador.</p>
<h2>Cómo se descubre un doble fondo</h2>
<ul>
<li>Golpea suave las paredes con una herramienta chica. Debe sonar parejo.</li>
<li>Mide el largo por dentro y por fuera. Si adentro falta mucho, puede haber una pared falsa.</li>
<li>Busca reparaciones que se vean por dentro y no por fuera.</li>
</ul>
<p>Los golpes y rayones chicos son normales.</p>
<h2>Cuídate tú</h2>
<p>Pide que apaguen el motor y avisa antes de meterte a la caja. Para ver el techo usa un espejo, no te trepes.</p>
<blockquote><p>Llena la hoja mientras revisas, con el número de la caja y la hora. No después.</p></blockquote>`
        },
        {
          title: "El tractor, el operador y sus papeles",
          minutes: 6,
          body: `
<p>Compara al operador, el tractor y la caja con los datos de la cita. Si algo no coincide, la unidad espera afuera.</p>
<table>
<thead><tr><th>Pides o miras</th><th>Lo comparas con</th></tr></thead>
<tbody>
<tr><td>Identificación con foto</td><td>Su cara y el nombre de la cita</td></tr>
<tr><td>Empresa transportista</td><td>Los papeles y el letrero del tractor</td></tr>
<tr><td>Placas del tractor</td><td>Las que vienen en la cita</td></tr>
<tr><td>Número de la caja</td><td>El que viene en los documentos</td></tr>
</tbody>
</table>
<h2>Cuidado con las recolecciones falsas</h2>
<p>A veces alguien llega con papeles copiados y se lleva la carga. Si no hay cita, o cambió el operador, llama tú al área de embarques, al número que ya tienes. No uses el número que te dé el operador.</p>
<h2>Revisa también el tractor</h2>
<ul>
<li>Defensa, llantas y rines.</li>
<li>Motor, tanques de combustible y tanques de aire.</li>
<li>Cabina y camarote.</li>
<li>Quinta rueda, que es donde se engancha la caja.</li>
</ul>
<p>Pide al operador que él abra las puertas y el cofre. Tú miras, sin meter las manos.</p>
<h2>Qué anotas</h2>
<p>Operador, empresa, placas, número de la caja, hora de llegada, hora de salida y número del sello con el que sale. Escribe tú los datos. El operador no debe ver ni llenar el registro de las demás unidades.</p>
<blockquote><p>Primero coinciden los datos. Después se abre la puerta.</p></blockquote>`
        }
      ]
    },
    {
      title: "Sellos de seguridad",
      lessons: [
        {
          title: "Comprueba el sello con los ojos y las manos",
          minutes: 6,
          body: `
<p>Revisa el sello cuando llega la unidad, antes de que lo corten y cada vez que regresa de una parada.</p>
<img src="demo:sello-alta-seguridad.webp" alt="Sello de perno en la puerta de un remolque, con el número 0048217 y la letra H">
<h2>Ver, verificar, tirar y torcer</h2>
<table>
<thead><tr><th>Movimiento</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td><strong>Ver</strong></td><td>Mira el sello, la manija, las barras y los remaches. Nada debe estar golpeado, pegado ni flojo.</td></tr>
<tr><td><strong>Verificar</strong></td><td>Lee el número completo y compáralo con los documentos. Busca números raspados.</td></tr>
<tr><td><strong>Tirar</strong></td><td>Jálalo con fuerza. No se debe abrir.</td></tr>
<tr><td><strong>Torcer</strong></td><td>Gíralo para los dos lados. No se debe aflojar ni desenroscar.</td></tr>
</tbody>
</table>
<p>La letra H en el sello quiere decir que es de alta seguridad.</p>
<h2>Si algo está mal</h2>
<ol>
<li>La unidad no se mueve y nadie la abre.</li>
<li>Deja el sello como está. Si ya se cayó, guárdalo.</li>
<li>Avisa a tu jefe de turno y al área de embarques.</li>
<li>Anota la hora, el número del documento y el número que viste.</li>
</ol>
<blockquote><p>Un solo número distinto es un sello distinto.</p></blockquote>`
        },
        {
          title: "Pon y controla los sellos",
          minutes: 5,
          body: `
<p>Pon el sello en cuanto terminen de cargar, con un testigo. Una caja cargada y sin sello no se queda sola.</p>
<h2>Cómo se pone</h2>
<ol>
<li>Revisa que las puertas y las barras estén firmes.</li>
<li>Toma un sello nuevo y lee el número en voz alta.</li>
<li>Ponlo en la puerta derecha, en la parte de abajo de la barra que queda más al centro.</li>
<li>Ciérralo, jálalo y tuércelo para comprobar que quedó bien.</li>
<li>Toma la foto con el equipo del servicio. Anota el número en los documentos y en la bitácora de sellos.</li>
</ol>
<p>Solo lo pone la persona autorizada y capacitada.</p>
<h2>Control de los sellos</h2>
<table>
<thead><tr><th>Qué cuidas</th><th>Cómo</th></tr></thead>
<tbody>
<tr><td>Dónde se guardan</td><td>Bajo llave, y solo los toma quien está autorizado</td></tr>
<tr><td>Qué se anota</td><td>Fecha, hora, número, unidad y quién lo puso</td></tr>
<tr><td>El conteo</td><td>Los usados más los que quedan deben sumar los que llegaron</td></tr>
<tr><td>Un sello dañado</td><td>Se anota y se entrega. No se tira ni se regala</td></tr>
</tbody>
</table>
<h2>Si una autoridad abre la caja</h2>
<p>El operador avisa de inmediato. Tú anotas qué autoridad fue, la hora y el número del sello nuevo.</p>
<blockquote><p>Si falta un sello, avisa ese mismo día. Con uno solo se puede tapar un robo.</p></blockquote>`
        }
      ]
    },
    {
      title: "Prácticas C-TPAT y señales de alerta",
      lessons: [
        {
          title: "Qué te toca a ti en C-TPAT",
          minutes: 5,
          body: `
<p>Haz completos los pasos de tu puesto y anótalos. En una empresa con C-TPAT, lo que no está anotado no se puede comprobar.</p>
<h2>Qué es</h2>
<p>C-TPAT es un programa voluntario de la aduana de Estados Unidos. Entran empresas que fabrican, transportan o compran mercancía que cruza a ese país. Se comprometen a cuidar la carga desde que sale hasta que llega, para que nadie meta droga, contrabando o personas.</p>
<h2>Lo que pide y lo que haces</h2>
<table>
<thead><tr><th>El programa pide</th><th>En tu puesto</th></tr></thead>
<tbody>
<tr><td>Controlar quién entra</td><td>Identificas y registras a visitantes, proveedores y operadores</td></tr>
<tr><td>Revisar las unidades</td><td>Haces los siete puntos y llenas la hoja</td></tr>
<tr><td>Cuidar los sellos</td><td>Compruebas el número y lo anotas</td></tr>
<tr><td>Cuidar el lugar</td><td>Revisas bardas, luces y chapas en tu rondín</td></tr>
<tr><td>Avisar lo raro</td><td>Lo reportas aunque no estés seguro</td></tr>
</tbody>
</table>
<h2>Cuando vienen a revisar</h2>
<p>Pueden llegar a tu caseta y preguntarte cómo trabajas. Explica lo que haces de verdad y enseña tus registros. Si no sabes algo, dilo y llama a tu jefe de turno.</p>
<blockquote><p>Nunca firmes una hoja de revisión de una unidad que no revisaste.</p></blockquote>`
        },
        {
          title: "Señales de alerta y qué hacer",
          minutes: 6,
          body: `
<p>Detén la unidad y avisa en cuanto algo no cuadre. No necesitas estar seguro para pedir apoyo.</p>
<h2>Qué te debe llamar la atención</h2>
<table>
<thead><tr><th>Dónde</th><th>Señal</th></tr></thead>
<tbody>
<tr><td>Operador</td><td>No sabe qué carga trae, o lo cambiaron a última hora</td></tr>
<tr><td>Papeles</td><td>Tachaduras, otro número de caja u otro sello</td></tr>
<tr><td>Caja</td><td>Pintura fresca, remaches nuevos, olor fuerte o una pared de otro color</td></tr>
<tr><td>Alrededor</td><td>Alguien que espera a la unidad o toma fotos de los andenes</td></tr>
<tr><td>Adentro</td><td>Un compañero que pregunta por rutas o sellos sin que le toque</td></tr>
</tbody>
</table>
<h2>Qué haces</h2>
<ol>
<li>Dile al operador: "Falta confirmar un dato. Permítame." No le digas qué viste.</li>
<li>No abras ni toques lo que encontraste.</li>
<li>Avisa a tu jefe de turno y al área de embarques.</li>
<li>Si hay armas, droga o personas escondidas, aléjate y llama al 911.</li>
<li>Anota la hora, las placas, la caja y el sello.</li>
</ol>
<p>Si el operador se va por la fuerza, no te pongas enfrente. Anota las placas y hacia dónde se fue.</p>
<blockquote><p>Si te ofrecen dinero por no revisar, di que no y repórtalo ese mismo día. También puedes denunciar al 089 sin dar tu nombre.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de unidades y sellos",
        instructions: "Imagina que estás en el andén con la unidad enfrente. Lee bien los números antes de contestar. Tienes tres intentos.",
        status: "PUBLISHED",
        timeLimitMin: 25,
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
          topic: "Revisión de unidades",
          prompt: "Golpeas suave las paredes de una caja vacía y una parte suena distinto a las demás. ¿Qué piensas?",
          options: [
            { label: "Que la lámina está fría por el clima." },
            { label: "Que puede haber algo escondido detrás.", correct: true },
            { label: "Que la caja es nueva y no se ha usado." },
            { label: "Que la golpeaste más fuerte ahí." }
          ],
          explanation: "El sonido debe ser parejo. Si cambia, avisa para que midan la caja por dentro y por fuera."
        },
        {
          type: "TRUE_FALSE",
          topic: "Revisión de unidades",
          prompt: "Una caja vacía se puede cargar sin revisarla.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Se revisa vacía porque así se ven las paredes, el piso y el techo. Ya cargada, un doble fondo no se nota."
        },
        {
          type: "MATCHING",
          topic: "Revisión de unidades",
          prompt: "Une cada parte de la caja con la señal que buscas ahí.",
          options: [
            { label: "Por abajo", match: "Placas que tapan las vigas" },
            { label: "Puertas", match: "Bisagras y barras flojas" },
            { label: "Techo", match: "Hoyos por donde entra la luz" },
            { label: "Piso", match: "Escalones o partes levantadas" }
          ],
          explanation: "Cada punto tiene su señal. Si revisas siempre en el mismo orden, no se te pasa ninguno."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Revisión de unidades",
          points: 2,
          prompt: "Mides una caja vacía. Por dentro es casi un metro más corta que por fuera. ¿Qué haces?",
          options: [
            { label: "La mandas a cargar, porque todas las cajas son distintas." },
            { label: "Le preguntas al operador por qué su caja es más corta." },
            { label: "Quitas la pared del frente para ver qué hay detrás." },
            { label: "No dejas que la carguen y avisas a tu jefe de turno.", correct: true }
          ],
          explanation: "Puede tener una pared falsa. No la abras tú ni le digas al operador lo que sospechas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Sellos",
          points: 2,
          image: "sello-alta-seguridad.webp",
          prompt: "Los documentos dicen que el sello es el 0048271. Compáralo con el de la imagen. ¿Qué haces?",
          options: [
            { label: "Detienes la unidad y avisas, porque el número es distinto.", correct: true },
            { label: "La dejas pasar, porque los dos números se parecen mucho." },
            { label: "Corriges el número en los documentos y la dejas pasar." },
            { label: "Le pides al operador que ponga otro sello y siga." }
          ],
          explanation: "El sello dice 0048217 y los documentos dicen 0048271. Un solo número distinto es un sello distinto."
        },
        {
          type: "ORDERING",
          topic: "Sellos",
          prompt: "Ya terminaron de cargar y te toca poner el sello. Ordena los pasos.",
          options: [
            { label: "Revisas que las puertas y las barras estén firmes" },
            { label: "Pones el sello en la puerta derecha y lo cierras" },
            { label: "Lo jalas y lo tuerces para comprobar que quedó bien" },
            { label: "Tomas la foto y anotas el número" }
          ],
          explanation: "Se anota al final, cuando ya comprobaste que el sello quedó bien cerrado."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Sellos",
          prompt: "Ya cargaron la caja y falta el sello. El operador dice que primero se va a comer. ¿Qué haces?",
          options: [
            { label: "Le dices que sí y le pones el sello cuando regrese." },
            { label: "Le das el sello a él, para que lo ponga cuando pueda." },
            { label: "Dejas las puertas abiertas, para que se vea la carga." },
            { label: "Pones y anotas el sello antes de que se vaya.", correct: true }
          ],
          explanation: "Una caja cargada y sin sello no se queda sola. En ese rato alguien puede meter o sacar algo."
        },
        {
          type: "TRUE_FALSE",
          topic: "Sellos",
          prompt: "Cualquier persona del andén puede tomar un sello y ponerlo.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Solo lo pone la persona autorizada y capacitada, con un testigo. Queda anotado quién fue."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Documentos y registro",
          prompt: "Llega por una carga un operador que no es el de la cita. Trae todos los papeles. ¿Qué haces?",
          options: [
            { label: "Lo dejas cargar, porque los papeles están completos." },
            { label: "Le pides que llame a su empresa y te pase el teléfono." },
            { label: "Lo haces esperar afuera y llamas tú a embarques.", correct: true },
            { label: "Anotas los datos de su licencia y le das un andén." }
          ],
          explanation: "Los papeles se pueden copiar, y en el teléfono que te pase puede contestar cualquiera. Confirma tú, con el número que ya tienes."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Documentos y registro",
          prompt: "En un retén, una autoridad abrió la caja y le puso otro sello. ¿Qué anotas cuando llega la unidad?",
          options: [
            { label: "Solo el número del sello nuevo, porque es el que trae." },
            { label: "Solo el número del sello anterior, porque es el del documento." },
            { label: "Nada, porque una autoridad lo abrió y no hace falta." },
            { label: "Qué autoridad fue, a qué hora y el número del sello nuevo.", correct: true }
          ],
          explanation: "Así se explica por qué el número ya no coincide con los documentos. Avisa también a tu jefe de turno."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Documentos y registro",
          prompt: "Hay cinco unidades formadas y te piden firmar las hojas de revisión para que avancen. ¿Qué haces?",
          options: [
            { label: "Firmas las cinco y las revisas cuando haya menos gente." },
            { label: "Revisas cada unidad, llenas su hoja y pides apoyo.", correct: true },
            { label: "Revisas la primera y copias los datos en las demás." },
            { label: "Firmas las de empresas conocidas y revisas las otras." }
          ],
          explanation: "Tu firma dice que tú la revisaste. Si hay mucha fila, se pide apoyo, no se brincan los pasos."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Señales de alerta",
          prompt: "Revisas una caja vacía. ¿Cuál de estas cosas es una señal de alerta?",
          options: [
            { label: "Rayones en las puertas por el uso" },
            { label: "Una sola pared pintada de otro color", correct: true },
            { label: "Polvo y pedazos de cartón en el piso" },
            { label: "Un golpe chico en la esquina de atrás" }
          ],
          explanation: "Los golpes y los rayones chicos son normales. Una pared de otro color puede ser una pared falsa, así que avisa."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Señales de alerta",
          points: 2,
          prompt: "Debajo de una caja ves una placa recién pintada que tapa las vigas. ¿Qué haces?",
          options: [
            { label: "Le preguntas al operador qué trae escondido." },
            { label: "La golpeas hasta aflojarla para ver qué hay." },
            { label: "Detienes la unidad y avisas sin alarmar a nadie.", correct: true },
            { label: "La dejas salir y lo anotas para el otro turno." }
          ],
          explanation: "Las vigas se deben ver todas. Al operador dile solo que falta confirmar un dato, porque puede reaccionar mal."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Señales de alerta",
          prompt: "Un desconocido te ofrece dinero para que no revises una caja. ¿Qué haces?",
          options: [
            { label: "Le dices que no y le avisas hoy mismo a tu jefe de turno.", correct: true },
            { label: "Le dices que no, pero no le cuentas a nadie lo que pasó." },
            { label: "Le dices que sí, pero de todos modos revisas bien la caja." },
            { label: "Le dices que lo arregle mejor con el operador." }
          ],
          explanation: "Si te lo ofrecieron a ti, lo van a intentar con alguien más. También puedes denunciar al 089 sin dar tu nombre."
        }
      ]
    }
  ]
};
