import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "control-de-accesos",
  title: "Control de accesos",
  kind: "COURSE",
  excerpt: "Identifica, confirma y registra a cada persona antes de darle el paso, con buen trato y sin excepciones.",
  serviceLine: "Seguridad intramuros",
  cover: "portada-accesos.webp",
  settings: {
    description:
      "<p>La puerta es el primer lugar donde se cuida un servicio. En este curso practicas cómo recibir a las personas, revisar una credencial, registrar entradas y salidas, y decir que no sin pelear.</p><p>Sirve igual para caseta, planta, almacén y fraccionamiento. Cuando tu consigna diga otra cosa, manda la consigna.</p>",
    objectives: [
      "Seguir los mismos cuatro pasos con cada persona que quiere entrar",
      "Revisar una credencial y saber qué hacer si algo no coincide",
      "Registrar entradas, salidas, gafetes, vehículos y herramienta",
      "Negar el paso con respeto y pedir apoyo a tiempo"
    ],
    minutes: 37,
    audience: "EVERYONE",
    defaultDueDays: 15,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 2,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Identificar y registrar",
      lessons: [
        {
          title: "Los cuatro pasos de la entrada",
          minutes: 5,
          body: `
<p>Haz siempre lo mismo y en el mismo orden: <strong>saluda, pregunta, confirma y registra</strong>. Con todas las personas, aunque las veas diario.</p>
<h2>Qué haces en cada paso</h2>
<table>
<thead><tr><th>Paso</th><th>Qué haces</th><th>Qué dices</th></tr></thead>
<tbody>
<tr><td><strong>1. Saluda</strong></td><td>Ponte de pie, mira a la persona y pídele que espere un momento.</td><td>"Buenos días. ¿En qué le ayudo?"</td></tr>
<tr><td><strong>2. Pregunta</strong></td><td>Pide su nombre y una identificación. Pregunta a quién visita y a qué viene.</td><td>"¿Me permite una identificación?"</td></tr>
<tr><td><strong>3. Confirma</strong></td><td>Llama a quien la recibe y espera a que te diga que sí.</td><td>"Permítame avisar que ya llegó."</td></tr>
<tr><td><strong>4. Registra</strong></td><td>Anota los datos, entrega el gafete y di por dónde ir.</td><td>"Pase por la puerta azul, por favor."</td></tr>
</tbody>
</table>
<h2>Quién puede autorizar</h2>
<p>Solo las personas que dice tu consigna. No autoriza un compañero, ni otro visitante, ni la misma persona que quiere entrar.</p>
<p>Si quien autoriza no contesta, vuelve a llamar. Mientras tanto, la persona espera en el lugar que marca la consigna. Si nadie responde, avisa a tu jefe de turno.</p>
<blockquote><p>Nadie entra porque "ya lo conocen". Entra quien está autorizado y ya quedó registrado.</p></blockquote>`
        },
        {
          title: "Cómo revisar una credencial",
          minutes: 6,
          video: "revision-credencial.webm",
          body: `
<p>Pide la credencial en la mano. De lejos no se alcanza a ver la fecha ni si está alterada.</p>
<img src="demo:credencial.webp" alt="Credencial de visitante de ejemplo, con foto, nombre y fecha de vigencia">
<h2>Revisa cinco cosas</h2>
<ol>
<li><strong>Foto.</strong> Compárala con la cara. Pide con respeto que se quite la gorra, el casco o los lentes oscuros.</li>
<li><strong>Nombre.</strong> Debe ser el mismo que te dio quien autoriza.</li>
<li><strong>Vigencia.</strong> Revisa que la fecha no haya pasado.</li>
<li><strong>Lugar.</strong> Revisa que le permita entrar al área a donde va.</li>
<li><strong>Estado.</strong> Sin tachaduras, sin partes despegadas y sin datos encimados.</li>
</ol>
<h2>Si algo falla</h2>
<table>
<thead><tr><th>Qué ves</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>La foto no se parece</td><td>Pide otra identificación y avisa a tu jefe de turno.</td></tr>
<tr><td>Está vencida</td><td>No le des el paso con ella. Llama a quien lo recibe. Si lo autoriza, regístralo como visitante.</td></tr>
<tr><td>Está rota o alterada</td><td>No la aceptes. Anota el nombre y avisa.</td></tr>
</tbody>
</table>
<p>Regrésala en cuanto termines. No te quedes con identificaciones ni les tomes foto con tu celular.</p>
<blockquote><p>La credencial es de una sola persona. Prestada no vale, aunque conozcas a quien la trae.</p></blockquote>`
        },
        {
          title: "Registra la entrada y también la salida",
          minutes: 5,
          body: `
<p>Anota los datos antes de dar el paso, con letra clara y con la hora exacta del reloj.</p>
<h2>Qué se anota</h2>
<table>
<thead><tr><th>Dato</th><th>Cómo se escribe</th></tr></thead>
<tbody>
<tr><td>Hora de entrada</td><td>08:42, con reloj de 24 horas</td></tr>
<tr><td>Nombre</td><td>Completo, como viene en su identificación</td></tr>
<tr><td>Empresa</td><td>El nombre, o "particular" si viene por su cuenta</td></tr>
<tr><td>A quién visita</td><td>Nombre y área</td></tr>
<tr><td>Quién autorizó</td><td>Nombre de la persona que te dijo que sí</td></tr>
<tr><td>Gafete</td><td>El número que le entregaste</td></tr>
<tr><td>Hora de salida</td><td>En el momento en que regresa el gafete</td></tr>
</tbody>
</table>
<h2>Cuando sale</h2>
<ol>
<li>Pide el gafete y compara el número con tu registro.</li>
<li>Anota la hora de salida.</li>
<li>Si el gafete no aparece, anótalo y avisa para que lo den de baja.</li>
</ol>
<h2>Antes de entregar el turno</h2>
<p>Cuenta los gafetes y revisa quién sigue adentro. En una evacuación, esa lista dice a quién hay que buscar.</p>
<h2>Cuida los datos</h2>
<p>El registro no se presta ni se fotografía. Tampoco lo dejes abierto para que lo lea el siguiente visitante.</p>
<blockquote><p>Si no anotas la salida, para el registro esa persona sigue adentro.</p></blockquote>`
        }
      ]
    },
    {
      title: "Vehículos y proveedores",
      lessons: [
        {
          title: "Vehículos: primero se detienen",
          minutes: 6,
          body: `
<p>Deja la pluma abajo hasta terminar. Se revisa con el vehículo detenido y de uno en uno.</p>
<img src="demo:plano-accesos.webp" alt="Plano de una entrada vista desde arriba: 1 caseta, 2 pluma, 3 acceso peatonal y 4 estacionamiento">
<h2>El orden en la pluma</h2>
<ol>
<li>Haz la seña de alto y espera a que frene por completo.</li>
<li>Acércate por el lado del conductor. No te pares enfrente ni detrás del vehículo.</li>
<li>Saluda, pide identificación y pregunta a dónde va.</li>
<li>Cuenta a las personas que vienen. Cada una se identifica.</li>
<li>Llama a quien los recibe y espera el sí.</li>
<li>Anota placas, conductor, empresa, número de personas y hora.</li>
<li>Sube la pluma y di dónde estacionarse.</li>
</ol>
<h2>De noche</h2>
<p>Pide que apague las luces altas y prenda la luz de adentro. Así ves quién viene sin quedar deslumbrado.</p>
<h2>Si la consigna pide revisar la cajuela</h2>
<p>El conductor la abre y mueve sus cosas. Tú solo miras. Revisa también al salir, porque lo que se llevan sin permiso sale por esa misma puerta.</p>
<blockquote><p>Nunca detengas un vehículo con tu cuerpo. Si alguien se brinca la pluma, hazte a un lado, anota las placas y avisa de inmediato.</p></blockquote>`
        },
        {
          title: "Proveedores, paquetes y herramienta",
          minutes: 5,
          body: `
<p>Pide la cita, el pedido o la orden de trabajo antes de abrir. Sin eso, el proveedor espera afuera hasta que alguien lo autorice.</p>
<h2>Según quién llega</h2>
<table>
<thead><tr><th>Quién llega</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Proveedor con cita</td><td>Compara su nombre y su empresa con la lista del día. Regístralo.</td></tr>
<tr><td>Proveedor sin cita</td><td>Pídele que espere y llama a quien lo recibe. Si dicen que no, no entra.</td></tr>
<tr><td>Técnico</td><td>Pide su orden de trabajo y confírmala con el área que lo llamó.</td></tr>
<tr><td>Paquetería</td><td>Pregunta para quién es y avísale a esa persona. No abras el paquete.</td></tr>
<tr><td>Comida a domicilio</td><td>Llama a quien la pidió para que salga por ella.</td></tr>
</tbody>
</table>
<h2>Herramienta y equipo</h2>
<p>Anota lo que meten: taladro, computadora, escalera. Al salir deben llevar lo mismo. Si llevan algo de la empresa, pide el pase de salida firmado por quien puede autorizarlo.</p>
<h2>Paquetes que nadie espera</h2>
<p>No los recibas. Si encuentras uno abandonado, no lo toques ni lo muevas. Aléjate y avisa.</p>
<blockquote><p>No aceptes dinero, comida ni regalos por dejar pasar a alguien. Quien te pide ese favor te deja a ti con el problema.</p></blockquote>`
        }
      ]
    },
    {
      title: "Casos difíciles",
      lessons: [
        {
          title: "Cómo decir que no sin pelear",
          minutes: 5,
          body: `
<p>Di qué falta y qué puede hacer la persona. Así tu "no" le da una salida y no suena a pleito.</p>
<h2>La respuesta en tres partes</h2>
<ol>
<li><strong>Muestra que entiendes.</strong> "Veo que trae prisa."</li>
<li><strong>Explica qué falta.</strong> "Todavía no tengo la autorización de almacén."</li>
<li><strong>Di qué sigue.</strong> "Les marco otra vez. ¿Gusta esperar aquí?"</li>
</ol>
<h2>Cambia la frase, no la regla</h2>
<table>
<thead><tr><th>Evita decir</th><th>Mejor di</th></tr></thead>
<tbody>
<tr><td>"No puede pasar."</td><td>"Me falta su autorización. Permítame llamar."</td></tr>
<tr><td>"¿Usted quién es?"</td><td>"¿Me ayuda con su nombre, por favor?"</td></tr>
<tr><td>"Yo no sé."</td><td>"Ahorita lo averiguo con el área."</td></tr>
<tr><td>"Así son las reglas."</td><td>"Se lo pedimos a todos, para cuidar a los que están adentro."</td></tr>
</tbody>
</table>
<h2>Si levanta la voz</h2>
<ul>
<li>Habla más bajo y más despacio que la persona.</li>
<li>Guarda tu distancia y deja la puerta cerrada.</li>
<li>No contestes insultos y no la toques.</li>
<li>Pide apoyo por radio y anota lo que pasó.</li>
</ul>
<blockquote><p>La prisa, el enojo o el puesto de la persona no cambian la consigna.</p></blockquote>`
        },
        {
          title: "Cuando algo no cuadra",
          minutes: 5,
          body: `
<p>Detén la entrada, avisa y anota. Es mejor hacer esperar dos minutos a alguien que dejar pasar a quien no debía.</p>
<table>
<thead><tr><th>Qué pasa</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Alguien entra pegado a otra persona</td><td>Pídele que regrese y haga su registro. Se pasa uno por uno.</td></tr>
<tr><td>Trae la credencial de otro</td><td>No le des el paso. Anota los dos nombres y avisa a tu jefe de turno.</td></tr>
<tr><td>Un empleado olvidó su credencial</td><td>Confirma con su jefe o con Recursos Humanos antes de registrarlo.</td></tr>
<tr><td>No quiere abrir su mochila</td><td>Si tu consigna pide revisión, no le des el paso. No lo toques. Avisa.</td></tr>
<tr><td>Llega la policía u otra autoridad</td><td>Pide nombre, identificación y motivo. Avisa al momento a tu jefe de turno y al responsable del lugar. No discutas.</td></tr>
<tr><td>Llega una ambulancia o los bomberos</td><td>Abre, despeja la entrada y guíalos.</td></tr>
</tbody>
</table>
<h2>Cómo se revisa una mochila</h2>
<p>La persona la abre y mueve sus cosas. Tú miras sin meter las manos. Nunca revises el cuerpo de nadie.</p>
<blockquote><p>En una emergencia, la ambulancia y los bomberos no hacen fila. Primero entran y después se anota.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de control de accesos",
        instructions:
          "Lee cada situación completa y contesta lo que harías en tu puesto. Te salen 10 preguntas. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 20,
        passingPercent: 80,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: 10,
        feedback: "TOPICS"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Vehículos y proveedores",
          points: 2,
          prompt: "Llega un proveedor sin cita y dice que ya lo conocen en la planta. ¿Qué haces primero?",
          options: [
            { label: "Le das el paso y luego avisas a quien lo recibe." },
            { label: "Le pides que espere y llamas a quien lo recibe.", correct: true },
            { label: "Le dices que regrese otro día, pero con una cita." },
            { label: "Lo registras y lo acompañas tú hasta el almacén." }
          ],
          explanation: "Que diga que lo conocen no es una autorización. Primero confirma con quien lo recibe y, mientras, el proveedor espera afuera."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Identificación",
          points: 2,
          prompt: "Una persona trae una credencial vigente, pero la foto no se parece a ella. ¿Qué haces?",
          options: [
            { label: "Le das el paso, porque la credencial está vigente." },
            { label: "Le quitas la credencial y la guardas en la caseta." },
            { label: "Pides otra identificación y avisas a tu jefe de turno.", correct: true },
            { label: "Le preguntas a otro trabajador si la conoce de vista." }
          ],
          explanation: "La vigencia no basta: la credencial también tiene que ser de esa persona. Pide otra identificación y avisa, sin quitarle nada."
        },
        {
          type: "TRUE_FALSE",
          topic: "Identificación",
          prompt: "Si una persona entra todos los días, la dejas pasar sin ver su credencial.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Se le pide siempre. Una persona conocida puede traer la credencial vencida o ya no trabajar ahí."
        },
        {
          type: "MULTIPLE_CHOICE",
          topic: "Identificación",
          prompt: "¿Qué revisas en una credencial antes de dar el paso? Marca todas las correctas.",
          options: [
            { label: "Que la foto sea de la persona que la trae", correct: true },
            { label: "Que la persona se sepa su número de memoria" },
            { label: "Que la fecha de vigencia no haya pasado", correct: true },
            { label: "Que no tenga tachaduras ni partes despegadas", correct: true }
          ],
          explanation: "Se revisan foto, nombre, vigencia, lugar y estado de la credencial. Saberse el número de memoria no prueba nada."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Identificación",
          image: "credencial.webp",
          prompt: "Imagina que hoy es 5 de julio de 2027 y te enseñan la credencial de la imagen. ¿Qué haces?",
          options: [
            { label: "Le das el paso, porque trae su foto y su nombre." },
            { label: "Le das el paso, porque venció hace muy poco." },
            { label: "No le das el paso, porque le falta el folio." },
            { label: "No le das el paso con ella, porque ya venció.", correct: true }
          ],
          explanation: "La vigencia dice 30 de junio de 2027, así que ya pasó. Llama a quien recibe a esa persona para que la autorice."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Registro",
          prompt: "Un visitante ya se va y dice que perdió su gafete. ¿Qué haces?",
          options: [
            { label: "Anotas su salida y el número del gafete, y avisas.", correct: true },
            { label: "No lo dejas salir hasta que aparezca su gafete." },
            { label: "Anotas su salida y esperas a que alguien lo encuentre." },
            { label: "Le cobras el gafete y guardas el dinero en la caseta." }
          ],
          explanation: "Un gafete perdido le puede servir a otra persona para entrar. Se anota y se avisa para darlo de baja, sin retener al visitante."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Registro",
          prompt: "Hay que evacuar. ¿Cómo sabes qué visitantes siguen adentro?",
          options: [
            { label: "Cuentas los autos que siguen en el estacionamiento." },
            { label: "Entras a buscarlos en las oficinas y en los baños." },
            { label: "Preguntas a los empleados si se acuerdan de alguno." },
            { label: "Revisas en tu registro quién no tiene hora de salida.", correct: true }
          ],
          explanation: "Por eso siempre se anota la salida. Si falta, los bomberos pueden buscar a alguien que ya se fue."
        },
        {
          type: "TRUE_FALSE",
          topic: "Registro",
          prompt: "En cuanto terminas de anotar los datos, le regresas su identificación al visitante.",
          options: [{ label: "Verdadero", correct: true }, { label: "Falso" }],
          explanation: "Si la regresas de inmediato no se pierde ni se la das a otra persona por error."
        },
        {
          type: "ORDERING",
          topic: "Vehículos y proveedores",
          prompt: "Llega un vehículo que no conoces. Ordena lo que haces, de lo primero a lo último.",
          options: [
            { label: "Dejas la pluma abajo y esperas a que frene" },
            { label: "Pides identificación y preguntas a dónde va" },
            { label: "Llamas a quien lo recibe para confirmar" },
            { label: "Anotas placas, conductor y hora" },
            { label: "Subes la pluma" }
          ],
          explanation: "Subir la pluma es lo último. Antes confirmas con quien lo recibe y anotas todo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Vehículos y proveedores",
          prompt: "Son las 11 de la noche. Llega un auto con las luces altas y no alcanzas a ver quién viene. ¿Qué le pides?",
          options: [
            { label: "Que pase despacio para que lo veas de cerca." },
            { label: "Que toque el claxon para que sepas que ya llegó." },
            { label: "Que apague las altas y prenda la luz de adentro.", correct: true },
            { label: "Que se baje rápido y camine hacia la caseta." }
          ],
          explanation: "Con la luz de adentro prendida ves cuántas personas vienen, y sin las altas ya no te deslumbra."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Vehículos y proveedores",
          prompt: "Un técnico entró con un taladro y una escalera. Al salir lleva también una computadora que no está anotada. ¿Qué haces?",
          options: [
            { label: "Le pides el pase de salida y confirmas con el área.", correct: true },
            { label: "Le quitas la computadora y la guardas en la caseta." },
            { label: "Lo dejas ir y lo anotas como novedad del turno." },
            { label: "Lo dejas ir si te dice de quién es la computadora." }
          ],
          explanation: "Lo que no entró con él necesita pase de salida. Si el área no lo confirma, la computadora no sale y tú avisas a tu jefe de turno."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Negar el acceso",
          points: 2,
          prompt: "Un visitante molesto dice que es amigo del gerente y que te va a correr. El gerente no contesta. ¿Qué haces?",
          options: [
            { label: "Lo dejas pasar para no meterte en un problema." },
            { label: "Le dices que el gerente no manda en la caseta." },
            { label: "Le cierras la puerta y ya no le contestas nada." },
            { label: "Le pides que espere y avisas a tu jefe de turno.", correct: true }
          ],
          explanation: "El enojo o los conocidos de la persona no son una autorización. Trátala bien, no abras y pide apoyo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Negar el acceso",
          prompt: "Nadie ha autorizado a una visita y ella ya se está molestando. ¿Qué le dices?",
          options: [
            { label: "\"No puede pasar. Así son las reglas de aquí.\"" },
            { label: "\"Me falta su autorización. Permítame llamar.\"", correct: true },
            { label: "\"Yo no sé nada. Arréglelo con la oficina.\"" },
            { label: "\"Pásele, pero si preguntan yo no lo vi entrar.\"" }
          ],
          explanation: "Dices qué falta y qué vas a hacer. Así la persona entiende que no es algo contra ella."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Negar el acceso",
          prompt: "Tu consigna pide revisar mochilas. Una persona no quiere abrir la suya. ¿Qué haces?",
          options: [
            { label: "La abres tú con cuidado, sin sacar nada." },
            { label: "No la tocas, no le das el paso y avisas.", correct: true },
            { label: "Le das el paso si te dice qué trae adentro." },
            { label: "La detienes ahí hasta que acepte abrirla." }
          ],
          explanation: "La persona abre su mochila y tú solo miras. Si no quiere, no la toques ni la detengas: no entra y avisas a tu jefe de turno."
        }
      ]
    }
  ]
};
