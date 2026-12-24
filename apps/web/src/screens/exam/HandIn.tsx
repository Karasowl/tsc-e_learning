"use client";

/** Lo último antes de entregar: cuántas faltan y cuáles son, para ir directo a contestarlas. */
import { useEffect, useRef } from "react";
import { plural } from "@/lib/format";
import { Button, Dialog, Stack } from "@/ui";
import { timeLeftText } from "./clock";
import { QuestionMap, type MapItem } from "./QuestionMap";

/** El segundo toque de un doble toque cae sobre los botones de esta ventana, que apenas salió. */
const DOUBLE_TAP_MS = 500;

export function HandIn({
  items,
  seconds,
  onClose,
  onGo,
  onHandIn
}: {
  items: MapItem[];
  /** Cuánto queda. Null: sin límite, o el examen no enseña el reloj. */
  seconds: number | null;
  onClose: () => void;
  onGo: (id: string) => void;
  onHandIn: () => void;
}) {
  const missing = items.filter((item) => !item.answered);
  const review = items.filter((item) => item.flagged && item.answered);
  const [first] = missing;
  const openedAt = useRef(Infinity);
  useEffect(() => {
    openedAt.current = performance.now();
  }, []);
  const onPurpose = (work: () => void) => () => {
    if (performance.now() - openedAt.current > DOUBLE_TAP_MS) {
      work();
    }
  };
  const time = seconds === null ? "" : ` ${timeLeftText(seconds)}`;
  return (
    <Dialog
      open
      onClose={onClose}
      title={first ? `Te ${missing.length === 1 ? "falta" : "faltan"} ${plural(missing.length, "pregunta", "preguntas")} por contestar` : "¿Entregar tu examen?"}
      lead={first ? `Lo que quede sin contestar cuenta como error.${time}` : `Contestaste todas las preguntas.${time}`}
      footer={
        first ? (
          <>
            <Button onClick={onPurpose(onHandIn)}>Entregar así</Button>
            <Button variant="primary" onClick={onPurpose(() => onGo(first.id))}>
              {missing.length === 1 ? "Contestar la que falta" : "Contestar las que faltan"}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Seguir revisando</Button>
            <Button variant="primary" onClick={onPurpose(onHandIn)}>
              Entregar examen
            </Button>
          </>
        )
      }
    >
      <Stack gap={5}>
        {first ? (
          <Stack gap={2}>
            <p>Toca una para ir a ella.</p>
            <QuestionMap items={missing} onPick={onGo} />
          </Stack>
        ) : (
          <p>Después de entregar ya no se pueden cambiar las respuestas.</p>
        )}
        {review.length > 0 ? (
          <Stack gap={2}>
            <p>{review.length === 1 ? "Marcaste esta para revisar:" : "Marcaste estas para revisar:"}</p>
            <QuestionMap items={review} onPick={onGo} />
          </Stack>
        ) : null}
      </Stack>
    </Dialog>
  );
}
