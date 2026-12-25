"use client";

/** Qué falta para publicar. Cada pendiente lleva a donde se resuelve. */
import { useState } from "react";
import { ChevronRight, CircleAlert, Lightbulb } from "lucide-react";
import type { ChecklistItem, CourseEditor } from "@/lib/contract";
import { Link } from "@/lib/router";
import { Button, Dialog, Stack } from "@/ui";
import { lessonPath, quizPath } from "./course-words";
import styles from "./course-status.module.css";

/** Una pestaña del curso y, si hace falta, el apartado de adentro. */
export type Spot = { view: string; part?: string };

/** Los apartados y los campos a los que se llega desde un pendiente. */
export const PART = {
  lessons: "clases",
  exam: "examen",
  cover: "portada",
  excerpt: "frase",
  teacher: "instructor",
  certificate: "constancia",
  audience: "para-quien"
} as const;

/** Los que no son de una clase ni de un examen. */
const PLACES: Record<string, Spot> = {
  content: { view: "estructura", part: PART.lessons },
  exam: { view: "estructura", part: PART.exam },
  cover: { view: "ajustes", part: PART.cover },
  excerpt: { view: "ajustes", part: PART.excerpt },
  teacher: { view: "ajustes", part: PART.teacher },
  hours: { view: "ajustes", part: PART.certificate },
  service: { view: "reglas", part: PART.audience }
};

function whereTo({ key, target }: ChecklistItem): string | Spot {
  const [kind, id] = target.split(":");
  if (id) {
    return kind === "lesson" ? lessonPath(id) : quizPath(id);
  }
  return PLACES[key] ?? { view: kind === "structure" ? "estructura" : "ajustes" };
}

export const pendingIn = ({ checklist }: CourseEditor) => {
  const left = checklist.filter((item) => !item.done);
  return { required: left.filter((item) => item.required), advised: left.filter((item) => !item.required) };
};

const FIRST = 5;

export function CourseChecklist({ course, open, onGo }: { course: CourseEditor; /** Todos a la vista desde el principio. */ open?: boolean; onGo: (spot: Spot) => void }) {
  const [all, setAll] = useState(open ?? false);
  const { required, advised } = pendingIn(course);
  const shown = all ? required : required.slice(0, FIRST);
  return (
    <Stack gap={3}>
      {required.length > 0 ? (
        <ul className={styles.pending}>
          {shown.map((item) => (
            <Pending key={item.key} item={item} onGo={onGo} />
          ))}
        </ul>
      ) : null}
      {shown.length < required.length ? (
        <Button size="sm" variant="quiet" onClick={() => setAll(true)}>
          Ver las {required.length}
        </Button>
      ) : null}
      {advised.length > 0 ? (
        <div>
          <strong className={styles.advice}>También conviene</strong>
          <ul className={styles.pending}>
            {advised.map((item) => (
              <Pending key={item.key} item={item} onGo={onGo} />
            ))}
          </ul>
        </div>
      ) : null}
    </Stack>
  );
}

function Pending({ item, onGo }: { item: ChecklistItem; onGo: (spot: Spot) => void }) {
  const to = whereTo(item);
  const Icon = item.required ? CircleAlert : Lightbulb;
  const inside = (
    <>
      <Icon aria-hidden data-required={item.required || undefined} />
      <span>{item.label}</span>
      <ChevronRight aria-hidden />
    </>
  );
  return (
    <li>
      {typeof to === "string" ? (
        <Link href={to}>{inside}</Link>
      ) : (
        <button type="button" onClick={() => onGo(to)}>
          {inside}
        </button>
      )}
    </li>
  );
}

/** En el teléfono la lista no cabe siempre a la vista: se abre desde la barra de abajo. */
export function ChecklistDialog({ course, onClose, onGo }: { course: CourseEditor; onClose: () => void; onGo: (spot: Spot) => void }) {
  const { required } = pendingIn(course);
  return (
    <Dialog
      open
      size="small"
      title={required.length > 0 ? "Qué falta para publicarlo" : "Qué más le conviene"}
      lead={required.length > 0 ? "Toca cada pendiente para ir a resolverlo." : "Ya se puede publicar. Esto lo hace quedar mejor."}
      onClose={onClose}
    >
      <CourseChecklist
        course={course}
        open
        onGo={(spot) => {
          onClose();
          onGo(spot);
        }}
      />
    </Dialog>
  );
}
