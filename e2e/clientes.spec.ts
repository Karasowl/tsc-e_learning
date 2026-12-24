/**
 * Clientes, sus servicios y el reporte que recibe cada uno: quién está listo para trabajar en un
 * lugar, a quién le falta qué, y que al cliente le llegue solo lo que se decidió contarle.
 */
import type { Page } from "@playwright/test";
import type { ClientReportDetail, ClientReportInput, PersonFile, ServiceDetail } from "../apps/api/src/contract";
import { type Api, expect, type NewCourse, type NewPerson, settled, tag, test } from "./support";

const DAY = 86_400_000;

/** Un servicio con alguien listo y alguien que reprobó el único curso que se pide ahí. */
async function placeWithHistory(api: Api): Promise<{ service: ServiceDetail; ready: NewPerson; failed: NewPerson; course: NewCourse }> {
  const course = await api.newCourse({ lessons: 1, questions: 2 });
  const ready = await api.newPerson({ name: `Eulalia Lista ${tag()}` });
  const failed = await api.newPerson({ name: `Fermín Repasa ${tag()}` });
  const service = await api.newService({ courseIds: [course.id], userIds: [ready.id, failed.id] });
  for (const [person, right] of [[ready, 2], [failed, 0]] as const) {
    await api.finishLessons(person, course);
    await api.takeExam(person, course, right);
  }
  return { service, ready, failed, course };
}

const newReport = (api: Api, service: ServiceDetail) =>
  api.as("admin").post<ClientReportDetail>("/client-reports", {
    clientId: service.client?.id ?? null,
    serviceId: service.id,
    title: `Capacitación, ${service.name}`,
    from: new Date(Date.now() - 30 * DAY).toISOString(),
    to: new Date().toISOString(),
    options: {
      summary: true,
      courses: true,
      people: true,
      scores: false,
      certificates: true,
      topics: true,
      sessions: true,
      pending: false,
      pendingNames: false,
      activeOnly: true
    }
  } satisfies ClientReportInput);

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const tab = (page: Page, name: RegExp) => page.getByRole("tab", { name });
/** El menú se cierra si la página se mueve, y el navegador la mueve para alcanzar el botón: se vuelve a abrir. */
const choose = (page: Page, menu: string, item: string) =>
  expect(async () => {
    await page.getByRole("button", { name: menu }).click();
    await page.getByRole("menuitem", { name: item }).click({ timeout: 1_000 });
  }).toPass();

test("un cliente nuevo queda con su servicio, su gente y el curso que se les pide", async ({ api, enter }) => {
  const [client, place] = [`Grupo Alta ${tag()}`, `Planta Alta ${tag()}`];
  const [guard, course] = [await api.newPerson({ name: `Ramiro Alta ${tag()}` }), await api.newCourse({ lessons: 1 })];

  const page = await enter("admin", "/gestion/clientes");
  await page.getByRole("button", { name: "Cliente nuevo" }).click();
  await page.getByLabel("Nombre del cliente").fill(client);
  await page.getByRole("button", { name: "Guardar cliente" }).dblclick();
  await expect(heading(page, client)).toBeVisible();

  await page.getByRole("button", { name: "Agregar servicio" }).click();
  await page.getByLabel("Nombre del servicio").fill(place);
  await page.getByRole("button", { name: "Guardar servicio" }).click();
  await expect(heading(page, place)).toBeVisible();

  await page.getByRole("button", { name: "Agregar personas" }).click();
  await page.getByLabel("¿A quién?").fill(guard.name);
  await page.getByRole("dialog").getByRole("button", { name: guard.name }).click();
  await page.getByRole("button", { name: "Agregar al servicio" }).click();
  await expect(page.getByText("Sin cursos que pedirle")).toBeVisible();

  await tab(page, /Cursos/).click();
  await page.getByRole("button", { name: "Agregar curso" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("¿Qué curso?").fill(course.title);
  await dialog.getByRole("button", { name: course.title }).click();
  await expect(dialog.getByText("Le toca a la única persona que trabaja aquí.")).toBeVisible();
  await dialog.getByRole("button", { name: "Agregar curso" }).click();
  await tab(page, /Personas/).click();
  await expect(page.getByRole("row", { name: guard.name })).toContainText(`Le falta 1 curso${course.title}`);

  // Todavía no tiene consignas: la lista de los que faltan abre con él, y sin los que ya las tienen.
  await page.goto("/gestion/servicios?consignas=MISSING");
  await settled(page);
  await expect(page.getByRole("link", { name: place })).toBeVisible();
  await expect(page.getByRole("link", { name: "Planta Nevado" })).toHaveCount(0);
});

test("quien ya trabaja en otro lugar se cambia o queda en los dos, según se decida", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1 });
  const moves = await api.newPerson({ name: `Ofelia Cambia ${tag()}` });
  const stays = await api.newPerson({ name: `Librado Alterna ${tag()}` });
  const before = await api.newService({ courseIds: [course.id], userIds: [moves.id, stays.id] });
  const after = await api.newService();

  const page = await enter("admin", `/gestion/servicios/${after.id}`);
  const add = async (person: NewPerson, answer: string) => {
    await page.getByRole("button", { name: "Agregar personas" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("¿A quién?").fill(person.name);
    await dialog.getByRole("button", { name: person.name }).click();
    await dialog.getByRole("button", { name: "Agregar al servicio" }).click();
    await expect(dialog.getByText("Escoge qué va a pasar con su otro servicio.")).toBeVisible();
    await dialog.getByLabel(answer).check();
    await dialog.getByRole("button", { name: "Agregar al servicio" }).click();
    await expect(page.getByRole("row", { name: person.name })).toBeVisible();
  };
  await add(moves, `Se cambia a ${after.name}`);
  await add(stays, "Trabaja en los dos");

  await page.goto(`/gestion/servicios/${before.id}`);
  await settled(page);
  await expect(page.getByRole("row", { name: stays.name })).toContainText("Le falta 1 curso");
  await expect(page.getByText(moves.name)).toHaveCount(0);
});

test("para cubrir una falta sale quien ya tiene los cursos, con su teléfono a la mano", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1, questions: 2 });
  const phone = `722${tag()}${tag()}`.slice(0, 10);
  const cover = await api.newPerson({ name: `Consuelo Cubre ${tag()}`, phone, courseIds: [course.id] });
  await api.finishLessons(cover, course);
  await api.takeExam(cover, course);
  await api.newService({ userIds: [cover.id] });
  const short = await api.newService({ courseIds: [course.id] });

  const page = await enter("admin", `/gestion/servicios/${short.id}`);
  await tab(page, /Quién puede cubrir/).click();
  // Es la única que tiene todo, así que sale entre las primeras sin buscarla.
  await expect(page.getByRole("row", { name: cover.name })).toContainText("Tiene todo");
  await expect(page.getByRole("link", { name: `Llamar a ${cover.name}` })).toHaveAttribute("href", `tel:+52${phone}`);
  await page.getByRole("button", { name: `Agregar a ${cover.name}` }).click();
  await page.getByLabel("Trabaja en los dos").check();
  await page.getByRole("button", { name: "Agregar al servicio" }).click();

  await tab(page, /Personas/).click();
  await expect(page.getByRole("row", { name: cover.name })).toContainText("Listo");
  await expect(page.getByText("listo para trabajar aquí. No falta nadie.")).toBeVisible();
});

test("el supervisor lleva a su gente, pero no edita el servicio ni entra a clientes", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1 });
  const boss = await api.newPerson({ name: `Amparo Supervisa ${tag()}` });
  const guard = await api.newPerson({ name: `Hilario Releva ${tag()}` });
  await api.as("super").put(`/people/${boss.id}/roles`, { roles: ["STUDENT", "TEACHER"] });
  await api.as("super").put(`/staff/${boss.id}/permissions`, { permissions: ["ASSIGNMENTS_MANAGE", "TRAINING_RELEASE", "PEOPLE_VIEW"] });
  const service = await api.newService({ managerIds: [boss.id], courseIds: [course.id], userIds: [guard.id] });

  const page = await enter(boss, "/gestion/servicios");
  await expect(page.getByRole("link", { name: "Planta Nevado" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Servicio nuevo" })).toHaveCount(0);
  await page.getByRole("link", { name: service.name }).click();
  await expect(heading(page, service.name)).toBeVisible();
  await expect(page.getByRole("button", { name: "Más acciones" })).toHaveCount(0);

  await choose(page, `Acciones de ${guard.name}`, "Quitar del servicio");
  const question = page.getByRole("dialog");
  await expect(question).toContainText(`Lo que tiene pendiente queda en pausa: ${course.title}.`);
  await question.getByRole("button", { name: "Quitar del servicio" }).click();
  await expect(page.getByText("Todavía no trabaja nadie aquí")).toBeVisible();

  // A quien trabaja en un servicio que lleva otra persona lo puede compartir, pero no sacarlo de allá.
  const [borrowed, elsewhere] = [await api.newPerson({ name: `Leonor Presta ${tag()}` }), `Garita ajena ${tag()}`];
  await api.newService({ name: elsewhere, userIds: [borrowed.id] });
  await page.getByRole("button", { name: "Agregar personas" }).first().click();
  const adding = page.getByRole("dialog");
  await adding.getByLabel("¿A quién?").fill(borrowed.name);
  await adding.getByRole("button", { name: borrowed.name }).click();
  await expect(adding).toContainText(`${borrowed.name} se queda también en ${elsewhere}`);
  await expect(adding.getByRole("radio")).toHaveCount(0);
  await adding.getByRole("button", { name: "Agregar al servicio" }).click();
  await expect(page.getByRole("button", { name: `Acciones de ${borrowed.name}` })).toBeVisible();
  expect((await api.as("admin").get<PersonFile>(`/people/${borrowed.id}`)).services.filter((row) => !row.endedAt)).toHaveLength(2);

  await page.goto("/gestion/clientes");
  await expect(page.getByText("Tu cuenta no tiene acceso a esta parte")).toBeVisible();
});

test("archivar a un cliente archiva sus servicios, y activarlo los regresa", async ({ api, enter }) => {
  const guard = await api.newPerson({ name: `Rufina Espera ${tag()}` });
  const service = await api.newService({ userIds: [guard.id] });
  const page = await enter("admin", `/gestion/clientes/${service.client!.id}`);
  await choose(page, "Más acciones", "Archivar cliente");
  const question = page.getByRole("dialog");
  await expect(question).toContainText(`También se archiva su servicio: ${service.name}.`);
  await question.getByRole("button", { name: "Archivar cliente" }).click();
  await expect(page.getByText("Este cliente está archivado")).toBeVisible();
  await expect(page.getByRole("list", { name: "Servicios archivados" })).toContainText(service.name);

  await page.getByRole("button", { name: "Activar cliente" }).click();
  await expect(page.getByRole("list", { name: "Servicios", exact: true })).toContainText(service.name);
  await expect(page.getByText("Este cliente está archivado")).toHaveCount(0);
});

test("lo que se deja apagado en un reporte no sale en la hoja ni queda guardado", async ({ api, enter }) => {
  const { service, ready, failed } = await placeWithHistory(api);
  const page = await enter("rh", `/gestion/reportes/clientes/nuevo?serviceId=${service.id}&periodo=actual`);
  const sheet = page.getByRole("article");
  await expect(sheet).toContainText(failed.name);
  await expect(sheet).toContainText("50%");
  await expect(sheet).not.toContainText("Calificación");
  await expect(sheet).not.toContainText("Seguimiento");

  await page.getByRole("switch", { name: /^Lista de colaboradores/ }).uncheck();
  await expect(sheet).not.toContainText(failed.name);
  // Lo delicado pide confirmarlo, y sin la lista de colaboradores tampoco puede llevar nombres.
  await page.getByRole("switch", { name: /^Seguimiento/ }).click();
  await page.getByRole("button", { name: "Incluir seguimiento" }).click();
  await expect(sheet).toContainText("1 colaborador por reforzar");
  await expect(page.getByRole("switch", { name: /^Nombres en el seguimiento/ })).toBeDisabled();
  await page.getByRole("button", { name: "Guardar reporte" }).click();

  await expect(heading(page, /^Reporte para/)).toBeVisible();
  await expect(sheet).toContainText("1 colaborador por reforzar");
  const saved = JSON.stringify(await api.as("rh").get<ClientReportDetail>(`/client-reports/${page.url().split("/").pop()}`));
  for (const person of [ready, failed]) {
    await expect(page.getByText(person.name)).toHaveCount(0);
    expect(saved).not.toContain(person.name);
  }
  expect(saved).not.toMatch(/"(averageScore|scorePercent)":\d/);
});

test("sin señal no se pierde lo escrito en un reporte, y salir a medias pregunta antes", async ({ api, enter, context }) => {
  const service = await api.newService({ userIds: [(await api.newPerson({ name: `Teodoro Sigue ${tag()}` })).id] });
  const words = `Este mes reforzamos el control de accesos ${tag()}.`;
  const page = await enter("admin", `/gestion/reportes/clientes/nuevo?serviceId=${service.id}&periodo=actual`);
  await page.getByLabel("Mensaje al cliente").fill(words);
  // Mismo día y mes: el navegador acomoda la fecha según el idioma del aparato.
  await page.getByRole("button", { name: "Otras fechas" }).click();
  await page.getByLabel("Desde").pressSequentially("11112025");
  await page.getByLabel("Hasta").pressSequentially("12122025");
  await expect(page.getByRole("article")).toContainText("del 11 de noviembre al 12 de diciembre de 2025");
  await expect(page.getByRole("article")).toContainText(words);

  await context.setOffline(true);
  await page.getByRole("button", { name: "Guardar reporte" }).click();
  await expect(page.getByText("No pudimos conectar. Revisa tu señal e inténtalo otra vez.")).toBeVisible();
  await context.setOffline(false);

  await page.getByRole("main").getByRole("link", { name: "Reportes a clientes" }).click();
  await page.getByRole("dialog", { name: "¿Salir sin guardar?" }).getByRole("button", { name: "Seguir aquí" }).click();
  await page.getByRole("button", { name: "Guardar reporte" }).dblclick();
  await expect(heading(page, /^Reporte para/)).toBeVisible();
  await expect(page.getByRole("article")).toContainText(words);

  await page.getByRole("main").getByRole("link", { name: "Reportes a clientes" }).click();
  await expect(page.getByRole("link", { name: service.name })).toHaveCount(1);
});

test("un reporte mandado dice cuándo y por dónde, y el cliente ya no sale sin reporte", async ({ api, enter }) => {
  const service = await api.newService({ userIds: [(await api.newPerson({ name: `Amparo Recibe ${tag()}` })).id] });
  const client = service.client!;
  await api.as("admin").put(`/clients/${client.id}`, { name: client.name, contactPhone: "722 000 0911" });
  const report = await newReport(api, service);

  const page = await enter("rh", `/gestion/reportes/clientes/${report.id}`);
  await expect(page.getByRole("link", { name: "Abrir WhatsApp" })).toHaveAttribute("href", /wa\.me\/527220000911\?text=/);
  await page.getByRole("button", { name: "Marcar como mandado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Marcar como mandado" }).click();
  await expect(dialog.getByText("Escoge por dónde se mandó.")).toBeVisible();
  await dialog.getByLabel("WhatsApp").check();
  await dialog.getByRole("button", { name: "Marcar como mandado" }).dblclick();
  await expect(page.getByText(/^El .+ de 20\d\d, por WhatsApp\.$/)).toBeVisible();

  await page.goto(`/gestion/clientes/${client.id}`);
  await settled(page);
  await expect(page.getByText("Se le mandó ese día")).toBeVisible();
  await expect(page.getByRole("list", { name: "Reportes" })).toContainText("Mandado");
});
