"use client";

/** Un curso mientras se arma: sus clases, sus reglas, su gente y sus resultados. Se guarda solo. */
import { useEffect, useState } from "react";
import type { CourseEditor as Course } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { useParams, useQuery, useTitle } from "@/lib/router";
import { can, seesProgress, useMe } from "@/lib/session";
import { AssignDialog } from "@/parts/assignments";
import { KIND_LABEL } from "@/parts/course";
import { BackLink, CoursePill, Loaded, Page, PageHeader, Split, Stack, Tabs } from "@/ui";
import { CourseAnnouncements } from "./CourseAnnouncements";
import { ChecklistDialog, type Spot } from "./CourseChecklist";
import { CourseNotices } from "./CourseNotices";
import { CoursePeople } from "./CoursePeople";
import { CoursePreview } from "./CoursePreview";
import { CourseResults } from "./CourseResults";
import { CourseRules } from "./CourseRules";
import { CourseSettings } from "./CourseSettings";
import { CourseBar, CourseSide, useNextStep } from "./CourseStatus";
import { CourseStructure } from "./CourseStructure";
import { useCourseActions } from "./course-actions";
import { useCourseEditing } from "./course-editing";
import styles from "./course-tabs.module.css";

const BACK = { href: "/gestion/cursos", label: "Cursos" };

export default function CourseEditor() {
  const { id } = useParams<"id">();
  const course = useApi<Course>(`/admin/courses/${id}`);
  useTitle(course.data?.title);
  return (
    <Page width="wide">
      {course.data ? null : <PageHeader title="Curso" back={BACK} />}
      <Loaded of={course}>{(data) => <Editor key={data.id} course={data} set={course.set} reload={course.reload} />}</Loaded>
    </Page>
  );
}

function Editor({ course, set, reload }: { course: Course; set: (course: Course) => void; reload: () => Promise<unknown> }) {
  const me = useMe();
  const [{ vista }, setQuery] = useQuery({ vista: "estructura", search: "", status: "", page: "1" });
  const [checking, setChecking] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [part, setPart] = useState<string | null>(null);
  const beside = useMedia("(min-width: 1280px)");
  const editing = useCourseEditing(course, set, reload);
  const actions = useCourseActions(editing, () => setChecking(true));
  const assign = () => setAssigning(true);
  const next = useNextStep(course, actions, assign);

  const open = (view: string) => {
    editing.dropWrong();
    void editing.saving.flush();
    setQuery({ vista: view, search: "", status: "", page: "1" });
  };
  const goTo = ({ view, part: inside }: Spot) => {
    if (view !== vista) {
      open(view);
    }
    setPart(inside ?? null);
  };
  // El apartado existe hasta que se dibuja su pestaña.
  useEffect(() => {
    const place = part ? document.getElementById(part) : null;
    if (place) {
      place.scrollIntoView({ block: place.matches("section") ? "start" : "center" });
      place.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
      setPart(null);
    }
  }, [part, vista]);

  const tabs = [
    { key: "estructura", label: "Estructura" },
    { key: "reglas", label: "Reglas" },
    ...(seesProgress(me) ? [{ key: "personas", label: "Personas", count: course.people || undefined }] : []),
    { key: "resultados", label: "Resultados" },
    { key: "previa", label: "Vista previa" },
    ...(can(me, "ANNOUNCEMENTS_PUBLISH") ? [{ key: "anuncios", label: "Anuncios" }] : []),
    { key: "ajustes", label: "Ajustes" }
  ];
  const view = tabs.some((tab) => tab.key === vista) ? vista : "estructura";
  const preview = view === "previa";
  const content =
    view === "reglas" ? (
      <CourseRules editing={editing} />
    ) : view === "personas" ? (
      <CoursePeople course={course} onAssign={course.status === "PUBLISHED" && can(me, "ASSIGNMENTS_MANAGE") ? assign : null} />
    ) : view === "resultados" ? (
      <CourseResults course={course} />
    ) : view === "anuncios" ? (
      <CourseAnnouncements course={course} />
    ) : view === "ajustes" ? (
      <CourseSettings editing={editing} actions={actions} />
    ) : preview ? (
      <CoursePreview editing={editing} next={next} busy={actions.busy} />
    ) : (
      <CourseStructure editing={editing} />
    );
  // Sin nada que guardar ni botón que tocar, el estado cabe junto al nombre.
  const tracked = course.canEdit || next !== null;
  return (
    <>
      {preview ? (
        <BackLink {...BACK} />
      ) : (
        <>
          <PageHeader
            title={course.title}
            back={BACK}
            lead={[KIND_LABEL[course.kind], course.teacher?.name, course.version > 0 ? `Versión ${course.version}` : null].filter(Boolean).join(" · ")}
            badge={tracked ? null : <CoursePill of={course.status} />}
          />
          <CourseNotices course={course} actions={actions} />
        </>
      )}
      <Stack gap={5}>
        <Tabs label="Partes del curso" items={tabs} value={view} onChange={open}>
          <div className={styles.view}>
            {beside && tracked && !preview ? (
              <Split sticky width={320} side={<CourseSide editing={editing} next={next} busy={actions.busy} onGo={goTo} />}>
                {content}
              </Split>
            ) : (
              content
            )}
          </div>
        </Tabs>
        {beside || preview || !tracked ? null : <CourseBar editing={editing} next={next} busy={actions.busy} onPending={() => setChecking(true)} />}
      </Stack>
      {checking ? <ChecklistDialog course={course} onClose={() => setChecking(false)} onGo={goTo} /> : null}
      {assigning ? <AssignDialog courses={[course]} onClose={() => setAssigning(false)} /> : null}
    </>
  );
}
