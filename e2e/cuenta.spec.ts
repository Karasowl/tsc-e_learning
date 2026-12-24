/** Lo que deja a alguien fuera si se rompe: entrar, activar la cuenta, su contraseña, comprobar una constancia y enterarse. */
import type { Page } from "@playwright/test";
import type { Me, MyCertificates, NoticesPage } from "../apps/api/src/contract";
import { expect, keepSession, PASSWORD, settled, tag, test } from "./support";

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const identifierOf = (page: Page) => page.getByLabel("Correo, celular o número de empleado");
const passwordOf = (page: Page) => page.getByLabel("Contraseña", { exact: true });

async function logIn(page: Page, identifier: string, password = PASSWORD) {
  await identifierOf(page).fill(identifier);
  await passwordOf(page).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test("se equivoca de contraseña, solo corrige eso y llega a donde iba", async ({ api, page }) => {
  const employeeCode = `P-${tag()}${tag()}`;
  await api.newPerson({ employeeCode, email: null });
  await page.goto("/constancias");
  await expect(title(page)).toHaveText("Entra a tu cuenta");

  await logIn(page, employeeCode.toLowerCase(), "la-de-antes");
  await expect(page.getByRole("alert").filter({ hasText: "La contraseña no coincide" })).toBeVisible();
  await expect(identifierOf(page)).toHaveValue(employeeCode.toLowerCase());
  await expect(passwordOf(page)).toBeFocused();
  // Quedó seleccionada: escribir la reemplaza.
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/constancias$/);
});

test("activa su cuenta aunque se vaya la señal, y el enlace sirve una sola vez", async ({ api, page, context }) => {
  const { person, access } = await api.invite();
  const link = new URL(access.url).pathname;
  await page.goto(link);
  await expect(title(page)).toHaveText(`Hola, ${person.name.split(" ")[0]}`);
  await expect(page.getByText(person.email!)).toBeVisible();

  const activate = page.getByRole("button", { name: "Activar mi cuenta" });
  await page.getByLabel("Tu contraseña nueva").fill(PASSWORD);
  await context.setOffline(true);
  await activate.click();
  await expect(page.getByRole("alert").filter({ hasText: "No pudimos conectar" })).toBeVisible();
  await expect(page.getByLabel("Tu contraseña nueva")).toHaveValue(PASSWORD);

  await context.setOffline(false);
  await activate.dblclick();
  await expect(page).toHaveURL(/\/inicio$/);

  await page.goto(link);
  await expect(title(page)).toHaveText("Este enlace ya se usó");
});

test("con una contraseña temporal no pasa de ahí hasta poner la suya", async ({ api, page }) => {
  const guard = await api.newPerson();
  const { password } = await api.as("rh").post<{ password: string }>(`/people/${guard.id}/temporary-password`);
  await page.goto("/entrar");
  await logIn(page, guard.identifier, password);
  await expect(title(page)).toHaveText("Elige tu contraseña");

  await page.goto("/constancias");
  await expect(title(page)).toHaveText("Elige tu contraseña");
  await page.getByLabel("Tu contraseña nueva").fill("Una-que-solo-yo-se");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(/\/constancias$/);
});

test("en un teléfono de todos, al cerrar la app no queda la cuenta de nadie", async ({ api, page, context }) => {
  const guard = await api.newPerson();
  await page.goto("/entrar");
  await page.getByRole("checkbox", { name: /varias personas/ }).check();
  await logIn(page, guard.identifier);
  await expect(page).toHaveURL(/\/inicio$/);
  await page.close();

  const next = await context.newPage();
  await next.goto("/inicio");
  await expect(title(next)).toHaveText("Entra a tu cuenta");
  await expect(identifierOf(next)).toHaveValue("");
  await expect(next.getByRole("checkbox", { name: /varias personas/ })).toBeChecked();
});

test("un cliente comprueba una constancia y cada respuesta es distinta", async ({ api, page, context }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course);
  const certificate = (await api.as(guard).get<MyCertificates>("/me/certificates")).items[0]!;
  const ask = async (typed: string) => {
    await page.getByLabel("Código o folio de la constancia").fill(typed);
    await page.getByRole("button", { name: "Comprobar" }).click();
  };

  await page.goto("/verificar");
  await expect(title(page)).toHaveText("Comprobar una constancia");
  await context.setOffline(true);
  await ask(certificate.verifyUrl);
  await expect(title(page)).toHaveText("No pudimos consultarla");
  await context.setOffline(false);
  await expect(title(page)).toHaveText("Constancia válida", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: guard.name })).toBeVisible();
  await expect(page.getByText(`Acreditó ${course.title}`)).toBeVisible();

  await api.as("admin").post(`/certificates/${certificate.id}/revoke`, { reason: "Se emitió por error." });
  await ask(certificate.folio);
  await expect(title(page)).toHaveText("Constancia revocada");
  await expect(page.getByText(guard.name)).toHaveCount(0);

  await ask("ZZZZ-2222-ZZZZ");
  await expect(title(page)).toHaveText("Esa constancia no existe");
});

test("cambia su contraseña: aquí sigue dentro y en los demás equipos se cierra", async ({ api, enter, browser }) => {
  const guard = await api.newPerson();
  const elsewhere = await browser.newContext();
  await keepSession(elsewhere, guard.session);
  const other = await elsewhere.newPage();
  await other.goto("/inicio");
  await settled(other);

  const page = await enter(guard, "/perfil");
  await page.getByRole("button", { name: /^Contraseña/ }).click();
  const change = page.getByRole("dialog", { name: "Cambiar contraseña" });
  await change.getByLabel("Tu contraseña actual").fill(PASSWORD);
  await change.getByLabel("Tu contraseña nueva").fill("Una-que-solo-yo-se");
  await change.getByRole("button", { name: "Guardar contraseña" }).dblclick();
  await expect(page.getByText("Contraseña cambiada.")).toBeVisible();
  await page.reload();
  await expect(title(page)).toHaveText("Mi perfil");

  await other.reload();
  await expect(other.getByText("Tu sesión se cerró")).toBeVisible();
  await elsewhere.close();
});

test("para cambiar el celular con el que entra hay que saber su contraseña", async ({ api, enter }) => {
  const guard = await api.newPerson();
  const phone = `722${tag()}${tag().slice(0, 2)}`;
  const page = await enter(guard, "/perfil");
  await page.getByRole("button", { name: /^Celular/ }).click();
  const change = page.getByRole("dialog", { name: "Tu celular" });
  await change.getByLabel("Celular").fill(phone);
  await change.getByLabel("Tu contraseña actual").fill("no-es-la-suya");
  await change.getByRole("button", { name: "Guardar" }).click();
  await expect(change.getByText("Esa no es tu contraseña actual.")).toBeVisible();
  expect((await api.as(guard).get<Me>("/me")).phone).toBeNull();

  await change.getByLabel("Tu contraseña actual").fill(PASSWORD);
  await change.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Celular guardado. Ya puedes entrar con él.")).toBeVisible();
  // Sigue dentro, y de aquí en adelante también entra con él.
  await page.reload();
  await expect(title(page)).toHaveText("Mi perfil");
  await api.enterAgain({ ...guard, identifier: phone });
});

test("quien da capacitación escribe su presentación y la cambia", async ({ api, enter }) => {
  const teacher = await api.newPerson({ roles: ["TEACHER"] });
  const page = await enter(teacher, "/perfil");
  await page.getByRole("button", { name: "Escribir presentación" }).click();
  const box = page.getByRole("dialog", { name: "Tu presentación" });
  await box.getByLabel("Presentación").fill("Doce años en seguridad industrial.\nPregúntame lo que no quede claro.");
  await box.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Doce años en seguridad industrial.")).toBeVisible();
  await page.getByRole("button", { name: "Cambiar presentación" }).click();
  await expect(box.getByLabel("Presentación")).toHaveValue("Doce años en seguridad industrial.\nPregúntame lo que no quede claro.");
  expect((await api.as(teacher).get<Me>("/me")).bio).toContain("Doce años");
});

test("quien da capacitación dibuja su firma y queda guardada", async ({ api, enter }) => {
  const teacher = await api.newPerson({ roles: ["TEACHER"] });
  const page = await enter(teacher, "/perfil");
  await page.getByRole("button", { name: "Dibujar mi firma" }).click();
  const pad = (await page.getByRole("img", { name: "Espacio para firmar" }).boundingBox())!;
  const at = (x: number, y: number) => [pad.x + pad.width * x, pad.y + pad.height * y] as const;
  await page.mouse.move(...at(0.15, 0.7));
  await page.mouse.down();
  for (const [x, y] of [[0.3, 0.2], [0.4, 0.8], [0.55, 0.25], [0.7, 0.75], [0.85, 0.4]] as const) {
    await page.mouse.move(...at(x, y), { steps: 6 });
  }
  await page.mouse.up();
  await page.getByRole("button", { name: "Guardar firma" }).click();

  const saved = page.getByRole("img", { name: "Tu firma guardada" });
  await expect(saved).toBeVisible();
  await page.reload();
  await expect.poll(() => saved.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(300);
});

test("lee un anuncio completo y la campana lleva la cuenta", async ({ api, enter }) => {
  const guard = await api.newPerson();
  const service = await api.newService({ userIds: [guard.id] });
  const uniform = `Cambio de uniforme ${tag()}`;
  const news = { scope: "SERVICE", serviceId: service.id, publish: true };
  await api.as("admin").post("/announcements", { ...news, title: `Junta el viernes ${tag()}`, body: "A las 6 de la tarde, en la caseta." });
  await api.as("admin").post("/announcements", { ...news, title: uniform, body: "Desde el lunes.\n\nLunes: camisa blanca.\nMartes: camisa azul." });

  // A quien es nuevo ya le avisaron también de sus primeros cursos.
  const { unread } = await api.as(guard).get<NoticesPage>("/me/notices");

  const page = await enter(guard, "/avisos");
  const bell = page.getByRole("link", { name: /^Avisos: \d+ sin leer$/ });
  await expect(bell).toHaveAccessibleName(`Avisos: ${unread} sin leer`);
  await page.getByRole("link", { name: new RegExp(uniform) }).click();
  const full = page.getByRole("dialog", { name: uniform });
  await expect(full.getByText("camisa azul")).toBeVisible();
  expect(await full.getByText("camisa azul").innerText()).toContain("camisa blanca.\nMartes");

  // El botón de atrás del teléfono cierra el anuncio, no la pantalla.
  await page.goBack();
  await expect(full).toBeHidden();
  await expect(bell).toHaveAccessibleName(`Avisos: ${unread - 1} sin leer`);
  await page.getByRole("button", { name: "Marcar todos como leídos" }).dblclick();
  await expect(page.getByText("Todos leídos")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Todos leídos")).toBeVisible();
  await expect(bell).toHaveCount(0);
});
