/**
 * Armar un curso: desde su nombre hasta que le llega a la gente, escribir sus clases sin perder
 * nada, pasar por revisión, las consignas de un servicio, y acomodarlo o archivarlo.
 */
import type { Browser, Page, Route } from "@playwright/test";
import type { CourseCard, CourseEditor, LessonEditor, Permission } from "../apps/api/src/contract";
import { type Api, expect, keepSession, type NewPerson, settled, tag, test, type Who } from "./support";

const coursePath = (id: string) => `/gestion/cursos/${id}`;
const lessonPath = (id: string) => `/gestion/clases/${id}`;
const dialogOf = (page: Page) => page.getByRole("dialog");
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const sectionOf = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const lessonsIn = (page: Page, section: string) => sectionOf(page, section).getByRole("link");
const textOf = (page: Page) => page.getByRole("textbox", { name: "Texto de la clase" });
const lessonBar = (page: Page) => page.getByRole("region", { name: "Guardado y otras clases" });
const savedLesson = (page: Page) => expect(lessonBar(page).getByText("Guardado", { exact: true })).toBeVisible({ timeout: 20_000 });

/** El menú se cierra si la página se mueve, y el navegador la mueve para alcanzar el botón: se vuelve a abrir. */
const choose = (page: Page, menu: string, item: string) =>
  expect(async () => {
    await page.getByRole("button", { name: menu, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click({ timeout: 1_000 });
  }).toPass();

/** Un borrador con esas clases en su primera sección, vacías si no traen texto. */
async function draft(api: Api, who: Who, lessons: Array<{ title: string; body?: string }>) {
  const me = api.as(who);
  const { id, title, modules } = await me.post<CourseEditor>("/admin/courses", { title: `Rondín de patio ${tag()}`, kind: "COURSE" });
  const lessonIds: string[] = [];
  for (const lesson of lessons) {
    lessonIds.push((await me.post<LessonEditor>(`/admin/courses/${id}/lessons`, { ...lesson, moduleId: modules[0]!.id })).id);
  }
  return { id, title, lessonIds };
}

/** Otra persona, en su propio aparato. */
async function enterAside(browser: Browser, api: Api, who: Who, path: string): Promise<Page> {
  const context = await browser.newContext();
  await keepSession(context, await api.sessionOf(who));
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

/** Detiene cada guardado hasta que la prueba lo suelta, para teclear justo a la mitad. */
async function holdSaves(page: Page, url: string) {
  const held: Route[] = [];
  await page.route(url, async (route) => {
    if (route.request().method() === "PUT") {
      held.push(route);
    } else {
      await route.continue();
    }
  });
  return {
    sent: () => expect.poll(() => held.length, { message: "Ya salió un guardado" }).toBeGreaterThan(0),
    release: () => Promise.all(held.splice(0).map((route) => route.continue()))
  };
}

test("un curso de principio a fin: se arma escribiendo, se publica con su examen y le llega a su gente", async ({ api, enter, browser }) => {
  test.slow();
  const title = `Revisión de unidades ${tag()}`;
  const guard = await api.newPerson();
  const page = await enter("instructor", "/gestion/cursos");
  await page.getByRole("link", { name: "Curso nuevo" }).click();
  await page.getByRole("radio", { name: /^Un curso/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("textbox", { name: "Nombre del curso" }).fill(title);
  await page.getByRole("button", { name: "Continuar" }).click();
  // Un doble toque no saca dos cursos.
  await page.getByRole("button", { name: "Crear curso" }).dblclick();
  await expect(heading(page, title)).toBeVisible();
  const course = page.url().split("/").pop()!;

  // Dos clases seguidas, sin esperar a que se guarde la primera.
  await sectionOf(page, "Introducción").getByRole("textbox", { name: "Nombre de la clase nueva" }).click();
  for (const name of ["Mira la unidad por fuera", "Compara el sello"]) {
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
  }
  await expect(lessonsIn(page, "Introducción")).toHaveText([/Mira la unidad por fuera/, /Compara el sello/]);
  await page.getByRole("textbox", { name: "Nombre del examen nuevo" }).fill("Examen final");
  await page.getByRole("button", { name: "Agregar examen" }).click();
  await expect(page.getByRole("link", { name: /^Examen final/ })).toContainText("Todavía no tiene preguntas");

  // Publicarlo así dice qué le falta, y cada pendiente lleva a donde se resuelve.
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await dialogOf(page).getByRole("link", { name: /Mira la unidad por fuera/ }).click();
  await expect(heading(page, "Clase 1 de 2")).toBeVisible();
  await textOf(page).click();
  await page.keyboard.type("Camina alrededor y busca golpes.");
  await page.getByRole("link", { name: "Clase siguiente" }).click();
  await expect(heading(page, "Clase 2 de 2")).toBeVisible();
  await textOf(page).click();
  await page.keyboard.type("El número del sello es el de la carta porte.");
  await page.getByRole("link", { name: "Ir al examen" }).click();
  await expect(heading(page, "Examen final")).toBeVisible();
  const quiz = new URL(page.url()).pathname.split("/").pop()!;
  await api.as("instructor").post(`/admin/quizzes/${quiz}/bulk`, { text: "1. ¿Qué comparas primero?\na) El color de la caja\nb) El número del sello *", dryRun: false });

  // El curso y su examen se publican de un solo paso.
  await page.goto(coursePath(course));
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(dialogOf(page)).toContainText("Se publica con su examen: Examen final (1 pregunta).");
  await dialogOf(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await page.getByRole("button", { name: "Asignar curso" }).click();
  await dialogOf(page).getByRole("searchbox", { name: "¿A quiénes?" }).fill(guard.name);
  await dialogOf(page).getByRole("group", { name: "Resultados" }).getByRole("button", { name: guard.name }).click();
  await dialogOf(page).getByRole("button", { name: "Asignar a 1 persona" }).click();
  await expect(page.getByRole("tab", { name: "Personas 1" })).toBeVisible();

  const learner = await enterAside(browser, api, guard, `/cursos/${course}`);
  await expect(learner.getByText("Te faltan 2 clases y el examen.")).toBeVisible();
  await learner.getByRole("link", { name: "Empezar el curso", exact: true }).click();
  await expect(learner.getByText("Camina alrededor y busca golpes.")).toBeVisible();
  await learner.context().close();

  await page.goto(`/gestion/cursos?search=${encodeURIComponent(title)}`);
  await expect(page.getByText("1 curso", { exact: true })).toBeVisible();
});

test("lo que se teclea en una clase queda exacto, aunque se esté guardando mientras se escribe", async ({ api, enter }) => {
  const course = await draft(api, "instructor", [{ title: "Quién autoriza la entrada" }]);
  const page = await enter("instructor", lessonPath(course.lessonIds[0]!));
  const saves = await holdSaves(page, "**/admin/lessons/*");
  const text = textOf(page);
  const type = (words: string) => page.keyboard.type(words, { delay: 20 });

  await text.click();
  await type("Antes de abrir la pluma, pide la identificación y compara la foto con la cara.");
  // La pausa basta para que se guarde solo. Se sigue tecleando antes de que conteste, y también después.
  await saves.sent();
  await type(" Si algo no te cuadra,");
  await saves.release();
  await type(" avisa por radio al jefe de turno y anota la hora exacta.");
  await saves.sent();
  // Regresar a la mitad de la frase y corregirla: el cursor se queda ahí.
  for (const _ of "exacta.") {
    await page.keyboard.press("ArrowLeft");
  }
  await type("de entrada ");
  await saves.release();
  await type("más ");
  await saves.sent();
  await saves.release();
  await savedLesson(page);

  const whole =
    "Antes de abrir la pluma, pide la identificación y compara la foto con la cara. Si algo no te cuadra, avisa por radio al jefe de turno y anota la hora de entrada más exacta.";
  expect(await text.innerText()).toBe(whole);
  await page.reload();
  await settled(page);
  expect(await textOf(page).innerText()).toBe(whole);
});

test("quien arma y no publica lo manda a revisión, se lo regresan con un comentario y administración lo publica", async ({ api, enter, browser }) => {
  const author = await api.newPerson({ roles: ["TEACHER"] });
  await api.as("super").put(`/staff/${author.id}/permissions`, { permissions: ["COURSES_CREATE"] satisfies Permission[] });
  const course = await draft(api, author, [{ title: "Extintores", body: "<p>Jala el seguro, apunta a la base y aprieta.</p>" }]);
  const page = await enter(author, coursePath(course.id));
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Mandar a revisión" }).click();
  await dialogOf(page).getByRole("textbox").fill("Ya quedó. ¿Le falta algo?");
  await dialogOf(page).getByRole("button", { name: "Mandar a revisión" }).click();
  await expect(page.getByText("Está en revisión", { exact: true })).toBeVisible();

  const admin = await enterAside(browser, api, "admin", `/gestion/cursos?status=IN_REVIEW&search=${encodeURIComponent(course.title)}`);
  await expect(heading(admin, "Cursos en revisión")).toBeVisible();
  await admin.getByRole("link", { name: course.title }).click();
  await expect(admin.getByText("Ya quedó. ¿Le falta algo?")).toBeVisible();
  await admin.getByRole("button", { name: "Regresar con comentario" }).click();
  await dialogOf(admin).getByRole("textbox", { name: "¿Qué hay que cambiar?" }).fill("Di qué hacer si el fuego no cede.");
  await dialogOf(admin).getByRole("button", { name: "Regresar con comentario" }).click();
  await expect(admin.getByText("Regresó a borrador con tu comentario")).toBeVisible();

  // Desde su tablero llega solo a lo que le regresaron, no a todos sus borradores.
  const other = await draft(api, author, [{ title: "Sin mandar" }]);
  await page.goto("/gestion");
  await page.getByRole("link", { name: /^Cursos con comentarios/ }).click();
  await expect(heading(page, "Cursos con comentarios")).toBeVisible();
  await expect(page.getByRole("link", { name: other.title })).toHaveCount(0);
  await page.getByRole("link", { name: course.title }).click();
  await expect(page.getByText("Lo regresaron con un comentario")).toBeVisible();
  await expect(page.getByText("Di qué hacer si el fuego no cede.")).toBeVisible();
  await page.getByRole("button", { name: "Mandar a revisión" }).click();
  await dialogOf(page).getByRole("button", { name: "Mandar a revisión" }).click();
  await expect(page.getByText("Está en revisión", { exact: true })).toBeVisible();

  await admin.reload();
  await admin.getByRole("button", { name: "Publicar", exact: true }).click();
  await dialogOf(admin).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(admin.getByText("Publicado. Ya lo puedes asignar.")).toBeVisible();
  await admin.context().close();

  // Publicado, quien no publica ya solo lo consulta.
  await page.reload();
  await expect(page.getByText("El curso ya está publicado")).toBeVisible();
  await expect(lessonsIn(page, "Introducción")).toHaveCount(1);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.goto(lessonPath(course.lessonIds[0]!));
  await expect(page.getByText("Jala el seguro, apunta a la base y aprieta.")).toBeVisible();
  await expect(textOf(page)).toHaveCount(0);
});

test("un video al que se le corta la señal sigue donde iba, y queda puesto en la clase", async ({ api, enter }) => {
  const course = await draft(api, "instructor", [{ title: "Uso del radio" }]);
  const page = await enter("instructor", lessonPath(course.lessonIds[0]!));
  const parts: number[] = [];
  await page.route("**/assets/uploads/*?offset=*", async (route) => {
    const from = Number(new URL(route.request().url()).searchParams.get("offset"));
    parts.push(from);
    // El segundo pedazo no pasa a la primera ni a la segunda.
    await (from > 0 && parts.filter((part) => part === from).length <= 2 ? route.abort("connectionfailed") : route.continue());
  });
  const header = Buffer.from([0, 0, 0, 24, ...Buffer.from("ftypmp42"), 0, 0, 0, 0, ...Buffer.from("mp42isom")]);
  const picked = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Subir video" }).click();
  await (await picked).setFiles({ name: "uso-del-radio.mp4", mimeType: "video/mp4", buffer: Buffer.concat([header, Buffer.alloc(5 * 1024 * 1024, 7)]) });
  await expect(page.getByText("Sin señal. Sigue solo cuando vuelva.")).toBeVisible();
  // Mientras sube se puede escribir, y salir pregunta.
  await textOf(page).click();
  await page.keyboard.type("Aprieta, espera un segundo y habla.");
  await page.getByRole("link", { name: course.title }).click();
  await dialogOf(page).getByRole("button", { name: "Seguir aquí" }).click();

  const placed = page.getByRole("button", { name: "Subir otro" });
  await expect(placed).toBeVisible({ timeout: 40_000 });
  await savedLesson(page);
  // Lo que ya había subido no se manda otra vez.
  expect(parts.filter((part) => part === 0)).toHaveLength(1);
  await page.reload();
  await settled(page);
  await expect(placed).toBeVisible();
  await expect(textOf(page)).toHaveText("Aprieta, espera un segundo y habla.");
});

test("la misma clase en dos ventanas: ninguna borra lo de la otra sin preguntar", async ({ api, enter, context }) => {
  const course = await draft(api, "instructor", [{ title: "Corte de caja", body: "<p>Cuenta dos veces.</p>" }]);
  const path = lessonPath(course.lessonIds[0]!);
  const page = await enter("instructor", path);
  const other = await context.newPage();
  await other.goto(path);
  await settled(other);
  await textOf(other).click();
  await other.keyboard.press("ControlOrMeta+a");
  await other.keyboard.type("Cuenta tres veces y firma.");
  await savedLesson(other);

  await page.bringToFront();
  await textOf(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Cuenta frente al supervisor.");
  await expect(page.getByText("El texto de esta clase cambió en otra ventana")).toBeVisible();
  await expect(lessonBar(page)).toContainText("Sin guardar");
  await page.getByRole("button", { name: "Ver el otro texto" }).click();
  await expect(dialogOf(page)).toContainText("Cuenta tres veces y firma.");
  await dialogOf(page).getByRole("button", { name: "Guardar el mío" }).click();
  await savedLesson(page);
  await page.reload();
  await settled(page);
  await expect(textOf(page)).toHaveText("Cuenta frente al supervisor.");
});

test("sin señal no se pierde lo escrito, salir pregunta y al volver se guarda solo", async ({ api, enter, context }) => {
  const course = await draft(api, "instructor", [{ title: "Bitácora", body: "<p>Anota la hora.</p>" }, { title: "Relevo" }]);
  const page = await enter("instructor", lessonPath(course.lessonIds[0]!));
  await context.setOffline(true);
  await textOf(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Anota la hora, el nombre y la placa.");
  await expect(lessonBar(page)).toContainText("Sin conexión. Se guarda al volver la señal.");
  await page.getByRole("link", { name: "Clase siguiente" }).click();
  await expect(dialogOf(page)).toContainText("¿Salir sin guardar?");
  await dialogOf(page).getByRole("button", { name: "Seguir aquí" }).click();

  await context.setOffline(false);
  await savedLesson(page);
  await page.getByRole("link", { name: "Clase siguiente" }).click();
  await expect(heading(page, "Clase 2 de 2")).toBeVisible();
  await page.getByRole("link", { name: "Clase anterior" }).click();
  await expect(textOf(page)).toHaveText("Anota la hora, el nombre y la placa.");
});

test("las consignas nacen con sus apartados, con el nombre de su servicio y sin poder publicarse a medias", async ({ api, enter }) => {
  const service = await api.newService({ name: `Patio de maniobras ${tag()}` });
  const page = await enter("admin", "/gestion/cursos/nuevo");
  await page.getByRole("radio", { name: /^Las consignas de un servicio/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  // Sin nombre: toman el de su servicio.
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Crear consignas" }).click();
  await expect(page.getByText("Escoge de qué servicio son.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Servicio" }).fill(service.name);
  await page.getByRole("group", { name: "Resultados" }).getByRole("button", { name: service.name }).click();
  await page.getByRole("button", { name: "Crear consignas" }).click();

  await expect(heading(page, `Consignas de ${service.name}`)).toBeVisible();
  await expect(lessonsIn(page, "Consignas")).toHaveCount(8);
  // Cada pendiente lleva a su campo, aunque esté en otra pestaña.
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await dialogOf(page).getByRole("button", { name: "Escribe en una frase de qué trata" }).click();
  await expect(page.getByRole("textbox", { name: /^De qué trata, en una frase/ })).toBeFocused();
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await dialogOf(page).getByRole("link", { name: /Accesos y horarios/ }).click();
  await expect(page.getByText("Trae una guía de qué poner.")).toBeVisible();
  await expect(textOf(page)).not.toHaveText("");
});

test("acomodar el temario no pierde nada: mover entre secciones, quitar una sección y cambiar de pestaña", async ({ api, enter }) => {
  const course = await draft(api, "instructor", [
    { title: "Llegada", body: "<p>Diez minutos antes.</p>" },
    { title: "Relevo", body: "<p>Recibe las llaves.</p>" }
  ]);
  const page = await enter("instructor", coursePath(course.id));
  const arrange = page.getByRole("button", { name: "Mover clases" });
  if (await arrange.isVisible()) {
    await arrange.click();
  }
  await page.getByRole("button", { name: "Bajar Relevo" }).click();
  await expect(lessonsIn(page, "Desarrollo")).toHaveText([/Relevo/]);
  // Lo de otra pestaña se escribe mientras el orden se guarda.
  await page.getByRole("tab", { name: "Ajustes" }).click();
  await page.getByRole("textbox", { name: /^De qué trata, en una frase/ }).fill("Lo primero de cada turno.");
  await page.getByRole("tab", { name: "Estructura" }).click();
  await choose(page, "Más acciones de la sección Desarrollo", "Quitar sección");
  await expect(dialogOf(page)).toContainText("Su clase no se borra: pasa a Introducción.");
  await dialogOf(page).getByRole("button", { name: "Quitar sección" }).click();
  await expect(sectionOf(page, "Desarrollo")).toHaveCount(0);

  await page.reload();
  await settled(page);
  await expect(lessonsIn(page, "Introducción")).toHaveText([/Llegada/, /Relevo/]);
  await page.getByRole("tab", { name: "Ajustes" }).click();
  await expect(page.getByRole("textbox", { name: /^De qué trata, en una frase/ })).toHaveValue("Lo primero de cada turno.");
});

test("la portada se quita, y a un documento se le cambia el nombre", async ({ api, enter }) => {
  const course = await draft(api, "instructor", [{ title: "Extintores", body: "<p>Jala el seguro.</p>" }]);
  const page = await enter("instructor", `${coursePath(course.id)}?vista=ajustes`);
  const picture = await page.evaluate(() => Object.assign(document.createElement("canvas"), { width: 1200, height: 675 }).toDataURL());
  const image = page.getByRole("img", { name: `Portada de ${course.title}` });
  await expect(page.getByRole("button", { name: "Subir portada" })).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles({ name: "portada.png", mimeType: "image/png", buffer: Buffer.from(picture.split(",")[1]!, "base64") });
  await expect(image).toBeVisible();
  await page.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(page.getByText("Portada quitada")).toBeVisible();
  await expect(image).toHaveCount(0);

  await page.goto(lessonPath(course.lessonIds[0]!));
  await expect(page.getByRole("button", { name: "Subir documentos" })).toBeVisible();
  await page.locator('input[type="file"]').last().setInputFiles({ name: "escaneo_0042.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await page.getByRole("button", { name: /^Cambiar el nombre de escaneo_0042/ }).click();
  await dialogOf(page).getByRole("textbox", { name: "Nombre" }).fill("Guía del extintor");
  await dialogOf(page).getByRole("button", { name: "Cambiar nombre" }).click();
  await expect(page.getByRole("button", { name: "Quitar Guía del extintor" })).toBeVisible();
  const { documents: files } = await api.as("instructor").get<LessonEditor>(`/admin/lessons/${course.lessonIds[0]}`);
  expect(files.map((file) => file.title)).toEqual(["Guía del extintor"]);
});

test("archivar dice a cuántos pausa, y al restaurarlo y publicarlo cada quien retoma donde iba", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const people: NewPerson[] = [await api.newPerson({ courseIds: [course.id] }), await api.newPerson({ courseIds: [course.id] })];
  await api.finishLessons(people[0]!, course);
  await api.takeExam(people[0]!, course);
  await api.as(people[1]!).post(`/lessons/${course.lessonIds[0]}/complete`);

  const page = await enter("instructor", `${coursePath(course.id)}?vista=ajustes`);
  await page.getByRole("button", { name: "Archivar", exact: true }).click();
  await expect(dialogOf(page)).toContainText("1 persona no lo ha terminado: queda en pausa y deja de verlo en su lista.");
  await expect(dialogOf(page)).toContainText("1 persona ya lo acreditó y conserva su constancia.");
  await dialogOf(page).getByRole("button", { name: "Archivar", exact: true }).click();
  await expect(page.getByText("Está archivado", { exact: true })).toBeVisible();
  const pending = async () => (await api.as(people[1]!).get<CourseCard[]>("/me/courses")).find((item) => item.id === course.id);
  expect(await pending()).toBeUndefined();

  await page.getByRole("button", { name: "Restaurar", exact: true }).first().click();
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await dialogOf(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Asignar curso" })).toBeVisible();
  expect(await pending()).toMatchObject({ lessonsDone: 1, lessonsTotal: 2 });
});
