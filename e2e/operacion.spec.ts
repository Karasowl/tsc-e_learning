/**
 * El trabajo diario de quien capacita: ver quién va mal y qué hacer con ellos, reforzar a quien
 * reprobó, y programar, pasar lista y cerrar una capacitación en sitio.
 */
import type { Locator, Page } from "@playwright/test";
import type { AssignmentsPage, ReinforcementRow, SessionDetail, SessionInput } from "../apps/api/src/contract";
import { type Account, type Api, API_URL, expect, keepSession, type NewCourse, PASSWORD, tag, test } from "./support";

const DAY = 86_400_000;
/** El día como lo pide un campo de fecha: "2026-12-26". */
const dayFrom = (days: number) => new Date(Date.now() + days * DAY).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const idOf = async (api: Api, account: Account) => (await api.sessionOf(account)).user.id;
const invite = async (api: Api, name: string) => (await api.invite({ name: `${name} ${tag()}` })).person;
const assignmentsOf = async (api: Api, course: NewCourse) =>
  (await api.as("admin").get<AssignmentsPage>(`/assignments?courseId=${course.id}&pageSize=200`)).items;

/** Busca por nombre en una lista para escoger y lo marca. */
async function choose(scope: Page | Locator, field: string, name: string) {
  await scope.getByRole("searchbox", { name: field }).fill(name);
  await scope.getByRole("group", { name: "Resultados" }).getByRole("button", { name }).click();
}

const mark = (page: Page, name: string, what: string) =>
  page.getByRole("group", { name: `${/probó/.test(what) ? "Práctica" : "Asistencia"} de ${name}` }).getByRole("button", { name: what, exact: true });
const saved = (page: Page) => expect(page.getByRole("region", { name: "Avance de la lista" }).getByText("Guardado", { exact: true })).toBeVisible({ timeout: 30_000 });

test("asignar a tres personas y a un servicio completo dice a cuántos les llega antes de confirmar", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const people = await Promise.all(["Nadia Asigna", "Omar Asigna", "Paula Asigna"].map((name) => invite(api, name)));
  const others = await Promise.all(["Quintín Servicio", "Rosario Servicio"].map((name) => invite(api, name)));
  const service = await api.newService({ managerIds: [await idOf(api, "instructor")], userIds: [people[0]!.id, ...others.map((person) => person.id)] });

  const page = await enter("instructor", "/gestion/asignaciones");
  const dialog = page.getByRole("dialog", { name: "Asignar cursos" });
  await page.getByRole("button", { name: "Asignar curso" }).click();
  await dialog.getByRole("button", { name: "Asignar", exact: true }).click();
  await expect(dialog.getByText("Escoge por lo menos un curso.")).toBeVisible();
  await choose(dialog, "¿Qué cursos?", course.title);
  for (const { name } of people) {
    await choose(dialog, "¿A quiénes?", name);
  }
  await expect(dialog.getByText("Le llega a 3 personas.")).toBeVisible();
  await dialog.getByRole("button", { name: "Asignar a 3 personas" }).click();
  await expect(page.getByText(`${course.title} quedó asignado a 3 personas.`)).toBeVisible();

  // Una de las tres también trabaja en el servicio: ya lo tiene y no se le asigna otra vez.
  await page.getByRole("button", { name: "Asignar curso" }).click();
  await choose(dialog, "¿Qué cursos?", course.title);
  await dialog.getByRole("button", { name: "Servicios" }).click();
  await choose(dialog, "¿A qué servicios?", service.name);
  await expect(dialog.getByText("Le llega a 2 de 3 personas. La otra ya lo tiene.")).toBeVisible();
  await dialog.getByRole("button", { name: "Asignar a 2 personas" }).click();
  await expect(page.getByText(`${course.title} quedó asignado a 2 personas. 1 persona ya lo tenía.`)).toBeVisible();
  expect((await assignmentsOf(api, course)).map((row) => row.person.name).sort()).toEqual([...people, ...others].map((person) => person.name).sort());
});

test("se llega ya filtrado y se le cambia la fecha a todo el filtro, no solo a la página que se ve", async ({ api, enter }) => {
  const course = await api.newCourse();
  const people = await Promise.all(Array.from({ length: 32 }, () => invite(api, "Tomás Filtro")));
  await api.as("admin").post("/assignments", { courseIds: [course.id], userIds: people.map((person) => person.id) });

  const page = await enter("admin", `/gestion/asignaciones?status=NOT_STARTED&courseId=${course.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Sin empezar" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Estado" }).getByRole("button", { name: "Sin empezar 32" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Escoger las 32" }).click();
  const bar = page.getByRole("region", { name: "Acciones para lo seleccionado" });
  await expect(bar).toContainText("32 escogidas");
  await bar.getByRole("button", { name: "Cambiar fecha" }).click();
  const dialog = page.getByRole("dialog", { name: "Cambiar la fecha límite" });
  await expect(dialog).toContainText(`32 personas, ${course.title}`);
  await dialog.getByLabel("Nueva fecha límite").fill(dayFrom(60));
  await dialog.getByRole("button", { name: "Cambiar fecha" }).click();
  await expect(page.getByText(/^32 asignaciones tienen nueva fecha límite/)).toBeVisible();
  await expect(bar).toHaveCount(0);
  const days = new Set((await assignmentsOf(api, course)).map((row) => new Date(row.dueAt!).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })));
  expect([...days]).toEqual([dayFrom(60)]);

  // Los vencidos y los de esta semana también tienen su dirección y su título.
  await page.goto(`/gestion/asignaciones?due=WEEK&courseId=${course.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plazo por vencer" })).toBeVisible();
  await expect(page.getByText("Nadie coincide con esos filtros")).toBeVisible();
});

test("a una persona se le pausa, retoma, recuerda, registra y quita su curso, y se avisa si su servicio lo pide", async ({ api, enter }) => {
  const course = await api.newCourse();
  const person = await invite(api, "Úrsula Acciones");
  const service = await api.newService({ courseIds: [course.id], managerIds: [await idOf(api, "supervisor")], userIds: [person.id] });

  const page = await enter("supervisor", `/gestion/asignaciones?courseId=${course.id}`);
  const act = async (name: string) => {
    await page.getByRole("button", { name: `Acciones para ${person.name}` }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  const dialog = page.getByRole("dialog");
  await act("Quitar el curso");
  await expect(dialog).toContainText(`¿Quitarle ${course.title} a ${person.name}?`);
  await expect(dialog).toContainText(`Lo pide su servicio, ${service.name}. Si se lo quitas le va a volver a salir.`);
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  await act("Poner en pausa");
  await dialog.getByLabel("Motivo").fill("Vacaciones");
  await dialog.getByRole("button", { name: "Poner en pausa" }).click();
  await expect(page.getByText("1 asignación quedó en pausa.")).toBeVisible();
  // En pausa dice por qué.
  await expect(page.getByText("Alguien de TSC lo puso en pausa.")).toBeVisible();
  await act("Quitar la pausa");
  await expect(page.getByText("1 asignación se retomó.")).toBeVisible();

  await act("Mandar recordatorio");
  await expect(page.getByText("Se le recordó a 1 persona.")).toBeVisible();
  await act("Mandar recordatorio");
  await expect(page.getByText(/^No cambió nada\. Cada curso abierto se recuerda una vez al día/)).toBeVisible();

  await act("Ya tomó la capacitación en sitio");
  await dialog.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByText("Quedó registrada la capacitación de 1 persona.")).toBeVisible();
  // Ya tiene historia: quitarlo no la borra.
  await act("Quitar el curso");
  await expect(dialog).toContainText("se queda en pausa y conserva su historia");
  await dialog.getByRole("button", { name: "Quitar" }).click();
  await expect(page.getByText("1 ya tenía avance y quedó en pausa.")).toBeVisible();
});

test("reforzar a quien reprobó y liberarle el examen, de principio a fin", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const guard = await api.newPerson({ name: `Valentín Refuerzo ${tag()}`, phone: `55${tag()}${tag().slice(0, 3)}`, courseIds: [course.id] });
  await api.newService({ managerIds: [await idOf(api, "supervisor")], userIds: [guard.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course, 3);

  // Le toca a su supervisor, y quien imparte el curso lo toma porque está con él.
  const page = await enter("instructor", "/gestion/refuerzos");
  await page.getByRole("searchbox", { name: "Buscar colaborador" }).fill(guard.name);
  await page.getByRole("link", { name: guard.name }).click();
  await expect(page.getByRole("heading", { level: 1, name: guard.name })).toBeVisible();
  await expect(page.getByText("Sacó 60% y el mínimo es 80%.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Llamar" })).toHaveAttribute("href", /^tel:/);
  await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /text=/);
  // Cada pregunta que falló, con lo que puso y lo correcto.
  const wrong = course.questions[3]!;
  for (const text of [wrong.prompt, wrong.wrong, wrong.right]) {
    await expect(page.getByRole("main").getByText(text).first()).toBeVisible();
  }

  await expect(page.getByText("Lo atiende Ernesto Vidal Soto")).toBeVisible();
  await page.getByRole("button", { name: "Yo lo atiendo" }).click();
  await expect(page.getByText("Lo atiendes tú")).toBeVisible();
  await page.getByRole("button", { name: "Poner cita" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Día y hora de la cita").fill(`${dayFrom(1)}T10:30`);
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Cita: mañana, 10:30 a.m.")).toBeVisible();

  await page.getByRole("button", { name: "Liberar examen" }).click();
  await dialog.getByRole("button", { name: "Liberar examen" }).click();
  await expect(dialog.getByText("Escoge cómo lo reforzaste.")).toBeVisible();
  await dialog.getByLabel("En sitio").check();
  await dialog.getByLabel("¿Qué repasaron?").fill("Vimos la bitácora y me la explicó con sus palabras.");
  await dialog.getByRole("button", { name: "Liberar examen" }).click();
  await expect(page.getByText(/^Lo liberó Mario Salas Rentería el /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Liberar examen" })).toHaveCount(0);

  // Ya lo puede presentar, y en la misma hoja se ve cómo le fue.
  await api.takeExam(guard, course);
  await page.reload();
  await expect(page.getByText("Lo volvió a presentar y aprobó con 100%.")).toBeVisible();
});

test("si alguien más ya liberó el examen, se ve quién y cuándo en vez de liberarlo dos veces", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const guard = await api.newPerson({ name: `Wendy Refuerzo ${tag()}`, courseIds: [course.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course, 1);
  const [pending] = (await api.as("admin").get<{ items: ReinforcementRow[] }>(`/reinforcements?courseId=${course.id}`)).items;

  const page = await enter("instructor", `/gestion/refuerzos/${pending!.id}`);
  await page.getByRole("button", { name: "Liberar examen" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Por llamada").check();
  await api.as("admin").post(`/reinforcements/${pending!.id}/release`, { method: "EN_SITIO", notes: "Lo vimos en la caseta." });
  await dialog.getByRole("button", { name: "Liberar examen" }).click();
  await expect(page.getByText(/^Lo liberó Karla Mora Escalante el /)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Liberar examen" })).toHaveCount(0);
});

test("programar invita a quienes les falta el curso, y antes del día no se pasa lista", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const people = await Promise.all(["Ximena Programa", "Yair Programa", "Zoila Programa"].map((name) => invite(api, name)));
  const [done, ...lacking] = people;
  const service = await api.newService({ managerIds: [await idOf(api, "instructor")], userIds: people.map((person) => person.id) });
  await api.as("instructor").post("/assignments", { courseIds: [course.id], userIds: [done!.id], trainedAt: new Date().toISOString() });

  const page = await enter("instructor", "/gestion/sesiones");
  await page.getByRole("link", { name: "Programar capacitación" }).click();
  const save = page.getByRole("region", { name: "Guardar la capacitación" });
  await save.getByRole("button").click();
  await expect(page.getByText("Ponle nombre o escoge un curso.")).toBeInViewport();
  await choose(page, "Curso", course.title);
  await page.getByLabel("Fecha y hora").fill(`${dayFrom(2)}T09:00`);
  await page.getByRole("combobox", { name: /^Servicio/ }).selectOption({ label: `${service.name}, ${service.client!.name}` });
  await page.getByRole("button", { name: "Escoger a los 2 que les falta el curso" }).click();
  await expect(page.getByRole("button", { name: new RegExp(done!.name) })).toHaveAttribute("aria-pressed", "false");

  // Salir a medias pregunta, y seguir ahí no borra nada.
  await page.getByRole("link", { name: "Capacitación en sitio", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Seguir aquí" }).click();
  await page.getByLabel(/^Cupo/).fill("1");
  await save.getByRole("button").click();
  await expect(save.getByRole("alert")).toContainText("El cupo es de 1 y la lista tiene 2.");
  await page.getByLabel(/^Cupo/).fill("2");
  await save.getByRole("button", { name: "Programar con 2 invitados" }).click();

  await expect(page.getByRole("heading", { level: 1, name: course.title })).toBeVisible();
  await expect(page.getByText("Quedó programada. Avisamos a 2 invitados.")).toBeVisible();
  await expect(page.getByText(/^Podrás pasar lista /)).toBeVisible();
  for (const person of lacking) {
    await expect(page.getByRole("list", { name: "Invitados" }).getByText(person.name)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Asistió" })).toHaveCount(0);

  await page.getByRole("button", { name: "Cancelar capacitación" }).click();
  await expect(page.getByRole("dialog")).toContainText("Avisamos a 2 invitados que ya no va.");
  await page.getByRole("dialog").getByRole("button", { name: "Sí, cancelarla" }).click();
  await expect(page.getByText("Esta capacitación se canceló")).toBeVisible();
});

/** Capacitación de hoy, de un curso que no empieza a contar hasta tomarla. */
async function sessionToday(api: Api, names: string[], input: Partial<SessionInput> = {}) {
  const course = await api.newCourse({ author: "instructor" });
  await api.as("instructor").put(`/admin/courses/${course.id}`, { requiresSession: true });
  const people = await Promise.all(names.map((name) => invite(api, name)));
  await api.as("admin").post("/assignments", { courseIds: [course.id], userIds: people.map((person) => person.id) });
  const session = await api.as("instructor").post<SessionDetail>("/sessions", {
    title: `Práctica ${tag()}`,
    courseId: course.id,
    startsAt: new Date().toISOString(),
    durationMin: 60,
    userIds: people.map((person) => person.id),
    ...input
  });
  return { course, people, session };
}

test("pasar lista sin señal no pierde a nadie, y al cerrar le corre el plazo a quien asistió", async ({ api, enter, isMobile }) => {
  const { course, people, session } = await sessionToday(api, ["Abril Lista", "Bruno Lista", "Carlota Lista"]);
  const [first, second, third] = people.map((person) => person.name) as [string, string, string];
  const late = await invite(api, "Damián Tarde");
  expect((await assignmentsOf(api, course)).map((row) => row.dueAt)).toEqual([null, null, null]);

  const page = await enter("instructor", `/gestion/sesiones/${session.id}`);
  await mark(page, first, "Asistió").click();
  await saved(page);

  // Se va la señal, se marca y hasta se cierra la app: la marca sigue en el teléfono.
  await page.route(/localhost:4000/, (route) => route.abort("internetdisconnected"));
  await mark(page, second, "Asistió").click();
  await mark(page, third, "Faltó").click();
  await expect(page.getByText("2 marcas en este teléfono. Se mandan solas.")).toBeVisible();
  await page.reload();
  await expect(mark(page, second, "Asistió")).toHaveAttribute("aria-pressed", "true");
  await expect(mark(page, third, "Faltó")).toHaveAttribute("aria-pressed", "true");
  await page.unroute(/localhost:4000/);
  await saved(page);
  const { attendances } = await api.as("instructor").get<SessionDetail>(`/sessions/${session.id}`);
  expect(attendances.map((item) => item.attended)).toEqual([true, true, false]);

  await page.getByRole("button", { name: "Agregar a quien llegó" }).click();
  await choose(page.getByRole("dialog"), "¿Quién llegó?", late.name);
  await page.getByRole("dialog").getByRole("button", { name: "Agregar a 1 persona" }).click();
  await expect(mark(page, late.name, "Asistió")).toHaveAttribute("aria-pressed", "true");
  if (isMobile) {
    await page.getByRole("button", { name: "Práctica", exact: true }).click();
  }
  await mark(page, first, "Aprobó").click();
  await saved(page);

  await page.getByRole("button", { name: "Cerrar capacitación" }).click();
  const dialog = page.getByRole("dialog");
  for (const text of [
    `A 3 personas se les registra la capacitación de ${course.title}.`,
    "1 de ellas no tenía el curso: se le asigna.",
    "1 persona queda como que faltó."
  ]) {
    await expect(dialog.getByText(text)).toBeVisible();
  }
  const starting = await dialog.getByText(/^3 empiezan su plazo para acreditarlo\./).innerText();
  const limit = /Tienen hasta el (.+)\.$/.exec(starting)?.[1] ?? "una sola fecha";
  await dialog.getByRole("button", { name: "Cerrar capacitación" }).click();
  await expect(page.getByRole("button", { name: "Corregir la lista" })).toBeVisible();
  await expect(page.getByText("Asistieron 3 de 4")).toBeVisible();
  // La fecha que se anunció es la que les queda.
  for (const name of [first, second, late.name]) {
    await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText(`tiene hasta el ${limit}`);
  }

  const rows = await assignmentsOf(api, course);
  const dueOf = (name: string) => rows.find((row) => row.person.name === name)?.dueAt ?? null;
  expect([first, second, late.name].map((name) => dueOf(name) !== null)).toEqual([true, true, true]);
  expect(dueOf(third)).toBeNull();
});

/** Una foto de un solo color, para distinguirla de otra. */
const picture = async (page: Page, color: string) => ({
  name: `${color}.png`,
  mimeType: "image/png",
  buffer: Buffer.from(
    (
      await page.evaluate((paint) => {
        const sheet = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
        const pen = sheet.getContext("2d")!;
        pen.fillStyle = paint;
        pen.fillRect(0, 0, 40, 30);
        return sheet.toDataURL();
      }, color)
    ).split(",")[1]!,
    "base64"
  )
});

/** Alguien nuevo que capacita, con una capacitación suya de hoy. */
async function trainerToday(api: Api) {
  const trainer = await api.newPerson();
  await api.appoint(trainer, { roles: ["TEACHER"], permissions: ["TRAINING_RELEASE"] });
  const session = await api
    .as(trainer)
    .post<SessionDetail>("/sessions", { title: `Práctica ${tag()}`, startsAt: new Date().toISOString(), durationMin: 60, userIds: [] });
  return { trainer, session };
}

test("una foto que ya no se acepta se dice en todas las pantallas y se puede descartar", async ({ api, enter }) => {
  const { trainer, session } = await trainerToday(api);
  const page = await enter(trainer, `/gestion/sesiones/${session.id}`);
  await expect(page.getByRole("button", { name: /^Subir/ })).toBeVisible();
  await page.route(/localhost:4000/, (route) => route.abort("internetdisconnected"));
  await page.locator('input[type="file"]').last().setInputFiles(await picture(page, "green"));
  await expect(page.getByText("La foto quedó guardada en este teléfono.")).toBeVisible();
  await api.as(trainer).post(`/sessions/${session.id}/cancel`);
  await page.unroute(/localhost:4000/);
  await page.goto("/gestion/avisos");

  const strip = page.getByRole("alert").filter({ hasText: `No se mandó la foto de ${session.title}. Esta capacitación se canceló.` });
  await expect(strip).toBeVisible({ timeout: 30_000 });
  await strip.getByRole("button", { name: "Descartar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Descartar" }).click();
  await expect(strip).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(strip).toHaveCount(0);
});

test("en un teléfono compartido, quien entra no ve la foto que mandó la persona anterior", async ({ api, enter }) => {
  const [{ trainer, session }, guard] = [await trainerToday(api), await api.newPerson()];
  const page = await enter(trainer, `/gestion/sesiones/${session.id}`);
  await expect(page.getByRole("button", { name: /^Subir/ })).toBeVisible();
  const held = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const opening = indexedDB.open("tsc_fotos", 1);
          opening.onsuccess = () => {
            const count = opening.result.transaction("fotos").objectStore("fotos").count();
            count.onsuccess = () => {
              opening.result.close();
              resolve(count.result);
            };
          };
        })
    );
  // Llega a TSC, pero la respuesta tarda y mientras tanto entra alguien más.
  let answer = () => {};
  const slow = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/evidence$/, async (route) => {
    const response = await route.fetch({ url: `${API_URL}${new URL(route.request().url()).pathname}` });
    await slow;
    await route.fulfill({ response });
  });
  await page.locator('input[type="file"]').last().setInputFiles(await picture(page, "green"));
  await expect.poll(async () => (await api.as("admin").get<SessionDetail>(`/sessions/${session.id}`)).evidence).not.toBeNull();
  expect(await held()).toBe(1);

  await page.getByRole("button", { name: "Tu cuenta" }).click();
  await page.getByRole("menuitem", { name: "Salir" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salir" }).click();
  await page.getByLabel("Correo, celular o número de empleado").fill(guard.identifier);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/inicio$/);
  answer();
  await expect.poll(held).toBe(0);
  await expect(page.getByText("Evidencia guardada")).toHaveCount(0);
  await expect(page.getByText(session.title)).toHaveCount(0);
});

test("una foto tomada sin señal se manda sola aunque se cierre la app, y no quita la que alguien subió antes", async ({ api, enter }) => {
  const { session } = await sessionToday(api, ["Fabiola Foto"]);
  const path = `/gestion/sesiones/${session.id}`;
  const page = await enter("instructor", path);
  const photo = (color: string) => picture(page, color);
  const evidence = async () => (await api.as("instructor").get<SessionDetail>(`/sessions/${session.id}`)).evidence?.id ?? null;
  const field = page.locator('input[type="file"]').last();
  const held = page.getByText("La foto quedó guardada en este teléfono.");
  const goDark = () => page.route(/localhost:4000/, (route) => route.abort("internetdisconnected"));

  await expect(page.getByRole("button", { name: /^Subir/ })).toBeVisible();
  await goDark();
  await field.setInputFiles(await photo("green"));
  await expect(held).toBeVisible();
  // Se puede ir a otra pantalla sin que pregunte, y cerrar la app.
  await page.getByRole("link", { name: "Regresar" }).or(page.getByRole("link", { name: "Capacitación en sitio" })).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/gestion/avisos");
  expect(await evidence()).toBeNull();
  await page.unroute(/localhost:4000/);
  await expect(page.getByText(`Ya llegó la foto de ${session.title}.`)).toBeVisible({ timeout: 30_000 });
  const first = await evidence();
  expect(first).not.toBeNull();

  // Otra vez sin señal, pero mientras alguien más sube la suya desde otro lado.
  await page.goto(path);
  await expect(page.getByRole("img", { name: "Evidencia de la capacitación" })).toBeVisible();
  await goDark();
  await field.setInputFiles(await photo("blue"));
  await expect(held).toBeVisible();
  const { buffer, ...file } = await photo("red");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: file.mimeType }), file.name);
  const { token } = await api.sessionOf("instructor");
  await fetch(`${API_URL}/sessions/${session.id}/evidence`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
  const theirs = await evidence();
  expect(theirs).not.toBe(first);
  await page.unroute(/localhost:4000/);
  await expect(page.getByText("alguien subió otra evidencia")).toBeVisible({ timeout: 30_000 });
  expect(await evidence()).toBe(theirs);
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(page.getByText("Evidencia guardada")).toBeVisible();
  await expect.poll(evidence).not.toBe(theirs);
  await page.reload();
  await expect(page.getByRole("img", { name: "Evidencia de la capacitación" })).toBeVisible();
  await expect(held).toHaveCount(0);
});

test("en una capacitación cada quien hace lo que le toca: la cierra quien la imparte y quien no capacita solo mira", async ({ api, enter, browser }) => {
  const service = await api.newService({ managerIds: await Promise.all([idOf(api, "instructor"), idOf(api, "supervisor")]) });
  const { people, session } = await sessionToday(api, ["Elena Mira"], { serviceId: service.id });
  const listed = people[0]!.name;
  const stranger = (await invite(api, "Fermín Ajeno")).name;
  const path = `/gestion/sesiones/${session.id}`;
  const enterAside = async (account: Account, to: string) => {
    const context = await browser.newContext();
    await keepSession(context, await api.sessionOf(account));
    const aside = await context.newPage();
    await aside.goto(to);
    return aside;
  };

  const viewer = await enterAside("rh", path);
  await expect(viewer.getByRole("list", { name: "Invitados" }).getByText(listed)).toBeVisible();
  for (const name of ["Asistió", "Cerrar capacitación", "Cancelar capacitación"]) {
    await expect(viewer.getByRole("button", { name })).toHaveCount(0);
  }
  await viewer.goto("/gestion/sesiones");
  await expect(viewer.getByRole("heading", { level: 1, name: "Capacitación en sitio" })).toBeVisible();
  await expect(viewer.getByRole("link", { name: /Programar|Pasar lista/ })).toHaveCount(0);
  for (const closed of ["/gestion/refuerzos", "/gestion/sesiones/nueva"]) {
    await viewer.goto(closed);
    await expect(viewer.getByText("Tu cuenta no tiene acceso a esta parte")).toBeVisible();
  }
  await viewer.context().close();

  // Quien cuida el servicio pasa lista, y desde el principio sabe a quién le toca cerrarla.
  const page = await enter("supervisor", path);
  const dialog = page.getByRole("dialog");
  await expect(page.getByText("La cierra Mario Salas Rentería, que es quien la imparte.")).toBeVisible();
  await mark(page, listed, "Asistió").click();
  await saved(page);
  await expect(page.getByRole("button", { name: "Cerrar capacitación" })).toHaveCount(0);
  // El curso es de otra persona: no se lo puede dar a alguien de fuera, y se entera en el momento.
  await page.getByRole("button", { name: "Agregar a quien llegó" }).click();
  await dialog.getByRole("button", { name: "De cualquiera" }).click();
  await choose(dialog, "¿Quién llegó?", stranger);
  await dialog.getByRole("button", { name: "Agregar a 1 persona" }).click();
  await expect(dialog.getByRole("alert")).toContainText(`No se pudo agregar a ${stranger}`);
  await dialog.getByRole("button", { name: "Quitar de la lista" }).click();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  // Al final la dio quien pasó lista: la pone a su nombre y la cierra.
  await page.getByRole("button", { name: "La di yo" }).click();
  await dialog.getByRole("button", { name: "Sí, la di yo" }).click();
  await page.getByRole("button", { name: "Cerrar capacitación" }).click();
  await dialog.getByRole("button", { name: "Cerrar capacitación" }).click();
  await expect(page.getByRole("button", { name: "Corregir la lista" })).toBeVisible();

  const other = await enterAside("instructor", path);
  await expect(other.getByText(/Si la lista tiene un error, lo corrige Ernesto Vidal Soto\./)).toBeVisible();
  await expect(other.getByRole("button", { name: "Corregir la lista" })).toHaveCount(0);
  await other.context().close();

  // A un colaborador lo regresa a su inicio.
  const guard = await enterAside("guardia", "/gestion/asignaciones");
  await expect(guard).toHaveURL(/\/inicio$/);
  await guard.goto(path);
  await expect(guard).toHaveURL(/\/inicio$/);
  await guard.context().close();
});
