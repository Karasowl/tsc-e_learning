import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "extorsion-y-amenaza",
  title: "Extorsión telefónica y amenaza de bomba",
  kind: "COURSE",
  excerpt: "Reconoce el engaño, cuelga sin dar datos y sigue los pasos correctos ante una amenaza de bomba.",
  cover: "portada-extorsion.webp",
  settings: {
    description:
      "<p>El teléfono de la caseta también es una entrada. En este curso aprendes a reconocer una llamada de extorsión, a no soltar información del servicio y a actuar si alguien avisa que hay una bomba.</p><p>Son dos situaciones distintas y se atienden al revés: en una cuelgas y en la otra no.</p>",
    objectives: [
      "Reconocer los engaños más usados por teléfono",
      "Colgar, comprobar por tu cuenta y denunciar al 089",
      "Contestar llamadas sin dar información del servicio",
      "Sacar datos útiles de una amenaza de bomba",
      "Alejar a las personas de un objeto sospechoso sin tocarlo"
    ],
    minutes: 27,
    audience: "SELECTED",
    defaultDueDays: 15,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 2,
    requiresSession: false,
    surveyMode: "SOMETIMES"
  },
  modules: [
    {
      title: "Extorsión telefónica",
      lessons: [
        {
          title: "Cómo suena una extorsión",
          minutes: 5,
          body: `
<p>Desconfía de toda llamada que te asuste, te apure y te pida datos, dinero o que no cuelgues.</p>
<h2>Los engaños más usados</h2>
<table>
<thead><tr><th>Qué te dicen</th><th>Qué buscan</th></tr></thead>
<tbody>
<tr><td>"Tenemos a su hijo. No cuelgue ni le avise a nadie."</td><td>Que te asustes y no compruebes que tu hijo está bien.</td></tr>
<tr><td>"Somos los que mandamos aquí. Páseme al dueño."</td><td>Nombres, teléfonos y dinero.</td></tr>
<tr><td>"Soy el comandante. Vamos a un operativo. ¿Cuántos son en el turno?"</td><td>Saber cuántos guardias hay y cómo trabajan.</td></tr>
<tr><td>"Habla su jefe. Junte el dinero y llévelo a donde le voy a decir."</td><td>Que saques dinero y dejes tu puesto.</td></tr>
<tr><td>"Se ganó un premio. Solo faltan sus datos."</td><td>Tus datos o un depósito.</td></tr>
</tbody>
</table>
<h2>Señales de engaño</h2>
<ul>
<li>No te dejan colgar ni hablar con nadie.</li>
<li>Te preguntan lo que ellos deberían saber: "¿Con quién hablo? ¿Quién está a cargo?"</li>
<li>Te piden salir de tu puesto o encerrarte en otro lugar.</li>
<li>Quieren que pagues ya.</li>
</ul>
<p>Que sepan tu nombre no prueba nada. Lo pueden sacar de una red social o de una llamada anterior.</p>
<blockquote><p>La prisa es su herramienta. Si te apuran, detente.</p></blockquote>`
        },
        {
          title: "Cuelga, comprueba y denuncia",
          minutes: 5,
          body: `
<p>Cuelga. No es falta de educación: mientras más hablas, más información les das.</p>
<h2>Paso a paso</h2>
<ol>
<li>Respira. No contestes preguntas ni digas nombres.</li>
<li>Cuelga, aunque te amenacen.</li>
<li>Comprueba por tu cuenta. Llama tú a tu familiar o a tu jefe, al número que ya tenías.</li>
<li>No deposites, no transfieras y no entregues dinero.</li>
<li>Guarda el número, los mensajes y los audios. No borres nada.</li>
<li>Avisa a tu jefe de turno. Anota la hora y lo que te dijeron.</li>
<li>Denuncia al 089.</li>
</ol>
<table>
<thead><tr><th>Número</th><th>Cuándo lo usas</th></tr></thead>
<tbody>
<tr><td><strong>089</strong></td><td>Para denunciar una extorsión, aunque no hayas pagado. Contestan las 24 horas y no tienes que dar tu nombre.</td></tr>
<tr><td><strong>911</strong></td><td>Si hay peligro en ese momento: alguien llegó, te están siguiendo o viste un arma.</td></tr>
</tbody>
</table>
<h2>Si ya diste datos</h2>
<p>No te lo quedes por pena. A cualquiera lo pueden sorprender. Avisa a tu jefe de turno de inmediato, para cuidar a las personas que mencionaste.</p>
<blockquote><p>Nunca dejes tu puesto porque te lo pidió alguien por teléfono.</p></blockquote>`
        },
        {
          title: "Cuida lo que dices del servicio",
          minutes: 5,
          body: `
<p>Toma el recado y no des datos. Nunca digas por teléfono quién está, quién manda ni cuántos son en el turno.</p>
<h2>Así contestas</h2>
<table>
<thead><tr><th>Te preguntan</th><th>Contesta</th></tr></thead>
<tbody>
<tr><td>"¿Cómo se llama el dueño?"</td><td>"No doy esa información. ¿Me deja su nombre y su teléfono?"</td></tr>
<tr><td>"¿A qué hora sale el gerente?"</td><td>"No tengo ese dato. Con gusto le paso su recado."</td></tr>
<tr><td>"¿Cuántos guardias hay?"</td><td>"Eso no se lo puedo decir. ¿De parte de quién?"</td></tr>
<tr><td>"Páseme el celular del licenciado."</td><td>"Déjeme el suyo y yo le aviso."</td></tr>
</tbody>
</table>
<h2>También hablan tus redes y tu caseta</h2>
<ul>
<li>No publiques fotos de tu puesto, de la entrada ni del uniforme con el nombre del cliente.</li>
<li>No escribas en grupos a qué hora entras o sales.</li>
<li>No dejes a la vista la lista de teléfonos ni los nombres del personal.</li>
</ul>
<h2>Si dejan un papel con amenazas</h2>
<p>No llames al número que trae y no pagues. Guárdalo sin doblarlo ni rayarlo, anota la hora y quién lo dejó, y avisa a tu jefe de turno.</p>
<blockquote><p>Un recado se toma. Un dato no se da.</p></blockquote>`
        }
      ]
    },
    {
      title: "Amenaza de bomba",
      lessons: [
        {
          title: "Si llaman para avisar de una bomba",
          minutes: 6,
          body: `
<p>Aquí no cuelgues. Mantén a la persona hablando y escribe sus palabras exactas.</p>
<h2>Mientras hablas</h2>
<ol>
<li>Haz señas a un compañero para que escuche y avise.</li>
<li>Anota la hora y el número que salga en la pantalla.</li>
<li>Escribe lo que dice, palabra por palabra.</li>
<li>Pregunta con calma. No la regañes ni la retes.</li>
<li>Si la otra persona cuelga, tú no cuelgues. Anota la hora y llama al 911 desde otro teléfono.</li>
<li>Avisa a tu jefe de turno y al responsable del lugar.</li>
</ol>
<h2>Qué preguntas y en qué te fijas</h2>
<table>
<thead><tr><th>Pregunta</th><th>Fíjate y anota</th></tr></thead>
<tbody>
<tr><td>¿Dónde está?</td><td>Si es hombre o mujer, y qué edad parece</td></tr>
<tr><td>¿A qué hora va a explotar?</td><td>Si está tranquilo, enojado o leyendo</td></tr>
<tr><td>¿Cómo es por fuera?</td><td>Si se oye calle, música, máquinas o voces</td></tr>
<tr><td>¿Por qué la puso?</td><td>Si parece conocer el lugar</td></tr>
</tbody>
</table>
<h2>Si llega por escrito</h2>
<p>Un papel se toca lo menos posible. Un mensaje o un correo no se borra ni se cierra: tómale captura a la pantalla y avisa.</p>
<blockquote><p>En una extorsión cuelgas. En una amenaza de bomba, no.</p></blockquote>`
        },
        {
          title: "Objeto sospechoso y evacuación",
          minutes: 6,
          body: `
<p>No lo toques, no lo muevas y aléjate. No uses el radio ni el celular junto al objeto. Primero te alejas y después avisas.</p>
<h2>Cuándo es sospechoso</h2>
<ul>
<li>Está escondido a propósito.</li>
<li>Se le ven cables o piezas que nadie sabe explicar.</li>
<li>No va con el lugar y nadie sabe de quién es.</li>
<li>Apareció cuando hubo una amenaza.</li>
</ul>
<p>Una mochila olvidada no siempre es peligrosa. Pregunta a tu alrededor de quién es, sin tocarla. Si nadie sabe, trátala como sospechosa.</p>
<h2>Qué le toca a cada quien</h2>
<table>
<thead><tr><th>Quién</th><th>Qué hace</th></tr></thead>
<tbody>
<tr><td>Tú</td><td>Alejas a la gente, cierras el paso y avisas al 911 y a tu jefe de turno</td></tr>
<tr><td>El responsable del lugar</td><td>Decide con la autoridad si se evacúa. Si hay un objeto sospechoso, se evacúa de inmediato</td></tr>
<tr><td>Los especialistas</td><td>Revisan el objeto. Nadie más lo toca</td></tr>
</tbody>
</table>
<h2>Si se evacúa</h2>
<ol>
<li>Guía a las personas por una ruta que no pase junto al objeto.</li>
<li>Cuéntalas en el punto de reunión.</li>
<li>No dejes regresar a nadie hasta que la autoridad lo indique.</li>
</ol>
<blockquote><p>Toda amenaza se toma en serio hasta que la autoridad diga lo contrario.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de extorsión y amenaza de bomba",
        instructions:
          "Fíjate bien si la pregunta habla de una extorsión o de una amenaza de bomba, porque no se atienden igual. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 20,
        passingPercent: 80,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "TOPICS"
      },
      questions: [
        {
          type: "SINGLE_CHOICE",
          topic: "Reconocer el engaño",
          prompt: "Te llaman a la caseta: \"Soy el comandante. Vamos a un operativo. ¿Cuántos guardias son?\" ¿Qué es lo más probable?",
          options: [
            { label: "Que la policía necesite tu apoyo." },
            { label: "Que tu jefe te esté poniendo a prueba." },
            { label: "Que sea un aviso oficial del municipio." },
            { label: "Que quieran sacarte información.", correct: true }
          ],
          explanation: "Decir que son policías es un engaño común. Quieren saber cuántos guardias hay. No contestes, cuelga y avisa a tu jefe de turno."
        },
        {
          type: "TRUE_FALSE",
          topic: "Reconocer el engaño",
          prompt: "Si quien llama sabe tu nombre completo, entonces dice la verdad.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Tu nombre lo pueden sacar de una red social o de una llamada anterior. No prueba nada."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Reconocer el engaño",
          prompt: "Llaman a la caseta: \"Habla su jefe. Junte el dinero de la caja y tráigamelo a esta dirección.\" ¿Qué haces?",
          options: [
            { label: "Cuelgas y le marcas a tu jefe a su número de siempre.", correct: true },
            { label: "Juntas el dinero y pides que te manden un recibo." },
            { label: "Le pides que repita la dirección y la anotas bien." },
            { label: "Mandas a un compañero, para no dejar tú solo el puesto." }
          ],
          explanation: "Hacerse pasar por el jefe es un engaño conocido. Comprueba siempre por tu cuenta, al número que ya tenías."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué hacer en la llamada",
          points: 2,
          prompt: "Te dicen por teléfono que tienen a tu hija y que no cuelgues. ¿Qué haces?",
          options: [
            { label: "Sigues en la línea y obedeces, para que no le pase nada." },
            { label: "Cuelgas y llamas tú a tu hija o a quien está con ella.", correct: true },
            { label: "Depositas poco dinero, para ganar algo de tiempo." },
            { label: "Sales a buscarla y dejas encargada la caseta." }
          ],
          explanation: "No te dejan colgar para que no compruebes. En cuanto cuelgas y llamas tú, el engaño se cae."
        },
        {
          type: "SHORT_TEXT",
          topic: "Qué hacer en la llamada",
          prompt: "¿A qué número se denuncia una extorsión, a cualquier hora y sin dar tu nombre? Escríbelo con números.",
          options: [
            { label: "089" },
            { label: "0 8 9" },
            { label: "0-8-9" },
            { label: "al 089" },
            { label: "el 089" },
            { label: "cero ochenta y nueve" },
            { label: "cero ocho nueve" }
          ],
          explanation: "Es el 089, las 24 horas. También sirve si no pagaste. El 911 es para cuando hay peligro en ese momento."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Qué hacer en la llamada",
          prompt: "Te quisieron extorsionar. Ya colgaste y comprobaste que tu familia está bien. ¿Qué sigue?",
          options: [
            { label: "Les marcas para decirles que no te engañaron." },
            { label: "Avisas a tu jefe de turno y haces la denuncia.", correct: true },
            { label: "Borras el número, para que ya no te molesten." },
            { label: "No le cuentas a nadie, para no asustar a los demás." }
          ],
          explanation: "El número y la hora sirven para la denuncia. Tu aviso cuida a tus compañeros, porque pueden llamarles a ellos."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Cuidar la información",
          prompt: "Llaman y preguntan a qué hora sale el gerente. ¿Qué contestas?",
          options: [
            { label: "\"Sale a las seis. Le conviene llamar antes.\"" },
            { label: "\"Hoy no vino, pero mañana sí lo encuentra.\"" },
            { label: "\"No tengo ese dato. ¿Gusta dejar un recado?\"", correct: true },
            { label: "\"No sé, pero aquí tengo su celular. Anote.\"" }
          ],
          explanation: "Horarios, ausencias y teléfonos le sirven a quien planea algo. Toma el recado y no des datos."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Cuidar la información",
          prompt: "Un compañero subió a sus redes una foto en la caseta, donde se ve el nombre del cliente. ¿Qué le dices?",
          options: [
            { label: "Que está bien, si no puso a qué hora trabaja." },
            { label: "Que mejor la mande solo al grupo del turno." },
            { label: "Que la borre, porque enseña datos del servicio.", correct: true },
            { label: "Que le ponga un comentario para que no la usen." }
          ],
          explanation: "Con una foto, un nombre y un horario se arma una extorsión creíble. Lo del servicio no se publica."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Cuidar la información",
          prompt: "Dejan en la caseta un papel con amenazas y un número de teléfono. ¿Qué haces?",
          options: [
            { label: "Lo guardas, anotas la hora y avisas a tu jefe.", correct: true },
            { label: "Llamas al número para saber quién es y qué quiere." },
            { label: "Lo rompes y lo tiras, para que nadie se asuste." },
            { label: "Lo dejas en la mesa para que lo vea el otro turno." }
          ],
          explanation: "El papel sirve para la denuncia. Si llamas, saben que lo leíste y empiezan a presionarte a ti."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Amenaza de bomba",
          points: 2,
          prompt: "Llaman y dicen que hay una bomba en la planta. ¿Qué haces con la llamada?",
          options: [
            { label: "Cuelgas de inmediato, igual que en una extorsión." },
            { label: "La pasas a otra área y empiezas a buscar tú solo." },
            { label: "Dejas el teléfono descolgado y sales corriendo." },
            { label: "Sigues hablando y anotas cada palabra que dicen.", correct: true }
          ],
          explanation: "En esta llamada no se cuelga. Cada palabra ayuda a saber dónde está el objeto y quién lo puso."
        },
        {
          type: "MULTIPLE_CHOICE",
          topic: "Amenaza de bomba",
          prompt: "¿Qué le preguntas a quien llama para avisar de una bomba? Marca todas las correctas.",
          options: [
            { label: "¿Dónde está?", correct: true },
            { label: "¿Cuánto dinero quiere?" },
            { label: "¿A qué hora va a explotar?", correct: true },
            { label: "¿Cómo es por fuera?", correct: true }
          ],
          explanation: "Las preguntas sirven para encontrar el objeto y sacar a la gente a tiempo. No ofrezcas dinero ni discutas."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Amenaza de bomba",
          points: 2,
          prompt: "Después de una amenaza, ves junto a la puerta una mochila que no es de nadie. ¿Qué haces?",
          options: [
            { label: "La abres con cuidado, para ver qué trae adentro." },
            { label: "La llevas al patio, lejos de donde hay gente." },
            { label: "Te alejas sin tocarla y avisas desde lejos.", correct: true },
            { label: "Avisas por radio, parado junto a la mochila." }
          ],
          explanation: "No se toca, no se mueve y no se usa radio ni celular cerca. Aleja a la gente y llama al 911 desde lejos."
        },
        {
          type: "TRUE_FALSE",
          topic: "Amenaza de bomba",
          prompt: "Ya pasó una hora y todo sigue tranquilo. Tú puedes decirle a la gente que regrese.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "El regreso lo indica la autoridad, no el reloj. Mientras tanto, nadie entra."
        }
      ]
    }
  ]
};
