/**
 * Lo que TSC firma y lo que TSC avisa: el papel de cada constancia hasta la mano de la persona, su
 * diseño, los anuncios, las copias de los correos y los ajustes que valen para toda la plataforma.
 */
import { readFile } from "node:fs/promises";
import type { Browser, Download, Locator, Page } from "@playwright/test";
import type { AnnouncementRow, CertificateRow, CertificateTemplate, CourseEditor, EmailRule, OrgSettings, Page as Rows, Signatory } from "../apps/api/src/contract";
import { type Api, expect, keepSession, type NewCourse, type NewPerson, settled, tag, test, type Who } from "./support";

/** Gente que acredita ese curso. Su constancia sale sola. */
const accredit = (api: Api, course: NewCourse, names: string[]): Promise<NewPerson[]> =>
  Promise.all(
    names.map(async (name) => {
      const person = await api.newPerson({ name, courseIds: [course.id] });
      await api.finishLessons(person, course);
      await api.takeExam(person, course);
      return person;
    })
  );
const certificatesOf = async (api: Api, course: NewCourse): Promise<CertificateRow[]> =>
  (await api.as("admin").get<Rows<CertificateRow>>(`/certificates?courseId=${course.id}&pageSize=100`)).items;
const shortCourse = (api: Api) => api.newCourse({ lessons: 1, questions: 1 });

/** Otra persona, en su propio aparato. */
async function enterAside(browser: Browser, api: Api, who: Who, path: string): Promise<Page> {
  const context = await browser.newContext();
  await keepSession(context, await api.sessionOf(who));
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

const firstBytes = async (download: Download) => (await readFile(await download.path())).subarray(0, 5).toString();
/** Los estados que se tocan para filtrar, cada uno con su cantidad. */
const stage = (page: Page, name: string) => page.getByRole("group", { name: "En qué va" }).getByRole("button", { name });
const pickedBar = (page: Page) => page.getByRole("region", { name: "Acciones para lo seleccionado" });
/** El menú se cierra si la página se mueve, y el navegador la mueve para alcanzar el botón: se vuelve a abrir. */
const choose = (within: Locator, menu: string, item: string | RegExp) =>
  expect(async () => {
    await within.getByRole("button", { name: menu, exact: true }).click();
    await within.page().getByRole("menuitem", { name: item }).click({ timeout: 1_000 });
  }).toPass();
const leaving = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });

/** Una hoja en blanco de ese tamaño, como imagen. */
const blankSheet = async (page: Page, size: { width: number; height: number }) =>
  Buffer.from((await page.evaluate((box) => Object.assign(document.createElement("canvas"), box).toDataURL(), size)).split(",")[1]!, "base64");

test("imprimir varias no las marca solas, y la que alguien revocó a medias se queda fuera", async ({ api, enter }) => {
  const course = await shortCourse(api);
  await accredit(api, course, ["Amparo", "Librado", "Rufina"].map((name) => `${name} Papel ${tag()}`));
  const page = await enter("rh", `/gestion/constancias?courseId=${course.id}`);
  await page.getByRole("button", { name: "Escoger las 3" }).click();
  await expect(pickedBar(page)).toContainText("3 constancias escogidas");

  const [gone] = await certificatesOf(api, course);
  await api.as("admin").post(`/certificates/${gone!.id}/revoke`, { reason: "Se emitió con otro apellido." });
  await pickedBar(page).getByRole("button", { name: "Imprimir" }).click();
  const question = page.getByRole("dialog", { name: "Una de las que escogiste está revocada" });
  await expect(question).toContainText(gone!.folio);
  const [download] = await Promise.all([page.waitForEvent("download"), question.getByRole("button", { name: "Quitarla e imprimir las otras 2" }).click()]);
  expect(await firstBytes(download)).toBe("%PDF-");

  // Que haya bajado el PDF no quiere decir que la impresora ya las sacó.
  const ready = page.getByRole("dialog", { name: "2 constancias listas para imprimir" });
  await ready.getByRole("button", { name: "Todavía no" }).click();
  await expect(stage(page, "Por imprimir")).toContainText("2");
  await Promise.all([page.waitForEvent("download"), pickedBar(page).getByRole("button", { name: "Imprimir" }).click()]);
  await ready.getByRole("button", { name: "Marcar como impresas" }).dblclick();
  await expect(page.getByText("Quedaron 2 marcadas como impresas.")).toBeVisible();
  await expect(stage(page, "Impresas")).toContainText("2");

  // Entregarlas las da también por firmadas. Si fue sin querer, regresan a donde estaban.
  await page.getByRole("button", { name: "Escoger las 2" }).click();
  await choose(pickedBar(page), "Marcar", /^Entregadas/);
  const delivery = page.getByRole("dialog", { name: "¿Ya se entregaron 2 constancias?" });
  await delivery.getByLabel("Nota").fill("Las recibió el jefe de turno.");
  await delivery.getByRole("button", { name: "Marcar como entregadas" }).click();
  await expect(stage(page, "Entregadas")).toContainText("2");
  // El aviso de cuando se imprimieron ya no ofrece deshacer: quitaría también la entrega.
  await expect(page.getByRole("button", { name: "Deshacer" })).toHaveCount(1);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(stage(page, "Impresas")).toContainText("2");
  await expect(stage(page, "Entregadas")).toContainText("0");
});

test("revocar pide el motivo, se lo dice a la persona, y la nueva sale con otro folio", async ({ api, enter, browser }) => {
  const course = await shortCourse(api);
  const [guard] = await accredit(api, course, [`Consuelo Revoca ${tag()}`]);
  const [old] = await certificatesOf(api, course);
  const { name } = guard!;
  const reason = "Le falta el segundo apellido.";
  const page = await enter("rh", `/gestion/constancias?search=${old!.folio}`);
  await page.getByRole("row", { name }).getByRole("button", { name }).click();
  const detail = page.getByRole("dialog", { name, exact: true });
  await choose(detail, "Más acciones", "Revocar");
  const question = page.getByRole("dialog", { name: `¿Revocar la constancia de ${name}?` });
  const confirm = question.getByRole("button", { name: "Revocar constancia" });
  await confirm.click();
  await expect(question.getByLabel("Motivo")).toHaveAttribute("aria-invalid", "true");
  await question.getByLabel("Motivo").fill(reason);
  await confirm.dblclick();
  await expect(detail.getByText(`Motivo: ${reason}`)).toBeVisible();

  const theirs = await enterAside(browser, api, guard!, "/avisos");
  await expect(theirs.getByText(reason).first()).toBeVisible();
  await theirs.goto(`/verificar/${old!.folio}`);
  await expect(theirs.getByRole("heading", { name: /revocada/i })).toBeVisible();
  await theirs.context().close();

  await detail.getByRole("button", { name: "Emitir otra" }).click();
  const again = page.getByRole("dialog", { name: `¿Emitir otra constancia a ${name}?` });
  await expect(again).toContainText("Le falta el segundo apellido");
  await again.getByRole("button", { name: "Emitir otra" }).dblclick();
  await expect(detail.getByRole("button", { name: "Imprimir" })).toBeVisible();
  const rows = await certificatesOf(api, course);
  expect(rows.map((row) => row.status).sort()).toEqual(["ISSUED", "REVOKED"]);
  expect(rows.find((row) => row.id === old!.id)).toMatchObject({ status: "REVOKED", folio: old!.folio, revokeReason: reason });
  await expect(detail).toContainText(rows.find((row) => row.status === "ISSUED")!.folio);
});

test("si se va la señal al emitir varias dice cuántas faltaron, y se sigue desde ahí", async ({ api, enter }) => {
  const course = await shortCourse(api);
  // Acreditaron cuando el curso todavía no daba constancia.
  await api.as("admin").put(`/admin/courses/${course.id}`, { certificateEnabled: false });
  await accredit(api, course, ["Hilario", "Ofelia", "Teodoro"].map((name) => `${name} Espera ${tag()}`));
  await api.as("admin").put(`/admin/courses/${course.id}`, { certificateEnabled: true });
  const page = await enter("rh", `/gestion/constancias?vista=pendientes&search=${encodeURIComponent(course.title)}`);
  let sent = 0;
  await page.route(/\/certificates$/, (route) => (route.request().method() === "POST" && ++sent === 2 ? route.abort("internetdisconnected") : route.fallback()));
  await page.getByRole("button", { name: "Emitir estas 3" }).click();
  await page.getByRole("dialog", { name: "¿Emitir 3 constancias?" }).getByRole("button", { name: "Emitir 3" }).dblclick();
  const first = page.getByRole("dialog", { name: "Salió 1 constancia" });
  await expect(first.getByText("Faltaron 2")).toBeVisible();
  await expect(first).toContainText("Siguen en Por emitir.");
  await first.getByRole("button", { name: "Listo" }).click();

  await page.getByRole("button", { name: "Emitir estas 2" }).click();
  await page.getByRole("button", { name: "Emitir 2", exact: true }).click();
  const rest = page.getByRole("dialog", { name: "Salieron 2 constancias" });
  const [download] = await Promise.all([page.waitForEvent("download"), rest.getByRole("button", { name: "Imprimirlas" }).click()]);
  expect(await firstBytes(download)).toBe("%PDF-");
  await page.getByRole("button", { name: "Marcar como impresas" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await certificatesOf(api, course)).map((row) => row.stage).sort()).toEqual(["ISSUED", "PRINTED", "PRINTED"]);
});

test("un diseño no acepta decir DC-3 ni un fondo que se vería borroso, y no se pierde al volver atrás", async ({ api, enter, isMobile }) => {
  const name = `Diseño ${tag()}`;
  const saved = async () => (await api.as("admin").get<CertificateTemplate[]>("/certificate-templates")).filter((template) => template.name === name);
  const page = await enter("admin");
  // Por el menú, para que el botón de atrás tenga a dónde regresar.
  if (isMobile) {
    await page.getByRole("button", { name: "Más", exact: true }).click();
  }
  await page.getByRole("link", { name: "Constancias", exact: true }).click();
  await page.getByRole("tab", { name: "Diseño" }).click();
  await page.getByRole("button", { name: "Nuevo diseño" }).click();
  const editor = page.getByRole("dialog", { name: "Nuevo diseño" });
  await editor.getByLabel("Nombre del diseño").fill(name);
  await editor.getByRole("group", { name: "Datos para título" }).getByRole("button", { name: "Curso" }).click();
  // El cursor vuelve al título un instante después del toque: escribir antes caería ahí.
  await expect(editor.getByRole("textbox", { name: "Título" })).toBeFocused();
  const legend = editor.getByRole("textbox", { name: "Leyenda" });
  await legend.fill("Constancia DC-3 de habilidades");
  await expect(editor.getByText("Esta es una constancia interna de TSC y no puede llamarse DC-3.")).toBeVisible();
  await legend.fill("Por terminar");
  await editor.getByRole("group", { name: "Datos para leyenda" }).getByRole("button", { name: "Curso" }).click();
  await expect(editor.getByText("no puede llamarse DC-3")).toHaveCount(0);

  const upload = async (width: number, height: number) => {
    const buffer = await blankSheet(page, { width, height });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), editor.getByRole("button", { name: "Subir fondo" }).click()]);
    await chooser.setFiles({ name: "fondo.png", mimeType: "image/png", buffer });
  };
  await upload(1000, 700);
  await expect(editor.getByText(/mide 1000 píxeles de ancho y se vería borrosa en papel/)).toBeVisible();
  await upload(1650, 1275);
  await expect(editor.getByRole("img", { name: "Fondo de la hoja" })).toBeVisible();

  await page.goBack();
  await leaving(page).getByRole("button", { name: "Seguir aquí" }).click();
  expect(await saved()).toHaveLength(0);
  await editor.getByRole("button", { name: "Crear diseño" }).dblclick();
  await expect(editor).toHaveCount(0);
  expect(await saved()).toMatchObject([{ title: "Constancia de capacitación {{curso}}", legend: "Por terminar {{curso}}", backgroundUrl: expect.any(String) }]);

  await page.getByRole("button", { name }).click();
  await choose(page.getByRole("dialog", { name }), "Más acciones", "Borrar");
  await page.getByRole("dialog", { name: `¿Borrar el diseño "${name}"?` }).getByRole("button", { name: "Borrar diseño" }).click();
  await expect(page.getByText("Diseño borrado.")).toBeVisible();
  expect(await saved()).toHaveLength(0);
});

test("un firmante nuevo firma con el dedo y su nombre sale en la siguiente constancia", async ({ api, enter, isMobile }) => {
  test.skip(!isMobile, "Los firmantes son de toda la plataforma: se prueba solo en el teléfono, que es donde se dibuja.");
  const name = `Fermín Firma ${tag()}`;
  const page = await enter("admin", "/gestion/constancias?vista=diseno");
  try {
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    const data = page.getByRole("dialog", { name: "Agregar firmante" });
    await data.getByLabel("Nombre completo").fill(name);
    await data.getByLabel("Cargo").fill("Operaciones");
    await data.getByRole("button", { name: "Seguir con la firma" }).click();
    const pad = page.getByRole("dialog", { name: `Firma de ${name}` });
    await expect(pad.getByRole("button", { name: "Guardar firma" })).toBeDisabled();
    const box = (await pad.locator("canvas").boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
    await page.mouse.down();
    for (const [x, y] of [[0.3, 0.2], [0.4, 0.8], [0.55, 0.3], [0.8, 0.6]] as const) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 5 });
    }
    await page.mouse.up();
    await pad.getByRole("button", { name: "Guardar firma" }).click();
    await expect(page.getByRole("img", { name: `Firma de ${name}` })).toBeVisible();

    const course = await shortCourse(api);
    await accredit(api, course, [`Eulalia Firmada ${tag()}`]);
    expect((await certificatesOf(api, course))[0]!.signatories.map((item) => item.name)).toContain(name);
  } finally {
    const mine = (await api.as("admin").get<Signatory[]>("/signatories")).filter((item) => item.name === name);
    await Promise.all(mine.map(({ id }) => api.as("admin").delete(`/signatories/${id}`)));
  }
});

test("un curso escoge a su propio firmante, y el que se agrega ahí no firma en los demás", async ({ api, enter }) => {
  const [mine, other] = [await shortCourse(api), await shortCourse(api)];
  const name = `Ofelia Propia ${tag()}`;
  const page = await enter("admin", `/gestion/cursos/${mine.id}?vista=ajustes`);
  const signers = page.locator("section").filter({ has: page.getByRole("heading", { name: "Quién firma su constancia" }) });
  const usual = signers.getByRole("radio", { name: /^Los de siempre/ });
  try {
    await expect(usual).toBeChecked();
    await signers.getByRole("radio", { name: /^Otros, solo en este curso/ }).check();
    await expect(signers.getByText("Escoge al menos a uno. Mientras tanto firman los de siempre.")).toBeVisible();
    await signers.getByRole("button", { name: "Agregar a alguien nuevo" }).click();
    const data = page.getByRole("dialog", { name: "Agregar firmante" });
    await data.getByLabel("Nombre completo").fill(name);
    await data.getByLabel("Cargo").fill("Cliente");
    await data.getByRole("button", { name: "Seguir con la firma" }).click();
    await page.getByRole("dialog", { name: `Firma de ${name}` }).getByRole("button", { name: "Dejarla para firmar a mano" }).click();
    await expect(signers.getByRole("checkbox", { name })).toBeChecked();
    await expect(signers.getByText(`Firma: ${name}.`)).toBeVisible();
    const saved = async () => (await api.as("admin").get<CourseEditor>(`/admin/courses/${mine.id}`)).signatories.map((item) => item.name);
    await expect.poll(saved).toEqual([name]);
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(content).toBeLessThanOrEqual(screen!);
    await page.reload();
    await expect(signers.getByRole("checkbox", { name })).toBeChecked();

    await Promise.all([accredit(api, mine, [`Hilario Propio ${tag()}`]), accredit(api, other, [`Rufina Siempre ${tag()}`])]);
    const signersOf = async (course: NewCourse) => (await certificatesOf(api, course))[0]!.signatories.map((item) => item.name);
    expect(await signersOf(mine)).toContain(name);
    expect(await signersOf(other)).not.toContain(name);

    await usual.check();
    await expect.poll(saved).toEqual([]);
  } finally {
    await api.as("admin").put(`/admin/courses/${mine.id}`, { signatoryIds: [] });
    const added = (await api.as("admin").get<Signatory[]>("/signatories")).filter((item) => item.name === name);
    await Promise.all(added.map(({ id }) => api.as("admin").delete(`/signatories/${id}`)));
  }
});

test("un anuncio dice a cuántos les llega, no se pierde sin señal y sale una sola vez", async ({ api, enter, browser, context }) => {
  const people = [await api.newPerson({ name: `Hilario Lee ${tag()}` }), await api.newPerson()];
  const service = await api.newService({ userIds: people.map(({ id }) => id), managerIds: [(await api.sessionOf("instructor")).user.id] });
  const title = `Cambió el acceso ${tag()}`;
  const mine = async () => (await api.as("admin").get<Rows<AnnouncementRow>>("/announcements")).items.filter((row) => row.title === title);
  const page = await enter("instructor", "/gestion/avisos");
  // Los correos que salen solos y escribirles a todos son de la administración.
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByRole("button", { name: "Escribir anuncio" }).first().click();
  const editor = page.getByRole("dialog", { name: "Escribir anuncio" });
  await expect(editor.getByRole("radio", { name: /Para todos/ })).toHaveCount(0);
  await editor.getByRole("button", { name: "Revisar" }).click();
  await expect(editor.getByText("Escoge para quién es.")).toBeVisible();
  await editor.getByRole("radio", { name: /Para un servicio/ }).check();
  await editor.getByRole("searchbox", { name: "Servicio" }).fill(service.name);
  await editor.getByRole("button", { name: service.name }).click();
  await editor.getByLabel("Título").fill(title);
  await editor.getByLabel("Mensaje").fill("Entran por la puerta norte. El plano está en https://tsc.example/plano.");
  // El botón de atrás de Android, tocado con prisa: a la quinta el navegador cierra la ventana sin preguntar.
  for (let taps = 0; taps < 5; taps++) {
    await page.keyboard.press("Escape");
  }
  await leaving(page).getByRole("button", { name: "Seguir aquí" }).click();
  await editor.getByRole("button", { name: "Revisar" }).click();

  const review = page.getByRole("dialog", { name: "Revisa antes de publicar" });
  // Los dos que trabajan ahí y su responsable.
  await expect(review.getByText("Le va a llegar a 3 personas")).toBeVisible();
  await expect(review.getByRole("link", { name: "https://tsc.example/plano", exact: true })).toBeVisible();
  const publish = review.getByRole("button", { name: "Publicar anuncio" });
  await context.setOffline(true);
  await publish.click();
  await expect(review.getByText("No pudimos conectar. Revisa tu señal e inténtalo otra vez.")).toBeVisible();
  await context.setOffline(false);
  await publish.dblclick();
  await expect(page.getByText("Ya le llegó a 3 personas.")).toBeVisible();
  expect(await mine()).toMatchObject([{ reached: 3, read: 0 }]);

  const theirs = await enterAside(browser, api, people[0]!, "/avisos");
  await theirs.getByRole("link", { name: title }).click();
  await expect(theirs.getByRole("dialog", { name: title })).toContainText("Entran por la puerta norte.");
  await expect.poll(async () => (await mine())[0]!.read).toBe(1);

  // Ya publicado se le corrige el texto, y así lo ve quien ya lo tenía.
  await page.reload();
  await page.getByRole("button", { name: title }).click();
  const detail = page.getByRole("dialog", { name: title });
  await expect(detail.getByText("Lo leyó 1 de 3")).toBeVisible();
  await choose(detail, "Más acciones", "Corregir el texto");
  await page.getByRole("dialog", { name: "Corregir anuncio" }).getByLabel("Mensaje").fill("Entran por la puerta sur.");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Anuncio corregido.")).toBeVisible();
  await theirs.reload();
  await expect(theirs.getByRole("dialog", { name: title })).toContainText("Entran por la puerta sur.");
  await theirs.context().close();
});

test("la copia de un correo no se guarda mal escrita, y sale en el historial hacia quien se escogió", async ({ api, enter, isMobile }) => {
  test.skip(isMobile, "Las copias son de toda la plataforma: en dos aparatos a la vez se estorbarían.");
  const admin = api.as("admin");
  const [good, other] = [`gerencia-${tag()}@tsc.local`, `zona-centro-${tag()}@tsc.local`];
  const rule = async () => (await admin.get<EmailRule[]>("/email-rules")).find((item) => item.recipients.includes(good));
  const page = await enter("admin", "/gestion/avisos?vista=reglas");
  try {
    await page.getByRole("button", { name: /^Curso asignado/ }).click();
    const dialog = page.getByRole("dialog", { name: "Curso asignado" });
    const field = dialog.getByLabel("Correos que reciben copia");
    await field.fill("gerencia@tsc");
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(dialog.getByText('"gerencia@tsc" no es un correo completo.', { exact: false })).toBeVisible();
    // Se pegan varios juntos y cada uno queda aparte.
    await field.fill(`${good}, ${other}`);
    await field.press("Enter");
    await dialog.getByRole("button", { name: "Guardar" }).dblclick();
    await expect(page.getByRole("button", { name: /^Curso asignado/ })).toContainText(`Copia a ${good} y ${other}`);
    expect((await rule())?.recipients).toEqual([good, other]);

    const course = await shortCourse(api);
    const guard = await api.newPerson({ name: `Amparo Copia ${tag()}`, courseIds: [course.id] });
    await page.getByRole("tab", { name: /Historial de correos/ }).click();
    await page.getByRole("group", { name: "Estado de los correos" }).getByRole("button", { name: "Por enviar" }).click();
    // También le llegan los cursos básicos, en su propio correo.
    const copy = page.getByRole("row", { name: guard.name }).filter({ hasText: course.title });
    await expect(copy).toContainText(`Para ${good} y ${other}`);
  } finally {
    const mine = await rule();
    if (mine) {
      await admin.delete(`/email-rules/${mine.id}`);
    }
  }
});

test("mover el semáforo cambia los colores en las demás pantallas", async ({ api, enter, isMobile, browser }) => {
  test.skip(!isMobile, "El semáforo es de toda la plataforma: se mueve en un solo aparato.");
  // Con 7 de 8 van en 87%. Subir el amarillo de 86 a 88 solo les cambia el color a los que andan ahí, y no a lo de otras pruebas.
  const course = await shortCourse(api);
  const people = await accredit(api, course, Array.from({ length: 7 }, () => `Ramiro Color ${tag()}`));
  const late = await api.newPerson({ courseIds: [course.id] });
  const service = await api.newService({ name: `Planta Color ${tag()}`, courseIds: [course.id], userIds: [...people, late].map(({ id }) => id) });
  const list = `/gestion/servicios?search=${encodeURIComponent(service.name)}`;
  const { light } = await api.as("super").get<OrgSettings>("/settings");
  const page = await enter("super", list);
  const row = page.getByRole("row", { name: service.name });
  await expect(row).toContainText("87%");
  await expect(row).toContainText("Por corregir");
  try {
    await page.goto("/gestion/ajustes");
    await page.getByRole("button", { name: /^Semáforo/ }).click();
    const dialog = page.getByRole("dialog", { name: "Semáforo" });
    const yellow = dialog.getByLabel("Amarillo desde");
    await yellow.fill("95");
    await expect(dialog.getByText("El amarillo tiene que empezar antes que el verde.")).toBeVisible();
    await yellow.fill("88");
    // Antes de guardar ya se ve a quién le cambia.
    const sample = dialog.getByRole("list", { name: "Cómo quedarían los servicios" }).getByRole("listitem").filter({ hasText: service.name });
    await expect(sample).toContainText("Necesita plan");
    await expect(sample).toContainText("Hoy está: Por corregir");
    await dialog.getByRole("button", { name: "Guardar" }).dblclick();
    await expect(page.getByRole("button", { name: /^Semáforo/ })).toContainText("amarillo desde 88%");
    await page.goto(list);
    await expect(row).toContainText("Necesita plan");

    const admin = await enterAside(browser, api, "admin", "/gestion/ajustes");
    await expect(admin.getByText("Tu cuenta no tiene acceso a esta parte")).toBeVisible();
    await admin.context().close();
  } finally {
    await api.as("super").put("/settings/light", light);
  }
});
