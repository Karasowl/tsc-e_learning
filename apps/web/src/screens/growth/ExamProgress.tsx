/** Lo que ya sabe y lo que le falta reforzar, tema por tema, y sus calificaciones en el tiempo. */
import { useState } from "react";
import { Check } from "lucide-react";
import type { Growth } from "@/lib/contract";
import { percentText } from "@/lib/format";
import { Link } from "@/lib/router";
import { Button, Card, ScoresChart, Section, Stack, TopicBars } from "@/ui";
import styles from "./growth.module.css";

const WEAK_SHOWN = 4;
const KNOWN_SHOWN = 8;

export function ExamProgress({ growth: { topics, scores, passingPercent } }: { growth: Growth }) {
  // Con una sola calificación no hay nada que comparar.
  const chart = scores.length > 1;
  return topics.length > 0 || chart ? (
    <Section title="Cómo te va en los exámenes">
      <div className={styles.exams}>
        {topics.length > 0 ? <Topics topics={topics} passing={passingPercent} /> : null}
        {chart ? <ScoresChart scores={scores} passing={passingPercent} /> : null}
      </div>
    </Section>
  ) : null;
}

function Topics({ topics, passing }: { topics: Growth["topics"]; passing: number }) {
  const [all, setAll] = useState(false);
  const weak = topics.filter((topic) => topic.percent < passing);
  const known = topics.filter((topic) => topic.percent >= passing);
  const more = weak.length > WEAK_SHOWN || known.length > KNOWN_SHOWN;
  const minimum = percentText(passing);
  return (
    <Card>
      <Stack gap={6}>
        {known.length > 0 ? (
          <Section level={3} title="Lo que dominas" count={known.length} lead={weak.length === 0 && known.length > 1 ? `En todos aciertas ${minimum} o más.` : null}>
            <ul className={styles.known}>
              {(all ? known : known.slice(0, KNOWN_SHOWN)).map(({ topic }) => (
                <li key={topic}>
                  <Check aria-hidden />
                  {topic}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {weak.length > 0 ? (
          <Section
            level={3}
            title="Lo que te falta reforzar"
            count={weak.length}
            lead={
              <>
                {weak.length === 1 ? `En este tema aciertas menos del ${minimum}. Repásalo` : `En estos temas aciertas menos del ${minimum}. Repásalos`} en{" "}
                <Link href="/cursos" className={styles.textLink}>
                  tus cursos
                </Link>
                .
              </>
            }
          >
            <TopicBars topics={weak} passing={passing} max={all ? weak.length : WEAK_SHOWN} />
          </Section>
        ) : null}
        {more ? (
          <Button wide onClick={() => setAll(!all)}>
            {all ? "Ver menos" : `Ver los ${topics.length} temas`}
          </Button>
        ) : null}
      </Stack>
    </Card>
  );
}
