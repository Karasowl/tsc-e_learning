/**
 * Colaboradores: que cada quien quede bien de alta y pueda entrar, que un cambio diga antes lo que
 * va a provocar, y que la ruta de puestos sirva para subir a quien ya está listo.
 */
import type { Browser, Page } from "@playwright/test";
import type { JobProfile, MyCertificates, Page as Paged, PermissionCatalog, PersonFile, PersonRow } from "../apps/api/src/contract";
import { type Api, expect, keepSession, type NewPerson, PASSWORD, settled, tag, test } from "./support";

/** Cinco letras que no se repiten entre pruebas: el nombre de una persona no lleva cifras. */
const letters = () => [...tag()].map((digit) => "bcdfglmnrs"[Number(digit)]).join("");
/** Un celular que nadie más tiene. */
const newPhone = () => `55${tag()}${tag()}`.slice(0, 10);
const spaced = (phone: string) => `${phone.slice(0, 2)} ${phone.slice(2, 6)} ${phone.slice(6)}`;

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const rowOf = (page: Page, name: string) => page.getByRole("row", { name });
const search = (page: Page) => page.getByRole("searchbox");
const closedTo = (page: Page) => page.getByText("Tu cuenta no tiene acceso a esta parte");
/** El menú se cierra si la página se mueve, y el navegador la mueve para alcanzar el botón: se vuelve a abrir. */
const choose = (page: Page, person: { name: string }, item: string) =>
  expect(async () => {
    await page.getByRole("button", { name: `Más acciones para ${person.name}` }).click();
    await page.getByRole("menuitem", { name: item }).click({ timeout: 1_000 });
  }).toPass();

/** La misma persona de la que se habla, en su propio teléfono. */
async function enterAside(browser: Browser, person: NewPerson, path: string): Promise<Page> {
  const context = await browser.newContext();
  await keepSession(context, person.session);
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

const newProfile = (api: Api, name: string, level: number, courseIds: string[]) =>
  api.as("admin").post<JobProfile>("/job-profiles", { name, level, courseIds });
/** Deja la ruta como estaba para las demás pruebas. */
const retire = (api: Api, { id, name, level }: JobProfile) => api.as("admin").put(`/job-profiles/${id}`, { name, level, courseIds: [], active: false });

test("da de alta a quien no tiene correo, le manda su enlace y con él entra", async ({ enter, browser }) => {
  const [name, phone] = [`Tomás Enlace ${letters()}`, newPhone()];
  const page = await enter("rh", "/gestion/personas");
  await search(page).fill(name);
  await expect(page.getByText(`Nadie coincide con "${name}"`)).toBeVisible();
  // Lo que se buscó ya sale escrito.
  await page.getByRole("button", { name: "Dar de alta" }).last().click();
  const form = page.getByRole("dialog", { name: "Dar de alta" });
  await expect(form.getByLabel("Nombre completo")).toHaveValue(name);
  await form.getByLabel("Celular").fill(spaced(phone));
  await form.getByRole("button", { name: "Dar de alta" }).dblclick();

  const access = page.getByRole("dialog", { name: "Acceso de Tomás" });
  const whatsapp = new URL((await access.getByRole("link", { name: "Mandar por WhatsApp" }).getAttribute("href"))!);
  expect(whatsapp.pathname).toBe(`/52${phone}`);
  const link = new URL(/https?:\/\/\S+/.exec(whatsapp.searchParams.get("text")!)![0]);
  await access.getByRole("button", { name: "Listo" }).click();

  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto(link.pathname);
  await theirs.getByLabel("Tu contraseña nueva").fill(PASSWORD);
  await theirs.getByRole("button", { name: "Activar mi cuenta" }).click();
  await expect(theirs).toHaveURL(/\/inicio$/);
  await theirs.context().close();

  // Fueron dos toques y es una sola alta. También se encuentra por su celular.
  await search(page).fill(spaced(phone));
  await expect(rowOf(page, name)).toContainText("Activa");
  await expect(page.getByText("1 persona", { exact: true })).toBeVisible();

  // Con el mismo celular no se hace otra cuenta: dice de quién es y lleva a ella.
  await page.getByRole("button", { name: "Dar de alta" }).click();
  await form.getByLabel("Nombre completo").fill("Alguien Más");
  await form.getByLabel("Celular").fill(phone);
  await form.getByRole("button", { name: "Dar de alta" }).click();
  await expect(form.getByText(`Ese celular ya es de ${name}.`)).toBeVisible();
  await expect(form.getByLabel("Nombre completo")).toHaveValue("Alguien Más");
  await form.getByRole("button", { name: "Ver esa cuenta" }).click();
  await rowOf(page, name).getByRole("link", { name }).click();
  await expect(heading(page, name)).toBeVisible();
});

test("una lista pegada se corrige ahí mismo y nada se guarda hasta confirmar", async ({ api, enter }) => {
  const family = `Lista${letters()}`;
  const place = await api.newService();
  const people = Array.from({ length: 12 }, (_, index) => ({ first: `Persona ${"ABCDEFGHIJKL"[index]}`, phone: spaced(newPhone()), service: place.name }));
  people[2]!.phone = "55 1234";
  people[5]!.first = "";
  people[7]!.service = "Caseta que nadie conoce";
  people[9]!.phone = people[8]!.phone;
  const text = [
    ["Turno", "Teléfono", "Apellidos", "Nombre(s)", "Servicio"],
    ...people.map(({ first, phone, service }) => ["Noche", phone, first ? family : "", first, service])
  ];
  const saved = async () => (await api.as("admin").get<Paged<PersonRow>>(`/people?search=${family}`)).items;

  const page = await enter("admin", "/gestion/personas");
  await page.getByRole("link", { name: "Alta de varias" }).click();
  await page.getByLabel("Pega aquí tu lista").fill(text.map((cells) => cells.join("\t")).join("\n"));
  await page.getByRole("button", { name: "Revisar 12 personas" }).click();
  await expect(page.getByText("No se toman en cuenta: Turno.")).toBeVisible();
  await expect(page.getByRole("tab", { name: /Por corregir/ })).toContainText("4");
  expect(await saved()).toHaveLength(0);

  // Volver atrás a medias no tira la lista sin preguntar.
  await page.goBack();
  await page.getByRole("dialog", { name: "¿Salir sin guardar?" }).getByRole("button", { name: "Seguir aquí" }).click();

  await page.getByLabel("Cuál servicio es Caseta que nadie conoce").selectOption(`${place.name} (${place.client!.name})`);
  await expect(page.getByRole("tab", { name: /Por corregir/ })).toContainText("3");
  await page.getByRole("button", { name: "Quitar a renglón 6 de la lista" }).click();
  await expect(page.getByRole("tab", { name: /Por corregir/ })).toContainText("2");
  // Al corregir uno sigue con el otro, y al acabar se cierra sola.
  await rowOf(page, `Persona C ${family}`).getByRole("button", { name: "Corregir" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("Escribe el celular con sus 10 dígitos.")).toBeVisible();
  await form.getByLabel("Celular").fill(newPhone());
  await form.getByRole("button", { name: "Corregir y seguir" }).click();
  await expect(form.getByLabel("Nombre completo")).toHaveValue(`Persona J ${family}`);
  await form.getByLabel("Celular").fill(newPhone());
  await form.getByRole("button", { name: "Corregir", exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(await saved()).toHaveLength(0);

  await page.getByRole("button", { name: "Guardar a 11 personas" }).click();
  await page.getByRole("dialog", { name: "¿Guardar a 11 personas?" }).getByRole("button", { name: "Guardar a 11 personas" }).dblclick();
  await expect(page.getByText("11 personas ya están de alta")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Mandar por WhatsApp a Persona/ })).toHaveCount(11);
  expect((await saved()).map((person) => [person.service?.id, person.status])).toEqual(Array.from({ length: 11 }, () => [place.id, "INVITED"]));
});

test("cambiar de servicio dice qué cursos entran y cuáles se pausan, y así le queda a la persona", async ({ api, enter, browser }) => {
  const [old, next] = [await api.newCourse({ lessons: 1 }), await api.newCourse({ lessons: 1 })];
  const guard = await api.newPerson({ name: `Julián Cambia ${letters()}` });
  const before = await api.newService({ courseIds: [old.id], userIds: [guard.id] });
  const after = await api.newService({ courseIds: [next.id] });

  const page = await enter("rh", `/gestion/personas/${guard.id}`);
  await choose(page, guard, "Cambiar de servicio");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(`Hoy está en ${before.name}.`)).toBeVisible();
  await dialog.getByLabel("¿A cuál servicio?").selectOption(after.id);
  await expect(dialog.getByText("Le llega 1 curso")).toBeVisible();
  await expect(dialog.getByText(next.title)).toBeVisible();
  await expect(dialog.getByText("1 curso queda en pausa")).toBeVisible();
  await expect(dialog.getByText(old.title)).toBeVisible();
  await dialog.getByRole("button", { name: "Cambiar de servicio" }).dblclick();
  await expect(page.getByText(`${guard.name} ya está en ${after.name}.`)).toBeVisible();

  const theirs = await enterAside(browser, guard, "/cursos");
  await expect(theirs.getByRole("list", { name: "Detenidos" })).toContainText(old.title);
  await expect(theirs.getByRole("link", { name: next.title })).toBeVisible();
  await theirs.context().close();
});

test("con el teléfono se le agrega la constancia que trae de otro lugar", async ({ api, enter }) => {
  const guard = await api.newPerson({ name: `Imelda Trae ${letters()}` });
  const mine = async () => (await api.as(guard).get<MyCertificates>("/me/certificates")).external;
  const page = await enter("rh", `/gestion/personas/${guard.id}`);
  await page.getByRole("tab", { name: /Constancias/ }).click();
  await page.getByRole("button", { name: "Agregar constancia" }).click();
  const dialog = page.getByRole("dialog", { name: "Constancia de otro lugar" });
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Escoger archivo" }).click();
  await (await chooser).setFiles({ name: "diploma.png", mimeType: "image/png", buffer: await page.screenshot() });
  await expect(dialog.getByAltText("Vista previa de la foto")).toBeVisible();
  // Sin decir de qué es no se guarda, y la foto se queda.
  await dialog.getByRole("button", { name: "Guardar constancia" }).click();
  await expect(dialog.getByText("Escribe de qué es la constancia.")).toBeVisible();
  await dialog.getByLabel("¿De qué es?").fill("Primeros auxilios");
  await dialog.getByLabel("¿Quién la dio?").fill("Cruz Roja");
  await dialog.getByRole("button", { name: "Guardar constancia" }).dblclick();

  await expect(page.getByText("Constancia guardada en su expediente.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Cruz Roja" })).toContainText("Primeros auxilios");
  expect((await mine()).map((item) => [item.title, item.file !== null])).toEqual([["Primeros auxilios", true]]);

  await page.getByRole("button", { name: "Quitar Primeros auxilios" }).click();
  await page.getByRole("dialog", { name: `¿Quitar "Primeros auxilios" de ${guard.name}?` }).getByRole("button", { name: "Quitar constancia" }).click();
  await expect(page.getByText("Nada por aquí todavía")).toBeVisible();
  expect(await mine()).toHaveLength(0);
});

test("nombrar instructor desde su expediente pregunta antes, y al entrar otra vez su cuenta ya abre lo suyo", async ({ api, enter, browser }) => {
  const person = await api.newPerson({ name: `Nadia Instruye ${letters()}` });
  // Como colaboradora, esa dirección la regresa a su inicio.
  const theirs = await enterAside(browser, person, "/gestion/refuerzos");
  await expect(theirs).toHaveURL(/\/inicio$/);

  const page = await enter("admin", `/gestion/personas/${person.id}`);
  await choose(page, person, "Nombrar instructor");
  const question = page.getByRole("dialog", { name: `¿Nombrar instructor a ${person.name}?` });
  await expect(question.getByText("Reforzar y liberar exámenes")).toBeVisible();
  await question.getByRole("button", { name: "Cancelar" }).click();
  expect((await api.as("admin").get<PersonFile>(`/people/${person.id}`)).person.roles).toEqual(["STUDENT"]);

  await choose(page, person, "Nombrar instructor");
  await question.getByRole("button", { name: "Nombrar instructor" }).click();
  await expect(page.getByText(`${person.name} ya está en Instructores.`)).toBeVisible();
  await theirs.goto("/gestion/refuerzos");
  await expect(theirs.getByText("Tu sesión se cerró")).toBeVisible();
  await theirs.context().close();

  await api.enterAgain(person);
  const again = await enterAside(browser, person, "/gestion/refuerzos");
  await expect(heading(again, "Refuerzos")).toBeVisible();
  await again.context().close();
});

test("sin señal no se suspende a nadie, y la cuenta suspendida se queda fuera hasta reactivarla", async ({ api, enter, browser, context }) => {
  const guard = await api.newPerson({ name: `Baltazar Sale ${letters()}` });
  const theirs = await enterAside(browser, guard, "/inicio");
  const page = await enter("rh", `/gestion/personas/${guard.id}`);
  const suspend = async () => {
    await choose(page, guard, "Suspender cuenta");
    await page.getByRole("dialog", { name: `¿Suspender la cuenta de ${guard.name}?` }).getByRole("button", { name: "Suspender cuenta" }).click();
  };
  await context.setOffline(true);
  await suspend();
  await expect(page.getByText("No pudimos conectar. Revisa tu señal e inténtalo otra vez.")).toBeVisible();
  await expect(page.getByText("Su cuenta está suspendida")).toHaveCount(0);

  await context.setOffline(false);
  await suspend();
  await expect(page.getByText("Su cuenta está suspendida")).toBeVisible();
  await theirs.reload();
  await expect(heading(theirs, "Entra a tu cuenta")).toBeVisible();
  const logIn = async () => {
    await theirs.getByLabel("Correo, celular o número de empleado").fill(guard.identifier);
    await theirs.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
    await theirs.getByRole("button", { name: "Entrar", exact: true }).click();
  };
  await logIn();
  await expect(theirs.getByRole("alert").filter({ hasText: "suspendida" })).toBeVisible();

  await page.getByRole("button", { name: "Reactivar cuenta" }).click();
  await expect(page.getByText("Su cuenta está suspendida")).toHaveCount(0);
  await logIn();
  await expect(theirs).toHaveURL(/\/inicio$/);
  await theirs.context().close();
});

test("agregar un curso a un puesto dice a cuántos les llega, y quien ya tiene todo sube desde la ruta", async ({ api, enter }) => {
  const [known, extra] = [await api.newCourse({ lessons: 1, questions: 1 }), await api.newCourse({ lessons: 1 })];
  const guard = await api.newPerson({ name: `Elías Sube ${letters()}`, courseIds: [known.id] });
  await api.finishLessons(guard, known);
  await api.takeExam(guard, known);
  // Dos escalones seguidos: ninguna otra prueba puede quedar en medio.
  const level = 10 + (Number(tag()) % 85);
  const [first, second] = [await newProfile(api, `Vigía ${tag()}`, level, []), await newProfile(api, `Escolta ${tag()}`, level + 1, [known.id])];
  await api.as("admin").put(`/people/${guard.id}`, { name: guard.name, jobProfileId: first.id });
  const step = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

  const page = await enter("admin", "/gestion/puestos");
  await step(first.name).getByRole("button", { name: /cursos/ }).click();
  const dialog = page.getByRole("dialog", { name: `Editar ${first.name}` });
  await dialog.getByLabel("Cursos que pide").fill(extra.title);
  await dialog.getByRole("button", { name: extra.title }).first().click();
  await expect(dialog.getByText(`Al guardar le llega ${extra.title}.`)).toBeVisible();
  await dialog.getByRole("button", { name: "Guardar y asignar a 1 persona" }).dblclick();
  await expect(dialog).toHaveCount(0);
  const file = () => api.as("admin").get<PersonFile>(`/people/${guard.id}`);
  expect((await file()).assignments.map((row) => row.course.title)).toContain(extra.title);

  await expect(step(second.name).getByText("1 persona ya puede subir")).toBeVisible();
  await step(second.name).getByRole("link", { name: "Ver quién sigue" }).click();
  await rowOf(page, guard.name).getByRole("button", { name: "Subir de puesto" }).click();
  await page.getByRole("dialog", { name: `¿Subir a ${guard.name} a ${second.name}?` }).getByRole("button", { name: `Subir a ${second.name}` }).dblclick();
  await expect(page.getByText(`${guard.name} ya es ${second.name}.`)).toBeVisible();
  expect((await file()).person.jobProfile?.name).toBe(second.name);
  await Promise.all([retire(api, first), retire(api, second)]);
});

test("quien supervisa ve solo a su gente y no le salen los cambios que no puede hacer", async ({ api, browser }) => {
  const [boss, mine, other] = [
    await api.newPerson({ name: `Celia Supervisa ${letters()}` }),
    await api.newPerson({ name: `Damián Suyo ${letters()}` }),
    await api.newPerson({ name: `Efraín Ajeno ${letters()}` })
  ];
  const { presets } = await api.as("super").get<PermissionCatalog>("/permissions");
  await api.appoint(boss, { roles: ["TEACHER"], permissions: presets.find((preset) => preset.label === "Supervisor de servicio")!.permissions });
  await api.newService({ userIds: [mine.id], managerIds: [boss.id] });

  const page = await enterAside(browser, boss, "/gestion/personas");
  await expect(rowOf(page, mine.name)).toBeVisible();
  await expect(page.getByText("1 persona", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dar de alta" })).toHaveCount(0);
  await rowOf(page, mine.name).getByRole("link", { name: mine.name }).click();
  await expect(heading(page, mine.name)).toBeVisible();
  await expect(page.getByRole("button", { name: `Más acciones para ${mine.name}` })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Historia" })).toHaveCount(0);

  await page.goto(`/gestion/personas/${other.id}`);
  await expect(page.getByText("No encontramos a esa persona.")).toBeVisible();
  for (const path of ["/gestion/personas/importar", "/gestion/puestos"]) {
    await page.goto(path);
    await expect(closedTo(page)).toBeVisible();
  }
  await page.context().close();
});
