"use client";

import { useState } from "react";
import { BookOpen, CalendarClock, Plus, Trash2 } from "lucide-react";
import type { ServiceCourseRow, ServiceDetail } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { dateShort, listText, plural } from "@/lib/format";
import { CourseIcon } from "@/parts/course";
import { Button, ComplianceMeter, confirmAction, CoursePill, DataTable, Empty, Menu, Row, Soft, Stack } from "@/ui";
import { changeCourses, CourseDialog, type CoursesSaved } from "./CourseDialog";
import { Named } from "./pieces";
import { courseWords, daysText } from "./words";

/** Qué cursos pide este lugar, a qué puestos, con cuánto plazo y cómo va cada uno. Las consignas van primero. */
export function ServiceCourses({
  service,
  editable,
  onSaved
}: {
  service: ServiceDetail;
  editable: boolean;
  onSaved: (service: ServiceDetail) => void;
}) {
  const [open, setOpen] = useState<ServiceCourseRow | "new" | null>(null);
  const remove = useAction(
    (row: ServiceCourseRow) => changeCourses(service.id, (courses) => courses.filter((course) => course.courseId !== row.course.id)),
    { ok: "Ya no se pide aquí", onDone: (done: CoursesSaved) => onSaved(done.service) }
  );
  const drop = async (row: ServiceCourseRow) => {
    const pending = row.compliance.assigned - row.compliance.accredited;
    const paused = `A ${plural(pending, "persona que lo tiene pendiente se le", "personas que lo tienen pendiente se les")} queda en pausa.`;
    const body = ["Se le deja de pedir a la gente de este lugar.", pending > 0 ? paused : null, "Quien ya lo acreditó lo conserva."];
    const question = { title: `¿Quitar ${courseWords(row.course)} de ${service.name}?`, body: body.filter(Boolean).join(" ") };
    if (await confirmAction({ ...question, confirm: "Quitar del servicio", danger: true })) {
      void remove.run(row);
    }
  };
  const rows = [...service.courses].sort((a, b) => Number(b.course.kind === "SITE_ORDERS") - Number(a.course.kind === "SITE_ORDERS"));
  const add = editable ? (
    <Button icon={Plus} onClick={() => setOpen("new")}>
      Agregar curso
    </Button>
  ) : null;
  return (
    <Stack>
      {rows.length === 0 ? (
        <Empty icon={BookOpen} title="Este lugar todavía no pide ningún curso" action={add}>
          {editable
            ? "Lo que agregues aquí se le asigna solo a quien trabaja en este lugar y a quien vaya entrando."
            : "Sin cursos no se puede saber quién está listo."}
        </Empty>
      ) : (
        <>
          <Row between>
            <Soft>Se le asignan solos a quien trabaja aquí y a quien vaya entrando.</Soft>
            {add}
          </Row>
          <DataTable
            label={`Cursos que pide ${service.name}`}
            rows={rows}
            rowKey={(row) => row.course.id}
            href={(row) => `/gestion/cursos/${row.course.id}`}
            columns={[
              {
                key: "course",
                title: "Curso",
                main: true,
                cell: (row) => (
                  <Row tight>
                    <CourseIcon kind={row.course.kind} />
                    <Named detail={about(row)} end={row.course.status === "PUBLISHED" ? null : <CoursePill of={row.course.status} />}>
                      {row.course.title}
                    </Named>
                  </Row>
                )
              },
              {
                key: "compliance",
                title: "Lo tienen acreditado",
                full: true,
                cell: (row) =>
                  row.course.status === "PUBLISHED" ? (
                    <ComplianceMeter of={row.compliance} compact hidePill />
                  ) : (
                    <Soft>Se pide cuando se publique</Soft>
                  )
              },
              { key: "who", title: "Se le pide a", cell: (row) => (row.positions.length === 0 ? "Todos" : listText(row.positions)) },
              {
                key: "days",
                title: "Plazo",
                right: true,
                cell: (row) => (row.dueDays === null ? "El del curso" : daysText(row.dueDays))
              }
            ]}
            {...(editable
              ? {
                  menu: (row: ServiceCourseRow) => (
                    <Menu
                      label={`Acciones de ${row.course.title}`}
                      items={[
                        { label: "Cambiar puestos y plazo", icon: CalendarClock, onSelect: () => setOpen(row) },
                        { label: "Quitar del servicio", icon: Trash2, danger: true, onSelect: () => void drop(row) }
                      ]}
                    />
                  )
                }
              : {})}
          />
        </>
      )}
      {open ? <CourseDialog service={service} row={open === "new" ? undefined : open} onClose={() => setOpen(null)} onSaved={onSaved} /> : null}
    </Stack>
  );
}

/** Las consignas llevan su versión y quién del cliente les dio el visto bueno. */
function about({ course }: ServiceCourseRow): string | null {
  if (course.kind !== "SITE_ORDERS") {
    return null;
  }
  const approved = course.approvedByName
    ? `Visto bueno de ${course.approvedByName}${course.approvedAt ? `, ${dateShort(course.approvedAt)}` : ""}`
    : "Falta el visto bueno del cliente";
  return `Consignas · Versión ${course.version} · ${approved}`;
}
