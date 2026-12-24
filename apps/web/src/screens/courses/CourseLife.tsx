"use client";

/** Retirarlo, archivarlo, duplicarlo o eliminarlo. Cada uno dice qué pasa antes de tocarlo. */
import type { CourseEditor } from "@/lib/contract";
import { can, useMe } from "@/lib/session";
import { Button, Card, List, ListItem, Section } from "@/ui";
import type { CourseActions } from "./course-actions";

type Option = { title: string; detail: string; button: string; run: () => void };

export function CourseLife({ course, actions }: { course: CourseEditor; actions: CourseActions }) {
  const me = useMe();
  const { status, canEdit, canPublish, people } = course;
  const archived = status === "ARCHIVED";
  const options: Array<Option | false> = [
    can(me, "COURSES_CREATE") && {
      title: "Duplicar",
      detail: "Sale una copia en borrador, sin gente. Sirve para partir de algo ya hecho.",
      button: "Duplicar",
      run: actions.duplicate
    },
    status === "PUBLISHED" &&
      canPublish && { title: "Retirar", detail: "Regresa a borrador, y nadie lo puede tomar hasta que lo publiques otra vez.", button: "Retirar", run: actions.withdraw },
    canEdit &&
      !archived && {
        title: "Archivar",
        detail: "Se guarda y deja de tomarse. Quien ya lo acreditó conserva su constancia.",
        button: "Archivar",
        run: actions.archive
      },
    canEdit && archived && { title: "Restaurar", detail: "Vuelve como borrador. Al publicarlo, cada quien retoma donde iba.", button: "Restaurar", run: actions.restore },
    canEdit && people === 0 && { title: "Eliminar", detail: "Se borra con sus clases y sus exámenes. No se puede recuperar.", button: "Eliminar", run: actions.remove }
  ];
  const shown = options.filter((option) => option !== false);
  return shown.length > 0 ? (
    <Section title="Otras acciones">
      <Card flush>
        <List label="Otras acciones">
          {shown.map(({ title, detail, button, run }) => (
            <ListItem
              key={title}
              title={title}
              detail={detail}
              end={
                <Button size="sm" disabled={actions.busy} onClick={run}>
                  {button}
                </Button>
              }
            />
          ))}
        </List>
      </Card>
    </Section>
  ) : null;
}
