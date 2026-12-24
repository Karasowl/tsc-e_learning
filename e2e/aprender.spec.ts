/** Lo que más se usa: saber qué sigue, tomar un curso clase por clase y qué falta para acreditarlo. */
import type { Page } from "@playwright/test";
import type { AssignmentsPage, CourseDetail } from "../apps/api/src/contract";
import { expect, settled, tag, test, type Api, type NewCourse, type NewPerson, type Who } from "./support";

/** Alguien nuevo con ese curso por vencer, para que sea lo primero que le sale en el inicio. */
async function learner(api: Api, course: NewCourse): Promise<NewPerson> {
  const person = await api.newPerson();
  await api.as("admin").post("/assignments", { courseIds: [course.id], userIds: [person.id], dueDays: 3 });
  return person;
}

async function changeAssignments(api: Api, person: NewPerson, action: "REMOVE" | "PAUSE", course?: NewCourse) {
  const admin = api.as("admin");
  const { items } = await admin.get<AssignmentsPage>(`/assignments?userId=${person.id}${course ? `&courseId=${course.id}` : ""}`);
  await admin.post("/assignments/bulk", { ids: items.map(({ id }) => id), action });
}

const lessonsDone = async (api: Api, who: Who, course: NewCourse) => (await api.as(who).get<CourseDetail>(`/courses/${course.id}`)).lessonsDone;

const sheetOf = (course: NewCourse) => new RegExp(`/cursos/${course.id}$`);
const lessonOf = (course: NewCourse, number: number) => new RegExp(`/clase/${course.lessonIds[number - 1]}(\\?previa=1)?$`);

/** El botón de lo que sigue, cuando le toca a la persona. */
const doNext = (page: Page) => page.getByRole("link", { name: /^(Empezar|Seguir|Presentar)/ });

/** Una clase recién abierta no hace caso al segundo toque de un doble toque. Este toque es largo. */
const CALM = { delay: 700 };
const complete = (page: Page) => page.getByRole("button", { name: "Completar y seguir" }).click(CALM);

test("toma un curso de principio a fin, aunque toque dos veces el botón", async ({ api, enter, page }) => {
  const course = await api.newCourse({ lessons: 3 });
  const guard = await learner(api, course);
  await enter(guard, "/inicio");
  await expect(page.getByRole("heading", { name: course.title })).toBeVisible();
  await page.getByRole("link", { name: "Empezar el curso", exact: true }).click();
  await expect(page).toHaveURL(lessonOf(course, 1));
  await expect(page.getByText("Clase 1 de 3")).toBeVisible();

  await page.getByRole("heading", { name: "Clase 1 del curso" }).click(CALM);
  await page.getByRole("button", { name: "Completar y seguir" }).dblclick({ delay: 200 });
  await expect(page).toHaveURL(lessonOf(course, 2));
  await expect(page.getByText("Ganaste 10 puntos")).toBeVisible();
  expect(await lessonsDone(api, guard, course)).toBe(1);

  await complete(page);
  await expect(page).toHaveURL(lessonOf(course, 3));
  await complete(page);
  await expect(page).toHaveURL(new RegExp(`/examen/${course.quizId}$`));

  // Las clases no se amontonan en el historial: atrás regresa a donde empezó, y ya dice lo que sigue.
  await page.goBack();
  await expect(page).toHaveURL(/\/inicio$/);
  await expect(page.getByRole("link", { name: "Presentar el examen", exact: true })).toBeVisible();
});

test("sin señal sigue con sus clases y lo que termina se manda solo", async ({ api, enter, page, context }) => {
  const course = await api.newCourse();
  const guard = await learner(api, course);
  await enter(guard, "/cursos");
  const tile = page.getByRole("link", { name: new RegExp(course.title) });
  const following = page.waitForResponse((response) => response.url().includes(`/lessons/${course.lessonIds[1]}`));
  await tile.click();
  await page.getByRole("link", { name: "Empezar el curso", exact: true }).click();
  await expect(page.getByText("Clase 1 de 2")).toBeVisible();
  await (await following).finished();

  await context.setOffline(true);
  await complete(page);
  await expect(page).toHaveURL(lessonOf(course, 2));
  await complete(page);
  await expect(page).toHaveURL(sheetOf(course));
  await expect(page.getByText("Falta mandar tu avance")).toBeVisible();
  await page.getByRole("link", { name: "Cursos", exact: true }).click();
  await expect(tile).toContainText("Falta mandar tu avance");

  await context.setOffline(false);
  await expect(tile).toContainText("Presentar el examen", { timeout: 20_000 });
  expect(await lessonsDone(api, guard, course)).toBe(2);
});

test("lo que está cerrado dice qué falta y lleva ahí", async ({ api, enter, page }) => {
  const [first, second] = await Promise.all([api.newCourse(), api.newCourse()]);
  await api.as("admin").put(`/admin/courses/${second.id}/prerequisites`, { courseIds: [first.id] });
  const guard = await api.newPerson({ courseIds: [first.id, second.id] });

  await enter(guard, `/cursos/${first.id}/clase/${first.lessonIds[1]}`);
  await expect(page.getByText('Primero termina la clase 1, "Clase 1 del curso".')).toBeVisible();
  await page.getByRole("link", { name: "Ir a la clase 1" }).click();
  await expect(page).toHaveURL(lessonOf(first, 1));

  await page.goto(`/cursos/${second.id}`);
  await expect(page.getByText(`Primero acredita "${first.title}".`)).toBeVisible();
  await page.getByRole("link", { name: "Ir al curso que va antes" }).click();
  await expect(page).toHaveURL(sheetOf(first));
});

test("si depende de alguien más, dice qué va a pasar y no pide nada", async ({ api, enter, page }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course, 1);

  await enter(guard, `/cursos/${course.id}`);
  await expect(page.getByText("Vas a reforzar lo que faltó")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Los temas que vas a reforzar" })).toBeVisible();
  await expect(doNext(page)).toHaveCount(0);
});

test("un curso detenido dice por qué y no ofrece lo que no se abre", async ({ api, enter, page }) => {
  const [paused, withdrawn] = await Promise.all([api.newCourse(), api.newCourse()]);
  const guard = await api.newPerson({ courseIds: [paused.id, withdrawn.id] });
  await api.finishLessons(guard, paused);
  await changeAssignments(api, guard, "PAUSE", paused);
  await api.as("admin").post(`/admin/courses/${withdrawn.id}/unpublish`);

  await enter(guard, "/cursos");
  const stopped = page.getByRole("list", { name: "Detenidos" });
  await stopped.getByRole("link", { name: new RegExp(paused.title) }).click();
  await expect(page.getByText("Este curso está en pausa")).toBeVisible();
  await expect(doNext(page)).toHaveCount(0);
  // En pausa no se abre ni lo que ya vio.
  await expect(page.getByText("Clase 1 del curso")).toBeVisible();
  await expect(page.getByRole("link", { name: /Clase 1 del curso/ })).toHaveCount(0);

  await page.goBack();
  await stopped.getByRole("link", { name: new RegExp(withdrawn.title) }).click();
  await expect(page.getByText("Este curso no está disponible por ahora")).toBeVisible();
  await expect(page.getByText("No disponible", { exact: true })).toBeVisible();
  await expect(doNext(page)).toHaveCount(0);
});

test("al acreditar tiene su constancia y opina con un toque", async ({ api, enter, page }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  await api.takeExam(guard, course);

  await enter(guard, `/cursos/${course.id}`);
  await expect(page.getByText("Ya acreditaste este curso")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver mi constancia" })).toHaveAttribute("href", /^\/constancias\/.+/);
  const stars = page.getByRole("group", { name: /Tu opinión/ });
  await expect(stars.getByRole("button")).toHaveCount(5);
  await expect(stars.getByRole("button", { pressed: true })).toHaveCount(0);
  await stars.getByRole("button", { name: "4 de 5, bueno" }).click();
  await expect(page.getByText("Gracias por tu opinión")).toBeVisible();
  await page.reload();
  await expect(stars.getByRole("button", { pressed: true })).toHaveAccessibleName("4 de 5, bueno");
});

test("en la ficha lee quién da el curso y cómo se presenta", async ({ api, enter, page }) => {
  const course = await api.newCourse();
  const teacher = await api.newPerson({ roles: ["TEACHER"], jobTitle: "Jefe de capacitación" });
  await api.as("admin").put(`/admin/courses/${course.id}`, { teacherId: teacher.id });
  const guard = await api.newPerson({ courseIds: [course.id] });

  await enter(guard, `/cursos/${course.id}`);
  await expect(page.getByRole("heading", { name: "Quién da el curso" })).toBeVisible();
  await expect(page.getByText(teacher.name)).toBeVisible();
  await expect(page.getByText("Jefe de capacitación")).toBeVisible();

  await api.as(teacher).put("/me", { bio: "Doce años en andenes de carga.\nBúscame en la caseta 2." });
  await page.reload();
  // Con el mismo salto de renglón con que la escribió.
  await expect.poll(() => page.getByText("Doce años en andenes").innerText()).toBe("Doce años en andenes de carga.\nBúscame en la caseta 2.");
});

test("el instructor ve su curso como un colaborador y nada se guarda", async ({ api, enter, page }) => {
  const course = await api.newCourse({ author: "instructor" });
  await enter("instructor", `/cursos/${course.id}`);
  await expect(page.getByText("Así lo ve un colaborador")).toBeVisible();
  await page.getByRole("link", { name: "Ver la primera clase" }).click();
  await expect(page.getByText("Nada de lo que hagas se guarda")).toBeVisible();
  await expect(page.getByRole("button", { name: "Completar y seguir" })).toHaveCount(0);
  await page.getByRole("link", { name: "Siguiente" }).click(CALM);
  await expect(page).toHaveURL(lessonOf(course, 2));
  expect(await lessonsDone(api, "instructor", course)).toBe(0);
});

test("quien da un curso que también lleva lo prueba como si empezara, y el suyo sigue donde iba", async ({ api, enter, page }) => {
  const course = await api.newCourse({ questions: 1 });
  const teacher = await api.newPerson({ name: `Ofelia Enseña ${tag()}`, courseIds: [course.id] });
  await api.appoint(teacher, { roles: ["STUDENT", "TEACHER"], permissions: ["COURSES_CREATE"] });
  await api.as("admin").put(`/admin/courses/${course.id}`, { teacherId: teacher.id });
  await api.finishLessons(teacher, course);

  await enter(teacher, `/cursos/${course.id}?previa=1`);
  await expect(page.getByText("Así lo ve un colaborador")).toBeVisible();
  await page.getByRole("link", { name: "Ver la primera clase" }).click();
  await expect(page.getByText("Nada de lo que hagas se guarda")).toBeVisible();

  await page.goto(`/examen/${course.quizId}?previa=1`);
  await page.getByRole("button", { name: "Comenzar" }).click();
  await page.getByText(course.questions[0]!.right, { exact: true }).click();
  await page.getByRole("button", { name: "Entregar examen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entregar examen" }).click(CALM);
  await page.getByRole("link", { name: "Probar otra vez" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Prueba el examen" })).toBeVisible();

  // El de verdad no se tocó.
  await page.goto(`/examen/${course.quizId}`);
  await expect(page.getByRole("heading", { level: 1, name: "¿Estás listo para el examen?" })).toBeVisible();
  const { lessonsDone: done, status } = await api.as(teacher).get<CourseDetail>(`/courses/${course.id}`);
  expect([done, status]).toEqual([2, "IN_PROGRESS"]);
});

test("quien acaba de entrar y no tiene cursos sabe qué va a pasar", async ({ api, enter, page }) => {
  const guard = await api.newPerson();
  // A quien llega se le asignan solos los cursos básicos.
  await changeAssignments(api, guard, "REMOVE");
  await enter(guard, "/inicio");
  await expect(page.getByRole("heading", { name: "Te damos la bienvenida" })).toBeVisible();
  await expect(page.getByText("Te asignan tus cursos")).toBeVisible();
  await expect(page.getByText("Cursos al día")).toHaveCount(0);
  await page.goto("/cursos");
  await expect(page.getByText("Todavía no tienes cursos")).toBeVisible();
});

test("con la letra más grande nada se sale de un teléfono chico", async ({ api, enter, page, context, isMobile }) => {
  test.skip(!isMobile, "Solo importa en el teléfono.");
  const course = await api.newCourse({ title: `Uso de radio y claves de comunicación en patios con mucho ruido ${tag()}` });
  const guard = await learner(api, course);
  await context.addInitScript(() => localStorage.setItem("tsc_text", "xlarge"));
  await page.setViewportSize({ width: 360, height: 640 });
  for (const path of ["/inicio", "/cursos", `/cursos/${course.id}`, `/cursos/${course.id}/clase/${course.lessonIds[0]}`]) {
    await enter(guard, path);
    await settled(page);
    await expect(page.getByText(course.title).first()).toBeVisible();
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(content, `${path} se sale de la pantalla`).toBeLessThanOrEqual(screen!);
  }
});
