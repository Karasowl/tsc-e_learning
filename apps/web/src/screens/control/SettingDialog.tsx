"use client";

/** La ventana de un ajuste: sus campos, qué cambia al guardarlo, qué se queda igual y su propio Guardar. */
import { useState, type ReactNode } from "react";
import { Lock, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import type { OrgSettings } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm, type Form } from "@/lib/form";
import { Button, Dialog, Problem, Stack } from "@/ui";
import styles from "./settings.module.css";
import { SETTINGS, type SettingKey } from "./settings-words";

/** Un número se puede borrar mientras se escribe otro. */
type Loose<T> = { [K in keyof T]: T[K] extends number ? number | null : T[K] };
type SettingForm<K extends SettingKey> = Form<Loose<OrgSettings[K]>>;

export function SettingDialog<K extends SettingKey>({
  section,
  value,
  changes,
  keeps,
  stop,
  onClose,
  onSaved,
  children
}: {
  section: K;
  value: Loose<OrgSettings[K]>;
  /** Qué pasa al guardar. */
  changes: ReactNode;
  /** Qué se queda como está. */
  keeps: ReactNode;
  /** Por qué así no se puede guardar. */
  stop?: (values: Loose<OrgSettings[K]>) => boolean;
  onClose: () => void;
  onSaved: (settings: OrgSettings) => void;
  children: (form: SettingForm<K>, errors: Partial<Record<string, string>>) => ReactNode;
}) {
  const form = useForm<Loose<OrgSettings[K]>>(value);
  const save = useAction(() => api.put<OrgSettings>(`/settings/${section}`, form.values), {
    ok: "Ajuste guardado.",
    inline: true,
    onDone: (settings) => {
      onSaved(settings);
      refresh("/services", "/public/info");
      onClose();
    }
  });
  const [sent, setSent] = useState(form.values);
  // El error de un dato se quita al corregirlo, sin esperar a guardar otra vez.
  const before = new Map(Object.entries(sent));
  const same = new Set(Object.entries(form.values).flatMap(([field, now]) => (now === before.get(field) ? field : [])));
  const errors = Object.fromEntries(Object.entries(save.fields).filter(([field]) => same.has(field)));
  const stopped = stop?.(form.values) ?? false;
  const submit = () => {
    if (!stopped) {
      setSent(form.values);
      void save.run();
    }
  };
  return (
    <Dialog
      open
      title={SETTINGS[section].title}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={!form.dirty || stopped}>
            Guardar
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        {children(form, errors)}
        <dl className={styles.effects}>
          <div>
            <dt>
              <RefreshCw aria-hidden /> Qué cambia
            </dt>
            <dd>{changes}</dd>
          </div>
          <div>
            <dt>
              <Lock aria-hidden /> Qué se queda igual
            </dt>
            <dd>{keeps}</dd>
          </div>
        </dl>
        {Object.keys(save.fields).length > 0 ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}
