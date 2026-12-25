# Para retomar el trabajo

Dónde quedó la plataforma el 25 de diciembre de 2026, qué falta y qué le toca decidir a Ismael.
Cuando esto se termine, este archivo se borra.

- Rama: `claude/determined-pascal-v04wyo`, con su
  [PR en borrador](https://github.com/Karasowl/tsc-e_learning/pull/1) hacia `redesign/dark-first-flows`. Ya trae
  todo lo que estaba en `claude/bold-wozniak-eehztw`.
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
- **Servidor en la oficina:** instalación, respaldo diario y restauración, en `oficina/`.

El 25 de diciembre se corrió todo con el paquete cerrado. Pasaron los tipos y las 453 pruebas de la API, sobre
el mismo PostgreSQL 16 que usa la oficina. En el navegador pasaron 251, 49 se omiten a propósito y falló una:
un menú que se cerraba solo si la pantalla todavía se estaba acomodando. Ya corregido, esa prueba pasó 40 veces
seguidas y se repitieron los once archivos que usan menús, constancias o exámenes.
`e2e/historia.spec.ts` recorre todo con gente nueva: nombrar a un administrador, que esa persona nombre a
un instructor, armar curso y examen, asignar, reprobar, reforzar, aprobar, constancia, evaluación de quien
capacita y reporte para el cliente.

## Qué falta, en orden

1. **Que Ismael vea** las capturas por rol y los PDF, y conteste lo de la tabla de abajo.
2. **Instalar en la oficina de TSC**, solo con su sí, siguiendo [OFICINA.md](./OFICINA.md). Es el destino que
   pidió el 25 de diciembre. Se probó completa en otra computadora, menos `actualizar` y el túnel con un dominio
   de verdad. [PUBLICAR.md](./PUBLICAR.md) describe el camino anterior, con Vercel y Hostinger.

Los 16 detalles que estaban anotados aquí ya están corregidos. El de la casilla para escoger de
`parts/assign.tsx` no necesitó cambio: responde al toque todo su renglón, que mide 65 px de alto.

La app instalada ya lleva sus capturas. Abrirla por primera vez baja entre 337 y 436 KB, ya con los datos
y según la pantalla.

## Lo que se decidió el 25 de diciembre

Ismael pidió que se decidiera sin él. Las dos se pueden deshacer.

- La constancia que se ve en la app es la hoja del PDF. Sin señal, o si ya no vale, sale una versión sencilla.
- Los rangos se llaman Hierro, Bronce, Plata, Oro, Platino y Diamante, para no confundirse con los puestos.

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
- La prueba que busca "pena" y encuentra "Peña" en la bitácora pasa en `postgres:16-alpine` y falló en un
  PostgreSQL portable. La causa no está comprobada.
- Todas las pruebas de la API a la vez necesitan más de 100 conexiones de PostgreSQL. Con el límite de
  costumbre fallan salteadas con un 500. Se arregla con `max_connections = 400`.
- `packages/db` y `packages/wp-compat` se usan ya compilados: después de cambiarlos, `pnpm preparar`.
- `instalada.spec.ts`, "un aviso en el teléfono abre lo que dice", falló una vez de 14 el 24 de diciembre: el
  aviso simulado no apareció. No se pudo repetir y la causa no está comprobada. Si vuelve a pasar, revisar
  primero la función `push` de la prueba.
- En las pruebas de navegador, `getByRole("alert")` lleva siempre su texto: Next.js pone un aviso propio,
  invisible, en todas las pantallas.
- La API de las pruebas de navegador (puerto 4100) no toma sola los cambios. Después de tocar la API se
  detiene, y Playwright enciende otra.
- En la nube, Docker Hub rechaza la descarga de `node:24-alpine`. La misma imagen baja de
  `mirror.gcr.io/library/node:24-alpine` y se le pone ese nombre antes de armar.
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
