"use client";

/** Publicar, mandar a revisión, regresar, retirar, archivar, duplicar y eliminar. Antes de cada paso se dice a quién le cambia algo. */
import { api } from "@/lib/api";
import type { AssignmentsPage, AssignReach, CourseEditor, Me } from "@/lib/contract";
import { fill, peek, useAction } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { navigate } from "@/lib/router";
import { can, isAdmin, seesProgress, useMe } from "@/lib/session";
import { askText, confirmAction, Stack, toast } from "@/ui";
import { SLOW, type CourseEditing } from "./course-editing";
import { coursePath, THE_COURSE, TITLE_MAX } from "./course-words";

const NOTE_MAX = 1000;

const Lines = ({ of }: { of: Array<string | null | false> }) => (
  <Stack gap={2}>
    {of.map((line) => (line ? <p key={line}>{line}</p> : null))}
  </Stack>
);

const examsOf = (course: CourseEditor) => course.quizzes.filter((quiz) => quiz.status !== "ARCHIVED");

function examText(course: CourseEditor): string {
  const exams = examsOf(course).map((quiz) => `${quiz.title} (${plural(quiz.questions, "pregunta", "preguntas")})`);
  if (exams.length === 0) {
    return "No tiene examen: se acredita al terminar las clases.";
  }
  return `Se publica con ${exams.length === 1 ? "su examen" : "sus exámenes"}: ${listText(exams)}.`;
}

/** Saber a cuántos les falta en toda la empresa es de la administración. */
export const countsReach = (me: Me, audience: CourseEditor["audience"]) => (audience === "EVERYONE" ? isAdmin(me) : can(me, "ASSIGNMENTS_MANAGE"));

/** A quién le llega al publicarlo. `reach` falta si no lo puede contar. */
function audienceText({ audience, services, people }: CourseEditor, reach: AssignReach | null): string {
  if (audience === "EVERYONE") {
    return reach ? `Le llega a ${plural(reach.people, "colaborador", "colaboradores")}: toda la empresa.` : "Le llega a todos los colaboradores.";
  }
  if (services.length > 0) {
    const where = listText(services.map((service) => service.name));
    return !reach
      ? `Le llega a la gente de ${where}.`
      : reach.people === 0
        ? `En ${where} todavía no trabaja nadie. Le va a llegar a quien vaya entrando.`
        : `Le llega a ${plural(reach.people, "persona", "personas")} de ${where}.`;
  }
  if (audience === "SERVICE") {
    return "Ningún servicio lo pide todavía, así que no le llega a nadie. Agrégalos en Reglas.";
  }
  if (people === 0) {
    return "No le llega a nadie por sí solo. Al publicarlo lo puedes asignar.";
  }
  return people === 1 ? "Ya lo tiene 1 persona, que sigue donde iba." : `Ya lo tienen ${people} personas, que siguen donde iban.`;
}

export function useCourseActions({ course, path, saving, names, act, busy }: CourseEditing, showPending: () => void) {
  const me = useMe();
  const plain = useAction((work: () => Promise<void>) => work());
  const the = THE_COURSE[course.kind];
  /** Con lo que se acaba de guardar, que esta pantalla quizá todavía no dibuja. */
  const latest = () => peek<CourseEditor>(path) ?? course;

  const publish = async () => {
    if (!(await names.flush()) || !(await saving.flush())) {
      toast.error("Hay algo sin guardar. Revísalo y vuelve a publicar.");
      return;
    }
    const now = latest();
    if (now.checklist.some((item) => item.required && !item.done)) {
      showPending();
      return;
    }
    const where = now.audience === "EVERYONE" ? { everyone: true } : now.services.length > 0 ? { serviceIds: now.services.map((service) => service.id).join(",") } : null;
    // Si no se puede contar, se publica igual: la pregunta lo dice sin número.
    const reach = where && countsReach(me, now.audience) ? await api.get<AssignReach>("/assignments/reach", { courseIds: now.id, ...where }).catch(() => null) : null;
    const sure = await confirmAction({
      title: `¿Publicar ${now.title}?`,
      body: <Lines of={[audienceText(now, reach), examText(now), now.requiresSession && "También pide una capacitación en sitio."]} />,
      confirm: "Publicar"
    });
    // Si alguien lo cambió mientras se revisaba, no se publica algo que nadie leyó.
    const done = sure && (await act(() => api.post<CourseEditor>(`${path}/publish`, { seenAt: now.updatedAt }, SLOW)));
    if (done) {
      toast.ok(done.people > 0 ? `Publicado. Ya lo ${done.people === 1 ? "tiene 1 persona" : `tienen ${done.people} personas`}.` : "Publicado. Ya lo puedes asignar.");
    }
  };

  const sendToReview = async () => {
    const pending = latest().checklist.filter((item) => item.required && !item.done).length;
    const note = await askText({
      title: `¿Mandar a revisión ${course.title}?`,
      body:
        pending > 0
          ? `Todavía le ${pending === 1 ? "falta 1 cosa" : `faltan ${pending} cosas`}. Lo puedes mandar así y completarlo mientras lo revisan.`
          : "Le llega un aviso a quien publica los cursos, y a ti cuando lo publique o lo regrese.",
      label: "Comentario para quien lo revise",
      multiline: true,
      optional: true,
      maxLength: NOTE_MAX,
      confirm: "Mandar a revisión"
    });
    if (note !== null && (await act(() => api.post<CourseEditor>(`${path}/request-review`, note ? { note } : {})))) {
      toast.ok("Está en revisión. Te avisamos cuando lo publiquen o lo regresen.");
    }
  };

  const giveBack = async () => {
    const note = await askText({
      title: `¿Regresar ${course.title}?`,
      body: "Vuelve a borrador, y a quien lo arma le llega tu comentario.",
      label: "¿Qué hay que cambiar?",
      multiline: true,
      maxLength: NOTE_MAX,
      confirm: "Regresar con comentario"
    });
    if (note && (await act(() => api.post<CourseEditor>(`${path}/return`, { note })))) {
      toast.ok("Regresó a borrador con tu comentario");
    }
  };

  const withdraw = async () => {
    const { people } = course;
    const sure = await confirmAction({
      title: `¿Retirar ${course.title}?`,
      body: (
        <Lines
          of={[
            "Regresa a borrador, y nadie lo puede tomar hasta que lo publiques otra vez.",
            people > 0 && `Lo ${people === 1 ? "tiene 1 persona" : `tienen ${people} personas`}. Su avance se guarda, y quien ya lo acreditó conserva su constancia.`
          ]}
        />
      ),
      confirm: "Retirar",
      danger: true
    });
    if (sure && (await act(() => api.post<CourseEditor>(`${path}/unpublish`, undefined, SLOW)))) {
      toast.ok("Está en borrador");
    }
  };

  /** A quién le cambia algo si se archiva. Sin permiso para ver cómo va cada quien, se dice el total. */
  const affected = async (): Promise<Array<string | false>> => {
    if (!seesProgress(me)) {
      const { people } = course;
      return people === 0
        ? ["Nadie lo está tomando."]
        : [`Lo ${people === 1 ? "tiene 1 persona" : `tienen ${people} personas`}. Quien no lo ha terminado queda en pausa, y quien ya lo acreditó conserva su constancia.`];
    }
    const { counts } = await api.get<AssignmentsPage>("/assignments", { courseId: course.id, pageSize: 1 });
    const { COMPLETED: accredited, SUSPENDED: _paused, ...unfinished } = counts;
    const left = Object.values(unfinished).reduce((sum, count) => sum + count, 0);
    return [
      left > 0 &&
        (left === 1
          ? "1 persona no lo ha terminado: queda en pausa y deja de verlo en su lista."
          : `${left} personas no lo han terminado: quedan en pausa y dejan de verlo en su lista.`),
      accredited > 0 && (accredited === 1 ? "1 persona ya lo acreditó y conserva su constancia." : `${accredited} personas ya lo acreditaron y conservan su constancia.`),
      left + accredited === 0 && "Nadie lo está tomando."
    ];
  };

  const archive = async () => {
    const lines = await affected();
    const sure = await confirmAction({
      title: `¿Archivar ${course.title}?`,
      body: <Lines of={[...lines, "Lo puedes restaurar cuando quieras. Vuelve como borrador y, al publicarlo, cada quien retoma donde iba."]} />,
      confirm: "Archivar",
      danger: true
    });
    if (sure && (await act(() => api.post<CourseEditor>(`${path}/archive`, undefined, SLOW)))) {
      toast.ok("Archivado");
    }
  };

  const restore = async () => {
    if (await act(() => api.post<CourseEditor>(`${path}/restore`))) {
      toast.ok("Está en borrador. Al publicarlo, cada quien retoma donde iba.");
    }
  };

  const duplicate = async () => {
    const title = await askText({
      title: `¿Duplicar ${course.title}?`,
      body: "Sale un borrador con las mismas clases y los mismos exámenes, sin gente y sin el visto bueno del cliente.",
      label: "Nombre de la copia",
      initial: `${course.title.slice(0, TITLE_MAX - 8)} (copia)`,
      maxLength: TITLE_MAX,
      confirm: "Duplicar"
    });
    if (title) {
      await saving.flush();
      const copy = await api.post<CourseEditor>(`${path}/duplicate`, { title }, SLOW);
      fill(`/admin/courses/${copy.id}`, copy);
      toast.ok("Esta es la copia");
      await navigate(coursePath(copy.id));
    }
  };

  const remove = async () => {
    const sure = await confirmAction({
      title: `¿Eliminar ${course.title}?`,
      body: "Se borra con sus clases y sus exámenes. No se puede recuperar.",
      confirm: `Eliminar ${the}`,
      danger: true
    });
    if (sure) {
      await api.delete(path);
      toast.ok("Eliminado");
      await navigate("/gestion/cursos", { replace: true });
    }
  };

  return {
    busy: busy || plain.busy,
    publish: () => void plain.run(publish),
    sendToReview: () => void plain.run(sendToReview),
    giveBack: () => void plain.run(giveBack),
    withdraw: () => void plain.run(withdraw),
    archive: () => void plain.run(archive),
    restore: () => void plain.run(restore),
    duplicate: () => void plain.run(duplicate),
    remove: () => void plain.run(remove)
  };
}

export type CourseActions = ReturnType<typeof useCourseActions>;
