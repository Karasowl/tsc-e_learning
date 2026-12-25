/**
 * Lo que comparten las pruebas de punta a punta.
 *
 *   import { expect, test } from "./support";
 *
 *   test("termina una clase", async ({ api, enter }) => {
 *     const course = await api.newCourse();
 *     const guard = await api.newPerson({ courseIds: [course.id] });
 *     const page = await enter(guard, `/cursos/${course.id}`);
 *     await page.getByRole("link", { name: "Empezar" }).click();
 *   });
 *
 * Cada prueba crea su gente y sus cursos: así corren juntas y en cualquier orden. Las cuentas y los
 * datos de ejemplo (apps/api/demo/cast.ts) sirven para mirar, nunca para cambiarlos.
 *
 * Toda prueba falla también si la página truena o si la API responde con un error interno.
 */
import { randomInt } from "node:crypto";
import { expect, test as base, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import type {
  AccessLink,
  AssignResult,
  CourseEditor,
  LessonEditor,
  Permission,
  PersonCreated,
  PersonInput,
  QuizEditor,
  QuizInput,
  Role,
  ServiceDetail,
  Session
} from "../apps/api/src/contract";

export const API_URL = `http://localhost:${process.env.E2E_API_PORT ?? 4100}`;
export const PASSWORD = "Capacita2026!";

/** Cuentas de los datos de ejemplo. */
export const ACCOUNTS = {
  super: "super@tsc.local",
  admin: "admin@tsc.local",
  rh: "rh@tsc.local",
  instructor: "instructor@tsc.local",
  instructor2: "instructor2@tsc.local",
  supervisor: "supervisor@tsc.local",
  guardia: "guardia@tsc.local"
} as const;
export type Account = keyof typeof ACCOUNTS;

export type NewPerson = { id: string; name: string; identifier: string; session: Session };
export type Who = Account | NewPerson;

export type NewCourse = {
  id: string;
  title: string;
  lessonIds: string[];
  quizId: string;
  /** Con qué se contesta bien y mal cada pregunta. */
  questions: Array<{ id: string; prompt: string; right: string; wrong: string }>;
};

type Method = "GET" | "POST" | "PUT" | "DELETE";

const FIRST = ["Ramiro", "Eulalia", "Fermín", "Ofelia", "Teodoro", "Amparo", "Librado", "Consuelo", "Hilario", "Rufina"];
const LAST = ["Zaldívar", "Montiel", "Arriaga", "Villaseñor", "Cisneros", "Peralta", "Bermúdez", "Olvera", "Quiroz", "Tapia"];
const pick = <T>(list: readonly T[]) => list[randomInt(list.length)]!;

/**
 * Acepta una ventana como una persona: primero la lee. Recién salida todavía se está acomodando, y un toque
 * de inmediato cae donde el botón ya no está o cuenta como doble toque.
 */
export async function accept(page: Page, name: string) {
  const button = page.getByRole("dialog").getByRole("button", { name });
  await expect(button).toBeVisible();
  await page.waitForTimeout(700);
  await button.click();
}

/** Cinco cifras que no se repiten entre pruebas, para nombres, correos y celulares. */
export const tag = () => String(randomInt(10_000, 99_999));

const sessions = new Map<string, Promise<Session>>();

export class Api {
  constructor(private readonly http: APIRequestContext) {}

  private async send<T>(method: Method, path: string, body: unknown, token: string | null): Promise<T> {
    const response = await this.http.fetch(`${API_URL}${path}`, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body === undefined ? {} : { data: body })
    });
    if (!response.ok()) {
      throw new Error(`${method} ${path} respondió ${response.status()}: ${(await response.text()).slice(0, 600)}`);
    }
    return String(response.headers()["content-type"]).includes("json") ? ((await response.json()) as T) : (undefined as T);
  }

  /** La sesión de una cuenta de ejemplo se abre una vez y la comparten las pruebas. */
  sessionOf(who: Who): Promise<Session> {
    if (typeof who !== "string") {
      return Promise.resolve(who.session);
    }
    const identifier = ACCOUNTS[who];
    if (!sessions.has(identifier)) {
      sessions.set(identifier, this.send<Session>("POST", "/auth/login", { identifier, password: PASSWORD }, null));
    }
    return sessions.get(identifier)!;
  }

  /** Lo que una persona pediría desde la app. */
  as(who: Who) {
    const call = async <T>(method: Method, path: string, body?: unknown) =>
      this.send<T>(method, path, body, (await this.sessionOf(who)).token);
    return {
      get: <T>(path: string) => call<T>("GET", path),
      post: <T>(path: string, body: unknown = {}) => call<T>("POST", path, body),
      put: <T>(path: string, body: unknown = {}) => call<T>("PUT", path, body),
      delete: <T>(path: string) => call<T>("DELETE", path)
    };
  }

  /** Da de alta a alguien. `access` trae su enlace para activar la cuenta. */
  invite(input: Partial<PersonInput> = {}): Promise<PersonCreated> {
    const name = input.name ?? `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`;
    return this.as("admin").post<PersonCreated>("/people", { email: `prueba-${tag()}${tag()}@tsc.local`, ...input, name });
  }

  /** Alguien nuevo que ya activó su cuenta, con esos cursos asignados. */
  async newPerson({ courseIds = [], ...input }: Partial<PersonInput> & { courseIds?: string[] } = {}): Promise<NewPerson> {
    const { person, access } = await this.invite(input);
    const session = await this.send<Session>("POST", `/auth/invitation/${tokenOf(access)}/activate`, { password: PASSWORD }, null);
    if (courseIds.length > 0) {
      await this.as("admin").post<AssignResult>("/assignments", { courseIds, userIds: [person.id] });
    }
    return { id: person.id, name: person.name, identifier: person.email ?? person.phone ?? person.employeeCode ?? "", session };
  }

  /** Entra otra vez con su contraseña. Hace falta cuando algo le cerró la sesión. */
  async enterAgain(person: NewPerson): Promise<void> {
    person.session = await this.send<Session>("POST", "/auth/login", { identifier: person.identifier, password: PASSWORD }, null);
  }

  /** Le da otro cargo, otros permisos o las dos cosas. Como eso cierra su sesión, entra otra vez. */
  async appoint(person: NewPerson, { roles, permissions }: { roles?: Role[]; permissions?: Permission[] }): Promise<void> {
    const top = this.as("super");
    if (roles) {
      await top.put(`/people/${person.id}/roles`, { roles });
    }
    if (permissions) {
      await top.put(`/staff/${person.id}/permissions`, { permissions });
    }
    await this.enterAgain(person);
  }

  /**
   * Curso publicado, con clases de texto y un examen de opción única. Las preguntas salen en su
   * orden y al reprobar se cierra, como de costumbre.
   */
  async newCourse(
    input: { title?: string; lessons?: number; questions?: number; publish?: boolean; quiz?: Partial<QuizInput>; author?: Account } = {}
  ): Promise<NewCourse> {
    const me = this.as(input.author ?? "admin");
    const title = input.title ?? `Revisión de vehículos ${tag()}`;
    const course = await me.post<CourseEditor>("/admin/courses", { title, kind: "COURSE", excerpt: "Curso corto para las pruebas." });
    const module = course.modules[0] ?? (await me.post<CourseEditor>(`/admin/courses/${course.id}/modules`, { title: "Lo básico" })).modules[0]!;
    const lessonIds: string[] = [];
    for (let index = 1; index <= (input.lessons ?? 2); index += 1) {
      const lesson = await me.post<LessonEditor>(`/admin/courses/${course.id}/lessons`, {
        title: `Clase ${index} del curso`,
        moduleId: module.id,
        minutes: 3,
        body: `<p>Texto de la clase ${index}. Pide la identificación, compara la foto y anota la hora.</p>`
      });
      lessonIds.push(lesson.id);
    }
    const settings = {
      title: "Examen final",
      timeLimitMin: 20,
      passingPercent: 80,
      maxAttempts: null,
      lockOnFail: true,
      shuffle: false,
      questionsPerAttempt: null,
      feedback: "TOPICS",
      ...input.quiz
    } satisfies QuizInput;
    let quiz = await me.post<QuizEditor>(`/admin/courses/${course.id}/quizzes`, { ...settings, status: "DRAFT" });
    for (let index = 1; index <= (input.questions ?? 5); index += 1) {
      quiz = await me.post<QuizEditor>(`/admin/quizzes/${quiz.id}/questions`, {
        type: "SINGLE_CHOICE",
        prompt: `¿Qué haces primero en la situación ${index}?`,
        topic: index % 2 ? "Control de accesos" : "Bitácora",
        explanation: "Está en la clase uno.",
        options: [{ label: `Reviso y anoto ${index}`, correct: true }, { label: `Lo dejo pasar ${index}` }, { label: `Espero al relevo ${index}` }]
      });
    }
    await me.put(`/admin/quizzes/${quiz.id}`, { ...settings, status: "PUBLISHED" });
    if (input.publish ?? true) {
      await me.post(`/admin/courses/${course.id}/publish`);
    }
    return {
      id: course.id,
      title,
      lessonIds,
      quizId: quiz.id,
      questions: quiz.questions.map((question) => ({
        id: question.id,
        prompt: question.prompt,
        right: question.options.find((option) => option.correct)!.label,
        wrong: question.options.find((option) => !option.correct)!.label
      }))
    };
  }

  /** Servicio nuevo de un cliente nuevo, con esos cursos y esa gente. */
  async newService(input: { name?: string; clientName?: string; courseIds?: string[]; userIds?: string[]; managerIds?: string[] } = {}): Promise<ServiceDetail> {
    const me = this.as("admin");
    const client = await me.post<{ id: string }>("/clients", { name: input.clientName ?? `Grupo Prueba ${tag()}` });
    const service = await me.post<ServiceDetail>("/services", { name: input.name ?? `Caseta ${tag()}`, clientId: client.id });
    if (input.courseIds?.length) {
      await me.put(`/services/${service.id}/courses`, { courses: input.courseIds.map((courseId) => ({ courseId })) });
    }
    if (input.managerIds?.length) {
      await me.put(`/services/${service.id}/managers`, { userIds: input.managerIds });
    }
    if (input.userIds?.length) {
      await me.post(`/services/${service.id}/people`, { userIds: input.userIds, move: true });
    }
    return me.get<ServiceDetail>(`/services/${service.id}`);
  }

  /** Termina todas las clases de un curso a nombre de alguien. */
  async finishLessons(who: Who, course: NewCourse): Promise<void> {
    for (const id of course.lessonIds) {
      await this.as(who).post(`/lessons/${id}/complete`);
    }
  }

  /** Presenta el examen. `right` dice cuántas contesta bien, de costumbre todas. */
  async takeExam(who: Who, course: NewCourse, right = course.questions.length): Promise<{ attemptId: string }> {
    const me = this.as(who);
    const attempt = await me.post<{ id: string; questions: Array<{ id: string; options: Array<{ id: string; label: string }> }> }>(
      "/quizzes/attempts",
      { quizId: course.quizId }
    );
    const answers = attempt.questions.map(({ id, options }, index) => {
      const known = course.questions.find((question) => question.id === id)!;
      const label = index < right ? known.right : known.wrong;
      return { questionId: id, selectedOptionIds: [options.find((option) => option.label === label)!.id] };
    });
    await me.post(`/quizzes/attempts/${attempt.id}/submit`, { answers });
    return { attemptId: attempt.id };
  }
}

/** La última parte de un enlace de acceso. */
export const tokenOf = (access: Pick<AccessLink, "url">) => new URL(access.url).pathname.split("/").pop()!;

/** Deja la sesión puesta como si la persona ya hubiera entrado. Se puede salir y entrar con otra. */
export async function keepSession(context: BrowserContext, session: Session): Promise<void> {
  await context.addInitScript(
    ([token, user]) => {
      if (!sessionStorage.getItem("prueba")) {
        sessionStorage.setItem("prueba", "1");
        localStorage.setItem("tsc_token", token!);
        localStorage.setItem("tsc_user", user!);
      }
    },
    [session.token, JSON.stringify(session.user)]
  );
}

type Fixtures = {
  api: Api;
  /** Abre la app con la sesión de alguien, ya en esa dirección y terminada de cargar. */
  enter: (who: Who, path?: string) => Promise<Page>;
  healthy: void;
};

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new Api(request));
  },
  enter: async ({ api, context, page }, use) => {
    await use(async (who, path) => {
      const session = await api.sessionOf(who);
      await keepSession(context, session);
      await page.goto(path ?? (session.user.home === "STUDENT" ? "/inicio" : "/gestion"));
      await settled(page);
      return page;
    });
  },
  healthy: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`La página tronó: ${error.message}`));
      page.on("response", (response) => {
        if (response.status() >= 500) {
          problems.push(`${response.status()} en ${response.request().method()} ${new URL(response.url()).pathname}`);
        }
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true }
  ]
});

/** Ya no hay nada cargando. */
export async function settled(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  // Mientras la app arranca tampoco hay nada cargando: primero tiene que estar en pantalla.
  await page.locator("main").first().waitFor({ timeout: 20_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
}

export { expect };
