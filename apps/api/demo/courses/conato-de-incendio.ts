import type { DemoCourse } from "../types.js";

export const course: DemoCourse = {
  key: "conato-de-incendio",
  title: "Conato de incendio",
  kind: "COURSE",
  excerpt: "Reconoce qué se quema, usa bien el extintor y decide a tiempo cuándo tienes que salir.",
  cover: "portada-incendio.webp",
  settings: {
    description:
      "<p>Los primeros minutos deciden si un fuego chico se apaga o se vuelve un incendio. Aquí aprendes a dar la alarma, escoger el extintor, usarlo y ayudar a que todos salgan.</p><p>Este curso lleva una práctica en sitio con extintor. El examen se abre cuando tu instructor registra que ya la tomaste.</p>",
    objectives: [
      "Dar la alarma antes de intentar apagar el fuego",
      "Reconocer la clase de fuego y el extintor que le toca",
      "Revisar un extintor y usarlo en cuatro movimientos",
      "Decidir cuándo dejar de intentarlo y salir",
      "Cumplir tu función en la puerta durante una evacuación"
    ],
    minutes: 34,
    audience: "SELECTED",
    defaultDueDays: 30,
    certificateEnabled: true,
    certificateValidityMonths: 12,
    certificateHours: 4,
    requiresSession: true,
    surveyMode: "ALWAYS"
  },
  modules: [
    {
      title: "Reconocer el fuego",
      lessons: [
        {
          title: "Primero avisa, después decide",
          minutes: 5,
          body: `
<p>Da la voz de alarma antes de tocar el extintor. Si el fuego crece y nadie sabe, te quedas solo con él.</p>
<h2>En este orden</h2>
<ol>
<li>Grita "¡Fuego!" y avisa por radio el lugar exacto.</li>
<li>Activa la alarma, si hay una cerca.</li>
<li>Pide que llamen al 911. Si estás solo, llama tú.</li>
<li>Aleja a las personas.</li>
<li>Decide si lo puedes apagar o si tienes que salir.</li>
</ol>
<h2>Cómo decidir</h2>
<table>
<thead><tr><th>Revisa</th><th>Puedes intentarlo</th><th>Sal de ahí</th></tr></thead>
<tbody>
<tr><td><strong>Tamaño</strong></td><td>Apenas empieza, como en un bote de basura</td><td>Ya creció o sube por la pared</td></tr>
<tr><td><strong>Salida</strong></td><td>Está libre y a tu espalda</td><td>El fuego quedó entre tú y la puerta</td></tr>
<tr><td><strong>Humo</strong></td><td>Ves bien y respiras bien</td><td>Toses o te arden los ojos</td></tr>
<tr><td><strong>Extintor</strong></td><td>Está cargado y sirve para lo que se quema</td><td>No hay, o no sabes qué se quema</td></tr>
</tbody>
</table>
<p>Se tienen que cumplir las cuatro. Con una sola que falle, sal.</p>
<blockquote><p>Un conato es un fuego que apenas empieza y se puede apagar con un extintor. Si no puedes con uno, sal.</p></blockquote>`
        },
        {
          title: "Qué se quema y con qué se apaga",
          minutes: 7,
          body: `
<p>Mira qué se está quemando antes de escoger el extintor. Con el equivocado, el fuego puede crecer.</p>
<img src="demo:clases-fuego.webp" alt="Las cinco clases de fuego, A, B, C, D y K, con un ejemplo de cada una">
<table>
<thead><tr><th>Clase</th><th>Qué se quema</th><th>Con qué se apaga</th></tr></thead>
<tbody>
<tr><td><strong>A</strong></td><td>Madera, papel, cartón, tela</td><td>Agua, espuma o polvo ABC</td></tr>
<tr><td><strong>B</strong></td><td>Gasolina, pintura, solventes</td><td>Polvo ABC, polvo BC, espuma o CO2</td></tr>
<tr><td><strong>C</strong></td><td>Equipo eléctrico conectado</td><td>Polvo ABC, polvo BC o CO2</td></tr>
<tr><td><strong>D</strong></td><td>Metales como el magnesio</td><td>Un producto especial. No lo intentes tú</td></tr>
<tr><td><strong>K</strong></td><td>Aceite y grasa de cocina</td><td>Extintor clase K</td></tr>
</tbody>
</table>
<p>El de polvo ABC sirve para las tres primeras. Busca esas letras en la etiqueta del extintor de tu puesto.</p>
<h2>Dos casos especiales</h2>
<ul>
<li><strong>Eléctrico.</strong> Corta la corriente solo si puedes hacerlo sin acercarte al fuego.</li>
<li><strong>Un sartén.</strong> Si el fuego está dentro del sartén, ponle la tapa y apaga la estufa si puedes alcanzarla sin quemarte.</li>
</ul>
<blockquote><p>Nunca eches agua si hay electricidad, gasolina o aceite.</p></blockquote>`
        }
      ]
    },
    {
      title: "Usar el extintor",
      lessons: [
        {
          title: "Revisa el extintor antes de necesitarlo",
          minutes: 5,
          body: `
<p>Revísalo en tu primer rondín. Un extintor vacío, o tapado con cajas, no te va a servir cuando lo busques.</p>
<img src="demo:extintor-partes.webp" alt="Extintor con cinco partes numeradas: 1 seguro, 2 manija, 3 manómetro, 4 manguera y 5 etiqueta de recarga">
<table>
<thead><tr><th>Parte</th><th>Qué revisas</th></tr></thead>
<tbody>
<tr><td><strong>1. Seguro</strong></td><td>Está puesto y su sello no está roto.</td></tr>
<tr><td><strong>2. Manija</strong></td><td>No está doblada ni floja.</td></tr>
<tr><td><strong>3. Manómetro</strong></td><td>Es el reloj que marca la presión. La aguja debe estar al centro, en la zona verde.</td></tr>
<tr><td><strong>4. Manguera</strong></td><td>No tiene grietas ni nada que la tape.</td></tr>
<tr><td><strong>5. Etiqueta de recarga</strong></td><td>La fecha no está vencida.</td></tr>
</tbody>
</table>
<p>Los de CO2 no traen manómetro. A esos revísales el seguro, los golpes y la etiqueta.</p>
<h2>Revisa también el lugar</h2>
<ul>
<li>Se ve desde lejos y tiene su letrero.</li>
<li>No hay cajas, tarimas ni muebles enfrente.</li>
<li>No tiene golpes ni óxido.</li>
</ul>
<h2>Si algo está mal</h2>
<p>Anota el número del extintor y dónde está. Avisa al responsable para que lo cambien. No lo pruebes tú: después de usarse, aunque sea un poco, se tiene que recargar.</p>
<blockquote><p>Un extintor con la aguja fuera de lo verde se reporta hoy, no el lunes.</p></blockquote>`
        },
        {
          title: "Jalar, apuntar, apretar y barrer",
          minutes: 6,
          body: `
<p>Ponte a 2 o 3 metros del fuego, con la salida a tu espalda. Al aire libre, que el viento también te pegue en la espalda.</p>
<img src="demo:extintor-pasos.webp" alt="Cuatro dibujos en orden: jalar el seguro, apuntar a la base del fuego, apretar la manija y barrer de lado a lado">
<h2>Los cuatro movimientos</h2>
<ol>
<li><strong>Jala</strong> el seguro, con el extintor derecho.</li>
<li><strong>Apunta</strong> a la base del fuego, no a la punta de las llamas.</li>
<li><strong>Aprieta</strong> la manija.</li>
<li><strong>Barre</strong> de lado a lado, hasta cubrir toda la base.</li>
</ol>
<p>Tienes poco tiempo: un extintor portátil de polvo se vacía en menos de medio minuto. Por eso primero se apunta y luego se aprieta.</p>
<h2>Cuando se vacía</h2>
<table>
<thead><tr><th>Qué pasó</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Se apagó</td><td>Hazte para atrás sin dejar de verlo, porque se puede volver a prender. Avisa y espera a que lo revisen.</td></tr>
<tr><td>Sigue prendido</td><td>Sal sin darle la espalda, cierra la puerta sin llave y ya no regreses.</td></tr>
</tbody>
</table>
<p>Deja acostado en el piso el extintor que ya usaste. Así todos saben que está vacío.</p>
<blockquote><p>Un extintor, un intento. Si no se apagó, sal.</p></blockquote>`
        }
      ]
    },
    {
      title: "Alarma y evacuación",
      lessons: [
        {
          title: "Salir sin correr",
          minutes: 5,
          body: `
<p>Sal en cuanto suene la alarma. No esperes a ver el fuego y no regreses por tus cosas.</p>
<h2>Al ir saliendo</h2>
<ol>
<li>Repite en voz alta: "No corro, no grito, no empujo".</li>
<li>Usa las escaleras, nunca el elevador.</li>
<li>Toca cada puerta cerrada con la parte de atrás de la mano. Si está caliente, no la abras y busca otra salida.</li>
<li>Cierra las puertas al pasar, sin llave. Así el fuego avanza más lento.</li>
<li>Ve al punto de reunión y quédate ahí hasta que te cuenten.</li>
</ol>
<h2>Si se complica</h2>
<table>
<thead><tr><th>Qué pasa</th><th>Qué haces</th></tr></thead>
<tbody>
<tr><td>Hay mucho humo</td><td>Avanza agachado o a gatas, con un trapo húmedo en la nariz y la boca.</td></tr>
<tr><td>Se te prende la ropa</td><td>No corras. Tírate al piso, cúbrete la cara y rueda.</td></tr>
<tr><td>No puedes salir</td><td>Enciérrate en un cuarto sin fuego, tapa la rendija de la puerta con un trapo húmedo y avisa dónde estás.</td></tr>
<tr><td>Huele a gas</td><td>No prendas ni apagues luces. Abre puertas y ventanas al salir y pide ayuda desde afuera.</td></tr>
</tbody>
</table>
<blockquote><p>Nadie regresa hasta que lo indiquen los bomberos o Protección Civil.</p></blockquote>`
        },
        {
          title: "Tu función en la puerta",
          minutes: 6,
          body: `
<p>Abre las salidas, deja salir y no dejes entrar. Esa es tu función hasta que lleguen los bomberos.</p>
<h2>Qué haces</h2>
<ol>
<li>Abre puertas y plumas, y déjalas abiertas.</li>
<li>Quita lo que estorbe: conos, cajas o un auto mal estacionado.</li>
<li>Señala el camino: "Por aquí, caminando, al punto de reunión".</li>
<li>Lleva contigo el registro de visitantes.</li>
<li>Espera a los bomberos en la entrada y guíalos.</li>
</ol>
<h2>Qué les dices a los bomberos</h2>
<table>
<thead><tr><th>Dato</th><th>Ejemplo</th></tr></thead>
<tbody>
<tr><td>Dónde está el fuego</td><td>"En el almacén, al fondo, planta baja."</td></tr>
<tr><td>Qué se quema</td><td>"Cartón. Al lado hay tambos de solvente."</td></tr>
<tr><td>Si falta alguien</td><td>"Faltan dos personas de mantenimiento."</td></tr>
<tr><td>Qué ya se cortó</td><td>"La luz ya está cortada. El gas todavía no."</td></tr>
</tbody>
</table>
<h2>En el punto de reunión</h2>
<p>Ayuda a contar a las personas con tu registro. Si falta alguien, díselo a los bomberos. No entres tú a buscarlo.</p>
<blockquote><p>Nadie vuelve a entrar por un celular, una bolsa o una computadora. Tampoco los jefes.</p></blockquote>`
        }
      ]
    }
  ],
  quizzes: [
    {
      quiz: {
        title: "Examen de conato de incendio",
        instructions:
          "Imagina que la situación pasa en tu servicio. Contesta lo que harías para cuidar primero a las personas. Si repruebas, el examen se cierra y se abre otra vez cuando tu instructor lo refuerce contigo.",
        status: "PUBLISHED",
        timeLimitMin: 20,
        passingPercent: 80,
        maxAttempts: null,
        lockOnFail: true,
        shuffle: true,
        questionsPerAttempt: null,
        feedback: "FULL"
      },
      questions: [
        {
          type: "MATCHING",
          topic: "Clases de fuego",
          prompt: "Une cada cosa que se quema con su clase de fuego.",
          options: [
            { label: "Cajas de cartón", match: "Clase A" },
            { label: "Un charco de gasolina", match: "Clase B" },
            { label: "Un tablero eléctrico conectado", match: "Clase C" },
            { label: "Aceite de una freidora", match: "Clase K" }
          ],
          explanation: "A es lo que deja brasa, B son líquidos que se prenden, C es equipo con corriente y K es aceite de cocina."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Clases de fuego",
          points: 2,
          prompt: "Sale fuego de un tablero eléctrico que sigue conectado. ¿Qué usas?",
          options: [
            { label: "Una cubeta de agua" },
            { label: "Un extintor de agua" },
            { label: "Un trapo bien mojado" },
            { label: "Un extintor de CO2", correct: true }
          ],
          explanation: "El agua conduce la corriente y te puede dar una descarga. Para equipo eléctrico sirven el CO2 y el polvo ABC o BC."
        },
        {
          type: "TRUE_FALSE",
          topic: "Clases de fuego",
          prompt: "Si se prende el aceite de un sartén, se apaga echándole agua.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Al aceite prendido nunca se le echa agua. Si el fuego está dentro del sartén, se le pone la tapa."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Extintor",
          image: "extintor-partes.webp",
          prompt: "Mira la imagen. ¿Qué número señala la parte que te dice si el extintor tiene presión?",
          options: [{ label: "El número 1" }, { label: "El número 2" }, { label: "El número 3", correct: true }, { label: "El número 5" }],
          explanation: "El 3 es el manómetro. Si la aguja no está en la zona verde, el extintor se reporta."
        },
        {
          type: "ORDERING",
          topic: "Extintor",
          points: 2,
          prompt: "Ya diste la alarma y tienes el extintor en la mano. Ordena los movimientos para usarlo.",
          options: [
            { label: "Jalar el seguro" },
            { label: "Apuntar a la base del fuego" },
            { label: "Apretar la manija" },
            { label: "Barrer de lado a lado" }
          ],
          explanation: "Se apunta antes de apretar, porque el extintor se vacía en menos de medio minuto."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Extintor",
          prompt: "Unas cajas de cartón empiezan a quemarse. Ya avisaste y vas a usar el extintor. ¿Dónde te pones?",
          options: [
            { label: "A 2 o 3 metros, con la salida a tu espalda.", correct: true },
            { label: "Pegado al fuego, para no desperdiciar el polvo." },
            { label: "A 2 o 3 metros, con el fuego entre tú y la salida." },
            { label: "A unos 10 metros, para que no te llegue el calor." }
          ],
          explanation: "Desde ahí alcanzas la base del fuego sin quemarte. Si no se apaga, sales sin tener que cruzarlo."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Extintor",
          prompt: "En tu rondín ves un extintor con la aguja en la zona roja. ¿Qué haces?",
          options: [
            { label: "Lo descargas un poco para ver si todavía sirve." },
            { label: "Lo anotas y avisas al responsable ese mismo día.", correct: true },
            { label: "Lo dejas ahí, porque alcanza para un fuego chico." },
            { label: "Le das unos golpes para que suba la aguja." }
          ],
          explanation: "Fuera de la zona verde no es seguro que funcione. Se anota, se reporta y se cambia."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Decisión y alarma",
          points: 2,
          prompt: "Estás solo y ves fuego en un bote de basura. Hay un extintor a unos pasos. ¿Qué haces primero?",
          options: [
            { label: "Sacas el bote al patio para que no se queme nada más." },
            { label: "Jalas el seguro y empiezas a apagarlo de inmediato." },
            { label: "Buscas otro extintor, por si no te alcanza con uno." },
            { label: "Das la voz de alarma y avisas por radio dónde es.", correct: true }
          ],
          explanation: "Avisar toma unos segundos. Si el fuego te gana, los demás ya van en camino."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Decisión y alarma",
          prompt: "El fuego es chico y tienes un extintor cargado, pero hay mucho humo y ya estás tosiendo. ¿Qué haces?",
          options: [
            { label: "Te tapas la nariz con la camisa y lo intentas apagar." },
            { label: "Abres las ventanas y esperas a que se vaya el humo." },
            { label: "Sales, cierras la puerta y avisas dónde es el fuego.", correct: true },
            { label: "Vacías el extintor desde la puerta, aunque no veas." }
          ],
          explanation: "Con una sola condición que falle, sales. El humo no te deja ver ni respirar, aunque el fuego sea chico."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Decisión y alarma",
          prompt: "Vaciaste el extintor y el fuego sigue prendido. ¿Qué haces?",
          options: [
            { label: "Traes otro extintor y lo intentas una vez más." },
            { label: "Sales sin darle la espalda y cierras la puerta.", correct: true },
            { label: "Te quedas cerca para vigilar que no crezca más." },
            { label: "Le echas agua con la manguera del jardín." }
          ],
          explanation: "Si no se apagó con un extintor, ya no es un conato. Sal, cierra sin llave y espera a los bomberos."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Evacuación",
          prompt: "Vas saliendo por un pasillo y encuentras una puerta cerrada. ¿Qué haces antes de abrirla?",
          options: [
            { label: "La tocas con la parte de atrás de la mano, por si está caliente.", correct: true },
            { label: "Te asomas por la cerradura para ver si hay fuego del otro lado." },
            { label: "La abres de golpe, para pasar lo más rápido que puedas." },
            { label: "Le gritas a quien esté del otro lado y esperas a que conteste." }
          ],
          explanation: "Si está caliente, puede haber fuego del otro lado. No la abras y busca otra salida."
        },
        {
          type: "TRUE_FALSE",
          topic: "Evacuación",
          prompt: "Si ya salieron todos, una persona puede regresar rápido por su celular.",
          options: [{ label: "Verdadero" }, { label: "Falso", correct: true }],
          explanation: "Nadie regresa hasta que lo indiquen los bomberos o Protección Civil."
        },
        {
          type: "SINGLE_CHOICE",
          topic: "Evacuación",
          prompt: "Estás en la puerta durante una evacuación. En el punto de reunión falta una persona. ¿Qué haces?",
          options: [
            { label: "Entras a buscarla, porque tú conoces bien el edificio." },
            { label: "Mandas a dos compañeros a buscarla en su oficina." },
            { label: "Esperas a que termine todo para volver a contar." },
            { label: "Les dices a los bomberos quién falta y dónde trabaja.", correct: true }
          ],
          explanation: "Los bomberos tienen equipo para entrar. Tu dato les dice a quién buscar y por dónde empezar."
        }
      ]
    }
  ]
};
