/** Su historia, por día y de lo más nuevo a lo más viejo. Cada cosa se abre. */
import { useState } from "react";
import { Award, BookOpen, CircleCheck, ClipboardList, MapPin, Medal, Shield, type LucideIcon } from "lucide-react";
import type { Growth } from "@/lib/contract";
import { dayKey } from "@/lib/format";
import { Button, Card, IconTile, List, ListItem, Section, type TileTone } from "@/ui";
import { dayName } from "../operations/words";
import styles from "./growth.module.css";

type Moment = Growth["timeline"][number];

const LOOK: Record<Moment["kind"], [LucideIcon, TileTone]> = {
  LESSON: [BookOpen, "neutral"],
  EXAM_PASSED: [CircleCheck, "ok"],
  EXAM_FAILED: [ClipboardList, "neutral"],
  CERTIFICATE: [Award, "red"],
  SESSION: [MapPin, "info"],
  BADGE: [Medal, "red"],
  SERVICE: [Shield, "neutral"]
};

const FIRST = 6;

function byDay(moments: Moment[]): Array<[string, Moment[]]> {
  const days = new Map<string, Moment[]>();
  for (const moment of moments) {
    const day = dayKey(moment.date);
    days.set(day, [...(days.get(day) ?? []), moment]);
  }
  return [...days];
}

export function Story({ moments }: { moments: Moment[] }) {
  const [all, setAll] = useState(false);
  return (
    <Section title="Tu historia">
      <div className={styles.days}>
        {byDay(all ? moments : moments.slice(0, FIRST)).map(([day, items]) => {
          const name = dayName(items[0]!.date);
          return (
            <section key={day}>
              <h3>{name}</h3>
              <Card flush>
                <List label={name}>
                  {items.map((moment, index) => (
                    <ListItem
                      key={index}
                      start={<IconTile icon={LOOK[moment.kind][0]} tone={LOOK[moment.kind][1]} />}
                      title={moment.title}
                      detail={moment.detail}
                      href={moment.href}
                    />
                  ))}
                </List>
              </Card>
            </section>
          );
        })}
      </div>
      {moments.length > FIRST && !all ? <Button onClick={() => setAll(true)}>Ver toda tu historia</Button> : null}
    </Section>
  );
}
