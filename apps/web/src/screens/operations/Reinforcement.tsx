"use client";

/** Hoja de trabajo para reforzar a una persona: qué falló, qué era lo correcto y liberar su examen. */
import { useState } from "react";
import { BookOpen, CalendarClock, CircleCheck, Hand, History, Info, MessageCircle, Phone, UnlockKeyhole, UserRound } from "lucide-react";
import type { ReinforcementDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateLong, dateShort, daysUntil, firstName, percentText, phoneText, plural } from "@/lib/format";
import { useParams, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { QuestionResult } from "@/parts/question";
import { AttemptItem } from "@/parts/rows";
import {
  Button,
  Callout,
  Card,
  cx,
  IconTile,
  List,
  ListItem,
  Loaded,
  METHOD_LABEL,
  Page,
  PageHeader,
  PersonLine,
  ReinforcementPill,
  Row,
  Section,
  Soft,
  Stack,
  Strong,
  TopicBars
} from "@/ui";
import { AppointmentDialog } from "./AppointmentDialog";
import styles from "./operations.module.css";
import { change, reinforcementPath, useReinforcementChange, type Changes } from "./reinforcement-change";
import { ReleaseDialog } from "./ReleaseDialog";
import { dayAndTime } from "./words";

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
  return (
    <Stack gap={6}>
      <Outcome item={item} />
      {pending && own ? <Callout title="Este examen es tuyo">Nadie libera el suyo. Pídele a otra persona del equipo que te refuerce y te lo abra.</Callout> : null}
      <div className={styles.sheet}>
        <div className={styles.side}>
          <Stack gap={4}>
            {own ? null : <Contact item={item} />}
            {pending ? <Owner item={item} onChange={() => setOpen("appointment")} changes={changes} /> : null}
          </Stack>
        </div>
        <div className={styles.main}>
          <Work item={item} />
        </div>
      </div>
      {pending && !own ? (
        <div className={styles.dock}>
          <span>Cuando ya lo repasen juntos, ábrele otro intento.</span>
          <Button variant="primary" size="lg" icon={UnlockKeyhole} onClick={() => setOpen("release")}>
            Liberar examen
          </Button>
        </div>
      ) : null}
      {open === "release" ? <ReleaseDialog of={item} onClose={close} {...changes} /> : null}
      {open === "appointment" ? <AppointmentDialog of={item} onClose={close} {...changes} /> : null}
    </Stack>
  );
}

/** Quién lo liberó, cuándo y cómo. */
function Outcome({ item }: { item: ReinforcementDetail }) {
  if (item.status === "PENDING") {
    return null;
  }
  if (item.status === "CANCELLED") {
    return <Callout title="Ya no hace falta reforzarlo">Cambió su asignación del curso después de este examen.</Callout>;
  }
  const how = item.method ? ` ${METHOD_LABEL[item.method].toLowerCase()}` : "";
  return (
    <Callout tone="ok" title={`Lo liberó ${item.resolvedByName ?? "el equipo"}${item.resolvedAt ? ` el ${dateLong(item.resolvedAt)}` : ""}`}>
      {item.notes ? `Se reforzó${how}. ${item.notes}` : `Se reforzó${how}. Ya puede presentar su examen otra vez.`}
    </Callout>
  );
}

/** Con quién hay que hablar, y dos toques para hacerlo. */
function Contact({ item }: { item: ReinforcementDetail }) {
  const me = useMe();
  const { person, whatsappUrl } = item;
  const file = can(me, "PEOPLE_VIEW") ? `/gestion/personas/${person.id}` : undefined;
  return (
    <Card>
      <Stack gap={3}>
        <PersonLine person={person} detail={[person.employeeCode, phoneText(person.phone) || person.jobTitle].filter(Boolean).join(" · ")} size={48} />
        {person.phone ? (
          <div className={styles.pair}>
            <Button wide icon={Phone} href={`tel:${person.phone}`}>
              Llamar
            </Button>
            {whatsappUrl ? (
              <Button wide variant="whatsapp" icon={MessageCircle} href={whatsappUrl} target="_blank">
                WhatsApp
              </Button>
            ) : null}
          </div>
        ) : (
          <Soft>No tiene celular registrado.{file ? " Agrégalo en su expediente para llamarle o escribirle desde aquí." : ""}</Soft>
        )}
        {file ? (
          <Button size="sm" variant="quiet" icon={UserRound} href={file}>
            Ver su expediente
          </Button>
        ) : null}
      </Stack>
    </Card>
  );
}

/** Quién lo tiene y para cuándo quedó. */
function Owner({ item, onChange, changes }: { item: ReinforcementDetail; onChange: () => void; changes: Changes }) {
  const me = useMe();
  const { assignee, scheduledFor } = item;
  const take = useReinforcementChange(() => change(item.id, { assigneeId: me.id }), { ...changes, ok: () => `Listo, tú atiendes a ${firstName(item.person.name)}.` });
  const canTake = item.person.id !== me.id && assignee?.id !== me.id && item.assignees.some((person) => person.id === me.id);
  const late = scheduledFor !== null && daysUntil(scheduledFor) < 0;
  return (
    <Card>
      <Stack gap={3}>
        <Row gap={3} tight top>
          <IconTile icon={CalendarClock} tone={late ? "bad" : scheduledFor ? "info" : "neutral"} />
          <Stack gap={0}>
            <Strong>{assignee ? (assignee.id === me.id ? "Lo atiendes tú" : `Lo atiende ${assignee.name}`) : "Nadie lo atiende todavía"}</Strong>
            <span className={cx(late && styles.late)}>
              {scheduledFor ? `${late ? "La cita era" : "Cita:"} ${dayAndTime(scheduledFor).toLowerCase()}` : <Soft>Sin cita</Soft>}
            </span>
          </Stack>
        </Row>
        <Row gap={2}>
          {canTake ? (
            <Button size="sm" icon={Hand} busy={take.busy} onClick={() => void take.run()}>
              Yo lo atiendo
            </Button>
          ) : null}
          <Button size="sm" onClick={onChange}>
            {scheduledFor || !assignee ? "Cambiar" : "Poner cita"}
          </Button>
        </Row>
      </Stack>
    </Card>
  );
}

function Work({ item }: { item: ReinforcementDetail }) {
  const { topics, wrongQuestions, lessons, history, previous, scorePercent, passingPercent } = item;
  return (
    <Stack gap={8}>
      <Section
        title="Qué temas falló"
        lead={
          scorePercent === null
            ? `El mínimo para acreditar es ${percentText(passingPercent)}.`
            : `Sacó ${percentText(scorePercent)} y el mínimo es ${percentText(passingPercent)}. Reprobó el ${dateShort(item.createdAt)}${item.attempts > 1 ? `, en su intento ${item.attempts}` : ""}.`
        }
      >
        {topics.length > 0 ? (
          <Card>
            <TopicBars topics={topics} passing={passingPercent} />
          </Card>
        ) : null}
      </Section>
      {wrongQuestions.length > 0 ? (
        <Section title="Lo que contestó mal" count={wrongQuestions.length} lead="Repásenlo una por una: qué contestó, qué era lo correcto y por qué.">
          <Card flush>
            <div className={styles.lines}>
              {wrongQuestions.map((question, index) => (
                <QuestionResult key={index} number={index + 1} question={{ ...question, correct: false }} />
              ))}
            </div>
          </Card>
        </Section>
      ) : null}
      {lessons.length > 0 ? (
        <Section title="Clases que conviene repasar" count={lessons.length}>
          <Card flush>
            <List label="Clases que conviene repasar">
              {lessons.map((lesson) => (
                <ListItem key={lesson.id} start={<IconTile icon={BookOpen} tone="red" />} title={lesson.title} href={`/cursos/${item.course.id}/clase/${lesson.id}`} />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
      {history.length > 0 ? (
        <Section title="Sus intentos" count={history.length}>
          <Card flush>
            <List label="Sus intentos">
              {history.map((attempt) => (
                <AttemptItem key={attempt.id} attempt={attempt} />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
      {previous.length > 0 ? (
        <Section title="Refuerzos anteriores" count={previous.length} lead={`Ya se le había reforzado ${plural(previous.length, "vez", "veces")} en este curso.`}>
          <Card flush>
            <List label="Refuerzos anteriores">
              {previous.map((past) => (
                <ListItem
                  key={past.id}
                  start={<IconTile icon={past.resolvedAt ? CircleCheck : Info} tone="neutral" />}
                  title={[past.resolvedByName, past.method && METHOD_LABEL[past.method].toLowerCase()].filter(Boolean).join(", ") || "Refuerzo"}
                  detail={[past.resolvedAt && dateShort(past.resolvedAt), past.notes].filter(Boolean).join(" · ")}
                  href={`/gestion/refuerzos/${past.id}`}
                />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
    </Stack>
  );
}
