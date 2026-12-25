"use client";

/**
 * El examen en la pantalla: una pregunta a la vez, el reloj arriba y los botones abajo. En la
 * computadora, los números de todas las preguntas van siempre a un lado.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Flag, LayoutGrid } from "lucide-react";
import { useMedia } from "@/lib/hooks";
import { navigate, useLeaveGuard, useTitle } from "@/lib/router";
import { QuestionView } from "@/parts/question";
import { Button, confirmAction, cx, Dialog } from "@/ui";
import { Closing } from "./Closing";
import { HandIn } from "./HandIn";
import { pickOption, useExamKeys } from "./keys";
import { MapLegend, mapOf, QuestionMap } from "./QuestionMap";
import { answeredCount, type Sheet } from "./sheet";
import { SheetHead, SignalStrip } from "./SheetHead";
import styles from "./take.module.css";

export function ExamSheet({ sheet }: { sheet: Sheet }) {
  const { paper, progress, timeUp, ending } = sheet.use();
  const seconds = sheet.useSecondsLeft();
  const wide = useMedia("(min-width: 1024px)");
  const [open, setOpen] = useState<"map" | "handIn" | null>(null);
  // Ya quiso entregar: de aquí en adelante solo se pasa por las que faltan.
  const [finishing, setFinishing] = useState(false);
  useTitle(`Examen de ${paper.course.title}`);
  useNoPullToRefresh();
  useEffect(() => sheet.watch(), [sheet]);

  useLeaveGuard(!ending, async () => {
    const leaves = await confirmAction({ ...leaveQuestion(progress.handedIn || timeUp, paper.preview, paper.dueAt !== null), danger: true });
    if (leaves) {
      sheet.leave();
    }
    return leaves;
  });
  useEffect(() => {
    if (ending === "closed") {
      void navigate(`/resultado/${sheet.id}`, { replace: true });
    }
  }, [ending, sheet]);

  const { questions } = paper;
  const index = Math.max(
    0,
    questions.findIndex((item) => item.id === progress.current)
  );
  const question = questions[index];
  const previous = questions[index - 1];
  const next = questions[index + 1];
  const answer = question && progress.answers[question.id]?.answer;
  const go = (id: string) => {
    setOpen(null);
    sheet.go(id);
  };

  // Otra pregunta empieza desde arriba, y el lector de pantalla se entera.
  const sheetOfPaper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    sheetOfPaper.current?.focus({ preventScroll: true });
  }, [question?.id]);

  const closing = Boolean(ending) || timeUp || progress.handedIn;
  useExamKeys(
    !closing,
    (by) => {
      const target = by === 1 ? next : previous;
      if (target) {
        go(target.id);
      }
    },
    (option) => {
      const picked = question && pickOption(question, answer, option);
      if (picked) {
        sheet.answer(picked);
      }
    }
  );
  if (closing || !question) {
    return <Closing sheet={sheet} />;
  }

  const items = mapOf(paper, progress);
  const missing = items.filter((item) => !item.answered && item.id !== question.id);
  const ahead = finishing ? (missing.find((item) => item.number > index + 1) ?? missing[0]) : items[index + 1];
  const flagged = progress.flagged.includes(question.id);
  const position = `Pregunta ${index + 1} de ${questions.length}`;
  const startHandIn = () => {
    setFinishing(true);
    setOpen("handIn");
  };
  return (
    <div className={styles.screen}>
      <SheetHead sheet={sheet} wide={wide} answered={answeredCount(paper, progress.answers)} onMap={() => setOpen("map")} />
      <div className={styles.body}>
        <div className={styles.paper}>
          {wide ? null : <h1 className={styles.name}>Examen de {paper.course.title}</h1>}
          <div ref={sheetOfPaper} tabIndex={-1} role="group" aria-label={position} className={styles.question}>
            <QuestionView key={question.id} question={question} answer={answer} onChange={sheet.answer} kicker={position} />
          </div>
          <div className={styles.tools}>
            <button type="button" className={cx(styles.tool, flagged && styles.toolOn)} aria-pressed={flagged} onClick={() => sheet.flag(question.id)}>
              <Flag aria-hidden />
              Marcar para revisar
            </button>
            {wide ? null : (
              <button type="button" className={styles.tool} onClick={() => setOpen("map")}>
                <LayoutGrid aria-hidden />
                Ver todas las preguntas
              </button>
            )}
          </div>
        </div>
        {wide ? (
          <aside className={styles.side} aria-label="Todas las preguntas">
            <h2>Tus preguntas</h2>
            <QuestionMap items={items} current={question.id} onPick={go} />
            <MapLegend />
            {ahead ? (
              <Button wide onClick={startHandIn}>
                Entregar examen
              </Button>
            ) : null}
            <p className={styles.help}>Con el teclado: las flechas izquierda y derecha cambian de pregunta, y la letra o el número escoge la respuesta.</p>
          </aside>
        ) : null}
      </div>
      <div className={styles.foot} ref={keepClear}>
        <SignalStrip sheet={sheet} />
        <div className={styles.footRow}>
          {previous ? (
            <Button size="lg" icon={ArrowLeft} onClick={() => go(previous.id)}>
              Anterior
            </Button>
          ) : null}
          {ahead ? (
            <Button size="lg" variant="primary" onClick={() => go(ahead.id)} {...(finishing ? {} : { iconEnd: ArrowRight })}>
              {finishing ? `Ir a la pregunta ${ahead.number}` : "Siguiente"}
            </Button>
          ) : (
            <Button size="lg" variant="primary" onClick={startHandIn}>
              Entregar examen
            </Button>
          )}
        </div>
      </div>

      <Dialog
        open={open === "map"}
        onClose={() => setOpen(null)}
        title="Tus preguntas"
        lead="Toca un número para ir a esa pregunta."
        footer={<Button onClick={startHandIn}>Entregar examen</Button>}
      >
        <div className={styles.mapBox}>
          <QuestionMap items={items} current={question.id} onPick={go} />
          <MapLegend />
        </div>
      </Dialog>
      {open === "handIn" ? (
        <HandIn items={items} seconds={paper.hideTimer ? null : seconds} onClose={() => setOpen(null)} onGo={go} onHandIn={sheet.handIn} />
      ) : null}
    </div>
  );
}

/** Jalar hacia abajo no recarga la página. */
function useNoPullToRefresh() {
  useEffect(() => {
    const { style } = document.documentElement;
    style.setProperty("overscroll-behavior-y", "none");
    return () => {
      style.removeProperty("overscroll-behavior-y");
    };
  }, []);
}

/** Los avisos flotantes salen arriba de los botones, midan lo que midan. */
function keepClear(foot: HTMLDivElement) {
  const { style } = document.documentElement;
  const observer = new ResizeObserver(() => style.setProperty("--bottom-bar", `${foot.offsetHeight}px`));
  observer.observe(foot);
  return () => {
    observer.disconnect();
    style.removeProperty("--bottom-bar");
  };
}

function leaveQuestion(delivering: boolean, preview: boolean, timed: boolean) {
  if (delivering) {
    return {
      title: "Tu examen todavía no se entrega",
      body: "Se entrega solo en cuanto vuelva la señal, siempre que la app esté abierta.",
      confirm: "Salir de todos modos",
      cancel: "Quedarme aquí"
    };
  }
  const time = timed ? "Tus respuestas se quedan guardadas, pero el tiempo sigue corriendo." : "Tus respuestas se quedan guardadas.";
  return {
    title: "¿Salir del examen?",
    body: preview ? time : `${time} TSC ve cuántas veces sales.`,
    confirm: "Salir del examen",
    cancel: "Seguir en el examen"
  };
}
