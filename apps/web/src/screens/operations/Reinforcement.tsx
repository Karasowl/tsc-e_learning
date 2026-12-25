"use client";

/** Hoja de trabajo para reforzar a una persona: qué falló, qué era lo correcto y liberar su examen. */
import { useState } from "react";
import { UnlockKeyhole } from "lucide-react";
import type { ReinforcementDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateLong, percentText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { useMe } from "@/lib/session";
import { Button, Callout, Loaded, METHOD_LABEL, Page, PageHeader, ReinforcementPill, Soft, Stack } from "@/ui";
import { AppointmentDialog } from "./AppointmentDialog";
import styles from "./operations.module.css";
import { reinforcementPath, type Changes } from "./reinforcement-change";
import { ReinforcementSide } from "./ReinforcementSide";
import { ReinforcementWork } from "./ReinforcementWork";
import { ReleaseDialog } from "./ReleaseDialog";

export default function Reinforcement() {
  const { id } = useParams<"id">();
  const detail = useApi<ReinforcementDetail>(reinforcementPath(id));
  const item = detail.data;
  useTitle(item ? `Refuerzo de ${item.person.name}` : "Refuerzo");
  return (
    <Page>
      <PageHeader
        title={item?.person.name ?? "Refuerzo"}
        back={{ href: "/gestion/refuerzos", label: "Refuerzos" }}
        lead={item ? [item.course.title, item.service?.name].filter(Boolean).join(" · ") : null}
        badge={item ? <ReinforcementPill of={item.status} /> : null}
      />
      <Loaded of={detail}>{(data) => <Sheet item={data} onDone={detail.set} onGone={() => void detail.reload()} />}</Loaded>
    </Page>
  );
}

function Sheet({ item, onDone, onGone }: Changes & { item: ReinforcementDetail }) {
  const me = useMe();
  const wide = useMedia("(min-width: 1024px)");
  const [open, setOpen] = useState<"release" | "appointment" | null>(null);
  const pending = item.status === "PENDING";
  const own = item.person.id === me.id;
  const close = () => setOpen(null);
  const changes: Changes = {
    onDone: (next) => {
      close();
      onDone(next);
    },
    onGone: () => {
      close();
      onGone();
    }
  };
  const release =
    pending && !own ? (
      <Button variant="primary" size="lg" wide icon={UnlockKeyhole} onClick={() => setOpen("release")}>
        Liberar examen
      </Button>
    ) : null;
  return (
    <Stack gap={6}>
      <Outcome item={item} />
      {pending && own ? (
        <Callout title="Este examen es tuyo" action={item.attemptId ? <Button href={`/resultado/${item.attemptId}`}>Ver mi resultado</Button> : null}>
          Nadie libera el suyo. Escoge a otra persona del equipo para que te refuerce y te lo abra.
        </Callout>
      ) : null}
      <div className={styles.sheet}>
        <div className={styles.side}>
          <Stack gap={4}>
            <ReinforcementSide item={item} own={own} onAppointment={() => setOpen("appointment")} changes={changes} />
            {wide && release ? (
              <Stack gap={2}>
                {release}
                <Soft small>Cuando ya lo hayan repasado juntos, ábrele otro intento.</Soft>
              </Stack>
            ) : null}
          </Stack>
        </div>
        <ReinforcementWork item={item} own={own} />
      </div>
      {!wide && release ? (
        <div className={styles.dock} data-pinned>
          {release}
        </div>
      ) : null}
      {open === "release" ? <ReleaseDialog of={item} onClose={close} {...changes} /> : null}
      {open === "appointment" ? <AppointmentDialog of={item} onClose={close} {...changes} /> : null}
    </Stack>
  );
}

/** En qué quedó: quién lo liberó, cuándo, cómo, y cómo le fue después. */
function Outcome({ item }: { item: ReinforcementDetail }) {
  const { status, method, notes, resolvedAt, resolvedByName, history } = item;
  if (status === "PENDING") {
    return null;
  }
  if (status === "CANCELLED") {
    return <Callout title="Ya no hace falta reforzarlo">Su asignación de este curso cambió después de que reprobó.</Callout>;
  }
  // El historial viene del último al primero: el que sigue a la liberación es el último de los nuevos.
  const next = resolvedAt === null ? undefined : history.filter((attempt) => attempt.startedAt > resolvedAt).at(-1);
  return (
    <Callout tone="ok" title={`Lo liberó ${resolvedByName ?? "el equipo"}${resolvedAt ? ` el ${dateLong(resolvedAt)}` : ""}`}>
      <Stack gap={1}>
        <span>
          Se reforzó{method ? ` ${METHOD_LABEL[method].toLowerCase()}` : ""}. {notes}
        </span>
        <span>
          {next === undefined
            ? "Ya puede presentar su examen otra vez."
            : next.scorePercent === null
              ? "Ya lo está presentando otra vez."
              : `Lo volvió a presentar y ${next.status === "PASSED" ? "aprobó" : "reprobó"} con ${percentText(next.scorePercent)}.`}
        </span>
      </Stack>
    </Callout>
  );
}
