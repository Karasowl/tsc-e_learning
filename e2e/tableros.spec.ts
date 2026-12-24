/**
 * Lo que se decide mirando: qué atender hoy, cómo va la capacitación y quién hizo qué. Que cada
 * número abra la lista de la que habla, y que lo que se baja sea lo mismo que se está viendo.
 */
import type { Page } from "@playwright/test";
import type { AuditRow, Page as PageOf, ReinforcementRow, SuperadminDashboard } from "../apps/api/src/contract";
import { type Api, expect, type NewPerson, settled, tag, test } from "./support";

/** Alguien recién nombrado para dar cursos, todavía sin nada a su cargo. */
async function newTeacher(api: Api, name: string): Promise<NewPerson> {
  const person = await api.newPerson({ name: `${name} ${tag()}` });
  await api.appoint(person, {
    roles: ["STUDENT", "TEACHER"],
    permissions: ["ASSIGNMENTS_MANAGE", "TRAINING_RELEASE", "PEOPLE_VIEW", "COURSES_CREATE"]
  });
  return person;
}

const heading = (page: Page, name: string | RegExp, level = 1) => page.getByRole("main").getByRole("heading", { level, name });
/** En el teléfono los filtros abren en su ventana. */
async function setFilters(page: Page, change: (scope: Pick<Page, "getByRole">) => Promise<void>) {
  const button = page.getByRole("button", { name: /^Filtros/ });
  if (!(await button.isVisible())) {
    return change(page);
  }
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Filtros" });
  await change(dialog);
  await dialog.getByRole("button", { name: "Ver resultados" }).click();
}

test("un pendiente abre la lista de la que habla, y al resolverse deja de salir", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1, questions: 2 });
  const boss = await newTeacher(api, "Amparo Atiende");
  const guard = await api.newPerson({ name: `Hilario Reprueba ${tag()}`, courseIds: [course.id] });
  const service = await api.newService({ managerIds: [boss.id], userIds: [guard.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course, 0);

  const page = await enter(boss, "/gestion");
  await expect(heading(page, "Hola, Amparo")).toBeVisible();
  const pending = page.getByRole("list", { name: "Urgente" }).getByRole("link", { name: /^Por reforzar/ });
  await expect(pending).toContainText("1");
  await expect(page.getByRole("list", { name: "Tus servicios" })).toContainText(service.name);
  await pending.click();
  await expect(heading(page, "Refuerzos")).toBeVisible();
  await expect(page.getByRole("link", { name: guard.name })).toBeVisible();
  await page.goBack();
  await expect(pending).toBeVisible();

  const [{ id }] = (await api.as(boss).get<PageOf<ReinforcementRow>>(`/reinforcements?search=${encodeURIComponent(guard.name)}`)).items as [ReinforcementRow];
  await api.as(boss).post(`/reinforcements/${id}/release`, { method: "EN_SITIO" });
  await page.reload();
  await settled(page);
  await expect(page.getByRole("list", { name: "Tus servicios" })).toContainText(service.name);
  await expect(pending).toHaveCount(0);
});

test("una dirección mal escrita enseña la lista o dice cómo quitar el filtro", async ({ enter }) => {
  const page = await enter("admin", "/gestion/cursos?page=abc");
  await expect(page.getByRole("table", { name: "Cursos" })).toBeVisible();
  await page.goto("/gestion/cursos?status=NADA");
  await expect(page.getByText("Ese filtro no existe")).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Quitar filtros" }).last().click();
  await expect(page.getByRole("table", { name: "Cursos" })).toBeVisible();
  await expect(page).toHaveURL(/\/gestion\/cursos$/);
});

test("quien acaba de ser nombrado ve por dónde empezar, y no entra a la bitácora", async ({ api, enter }) => {
  const page = await enter(await newTeacher(api, "Fermín Estrena"), "/gestion");
  await expect(heading(page, "Empieza por aquí", 2)).toBeVisible();
  await expect(page.getByRole("link", { name: /^Arma tu primer curso/ })).toHaveAttribute("href", "/gestion/cursos/nuevo");
  await expect(page.getByRole("main")).not.toContainText(/NaN|null|undefined|\b0%/);

  await page.goto("/gestion/reportes");
  await settled(page);
  await expect(page.getByText("Todavía no hay cursos asignados")).toBeVisible();
  await expect(page.getByRole("button", { name: "Descargar en Excel" })).toBeDisabled();

  await page.goto("/gestion/bitacora");
  await expect(page.getByText("Tu cuenta no tiene acceso a esta parte")).toBeVisible();
});

test("la superadministración ve además clientes, instructores y si la app funciona", async ({ api, enter }) => {
  const page = await enter("super", "/gestion");
  for (const name of ["Qué atender hoy", "Cómo vamos", "Servicios", "Clientes", "Instructores", "Cuánta gente usa la app", "Cómo está funcionando la app"]) {
    await expect(heading(page, name, 2)).toBeVisible();
  }
  await expect(page.getByText(/después de emitirse/)).toHaveCount(0);

  // Una constancia que alguien cambió no se puede provocar desde la app: se simula la respuesta.
  const board = await api.as("super").get<SuperadminDashboard>("/dashboard/superadmin");
  board.status.certificates.altered = 2;
  await page.route("**/dashboard/superadmin", (route) => route.fulfill({ json: board, headers: { "access-control-allow-origin": "*" } }));
  await page.reload();
  await settled(page);
  await expect(page.getByText("2 constancias cambiaron después de emitirse")).toBeInViewport();
  await expect(page.getByRole("list", { name: "Cómo está funcionando la app" })).toContainText("Revisar hoy");
});

test("administración ve la operación completa, sin lo que es solo de la dirección", async ({ enter }) => {
  const page = await enter("rh", "/gestion");
  await expect(heading(page, "Servicios", 2)).toBeVisible();
  await expect(heading(page, "Lo último que pasó", 2)).toBeVisible();
  for (const name of ["Instructores", "Cuánta gente usa la app", "Cómo está funcionando la app"]) {
    await expect(heading(page, name, 2)).toHaveCount(0);
  }
  await expect(page.getByRole("link", { name: "Ver la bitácora" })).toHaveCount(0);
});

test("el Excel trae lo mismo que se está viendo, y dos toques lo bajan una sola vez", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1, questions: 2 });
  const names = ["Consuelo Acredita", "Librado Reprueba", "Rufina Empieza"];
  const people = await Promise.all(names.map((name) => api.newPerson({ name: `${name} ${tag()}`, courseIds: [course.id] })));
  const [done, failed, idle] = people as [NewPerson, NewPerson, NewPerson];
  const service = await api.newService({ userIds: people.map((person) => person.id) });
  for (const [person, right] of [[done, 2], [failed, 0]] as const) {
    await api.finishLessons(person, course);
    await api.takeExam(person, course, right);
  }

  const page = await enter("admin", "/gestion/reportes");
  const table = page.getByRole("table");
  await setFilters(page, async (scope) => {
    await scope.getByRole("combobox", { name: "Servicio" }).selectOption(service.id);
    await scope.getByRole("combobox", { name: "Curso" }).selectOption(course.id);
  });
  await expect(page.getByText("1 de 3 cursos asignados")).toBeVisible();
  await expect(table).toContainText(idle.name);
  await page.getByRole("group", { name: "Estado" }).getByRole("button", { name: "Acreditadas 1" }).click();
  await expect(table.getByRole("link")).toHaveCount(1);

  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar en Excel" }).dblclick();
  await file;

  // Abrir a la persona y volver no pierde los filtros. La ficha los quita.
  await table.getByRole("link", { name: done.name }).click();
  await expect(heading(page, new RegExp(done.name))).toBeVisible();
  await page.goBack();
  await expect(table.getByRole("link")).toHaveCount(1);
  await page.getByRole("button", { name: `Quitar el filtro ${course.title}` }).click();
  await page.getByRole("group", { name: "Estado" }).getByRole("button", { name: /^Todas/ }).click();
  await expect(table.getByRole("link", { name: failed.name }).first()).toBeVisible();

  const { items } = await api.as("admin").get<PageOf<AuditRow>>(`/audit?action=REPORT_EXPORTED&search=${encodeURIComponent(service.name)}`);
  expect(items.map((row) => row.summary)).toEqual([
    `Descargó el reporte de capacitación con 1 renglón. Curso: ${course.title}. Servicio: ${service.name}. Estado: Acreditado.`
  ]);
});

test("las fechas se escriben a mano sin que se borren, y al revés dice qué corregir", async ({ api, enter }) => {
  const course = await api.newCourse({ lessons: 1 });
  const guard = await api.newPerson({ name: `Teodoro Fechas ${tag()}`, courseIds: [course.id] });
  const page = await enter("admin", `/gestion/reportes?courseId=${course.id}`);
  const row = page.getByRole("table").getByRole("link", { name: guard.name });
  await expect(row).toBeVisible();
  await setFilters(page, async (scope) => {
    await scope.getByRole("combobox", { name: "Fechas" }).selectOption("Otras fechas");
    // Mismo día y mes: el navegador acomoda la fecha según el idioma del aparato.
    await scope.getByRole("textbox", { name: "Hasta" }).pressSequentially("01012026");
    await scope.getByRole("textbox", { name: "Desde" }).fill("2026-02-28");
    await expect(scope.getByRole("alert").filter({ hasText: "Tiene que ir después de la primera." })).toBeVisible();
  });
  // Quedó lo último que sí tenía sentido: hasta el 1 de enero, cuando todavía no se le asignaba.
  await expect(page.getByText("Nadie coincide con esos filtros")).toBeVisible();
  await page.getByRole("button", { name: "Quitar el filtro Hasta el 1 ene 2026" }).click();
  await expect(row).toBeVisible();
});

test("la bitácora encuentra lo que alguien hizo, lo abre, y al volver sigue donde iba", async ({ api, enter }) => {
  const mark = tag();
  const { person } = await api.invite({ name: `Eulalia Anotación ${mark}` });
  const page = await enter("admin", "/gestion/bitacora");
  // Sin acentos y con las palabras en otro orden.
  await page.getByRole("searchbox", { name: "Buscar en la bitácora" }).fill(`${mark} anotacion`);
  const row = page.getByRole("list", { name: "Hoy" }).getByRole("link", { name: `Dio de alta a ${person.name}` });
  await expect(row).toContainText("Karla Mora Escalante");
  await expect(row).toContainText("Alta de persona");
  await setFilters(page, async (scope) => {
    await scope.getByRole("combobox", { name: "Qué hizo" }).selectOption("Alta de persona");
  });
  await row.click();
  await expect(heading(page, new RegExp(person.name))).toBeVisible();
  await page.goBack();
  await expect(row).toBeVisible();
  await expect(page.getByRole("button", { name: "Quitar el filtro Alta de persona" })).toBeVisible();
});

test("sin señal no se enseña una lista con los filtros de otra, y al volver se carga sola", async ({ api, enter, context }) => {
  const course = await api.newCourse({ lessons: 1 });
  const [first, second] = await Promise.all(["Ofelia Primera", "Ramiro Segundo"].map((name) => api.newPerson({ name: `${name} ${tag()}`, courseIds: [course.id] })));
  const page = await enter("admin", `/gestion/reportes?courseId=${course.id}`);
  const rows = page.getByRole("table").getByRole("link");
  await expect(rows).toHaveCount(2);

  await context.setOffline(true);
  await page.getByRole("searchbox", { name: "Buscar persona o curso" }).fill(second!.name);
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.getByText(first!.name)).toHaveCount(0);

  await context.setOffline(false);
  await expect(rows).toHaveCount(1, { timeout: 30_000 });
  await expect(rows).toContainText(second!.name);
});
