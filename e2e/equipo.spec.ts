/**
 * Quién puede qué: la superadministración nombra administradores, la administración nombra
 * instructores, y lo que se enciende o se apaga vale desde ese momento. Con más poder hay que
 * entrar otra vez, para que una sesión olvidada no se quede con él.
 */
import type { Browser, Page } from "@playwright/test";
import type { PermissionCatalog, StaffRow } from "../apps/api/src/contract";
import { expect, keepSession, type NewPerson, settled, tag, test, type Api } from "./support";

/** Otra persona, en su propio aparato, mientras la primera sigue en el suyo. */
async function enterAside(browser: Browser, person: NewPerson, path: string): Promise<Page> {
  const context = await browser.newContext();
  await keepSession(context, person.session);
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

const permissionsOf = async (api: Api, id: string) => (await api.as("super").get<StaffRow>(`/staff/${id}`)).permissions;
/** Lo que lee quien abre una pantalla que no le toca. */
const closedTo = (page: Page) => page.getByText("Tu cuenta no tiene acceso a esta parte");
const isOpenTo = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(closedTo(page)).toHaveCount(0);
};
const power = (page: Page, name: string) => page.getByRole("switch", { name });
/** `adds`: con permisos de más, a la persona se le cierra lo que tenía abierto. */
const save = async (page: Page, { adds }: { adds: boolean }) => {
  await page.getByRole("button", { name: "Guardar permisos" }).click();
  await expect(page.getByText(adds ? "se le va a pedir entrar otra vez, y ya con lo nuevo" : "Los cambios ya valen")).toBeVisible();
};
const wasClosed = async (page: Page) => {
  await page.reload();
  await expect(page.getByText("Tu sesión se cerró")).toBeVisible();
};

test("nombrar instructor a un colaborador le abre lo suyo, y cada vez que puede más entra otra vez", async ({ api, enter, browser }) => {
  const person = await api.newPerson({ name: `Noemí Capacita ${tag()}` });
  const forgotten = await enterAside(browser, person, "/inicio");
  const page = await enter("admin", "/gestion/instructores");
  await page.getByRole("button", { name: "Nombrar instructor" }).click();
  const dialog = page.getByRole("dialog");
  // Sin escoger nada no se nombra a nadie, y dice qué falta.
  await dialog.getByRole("button", { name: "Nombrar instructor" }).click();
  await expect(dialog.getByText("Escoge a la persona.")).toBeVisible();
  await dialog.getByLabel("¿Quién?").fill(person.name);
  await dialog.getByRole("button", { name: person.name }).click();
  await expect(dialog.getByText(person.identifier)).toBeVisible();
  await dialog.getByLabel("Supervisor de servicio").check();
  await expect(dialog.getByText("Noemí va a poder:")).toBeVisible();
  await dialog.getByRole("button", { name: "Nombrar instructor" }).click();

  await expect(page.getByRole("heading", { name: person.name })).toBeVisible();
  await expect(page.getByLabel("Supervisor de servicio")).toBeChecked();
  await expect(power(page, "Reforzar y liberar exámenes")).toBeChecked();
  await expect(power(page, "Crear cursos y exámenes")).not.toBeChecked();

  await wasClosed(forgotten);
  await forgotten.context().close();
  await api.enterAgain(person);
  const before = await enterAside(browser, person, "/gestion/cursos/nuevo");
  await expect(closedTo(before)).toBeVisible();

  await power(page, "Crear cursos y exámenes").check();
  await save(page, { adds: true });
  await wasClosed(before);
  await before.context().close();
  await api.enterAgain(person);
  const after = await enterAside(browser, person, "/gestion/cursos/nuevo");
  await isOpenTo(after);
  await after.context().close();
});

test("la superadministración da de alta a un administrador nuevo con lo que va a poder hacer", async ({ api, enter }) => {
  const name = `Olga Administra ${tag()}`;
  const page = await enter("super", "/gestion/equipo");
  await page.getByRole("button", { name: "Nombrar administrador" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Todavía no tiene cuenta" }).click();
  await page.getByLabel("Capital humano").check();
  await page.getByRole("button", { name: "Seguir con sus datos" }).click();
  await page.getByLabel("Nombre completo").fill(name);
  await page.getByLabel("Correo").fill(`prueba-${tag()}${tag()}@tsc.local`);
  await page.getByRole("button", { name: "Dar de alta" }).click();

  // Sale su enlace para entrar, y atrás ya está su ficha con la plantilla puesta.
  const access = page.getByRole("dialog", { name: "Acceso de Olga" });
  await expect(access.getByRole("img", { name: /^Código QR/ })).toBeVisible();
  await access.getByRole("button", { name: "Listo" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("Olga todavía no entra por primera vez")).toBeVisible();
  await expect(page.getByLabel("Capital humano")).toBeChecked();

  const { presets } = await api.as("super").get<PermissionCatalog>("/permissions");
  const id = new URL(page.url()).searchParams.get("ver")!;
  expect(new Set(await permissionsOf(api, id))).toEqual(new Set(presets.find((preset) => preset.label === "Capital humano")!.permissions));
});

test("quitar un permiso a un administrador le cierra esa pantalla sin que vuelva a entrar", async ({ api, enter, browser }) => {
  const person = await api.newPerson({ name: `Elsa Recorta ${tag()}` });
  await api.appoint(person, { roles: ["STUDENT", "ADMIN"] });
  const aside = await enterAside(browser, person, "/gestion/bitacora");
  await isOpenTo(aside);

  const page = await enter("super", `/gestion/equipo?ver=${person.id}`);
  await expect(page.getByLabel("Administración completa")).toBeChecked();
  await power(page, "Consultar la bitácora").uncheck();
  // Ya no es ninguna plantilla.
  await expect(page.getByLabel("Administración completa")).not.toBeChecked();
  await save(page, { adds: false });

  await aside.reload();
  await settled(aside);
  await expect(closedTo(aside)).toBeVisible();
  await aside.context().close();
});

test("quien administra a medias solo mueve los permisos que tiene, y los demás se quedan como estaban", async ({ api, browser }) => {
  const [boss, teacher] = [await api.newPerson({ name: `Rita Media ${tag()}` }), await api.newPerson({ name: `Saúl Instruye ${tag()}` })];
  await api.appoint(boss, { roles: ["ADMIN"], permissions: ["INSTRUCTORS_MANAGE", "PEOPLE_VIEW", "ASSIGNMENTS_MANAGE"] });
  await api.appoint(teacher, { roles: ["STUDENT", "TEACHER"], permissions: ["COURSES_CREATE", "CERTIFICATES_ISSUE", "PEOPLE_VIEW"] });

  const page = await enterAside(browser, boss, `/gestion/instructores?ver=${teacher.id}`);
  await expect(power(page, "Ver expedientes")).toBeChecked();
  await expect(power(page, "Emitir y revocar constancias")).toHaveCount(0);
  await expect(page.getByText("También tiene permisos que tú no puedes cambiar")).toBeVisible();
  await power(page, "Asignar cursos").check();
  await save(page, { adds: true });
  expect(new Set(await permissionsOf(api, teacher.id))).toEqual(
    new Set(["COURSES_CREATE", "CERTIFICATES_ISSUE", "PEOPLE_VIEW", "ASSIGNMENTS_MANAGE"])
  );
  await page.context().close();
});

test("al nombrar administrador a un instructor no pierde lo que ya podía hacer, y se le puede quitar", async ({ api, enter }) => {
  const person = await api.newPerson({ name: `Abel Doble ${tag()}` });
  await api.as("super").put(`/people/${person.id}/roles`, { roles: ["TEACHER"] });
  const page = await enter("super", "/gestion/equipo");
  await page.getByRole("button", { name: "Nombrar administrador" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("¿Quién?").fill(person.name);
  await dialog.getByRole("button", { name: person.name }).click();
  await dialog.getByLabel("Solo consulta").check();
  await dialog.getByRole("button", { name: "Nombrar administrador" }).click();
  await expect(page.getByRole("heading", { name: person.name })).toBeVisible();
  const permissions = await permissionsOf(api, person.id);
  expect(permissions).toEqual(expect.arrayContaining(["COURSES_CREATE", "TRAINING_RELEASE", "AUDIT_VIEW"]));

  await page.getByRole("button", { name: `Más acciones para ${person.name}` }).click();
  await page.getByRole("menuitem", { name: "Quitar como administrador" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Quitar como administrador" }).click();
  await expect(page.getByRole("heading", { name: "Administradores" })).toBeVisible();
  await expect(page.getByRole("link", { name: person.name })).toHaveCount(0);
  expect((await api.as("super").get<StaffRow>(`/staff/${person.id}`)).roles).toEqual(["TEACHER"]);
});

test("las preguntas de evaluación se agregan, se apagan y se quitan", async ({ enter }, { project }) => {
  test.skip(project.name === "telefono", "Las preguntas son las mismas para todos: dos pruebas a la vez se pisarían.");
  const prompt = `¿Llegó puntual a la capacitación ${tag()}?`;
  const page = await enter("admin", "/gestion/instructores?vista=preguntas");
  const last = page.getByRole("group", { name: /^Pregunta \d+$/ }).last();
  await page.getByRole("button", { name: "Agregar pregunta" }).click();
  await last.getByLabel("Pregunta", { exact: true }).fill(prompt);
  await last.getByLabel("Se contesta").selectOption({ label: "Sí o no" });
  // Apagada: así no le sale a nadie mientras corren las demás pruebas.
  await last.getByRole("switch", { name: "En uso" }).uncheck();
  await page.getByRole("button", { name: "Guardar preguntas" }).click();
  await expect(page.getByText("Preguntas guardadas.")).toBeVisible();

  await page.reload();
  await settled(page);
  await expect(last.getByLabel("Pregunta", { exact: true })).toHaveValue(prompt);
  await expect(last.getByRole("switch", { name: "En uso" })).not.toBeChecked();
  await last.getByRole("button", { name: /^Quitar la pregunta/ }).click();
  await page.getByRole("button", { name: "Guardar preguntas" }).click();
  await expect(page.getByText("Preguntas guardadas.").first()).toBeVisible();
  await expect(last.getByLabel("Pregunta", { exact: true })).not.toHaveValue(prompt);
});
