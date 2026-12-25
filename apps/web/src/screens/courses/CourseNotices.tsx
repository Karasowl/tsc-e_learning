"use client";

/** Lo que hay que saber antes de moverle: quién lo revisa, qué comentó o por qué no se puede cambiar. */
import type { ReactNode } from "react";
import { Archive, Copy, Eye, Hourglass, MessageSquareQuote, Users } from "lucide-react";
import type { CourseEditor } from "@/lib/contract";
import { agoText } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Callout } from "@/ui";
import type { CourseActions } from "./course-actions";
import styles from "./course-tabs.module.css";

/** Por qué no lo puede cambiar y qué sí puede hacer. */
export function ReadOnlyNotice({ course: { status, teacher }, action }: { course: CourseEditor; /** Para quien lo armó y ya no puede cambiarlo. */ action?: ReactNode }) {
  const me = useMe();
  const own = status === "PUBLISHED" && can(me, "COURSES_CREATE") && (can(me, "COURSES_ALL") || teacher?.id === me.id);
  return own ? (
    <Callout icon={Eye} title="El curso ya está publicado" action={action}>
      Los cambios los verían todos. Pide que lo regresen a borrador, o duplícalo y manda la copia a revisión.
    </Callout>
  ) : (
    <Callout icon={Eye} title="Aquí solo puedes consultar">
      Los cambios los hace {teacher?.name ?? "quien administra los cursos"}.
    </Callout>
  );
}

export function CourseNotices({ course, actions }: { course: CourseEditor; actions: CourseActions }) {
  const { status, canEdit, canPublish, reviewNote, reviewRequestedAt, people, teacher } = course;
  const note = reviewNote ? <q className={styles.note}>{reviewNote}</q> : null;

  if (status === "ARCHIVED") {
    return (
      <Callout icon={Archive} title="Está archivado">
        Nadie lo puede tomar. Quien ya lo acreditó conserva su constancia.
      </Callout>
    );
  }
  if (!canEdit) {
    return (
      <ReadOnlyNotice
        course={course}
        action={
          <Button icon={Copy} busy={actions.busy} onClick={actions.duplicate}>
            Duplicar curso
          </Button>
        }
      />
    );
  }
  if (status === "IN_REVIEW") {
    return canPublish ? (
      <Callout
        tone="warn"
        icon={Hourglass}
        title="Espera tu revisión"
        action={
          <Button busy={actions.busy} onClick={actions.giveBack}>
            Regresar con comentario
          </Button>
        }
      >
        {[teacher ? `Lo mandó ${teacher.name}` : "Lo mandaron", reviewRequestedAt ? agoText(reviewRequestedAt) : null].filter(Boolean).join(" ")}.{note}
      </Callout>
    ) : (
      <Callout icon={Hourglass} title="Está en revisión">
        Te avisamos cuando lo publiquen o lo regresen. Mientras, lo puedes seguir corrigiendo.
      </Callout>
    );
  }
  if (status === "DRAFT" && note) {
    return (
      <Callout tone="warn" icon={MessageSquareQuote} title="Lo regresaron con un comentario">
        {note}
      </Callout>
    );
  }
  if (status === "DRAFT" && people > 0) {
    return (
      <Callout icon={Users} title={people === 1 ? "Lo tiene 1 persona" : `Lo tienen ${people} personas`}>
        No lo pueden tomar mientras esté en borrador. Al publicarlo siguen donde iban.
      </Callout>
    );
  }
  return null;
}
