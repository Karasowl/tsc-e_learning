"use client";

/** Los cursos que cada quien puede armar o ver: en qué va cada uno, cómo va su gente y qué le falta. */
import { BookOpen, BookPlus, CircleCheck, Eye, SearchX } from "lucide-react";
import type { CourseAdminRow, Page as PageOf } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { agoText, listText, numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery, useTitle } from "@/lib/router";
import { can, isAdmin, useMe } from "@/lib/session";
import { CourseIcon, KIND_LABEL } from "@/parts/course";
import { InstructorFilter } from "@/parts/filters";
import {
  Button,
  Callout,
  ComplianceMeter,
  CoursePill,
  DataTable,
  Empty,
  Filters,
  Loaded,
  Page,
  PageHeader,
  Pager,
  Refreshing,
  SelectField,
  Soft,
  Stack
} from "@/ui";
import { coursePath, pendingText, viewOf } from "./course-words";
import styles from "./courses.module.css";

const NO_FILTERS = { status: "", kind: "", teacherId: "" };

export default function Courses() {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", ...NO_FILTERS, page: "1" });
  const { search, status, kind, teacherId } = query;
  const list = useApi<PageOf<CourseAdminRow>>("/admin/courses", query, { keep: true });
  const roomy = useMedia("(min-width: 768px)");
  const others = isAdmin(me) || can(me, "COURSES_ALL");
  // Publicar lo que armó otra persona pide los dos permisos.
  const reviews = can(me, "COURSES_ALL") && can(me, "COURSES_PUBLISH");
  const waiting = useApi<PageOf<CourseAdminRow>>(reviews && !status ? "/admin/courses" : null, { status: "IN_REVIEW", pageSize: 1 });
  const view = viewOf(status);
  useTitle(view?.title ?? "Cursos");

  const filters = [status, kind, teacherId].filter(Boolean).length;
  const clear = () => setQuery({ search: "", ...NO_FILTERS });
  const add = can(me, "COURSES_CREATE") ? (
    <Button variant="primary" icon={BookPlus} href="/gestion/cursos/nuevo">
      Curso nuevo
    </Button>
  ) : null;

  const nothing = () => {
    if (search) {
      return (
        <Empty icon={SearchX} title={`Ningún curso coincide con "${search}"`} action={<Button onClick={clear}>Ver todos los cursos</Button>}>
          Busca por el nombre del curso, quién lo imparte o el servicio al que pertenece.
        </Empty>
      );
    }
    if (filters > 0) {
      const alone = view && filters === 1;
      return (
        <Empty
          icon={alone && status === "IN_REVIEW" ? CircleCheck : SearchX}
          title={alone ? view.none : "Ningún curso con esos filtros"}
          action={<Button onClick={clear}>Ver todos los cursos</Button>}
        />
      );
    }
    return add ? (
      <Empty icon={BookOpen} title="Todavía no hay cursos" action={add}>
        Aquí vas a ver los que armes, cómo va su gente y qué les falta para publicarse.
      </Empty>
    ) : (
      <Empty icon={BookOpen} title="Todavía no impartes ningún curso">
        Cuando la administración te ponga como instructor de uno, aquí vas a ver a su gente y cómo va.
      </Empty>
    );
  };

  return (
    <Page width="wide">
      <PageHeader title={view?.title ?? "Cursos"} lead={view?.lead ?? "En qué va cada uno, cómo va su gente y qué le falta para publicarse."} actions={add} />
      <Waiting page={waiting.data} onAll={() => setQuery({ ...NO_FILTERS, search: "", status: "IN_REVIEW" }, { push: true })} />
      <Filters
        search={{ value: search, onChange: (next) => setQuery({ search: next }), label: "Buscar curso", placeholder: roomy ? "Curso, instructor o servicio" : "Buscar curso" }}
        active={filters}
        onClear={() => setQuery(NO_FILTERS)}
      >
        <SelectField
          hideLabel
          label="Estado"
          empty="Todos los estados"
          value={status}
          onChange={(next) => setQuery({ status: next })}
          options={[
            { value: "PUBLISHED", label: "Publicados" },
            { value: "DRAFT", label: "En borrador" },
            { value: "RETURNED", label: "Con comentarios" },
            { value: "IN_REVIEW", label: "En revisión" },
            { value: "ARCHIVED", label: "Archivados" }
          ]}
        />
        <SelectField
          hideLabel
          label="Tipo"
          empty="Cursos y consignas"
          value={kind}
          onChange={(next) => setQuery({ kind: next })}
          options={[
            { value: "COURSE", label: "Solo cursos" },
            { value: "SITE_ORDERS", label: "Solo consignas" }
          ]}
        />
        {others ? <InstructorFilter value={teacherId} onChange={(next) => setQuery({ teacherId: next })} /> : null}
      </Filters>
      <Loaded of={list} empty={(page) => page.total === 0 && nothing()}>
        {(page) => (
          <Refreshing on={list.refreshing}>
            <Stack gap={4}>
              <Stack gap={2}>
                <p role="status">
                  <Soft>{plural(page.total, "curso", "cursos")}</Soft>
                </p>
                <Rows rows={page.items} others={others} />
              </Stack>
              {page.total > page.pageSize || page.page > 1 ? (
                <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={["curso", "cursos"]} />
              ) : null}
            </Stack>
          </Refreshing>
        )}
      </Loaded>
    </Page>
  );
}

/** Lo que solo puede avanzar si alguien lo revisa. */
function Waiting({ page, onAll }: { page: PageOf<CourseAdminRow> | undefined; onAll: () => void }) {
  const [first] = page?.items ?? [];
  if (!page || !first) {
    return null;
  }
  return page.total === 1 ? (
    <Callout tone="warn" icon={Eye} title={`"${first.title}" espera que lo revises`} action={<Button href={coursePath(first.id)}>Revisarlo</Button>}>
      {first.teacher ? `Lo imparte ${first.teacher.name}.` : null}
    </Callout>
  ) : (
    <Callout tone="warn" icon={Eye} title={`${page.total} cursos esperan que los revises`} action={<Button onClick={onAll}>Ver cuáles</Button>} />
  );
}

function Rows({ rows, others }: { rows: CourseAdminRow[]; others: boolean }) {
  // En tarjetas, la fecha ocuparía un renglón más sin ayudar a decidir nada.
  const wide = useMedia("(min-width: 1200px)");
  return (
    <DataTable
      label="Cursos"
      rows={rows}
      rowKey={(course) => course.id}
      href={(course) => coursePath(course.id)}
      columns={[
        {
          key: "title",
          title: "Curso",
          main: true,
          cell: (course) => (
            <span className={styles.name}>
              <CourseIcon kind={course.kind} />
              <span>
                <strong>{course.title}</strong>
                <small>{[KIND_LABEL[course.kind], listText(course.serviceNames, 2) || contentText(course)].join(" · ")}</small>
              </span>
            </span>
          )
        },
        {
          key: "status",
          title: "Estado",
          bare: true,
          full: true,
          cell: (course) => (
            <span className={styles.status}>
              <CoursePill of={course.status} />
              {course.pending > 0 && course.status !== "ARCHIVED" ? <small>{course.status === "PUBLISHED" ? incomplete(course.pending) : pendingText(course.pending)}</small> : null}
            </span>
          )
        },
        ...(others ? [{ key: "teacher", title: "Instructor", cell: (course: CourseAdminRow) => course.teacher?.name ?? <Soft>Sin instructor</Soft> }] : []),
        { key: "people", title: "Personas", right: true, cell: (course) => (course.people > 0 ? numberText(course.people) : <Soft>Nadie</Soft>) },
        {
          key: "compliance",
          title: "Cumplimiento",
          full: true,
          cell: (course) => (course.compliance.assigned > 0 ? <ComplianceMeter of={course.compliance} compact /> : null)
        },
        ...(wide ? [{ key: "updated", title: "Último cambio", cell: (course: CourseAdminRow) => <span className={styles.date}>{agoText(course.updatedAt)}</span> }] : [])
      ]}
    />
  );
}

/** Ya publicado no "falta para publicarlo": algo quedó a medias y su gente lo está viendo. */
const incomplete = (count: number) => `${plural(count, "cosa", "cosas")} a medias`;

const contentText = ({ lessons, questions }: CourseAdminRow) =>
  lessons === 0 && questions === 0
    ? "Todavía vacío"
    : [lessons > 0 ? plural(lessons, "clase", "clases") : "", questions > 0 ? plural(questions, "pregunta", "preguntas") : ""].filter(Boolean).join(" y ");
