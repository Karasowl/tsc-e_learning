"use client";

/** Los correos que salen solos y a quién de TSC le llega copia de cada uno. */
import { useState } from "react";
import type { EmailRule } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { listText } from "@/lib/format";
import { Bones, Card, List, ListItem, Loaded, Pill, Section, Soft } from "@/ui";
import { EMAILS, type Email } from "./email-words";
import { EmailRuleDialog } from "./EmailRuleDialog";
import styles from "./announcements.module.css";

export function EmailRules() {
  const rules = useApi<EmailRule[]>("/email-rules");
  const [editing, setEditing] = useState<{ email: Email; rule: EmailRule | null } | null>(null);
  return (
    <Section title="Copias para TSC" lead="Estos correos le llegan solos a cada persona. Toca uno para escoger a quién de TSC le llega copia.">
      <Loaded of={rules} loading={<Bones rows={8} height={64} />}>
        {(items) => (
          <Card flush>
            <List label="Correos que salen solos">
              {EMAILS.flatMap((email) => {
                const own = items.filter((rule) => rule.event === email.event);
                return (own.length > 0 ? own : [null]).map((rule) => (
                  <ListItem key={rule?.id ?? email.event} title={email.label} detail={email.when} status={<Copy of={rule} />} onClick={() => setEditing({ email, rule })} />
                ));
              })}
            </List>
          </Card>
        )}
      </Loaded>
      {editing ? <EmailRuleDialog {...editing} onClose={() => setEditing(null)} /> : null}
    </Section>
  );
}

function Copy({ of: rule }: { of: EmailRule | null }) {
  if (!rule) {
    return <Soft small>Sin copia</Soft>;
  }
  return rule.enabled ? <span className={styles.copy}>Copia a {listText(rule.recipients, 2)}</span> : <Pill>Copia apagada</Pill>;
}
