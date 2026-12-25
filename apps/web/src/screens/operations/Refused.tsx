"use client";

/** Lo que no se aceptó no se pierde ni se queda callado: se ve de quién es, por qué y qué hacer. */
import type { SessionDetail } from "@/lib/contract";
import { listText } from "@/lib/format";
import { dropRefusedMarks, retryMarks, usePendingMarks } from "@/lib/roll-call";
import { Button, Callout } from "@/ui";

export function Refused({ session, id }: { session: SessionDetail; id?: string }) {
  const refused = Object.values(usePendingMarks(session.id)).filter((mark) => mark.problem !== undefined);
  if (refused.length === 0) {
    return null;
  }
  const listed = new Set(session.attendances.map((item) => item.person.id));
  // Llegaron de último momento y no entraron a la lista.
  const late = refused.every((mark) => !listed.has(mark.person.id));
  const names = listText(refused.map((mark) => mark.person.name));
  return (
    <div role="alert" id={id}>
      <Callout
        tone="bad"
        title={late ? `No se pudo agregar a ${names}` : `No se guardó la asistencia de ${names}`}
        action={
          <>
            <Button size="sm" onClick={() => dropRefusedMarks(session.id)}>
              {late ? "Quitar de la lista" : "Dejar como estaba"}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => retryMarks(session.id)}>
              Intentar otra vez
            </Button>
          </>
        }
      >
        {[...new Set(refused.map((mark) => mark.problem))].join(" ")}
      </Callout>
    </div>
  );
}
