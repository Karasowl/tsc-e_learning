"use client";

/** Los datos de una capacitación en sitio, su lista para firmar en papel, y cambiarla o cancelarla. */
import { Ban, PencilLine, Printer, Video } from "lucide-react";
import { api } from "@/lib/api";
import type { SessionDetail } from "@/lib/contract";
import { fill, refresh, useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { sessionPath } from "@/lib/roll-call";
import { DownloadButton } from "@/parts/files";
import { placeText } from "@/parts/rows";
import { Button, Card, confirmAction, Facts, Soft, Stack } from "@/ui";
import styles from "./operations.module.css";
import { dayName, hoursText } from "./words";

export function SessionFacts({ session, people }: { session: SessionDetail; people: number }) {
  const { id, status, course, service, instructor, startsAt, meetingUrl, capacity, topics, notes, canManage } = session;
  const scheduled = status === "SCHEDULED";
  return (
    <Card>
      <Stack gap={4}>
        <Facts
          items={[
            [
              "Cuándo",
              <>
                {dayName(startsAt)}
                <br />
                {hoursText(session)}
              </>
            ],
            ["Dónde", placeText(session)],
            ["Servicio", service && (service.clientName && service.clientName !== service.name ? `${service.name}, ${service.clientName}` : service.name)],
            ["Curso", course?.title],
            ["La da", instructor?.name ?? <Soft>Falta escoger</Soft>],
            ["Cupo", capacity === null ? null : `${people} de ${capacity} lugares`],
            [
              "Temas",
              topics.length > 0 ? (
                <ul className={styles.topics}>
                  {topics.map((topic) => (
                    <li key={topic}>{topic}</li>
                  ))}
                </ul>
              ) : null
            ],
            ["Notas", notes ? <span className={styles.written}>{notes}</span> : null]
          ]}
        />
        <Stack gap={2}>
          {meetingUrl && scheduled ? (
            <Button wide icon={Video} href={meetingUrl} target="_blank">
              Entrar en línea
            </Button>
          ) : null}
          {status === "CANCELLED" ? null : (
            <DownloadButton wide icon={Printer} path={`${sessionPath(id)}/sheet.pdf`}>
              {status === "DONE" ? "Lista de asistencia en PDF" : "Lista para firmar en PDF"}
            </DownloadButton>
          )}
          {canManage && scheduled ? (
            <>
              <Button wide icon={PencilLine} href={`/gestion/sesiones/nueva?sesion=${id}`}>
                Cambiar datos o invitados
              </Button>
              <CancelButton session={session} />
            </>
          ) : null}
        </Stack>
      </Stack>
    </Card>
  );
}

function CancelButton({ session }: { session: SessionDetail }) {
  const { id, title, startsAt, people } = session;
  const cancel = useAction(() => api.post<SessionDetail>(`${sessionPath(id)}/cancel`), {
    ok: "Capacitación cancelada.",
    onDone: (saved) => {
      fill(sessionPath(id), saved);
      refresh("/sessions?", "/services", "/dashboard", "/me/");
    }
  });
  const ask = async () => {
    const told = Date.parse(startsAt) > Date.now() && people > 0;
    const sure = await confirmAction({
      title: `¿Cancelar ${title}?`,
      body: `${told ? `Avisamos a ${plural(people, "invitado", "invitados")} que ya no va.` : "Ya no le cuenta a nadie."} No se puede volver a abrir. Si hace falta, programas otra.`,
      confirm: "Sí, cancelarla",
      cancel: "Dejarla como está",
      danger: true
    });
    if (sure && !(await cancel.run())) {
      // Alguien más la cerró o la canceló antes.
      refresh(sessionPath(id));
    }
  };
  return (
    <Button wide variant="danger" icon={Ban} busy={cancel.busy} onClick={() => void ask()}>
      Cancelar capacitación
    </Button>
  );
}
