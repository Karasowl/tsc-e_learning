"use client";

/** A quién de TSC le llega copia de un correo. Sin nadie, no se manda copia. */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { EmailRule, EmailRuleInput, Ok } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Button, confirmAction, Dialog, Menu, Problem, Stack, Strong, Switch, TagsField } from "@/ui";
import type { Email } from "./email-words";
import styles from "./announcements.module.css";

/** Lo mismo que pide la API: algo, arroba y un dominio con punto. */
const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const checkAddress = (text: string) => (ADDRESS.test(text) ? null : `"${text}" no es un correo completo. Se escribe como nombre@empresa.com.`);

export function EmailRuleDialog({ email, rule, onClose }: { email: Email; rule: EmailRule | null; onClose: () => void }) {
  const form = useForm({ recipients: rule?.recipients ?? [], enabled: rule?.enabled ?? true });
  const { recipients, enabled } = form.values;
  /** Quedó un correo escrito sin agregar: guardar así lo perdería sin decirlo. */
  const [pending, setPending] = useState(false);
  const [tried, setTried] = useState(false);
  const onDone = () => {
    refresh("/email-rules");
    onClose();
  };
  const save = useAction(
    () => {
      const input: EmailRuleInput = { event: email.event, recipients, enabled };
      return rule ? api.put<EmailRule>(`/email-rules/${rule.id}`, input) : api.post<EmailRule>("/email-rules", input);
    },
    { ok: ({ enabled: on }) => (on ? "Listo. La copia sale desde el siguiente correo." : "La copia quedó apagada."), inline: true, onDone }
  );
  const remove = useAction((id: string) => api.delete<Ok>(`/email-rules/${id}`), { ok: "Ya no se manda esa copia.", onDone });
  const askRemove = async (id: string) => {
    const sure = await confirmAction({
      title: `¿Quitar la copia de "${email.label}"?`,
      body: "A la persona le sigue llegando el suyo. Si es solo por un tiempo, mejor apágala y los correos se quedan guardados.",
      confirm: "Quitar copia",
      danger: true
    });
    if (sure) {
      await remove.run(id);
    }
  };
  // El error de un correo llega como "recipients.1": cualquiera de ellos se enseña en el campo.
  const refused = Object.entries(save.fields).find(([field]) => field.startsWith("recipients"))?.[1];
  const unsaved = tried && pending ? "Quedó un correo sin agregar. Toca Agregar o bórralo." : tried && recipients.length === 0 ? "Escribe al menos un correo." : undefined;
  return (
    <Dialog
      open
      title={email.label}
      lead={email.when}
      dirty={form.dirty || pending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (!pending && recipients.length > 0) {
          void save.run();
        }
      }}
      footer={
        <>
          {rule ? (
            <span className={styles.more}>
              <Menu boxed label="Más acciones" items={[{ label: "Quitar copia", icon: Trash2, danger: true, onSelect: () => void askRemove(rule.id) }]} />
            </span>
          ) : null}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={rule !== null && !form.dirty && !pending}>
            Guardar
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <Stack gap={2}>
          <p>
            <Strong>A la persona.</Strong> {email.person}
          </p>
          <p>
            <Strong>A TSC.</Strong> {email.copy ?? "Un correo cada vez que pasa, con el nombre de la persona."}
          </p>
        </Stack>
        <TagsField
          label="Correos que reciben copia"
          hint="Puedes pegar varios juntos, separados por coma o por espacio."
          placeholder="nombre@empresa.com"
          maxLength={2000}
          separator={/[\s,;]+/}
          check={checkAddress}
          onPending={setPending}
          {...form.field("recipients")}
          error={unsaved ?? refused}
        />
        {rule ? <Switch label="Mandar la copia" hint="Apágala si no la quieres por un tiempo." checked={enabled} onChange={(next) => form.set({ enabled: next })} /> : null}
        {refused ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}
