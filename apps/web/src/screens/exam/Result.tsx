"use client";

/**
 * El resultado de un examen. Primero contesta si aprobó, con su calificación y el mínimo al lado.
 * Después, qué sigue. Lo demás (temas, clases, respuestas) es para quien quiera saber más.
 */
import { useState } from "react";
import { Ban, Hourglass } from "lucide-react";
import type { CourseDetail, ExamAttempt, ExamIntro, ExamResult } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { homeOf } from "@/routes";
import { BackLink, Button, Callout, Page, Split, Stack } from "@/ui";
import { asPreview } from "../learn/progress";
import { Panel } from "./Panel";
import { Answers, Lessons, lessonsFor, type Shown, Topics } from "./ResultDetails";
import { NextStep } from "./ResultNext";
import { Verdict } from "./ResultVerdict";
import { type Replies, Survey } from "./Survey";
import { Waiting } from "./Waiting";

export default function Result() {
  const { attemptId } = useParams<"attemptId">();
  const result = useApi<ExamResult>(`/quizzes/attempts/${attemptId}/result`);
  const me = useMe();
  const { data, problem } = result;
  useTitle(data ? `Resultado de ${data.course.title}` : null);

  if (data) {
    return (
      <Page>
        {data.person.id === me.id && !data.preview ? (
          <Mine result={data} onSurvey={() => result.set({ ...data, survey: null })} />
        ) : (
          <Theirs result={data} />
        )}
      </Page>
    );
  }
  if (problem?.code === "IN_PROGRESS") {
    return <StillOpen attemptId={attemptId} />;
  }
  if (problem?.code === "VOIDED") {
    return (
      <Page>
        <Panel icon={Ban} title="Este intento se anuló" actions={<GoHome />}>
          <p>{problem.message}</p>
        </Panel>
      </Page>
    );
  }
  return <Waiting title="Resultado del examen" problem={problem} onRetry={() => void result.reload()} busy={result.refreshing} />;
}

function Mine({ result, onSurvey }: { result: ExamResult; onSurvey: () => void }) {
  const wide = useMedia("(min-width: 1024px)");
  const course = useApi<CourseDetail>(`/courses/${result.course.id}`);
  // Al girar la tableta cambia el acomodo y todo se monta de nuevo. Lo que lleva escogido vive aquí.
  const [replies, setReplies] = useState<Replies>({});
  const [thanks, setThanks] = useState(false);
  const [show, setShow] = useState<Shown>("wrong");
  const review = result.passed ? [] : lessonsFor(result, course.data);

  const next = <NextStep result={result} course={course} review={review} />;
  const survey =
    result.survey || thanks ? (
      <Survey
        form={result.survey}
        replies={replies}
        onReplies={setReplies}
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
  const answers = <Answers result={result} mine show={show} onShow={setShow} />;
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
  const [show, setShow] = useState<Shown>("wrong");
  const { attemptId, quizId, person, preview, certificate } = result;
  const file = can(me, "PEOPLE_VIEW") ? `/gestion/personas/${person.id}` : null;
  return (
    <Stack gap={3}>
      <BackLink href={preview ? `/gestion/examenes/${quizId}` : (file ?? "/gestion")} label="Regresar" />
      <Stack gap={8}>
        {preview ? (
          <Callout title="Vista previa" action={<Button href={asPreview(`/examen/${quizId}`, true)}>Probar otra vez</Button>}>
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
        <Answers result={result} mine={preview} show={show} onShow={setShow} />
      </Stack>
    </Stack>
  );
}

/** Todavía no lo entrega. A quien lo está presentando se le ofrece seguir, a quien solo lo mira no. */
function StillOpen({ attemptId }: { attemptId: string }) {
  const attempt = useApi<ExamAttempt>(`/quizzes/attempts/${attemptId}`);
  const mine = useApi<ExamIntro>(attempt.data ? `/quizzes/${attempt.data.quizId}/intro` : null);
  return (
    <Page>
      <Panel
        icon={Hourglass}
        title="Este examen todavía no se entrega"
        actions={
          mine.data?.openAttemptId === attemptId ? (
            <Button variant="primary" size="lg" wide href={`/examen/${mine.data.id}`}>
              Seguir mi examen
            </Button>
          ) : attempt.loading || mine.loading ? null : (
            <GoHome />
          )
        }
      >
        <p>El resultado sale en cuanto se entregue.</p>
      </Panel>
    </Page>
  );
}

const GoHome = () => (
  <Button variant="primary" size="lg" wide href={homeOf(useMe())}>
    Ir al inicio
  </Button>
);
