"use client";

/** Lo que hay que saber antes de enseñarla: que ya no vale y por qué, que está por vencer o que hay una más nueva. */
import type { ReactNode } from "react";
import { Ban, CalendarClock, CalendarX, History, RotateCcw } from "lucide-react";
import type { CertificateCard } from "@/lib/contract";
import { dateLong, firstName } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Callout } from "@/ui";
import { SupportButton, supportName, usePublicInfo } from "../account/Support";
import { sentence } from "../learn/words";
import { RenewButton, useRenewable } from "./RenewButton";

type Props = {
  certificate: CertificateCard;
  mine: boolean;
  /** La que cuenta hoy de ese curso. Solo se sabe de las propias. */
  newest: CertificateCard | undefined;
};

export function CertificateStatus({ certificate, mine, newest }: Props) {
  const { id, status, current, course, daysLeft, validUntil, personName } = certificate;
  const renewable = useRenewable(mine && current && status === "ISSUED" ? course.id : null);
  const until = validUntil ? dateLong(validUntil) : null;
  const newer = newest && newest.id !== id && newest.status === "ISSUED" ? <Button href={`/constancias/${newest.id}`}>Ver la más nueva</Button> : null;

  if (status === "REVOKED") {
    return <Revoked certificate={certificate} mine={mine} newer={newer} />;
  }
  if (!current) {
    return (
      <Callout icon={History} title={mine ? "Tienes una más nueva de este curso" : `${firstName(personName)} tiene una más nueva de este curso`} action={newer}>
        Esta se queda en {mine ? "tu" : "su"} historial.
      </Callout>
    );
  }
  if (daysLeft !== null && daysLeft < 0) {
    return (
      <Callout tone="bad" icon={CalendarX} title={`Esta constancia venció${until ? ` el ${until}` : ""}`} action={renewable ? <RenewButton course={renewable} primary /> : null}>
        {mine ? "Vuelve a tomar el curso para estar al día." : `${firstName(personName)} tiene que volver a tomar el curso.`}
      </Callout>
    );
  }
  if (renewable && renewable.next.kind !== "RENEW") {
    return (
      <Callout icon={RotateCcw} title="Ya estás renovando este curso" action={<RenewButton course={renewable} />}>
        Mientras terminas, esta constancia sigue valiendo{until ? ` hasta el ${until}` : ""}.
      </Callout>
    );
  }
  return renewable && until ? (
    <Callout tone="warn" icon={CalendarClock} title={`Vence el ${until}`} action={<RenewButton course={renewable} />}>
      Renuévala con tiempo. Mientras tanto sigue valiendo.
    </Callout>
  ) : null;
}

/** Revocar anula el papel, no lo que aprendió: sigue acreditado y puede tener otra con un folio nuevo. */
function Revoked({ certificate, mine, newer }: { certificate: CertificateCard; mine: boolean; newer: ReactNode }) {
  const me = useMe();
  const { data: info } = usePublicInfo();
  const { revokeReason, current, course, folio, personName } = certificate;
  const why = revokeReason ? `Motivo: ${sentence(revokeReason)}` : "TSC la canceló.";
  if (!mine) {
    return (
      <Callout
        tone="bad"
        icon={Ban}
        title="Esta constancia ya no vale"
        action={current && can(me, "CERTIFICATES_ISSUE") ? <Button href="/gestion/constancias?vista=pendientes">Emitir otra</Button> : null}
      >
        {why} {current ? `${firstName(personName)} sigue con el curso acreditado.` : "Después se le emitió otra."}
      </Callout>
    );
  }
  return (
    <Callout
      tone="bad"
      icon={Ban}
      title="Esta constancia ya no vale"
      action={
        newer ??
        (current ? (
          <SupportButton support={info?.support} label="Pedirla por WhatsApp" message={`Hola, soy ${me.name}. Se revocó mi constancia de ${course.title}, folio ${folio}, y necesito otra.`} />
        ) : null)
      }
    >
      {why} {newer ? "Ya tienes otra con un folio nuevo." : `Sigues con el curso acreditado. Para tener otra, pídesela a ${supportName(info?.support)}.`}
    </Callout>
  );
}
