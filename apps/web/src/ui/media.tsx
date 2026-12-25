"use client";

/** Video, firma con el dedo, fotos, archivos y código QR. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Eraser, Image as ImageIcon, RotateCw, Trash2, Upload, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { VideoSource } from "@/lib/contract";
import { Button, Buttons } from "./button";
import { cx } from "./cx";
import styles from "./media.module.css";

// ---------------------------------------------------------------------------
// Video
// ---------------------------------------------------------------------------

/**
 * Video de una clase. Un archivo propio recuerda en qué segundo se quedó (`rememberAs`), y si
 * su dirección caduca se pide otra con `onExpired` sin perder el lugar.
 */
export function VideoPlayer({
  source,
  title,
  rememberAs,
  onExpired
}: {
  source: VideoSource;
  title: string;
  rememberAs?: string;
  onExpired?: () => Promise<unknown>;
}) {
  if (source.provider !== "FILE") {
    return (
      <div className={styles.frame}>
        <iframe
          src={source.embedUrl}
          title={title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
          // YouTube no reproduce si la página no le dice de dónde viene.
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    );
  }
  return <FileVideo url={source.url} title={title} rememberAs={rememberAs} onExpired={onExpired} />;
}

function FileVideo({
  url,
  title,
  rememberAs,
  onExpired
}: {
  url: string;
  title: string;
  rememberAs: string | undefined;
  onExpired: (() => Promise<unknown>) | undefined;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const key = rememberAs ? `tsc_video_${rememberAs}` : null;
  const position = useRef(0);
  const retried = useRef(false);
  const [failed, setFailed] = useState(false);
  const source = fileUrl(url);

  useEffect(() => {
    try {
      position.current = Number((key && sessionStorage.getItem(key)) ?? 0) || 0;
    } catch {
      // Sin permiso para guardar: empieza desde el principio.
    }
  }, [key]);
  useEffect(() => setFailed(false), [source]);

  return (
    <div className={styles.frame}>
      <video
        ref={video}
        src={source}
        controls
        playsInline
        preload="metadata"
        aria-label={title}
        onLoadedMetadata={(event) => {
          const { duration } = event.currentTarget;
          if (position.current > 3 && position.current < duration - 5) {
            event.currentTarget.currentTime = position.current;
          }
        }}
        onTimeUpdate={(event) => {
          position.current = event.currentTarget.currentTime;
          retried.current = false;
          if (key && Math.floor(position.current) % 5 === 0) {
            try {
              sessionStorage.setItem(key, String(Math.floor(position.current)));
            } catch {
              // No pasa nada: solo no recordará el segundo.
            }
          }
        }}
        onError={() => {
          // Lo más común es que la dirección haya caducado con la clase abierta.
          if (onExpired && !retried.current) {
            retried.current = true;
            void onExpired();
          } else {
            setFailed(true);
          }
        }}
      />
      {failed ? (
        <div className={styles.failed} role="alert">
          <span>No se pudo reproducir. Revisa tu señal.</span>
          <Button
            icon={RotateCw}
            onClick={() => {
              setFailed(false);
              retried.current = false;
              void Promise.resolve(onExpired?.()).finally(() => video.current?.load());
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Lee un texto en voz alta. No sale si el teléfono no sabe hacerlo. */
export function Listen({ text, label = "Escuchar" }: { text: string; label?: string }) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), [text]);
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) {
    return null;
  }
  const start = () => {
    window.speechSynthesis.cancel();
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find((item) => item.lang === "es-MX") ?? voices.find((item) => item.lang.startsWith("es"));
    // Algunos teléfonos cortan un texto largo a la mitad: va por oraciones.
    const parts = text.match(/[^.!?]+[.!?]*/g) ?? [text];
    parts.forEach((part, index) => {
      const words = new SpeechSynthesisUtterance(part.trim());
      words.lang = voice?.lang ?? "es-MX";
      words.voice = voice ?? null;
      words.rate = 0.95;
      if (index === parts.length - 1) {
        words.onend = () => setSpeaking(false);
      }
      words.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(words);
    });
    setSpeaking(true);
  };
  const stop = () => {
    window.speechSynthesis.cancel();
    setSpeaking(false);
  };
  return (
    <Button size="sm" icon={speaking ? VolumeX : Volume2} aria-pressed={speaking} onClick={speaking ? stop : start}>
      {speaking ? "Detener" : label}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Firma con el dedo
// ---------------------------------------------------------------------------

type Stroke = Array<[number, number]>;

/** El recuadro se guarda dibujado de nuevo a este ancho, para que la firma salga nítida en papel aunque la pantalla sea chica. */
const SIGNATURE_WIDTH = 1600;
/** Lo mínimo que tiene que ocupar el trazo de ese ancho. */
const SIGNATURE_MIN = 320;

/** Los puntos vienen de 0 a 1, así que el mismo trazo se puede dibujar de cualquier tamaño. */
function paint(target: HTMLCanvasElement, strokes: Stroke[], lineWidth: number) {
  const pen = target.getContext("2d");
  if (!pen) {
    return;
  }
  pen.clearRect(0, 0, target.width, target.height);
  pen.lineWidth = lineWidth;
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.strokeStyle = "#14213d";
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.map(([x, y]) => [x * target.width, y * target.height] as const);
    if (!first) {
      continue;
    }
    pen.beginPath();
    pen.moveTo(...first);
    if (rest.length === 0) {
      pen.lineTo(first[0] + 0.1, first[1]);
    }
    // Curvas entre los puntos medios: el trazo sale suave aunque el teléfono mida pocos puntos.
    rest.forEach((point, index) => {
      const before = index === 0 ? first : (rest[index - 1] ?? first);
      pen.quadraticCurveTo(before[0], before[1], (before[0] + point[0]) / 2, (before[1] + point[1]) / 2);
    });
    const last = rest.at(-1);
    if (last) {
      pen.lineTo(...last);
    }
    pen.stroke();
  }
}

/** Se firma con el dedo o el ratón. Regresa la imagen recortada, con fondo transparente. */
export function SignaturePad({
  onSave,
  onDraw,
  busy,
  saveLabel = "Guardar firma"
}: {
  onSave: (image: Blob) => void;
  /** Si hay trazos sin guardar. Para que la ventana pregunte antes de cerrarse. */
  onDraw?: (drawn: boolean) => void;
  busy?: boolean;
  saveLabel?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const [empty, setEmpty] = useState(true);
  const [tooSmall, setTooSmall] = useState(false);

  const draw = useCallback(() => {
    if (canvas.current) {
      paint(canvas.current, strokes.current, 2.6 * window.devicePixelRatio);
    }
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() => {
      element.width = Math.round(element.clientWidth * window.devicePixelRatio);
      element.height = Math.round(element.clientHeight * window.devicePixelRatio);
      draw();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [draw]);

  const point = (event: React.PointerEvent): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  };
  const save = () => {
    const { clientWidth, clientHeight } = canvas.current ?? { clientWidth: 0, clientHeight: 0 };
    if (clientWidth === 0) {
      return;
    }
    const full = document.createElement("canvas");
    full.width = SIGNATURE_WIDTH;
    full.height = Math.round((SIGNATURE_WIDTH * clientHeight) / clientWidth);
    paint(full, strokes.current, (2.6 * SIGNATURE_WIDTH) / clientWidth);
    const trimmed = trim(full);
    if (!trimmed || trimmed.width < SIGNATURE_MIN) {
      setTooSmall(true);
      return;
    }
    setTooSmall(false);
    trimmed.toBlob((image) => image && onSave(image), "image/png");
  };
  return (
    <div className={styles.sign}>
      <div className={styles.pad}>
        <canvas
          ref={canvas}
          role="img"
          aria-label="Espacio para firmar"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            strokes.current.push([point(event)]);
            setEmpty(false);
            onDraw?.(true);
            draw();
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              strokes.current.at(-1)?.push(point(event));
              draw();
            }
          }}
        />
        {empty ? <span className={styles.padHint}>Firma aquí</span> : null}
      </div>
      {/* Aquí y no flotando, que taparía el recuadro. Tampoco se quita al tocarlo: movería la firma a medio trazo. */}
      {tooSmall ? (
        <p className={styles.tooSmall} role="alert">
          Tu firma quedó muy chica. Bórrala y firma más grande.
        </p>
      ) : null}
      <Buttons>
        <Button
          icon={Eraser}
          disabled={empty}
          onClick={() => {
            strokes.current = [];
            setEmpty(true);
            onDraw?.(false);
            setTooSmall(false);
            draw();
          }}
        >
          Borrar
        </Button>
        <Button variant="primary" disabled={empty} busy={busy} onClick={save}>
          {saveLabel}
        </Button>
      </Buttons>
    </div>
  );
}

/** Quita lo que sobra alrededor del trazo. */
function trim(source: HTMLCanvasElement): HTMLCanvasElement | null {
  const pen = source.getContext("2d");
  if (!pen || source.width === 0) {
    return null;
  }
  const { data, width, height } = pen.getImageData(0, 0, source.width, source.height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (right <= left) {
    return null;
  }
  const margin = 8;
  const result = document.createElement("canvas");
  result.width = right - left + margin * 2;
  result.height = bottom - top + margin * 2;
  result.getContext("2d")?.drawImage(source, margin - left, margin - top);
  return result;
}

// ---------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------

export const ACCEPT = {
  image: "image/jpeg,image/png,image/webp,image/heic,image/heif",
  video: "video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm",
  document: ".pdf,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.zip,.jpg,.jpeg,.png,.mp3,.m4a",
  sheet: ".csv,.xlsx,text/csv"
};

/** Botón que abre los archivos o la cámara del teléfono. */
export function FileButton({
  children,
  accept,
  onFiles,
  multiple,
  camera,
  icon = Upload,
  busy,
  disabled,
  variant,
  size,
  wide
}: {
  children: ReactNode;
  accept: string;
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  /** En el teléfono abre directo la cámara de atrás. En la computadora, los archivos. */
  camera?: boolean;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "quiet";
  size?: "sm" | "md" | "lg";
  wide?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button icon={icon} busy={busy} disabled={disabled} variant={variant} size={size} wide={wide} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        {...(camera ? { capture: "environment" as const } : {})}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Se limpia para poder escoger otra vez el mismo archivo.
          event.target.value = "";
          if (files.length > 0) {
            onFiles(files);
          }
        }}
      />
    </>
  );
}

/** Lo mismo, con espacio para soltar archivos encima en la computadora. */
export function FileDrop({ hint, onFiles, ...button }: Parameters<typeof FileButton>[0] & { hint: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cx(styles.drop, over && styles.over)}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length > 0) {
          onFiles(button.multiple ? files : files.slice(0, 1));
        }
      }}
    >
      <span>{hint}</span>
      <FileButton {...button} onFiles={onFiles} />
    </div>
  );
}

/**
 * Prepara una foto antes de subirla. La achica, porque la cámara da 5 MB o más y con mala señal
 * no llegaría, y la dibuja de nuevo, porque el teléfono le guarda adentro el lugar donde se
 * tomó. Si el navegador no la entiende, regresa la original.
 */
export async function shrinkImage(file: File, maxSide = 1600): Promise<File> {
  if (file.type === "image/gif") {
    return file;
  }
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const ratio = Math.min(1, maxSide / Math.max(picture.width, picture.height));
    const isPng = file.type === "image/png";
    if (ratio === 1 && file.size < 400_000 && (isPng || file.type === "image/webp")) {
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * ratio);
    canvas.height = Math.round(picture.height * ratio);
    const pen = canvas.getContext("2d");
    if (pen && !isPng) {
      pen.fillStyle = "#fff";
      pen.fillRect(0, 0, canvas.width, canvas.height);
    }
    pen?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    // PNG conserva lo transparente (logotipos, firmas). Lo demás, en JPG.
    const type = isPng ? "image/png" : "image/jpeg";
    const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));
    // Un PNG que ya cabía puede pesar más dibujado de nuevo.
    if (!drawn || (isPng && ratio === 1 && drawn.size >= file.size)) {
      return file;
    }
    return new File([drawn], file.name.replace(/\.\w+$/, isPng ? ".png" : ".jpg"), { type });
  } catch {
    return file;
  }
}

/** Una imagen que se puede poner, cambiar y quitar: portada, foto, imagen de una pregunta. */
export function ImageField({
  url,
  alt = "",
  ratio = "16 / 9",
  contain,
  onPick,
  onRemove,
  pickLabel = "Subir imagen",
  changeLabel = "Cambiar",
  progress,
  busy,
  disabled
}: {
  url: string | null;
  alt?: string;
  /** Proporción de la vista: "16 / 9", "1 / 1". */
  ratio?: string;
  contain?: boolean;
  /** Ya viene achicada. */
  onPick: (file: File) => void;
  onRemove?: (() => void) | undefined;
  pickLabel?: string;
  changeLabel?: string;
  progress?: number | null;
  busy?: boolean;
  disabled?: boolean;
}) {
  const source = fileUrl(url);
  return (
    <div className={styles.image}>
      <div className={cx(styles.preview, source && styles.filled, contain && styles.contain)} style={{ "--ratio": ratio } as CSSProperties}>
        {source ? <img src={source} alt={alt} /> : <ImageIcon aria-hidden />}
        {busy ? <span className={styles.busy}>{progress ? `Subiendo ${progress}%` : "Subiendo…"}</span> : null}
      </div>
      <Buttons>
        <FileButton
          accept={ACCEPT.image}
          busy={busy ?? false}
          disabled={disabled ?? false}
          onFiles={([file]) => file && void shrinkImage(file).then(onPick)}
        >
          {source ? changeLabel : pickLabel}
        </FileButton>
        {source && onRemove ? (
          <Button variant="quiet" icon={Trash2} disabled={busy || disabled} onClick={onRemove}>
            Quitar
          </Button>
        ) : null}
      </Buttons>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Código QR
// ---------------------------------------------------------------------------

const loadQr = () => import("qrcode");

/** Trae de una vez lo que dibuja el código, para que se vea aunque después no haya señal. */
export function useQrReady() {
  useEffect(() => {
    loadQr().catch(() => undefined);
  }, []);
}

export function Qr({ value, size = 180, label }: { value: string; size?: number; label: string }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void loadQr()
      .then((qr) => qr.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M" }))
      .then((svg) => current && setImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`));
    return () => {
      current = false;
    };
  }, [value]);
  return (
    <span className={styles.qr} data-snug="">
      {image ? <img src={image} alt={label} width={size} height={size} /> : <span style={{ display: "block", width: size, height: size }} />}
    </span>
  );
}
