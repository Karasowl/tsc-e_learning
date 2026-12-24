"use client";

/** Un diseño de constancia, con su muestra al lado que cambia al escribir. */
import { lazy, Suspense } from "react";
import { Copy, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { CertificateTemplate, Ok, TemplateInput } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { listText } from "@/lib/format";
import { Bones, Button, confirmAction, Dialog, Menu, Problem, Stack, TextField } from "@/ui";
import { BackgroundField, type Background } from "./BackgroundField";
import styles from "./certificates.module.css";
import design from "./design.module.css";
import { SheetPreview } from "./SheetPreview";
import { LEGEND_LINES, LEGEND_MAX, TITLE_MAX } from "./template-words";
import { useSample } from "./useSample";

// Trae el editor de texto, que pesa: la ventana abre de una vez y los campos llegan enseguida.
const TemplateText = lazy(() => import("./TemplateText"));

export type Draft = Omit<TemplateInput, "backgroundAssetId"> & Background;

export function TemplateEditor({
  template,
  initial,
  onClose,
  onSaved,
  onCopy
}: {
  /** El que se corrige. Null: uno nuevo. */
  template: CertificateTemplate | null;
  initial: Draft;
  onClose: () => void;
  onSaved: () => void;
  onCopy: (draft: Draft) => void;
}) {
  const form = useForm<Draft>(initial);
  const { name, title, legend, backgroundAssetId, backgroundUrl } = form.values;
  const tooLong = {
    title: title.trim().length > TITLE_MAX ? `Tiene ${title.trim().length} letras y caben ${TITLE_MAX}.` : undefined,
    legend:
      legend.trim().length > LEGEND_MAX
        ? `Tiene ${legend.trim().length} letras y caben ${LEGEND_MAX}.`
        : legend.trim().split("\n").length > LEGEND_LINES
          ? `Escríbela en ${LEGEND_LINES} renglones cuando mucho.`
          : undefined
  };
  const missing = !title.trim() ? "Escribe el título para ver la muestra." : !legend.trim() ? "Escribe la leyenda para ver la muestra." : undefined;
  const body = { title: title.trim(), legend: legend.trim(), backgroundAssetId };
  const sample = useSample(missing || tooLong.title || tooLong.legend ? null : body);
  const save = useAction(() => (template ? api.put : api.post)<CertificateTemplate>(`/certificate-templates${template ? `/${template.id}` : ""}`, { name: name.trim(), ...body }), {
    ok: template ? "Diseño guardado." : "Diseño creado. Escógelo en los cursos donde lo quieras usar.",
    inline: true,
    onDone: onSaved
  });
  const remove = useAction(() => api.delete<Ok>(`/certificate-templates/${template?.id}`), { ok: "Diseño borrado.", onDone: onSaved });
  const askRemove = async () => {
    const sure = await confirmAction({
      title: `¿Borrar el diseño "${initial.name}"?`,
      body: "Ningún curso lo usa. Las constancias que ya salieron con él se quedan como están.",
      confirm: "Borrar diseño",
      danger: true
    });
    if (sure) {
      await remove.run();
    }
  };
  // Al escribir se va el error que ya se estaba corrigiendo.
  const edit = (patch: Partial<Draft>) => {
    save.clear();
    form.set(patch);
  };
  const errors = { ...sample.problem?.fields, ...save.fields };
  const shown = ["name", "title", "legend", "backgroundAssetId"].some((field) => field in save.fields);
  const used = template?.courses.map((course) => course.title) ?? [];
  return (
    <Dialog
      open
      size="large"
      title={template ? initial.name : "Nuevo diseño"}
      {...(used.length > 0 ? { lead: `Lo ${used.length === 1 ? "usa" : "usan"} ${listText(used)}.` } : {})}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          {template ? (
            <span className={styles.more}>
              <Menu
                boxed
                label="Más acciones"
                items={[
                  { label: "Duplicar", hint: "Para hacer otro parecido", icon: Copy, onSelect: () => onCopy({ ...form.values, name: `Copia de ${name}`.slice(0, 80) }) },
                  "line",
                  {
                    label: "Borrar",
                    icon: Trash2,
                    danger: true,
                    disabled: used.length > 0,
                    ...(used.length > 0 ? { hint: used.length === 1 ? "Primero escoge otro en ese curso" : "Primero escoge otro en esos cursos" } : {}),
                    onSelect: () => void askRemove()
                  }
                ]}
              />
            </span>
          ) : null}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy || remove.busy} disabled={Boolean(template) && !form.dirty}>
            {template ? "Guardar cambios" : "Crear diseño"}
          </Button>
        </>
      }
    >
      <div className={design.editor}>
        <Stack gap={5}>
          <TextField
            label="Nombre del diseño"
            hint="Para encontrarlo al escogerlo en un curso. No sale en la hoja."
            maxLength={80}
            value={name}
            onChange={(next) => edit({ name: next })}
            error={errors.name}
          />
          <Suspense fallback={<Bones rows={2} height={96} />}>
            <TemplateText label="Título" value={title} onChange={(next) => edit({ title: next })} offer={["curso"]} error={tooLong.title ?? errors.title} />
            <TemplateText
              multiline
              label="Leyenda"
              hint="Va entre el nombre y el curso, que ya vienen en la hoja junto con las horas, las fechas y el folio. Agrega un dato solo si quieres que la frase lo diga."
              value={legend}
              onChange={(next) => edit({ legend: next })}
              offer={["persona", "curso", "horas", "calificacion", "fecha", "folio"]}
              error={tooLong.legend ?? errors.legend}
            />
          </Suspense>
          <BackgroundField value={{ backgroundAssetId, backgroundUrl }} onChange={edit} error={errors.backgroundAssetId} />
          {shown ? null : <Problem of={save.problem} />}
        </Stack>
        <SheetPreview of={sample}>{missing ?? tooLong.title ?? tooLong.legend}</SheetPreview>
      </div>
    </Dialog>
  );
}
