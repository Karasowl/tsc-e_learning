"use client";

/** Un curso como se ve en cada lugar: su portada, su tarjeta y su icono. */
import { useState } from "react";
import { ArrowRight, BookOpen, ClipboardList, Hourglass, Lock, type LucideIcon } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { CourseCard, CourseKind, TrainingStatus } from "@/lib/contract";
import { dateBrief, dueText, minutesText, percentText, plural } from "@/lib/format";
import { Link } from "@/lib/router";
import { cx, IconTile, StepsMeter, TrainingPill } from "@/ui";
import styles from "./course.module.css";

export const KIND_ICON: Record<CourseKind, LucideIcon> = { COURSE: BookOpen, SITE_ORDERS: ClipboardList };
export const KIND_LABEL: Record<CourseKind, string> = { COURSE: "Curso", SITE_ORDERS: "Consignas" };

/** Curso o consignas, en un cuadro. Para el `start` de un renglón. */
export const CourseIcon = ({ kind }: { kind: CourseKind }) => <IconTile icon={KIND_ICON[kind]} tone={kind === "SITE_ORDERS" ? "info" : "red"} />;

/** Las siglas con guion, como C-TPAT, no se parten en dos renglones. Las más largas sí, para que quepan. */
const CODE = /([A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12})+)/;
export const courseName = (title: string) =>
  title.split(CODE).map((piece, index) =>
    index % 2 === 1 && piece.length <= 12 ? (
      <span key={index} className={styles.code}>
        {piece}
      </span>
    ) : (
      piece
    )
  );

/** Portada. Si no tiene, o si no llega, sale su icono y no un hueco. Es adorno: el título va aparte. */
export function CourseCover({
  of,
  eager,
  className
}: {
  of: { kind: CourseKind; coverUrl: string | null };
  /** La de hasta arriba de la pantalla: no espera a que se llegue a ella. */
  eager?: boolean;
  className?: string | undefined;
}) {
  const url = fileUrl(of.coverUrl);
  const [failed, setFailed] = useState<string | null>(null);
  const Icon = KIND_ICON[of.kind];
  return (
    <span className={cx(styles.cover, className)} aria-hidden>
      {url && failed !== url ? (
        <img src={url} alt="" width={640} height={360} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailed(url)} />
      ) : (
        <Icon />
      )}
    </span>
  );
}

/**
 * En qué va, para quien lo toma. Esperar la capacitación en sitio no le impide ver las clases:
 * mientras le falten, lo que le sirve saber es que puede empezar o seguir.
 */
export const studyStatus = ({ status, next, lessonsDone }: Pick<CourseCard, "status" | "next" | "lessonsDone">): TrainingStatus =>
  status === "WAITING_SESSION" && next.kind === "LESSON" ? (lessonsDone > 0 ? "IN_PROGRESS" : "NOT_STARTED") : status;

/** "3 de 6 clases", "Falta el examen", "Con 92%". */
export function progressText(course: Pick<CourseCard, "status" | "lessonsDone" | "lessonsTotal" | "exams" | "scorePercent" | "minutes">): string {
  if (course.status === "COMPLETED") {
    return course.scorePercent === null ? "Terminado" : `Con ${percentText(course.scorePercent)}`;
  }
  if (course.status === "EXPIRED") {
    return "Toca volver a tomarlo";
  }
  if (course.lessonsTotal > 0 && course.lessonsDone >= course.lessonsTotal && course.exams > 0) {
    return "Falta el examen";
  }
  if (course.lessonsDone === 0) {
    const size = [
      course.lessonsTotal > 0 ? plural(course.lessonsTotal, "clase", "clases") : null,
      course.exams > 0 ? (course.exams > 1 ? `${course.exams} exámenes` : course.lessonsTotal > 0 ? "examen" : "Solo el examen") : null
    ].filter(Boolean);
    return [size.join(" y "), course.minutes ? minutesText(course.minutes) : null].filter(Boolean).join(" · ");
  }
  return `${course.lessonsDone} de ${plural(course.lessonsTotal, "clase", "clases")}`;
}

/** Plazo o vigencia, lo que toque según en qué vaya. Null: no hay fecha que decir. */
export function courseDateText(course: Pick<CourseCard, "status" | "daysLeft" | "dueAt" | "accreditedUntil">): string | null {
  if (course.status === "COMPLETED") {
    return course.accreditedUntil ? `Vale hasta el ${dateBrief(course.accreditedUntil)}` : "No caduca";
  }
  if (course.status === "EXPIRED" && course.accreditedUntil) {
    return `Venció el ${dateBrief(course.accreditedUntil)}`;
  }
  if (course.status === "SUSPENDED" || course.daysLeft === null) {
    return null;
  }
  return dueText(course.daysLeft, course.dueAt);
}

/** La tarjeta de un curso en Mi capacitación. Toda se toca y abre el curso. */
export function CourseTile({ course }: { course: CourseCard }) {
  const date = courseDateText(course);
  const late = course.status === "EXPIRED" || (course.status !== "COMPLETED" && course.daysLeft !== null && course.daysLeft < 0);
  const closed = course.status === "COMPLETED" || course.status === "SUSPENDED";
  return (
    <Link href={`/cursos/${course.id}`} className={styles.tile}>
      <CourseCover of={course} className={styles.tileCover} />
      <span className={styles.tileText}>
        {course.kind === "SITE_ORDERS" ? (
          <span className={styles.eyebrow}>Consignas{course.serviceName ? ` · ${course.serviceName}` : ""}</span>
        ) : null}
        <strong className={styles.tileTitle}>{course.title}</strong>
        <span className={styles.tileState}>
          <TrainingPill of={studyStatus(course)} />
          {date ? <span className={cx(late && styles.late)}>{date}</span> : null}
        </span>
      </span>
      <span className={styles.tileFoot}>
        <StepsMeter done={course.lessonsDone} total={course.lessonsTotal} tone={course.status === "COMPLETED" ? "ok" : course.status === "EXPIRED" ? "mute" : "red"} label="Clases terminadas" />
        <span className={styles.tileNext}>
          <span>{progressText(course)}</span>
          {course.locked ? (
            <span>
              <Lock aria-hidden />
              {course.lockReason ?? "Todavía no se abre"}
            </span>
          ) : closed ? null : course.next.kind === "WAIT" || course.next.kind === "CLOSED" ? (
            // Depende de alguien más: no se pinta como algo que pueda hacer.
            <span>
              <Hourglass aria-hidden />
              {course.next.label}
            </span>
          ) : (
            <span className={styles.go}>
              {course.next.label}
              <ArrowRight aria-hidden />
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
