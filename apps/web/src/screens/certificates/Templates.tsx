"use client";

/** Los diseños de la hoja: el de siempre y los que se hayan hecho para algún curso. */
import { useState } from "react";
import { Award, Plus } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { CertificateTemplate } from "@/lib/contract";
import { refresh, useApi } from "@/lib/data";
import { listText } from "@/lib/format";
import { Button, Card, cx, Dialog, IconTile, List, ListItem, Loaded, Section } from "@/ui";
import styles from "./design.module.css";
import { SheetPreview } from "./SheetPreview";
import { TemplateEditor, type Draft } from "./TemplateEditor";
import { STANDARD } from "./template-words";
import { useSample } from "./useSample";

const FIRST: Draft = { name: "", title: STANDARD.title, legend: STANDARD.legend, backgroundAssetId: null, backgroundUrl: null };

export function Templates() {
  const templates = useApi<CertificateTemplate[]>("/certificate-templates");
  /** `key` distingue una copia del diseño del que salió. */
  const [editing, setEditing] = useState<{ key: number; template: CertificateTemplate | null; initial: Draft } | null>(null);
  const [sampling, setSampling] = useState(false);
  const open = (template: CertificateTemplate | null, initial: Draft) => setEditing((last) => ({ key: (last?.key ?? 0) + 1, template, initial }));
  return (
    <Section
      title="Diseños"
      lead="Cada curso escoge el suyo en sus ajustes. Las constancias que ya salieron no cambian."
      action={
        <Button variant="primary" icon={Plus} onClick={() => open(null, FIRST)}>
          Nuevo diseño
        </Button>
      }
    >
      <Loaded of={templates}>
        {(items) => (
          <Card flush>
            <List label="Diseños de constancia">
              <ListItem
                start={<IconTile icon={Award} tone="red" />}
                title="El de siempre"
                detail="Lo usan los cursos que no tienen otro escogido."
                onClick={() => setSampling(true)}
              />
              {items.map((template) => (
                <ListItem
                  key={template.id}
                  start={
                    template.backgroundUrl ? <img className={cx(styles.thumb, styles.small)} src={fileUrl(template.backgroundUrl)} alt="" loading="lazy" /> : <IconTile icon={Award} />
                  }
                  title={template.name}
                  detail={usedBy(template)}
                  onClick={() => {
                    const { name, title, legend, backgroundAssetId, backgroundUrl } = template;
                    open(template, { name, title, legend, backgroundAssetId, backgroundUrl });
                  }}
                />
              ))}
            </List>
          </Card>
        )}
      </Loaded>
      {sampling ? (
        <StandardSample
          onClose={() => setSampling(false)}
          onCopy={() => {
            setSampling(false);
            open(null, FIRST);
          }}
        />
      ) : null}
      {editing ? (
        <TemplateEditor
          key={editing.key}
          template={editing.template}
          initial={editing.initial}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh("/certificate-templates");
          }}
          onCopy={(draft) => open(null, draft)}
        />
      ) : null}
    </Section>
  );
}

const usedBy = ({ courses }: CertificateTemplate) =>
  courses.length === 0 ? "Ningún curso lo usa todavía." : `Lo ${courses.length === 1 ? "usa" : "usan"} ${listText(courses.map((course) => course.title))}.`;

function StandardSample({ onClose, onCopy }: { onClose: () => void; onCopy: () => void }) {
  const sample = useSample(STANDARD);
  return (
    <Dialog
      open
      size="large"
      title="El de siempre"
      lead="Así salen las constancias de los cursos que no tienen otro diseño."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onCopy}>Hacer uno a partir de este</Button>
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        </>
      }
    >
      <SheetPreview of={sample} />
    </Dialog>
  );
}
