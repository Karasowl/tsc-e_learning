# Para retomar el trabajo

Dónde quedó la plataforma el 24 de diciembre de 2026, qué falta y qué le toca decidir a Ismael.
Cuando esto se termine, este archivo se borra.

- Rama: `claude/determined-pascal-v04wyo`, con su
  [PR en borrador](https://github.com/Karasowl/tsc-e_learning/pull/1) hacia `redesign/dark-first-flows`.
- Qué hace la plataforma y sus reglas: [PRODUCTO.md](./PRODUCTO.md). Cómo está hecha la API:
  [API_RUNTIME.md](./API_RUNTIME.md). Cómo está hecha la web: [WEB.md](./WEB.md).

## Para empezar

Las versiones de las piezas cambiaron, así que hay que instalar aunque ya exista `node_modules`.

```bash
git fetch origin claude/determined-pascal-v04wyo && git checkout claude/determined-pascal-v04wyo
```

```bash
pnpm install && pnpm preparar
```

```bash
pnpm dev
```

## Qué ya está

Todo lo que pidió Ismael tiene su pantalla y su API, con pruebas:

- **Colaborador:** inicio, cursos, clases, examen con reloj, resultado por tema, crecimiento, ruta de
  puestos, constancias y avisos. Funciona sin señal y se instala en el teléfono.
- **Instructor:** crear cursos y exámenes, pegar preguntas en bloque, vista previa, asignar, pasar
  lista en sitio, reforzar y liberar, y su propia evaluación.
- **Administración:** tablero, colaboradores, puestos, servicios, clientes, reportes para clientes,
  constancias, diseño del diploma, anuncios y correos.
- **Superadministración:** su tablero, nombrar administradores, 14 permisos con plantillas, bitácora y
  ajustes.
- **Seguridad:** una revisión completa y su corrección, en la API y en la web.
- **Datos de ejemplo:** una empresa inventada con un año de historia, 12 cursos y 141 preguntas.

El 24 de diciembre pasaron las 449 pruebas de la API, las de las doce áreas en navegador (teléfono y
computadora) y `e2e/historia.spec.ts`, que recorre todo con gente nueva: nombrar a un administrador,
que esa persona nombre a un instructor, armar curso y examen, asignar, reprobar, reforzar, aprobar, constancia,
evaluación de quien capacita y reporte para el cliente.

## Qué falta, en orden

1. **Detalles por corregir** (la lista de abajo).
2. **App instalada:** `e2e/instalada.spec.ts` ya corre con las pantallas reales. Faltan las capturas
   (`screenshots`) del manifiesto y volver a medir el peso.
3. **Una corrida completa** con el paquete cerrado: tipos, pruebas, compilación, navegador y las dos
   imágenes de Docker.
4. **Enseñarle a Ismael** capturas por rol en teléfono, tableta y computadora, y el PDF de una
   constancia y de un reporte.
5. **Publicar**, solo con su sí, siguiendo [PUBLICAR.md](./PUBLICAR.md).

### Detalles por corregir

| Dónde | Qué |
| --- | --- |
| `POST /me/growth/start` | Un curso que alguien adelanta por gusto baja su cumplimiento. No debe contar hasta que lo acredite. Se reconoce porque lo asignó la misma persona. Se cuenta en `countedEnrollments` de `lib/compliance.ts` y en `trainingFilter` de `lib/people.ts`. |
| Vista previa de un examen | "Probar otra vez" abre el examen de verdad a quien lo tiene asignado. |
| Previa del examen, `intro.module.css` | En el teléfono el botón fijo "Comenzar" tapa el recuadro de abajo. |
| Intento de un colaborador | Varias respuestas salen unidas con comas. Van en renglones. |
| Vista previa de un curso | Quien lo imparte y también lo lleva ve su propio avance. |
| Editor de curso | No se puede quitar la portada ni cambiarle el nombre a un documento. |
| Tableros | "Cursos con comentarios" abre todos los borradores y no solo los regresados. Una página o un estado inválido escrito en la dirección deja "No se pudo cargar". |
| Nombres de los roles | La API dice "Instructor" y "Superadministrador", y la web "Instrucción" y "Superadministración". |
| `parts/assign.tsx` | La casilla para escoger mide 24 px en el teléfono y debe medir 44. |
| Constancias del colaborador | "C-TPAT" se parte en dos renglones. |
| Constancias del personal | Quien imparte ve todas las constancias, pero el filtro de servicios solo le ofrece los suyos. |
| Ajustes, correos | "No tiene correo" sale aunque el motivo sea otro. |
| Anuncios | En la vista previa los enlaces salen como texto. La función que los arma está en `screens/account/Announcement.tsx` y va en `parts`. |
| Avisos con Deshacer | Con dos a la vez, el más viejo quita también lo nuevo. |
| Fotos en sitio | Una foto que no se ha mandado se pierde si se cierra la pantalla. |
| Pruebas | A `e2e/pantallas.spec.ts` le faltan el examen, el resultado, el editor de examen y el intento. |

## Qué le toca decidir a Ismael

Cada una ya tiene un valor puesto, así que nada está detenido por esto.

| Pregunta | Cómo está hoy |
| --- | --- |
| ¿No aprobar la práctica en sitio debe detener la capacitación? | No la detiene. Queda anotado. |
| ¿Quien imparte un curso puede acreditarse en él? | Sí, pero su constancia la emite otra persona y no la firma él. |
| ¿Quien imparte puede leer los comentarios de su evaluación? | Sí, sin nombres y en grupos de tres personas. |
| ¿Un instructor que publica puede marcar su curso para toda la empresa? | Sí, si además tiene el permiso de asignar. |
| ¿Un supervisor que debe el mismo curso puede ver las respuestas correctas al reforzar a su gente? | Sí. |
| ¿Cuenta lo que se contestó sin señal y llegó cuando el tiempo ya se había acabado? | No cuenta, y la pantalla lo dice. |
| ¿Un repaso en sitio con la constancia todavía vigente cuenta para la siguiente renovación? | No. |
| ¿Sale en el reporte al cliente un curso que alguien tomó y que su servicio no pide? | No. El reporte mide lo que pide el servicio. |
| ¿Cuánto tiempo se guardan los correos que no salieron? | Se quedan en la lista. |
| ¿Quién lee el comentario que acompaña a las estrellas de un curso? | Se guarda y nadie lo ve. Hay que enseñárselo al personal o quitarlo. |
| ¿Cambian de nombre los rangos por puntos? | Se llaman casi igual que los puestos de TSC y se pueden confundir. |
| ¿Se agregan Consultoría y Monitoreo a los tipos de servicio? | No están. |
| ¿Se permiten imágenes de otros sitios dentro de una clase? | Sí. El otro sitio alcanza a ver la dirección de internet de quien la abre. |

Hace falta su sí antes de publicar y antes de corregir las acreditaciones importadas sin respaldo
([PUBLICAR.md](./PUBLICAR.md), "La primera vez con esta versión").

También hace falta de TSC: quién firma las constancias, y que alguien certificado revise los textos
médicos y las consignas de los cursos de ejemplo antes de usarlos con gente real.

## Qué falta probar fuera de esta máquina

Teléfonos de verdad (instalar, avisos que suenan, iPhone con Safari), un servidor de correo, entrar con
Google, escanear e imprimir una constancia, y los enlaces directos en Vercel.

## Lo que conviene saber

- En la nube, `/opt/tsc/entorno.sh` define `DATABASE_URL` y le gana al `.env`. Para usar otra base se
  escribe la variable delante del comando.
- Todas las pruebas de la API a la vez necesitan más de 100 conexiones de PostgreSQL. Con el límite de
  costumbre fallan salteadas con un 500. Se arregla con `max_connections = 400`.
- `packages/db` y `packages/wp-compat` se usan ya compilados: después de cambiarlos, `pnpm preparar`.
- Un error de sintaxis en una pantalla tira todas las demás en `pnpm dev`.
- El trabajo sin señal y los avisos solo se encienden con la web compilada. Por eso
  `instalada.spec.ts` levanta la suya. En la nube lleva `E2E_CHROMIUM=/opt/pw-browsers/chromium`.
- Dar un cargo o más permisos cierra las sesiones de esa persona. En las pruebas se usa `api.appoint` o
  `api.enterAgain`.
- `can(me, "A", "B")` y `authorize(request, "A", "B")` aceptan cualquiera de los dos permisos. Si hacen
  falta ambos se preguntan por separado.
- En `@fastify/jwt`, un número en `expiresIn` son segundos, y lo que dice el servidor le gana a lo que
  traiga el contenido.
- `SEAL_SECRET` no se cambia nunca: con ella se sellan las constancias que ya se emitieron.
- En Vercel hay un segundo proyecto conectado, `tsc-e_learning`, que falla en cada cambio desde antes de
  este trabajo. El bueno es `tsc-capacita`.
