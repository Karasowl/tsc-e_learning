# Cómo está hecha la web

Para agregar o cambiar una pantalla sin romper lo que ya hay. Las reglas del negocio están en
[PRODUCTO.md](./PRODUCTO.md) y los datos que da la API en `apps/web/src/lib/contract.ts`, que es una copia
de `apps/api/src/contract.ts`.

## Carpetas

Todo cuelga de `apps/web/src`.

- `root.tsx` decide qué se ve según la dirección, la sesión y el rol. `routes.tsx` tiene cada dirección y
  quién puede abrirla.
- `screens`: las pantallas, una carpeta por área.
- `shell`: el marco de cada rol, el menú, la cuenta y el buscador.
- `parts`: piezas que comparten varias pantallas y saben de cursos, personas o constancias.
- `ui`: piezas que no saben de qué trata la app.
- `lib`: datos, sesión, direcciones, formularios y formatos.
- `pwa/worker.js`: lo que trabaja sin señal y recibe los avisos.

## Para quién es

- **El guardia**: de 20 a 60 años, muchos con primaria, con un Android barato, mala señal, de pie en una
  caseta y a veces con el teléfono de todos. Letra grande, una cosa a la vez, palabras de todos los días,
  un botón grande que diga qué sigue. Nunca tiene que adivinar.
- **El instructor**: arma cursos en computadora o tableta y refuerza con el teléfono en la mano.
- **La administración**: revisa muchas personas y servicios. Quiere ver primero qué está mal y actuar
  ahí mismo, sobre varios a la vez.
- **La superadministración**: ve todo y decide quién puede qué.

## Cómo se arma una pantalla

```tsx
"use client";

export default function Services() {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", clientId: "", status: "ACTIVE" });
  const services = useApi<ServiceRow[]>("/services", query, { keep: true });
  return (
    <Page width="wide">
      <PageHeader title="Servicios" lead="..." actions={can(me, "CLIENTS_MANAGE") ? <Button variant="primary" icon={Plus}>Servicio nuevo</Button> : null} />
      <Filters ...>...</Filters>
      <Loaded of={services} empty={(rows) => rows.length === 0 && <Empty ... />}>
        {(rows) => <Refreshing on={services.refreshing}><ServicesTable rows={rows} /></Refreshing>}
      </Loaded>
    </Page>
  );
}
```

- Una pantalla exporta por defecto un componente sin propiedades. Lee lo que necesita de la dirección con
  `useParams` y `useQuery`. Filtros, pestaña y página viven en la dirección: se comparten y sobreviven a
  ir y volver. Lo que es una ventana o algo a medio escribir vive en `useState`.
- Las direcciones y quién puede abrir cada una están en `src/routes.tsx`. No se cambian. `useTitle` pone
  el nombre de la persona o del curso en la pestaña.
- Datos: `useApi` para leer, `useAction` para cambiar, `refresh("/ruta")` para que lo demás se entere.
  Nunca `fetch`, ni copias de los datos en `useState`, ni `useEffect` para pedir algo. Lo que regresa la API
  al guardar se pone con `set`.
- Formularios: `useForm`. Guardar con botón lleva `<SaveBar>` (o `Dialog` con `dirty`), y lo que se guarda
  solo lleva `useAutosave` con un único `<SaveState>`. Se manda `form.changes`, no todo. Los errores por
  campo vienen en `save.fields` y van en `error` de cada campo. Junto al botón va `<Problem of={save.problem} />`
  cuando la acción usa `inline`.
- Cada bloque resuelve sus cuatro casos: cargando, vacío, falló (con Reintentar) y con datos. `<Loaded>` ya lo
  hace. Si la pantalla tiene varios bloques con datos distintos, cada uno lleva el suyo: que falle uno no tira
  los demás. Vacío sin filtros dice qué va a salir ahí y da el botón para empezar. Vacío con filtros dice
  que nadie coincide y da el botón para quitarlos.
- Lo que la persona no puede hacer no se enseña (`can(me, ...)`, `canEdit`, `canManage`, `canPublish`), salvo que
  convenga explicarle por qué: entonces sale con su motivo.
- Quitar, revocar, cerrar, dar de baja o avisar a mucha gente se confirma con `confirmAction`, con el nombre de
  la persona y del curso en la pregunta y qué va a pasar en el cuerpo. Lo que se deshace fácil no pregunta.
- La vista previa de un curso o de un examen lleva `?previa=1` en la dirección. Con esa marca nadie ve su
  propio avance ni abre su examen de verdad (`screens/learn/progress.ts`).
- Archivos de 350 líneas como mucho. Si crece, parte en componentes con nombre claro dentro de la misma
  carpeta (`screens/people/PersonTraining.tsx`). Un componente de una sola pantalla se queda en su carpeta.
- Nombres en inglés, comentarios en español, pocos y con el porqué. TypeScript estricto, sin `any`, sin `as` para
  callar al compilador, sin código muerto ni opciones por si acaso. En `exactOptionalPropertyTypes` una
  propiedad opcional se manda con `{...(x ? { x } : {})}`.

## Con qué se arma

| De dónde | Qué hay |
| --- | --- |
| `@/ui` | `Page, PageHeader, Section, Card, Grid, Split, Stack, Row, Grow, List, ListItem, Facts, IconTile, Soft, Strong` para acomodar. `Loaded, Refreshing, Empty, ErrorState, Callout, Problem, Bones` para estados. `Button, IconButton, Buttons, Menu, Tabs, Segments`. `Dialog, confirmAction, askText, toast`. Campos: `TextField, TextArea, NumberField, PasswordField, SelectField, DateField, DateTimeField, SearchField, Check, Switch, Choice, Chips, TagsField, PeoplePicker, CoursePicker, ServicePicker, RichEditor`. `DataTable, Pager, BulkBar, Filters`. `Stats, Stat, Meter, StepsMeter, ComplianceMeter, TopicBars, ChartCard, MonthsChart, ScoresChart`. `VideoPlayer, Listen, SignaturePad, FileButton, FileDrop, ImageField, Qr, RichText`. Etiquetas: `TrainingPill, LightPill, CoursePill, ExamPill, AttemptPill, UserPill, SessionPill, ReinforcementPill, StagePill, SiteOrdersPill, EmailPill, CertificatePill, Pill`. `Avatar, PersonLine, Avatars`. |
| `@/parts/course` | Portada, icono y tarjeta de un curso, su nombre sin partir siglas (`courseName`), su avance y su fecha en palabras. |
| `@/parts/question` | La pregunta de examen, `isAnswered`, y la respuesta calificada. |
| `@/parts/lesson` | Lo de adentro de una clase. |
| `@/parts/files` | Lista de documentos, botón de descargar y botón de compartir. |
| `@/parts/access` | Dar acceso a una persona: enlace, WhatsApp, QR y contraseña temporal. |
| `@/parts/assignments` | Tabla de cursos asignados, sus acciones y la ventana para asignar. |
| `@/parts/rows` | Renglones de pendientes, actividad, sesiones, refuerzos, servicios, constancias e intentos. |
| `@/parts/certificate` | La constancia como hoja. |
| `@/parts/filters` | Filtros por servicio, cliente, curso e instructor. |
| `@/parts/links` | Un texto escrito por alguien, con sus direcciones ya como enlaces. |
| `@/lib/format` | Fechas, porcentajes, cantidades, tiempos y nombres en palabras. |
| `@/lib/api`, `data`, `form`, `router`, `session`, `hooks`, `copy`, `push`, `install`, `connection` | Lo que hace falta para no volver a inventarlo. |
| `@/lib/outbox`, `pending-exam`, `roll-call`, `evidence` | Lo que se hizo sin señal y espera en el teléfono: clases, exámenes, asistencias y fotos en sitio. |

Un ícono es de `lucide-react`, y para cada cosa se usa el mismo que ya usan las etiquetas y el menú. Una
gráfica nueva sigue las reglas de `ui/charts.tsx`: una sola escala, el texto nunca lleva el color del
dato, el color nunca va solo, y se puede ver como tabla.

Una pieza compartida se toca solo si tiene una falla o le falta algo que varias pantallas van a usar.

## Cómo se ve

- Oscuro de costumbre y claro igual de cuidado. Los colores salen siempre de las variables de `globals.css`.
  Nunca un color suelto. Estructura con líneas de 1 px, sin brillos ni degradados.
- **Una pantalla contesta una pregunta.** Lo que la contesta va arriba y más grande. Un solo botón rojo a la
  vista por pantalla o por ventana: lo que casi siempre se viene a hacer. Lo demás es secundario, y lo raro va
  en `<Menu>`.
- Aire y jerarquía antes que adornos: título, dato, detalle. Nada de tarjetas dentro de tarjetas. Una lista
  de cosas parecidas es una `<List>` o una `<DataTable>`, no veinte tarjetas.
- El rojo de TSC es para la acción principal y para lo que está seleccionado o en marcha. Verde, ámbar y rojo
  de estado solo para estados, siempre con icono y texto.
- Módulo CSS propio solo para lo que las piezas no dan. Medidas con `var(--s-*)`, `var(--r-*)`,
  `var(--size-*)`. Sin `style` para lo que se repite.

## Primero el teléfono

- Se diseña a 360 px y se comprueba a 360, 390, 768, 1024 y 1440. En tableta y computadora se aprovecha el
  ancho: dos columnas con `<Split>`, tablas de verdad, acciones a la vista. No es el teléfono estirado.
- **Ninguna pantalla puede ser más ancha que el aparato.** Prueba con nombres largos ("María Fernanda
  Hernández de la Cruz"), "Jefe de Turno", cursos de 80 letras, 12,480 puntos y cero datos.
- Todo lo que se toca mide 44 px o más. Los campos ya llevan 16 px para que el iPhone no haga acercamiento.
- La acción principal de una pantalla larga se alcanza sin buscarla: arriba, o pegada abajo con su propia
  franja, para no quedar encima de lo que se lee.
- Funciona sin ratón: nada que solo salga al pasar encima.

## Cómo se escribe

- Español de México, de tú, con las palabras de quien trabaja ahí. Frases cortas que dicen qué hacer. Botón con
  verbo y objeto: "Asignar curso", "Liberar examen".
- Se dice "colaborador" o el nombre de la persona. Nunca "estudiante", "alumno", "usuario", "enrollment",
  "WordPress" ni una palabra de sistemas (sincronizar, servidor, token, sello, umbral, MP4, API, caché).
- Nunca un valor crudo de la base ("NOT_STARTED"), ni "null", ni un porcentaje sin contexto.
- Sin raya larga y sin punto y coma, ni en textos ni en comentarios. Sin signos de admiración de sobra y sin
  emojis. Sin dobles negaciones.
- Un error dice qué pasó y qué hacer. Los de la API ya vienen redactados: enséñalos tal cual.
- Fechas, cantidades y porcentajes siempre con las funciones de `lib/format`.

## Para todos

- Encabezados en orden (`h1` lo pone `PageHeader`), botones que son botones y enlaces que son enlaces. Lo que
  abre otra pantalla es `Link` o `href`, para poder abrirlo en otra pestaña.
- Todo icono solo lleva `label`. Toda imagen con significado lleva `alt`. El foco se ve y sigue un orden lógico.
- Al terminar una acción que cambia lo que se ve, la persona se entera: con lo que cambió a la vista, y con un
  aviso corto si no se nota.

## Pruebas

Las de navegador están en `e2e`, un archivo por área. `e2e/support.ts` trae cómo entrar con una cuenta y
cómo crear gente, cursos y servicios.

- Cada prueba crea lo que va a cambiar. Las cuentas y los datos de ejemplo son solo para mirar.
- Busca las cosas como las busca una persona: `getByRole("button", { name: "Asignar curso" })`, `getByLabel`, nunca
  por clase ni por posición. Sin esperas fijas.
- Corren en teléfono y en computadora. Si un recorrido solo tiene sentido en uno, dilo con `test.skip` y su motivo.
- Una prueba comprueba lo que la persona ve al final, no cada paso.
