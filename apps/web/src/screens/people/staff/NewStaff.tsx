"use client";

/** Nombrar a un instructor o a un administrador: quién es y qué va a poder hacer. */
import { useState } from "react";
import { UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import type { AccessClosed, Permission, PermissionCatalog, PersonFile, PersonOption, StaffRow } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { firstName } from "@/lib/format";
import { can, isSuperAdmin, useMe } from "@/lib/session";
import { useAccessLink } from "@/parts/access";
import { Button, Callout, Choice, Dialog, Loaded, PeoplePicker, Problem, Stack, toast } from "@/ui";
import { PersonForm } from "../PersonForm";
import { EntryNote, PowerList, refreshStaff, saveRoles } from "../role-change";
import { sameSet, usualFor, type StaffRole } from "./words";

const TEXT: Record<StaffRole, { name: string; list: string }> = {
  TEACHER: { name: "Nombrar instructor", list: "Instructores" },
  ADMIN: { name: "Nombrar administrador", list: "Administradores" }
};

/** Los permisos con los que empieza alguien que todavía no tiene cuenta. Null: los de costumbre. */
type Start = Permission[] | null;

export function useNewStaff(role: StaffRole, onNamed: (id: string) => void) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState<{ start: Start } | null>(null);
  const access = useAccessLink();
  const adjust = useAction((id: string, start: Start) =>
    start ? api.put<StaffRow>(`/staff/${id}/permissions`, { permissions: start }) : Promise.resolve(null)
  );
  const done = (person: { id: string; name: string }) => {
    refreshStaff();
    toast.ok(`${person.name} ya está en ${TEXT[role].list}.`);
    onNamed(person.id);
  };
  const dialogs = (
    <>
      {open ? (
        <NewStaffDialog
          role={role}
          onClose={() => setOpen(false)}
          onNamed={(person, closed) => {
            setOpen(false);
            done(person);
            void access.renew(person, closed);
          }}
          onNew={(start) => {
            setOpen(false);
            setCreating({ start });
          }}
        />
      ) : null}
      {creating ? (
        <PersonForm
          roles={[role]}
          onClose={() => setCreating(null)}
          onCreated={({ person, access: link }) => {
            void adjust.run(person.id, creating.start).then(() => {
              done(person);
              access.show(link, person.name);
            });
          }}
        />
      ) : null}
      {access.dialog}
    </>
  );
  return { open: () => setOpen(true), dialogs };
}

type DialogProps = {
  role: StaffRole;
  onClose: () => void;
  onNamed: (person: PersonOption, closed: AccessClosed) => void;
  onNew: (start: Start) => void;
};

function NewStaffDialog({ role, onClose, onNamed, onNew }: DialogProps) {
  const me = useMe();
  const { name, list } = TEXT[role];
  const catalog = useApi<PermissionCatalog>("/permissions");
  const staff = useApi<StaffRow[]>("/staff");
  const [person, setPerson] = useState<PersonOption | "NEW" | null>(null);
  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const current = (id: string) => staff.data?.find((row) => row.id === id) ?? { roles: ["STUDENT" as const], permissions: [] };
  const file = useApi<PersonFile>(person && person !== "NEW" && can(me, "PEOPLE_VIEW") ? `/people/${person.id}` : null);
  const preset = catalog.data?.presets.find((option) => option.key === presetKey);
  // Nadie da lo que no tiene, y a quien ya podía hacer algo no se le quita.
  const already: Permission[] = person && person !== "NEW" ? current(person.id).permissions : [];
  const powers = catalog.data?.items.filter(({ key }) => preset && (already.includes(key) || (preset.permissions.includes(key) && can(me, key)))) ?? [];
  const keys = powers.map((item) => item.key);

  const save = useAction(
    async (who: PersonOption, { items }: PermissionCatalog) => {
      const before = current(who.id).roles;
      const roles = [...new Set([...before, role])];
      const named = await saveRoles(who, roles);
      const adjusted = sameSet(keys, usualFor(items, roles))
        ? null
        : await api.put<StaffRow & AccessClosed>(`/staff/${who.id}/permissions`, { permissions: keys });
      onNamed(who, { needsLink: named.needsLink || Boolean(adjusted?.needsLink) });
    },
    { inline: true }
  );
  const submit = () => {
    if (!person || !preset || !catalog.data) {
      setMissing(true);
    } else if (person === "NEW") {
      onNew(sameSet(keys, usualFor(catalog.data.items, [role])) ? null : keys);
    } else {
      void save.run(person, catalog.data);
    }
  };
  return (
    <Dialog
      open
      size="large"
      title={name}
      dirty={person !== null}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {person === "NEW" ? "Seguir con sus datos" : name}
          </Button>
        </>
      }
    >
      <Loaded of={staff}>
        {(everyone) => (
          <Stack gap={6}>
            {person === "NEW" ? (
              <Callout
                icon={UserPlus}
                title="Alguien que todavía no tiene cuenta"
                action={
                  <Button size="sm" onClick={() => setPerson(null)}>
                    Buscar a alguien
                  </Button>
                }
              >
                En el siguiente paso pones su nombre y su celular o su correo.
              </Callout>
            ) : (
              <Stack gap={3}>
                <PeoplePicker
                  label="¿Quién?"
                  single
                  // Solo la superadministración le cambia el papel a quien administra.
                  query={{ role: isSuperAdmin(me) ? "ANY" : "STUDENT" }}
                  value={person ? [person] : []}
                  onChange={([next]) => setPerson(next ?? null)}
                  blocked={({ id }) => (everyone.some((row) => row.id === id && row.roles.includes(role)) ? `Ya está en ${list}` : null)}
                  error={missing && !person ? "Escoge a la persona." : undefined}
                />
                {file.data ? <EntryNote of={file.data.person} /> : null}
                {person || !can(me, "PEOPLE_MANAGE") ? null : (
                  <Button size="sm" icon={UserPlus} onClick={() => setPerson("NEW")}>
                    Todavía no tiene cuenta
                  </Button>
                )}
              </Stack>
            )}
            <Loaded of={catalog}>
              {({ presets }) => (
                <Choice
                  label="¿Qué va a poder hacer?"
                  hint="Se cambia cuando quieras, permiso por permiso."
                  columns={2}
                  value={presetKey}
                  onChange={setPresetKey}
                  error={missing && !preset ? "Escoge una opción. Después la puedes ajustar." : undefined}
                  options={presets
                    .filter((option) => option.role === role)
                    .map((option) => ({ value: option.key, label: option.label, hint: option.description }))}
                />
              )}
            </Loaded>
            {powers.length > 0 ? (
              <Stack gap={3}>
                <p>{person && person !== "NEW" ? `${firstName(person.name)} va a poder:` : "Va a poder:"}</p>
                <PowerList items={powers} />
              </Stack>
            ) : null}
            <Problem of={save.problem} />
          </Stack>
        )}
      </Loaded>
    </Dialog>
  );
}
