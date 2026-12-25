"use client";

/** Expediente, exámenes: cómo sale, en qué temas flojea y cada intento. */
import { useState } from "react";
import { ClipboardCheck, Hammer } from "lucide-react";
import type { AttemptRow, PersonFile } from "@/lib/contract";
import { firstName } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { AttemptItem, ReinforcementItem } from "@/parts/rows";
import { Button, Card, Empty, List, ScoresChart, Section, Stack, TopicBars } from "@/ui";
import styles from "./person.module.css";

const FIRST = 6;

/** Cada examen tiene su mínimo. En la gráfica va el que más se repite. */
function usualPassing(attempts: AttemptRow[]): number {
  const times = new Map<number, number>();
  for (const { passingPercent } of attempts) {
    times.set(passingPercent, (times.get(passingPercent) ?? 0) + 1);
  }
  return [...times].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 80;
}

export function PersonExams({ file: { person, attempts, topics, reinforcements } }: { file: PersonFile }) {
  const me = useMe();
  const [all, setAll] = useState(false);
  if (attempts.length === 0) {
    return (
      <Empty icon={ClipboardCheck} title={`${firstName(person.name)} todavía no presenta exámenes`}>
        Aquí vas a ver sus calificaciones, los temas en los que flojea y cada intento.
      </Empty>
    );
  }
  const attended = reinforcements.filter((row) => row.status !== "PENDING");
  const passing = usualPassing(attempts);
  const scores = attempts
    .flatMap(({ scorePercent, status, courseTitle, submittedAt, startedAt }) =>
      scorePercent === null || status === "VOIDED" ? [] : [{ courseTitle, scorePercent, date: submittedAt ?? startedAt, passed: status === "PASSED" }]
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <Stack gap={6}>
      {scores.length > 0 || topics.length > 0 ? (
        <Section title="Cómo le ha ido">
          <div className={styles.exams}>
            {topics.length > 0 ? (
              <Card>
                <Section level={3} title="Por tema, del más flojo al mejor">
                  <TopicBars topics={topics} passing={passing} max={6} />
                </Section>
              </Card>
            ) : null}
            {scores.length > 0 ? <ScoresChart title="Sus calificaciones" passing={passing} scores={scores} /> : null}
          </div>
        </Section>
      ) : null}
      <Section title="Intentos" count={attempts.length}>
        <Card flush>
          <List label={`Exámenes de ${person.name}`}>
            {(all ? attempts : attempts.slice(0, FIRST)).map((attempt) => (
              <AttemptItem key={attempt.id} attempt={attempt} />
            ))}
          </List>
        </Card>
        {attempts.length > FIRST && !all ? <Button onClick={() => setAll(true)}>Ver los {attempts.length} intentos</Button> : null}
      </Section>
      {attended.length > 0 && can(me, "TRAINING_RELEASE") ? (
        <Section title="Refuerzos que ya se atendieron" icon={Hammer} count={attended.length}>
          <Card flush>
            <List>
              {attended.map((row) => (
                <ReinforcementItem key={row.id} row={row} hidePerson />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
    </Stack>
  );
}
