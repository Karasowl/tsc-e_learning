"use client";

/** Quién toma el curso y cómo va cada quien. */
import { BookPlus, CircleCheck, SearchX, Users } from "lucide-react";
import type { AssignmentRow, AssignmentsPage, CourseEditor } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { AssignmentsTable, useAssignmentActions } from "@/parts/assignments";
import { DownloadButton } from "@/parts/files";
import { Button, Empty, Filters, Loaded, Menu, Pager, Refreshing, Row, Soft, Stack } from "@/ui";
import { viewOf } from "../operations/assignment-views";
import { StatusFilter } from "../operations/StatusFilter";

const NOUN: [string, string] = ["persona", "personas"];

export function CoursePeople({ course, onAssign }: { course: CourseEditor; /** Null: no puede asignar, o el curso no se puede tomar. */ onAssign: (() => void) | null }) {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", status: "", page: "1" });
  const { search, status } = query;
  const list = useApi<AssignmentsPage>("/assignments", { courseId: course.id, ...query }, { keep: true });
  const actions = useAssignmentActions();
  const manages = can(me, "ASSIGNMENTS_MANAGE", "TRAINING_RELEASE");
  const { counts } = list.data ?? {};
  // Sin nadie, los filtros solo estorban.
  const none = counts !== undefined && Object.values(counts).every((count) => count === 0) && !search;
  const menu = (row: AssignmentRow) => {
    const items = actions.menu([row]);
    return items.length > 0 ? <Menu label={`Acciones para ${row.person.name}`} items={items} /> : null;
  };
  return (
    <Stack gap={4}>
      {none ? null : (
        <>
          <StatusFilter counts={counts} value={status} onChange={(next) => setQuery({ status: next })} />
          <Filters
            search={{ value: search, onChange: (next) => setQuery({ search: next }), label: "Buscar persona", placeholder: "Nombre o número" }}
            active={0}
            onClear={() => setQuery({ search: "", status: "" })}
          />
        </>
      )}
      <Loaded
        of={list}
        empty={(page) =>
          page.total === 0 && (
            <Nobody search={search} status={status} published={course.status === "PUBLISHED"} onClear={() => setQuery({ search: "", status: "" })} onAssign={onAssign} />
          )
        }
      >
        {(page) => (
          <Refreshing on={list.refreshing}>
            <Stack gap={4}>
              <Stack gap={2}>
                <Row between>
                  <Soft>{plural(page.total, ...NOUN)}</Soft>
                  {can(me, "PEOPLE_VIEW") ? (
                    <DownloadButton size="sm" variant="quiet" path="/reports/training/export.xlsx" query={{ courseId: course.id, search, status }}>
                      Descargar en Excel
                    </DownloadButton>
                  ) : null}
                </Row>
                <AssignmentsTable label={`Personas que toman ${course.title}`} rows={page.items} hide={["course"]} {...(manages ? { menu } : {})} />
              </Stack>
              {page.total > page.pageSize || page.page > 1 ? <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={NOUN} /> : null}
            </Stack>
          </Refreshing>
        )}
      </Loaded>
      {actions.dialog}
    </Stack>
  );
}

function Nobody({ search, status, published, onClear, onAssign }: { search: string; status: string; published: boolean; onClear: () => void; onAssign: (() => void) | null }) {
  if (search) {
    return (
      <Empty icon={SearchX} title={`Nadie coincide con "${search}"`} action={<Button onClick={onClear}>Quitar filtros</Button>}>
        Prueba con el nombre o con el número de empleado.
      </Empty>
    );
  }
  if (status) {
    return <Empty icon={CircleCheck} title={viewOf({ status, due: "" }).none} action={<Button onClick={onClear}>Ver a todos</Button>} />;
  }
  return (
    <Empty
      icon={Users}
      title="Todavía no lo toma nadie"
      action={
        onAssign ? (
          <Button icon={BookPlus} onClick={onAssign}>
            Asignar curso
          </Button>
        ) : null
      }
    >
      {published ? "Aquí vas a ver a cada persona, en qué va y cuándo se le vence el plazo." : "Al publicarlo aquí vas a ver a cada persona, en qué va y cuándo se le vence el plazo."}
    </Empty>
  );
}
