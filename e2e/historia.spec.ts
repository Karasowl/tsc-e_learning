/**
 * El recorrido completo, con gente nueva y cada quien en su propio aparato. La superadministración
 * nombra a quien administra, esa persona nombra a quien capacita, quien capacita arma su curso con
 * examen y lo asigna, el guardia reprueba, lo refuerzan, aprueba, recibe su constancia y evalúa a
 * quien lo capacitó, y al cliente le llega solo lo que TSC decide contarle.
 */
import type { Browser, Page } from "@playwright/test";
import type { ClientReportDetail, MyCertificates, PersonCreated } from "../apps/api/src/contract";
import { expect, keepSession, type NewPerson, PASSWORD, settled, tag, test } from "./support";

async function device(browser: Browser, path: string, who?: NewPerson): Promise<Page> {
  const context = await browser.newContext();
  if (who) {
    await keepSession(context, who.session);
  }
  const page = await context.newPage();
  await page.goto(path);
  await settled(page);
  return page;
}

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });
/** Lo que se acaba de abrir no hace caso al segundo toque de un doble toque. Este toque es largo. */
const CALM = { delay: 700 };

const QUESTIONS = `Tema: Accesos

1. ¿Qué pides primero a una visita?
a) Su identificación *
b) Su número de placas

2. ¿Dónde anotas la hora de entrada?
a) En tu celular
b) En la bitácora *`;
const RIGHT = ["Su identificación", "En la bitácora"];
const WRONG = ["Su número de placas", "En tu celular"];

/** Presenta el examen desde la pantalla y lo entrega. */
async function present(page: Page, answers: string[]) {
  await page.getByRole("button", { name: "Comenzar" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  for (const [index, words] of answers.entries()) {
    await page.getByRole("group", { name: new RegExp(`^Pregunta ${index + 1} de`) }).getByText(words, { exact: true }).click();
    if (index < answers.length - 1) {
      await page.getByRole("button", { name: "Siguiente" }).click();
    }
  }
  await page.getByRole("button", { name: "Entregar examen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entregar examen" }).click(CALM);
}

test("de nombrar a quien administra al reporte para el cliente, con todo lo que pasa en medio", async ({ api, enter, browser }) => {
  test.setTimeout(240_000);
  const title = `Control de accesos ${tag()}`;
  const teacher = await api.newPerson({ name: `Noemí Capacita ${tag()}` });
  const guard = await api.newPerson({ name: `Luis Vigila ${tag()}` });
  const service = await api.newService({ userIds: [guard.id] });

  // La superadministración da de alta a quien va a administrar, y le sale su enlace para entrar.
  const top = await enter("super", "/gestion/equipo");
  await top.getByRole("button", { name: "Nombrar administrador" }).click();
  await top.getByRole("dialog").getByRole("button", { name: "Todavía no tiene cuenta" }).click();
  await top.getByLabel("Administración completa").check();
  await top.getByRole("button", { name: "Seguir con sus datos" }).click();
  await top.getByLabel("Nombre completo").fill(`Olga Administra ${tag()}`);
  await top.getByLabel("Correo").fill(`prueba-${tag()}${tag()}@tsc.local`);
  const [created] = await Promise.all([
    top.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/people"),
    top.getByRole("button", { name: "Dar de alta" }).click()
  ]);
  await expect(top.getByRole("dialog", { name: "Acceso de Olga" }).getByRole("img", { name: /^Código QR/ })).toBeVisible();

  // Olga activa su cuenta en su teléfono y nombra a quien va a capacitar.
  const { access } = (await created.json()) as PersonCreated;
  const admin = await device(browser, new URL(access.url).pathname);
  await admin.getByLabel("Tu contraseña nueva").fill(PASSWORD);
  await admin.getByRole("button", { name: "Activar mi cuenta" }).click();
  await expect(admin).toHaveURL(/\/gestion$/);
  await admin.goto("/gestion/instructores");
  await admin.getByRole("button", { name: "Nombrar instructor" }).click();
  const naming = admin.getByRole("dialog");
  await naming.getByLabel("¿Quién?").fill(teacher.name);
  await naming.getByRole("button", { name: teacher.name }).click();
  await naming.getByRole("radio", { name: /^Instructor(?! con)/ }).check();
  await naming.getByRole("button", { name: "Nombrar instructor" }).click();
  await expect(heading(admin, teacher.name)).toBeVisible();
  await expect(admin.getByRole("switch", { name: "Crear cursos y exámenes" })).toBeChecked();
  await expect(admin.getByRole("switch", { name: "Administrar clientes y servicios" })).toHaveCount(0);

  // Noemí entra con lo nuevo, arma su curso con dos clases y pega las preguntas del examen.
  await api.enterAgain(teacher);
  const trainer = await device(browser, "/gestion/cursos/nuevo", teacher);
  await trainer.getByRole("radio", { name: /^Un curso/ }).check();
  await trainer.getByRole("button", { name: "Continuar" }).click();
  await trainer.getByRole("textbox", { name: "Nombre del curso" }).fill(title);
  await trainer.getByRole("button", { name: "Continuar" }).click();
  await trainer.getByRole("button", { name: "Crear curso" }).click();
  await expect(heading(trainer, title)).toBeVisible();
  const coursePath = new URL(trainer.url()).pathname;
  const course = coursePath.split("/").pop()!;
  await trainer.getByRole("textbox", { name: "Nombre de la clase nueva" }).first().click();
  for (const name of ["Pide la identificación", "Anota la entrada"]) {
    await trainer.keyboard.type(name);
    await trainer.keyboard.press("Enter");
  }
  await trainer.getByRole("link", { name: /Pide la identificación/ }).first().click();
  await trainer.getByRole("textbox", { name: "Texto de la clase" }).click();
  await trainer.keyboard.type("Pide la identificación y compara la foto.");
  await trainer.getByRole("link", { name: "Clase siguiente" }).click();
  await expect(heading(trainer, "Clase 2 de 2")).toBeVisible();
  await trainer.getByRole("textbox", { name: "Texto de la clase" }).click();
  await trainer.keyboard.type("Escribe la hora en la bitácora.");
  await expect(trainer.getByRole("region", { name: "Guardado y otras clases" }).getByText("Guardado", { exact: true })).toBeVisible({ timeout: 20_000 });
  await trainer.goto(coursePath);
  await trainer.getByRole("textbox", { name: "Nombre del examen nuevo" }).fill("Examen final");
  await trainer.getByRole("button", { name: "Agregar examen" }).click();
  await trainer.getByRole("link", { name: /^Examen final/ }).click();
  await trainer.getByRole("button", { name: "Pegar varias" }).click();
  await trainer.getByRole("textbox", { name: "Tus preguntas" }).fill(QUESTIONS);
  await trainer.getByRole("button", { name: "Revisar preguntas" }).click();
  await trainer.getByRole("dialog", { name: "Se entendieron 2 preguntas" }).getByRole("button", { name: "Agregar 2 preguntas" }).click();
  await expect(heading(trainer, /^2 preguntas/)).toBeVisible();

  // Lo publica con su examen y se lo asigna al guardia.
  await trainer.goto(coursePath);
  await trainer.getByRole("button", { name: "Publicar", exact: true }).click();
  await trainer.getByRole("dialog").getByRole("button", { name: "Publicar", exact: true }).click();
  await trainer.getByRole("button", { name: "Asignar curso" }).click();
  const giving = trainer.getByRole("dialog");
  await giving.getByRole("searchbox", { name: "¿A quiénes?" }).fill(guard.name);
  await giving.getByRole("group", { name: "Resultados" }).getByRole("button", { name: guard.name }).click();
  await giving.getByRole("button", { name: "Asignar a 1 persona" }).click();
  await expect(trainer.getByRole("tab", { name: "Personas 1" })).toBeVisible();
  // La administración lo pide en el servicio de Luis, y quiere que siempre se evalúe a quien capacita.
  await api.as("admin").put(`/services/${service.id}/courses`, { courses: [{ courseId: course }] });
  await api.as("admin").put(`/admin/courses/${course}`, { surveyMode: "ALWAYS" });

  // Luis toma sus clases y no alcanza en el examen: se cierra hasta que lo refuercen.
  const phone = await device(browser, "/cursos", guard);
  await phone.getByRole("link", { name: title }).first().click();
  await phone.getByRole("link", { name: "Empezar el curso", exact: true }).click();
  await phone.getByRole("button", { name: "Completar y seguir" }).click(CALM);
  await expect(phone.getByText("Clase 2 de 2")).toBeVisible();
  await phone.getByRole("button", { name: "Completar y seguir" }).click(CALM);
  await expect(heading(phone, "¿Estás listo para el examen?")).toBeVisible();
  const exam = new URL(phone.url()).pathname;
  await present(phone, WRONG);
  await expect(heading(phone, "Esta vez no alcanzó")).toBeVisible();
  await phone.goto(exam);
  await expect(heading(phone, "Primero va tu refuerzo")).toBeVisible();

  // A Noemí le llega el aviso, ve qué falló, lo refuerza y le libera el examen.
  await trainer.goto("/avisos");
  await expect(trainer.getByRole("main").getByText(guard.name).first()).toBeVisible();
  await trainer.goto("/gestion/refuerzos");
  await trainer.getByRole("searchbox", { name: "Buscar colaborador" }).fill(guard.name);
  await trainer.getByRole("link", { name: guard.name }).click();
  await expect(trainer.getByRole("main").getByText(WRONG[0]!).first()).toBeVisible();
  await trainer.getByRole("button", { name: "Liberar examen" }).click();
  const releasing = trainer.getByRole("dialog");
  await releasing.getByLabel("En sitio").check();
  await releasing.getByLabel("¿Qué repasaron?").fill("Practicamos la entrada de una visita, con la bitácora en la mano.");
  await releasing.getByRole("button", { name: "Liberar examen" }).click();
  await expect(trainer.getByText(/^Lo liberó Noemí Capacita/)).toBeVisible();

  // Luis lo presenta otra vez, aprueba, evalúa a quien lo capacitó y tiene su constancia.
  await phone.goto(exam);
  await present(phone, RIGHT);
  await expect(heading(phone, "Aprobaste")).toBeVisible();
  await expect(heading(phone, /^¿Cómo te explicó Noemí/)).toBeVisible();
  const stars = phone.locator("label").filter({ has: phone.getByRole("radio", { name: "4 de 5" }) });
  await stars.or(phone.getByRole("button", { name: "Sí", exact: true })).first().click();
  await phone.getByRole("button", { name: "Enviar mis respuestas" }).click();
  await expect(phone.getByText("Gracias por contestar")).toBeVisible();
  await phone.getByRole("link", { name: "Ver mi constancia" }).click();
  await expect(phone).toHaveURL(/\/constancias\//);

  // Olga prepara el reporte del cliente y decide que no lleve nombres: ni en la hoja ni en lo guardado.
  await admin.goto(`/gestion/reportes/clientes/nuevo?serviceId=${service.id}&periodo=actual`);
  const sheet = admin.getByRole("article");
  await expect(sheet).toContainText(guard.name);
  await expect(sheet).toContainText(title);
  await admin.getByRole("switch", { name: /^Lista de colaboradores/ }).uncheck();
  await expect(sheet).not.toContainText(guard.name);
  await admin.getByRole("button", { name: "Guardar reporte" }).click();
  await expect(heading(admin, /^Reporte para/)).toBeVisible();
  const report = await api.as("admin").get<ClientReportDetail>(`/client-reports/${new URL(admin.url()).pathname.split("/").pop()}`);
  expect(JSON.stringify(report)).not.toContain(guard.name);

  // Y el cliente comprueba la constancia sin tener cuenta.
  const { items } = await api.as(guard).get<MyCertificates>("/me/certificates");
  const client = await device(browser, new URL(items[0]!.verifyUrl).pathname);
  await expect(heading(client, "Constancia válida")).toBeVisible();
  await expect(client.getByText(`Acreditó ${title}`)).toBeVisible();

  for (const page of [admin, trainer, phone, client]) {
    await page.context().close();
  }
});
