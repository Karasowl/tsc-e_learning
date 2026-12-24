"use client";

/** Las secciones, las clases y el examen de un curso. */
import { useState } from "react";
import { ArrowUpDown, Check } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseEditor, LessonEditor } from "@/lib/contract";
import { plural } from "@/lib/format";
import { askText, Button, Choice, confirmAction, cx, Dialog, Soft, Stack, toast } from "@/ui";
import { AddField } from "./AddField";
import { CourseExams } from "./CourseExams";
import { CourseSection, type Lesson, type Section, type Tools } from "./CourseSection";
import { SLOW, type CourseEditing } from "./course-editing";
import { moveLesson, moveModule, sendLesson, type ModuleOrder, type Step } from "./course-order";
import { TITLE_MAX } from "./course-words";
import { useCursor } from "./QuestionText";
import styles from "./course-structure.module.css";

/** El curso con el orden que se acaba de escoger, aunque todavía se esté guardando. */
function arrange({ modules }: CourseEditor, order: ModuleOrder[]): Section[] {
  const lessons = new Map(modules.flatMap((module) => module.lessons.map((lesson) => [lesson.id, lesson])));
  return order.flatMap(({ id, lessonIds }) => {
    const module = modules.find((item) => item.id === id);
    return module ? { ...module, lessons: lessonIds.flatMap((lessonId) => lessons.get(lessonId) ?? []) } : [];
  });
}

export function CourseStructure({ editing }: { editing: CourseEditing }) {
  const { course, form } = editing;
  const [moving, setMoving] = useState(false);
  const [sending, setSending] = useState<Lesson | null>(null);
  const { box, go } = useCursor<HTMLDivElement>();
  const sections = arrange(course, form.values.order);
  const total = sections.reduce((sum, section) => sum + section.lessons.length, 0);
  const tools = useTools(editing, sections, setSending, go);
  const addSection = (title: string) => editing.change(() => api.post<CourseEditor>(`${editing.path}/modules`, { title }));

  let before = 0;
  return (
    <Stack gap={8}>
      <div ref={box} className={cx(styles.sections, moving && styles.moving)}>
        {course.canEdit && course.status === "PUBLISHED" ? <Soft>Lo que cambies lo ve tu gente de inmediato.</Soft> : null}
        {course.canEdit && total > 1 ? (
          <div className={styles.arrange}>
            <Button size="sm" icon={moving ? Check : ArrowUpDown} aria-pressed={moving} onClick={() => setMoving(!moving)}>
              {moving ? "Terminar de mover" : "Mover clases"}
            </Button>
          </div>
        ) : null}
        {sections.map((section, at) => {
          const above = before;
          before += section.lessons.length;
          return <CourseSection key={section.id} course={course} section={section} at={at} count={sections.length} before={above} tools={course.canEdit ? tools : null} />;
        })}
        {course.canEdit ? <AddField label="Nombre de la sección nueva" short="Sección nueva" action="Agregar sección" line={editing.names.at("secciones")} onAdd={addSection} /> : null}
      </div>
      <CourseExams editing={editing} />
      {sending ? (
        <SendDialog
          lesson={sending}
          sections={sections}
          onClose={() => setSending(null)}
          onSend={(moduleId) => {
            form.set({ order: sendLesson(form.values.order, sending.id, moduleId) });
            setSending(null);
          }}
        />
      ) : null}
    </Stack>
  );
}

function useTools({ course, path, form, act, change, names, busy }: CourseEditing, sections: Section[], send: (lesson: Lesson) => void, go: (...names: string[]) => void): Tools {
  const live = course.status === "PUBLISHED";
  const { order } = form.values;
  const move = (next: ModuleOrder[], name: string, step: Step, edge: boolean) => {
    form.set({ order: next });
    // En la orilla esa flecha se apaga: el cursor pasa a la otra.
    requestAnimationFrame(() => go(`${(step < 0) !== edge ? "subir" : "bajar"}-${name}`));
  };
  const rename = async (what: string, title: string, target: string) => {
    const next = await askText({ title: `Cambiar el nombre de la ${what}`, label: "Nombre", initial: title, maxLength: TITLE_MAX, confirm: "Cambiar nombre" });
    if (next && next !== title) {
      await act(async () => {
        await api.put(target, { title: next });
        return api.get<CourseEditor>(path);
      });
    }
  };

  return {
    busy,
    names,
    sendLesson: send,
    addLesson: async (section, title) => {
      await change(async () => {
        await api.post<LessonEditor>(`${path}/lessons`, { title, moduleId: section.id });
        return api.get<CourseEditor>(path);
      });
      if (live) {
        toast.info(`"${title}" ya se ve en el curso y está vacía. Escríbela de una vez.`);
      }
    },
    renameSection: (section) => void rename("sección", section.title, `/admin/modules/${section.id}`),
    renameLesson: (lesson) => void rename("clase", lesson.title, `/admin/lessons/${lesson.id}`),
    removeSection: async (section) => {
      const at = sections.indexOf(section);
      const heir = sections[at - 1] ?? sections[at + 1];
      const amount = section.lessons.length;
      const sure =
        amount === 0 ||
        (await confirmAction({
          title: `¿Quitar la sección ${section.title}?`,
          body: `${amount === 1 ? "Su clase no se borra: pasa" : `Sus ${amount} clases no se borran: pasan`} a ${heir?.title}.`,
          confirm: "Quitar sección",
          danger: true
        }));
      if (sure && (await act(() => api.delete<CourseEditor>(`/admin/modules/${section.id}`)))) {
        names.drop(section.id);
        toast.ok("Sección quitada");
      }
    },
    moveSection: (section, step) => {
      const next = moveModule(order, section.id, step);
      const at = next.findIndex((module) => module.id === section.id);
      move(next, `seccion-${section.id}`, step, at === 0 || at === next.length - 1);
    },
    copyLesson: async (lesson) => {
      if (await act(() => api.post<CourseEditor>(`/admin/lessons/${lesson.id}/duplicate`, undefined, SLOW))) {
        toast.ok(`La copia de ${lesson.title} quedó debajo`);
      }
    },
    removeLesson: async (lesson) => {
      const sure =
        (lesson.empty && !live) ||
        (await confirmAction({
          title: `¿Quitar la clase ${lesson.title}?`,
          body: (
            <Stack gap={2}>
              {lesson.empty ? null : <p>Se borra con su texto, su video y sus documentos. No se puede recuperar.</p>}
              {live ? <p>El curso está publicado: si a alguien solo le faltaba esta clase, queda acreditado en ese momento.</p> : null}
            </Stack>
          ),
          confirm: "Quitar clase",
          danger: true
        }));
      if (sure && (await act(() => api.delete<CourseEditor>(`/admin/lessons/${lesson.id}`, undefined, SLOW)))) {
        toast.ok("Clase quitada");
      }
    },
    moveLesson: (lesson, step) => {
      const next = moveLesson(order, lesson.id, step);
      const [first, last] = [next[0]?.lessonIds[0], next.at(-1)?.lessonIds.at(-1)];
      move(next, lesson.id, step, lesson.id === first || lesson.id === last);
    }
  };
}

function SendDialog({ lesson, sections, onSend, onClose }: { lesson: Lesson; sections: Section[]; onSend: (moduleId: string) => void; onClose: () => void }) {
  const [to, setTo] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  return (
    <Dialog
      open
      size="small"
      title={`¿A qué sección pasa ${lesson.title}?`}
      lead="Queda al final. Después la puedes acomodar con las flechas."
      onClose={onClose}
      onSubmit={() => (to ? onSend(to) : setMissing(true))}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit">
            Pasar clase
          </Button>
        </>
      }
    >
      <Choice
        label="Sección"
        hideLabel
        value={to}
        onChange={setTo}
        error={missing && !to ? "Escoge a cuál." : undefined}
        options={sections
          .filter((section) => !section.lessons.some((item) => item.id === lesson.id))
          .map((section) => ({ value: section.id, label: section.title, hint: section.lessons.length > 0 ? plural(section.lessons.length, "clase", "clases") : "Sin clases" }))}
      />
    </Dialog>
  );
}
