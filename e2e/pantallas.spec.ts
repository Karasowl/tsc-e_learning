/** Todas las pantallas con datos: que quepan en cualquier aparato y que hablen claro. */
import type { Page } from "@playwright/test";
import type {
  ClientRow,
  CourseAdminRow,
  CourseCard,
  CourseDetail,
  CourseEditor,
  ExamIntro,
  MyCertificates,
  Page as Rows,
  PersonRow,
  ReinforcementRow,
  ServiceRow,
  SessionRow
} from "../apps/api/src/contract";
import { expect, settled, test, type Account, type Api } from "./support";

const WIDTHS = [360, 390, 768, 1024, 1440];

/** De quién es cada pantalla y cómo se llega. Las que llevan un dato lo buscan entre los de ejemplo. */
const SCREENS: Array<[Account, string, (string | ((api: Api) => Promise<string>))?]> = [
  ["guardia", "inicio", "/inicio"],
  ["guardia", "cursos", "/cursos"],
  ["guardia", "curso", async (api) => `/cursos/${(await api.as("guardia").get<Array<{ id: string }>>("/me/courses"))[0]!.id}`],
  ["guardia", "examen", async (api) => (await api.as("guardia").get<CourseCard[]>("/me/courses")).find((course) => course.next.kind === "EXAM_READY")!.next.href!],
  ["guardia", "resultado", async (api) => `/resultado/${await lastResult(api)}`],
  ["guardia", "crecimiento", "/crecimiento"],
  ["guardia", "constancias", "/constancias"],
  ["guardia", "constancia", async (api) => `/constancias/${(await api.as("guardia").get<MyCertificates>("/me/certificates")).items[0]!.id}`],
  ["guardia", "perfil", "/perfil"],
  ["guardia", "avisos", "/avisos"],
  ["instructor", "tablero de instructor", "/gestion"],
  ["instructor", "cursos por armar", "/gestion/cursos"],
  ["instructor", "curso nuevo", "/gestion/cursos/nuevo"],
  ["instructor", "armar un curso", async (api) => `/gestion/cursos/${await firstCourse(api)}`],
  ["instructor", "armar un examen", async (api) => `/gestion/examenes/${await firstExam(api)}`],
  ["instructor", "intento", async (api) => `/gestion/intentos/${(await reinforcements(api)).find((row) => row.attemptId)!.attemptId}`],
  ["instructor", "asignaciones", "/gestion/asignaciones"],
  ["instructor", "refuerzos", "/gestion/refuerzos"],
  ["instructor", "refuerzo", async (api) => `/gestion/refuerzos/${(await reinforcements(api))[0]!.id}`],
  ["instructor", "capacitación en sitio", "/gestion/sesiones"],
  ["instructor", "programar capacitación", "/gestion/sesiones/nueva"],
  ["instructor", "sesión", async (api) => `/gestion/sesiones/${(await api.as("instructor").get<Rows<SessionRow>>("/sessions")).items[0]!.id}`],
  ["admin", "tablero de administración", "/gestion"],
  ["admin", "colaboradores", "/gestion/personas"],
  ["admin", "expediente", async (api) => `/gestion/personas/${(await api.as("admin").get<Rows<PersonRow>>("/people?role=STUDENT")).items[0]!.id}`],
  ["admin", "alta de varias personas", "/gestion/personas/importar"],
  ["admin", "puestos", "/gestion/puestos"],
  ["admin", "instructores", "/gestion/instructores"],
  ["admin", "clientes", "/gestion/clientes"],
  ["admin", "cliente", async (api) => `/gestion/clientes/${(await api.as("admin").get<ClientRow[]>("/clients"))[0]!.id}`],
  ["admin", "servicios", "/gestion/servicios"],
  ["admin", "servicio", async (api) => `/gestion/servicios/${(await api.as("admin").get<ServiceRow[]>("/services"))[0]!.id}`],
  ["admin", "reportes a clientes", "/gestion/reportes/clientes"],
  ["admin", "reporte nuevo", "/gestion/reportes/clientes/nuevo"],
  ["admin", "reportes", "/gestion/reportes"],
  ["admin", "constancias de todos", "/gestion/constancias"],
  ["admin", "anuncios", "/gestion/avisos"],
  ["admin", "bitácora", "/gestion/bitacora"],
  ["super", "tablero de superadministración", "/gestion"],
  ["super", "administradores", "/gestion/equipo"],
  ["super", "ajustes", "/gestion/ajustes"]
];

const firstCourse = async (api: Api) => (await api.as("instructor").get<Rows<CourseAdminRow>>("/admin/courses?status=PUBLISHED")).items[0]!.id;
const firstExam = async (api: Api) => (await api.as("instructor").get<CourseEditor>(`/admin/courses/${await firstCourse(api)}`)).quizzes[0]!.id;
const reinforcements = async (api: Api) => (await api.as("instructor").get<Rows<ReinforcementRow>>("/reinforcements")).items;
/** El del examen que tiene cerrado: ya lo presentó y no lo aprobó. */
async function lastResult(api: Api) {
  const me = api.as("guardia");
  const course = (await me.get<CourseCard[]>("/me/courses")).find((item) => item.status === "REINFORCEMENT")!;
  const { examList } = await me.get<CourseDetail>(`/courses/${course.id}`);
  return (await me.get<ExamIntro>(`/quizzes/${examList[0]!.id}/intro`)).lastAttemptId!;
}

/** Lo que nadie debe leer: palabras de sistemas, de la plataforma anterior y valores de la base. */
const BANNED = /estudiante|alumn[oa]|usuari|wordpress|enrollment|\bquiz\b|\btoken\b|\bapi\b|servidor|sincroniz|umbral|\bmp4\b|cach[eé]|\bpwa\b|undefined|\bnull\b|\bNaN\b|\[object|Invalid Date|\b[A-Z]{2,}(?:_[A-Z]+)+\b|[—;]/i;

async function fits(page: Page, width: number) {
  const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(size[0], `a ${width} px la página se sale de la pantalla`).toBeLessThanOrEqual(size[1]!);
}

test.describe("pantallas", () => {
  test.skip(({ isMobile }) => isMobile, "Cada prueba ya recorre todos los anchos.");

  for (const [who, name, place] of SCREENS) {
    test(`${name} cabe en todos los aparatos y habla claro`, async ({ api, enter, page }) => {
      const path = typeof place === "function" ? await place(api) : place!;
      await page.setViewportSize({ width: WIDTHS[0]!, height: 800 });
      await enter(who, path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        await settled(page);
        await fits(page, width);
      }
      expect((await page.locator("body").innerText()).match(BANNED)?.[0] ?? null).toBeNull();
    });
  }
});
