"use client";

/** Lo que puede hacer alguien del personal: se parte de una plantilla y se ajusta con interruptores. */
import { ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { AccessClosed, Permission, PermissionCatalog, StaffRow } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { firstName, listText } from "@/lib/format";
import { useMe } from "@/lib/session";
import { Callout, Card, Choice, SaveBar, Section, Stack, Switch } from "@/ui";
import { PowerList } from "../role-change";
import styles from "./staff.module.css";
import { byGroup, isSuper, possibleFor, presetOf, roleOf, sameSet, usualFor } from "./words";

type Props = { person: StaffRow; catalog: PermissionCatalog; onSaved: (person: StaffRow & AccessClosed) => void };

export function Permissions(props: Props) {
  const { person, catalog } = props;
  const me = useMe();
  if (isSuper(person)) {
    return (
      <Callout icon={ShieldCheck} title="Puede hacer todo">
        Además de los {catalog.items.length} permisos, nombra administradores, cambia los ajustes de la plataforma y ve a todo el personal. Eso no se recorta:
        si no debe poder todo, quítale la superadministración.
      </Callout>
    );
  }
  if (person.grantable.length === 0) {
    return (
      <Stack gap={4}>
        <Callout>{person.id === me.id ? "Son los tuyos. Solo otra persona te los puede cambiar." : "Solo los cambia alguien con más permisos que tú."}</Callout>
        <PowerList items={possibleFor(catalog, person).filter((item) => person.permissions.includes(item.key))} />
      </Stack>
    );
  }
  return <Editor {...props} />;
}

function Editor({ person, catalog, onSaved }: Props) {
  const role = roleOf(person);
  const form = useForm({ keys: person.permissions });
  const { keys } = form.values;
  const gives = keys.some((key) => !person.permissions.includes(key));
  const save = useAction(
    () =>
      api.put<StaffRow & AccessClosed>(`/staff/${person.id}/permissions`, {
        // Con los de costumbre no se guarda una lista: si un día cambian, también cambian para esta persona.
        permissions: sameSet(keys, usualFor(catalog.items, person.roles)) ? null : keys
      }),
    {
      inline: true,
      ok: gives ? `Listo. A ${firstName(person.name)} se le va a pedir entrar otra vez, y ya con lo nuevo.` : "Listo. Los cambios ya valen.",
      onDone: (saved) => {
        form.reset({ keys: saved.permissions });
        onSaved(saved);
        refresh("/staff");
      }
    }
  );

  const put = (wanted: (key: Permission) => boolean) =>
    form.set({
      keys: catalog.items.map((item) => item.key).filter((key) => (person.grantable.includes(key) ? wanted(key) : person.permissions.includes(key)))
    });
  const own = possibleFor(catalog, person);
  const editable = own.filter((item) => person.grantable.includes(item.key));
  const beyond = own.filter((item) => !person.grantable.includes(item.key) && person.permissions.includes(item.key));
  const presets = catalog.presets.filter((preset) => preset.role === role);
  return (
    <Stack gap={6}>
      <Choice
        label="Empieza con una plantilla"
        hint="Después enciende o apaga lo que haga falta."
        columns={2}
        value={presetOf(catalog, role, keys, person.grantable)?.key ?? null}
        onChange={(key) => put((item) => presets.find((preset) => preset.key === key)?.permissions.includes(item) ?? false)}
        options={presets.map((preset) => ({ value: preset.key, label: preset.label, hint: preset.description }))}
      />
      <div className={styles.groups}>
        {byGroup(editable).map((group) => (
          <Section key={group.name} title={group.name}>
            <Card>
              <Stack gap={3}>
                {group.items.map((item) => (
                  <Switch
                    key={item.key}
                    label={item.label}
                    hint={item.description}
                    checked={keys.includes(item.key)}
                    onChange={(on) => put((key) => (key === item.key ? on : keys.includes(key)))}
                  />
                ))}
              </Stack>
            </Card>
          </Section>
        ))}
      </div>
      {beyond.length > 0 ? (
        <Callout title="También tiene permisos que tú no puedes cambiar">
          {listText(
            beyond.map((item) => item.label),
            beyond.length
          )}
          . Se quedan como están.
        </Callout>
      ) : null}
      <SaveBar
        dirty={form.dirty}
        busy={save.busy}
        problem={save.problem}
        label="Guardar permisos"
        onSave={() => void save.run()}
        onDiscard={() => {
          form.reset();
          save.clear();
        }}
      />
    </Stack>
  );
}
