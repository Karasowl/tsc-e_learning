"use client";

/** Un examen por dentro: sus preguntas, sus reglas, cómo lo ve la gente y cómo le va. */
import { Fragment, useState } from "react";
import { ArchiveRestore, CloudUpload, Play, Trash2, Undo2 } from "lucide-react";
import type { CourseEditor } from "@/lib/contract";
import { refresh, useApi } from "@/lib/data";
import { mayLeave, useParams, useQuery, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, Callout, CoursePill, Loaded, Menu, Page, PageHeader, Tabs } from "@/ui";
import { useQuizActions } from "./quiz-actions";
import { isReady, type Quiz } from "./quiz-words";
import { QuizPreview } from "./QuizPreview";
import { NEW, QuizQuestions } from "./QuizQuestions";
import { QuizResults } from "./QuizResults";
import { QuizRules } from "./QuizRules";

export default function QuizEditor() {
  const { id } = useParams<"id">();
  const path = `/admin/quizzes/${id}`;
  const quiz = useApi<Quiz>(path);
  useTitle(quiz.data?.title ?? null);
  return (
    <Page>
      {quiz.data ? null : <PageHeader title="Examen" back={{ href: "/gestion/cursos", label: "Cursos" }} />}
      <Loaded of={quiz}>
        {(data) => (
          <Editor
            quiz={data}
            change={(next) => {
              quiz.set(next);
              refresh("/admin/courses", `${path}/stats`);
            }}
          />
        )}
      </Loaded>
    </Page>
  );
}

function Editor({ quiz: saved, change }: { quiz: Quiz; change: (quiz: Quiz) => void }) {
  const [query, setQuery] = useQuery({ vista: "preguntas", pregunta: "" });
  const [round, setRound] = useState(0);
  /** Cambiar de pestaña o de pregunta con algo a medias pregunta igual que salir. */
  const ask = async (patch: Partial<typeof query>) => {
    if (await mayLeave()) {
      setQuery(patch);
    }
  };
  const actions = useQuizActions(saved, change, (questionId) => void ask({ vista: "preguntas", pregunta: questionId ?? NEW }));
  /** Lo que estaba a medias se suelta antes. Si no, se preguntaría por eso ya con el examen borrado. */
  const remove = async () => {
    if (await mayLeave()) {
      setQuery({ pregunta: "" });
      setRound(round + 1);
      actions.remove();
    }
  };

  const archived = saved.status === "ARCHIVED";
  // Lo archivado se lee, y para cambiarlo primero se recupera.
  const quiz = archived ? { ...saved, canEdit: false } : saved;
  const { questions, canEdit, status, attempts } = quiz;
  const broken = questions.filter((question) => !isReady(question)).length;
  const presentable = questions.length > broken && !archived;
  const ready = questions.length > 0 && broken === 0;

  return (
    <>
      <PageHeader
        title={quiz.title}
        back={{ href: `/gestion/cursos/${quiz.courseId}`, label: quiz.courseTitle }}
        badge={<CoursePill of={status} />}
        actions={
          <>
            {canEdit && status === "DRAFT" ? (
              <Button variant={ready && !query.pregunta && query.vista === "preguntas" ? "primary" : "secondary"} icon={CloudUpload} busy={actions.busy} onClick={actions.publish}>
                Publicar examen
              </Button>
            ) : null}
            {presentable || canEdit ? (
              <Menu
                label="Más acciones del examen"
                boxed
                items={[
                  presentable && { label: "Presentarlo de prueba", hint: "Como lo ve tu gente. No cuenta.", icon: Play, onSelect: actions.rehearse },
                  canEdit && status === "PUBLISHED" && { label: "Regresar a borrador", hint: "Deja de pedirse.", icon: Undo2, onSelect: actions.unpublish },
                  presentable && canEdit && "line",
                  canEdit && { label: attempts > 0 ? "Archivar examen" : "Quitar examen", icon: Trash2, danger: true, onSelect: () => void remove() }
                ]}
              />
            ) : null}
          </>
        }
      />
      {archived ? (
        <Callout
          tone="warn"
          title="Este examen está archivado"
          action={
            saved.canEdit ? (
              <Button icon={ArchiveRestore} busy={actions.busy} onClick={actions.restore}>
                Regresarlo a borrador
              </Button>
            ) : null
          }
        >
          Ya no se le pide a nadie. Sus preguntas y sus resultados se conservan.
        </Callout>
      ) : canEdit ? null : (
        <ReadOnly quiz={quiz} />
      )}
      <Tabs
        label="Partes del examen"
        value={query.vista}
        onChange={(vista) => void ask({ vista, pregunta: "" })}
        items={[
          { key: "preguntas", label: "Preguntas", count: questions.length, pending: canEdit ? broken : undefined },
          { key: "reglas", label: "Reglas" },
          { key: "previa", label: "Vista previa" },
          { key: "resultados", label: "Resultados" }
        ]}
      >
        <Fragment key={round}>
          {query.vista === "reglas" ? (
            <QuizRules quiz={quiz} change={change} />
          ) : query.vista === "previa" ? (
            <QuizPreview
              quiz={quiz}
              start={query.pregunta}
              rehearse={actions.rehearse}
              rehearsing={actions.busy}
              onEdit={(pregunta) => void ask({ vista: "preguntas", pregunta })}
            />
          ) : query.vista === "resultados" ? (
            <QuizResults quiz={quiz} onEdit={(pregunta) => void ask({ vista: "preguntas", pregunta })} />
          ) : (
            <QuizQuestions
              quiz={quiz}
              change={change}
              editing={{ open: query.pregunta, ask: (pregunta) => void ask({ pregunta }), show: (pregunta) => setQuery({ pregunta }) }}
              onPreview={(pregunta) => void ask({ vista: "previa", pregunta })}
            />
          )}
        </Fragment>
      </Tabs>
    </>
  );
}

/** Por qué no lo puede cambiar, y qué sí puede hacer. */
function ReadOnly({ quiz }: { quiz: Quiz }) {
  const me = useMe();
  const course = useApi<CourseEditor>(`/admin/courses/${quiz.courseId}`).data;
  if (!course) {
    return null;
  }
  const { status, teacher } = course;
  const mine = can(me, "COURSES_ALL") || (can(me, "COURSES_CREATE") && teacher?.id === me.id);
  return (
    <Callout title={mine && status === "PUBLISHED" ? "El curso ya está publicado" : "Aquí solo puedes consultar"}>
      {mine && status === "PUBLISHED"
        ? "Los cambios los verían todos. Pide que lo regresen a borrador, o duplica el curso y manda la copia a revisión."
        : `Puedes ver el examen, presentarlo de prueba y revisar sus resultados. ${teacher ? `Los cambios los hace ${teacher.name}.` : "Los cambios los hace quien administra los cursos."}`}
    </Callout>
  );
}
