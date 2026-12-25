/** Lo que hace querer volver: ver lo que falta para subir y tener a la mano la constancia que se le enseña a un cliente. */
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "@playwright/test";
import type { AssignmentsPage, CertificateCard, CertificateRow, JobProfile, MyCertificates } from "../apps/api/src/contract";
import { expect, keepSession, settled, tag, test, type Api, type NewPerson } from "./support";

const NO_SIGNAL = "No pudimos conectar. Revisa tu señal e inténtalo otra vez.";

/** Los puestos son de todos y salen en la ruta de los demás: se retiran aunque la prueba falle. */
const profiles: JobProfile[] = [];
test.afterEach(async ({ api }) => {
  for (const { id, name, level } of profiles.splice(0)) {
    await api.as("admin").put(`/job-profiles/${id}`, { name, level, courseIds: [], active: false });
  }
});

async function newProfile(api: Api, name: string, level: number, courseIds: string[]): Promise<JobProfile> {
  const profile = await api.as("admin").post<JobProfile>("/job-profiles", { name: `${name} ${tag()}`, level, courseIds });
  profiles.push(profile);
  return profile;
}

/** Acredita un curso nuevo. Regresa su constancia. */
async function accredit(api: Api, person: NewPerson, title?: string): Promise<CertificateCard> {
  const course = await api.newCourse({ lessons: 1, ...(title ? { title } : {}) });
  await api.as("admin").post("/assignments", { courseIds: [course.id], userIds: [person.id] });
  await api.finishLessons(person, course);
  await api.takeExam(person, course);
  const { items } = await api.as(person).get<MyCertificates>("/me/certificates");
  return items.find((item) => item.course.id === course.id)!;
}

/** Otra persona, en su propio teléfono. */
async function enterAside(browser: Browser, person: NewPerson, path: string): Promise<Page> {
  const context = await browser.newContext();
  await keepSession(context, person.session);
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

/** La hoja del PDF. */
const sheetOf = (page: Page, { personName, course }: CertificateCard) =>
  page.getByRole("img", { name: `Constancia de ${personName}, ${course.title}` });
/** La versión sencilla, cuando la hoja no se puede traer o ya no vale. */
const plainOf = (page: Page, { personName, course }: CertificateCard) =>
  page.getByRole("article", { name: `Constancia de ${personName}, ${course.title}` });
const tileOf = (page: Page, { course }: CertificateCard) => page.getByRole("link", { name: new RegExp(course.title) });
const downloadPdf = (page: Page) => page.getByRole("button", { name: "Descargar PDF" });

test("adelanta un curso de su siguiente puesto, aunque toque dos veces o se le vaya la señal", async ({ api, enter, page, context, isMobile }) => {
  const [mine, next] = await Promise.all([api.newCourse({ lessons: 1 }), api.newCourse({ lessons: 1 })]);
  // Más arriba que los puestos de las demás pruebas, y cada aparato los suyos: el que sigue siempre es este.
  const level = isMobile ? 97 : 99;
  const own = await newProfile(api, "Vigía", level, [mine.id]);
  await newProfile(api, "Escolta", level + 1, [mine.id, next.id]);
  const guard = await api.newPerson({ jobProfileId: own.id });

  await enter(guard, "/crecimiento");
  await expect(page.getByText("Te falta 1 curso de tu puesto.")).toBeVisible();
  // Lo de su puesto ya le llegó solo. Solo el del siguiente se puede empezar.
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  const question = page.getByRole("dialog", { name: `¿Empezar "${next.title}"?` });
  await context.setOffline(true);
  await start.click();
  await expect(question).toContainText("sin fecha límite");
  await question.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByText(NO_SIGNAL)).toBeVisible();

  await context.setOffline(false);
  await start.dblclick();
  await question.getByRole("button", { name: "Empezar" }).dblclick();
  await expect(page).toHaveURL(new RegExp(`/cursos/${next.id}$`));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const { items } = await api.as("admin").get<AssignmentsPage>(`/assignments?userId=${guard.id}&courseId=${next.id}`);
  expect(items.map((row) => row.dueAt)).toEqual([null]);

  await page.goBack();
  await expect(page).toHaveURL(/\/crecimiento$/);
  await expect(page.getByRole("link", { name: new RegExp(next.title) })).toContainText("Ya está en tus cursos");
  await expect(start).toHaveCount(0);
});

test("quien empieza ve lo que le toca y no puros ceros, aunque repruebe, y al acreditar su avance lo cuenta", async ({ api, enter, page }) => {
  const course = await api.newCourse({ lessons: 1, quiz: { lockOnFail: false } });
  const guard = await api.newPerson();
  // También le llegan solos los cursos básicos. El que vence antes es lo primero.
  await api.as("admin").post("/assignments", { courseIds: [course.id], userIds: [guard.id], dueDays: 3 });
  const numbers = page.getByRole("heading", { name: "Tus números" });

  await enter(guard, "/crecimiento");
  await expect(page.getByText("Aquí empieza tu historia.")).toBeVisible();
  await expect(page.getByText(`Lo que sigue: ${course.title}`)).toBeVisible();
  await expect(numbers).toHaveCount(0);
  await page.getByRole("link", { name: "Empezar el curso" }).click();
  await expect(page).toHaveURL(new RegExp(`/clase/${course.lessonIds[0]}$`));

  await api.finishLessons(guard, course);
  await api.takeExam(guard, course, 2);
  await page.goto("/crecimiento");
  await expect(page.getByRole("link", { name: "Volver a presentar el examen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lo que te falta reforzar" })).toBeVisible();
  await expect(numbers).toHaveCount(0);

  await api.takeExam(guard, course);
  await page.goto("/crecimiento");
  await expect(numbers).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lo que dominas" })).toBeVisible();
  await page.getByRole("button", { name: /^Primera constancia/ }).click();
  await expect(page.getByRole("dialog", { name: "Primera constancia" })).toContainText("La ganaste el");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: `Obtuviste tu constancia de "${course.title}"` }).click();
  await expect(page.getByRole("img", { name: `Constancia de ${guard.name}, ${course.title}` })).toBeVisible();
});

test("descarga su constancia, enseña el código y copia el enlace con que la comprueban", async ({ api, enter, page, context }) => {
  const guard = await api.newPerson({ name: "Rufina Olvera Tapia" });
  const certificate = await accredit(api, guard, `Manejo de llaves ${tag()}`);
  const files: string[] = [];
  page.on("download", (download) => files.push(download.suggestedFilename()));

  await enter(guard, "/constancias");
  await tileOf(page, certificate).click();
  await expect(sheetOf(page, certificate)).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), downloadPdf(page).dblclick()]);
  expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByRole("button", { name: "Código QR" }).click();
  const code = page.getByRole("dialog", { name: "Código para comprobarla" });
  await expect(code.getByRole("img", { name: `Código QR de la constancia ${certificate.folio}` })).toBeVisible();
  await code.getByRole("button", { name: "Cerrar" }).click();
  // Fueron dos toques y bajó una sola vez, con un nombre que se reconoce entre las descargas.
  expect(files).toEqual([`Constancia ${guard.name} ${certificate.course.title}.pdf`]);

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copiar enlace" }).click();
  await expect(page.getByText("Enlace copiado")).toBeVisible();
  const address = await page.evaluate(() => navigator.clipboard.readText());
  expect(address).toBe(certificate.verifyUrl);
  await page.goto(new URL(address).pathname);
  await expect(page.getByRole("heading", { name: "Constancia válida" })).toBeVisible();
});

test("una revocada dice por qué ya no vale y no se descarga, y la nueva sale con otro folio", async ({ api, enter, page }) => {
  const guard = await api.newPerson();
  const old = await accredit(api, guard);
  const admin = api.as("admin");
  await admin.post(`/certificates/${old.id}/revoke`, { reason: "Su nombre salió mal escrito" });

  await enter(guard, "/constancias");
  await expect(page.getByText("Hoy no tienes ninguna vigente")).toBeVisible();
  await tileOf(page, old).click();
  await expect(page.getByText("Esta constancia ya no vale")).toBeVisible();
  await expect(page.getByText("Motivo: Su nombre salió mal escrito. Sigues con el curso acreditado.")).toBeVisible();
  await expect(plainOf(page, old)).toContainText("Revocada");
  await expect(downloadPdf(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Código QR" })).toHaveCount(0);

  const fresh = await admin.post<CertificateRow>("/certificates", { userId: guard.id, courseId: old.course.id });
  expect(fresh.folio).not.toBe(old.folio);
  await page.reload();
  await page.getByRole("link", { name: "Ver la más nueva" }).click();
  await expect(sheetOf(page, fresh)).toBeVisible();
  await expect(page.getByRole("main")).toContainText(fresh.folio);
  await expect(downloadPdf(page)).toBeVisible();
});

test("la que está por vencer se renueva desde ahí, y mientras tanto sigue valiendo", async ({ api, enter, page, context, browser }) => {
  // La cuenta de ejemplo tiene una que vence en unos días, y va primero. Sin señal no se le cambia nada.
  await enter("guardia", "/constancias");
  const soon = page.getByRole("list", { name: "Constancias vigentes" }).getByRole("listitem").first();
  await expect(soon).toContainText(/Vence en \d+ días/);
  await soon.getByRole("button", { name: "Renovar" }).click();
  const question = page.getByRole("dialog", { name: /^¿Renovar/ });
  await expect(question).toContainText("Mientras tanto tu acreditación sigue valiendo");
  await question.getByRole("button", { name: "Ahora no" }).click();
  await context.setOffline(true);
  await soon.getByRole("button", { name: "Renovar" }).click();
  await question.getByRole("button", { name: "Renovar" }).click();
  await expect(page.getByText(NO_SIGNAL)).toBeVisible();
  await expect(page).toHaveURL(/\/constancias$/);

  // A otra persona TSC le pidió renovarla antes de tiempo.
  const guard = await api.newPerson();
  const certificate = await accredit(api, guard);
  const { items } = await api.as("admin").get<AssignmentsPage>(`/assignments?userId=${guard.id}&courseId=${certificate.course.id}`);
  await api.as("admin").post("/assignments/bulk", { ids: items.map(({ id }) => id), action: "RENEW" });
  const theirs = await enterAside(browser, guard, `/constancias/${certificate.id}`);
  await expect(theirs.getByText("Ya estás renovando este curso")).toBeVisible();
  await expect(downloadPdf(theirs)).toBeVisible();
  await theirs.getByRole("link", { name: "Seguir renovando" }).click();
  await expect(theirs).toHaveURL(new RegExp(`/cursos/${certificate.course.id}/clase/`));
  await theirs.context().close();
});

test("el personal abre la de cualquiera, y otro colaborador no puede", async ({ api, enter, page, browser }) => {
  const guard = await api.newPerson();
  const certificate = await accredit(api, guard);
  const path = `/constancias/${certificate.id}`;

  await enter("rh", path);
  await expect(sheetOf(page, certificate)).toBeVisible();
  await expect(downloadPdf(page)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Constancias", exact: true })).toHaveAttribute("href", "/gestion/constancias");

  const other = await enterAside(browser, await api.newPerson(), path);
  await expect(other.getByText("No encontramos esa constancia.")).toBeVisible();
  await expect(other.getByText(guard.name)).toHaveCount(0);
  await expect(downloadPdf(other)).toHaveCount(0);
  await other.getByRole("link", { name: "Mis constancias" }).click();
  await expect(other.getByText("Aquí va a salir la primera")).toBeVisible();
  await other.context().close();
});

test("sin señal abre sus constancias, aunque sea la primera vez, y enseña el código", async ({ api, enter, page, context }) => {
  const guard = await api.newPerson();
  const [seen, unseen] = [await accredit(api, guard), await accredit(api, guard)];
  await enter(guard, `/constancias/${seen.id}`);
  await page.getByRole("link", { name: "Mis constancias" }).click();
  await expect(tileOf(page, unseen)).toBeVisible();

  await context.setOffline(true);
  await tileOf(page, unseen).click();
  await expect(plainOf(page, unseen)).toContainText(unseen.folio);
  await page.getByRole("button", { name: "Código QR" }).click();
  const code = page.getByRole("dialog", { name: "Código para comprobarla" });
  await expect(code.getByRole("img", { name: `Código QR de la constancia ${unseen.folio}` })).toBeVisible();
  await code.getByRole("button", { name: "Cerrar" }).click();
  await downloadPdf(page).click();
  await expect(page.getByText(NO_SIGNAL)).toBeVisible();
  await expect(plainOf(page, unseen)).toBeVisible();
});

test("con la letra más grande nada se sale de un teléfono chico", async ({ api, enter, page, context, isMobile }) => {
  test.skip(!isMobile, "Solo importa en el teléfono.");
  const guard = await api.newPerson({ name: "María Fernanda Hernández de la Cruz" });
  const certificate = await accredit(api, guard, `Prevención de riesgos, control de accesos y atención de emergencias ${tag()}`);
  await context.addInitScript(() => localStorage.setItem("tsc_text", "xlarge"));
  await page.setViewportSize({ width: 360, height: 640 });
  for (const path of ["/crecimiento", "/constancias", `/constancias/${certificate.id}`]) {
    await enter(guard, path);
    await expect(page.getByText(certificate.course.title).first()).toBeVisible();
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(content, `${path} se sale de la pantalla`).toBeLessThanOrEqual(screen!);
  }
});
