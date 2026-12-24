/** El examen: contestarlo sin que se pierda nada, pase lo que pase, y saber enseguida si aprobó. */
import type { Page } from "@playwright/test";
import type { ExamAttempt, ExamIntro, QuestionInput } from "../apps/api/src/contract";
import { expect, test, type Api, type NewCourse, type Who } from "./support";

/** Alguien nuevo que ya terminó las clases del curso: solo le falta el examen. */
async function ready(api: Api, input: Parameters<Api["newCourse"]>[0] = {}) {
  const course = await api.newCourse({ lessons: 1, ...input });
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  return { course, guard };
}

const introOf = (api: Api, who: Who, course: NewCourse) => api.as(who).get<ExamIntro>(`/quizzes/${course.quizId}/intro`);

/** Cuántas respuestas del examen abierto ya llegaron a TSC. */
async function arrived(api: Api, who: Who, course: NewCourse) {
  const { openAttemptId } = await introOf(api, who, course);
  return (await api.as(who).get<ExamAttempt>(`/quizzes/attempts/${openAttemptId}`)).answers.length;
}

const question = (page: Page, number: number) => page.getByRole("group", { name: new RegExp(`^Pregunta ${number} de`) });
const next = (page: Page) => page.getByRole("button", { name: "Siguiente" }).click();
const handIn = (page: Page) => page.getByRole("button", { name: "Entregar examen" });

async function begin(page: Page) {
  await page.getByRole("button", { name: "Comenzar" }).click();
  await expect(question(page, 1)).toBeVisible();
}

/** Contesta de la pregunta `from` a la `to`. Se queda en la última. */
async function answer(page: Page, course: NewCourse, from: number, to: number, how: "right" | "wrong" = "right") {
  for (let number = from; number <= to; number += 1) {
    await question(page, number).getByText(course.questions[number - 1]![how], { exact: true }).click();
    if (number < to) {
      await next(page);
    }
  }
}

/** La ventana de entregar no hace caso al segundo toque de un doble toque. Este toque es largo. */
const CALM = { delay: 700 };
const accept = (page: Page, name: string) => page.getByRole("dialog").getByRole("button", { name }).click(CALM);

test("aprueba aunque toque dos veces los botones, y abre su constancia", async ({ api, enter, page }) => {
  const { course, guard } = await ready(api, { author: "instructor" });
  await api.as("admin").put(`/admin/courses/${course.id}`, { surveyMode: "ALWAYS" });
  await enter(guard, `/cursos/${course.id}`);
  await page.getByRole("link", { name: "Presentar el examen" }).click();
  await expect(page.getByRole("heading", { name: "¿Estás listo para el examen?" })).toBeVisible();
  await expect(page.getByText(guard.name)).toBeVisible();

  await page.getByRole("button", { name: "Comenzar" }).dblclick();
  await answer(page, course, 1, 5);
  await handIn(page).dblclick();
  await expect(page.getByRole("dialog")).toContainText("Contestaste todas las preguntas.");
  await accept(page, "Entregar examen");
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  expect((await introOf(api, guard, course)).attemptsUsed).toBe(1);

  // La encuesta va después del resultado, y se puede no contestar.
  const survey = page.getByRole("heading", { name: /^¿Cómo te explicó / });
  await expect(survey).toBeVisible();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(survey).toBeHidden();

  await page.getByRole("link", { name: "Ver mi constancia" }).click();
  await expect(page).toHaveURL(/\/constancias\//);
  // Atrás regresa al resultado y luego al curso, nunca al examen que ya entregó.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/cursos/${course.id}$`));
});

test("evalúa a quien lo capacitó, y ya no se le vuelve a preguntar", async ({ api, enter, page }) => {
  const { course, guard } = await ready(api, { author: "instructor", questions: 1 });
  await api.as("admin").put(`/admin/courses/${course.id}`, { surveyMode: "ALWAYS" });
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await answer(page, course, 1, 1);
  await handIn(page).click();
  await accept(page, "Entregar examen");

  const survey = page.getByRole("heading", { name: /^¿Cómo te explicó / });
  await expect(survey).toBeVisible();
  const send = page.getByRole("button", { name: "Enviar mis respuestas" });
  await expect(send).toBeDisabled();
  // Las preguntas se sortean: contesta la primera que salga, de estrellas o de Sí y No.
  const stars = page.locator("label").filter({ has: page.getByRole("radio", { name: "4 de 5" }) });
  await stars.or(page.getByRole("button", { name: "Sí", exact: true })).first().click();
  await send.click();
  await expect(page.getByText("Gracias por contestar")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await expect(survey).toHaveCount(0);
});

test("entrega con preguntas sin contestar, reprueba y queda cerrado hasta su refuerzo", async ({ api, enter, page, isMobile }) => {
  const { course, guard } = await ready(api);
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await answer(page, course, 1, 2);
  const handInFromHere = async () => {
    if (isMobile) {
      await page.getByRole("button", { name: "Ver todas las preguntas" }).click();
    }
    await handIn(page).click();
  };

  await handInFromHere();
  await expect(page.getByRole("dialog")).toContainText("Te faltan 3 preguntas por contestar");
  await accept(page, "Contestar las que faltan");
  await answer(page, course, 3, 3, "wrong");
  await expect(page.getByRole("button", { name: "Ir a la pregunta 4" })).toBeVisible();

  await handInFromHere();
  await expect(page.getByRole("dialog")).toContainText("Te faltan 2 preguntas por contestar");
  await accept(page, "Entregar así");
  await expect(page.getByRole("heading", { name: "Esta vez no alcanzó" })).toBeVisible();
  await expect(page.getByText("40%", { exact: true })).toBeVisible();
  await expect(page.getByText("Dejaste 2 preguntas sin contestar y cuentan como error.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vas a reforzar lo que faltó" })).toBeVisible();

  await page.goto(`/examen/${course.quizId}`);
  await expect(page.getByRole("heading", { name: "Primero va tu refuerzo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Comenzar" })).toHaveCount(0);
});

test("sin señal sigue contestando, al volver se manda todo y recargar no pierde nada", async ({ api, enter, page, context }) => {
  const { course, guard } = await ready(api);
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await answer(page, course, 1, 1);
  await expect(page.getByText("Guardado", { exact: true })).toBeVisible();

  await context.setOffline(true);
  await next(page);
  await answer(page, course, 2, 3);
  await expect(page.getByText(/^Sin señal, tus respuestas están guardadas en est/)).toBeVisible();
  expect(await arrived(api, guard, course)).toBe(1);

  await context.setOffline(false);
  await expect(page.getByText("Guardado", { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await arrived(api, guard, course)).toBe(3);

  await page.reload();
  await expect(question(page, 3).getByRole("radio", { name: course.questions[2]!.right })).toBeChecked();
  await expect(page.getByText("3 de 5 contestadas")).toBeVisible();
});

test("entrega sin señal, cierra la app, y al volver a abrirla se entrega sola", async ({ api, enter, page, context }) => {
  const { course, guard } = await ready(api, { questions: 2 });
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await context.setOffline(true);
  await answer(page, course, 1, 2);
  await handIn(page).click();
  await accept(page, "Entregar examen");
  await expect(page.getByRole("heading", { name: "Falta señal para entregar" })).toBeVisible();
  await page.close();

  await context.setOffline(false);
  const again = await context.newPage();
  await again.goto("/inicio");
  await expect(again.getByText("Tu examen ya se entregó.")).toBeVisible({ timeout: 20_000 });
  await again.goto(`/examen/${course.quizId}`);
  await expect(again.getByRole("heading", { name: "Ya aprobaste este examen" })).toBeVisible();
});

test("el botón de regresar pregunta antes, y al volver sigue donde iba", async ({ api, enter, page }) => {
  const { course, guard } = await ready(api);
  await enter(guard, `/cursos/${course.id}`);
  await page.getByRole("link", { name: "Presentar el examen" }).click();
  await begin(page);
  await answer(page, course, 1, 2);

  await page.goBack();
  await expect(page.getByRole("dialog")).toContainText("el tiempo sigue corriendo");
  await page.getByRole("button", { name: "Seguir en el examen" }).click();
  await expect(question(page, 2)).toBeVisible();

  await page.goBack();
  await page.getByRole("dialog").getByRole("button", { name: "Salir del examen" }).click();
  await expect(page).toHaveURL(new RegExp(`/cursos/${course.id}$`));
  await page.getByRole("link", { name: "Seguir el examen" }).click();
  await page.getByRole("link", { name: "Seguir mi examen" }).click();
  await expect(question(page, 2).getByRole("radio", { name: course.questions[1]!.right })).toBeChecked();
});

test("al acabarse el tiempo se entrega solo, aunque el teléfono traiga mal la hora", async ({ api, enter, page, isMobile }) => {
  test.skip(!isMobile, "Dura lo que el examen, y el reloj es el mismo en todos los aparatos.");
  test.slow();
  const { course, guard } = await ready(api, { quiz: { timeLimitMin: 1 } });
  await page.clock.setSystemTime(Date.now() + 3 * 3_600_000);
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await expect(page.getByRole("timer")).toHaveText(/^0?0:5\d$/);
  await answer(page, course, 1, 4);
  await expect(page).toHaveURL(/\/resultado\//, { timeout: 90_000 });
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await expect(page.getByText("Se acabó el tiempo")).toBeVisible();
  await expect(page.getByText("4 de 5", { exact: true })).toBeVisible();
});

test("contesta los siete tipos de pregunta", async ({ api, enter, page }) => {
  const steps = ["Quitar el seguro", "Apuntar a la base", "Apretar la palanca"];
  const more: QuestionInput[] = [
    { type: "MULTIPLE_CHOICE", prompt: "¿Qué anotas al recibir una visita?", options: [{ label: "Su nombre", correct: true }, { label: "Su hora de entrada", correct: true }, { label: "Su opinión" }] },
    { type: "TRUE_FALSE", prompt: "La bitácora se firma en cada relevo.", options: [{ label: "Verdadero", correct: true }, { label: "Falso" }] },
    { type: "FILL_IN_THE_BLANK", prompt: "La visita espera en la ___ hasta que la reciban en ___.", options: [{ label: "caseta" }, { label: "recepción" }] },
    { type: "SHORT_TEXT", prompt: "¿A qué número llamas en una emergencia?", options: [{ label: "911" }] },
    { type: "MATCHING", prompt: "Relaciona cada puerta con quien la usa.", options: [{ label: "Puerta 1", match: "Proveedores" }, { label: "Puerta 2", match: "Visitas" }] },
    { type: "ORDERING", prompt: "Ordena los pasos para usar el extintor.", options: steps.map((label) => ({ label })) }
  ];
  const { course, guard } = await ready(api, { questions: 1 });
  for (const input of more) {
    await api.as("admin").post(`/admin/quizzes/${course.quizId}/questions`, input);
  }
  await enter(guard, `/examen/${course.quizId}`);
  await begin(page);
  await answer(page, course, 1, 1);
  await next(page);
  await page.getByText("Su nombre", { exact: true }).click();
  await page.getByText("Su hora de entrada", { exact: true }).click();
  await next(page);
  await page.getByText("Verdadero", { exact: true }).click();
  await next(page);
  await page.getByLabel("Espacio 1").fill("caseta");
  await page.getByLabel("Espacio 2").fill("Recepcion");
  await next(page);
  await page.getByLabel("Tu respuesta").fill("911");
  await next(page);
  await page.getByLabel("Puerta 1").selectOption("Proveedores");
  await page.getByLabel("Puerta 2").selectOption("Visitas");
  await next(page);

  // Ver los pasos no es contestar: hay que mover alguno, o decir que ya están en orden.
  const rows = question(page, 7).getByRole("listitem");
  await expect(rows).toHaveCount(steps.length);
  await expect(page.getByText("6 de 7 contestadas")).toBeVisible();
  for (const [place, step] of steps.entries()) {
    const from = (await rows.allInnerTexts()).findIndex((text) => text.includes(step));
    for (let at = from; at > place; at -= 1) {
      await page.getByRole("button", { name: `Subir: ${step}` }).click();
    }
  }
  const inOrder = page.getByRole("button", { name: "Ya están en orden" });
  if (await inOrder.isVisible()) {
    await inOrder.click();
  }
  await expect(page.getByText("7 de 7 contestadas")).toBeVisible();
  await handIn(page).click();
  await accept(page, "Entregar examen");
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await expect(page.getByText("7 de 7", { exact: true })).toBeVisible();
});

test("quien arma el examen lo prueba sin que cuente", async ({ api, enter, page }) => {
  const course = await api.newCourse({ author: "instructor", questions: 2, quiz: { feedback: "FULL" } });
  await enter("instructor", `/examen/${course.quizId}`);
  await expect(page.getByRole("heading", { name: "Prueba el examen" })).toBeVisible();
  await begin(page);
  await expect(page.getByText("Vista previa. Este intento no cuenta.")).toBeVisible();
  await answer(page, course, 1, 2);
  await handIn(page).click();
  await accept(page, "Entregar examen");
  await expect(page.getByRole("heading", { name: "Aprobaste" })).toBeVisible();
  await expect(page.getByText("Este intento no cuenta ni deja constancia.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver mi constancia" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Probar otra vez" })).toBeVisible();
});
