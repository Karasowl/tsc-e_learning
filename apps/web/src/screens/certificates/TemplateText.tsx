"use client";

/**
 * Un texto en el que se insertan datos con un toque: se ven como fichas con su nombre y se
 * guardan como {{persona}}. Pesa por el editor: se baja al abrir un diseño.
 */
import { Plus } from "lucide-react";
import { EditorContent, Node, useEditor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { normalize } from "@/lib/format";
import { Button, cx, Field } from "@/ui";
import styles from "./design.module.css";
import { VARIABLES, type Variable } from "./template-words";

const isVariable = (name: unknown): name is Variable => typeof name === "string" && Object.hasOwn(VARIABLES, name);

/** Solo letras y fichas, sin negritas ni listas: la hoja decide cómo se ven. */
const PlainText = StarterKit.configure({
  document: false,
  blockquote: false,
  bold: false,
  bulletList: false,
  code: false,
  codeBlock: false,
  dropcursor: false,
  gapcursor: false,
  hardBreak: false,
  heading: false,
  horizontalRule: false,
  italic: false,
  link: false,
  listItem: false,
  listKeymap: false,
  orderedList: false,
  strike: false,
  trailingNode: false,
  underline: false
});
const lines = (many: boolean) => Node.create({ name: "doc", topNode: true, content: many ? "paragraph+" : "paragraph" });
const Chip = Node.create({
  name: "variable",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ name: { default: "persona", parseHTML: (element) => element.dataset.variable } }),
  parseHTML: () => [{ tag: "span[data-variable]" }],
  renderHTML: ({ node: { attrs } }) => ["span", { "data-variable": String(attrs.name), class: styles.variable }, isVariable(attrs.name) ? VARIABLES[attrs.name] : ""],
  renderText: ({ node }) => `{{${String(node.attrs.name)}}}`
});

/** "Otorgado a {{persona}}." en renglones con letras y fichas. */
function toDocument(value: string): JSONContent {
  const pieces = (line: string) =>
    line.split(/(\{\{[^{}]*\}\})/).flatMap((piece): JSONContent[] => {
      const name = normalize(/^\{\{([^{}]*)\}\}$/.exec(piece)?.[1] ?? "").trim();
      return isVariable(name) ? [{ type: "variable", attrs: { name } }] : piece ? [{ type: "text", text: piece }] : [];
    });
  return { type: "doc", content: value.split("\n").map((line) => ({ type: "paragraph", content: pieces(line) })) };
}

export default function TemplateText({
  label,
  hint,
  error,
  value,
  onChange,
  offer,
  multiline = false
}: {
  label: string;
  hint?: string;
  error?: string | undefined;
  value: string;
  onChange: (text: string) => void;
  /** Los datos que tiene sentido poner aquí. */
  offer: readonly Variable[];
  multiline?: boolean;
}) {
  const editor = useEditor({
    // Solo existe en el navegador (se trae con lazy): puede dibujarse de una vez.
    immediatelyRender: true,
    extensions: [PlainText, lines(multiline), Chip],
    content: toDocument(value),
    // Sin haber tocado el texto, el dato que se agrega va al final.
    onCreate: ({ editor: current }) => current.commands.setTextSelection(current.state.doc.content.size),
    onUpdate: ({ editor: current }) => onChange(current.getText({ blockSeparator: "\n" })),
    editorProps: { attributes: { role: "textbox", "aria-label": label, "aria-multiline": String(multiline), class: cx(styles.text, multiline && styles.tall) } }
  });
  const insert = (name: Variable) => {
    const { $from, $to } = editor.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "x").slice(-1);
    const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size, undefined, "x").slice(0, 1);
    const space = (needed: boolean): JSONContent[] => (needed ? [{ type: "text", text: " " }] : []);
    // Separado de la palabra de junto, y pegado al punto o a la coma que le siga.
    const pieces = [...space(!/^$|[\s(]/.test(before)), { type: "variable", attrs: { name } }, ...space(/[\p{L}\p{N}]/u.test(after))];
    editor.chain().focus().insertContent(pieces).run();
  };
  return (
    <Field label={label} {...(hint ? { hint } : {})} error={error} group>
      {() => (
        <>
          <div className={cx(styles.box, error && styles.wrong)}>
            <EditorContent editor={editor} />
          </div>
          <div className={styles.offer} role="group" aria-label={`Datos para ${label.toLowerCase()}`}>
            {offer.map((name) => (
              <Button
                key={name}
                size="sm"
                icon={Plus}
                // Si el botón toma el foco se pierde en dónde se estaba escribiendo.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(name)}
              >
                {VARIABLES[name]}
              </Button>
            ))}
          </div>
        </>
      )}
    </Field>
  );
}
