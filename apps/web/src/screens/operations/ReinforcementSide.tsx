"use client";

/** Con quién hablar, quién lo atiende y para cuándo quedó. */
import { CalendarClock, Hand, MessageCircle, Phone } from "lucide-react";
import type { ReinforcementDetail } from "@/lib/contract";
import { daysUntil, firstName, phoneText } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Avatar, Button, Card, cx, IconTile, List, ListItem, Row, Soft, Stack, Strong } from "@/ui";
import styles from "./operations.module.css";
import { change, useReinforcementChange, type Changes } from "./reinforcement-change";
import { dayAndTime } from "./words";

export function ReinforcementSide({
  item,
  own,
  onAppointment,
  changes
}: {
  item: ReinforcementDetail;
  own: boolean;
  onAppointment: () => void;
  changes: Changes;
}) {
  const pending = item.status === "PENDING";
  if (own && !pending) {
    return null;
  }
  return (
    <Card flush>
      <div className={styles.contact}>
        {own ? null : <Contact item={item} />}
        {pending ? <Owner item={item} own={own} onAppointment={onAppointment} changes={changes} /> : null}
      </div>
    </Card>
  );
}

function Contact({ item }: { item: ReinforcementDetail }) {
  const me = useMe();
  const { person, whatsappUrl } = item;
  const { phone } = person;
  const about = [person.employeeCode, person.jobTitle].filter(Boolean).join(" · ");
  return (
    <div>
      <List label="Expediente">
        <ListItem
          start={<Avatar person={person} size={44} />}
          title={can(me, "PEOPLE_VIEW") ? "Ver su expediente" : about || person.name}
          detail={can(me, "PEOPLE_VIEW") ? about : null}
          href={can(me, "PEOPLE_VIEW") ? `/gestion/personas/${person.id}` : null}
        />
      </List>
      <div className={styles.talk}>
        {phone ? (
          <>
            <Button wide icon={Phone} href={`tel:${phone}`}>
              Llamar
            </Button>
            {whatsappUrl ? (
              <Button wide variant="whatsapp" icon={MessageCircle} href={whatsappUrl} target="_blank">
                WhatsApp
              </Button>
            ) : null}
            <Soft small>Su celular es {phoneText(phone)}. El mensaje de WhatsApp ya va escrito.</Soft>
          </>
        ) : (
          <Soft small>
            No tiene celular registrado. {can(me, "PEOPLE_MANAGE") ? "Agrégalo en su expediente" : "Pide a administración que lo agregue"} para llamarle o
            escribirle desde aquí.
          </Soft>
        )}
      </div>
    </div>
  );
}

function Owner({ item, own, onAppointment, changes }: { item: ReinforcementDetail; own: boolean; onAppointment: () => void; changes: Changes }) {
  const me = useMe();
  const { assignee, scheduledFor } = item;
  const mine = assignee?.id === me.id;
  const take = useReinforcementChange(() => change(item.id, { assigneeId: me.id }), {
    ...changes,
    ok: () => `Listo, tú atiendes a ${firstName(item.person.name)}.`
  });
  const canTake = !own && !mine && item.assignees.some((person) => person.id === me.id);
  const late = scheduledFor !== null && daysUntil(scheduledFor) < 0;
  return (
    <div className={styles.owner}>
      <Row gap={3} tight>
        <IconTile icon={CalendarClock} tone={late ? "bad" : scheduledFor ? "info" : "neutral"} />
        <Stack gap={0}>
          <Strong>{mine ? "Lo atiendes tú" : assignee ? `${own ? "Te" : "Lo"} atiende ${assignee.name}` : own ? "Nadie te atiende todavía" : "Nadie lo atiende todavía"}</Strong>
          {scheduledFor ? (
            <span className={cx(late && styles.late)}>
              {late ? "La cita era: " : "Cita: "}
              {dayAndTime(scheduledFor).toLowerCase()}
            </span>
          ) : (
            <Soft>Sin cita</Soft>
          )}
        </Stack>
      </Row>
      <Row gap={2}>
        {canTake ? (
          <Button size="sm" icon={Hand} busy={take.busy} onClick={() => void take.run()}>
            Yo lo atiendo
          </Button>
        ) : null}
        <Button size="sm" onClick={onAppointment}>
          {scheduledFor ? "Cambiar cita" : assignee ? "Poner cita" : "Escoger quién y cuándo"}
        </Button>
      </Row>
    </div>
  );
}
