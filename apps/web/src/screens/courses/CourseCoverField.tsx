"use client";

import { useState } from "react";
import { api, upload } from "@/lib/api";
import type { CourseEditor } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { Card, ImageField, Problem, Section, Stack, toast } from "@/ui";
import { PART } from "./CourseChecklist";
import type { CourseEditing } from "./course-editing";
import styles from "./course-tabs.module.css";

export function CourseCoverField({ editing: { course, path, show } }: { editing: CourseEditing }) {
  const [progress, setProgress] = useState<number | null>(null);
  const save = useAction(
    (file: File) => {
      setProgress(0);
      return upload<CourseEditor>(`${path}/cover`, file, { onProgress: setProgress });
    },
    {
      inline: true,
      onDone: (next) => {
        show(next);
        toast.ok("Portada guardada");
      }
    }
  );
  const remove = useAction(() => api.delete<CourseEditor>(`${path}/cover`), {
    inline: true,
    onDone: (next) => {
      show(next);
      toast.ok("Portada quitada");
    }
  });
  return (
    <Section id={PART.cover} title="Portada" lead="La foto que sale en la lista de cursos. Se ve mejor acostada y sin letras.">
      <Card>
        <Stack gap={3}>
          <div className={styles.cover}>
            <ImageField
              url={course.coverUrl}
              alt={`Portada de ${course.title}`}
              pickLabel="Subir portada"
              changeLabel="Cambiar portada"
              busy={save.busy}
              disabled={remove.busy}
              progress={progress}
              onPick={(file) => void save.run(file)}
              onRemove={() => void remove.run()}
            />
          </div>
          <Problem of={save.problem ?? remove.problem} />
        </Stack>
      </Card>
    </Section>
  );
}
