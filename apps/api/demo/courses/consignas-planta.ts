import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "consignas-planta",
  title: "Consignas de Planta Nevado",
  kind: "SITE_ORDERS",
  excerpt: "Puertas, horarios, quién autoriza, a quién avisas y qué está prohibido en Planta Nevado.",
  serviceLine: "Seguridad intramuros",
  cover: "portada-consignas.webp",
  settings: {
    description:
      "<p>Estas consignas valen solo en Planta Nevado. Léelas completas antes de tu primer turno y vuelve a leerlas cuando te avisen de un cambio.</p>",
    objectives: [
      "Saber qué puerta usa cada quien y en qué horario",
      "Pedir la autorización correcta para cada persona que llega",
      "Avisar a la extensión que toca, en el orden que toca",
      "Decir que no a lo que está prohibido o no te corresponde"
    ],
    minutes: 18,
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
      title: "Puertas y autorizaciones",
      lessons: [
        {
          title: "Puertas y horarios",
          minutes: 4,
          body: `
<p>Abre y cierra cada puerta a su hora. Fuera de horario, solo el jefe de turno puede autorizar que se abra.</p>
<table>
<thead><tr><th>Puerta</th><th>Quién la usa</th><th>Horario</th></tr></thead>
<tbody>
<tr><td><strong>Puerta 1</strong></td><td>Personal a pie</td><td>Todos los días, las 24 horas</td></tr>
<tr><td><strong>Puerta 1</strong></td><td>Visitantes</td><td>Lunes a viernes, de 08:00 a 17:00</td></tr>
<tr><td><strong>Puerta 2</strong></td><td>Autos del personal con tarjetón</td><td>Todos los días, de 05:30 a 22:30</td></tr>
<tr><td><strong>Puerta 3</strong></td><td>Camiones y proveedores</td><td>Lunes a viernes, de 07:00 a 18:00. Sábado, de 07:00 a 13:00</td></tr>
</tbody>
</table>
<p>Los visitantes dejan su auto en el estacionamiento de visitantes, afuera, y entran a pie.</p>
<h2>Cambio de turno de la planta</h2>
<p>Es a las 06:00, 14:00 y 22:00. En esos ratos la Puerta 1 se llena. Pide a los visitantes que esperen en Recepción hasta que pase la fila.</p>
<h2>Al abrir y al cerrar</h2>
<ol>
<li>Revisa la chapa, la pluma y las luces.</li>
<li>Anota la hora en la bitácora.</li>
<li>Al cerrar, pon el candado y jálalo para comprobar.</li>
<li>Entrega la llave al jefe de turno.</li>
</ol>
<blockquote><p>La salida de emergencia que está junto a la Puerta 1 nunca lleva candado.</p></blockquote>`
        },
        {
          title: "Quién entra y quién lo autoriza",
          minutes: 5,
          body: `
<p>Da el paso solo a quien trae lo que pide esta tabla. Si falta algo, la persona espera afuera.</p>
<table>
<thead><tr><th>Quién llega</th><th>Qué debe traer</th><th>Quién autoriza</th></tr></thead>
<tbody>
<tr><td>Trabajador</td><td>Credencial vigente y a la vista</td><td>Con la credencial basta</td></tr>
<tr><td>Trabajador sin credencial</td><td>Identificación</td><td>Recursos Humanos, 103</td></tr>
<tr><td>Visitante</td><td>Cita, identificación y gafete</td><td>La persona que visita</td></tr>
<tr><td>Proveedor</td><td>Cita u orden de compra</td><td>Almacén, 104</td></tr>
<tr><td>Contratista</td><td>Permiso de trabajo del día, casco, chaleco y botas</td><td>Mantenimiento, 105</td></tr>
</tbody>
</table>
<p>Los números son extensiones. Marca desde el teléfono de la caseta.</p>
<h2>Si quien autoriza no contesta</h2>
<ol>
<li>Vuelve a llamar a los cinco minutos.</li>
<li>Avisa al jefe de turno, extensión 101.</li>
<li>Dile a la persona qué está pasando y cuánto va a esperar.</li>
</ol>
<h2>A la salida</h2>
<p>Pide ver bolsas y mochilas a todos por igual. La persona la abre y tú solo miras. La herramienta y el material de la planta salen con un pase de salida firmado por Almacén.</p>
<blockquote><p>Un permiso de ayer no sirve hoy. Revisa siempre la fecha.</p></blockquote>`
        }
      ]
    },
    {
      title: "Avisos y límites del puesto",
      lessons: [
        {
          title: "A quién avisas y qué haces en una emergencia",
          minutes: 5,
          body: `
<p>Avisa siempre al jefe de turno, por radio o a la extensión 101. Si una persona está en peligro, primero llama al 911.</p>
<table>
<thead><tr><th>Qué pasa</th><th>A quién avisas</th></tr></thead>
<tbody>
<tr><td>Fuego, olor a gas, arma o lesionado grave</td><td>911 y después jefe de turno, 101</td></tr>
<tr><td>Golpe leve o malestar</td><td>Servicio médico, 107</td></tr>
<tr><td>Fuga de agua o falla de luz</td><td>Mantenimiento, 105</td></tr>
<tr><td>Falta material o algo está dañado</td><td>Jefe de turno, 101</td></tr>
<tr><td>Lámpara fundida o chapa floja</td><td>Se anota en la bitácora antes del relevo</td></tr>
</tbody>
</table>
<h2>Qué le dices al 911</h2>
<p>"Hablo de Planta Nevado, en el Parque Industrial Las Lomas, nave 12. Las ambulancias y los bomberos entran por la Puerta 3."</p>
<h2>Si suena la alarma</h2>
<ol>
<li>Abre las tres puertas y déjalas abiertas.</li>
<li>Detén afuera a quien quiera entrar.</li>
<li>Lleva el registro de visitantes al punto de reunión.</li>
<li>Manda a alguien a la Puerta 3 para guiar a los bomberos.</li>
</ol>
<blockquote><p>El punto de reunión es el estacionamiento de visitantes. Nadie regresa hasta que lo indiquen los bomberos o Protección Civil.</p></blockquote>`
        },
        {
          title: "Lo prohibido y lo que no te toca",
          minutes: 4,
          body: `
<p>Di que no con respeto y avisa al jefe de turno. Estas reglas valen también para los jefes de la planta.</p>
<h2>Prohibido para todos</h2>
<ul>
<li>Pasar a producción sin casco, lentes y botas de seguridad.</li>
<li>Tomar fotos o video sin permiso de Gerencia, extensión 106.</li>
<li>Fumar fuera del área marcada.</li>
<li>Entrar con alcohol, drogas o armas.</li>
<li>Sacar material sin pase de salida.</li>
</ul>
<h2>Lo que no te toca</h2>
<table>
<thead><tr><th>Te piden</th><th>Contesta</th></tr></thead>
<tbody>
<tr><td>Mover un auto o un montacargas</td><td>"No lo puedo mover. Le llamo a quien sí puede."</td></tr>
<tr><td>Guardar dinero, llaves o paquetes</td><td>"No los puedo recibir. Recepción le ayuda en la 102."</td></tr>
<tr><td>Ayudar a descargar</td><td>"No puedo dejar la puerta. Aviso a Almacén."</td></tr>
<tr><td>Dejar pasar a alguien "por esta vez"</td><td>"Necesito la autorización. Ahorita la pido."</td></tr>
</tbody>
</table>
<h2>En tu puesto</h2>
<ul>
<li>El celular personal va guardado.</li>
<li>Para comer o ir al baño, pide relevo. La puerta no se queda sola.</li>
</ul>
<blockquote><p>Solo el jefe de turno te puede cambiar una consigna, y el cambio queda escrito en la bitácora.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de consignas de Planta Nevado",
        instructions:
          "Son las reglas de este servicio. Se aprueba con 90, porque aquí casi no hay margen de error. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 12,
        passingPercent: 90,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "ERRORS"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Puertas y horarios",
          prompt: "Es sábado, son las 14:00 y llega un camión a la Puerta 3 de Planta Nevado. ¿Qué haces?",
          options: [
            { label: "Le abres, porque el sábado hay poco movimiento." },
            { label: "Lo mandas por la Puerta 2, que a esa hora sigue abierta." },
            { label: "No le abres y llamas al jefe de turno para que decida.", correct: true },
            { label: "Le abres si trae completa su orden de compra." }
          ],
          explanation: "Los sábados la Puerta 3 cierra a las 13:00. Fuera de horario, solo autoriza el jefe de turno, en la extensión 101."
        },
        {
          type: "TRUE_FALSE",
          topic: "Puertas y horarios",
          prompt: "Un visitante que llega en su auto puede entrar con él por la Puerta 2.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "La Puerta 2 es para autos del personal con tarjetón. El visitante deja su auto afuera y entra a pie por la Puerta 1."
        },
        {
          type: "TRUE_FALSE",
          topic: "Puertas y horarios",
          prompt: "De noche se le pone candado a la salida de emergencia que está junto a la Puerta 1.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Nunca lleva candado. En el turno de la noche también hay gente trabajando adentro."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Quién entra",
          points: 2,
          prompt: "Llega un contratista con casco, chaleco y botas. Su permiso de trabajo tiene fecha de ayer. ¿Qué haces?",
          options: [
            { label: "Lo dejas pasar, porque trae completo su equipo." },
            { label: "Le corriges la fecha al permiso y lo dejas pasar." },
            { label: "Lo dejas pasar si promete traerte el permiso después." },
            { label: "Le pides que espere afuera y llamas a Mantenimiento.", correct: true }
          ],
          explanation: "El permiso vale solo por su día. Lo renueva Mantenimiento, en la extensión 105."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Quién entra",
          prompt: "A un trabajador de la planta se le olvidó su credencial. ¿Qué haces?",
          options: [
            { label: "Lo dejas pasar si un compañero dice que lo conoce." },
            { label: "Le pides identificación y llamas a Recursos Humanos.", correct: true },
            { label: "Le prestas un gafete de visitante por ese día." },
            { label: "Lo mandas a su casa, porque así no puede entrar." }
          ],
          explanation: "Recursos Humanos, extensión 103, confirma que sigue trabajando ahí y autoriza la entrada."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Avisos y límites",
          points: 2,
          prompt: "Suena la alarma de incendio y un proveedor te pide entrar rápido a dejar una caja. ¿Qué haces?",
          options: [
            { label: "Lo detienes afuera y dejas las puertas abiertas.", correct: true },
            { label: "Lo dejas entrar, si sale en menos de cinco minutos." },
            { label: "Cierras las tres puertas para que nadie se mueva." },
            { label: "Le recibes la caja tú y se la llevas a Almacén." }
          ],
          explanation: "Con la alarma sonando se sale, no se entra. Las puertas abiertas son para la gente y para los bomberos."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Avisos y límites",
          prompt: "Un jefe de la planta te da sus llaves para que muevas su camioneta. ¿Qué haces?",
          options: [
            { label: "La mueves, porque te lo está pidiendo un jefe." },
            { label: "La mueves solo si te lo pide por escrito." },
            { label: "Le dices que no puedes y buscas quien lo resuelva.", correct: true },
            { label: "Le das las llaves a un chofer que vaya pasando." }
          ],
          explanation: "Mover autos no te toca, ni dejar sola la puerta. Avisa al jefe de turno para que lo resuelva."
        },
        {
          type: "FILL_IN_THE_BLANK",
          topic: "Avisos y límites",
          prompt: "Completa con un número. En Planta Nevado, el jefe de turno contesta en la extensión ___.",
          options: [{ label: "101" }, { label: "1 0 1" }, { label: "ciento uno" }, { label: "uno cero uno" }],
          explanation: "Es la 101. Apréndetela de memoria, porque es la que más vas a usar."
        }
      ]
    }
  ]
};
