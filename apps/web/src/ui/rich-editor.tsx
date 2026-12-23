"use client";

/**
 * Editor de texto con formato, para clases, consignas y avisos. Pesa: se trae solo donde se
 * usa, con `import { RichEditor } from "@/ui"` (ya viene partido).
 *
 * Al cambiar de clase se le pone `key={lesson.id}`: así empieza de nuevo y no mezcla textos.
 */
import { useRef, useState } from "react";
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  MessageSquareQuote,
  Minus,
  Redo2,
  Underline,
  Undo2,
  type LucideIcon
} from "lucide-react";
import Image from "@tiptap/extension-image";
import { EditorContent, Node, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { IconButton } from "./button";
import { cx } from "./cx";
import { askText } from "./dialog";
import styles from "./rich-text.module.css";
import { cleanHtml } from "./rich-text";
import { toast } from "./toast";

/**
 * Tablas y videos que ya venían en una clase: el editor no los edita, pero tampoco los
 * borra. También conserva la alineación de los párrafos.
 */
const Keep = Node.create({
  name: "keep",
  group: "block",
  atom: true,
  addAttributes: () => ({ html: { default: "", rendered: false } }),
  parseHTML: () =>
    ["table", "iframe", "video", "audio"].map((tag) => ({
      tag,
      priority: 60,
      getAttrs: (element: HTMLElement) => ({ html: element.outerHTML })
    })),
  renderHTML: ({ node }) => {
    const box = document.createElement("template");
    box.innerHTML = cleanHtml(String(node.attrs.html));
    return box.content.firstElementChild ?? document.createElement("p");
  },
  addGlobalAttributes: () => [
    {
      types: ["paragraph", "heading"],
      attributes: {
        align: {
          default: null,
          parseHTML: (element: HTMLElement) => (/^(center|right)$/.test(element.style.textAlign) ? element.style.textAlign : null),
          renderHTML: ({ align }: Record<string, unknown>) => (align ? { style: `text-align: ${String(align)}` } : {})
        }
      }
    }
  ]
});

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export type RichEditorProps = {
  value: string;
  onChange: (html: string) => void;
  /** Qué se escribe aquí. Se lee en voz alta. */
  label: string;
  placeholder?: string;
  /** Sube la imagen y regresa su dirección. Sin esto no se pueden poner imágenes. */
  onImage?: (file: File) => Promise<string>;
};

export default function RichEditor({ value, onChange, label, placeholder, onImage }: RichEditorProps) {
  const [uploading, setUploading] = useState(0);
  const latest = useRef({ onChange, onImage });
  latest.current = { onChange, onImage };
  const editorRef = useRef<Editor | null>(null);

  const addImages = async (files: File[]) => {
    const images = files.filter((file) => IMAGE_TYPES.includes(file.type));
    if (images.length === 0) {
      return;
    }
    if (!latest.current.onImage) {
      toast.info("Aquí solo va texto.");
      return;
    }
    for (const file of images) {
      setUploading((count) => count + 1);
      try {
        const src = await latest.current.onImage(file);
        editorRef.current?.chain().focus().setImage({ src, alt: "" }).run();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "No se pudo subir la imagen.");
      } finally {
        setUploading((count) => count - 1);
      }
    }
  };

  const editor = useEditor({
    // Solo existe en el navegador (se trae con lazy): puede dibujarse de una vez.
    immediatelyRender: true,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, defaultProtocol: "https" }, code: false, codeBlock: false }),
      Image,
      Keep
    ],
    content: cleanForEditor(value),
    onUpdate: ({ editor: current }) => latest.current.onChange(current.isEmpty ? "" : current.getHTML()),
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: styles.text ?? "" },
      // Una imagen pegada o soltada se sube como archivo: nunca queda dentro del texto.
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])];
        if (files.length === 0 || event.clipboardData?.getData("text/html").includes("<p")) {
          return false;
        }
        void addImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
        if (files.length === 0) {
          return false;
        }
        event.preventDefault();
        void addImages(files);
        return true;
      },
      // Imágenes de otra página o incrustadas: se quitan, porque dejarían de verse.
      transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, "")
    }
  });
  editorRef.current = editor;

  return (
    <div className={styles.editor}>
      <Toolbar editor={editor} {...(onImage ? { onFiles: (files) => void addImages(files) } : {})} />
      <div className={styles.area} onClick={() => editor.isFocused || editor.commands.focus()}>
        {editor.isEmpty && placeholder ? <span className={cx(styles.placeholder)}>{placeholder}</span> : null}
        <EditorContent editor={editor} />
      </div>
      {uploading > 0 ? (
        <p className={styles.uploading} role="status">
          Subiendo imagen…
        </p>
      ) : null}
    </div>
  );
}

/** La alineación se conserva aparte porque la limpieza quita los estilos. */
function cleanForEditor(html: string): string {
  return cleanHtml(html.replace(/<(p|h[1-6])([^>]*?)\sstyle="text-align:\s*(center|right);?"/gi, '<$1$2 align="$3"')).replace(
    /<(p|h[1-6])([^>]*?)\salign="(center|right)"/gi,
    '<$1$2 style="text-align: $3"'
  );
}

function Toolbar({ editor, onFiles }: { editor: Editor; onFiles?: (files: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      title: current.isActive("heading", { level: 2 }),
      subtitle: current.isActive("heading", { level: 3 }),
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      link: current.isActive("link"),
      undo: current.can().undo(),
      redo: current.can().redo()
    })
  });
  const tool = (icon: LucideIcon, label: string, active: boolean, run: () => void, disabled = false) => (
    <IconButton
      icon={icon}
      label={label}
      on={active}
      aria-pressed={active}
      disabled={disabled}
      // Si el botón toma el foco se pierde lo que estaba seleccionado.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    />
  );
  const chain = () => editor.chain().focus();
  const addLink = async () => {
    const current = String(editor.getAttributes("link").href ?? "");
    const typed = await askText({ title: "Poner enlace", label: "Dirección de la página", placeholder: "www.ejemplo.com", initial: current, confirm: "Poner enlace" });
    if (!typed) {
      return;
    }
    const href = /^(https?:|mailto:|tel:)/i.test(typed) ? typed : `https://${typed}`;
    if (editor.state.selection.empty && !on.link) {
      chain().insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain().extendMarkRange("link").setLink({ href }).run();
    }
  };
  return (
    <div className={styles.bar} role="toolbar" aria-label="Formato del texto">
      {tool(Heading2, "Título", on.title, () => chain().toggleHeading({ level: 2 }).run())}
      {tool(Heading3, "Subtítulo", on.subtitle, () => chain().toggleHeading({ level: 3 }).run())}
      <hr />
      {tool(Bold, "Negritas", on.bold, () => chain().toggleBold().run())}
      {tool(Italic, "Cursivas", on.italic, () => chain().toggleItalic().run())}
      {tool(Underline, "Subrayado", on.underline, () => chain().toggleUnderline().run())}
      <hr />
      {tool(List, "Lista con puntos", on.bullets, () => chain().toggleBulletList().run())}
      {tool(ListOrdered, "Lista con números", on.numbers, () => chain().toggleOrderedList().run())}
      {tool(MessageSquareQuote, "Recuadro para resaltar", on.quote, () => chain().toggleBlockquote().run())}
      {tool(Minus, "Línea divisoria", false, () => chain().setHorizontalRule().run())}
      <hr />
      {tool(Link2, on.link ? "Cambiar enlace" : "Poner enlace", on.link, () => void addLink())}
      {on.link ? tool(Link2Off, "Quitar enlace", false, () => chain().extendMarkRange("link").unsetLink().run()) : null}
      {onFiles ? tool(ImagePlus, "Poner imagen", false, () => picker.current?.click()) : null}
      <hr />
      {tool(Undo2, "Deshacer", false, () => chain().undo().run(), !on.undo)}
      {tool(Redo2, "Rehacer", false, () => chain().redo().run(), !on.redo)}
      {onFiles ? (
        <input
          ref={picker}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          multiple
          hidden
          onChange={(event) => {
            onFiles([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      ) : null}
    </div>
  );
}
