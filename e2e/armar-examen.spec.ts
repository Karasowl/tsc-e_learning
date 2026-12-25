/**
 * Armar un examen: escribir las preguntas, pegarlas de un documento, poner sus reglas, publicarlo o
 * quitarlo, y revisar cómo le fue a alguien.
 */
import type { Locator, Page } from "@playwright/test";
import type { CourseEditor, QuizEditor } from "../apps/api/src/contract";
import { type Account, type Api, expect, keepSession, settled, tag, test } from "./support";

const examPath = (id: string) => `/gestion/examenes/${id}`;
const dialogOf = (page: Page) => page.getByRole("dialog");
const row = (page: Page, number: number) => page.getByRole("button", { name: new RegExp(`^Editar la pregunta ${number}(:|$)`) });
const asks = (page: Page) => page.getByRole("textbox", { name: "Pregunta", exact: true });

/** Preguntas de opción única como se escriben en un documento. La correcta es siempre "Reviso y anoto". */
const written = (count: number, broken: Record<number, "sin correcta" | "una opción"> = {}) =>
  Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const right = `b) Reviso y anoto ${number}${broken[number] === "sin correcta" ? "" : " *"}`;
    const options = broken[number] === "una opción" ? [right] : [`a) Lo dejo pasar ${number}`, right, `c) Espero al relevo ${number}`];
    return [`${number}. ¿Qué haces en el punto ${number} del rondín?`, ...options].join("\n");
  }).join("\n\n");

/** Un curso en borrador con su examen, vacío o ya con preguntas. */
async function draftExam(api: Api, questions = 0, author: Account = "instructor") {
  const me = api.as(author);
  const course = await me.post<CourseEditor>("/admin/courses", { title: `Rondín nocturno ${tag()}`, kind: "COURSE" });
  const { id } = await me.post<QuizEditor>(`/admin/courses/${course.id}/quizzes`, { title: "Examen de rondines" });
  if (questions > 0) {
    await me.post(`/admin/quizzes/${id}/bulk`, { text: written(questions), dryRun: false });
  }
  return { id, courseTitle: course.title };
}

const isActive = (target: Locator) => target.evaluate((element) => element === document.activeElement);
/** Llega con esa tecla, como quien no usa el ratón. */
async function reach(page: Page, target: Locator, key: "Tab" | "Shift+Tab" | "ArrowDown") {
  for (let step = 0; step < 50 && !(await isActive(target)); step += 1) {
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test("un examen de cinco tipos de pregunta se arma y se publica solo con el teclado", async ({ api, enter }, { project }) => {
  test.skip(project.name === "telefono", "En el teléfono se arma con el dedo: lo cubren las demás.");
  const exam = await draftExam(api);
  const page = await enter("instructor", examPath(exam.id));
  const { keyboard } = page;
  const topic = page.getByRole("textbox", { name: "Tema (opcional)" });
  /** Cada texto en su renglón, y Enter para pasar al que sigue. */
  const fill = async (...lines: string[]) => {
    for (const line of lines) {
      await keyboard.type(line);
      await keyboard.press("Enter");
    }
  };
  const pickType = async (from: string, to: string) => {
    await reach(page, page.getByRole("button", { name: from, exact: true }), "Shift+Tab");
    await keyboard.press("Enter");
    await reach(page, page.getByRole("menuitem", { name: to }), "ArrowDown");
    await keyboard.press("Enter");
  };
  /** Enter en el tema guarda y abre la que sigue, con el cursor ya en la pregunta. */
  const next = async (number: number) => {
    await expect(topic).toBeFocused();
    await keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: `Pregunta ${number}, nueva` })).toBeVisible();
  };

  await reach(page, page.getByRole("button", { name: "Escribir la primera" }), "Tab");
  await keyboard.press("Enter");
  await expect(asks(page)).toBeFocused();
  // Enter en el último renglón, que está vacío, pasa al tema.
  await fill("¿Quién autoriza la entrada de una visita?", "El guardia", "El residente", "Nadie", "");
  await keyboard.type("Rondines");
  await reach(page, page.getByRole("button", { name: "La B es correcta" }), "Shift+Tab");
  await keyboard.press("Space");
  await reach(page, topic, "Tab");
  await next(2);

  await pickType("Una respuesta correcta", "Verdadero o falso");
  await fill("El gafete se devuelve al salir.");
  await keyboard.press("Space");
  await reach(page, topic, "Tab");
  await next(3);

  await pickType("Verdadero o falso", "Completar la frase");
  await fill("Toda visita entrega su ___ y recibe un ___.", "identificación / INE", "gafete");
  await next(4);

  await pickType("Completar la frase", "Relacionar");
  await fill("Relaciona cada clave con lo que quiere decir.", "10-4", "Enterado", "10-20", "Ubicación", "10-78", "Apoyo", "");
  await next(5);

  await pickType("Relacionar", "Ordenar pasos");
  await fill("Ordena la revisión de un vehículo.", "Pides que apague el motor", "Revisas la cajuela", "Anotas las placas", "");
  await reach(page, page.getByRole("button", { name: "Guardar", exact: true }), "Tab");
  await keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "5 preguntas, 5 puntos en total" })).toBeVisible();
  for (const [index, right] of [/El residente/, /Verdadero/, /identificación, gafete/, /10-4: Enterado/, /1 Pides que apague el motor/].entries()) {
    await expect(row(page, index + 1)).toHaveAccessibleDescription(right);
    await expect(row(page, index + 1)).toHaveAccessibleDescription(/Rondines · 1\spunto/);
  }
  await reach(page, page.getByRole("button", { name: "Publicar examen" }), "Shift+Tab");
  await keyboard.press("Enter");
  await expect(page.getByText("Examen listo. Se va a pedir cuando se publique el curso.")).toBeVisible();
});

test("quitar opciones no mueve cuál es la correcta, y lo que está a medias no se publica", async ({ api, enter }) => {
  const exam = await draftExam(api, 3);
  const page = await enter("instructor", examPath(exam.id));
  await row(page, 2).click();
  await page.getByRole("button", { name: "Quitar la opción A" }).click();
  // La que era B subió a ser A, y sigue siendo la buena.
  await expect(page.getByRole("textbox", { name: "Opción A" })).toHaveValue("Reviso y anoto 2");
  await expect(page.getByRole("button", { name: "La A es correcta" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Agregar opción" }).click();
  await page.getByRole("textbox", { name: "Opción C" }).fill("Aviso por radio");
  await page.getByRole("button", { name: "Quitar la opción A" }).click();
  // Sin la buena, ninguna otra toma su lugar.
  await expect(page.getByRole("button", { name: /^La . es correcta$/, pressed: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar pregunta" }).click();
  await expect(page.getByText("Pregunta guardada. Le falta algo.")).toBeVisible();
  await expect(row(page, 2)).toHaveAccessibleDescription(/Marca cuál es la respuesta correcta\./);

  await page.getByRole("button", { name: "Publicar examen" }).click();
  await expect(dialogOf(page)).toContainText("A la pregunta 2 le falta algo: Marca cuál es la respuesta correcta.");
  await dialogOf(page).getByRole("button", { name: "Corregir la 2" }).click();
  await page.getByRole("button", { name: "La B es correcta" }).click();
  // Los puntos se borran y se vuelven a escribir.
  await page.getByRole("button", { name: "Vale 1 punto" }).click();
  const points = page.getByRole("textbox", { name: "Puntos" });
  await points.fill("");
  await expect(points).toHaveValue("");
  await points.fill("3");
  await page.getByRole("button", { name: "Guardar pregunta" }).click();
  await expect(page.getByRole("heading", { name: "3 preguntas, 5 puntos en total" })).toBeVisible();
  await expect(row(page, 2)).toHaveAccessibleDescription(/Aviso por radio.*3\spuntos/);
  await page.getByRole("button", { name: "Publicar examen" }).click();
  await expect(page.getByText("Examen listo. Se va a pedir cuando se publique el curso.")).toBeVisible();
});

test("pegar veinte preguntas con dos mal escritas, corregirlas y acomodarlas", async ({ api, enter }) => {
  const exam = await draftExam(api);
  const page = await enter("instructor", examPath(exam.id));
  await page.getByRole("button", { name: "Pegar varias" }).click();
  const text = page.getByRole("textbox", { name: "Tus preguntas" });
  await text.fill("esto no trae preguntas");
  await page.getByRole("button", { name: "Revisar preguntas" }).click();
  await expect(page.getByText("No se encontró ninguna pregunta")).toBeVisible();
  await text.fill(`Tema: Rondines\n\n${written(20, { 5: "sin correcta", 14: "una opción" })}`);
  await page.getByRole("button", { name: "Revisar preguntas" }).click();

  const dialog = page.getByRole("dialog", { name: "Se entendieron 20 preguntas" });
  await expect(dialog).toContainText("A 2 les falta algo");
  // Lo que hay que corregir va primero.
  const [first, second] = await dialog.getByRole("listitem").filter({ hasText: "¿Qué haces" }).all();
  await expect(first!).toContainText(/punto 5 .*Marca cuál es la respuesta correcta\./);
  await expect(second!).toContainText(/punto 14 .*Necesita al menos dos opciones\./);
  await dialog.getByRole("button", { name: "Agregar 20 preguntas" }).click();

  await expect(page.getByRole("heading", { name: "20 preguntas, 20 puntos en total" })).toBeVisible();
  await expect(page.getByText("A 2 preguntas les falta algo")).toBeVisible();
  await page.getByRole("button", { name: "Corregir la 5" }).click();
  await page.getByRole("button", { name: "La B es correcta" }).click();
  await page.getByRole("button", { name: "Guardar pregunta" }).click();
  await expect(page.getByText("A una pregunta le falta algo")).toBeVisible();
  await expect(row(page, 5)).toHaveAccessibleDescription(/Reviso y anoto 5.*Rondines/);

  await page.getByRole("button", { name: "Ordenar" }).click();
  await page.getByRole("button", { name: "Bajar la pregunta 1", exact: true }).click();
  await page.getByRole("button", { name: "Guardar orden" }).click();
  await expect(row(page, 1)).toHaveAccessibleName(/punto 2 del rondín/);
  await expect(row(page, 2)).toHaveAccessibleName(/punto 1 del rondín/);
});

test("las reglas se dicen en palabras mientras se escriben, y no se pierden al cambiar de pestaña", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const page = await enter("instructor", `${examPath(course.quizId)}?vista=reglas`);
  await expect(page.getByText("Salen las 5 preguntas, 20 minutos, se aprueba con 80%, que son 4 de 5.")).toBeVisible();
  await page.getByRole("textbox", { name: "Cuántas le salen a cada quien" }).fill("4");
  await page.getByRole("textbox", { name: "Minutos para contestarlo" }).fill("");
  const passing = page.getByRole("textbox", { name: "Con cuánto se aprueba" });
  await passing.fill("");
  await expect(page.getByText("Salen 4 de 5 preguntas, sin límite de tiempo.")).toBeVisible();
  await passing.fill("75");
  await expect(page.getByText("Salen 4 de 5 preguntas, sin límite de tiempo, se aprueba con 75%, que son 3 de 4.")).toBeVisible();

  await page.getByRole("tab", { name: "Vista previa" }).click();
  await dialogOf(page).getByRole("button", { name: "Seguir aquí" }).click();
  await expect(passing).toHaveValue("75");
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByText("Reglas guardadas. Valen para quien lo empiece desde ahora.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Cambios sin guardar" })).toHaveCount(0);

  // Ya guardadas no pregunta, y al probarlo se ven.
  await page.getByRole("tab", { name: "Vista previa" }).click();
  await expect(page.getByText("Pregunta 1 de 5")).toBeVisible();
  await page.getByRole("button", { name: "Presentarlo de prueba" }).click();
  await expect(page).toHaveURL(new RegExp(`/examen/${course.quizId}/presentar$`));
  await expect(page.getByText(/Este intento no cuenta/)).toBeVisible();
  await expect(page.getByText(/^Pregunta 1 de 4/).first()).toBeVisible();
});

test("dejar un curso sin su único examen advierte a quién acredita, y lo ya presentado se conserva", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  const warning = "Es el único examen del curso. Al quitarlo, quien ya vio todas las clases queda acreditado en ese momento.";
  const page = await enter("instructor", examPath(course.quizId));
  const act = async (name: string) => {
    await page.getByRole("button", { name: "Más acciones del examen" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await act("Regresar a borrador");
  await expect(dialogOf(page)).toContainText(warning);
  await dialogOf(page).getByRole("button", { name: "Cancelar" }).click();
  await act("Quitar examen");
  await expect(dialogOf(page)).toContainText(warning);
  await expect(dialogOf(page)).toContainText("Se borra con sus 5 preguntas. No se puede recuperar.");
  await dialogOf(page).getByRole("button", { name: "Cancelar" }).click();

  // Alguien lo presenta: desde ahí ya no se borra, se archiva.
  await api.takeExam(guard, course, 1);
  await page.reload();
  await act("Archivar examen");
  await expect(dialogOf(page)).toContainText("Ya lo presentaron 1 vez, así que no se borra");
  await dialogOf(page).getByRole("button", { name: "Archivar examen" }).click();
  await expect(page).toHaveURL(new RegExp(`/gestion/cursos/${course.id}`));

  await page.goto(`${examPath(course.quizId)}?vista=resultados`);
  await expect(page.getByText("Este examen está archivado")).toBeVisible();
  await expect(page.getByText("0 de 1 intento")).toBeVisible();
  await page.getByRole("button", { name: "Regresarlo a borrador" }).click();
  await expect(page.getByText("El examen está otra vez en borrador")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publicar examen" })).toBeVisible();
});

test("quien no lo puede cambiar solo lo consulta, y a otro instructor no le sale", async ({ api, enter, browser }) => {
  const course = await api.newCourse({ author: "instructor" });
  const page = await enter("rh", examPath(course.quizId));
  await expect(page.getByText("Aquí solo puedes consultar")).toBeVisible();
  await expect(page.getByRole("list", { name: "Preguntas del examen" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByText("Reviso y anoto 1")).toBeVisible();
  await expect(page.getByRole("button", { name: /Agregar pregunta|Pegar varias|Ordenar|Editar la pregunta|Publicar/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Reglas" }).click();
  await expect(page.getByText("Se cierra hasta que alguien lo refuerce")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Más acciones del examen" })).toBeVisible();

  const context = await browser.newContext();
  await keepSession(context, await api.sessionOf("instructor2"));
  const other = await context.newPage();
  await other.goto(examPath(course.quizId));
  await expect(other.getByText("No encontramos ese examen.")).toBeVisible();
  await context.close();
});

test("sin señal no se pierde la pregunta, y un doble toque la guarda una sola vez", async ({ api, enter, context }) => {
  const exam = await draftExam(api, 2);
  const page = await enter("instructor", examPath(exam.id));
  await page.getByRole("button", { name: "Agregar pregunta" }).click();
  await asks(page).fill("¿Qué haces si llega un paquete sin remitente?");
  await page.getByRole("textbox", { name: "Opción A" }).fill("Lo abres");
  await page.getByRole("textbox", { name: "Opción B" }).fill("No lo tocas y avisas");
  await page.getByRole("button", { name: "La B es correcta" }).click();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Revisa tu señal" })).toBeVisible();
  // Tampoco se pierde al querer cerrarla o salir a medias.
  await page.keyboard.press("Escape");
  await dialogOf(page).getByRole("button", { name: "Seguir aquí" }).click();
  await page.getByRole("link", { name: exam.courseTitle }).click();
  await dialogOf(page).getByRole("button", { name: "Seguir aquí" }).click();
  await expect(asks(page)).toHaveValue("¿Qué haces si llega un paquete sin remitente?");

  await context.setOffline(false);
  await page.getByRole("button", { name: "Guardar", exact: true }).dblclick();
  await expect(page.getByRole("heading", { name: "3 preguntas, 3 puntos en total" })).toBeVisible();
  await expect(row(page, 3)).toHaveAccessibleDescription(/No lo tocas y avisas/);
  await page.reload();
  await settled(page);
  await expect(page.getByRole("heading", { name: "3 preguntas, 3 puntos en total" })).toBeVisible();
});

test("revisar un intento: qué falló, qué era lo correcto y de ahí a su refuerzo", async ({ api, enter }) => {
  const course = await api.newCourse({ author: "instructor" });
  const guard = await api.newPerson({ name: `Isidro Intento ${tag()}`, courseIds: [course.id] });
  await api.finishLessons(guard, course);
  const { attemptId } = await api.takeExam(guard, course, 3);

  const page = await enter("instructor", `/gestion/intentos/${attemptId}`);
  await expect(page.getByRole("heading", { level: 1, name: guard.name })).toBeVisible();
  await expect(page.getByText("60%", { exact: true })).toBeVisible();
  await expect(page.getByText("3 de 5", { exact: true })).toBeVisible();
  // De entrada, solo lo que falló.
  await expect(page.getByRole("article")).toHaveCount(2);
  const wrong = page.getByRole("article").filter({ hasText: course.questions[3]!.prompt });
  await expect(wrong).toContainText(course.questions[3]!.wrong);
  await expect(wrong).toContainText(course.questions[3]!.right);
  await page.getByRole("button", { name: "Todas, 5" }).click();
  await expect(page.getByRole("article")).toHaveCount(5);

  await page.getByRole("link", { name: "Ir a su refuerzo" }).click();
  await expect(page).toHaveURL(/\/gestion\/refuerzos\/.+/);
  await expect(page.getByRole("heading", { level: 1, name: guard.name })).toBeVisible();
  // Al volver sigue viendo todas.
  await page.goBack();
  await expect(page.getByRole("article")).toHaveCount(5);

  // Mientras alguien lo está presentando, sus respuestas no se ven.
  const busy = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(busy, course);
  const open = await api.as(busy).post<{ id: string }>("/quizzes/attempts", { quizId: course.quizId });
  await page.goto(`/gestion/intentos/${open.id}`);
  await expect(page.getByText("Todavía lo está presentando")).toBeVisible();
});
