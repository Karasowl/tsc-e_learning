"use client";

/** Quién firma las constancias además de quien dio el curso: tres como máximo, en el orden en que salen. */
import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, PenLine, Plus, Trash2, UserCheck, UserX } from "lucide-react";
import { api, fileUrl } from "@/lib/api";
import type { Ok, Signatory } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { firstName, listText } from "@/lib/format";
import { Button, Card, confirmAction, cx, Empty, List, ListItem, Loaded, Menu, Pill, Section, Stack } from "@/ui";
import styles from "./design.module.css";
import { SignatoryDialog } from "./SignatoryDialog";
import { refreshSample } from "./useSample";

/** Los que caben en la hoja. */
const ACTIVE_MAX = 3;

const isFull = (items: Signatory[]) => items.filter((item) => item.active).length >= ACTIVE_MAX;

const refreshSignatories = () => {
  refresh("/signatories");
  refreshSample();
};

export function Signatories() {
  const signatories = useApi<Signatory[]>("/signatories");
  const [editing, setEditing] = useState<{ signatory: Signatory | null; step: "data" | "signature" } | null>(null);
  return (
    <Section
      title="Quién firma"
      lead="Primero firma quien dio el curso, y después ellos. Un curso puede tener otros firmantes: se escogen en sus ajustes. Los cambios valen para las que salgan desde ahora."
      action={
        <Button icon={Plus} onClick={() => setEditing({ signatory: null, step: "data" })}>
          Agregar
        </Button>
      }
    >
      <Loaded
        of={signatories}
        empty={(items) =>
          items.length === 0 && (
            <Empty icon={PenLine} title="Todavía no firma nadie más">
              Agrega a quien firma por TSC, como la dirección o capital humano. Mientras tanto salen solo con la firma de quien dio el curso.
            </Empty>
          )
        }
      >
        {(items) => <SignatoryList items={items} onEdit={(signatory, step) => setEditing({ signatory, step })} />}
      </Loaded>
      {editing ? <SignatoryDialog {...editing} full={isFull(signatories.data ?? [])} onClose={() => setEditing(null)} onSaved={refreshSignatories} /> : null}
    </Section>
  );
}

function SignatoryList({ items, onEdit }: { items: Signatory[]; onEdit: (signatory: Signatory, step: "data" | "signature") => void }) {
  const active = items.filter((item) => item.active);
  const full = isFull(items);
  const resting = items.filter((item) => !item.active);
  const change = useAction(
    async (changes: Array<{ of: Signatory; patch: Partial<Signatory> }>) => {
      for (const { of, patch } of changes) {
        const { name, jobTitle } = of;
        await api.put<Signatory>(`/signatories/${of.id}`, { name, jobTitle, ...patch });
      }
    },
    { onDone: refreshSignatories }
  );
  const remove = useAction((of: Signatory) => api.delete<Ok>(`/signatories/${of.id}`), { ok: "Ya no está entre los firmantes.", onDone: refreshSignatories });
  const askRemove = async (of: Signatory) => {
    const sure = await confirmAction({
      title: `¿Quitar a ${of.name} de los firmantes?`,
      body: "Las constancias que ya salieron conservan su nombre y su firma. Las nuevas salen sin ella. Si es solo por un tiempo, escoge mejor que ya no firme en todos.",
      confirm: "Quitar firmante",
      danger: true
    });
    if (sure) {
      await remove.run(of);
    }
  };
  /** Cambia de lugar con el de junto y deja a todos con su número. */
  const move = (of: Signatory, step: 1 | -1) => {
    const order = [...active];
    const from = order.indexOf(of);
    order.splice(from, 1);
    order.splice(from + step, 0, of);
    void change.run([...order, ...resting].flatMap((item, position) => (item.position === position ? [] : [{ of: item, patch: { position } }])));
  };
  const row = (item: Signatory) => {
    const place = active.indexOf(item);
    return (
      <ListItem
        key={item.id}
        start={
          <span className={cx(styles.signature, !item.signatureUrl && styles.blank)}>
            {item.signatureUrl ? <img src={fileUrl(item.signatureUrl)} alt={`Firma de ${item.name}`} /> : <PenLine size={18} aria-hidden />}
          </span>
        }
        title={item.name}
        detail={item.courses.length > 0 ? `${item.jobTitle}. Se escogió en ${listText(item.courses.map(({ title }) => title), 2)}` : item.jobTitle}
        status={item.signatureUrl ? null : <Pill tone="warn">Se firma a mano</Pill>}
        end={
          <Menu
            label={`Opciones de ${item.name}`}
            items={[
              { label: item.signatureUrl ? "Cambiar su firma" : "Poner su firma", icon: PenLine, onSelect: () => onEdit(item, "signature") },
              { label: "Corregir nombre o cargo", icon: Pencil, onSelect: () => onEdit(item, "data") },
              place > 0 && { label: "Que firme antes", icon: ArrowUp, onSelect: () => move(item, -1) },
              place >= 0 && place < active.length - 1 && { label: "Que firme después", icon: ArrowDown, onSelect: () => move(item, 1) },
              "line",
              item.active
                ? { label: "Que ya no firme en todos", hint: "Se queda para los cursos que lo escojan", icon: UserX, onSelect: () => void change.run([{ of: item, patch: { active: false } }]) }
                : {
                    label: "Que firme en todos",
                    icon: UserCheck,
                    disabled: full,
                    ...(full ? { hint: `Ya firman ${ACTIVE_MAX}, que son los que caben` } : {}),
                    onSelect: () => void change.run([{ of: item, patch: { active: true } }])
                  },
              {
                label: `Quitar a ${firstName(item.name)}`,
                icon: Trash2,
                danger: true,
                ...(item.courses.length > 0 ? { disabled: true, hint: "Primero escoge a otro en los cursos donde firma" } : {}),
                onSelect: () => void askRemove(item)
              }
            ]}
          />
        }
      />
    );
  };
  return (
    <Stack gap={5}>
      {active.length > 0 ? (
        <Card flush>
          <List label="Firman en todos, en este orden">{active.map(row)}</List>
        </Card>
      ) : (
        <Empty icon={PenLine} title="Por ahora no firma ninguno">
          Las constancias salen solo con la firma de quien dio el curso.
        </Empty>
      )}
      {resting.length > 0 ? (
        <Section level={3} title="Solo firman donde los escojan">
          <Card flush>
            <List label="Solo firman donde los escojan">{resting.map(row)}</List>
          </Card>
        </Section>
      ) : null}
    </Stack>
  );
}
