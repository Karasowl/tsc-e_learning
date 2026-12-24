"use client";

/**
 * El resultado de un examen. Primero contesta si aprobó, con su calificación y el mínimo al lado.
 * Después, qué sigue. Lo demás (temas, clases, respuestas) es para quien quiera saber más.
 */
import { useState } from "react";
import { Ban, Hourglass } from "lucide-react";
import type { CourseDetail, ExamAttempt, ExamResult } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { BackLink, Bones, Button, Callout, Empty, Loaded, Page, Split, Stack } from "@/ui";
import { Answers, Lessons, lessonsFor, Topics } from "./ResultDetails";
import { NextStep } from "./ResultNext";
import { Verdict } from "./ResultVerdict";
import { Survey } from "./Survey";

export default function Result() {
  const { attemptId } = useParams<"attemptId">();
  const result = useApi<ExamResult>(`/quizzes/attempts/${attemptId}/result`);
  const me = useMe();
  const { data, problem } = result;
  useTitle(data ? `Resultado de ${data.course.title}` : null);

  if (!data && problem?.code === "IN_PROGRESS") {
    return <StillOpen attemptId={attemptId} />;
  }
  if (!data && problem?.code === "VOIDED") {
    return (
      <Page>
        <Empty icon={Ban} title="Este intento se anuló" action={<Button href="/cursos">Ir a mis cursos</Button>}>
          {problem.message}
        </Empty>
      </Page>
    );
  }
  return (
    <Page>
      <Loaded of={result} loading={<Bones rows={3} height={160} />}>
        {(found) =>
          found.person.id === me.id && !found.preview ? (
            <Mine result={found} onSurvey={() => result.set({ ...found, survey: null })} />
          ) : (
            <Theirs result={found} />
          )
        }
      </Loaded>
    </Page>
  );
}

function Mine({ result, onSurvey }: { result: ExamResult; onSurvey: () => void }) {
  const wide = useMedia("(min-width: 1024px)");
  const course = useApi<CourseDetail>(`/courses/${result.course.id}`);
  const [thanks, setThanks] = useState(false);
  const review = result.passed ? [] : lessonsFor(result, course.data);

  const next = <NextStep result={result} course={course} review={review} />;
  const survey =
    result.survey || thanks ? (
      <Survey
        form={result.survey}
        onDone={(answered) => {
          setThanks(answered);
          onSurvey();
        }}
      />
    ) : null;
  const details = (
    <>
      <Topics result={result} mine />
      <Lessons courseId={result.course.id} lessons={review} />
    </>
  );
  const answers = <Answers result={result} mine />;
  return (
    <Stack gap={3}>
      <BackLink href={`/cursos/${result.course.id}`} label="Regresar" />
      {wide ? (
        <Split
          width={380}
          side={
            <Stack gap={8}>
              {next}
              {survey}
            </Stack>
          }
        >
          <Stack gap={8}>
            <Verdict result={result} mine />
            {details}
            {answers}
          </Stack>
        </Split>
      ) : (
        <Stack gap={8}>
          <Verdict result={result} mine />
          {next}
          {details}
          {survey}
          {answers}
        </Stack>
      )}
    </Stack>
  );
}

/** Desde Gestión, o la vista previa de quien arma el examen: lo mismo, sin encuesta ni pasos a seguir. */
function Theirs({ result }: { result: ExamResult }) {
  const me = useMe();
  const { attemptId, quizId, person, preview, certificate } = result;
  const file = can(me, "PEOPLE_VIEW") ? `/gestion/personas/${person.id}` : null;
  return (
    <Stack gap={3}>
      <BackLink href={preview ? `/gestion/examenes/${quizId}` : (file ?? "/gestion")} label="Regresar" />
      <Stack gap={8}>
        {preview ? (
          <Callout title="Vista previa" action={<Button href={`/examen/${quizId}`}>Probar otra vez</Button>}>
            Este intento no cuenta ni deja constancia.
          </Callout>
        ) : null}
        <Verdict
          result={result}
          mine={preview}
          actions={
            preview ? null : (
              <>
                <Button href={`/gestion/intentos/${attemptId}`}>Revisar el intento</Button>
                {file ? <Button href={file}>Ver su expediente</Button> : null}
                {certificate ? <Button href={`/constancias/${certificate.id}`}>Ver su constancia</Button> : null}
              </>
            )
          }
        />
        <Topics result={result} mine={preview} />
        <Answers result={result} mine={preview} />
      </Stack>
    </Stack>
  );
}

/** Todavía no lo entrega. A quien lo está presentando se le ofrece seguir. */
function StillOpen({ attemptId }: { attemptId: string }) {
  const attempt = useApi<ExamAttempt>(`/quizzes/attempts/${attemptId}`);
  return (
    <Page>
      <Empty
        icon={Hourglass}
        title="Este examen todavía no se entrega"
        action={
          attempt.data ? (
            <Button variant="primary" href={`/examen/${attempt.data.quizId}`}>
              Seguir mi examen
            </Button>
          ) : null
        }
      >
        El resultado sale en cuanto se entregue.
      </Empty>
    </Page>
  );
}
