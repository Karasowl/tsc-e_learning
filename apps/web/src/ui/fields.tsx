"use client";

/**
 * Campos de formulario. Todos reciben el valor y avisan el valor nuevo, sin eventos:
 *
 *   <TextField label="Nombre completo" value={name} onChange={setName} error={fields.name} />
 *   <NumberField label="Tiempo" suffix="min" value={minutes} onChange={setMinutes} min={1} max={240} optional />
 *   <Choice label="¿Quién lo toma?" value={audience} onChange={setAudience} options={[...]} />
 *
 * Lo que no es obligatorio dice "(opcional)". El error sale debajo del campo y se lee en voz alta.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type HTMLInputAutoCompleteAttribute,
  type KeyboardEvent,
  type ReactNode
} from "react";
import { Check as CheckIcon, ChevronDown, CircleAlert, Eye, EyeOff, Search, X, type LucideIcon } from "lucide-react";
import type { IsoDate } from "@/lib/contract";
import { fromDayField, fromMinuteField, toDayField, toMinuteField } from "@/lib/format";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import styles from "./fields.module.css";

type Common = {
  label: ReactNode;
  /** Ayuda debajo del nombre del campo, en una frase. */
  hint?: ReactNode;
  error?: string | undefined;
  optional?: boolean;
  disabled?: boolean;
  /** El nombre se lee en voz alta pero no se ve (filtros, buscadores). */
  hideLabel?: boolean;
  className?: string;
};

type Wired = { id: string; "aria-describedby"?: string; "aria-invalid"?: true; "aria-required"?: true };

/** El nombre, la ayuda y el error alrededor de un campo. Para uno hecho a la medida. */
export function Field({
  label,
  hint,
  error,
  optional,
  hideLabel,
  className,
  group,
  children
}: Common & { group?: boolean; children: (wired: Wired) => ReactNode }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // En un formulario largo, el primer campo que falló puede quedar fuera de la vista.
  useEffect(() => {
    const first = box.current?.closest("form, dialog, main")?.querySelector("[aria-invalid=true]");
    if (error && first && box.current?.contains(first)) {
      box.current.scrollIntoView({ block: "nearest" });
    }
  }, [error]);
  const described = [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ");
  const name = (
    <>
      {label}
      {optional ? <span className={styles.optional}> (opcional)</span> : null}
    </>
  );
  const labelClass = hideLabel ? "sr-only" : styles.label;
  return (
    <div
      ref={box}
      className={cx(styles.field, className)}
      {...(group ? { role: "group", "aria-labelledby": `${id}-l`, ...(described ? { "aria-describedby": described } : {}) } : {})}
    >
      {group ? (
        <span id={`${id}-l`} className={labelClass}>
          {name}
        </span>
      ) : (
        <label htmlFor={id} className={labelClass}>
          {name}
        </label>
      )}
      {hint ? (
        <span id={`${id}-h`} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      {children({
        id,
        ...(described ? { "aria-describedby": described } : {}),
        ...(error ? { "aria-invalid": true } : {}),
        ...(!optional && !group && !hideLabel ? { "aria-required": true } : {})
      })}
      {error ? (
        <span id={`${id}-e`} className={styles.error} role="alert">
          <CircleAlert aria-hidden />
          {error}
        </span>
      ) : null}
    </div>
  );
}

type TextProps = Common & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
  onBlur?: () => void;
};

export function TextField({
  value,
  onChange,
  type = "text",
  icon: Icon,
  inputMode,
  autoComplete = "off",
  autoCapitalize,
  placeholder,
  maxLength = 200,
  autoFocus,
  onBlur,
  onEnter,
  name,
  ...field
}: TextProps & {
  type?: "text" | "email" | "tel" | "url";
  icon?: LucideIcon;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: HTMLInputAutoCompleteAttribute;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  onEnter?: () => void;
  name?: string;
}) {
  return (
    <Field {...field}>
      {(wired) => (
        <span className={cx(styles.box, Icon && styles.withIcon)}>
          {Icon ? <Icon className={styles.leading} aria-hidden /> : null}
          <input
            {...wired}
            className={styles.input}
            type={type}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={field.disabled}
            maxLength={maxLength}
            autoComplete={autoComplete}
            {...(name ? { name } : {})}
            {...(inputMode ? { inputMode } : {})}
            {...(type === "email" || type === "url" ? { autoCapitalize: "none", spellCheck: false } : autoCapitalize ? { autoCapitalize } : {})}
            {...(placeholder ? { placeholder } : {})}
            {...(autoFocus ? { "data-autofocus": true, autoFocus } : {})}
            {...(onBlur ? { onBlur } : {})}
            {...(onEnter
              ? {
                  onKeyDown: (event: KeyboardEvent) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      onEnter();
                    }
                  }
                }
              : {})}
          />
        </span>
      )}
    </Field>
  );
}

export function TextArea({
  value,
  onChange,
  placeholder,
  maxLength = 2000,
  autoFocus,
  onBlur,
  rows = 4,
  ...field
}: TextProps & { rows?: number }) {
  const element = useRef<HTMLTextAreaElement>(null);
  // Crece con lo que se escribe, para no leer por una rendija.
  useEffect(() => {
    const fit = () => {
      const area = element.current;
      if (area) {
        area.style.height = "auto";
        area.style.height = area.scrollHeight > 0 ? `${Math.min(area.scrollHeight + 2, 480)}px` : "auto";
      }
    };
    fit();
    // En una ventana que apenas se abre todavía no mide nada: se vuelve a medir ya a la vista.
    const frame = element.current?.scrollHeight === 0 ? requestAnimationFrame(fit) : 0;
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <Field {...field}>
      {(wired) => (
        <>
          <textarea
            {...wired}
            ref={element}
            className={styles.input}
            rows={rows}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={field.disabled}
            maxLength={maxLength}
            {...(placeholder ? { placeholder } : {})}
            {...(autoFocus ? { "data-autofocus": true, autoFocus } : {})}
            {...(onBlur ? { onBlur } : {})}
          />
          {value.length > maxLength * 0.8 ? (
            <span className={styles.count}>
              {value.length} de {maxLength}
            </span>
          ) : null}
        </>
      )}
    </Field>
  );
}

/** Se puede borrar por completo mientras se escribe: vacío es null. */
export function NumberField({
  value,
  onChange,
  min = 0,
  max,
  decimals = false,
  suffix,
  placeholder,
  ...field
}: Common & {
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  decimals?: boolean;
  suffix?: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const parsed = text.trim() === "" ? null : Number(text.replace(",", "."));
  // Si el valor cambia desde afuera, lo escrito se actualiza.
  if (value !== parsed && !(value === null && Number.isNaN(parsed))) {
    setText(value === null ? "" : String(value));
  }
  const problem =
    parsed !== null && (Number.isNaN(parsed) || parsed < min || (max !== undefined && parsed > max))
      ? max === undefined
        ? `Pon ${min} o más.`
        : `Pon un número del ${min} al ${max}.`
      : undefined;
  return (
    <Field {...field} error={field.error ?? problem}>
      {(wired) => (
        <span className={cx(styles.box, suffix && styles.withEnd)}>
          <input
            {...wired}
            className={styles.input}
            type="text"
            inputMode={decimals ? "decimal" : "numeric"}
            autoComplete="off"
            value={text}
            disabled={field.disabled}
            onChange={(event) => {
              const next = event.target.value.replace(decimals ? /[^\d.,]/g : /\D/g, "").slice(0, 7);
              setText(next);
              const number = next.trim() === "" ? null : Number(next.replace(",", "."));
              onChange(number !== null && Number.isNaN(number) ? null : number);
            }}
            {...(placeholder ? { placeholder } : {})}
          />
          {suffix ? <span className={styles.suffix}>{suffix}</span> : null}
        </span>
      )}
    </Field>
  );
}

export function PasswordField({
  value,
  onChange,
  autoComplete = "current-password",
  autoFocus,
  name = "password",
  ...field
}: Common & {
  value: string;
  onChange: (value: string) => void;
  autoComplete?: "current-password" | "new-password";
  autoFocus?: boolean;
  name?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field {...field}>
      {(wired) => (
        <span className={cx(styles.box, styles.withEnd)}>
          <input
            {...wired}
            className={styles.input}
            type={shown ? "text" : "password"}
            name={name}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={field.disabled}
            autoComplete={autoComplete}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
            {...(autoFocus ? { "data-autofocus": true, autoFocus } : {})}
          />
          <IconButton
            className={styles.trailing}
            icon={shown ? EyeOff : Eye}
            label={shown ? "Ocultar contraseña" : "Ver contraseña"}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          />
        </span>
      )}
    </Field>
  );
}

export type Option<V extends string = string> = { value: V; label: string; disabled?: boolean };

export function SelectField<V extends string>({
  value,
  onChange,
  options,
  empty,
  ...field
}: Common & {
  value: V | "";
  onChange: (value: V) => void;
  options: ReadonlyArray<Option<V>>;
  /** Primera opción sin valor: "Todos", "Escoge un servicio". */
  empty?: string;
}) {
  return (
    <Field {...field}>
      {(wired) => (
        <span className={styles.box}>
          <select
            {...wired}
            className={cx(styles.input, styles.select)}
            value={value}
            disabled={field.disabled}
            onChange={(event) => onChange(event.target.value as V)}
          >
            {empty !== undefined ? <option value="">{empty}</option> : null}
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown className={styles.arrow} aria-hidden />
        </span>
      )}
    </Field>
  );
}

/** Un día. `edge="end"` guarda el último minuto de ese día: así se ponen los plazos. */
export function DateField({
  value,
  onChange,
  edge = "start",
  min,
  max,
  ...field
}: Common & {
  value: IsoDate | null;
  onChange: (value: IsoDate | null) => void;
  edge?: "start" | "end";
  min?: IsoDate;
  max?: IsoDate;
}) {
  return (
    <Field {...field}>
      {(wired) => (
        <input
          {...wired}
          className={styles.input}
          type="date"
          value={toDayField(value)}
          disabled={field.disabled}
          onChange={(event) => onChange(fromDayField(event.target.value, edge))}
          {...(min ? { min: toDayField(min) } : {})}
          {...(max ? { max: toDayField(max) } : {})}
        />
      )}
    </Field>
  );
}

export function DateTimeField({
  value,
  onChange,
  min,
  ...field
}: Common & { value: IsoDate | null; onChange: (value: IsoDate | null) => void; min?: IsoDate }) {
  return (
    <Field {...field}>
      {(wired) => (
        <input
          {...wired}
          className={styles.input}
          type="datetime-local"
          value={toMinuteField(value)}
          disabled={field.disabled}
          onChange={(event) => onChange(fromMinuteField(event.target.value))}
          {...(min ? { min: toMinuteField(min) } : {})}
        />
      )}
    </Field>
  );
}

/** Espera a que se deje de escribir antes de buscar. */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  wait = 300,
  autoFocus,
  className
}: {
  value: string;
  onChange: (value: string) => void;
  /** Qué se busca. Se lee en voz alta. */
  label: string;
  placeholder?: string;
  wait?: number;
  autoFocus?: boolean;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef(value);
  const latest = useRef(onChange);
  latest.current = onChange;
  const clear = () => {
    setText("");
    input.current?.focus();
  };
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  useEffect(() => {
    const next = text.trim();
    if (next === sent.current) {
      return;
    }
    const timer = setTimeout(() => {
      sent.current = next;
      latest.current(next);
    }, wait);
    return () => clearTimeout(timer);
  }, [text, wait]);
  return (
    <span className={cx(styles.box, styles.withIcon, text && styles.withEnd, className)} role="search">
      <Search className={styles.leading} aria-hidden />
      <input
        ref={input}
        className={styles.input}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={text}
        onChange={(event) => setText(event.target.value)}
        {...(autoFocus ? { "data-autofocus": true, autoFocus } : {})}
      />
      {text ? <IconButton className={styles.trailing} icon={X} label="Borrar búsqueda" onClick={clear} /> : null}
    </span>
  );
}

type ToggleProps = {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
};

export const Check = (props: ToggleProps) => <Toggle {...props} />;
/** Para lo que se enciende y se apaga. */
export const Switch = (props: ToggleProps) => <Toggle {...props} isSwitch />;

function Toggle({ label, hint, checked, onChange, disabled, className, isSwitch }: ToggleProps & { isSwitch?: boolean }) {
  return (
    <label className={cx(styles.check, disabled && styles.off, className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        {...(isSwitch ? { role: "switch", className: styles.switch } : {})}
      />
      <span>
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}

export type ChoiceOption<V extends string = string> = {
  value: V;
  label: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  disabled?: boolean;
};

/** Una opción de varias, cada una con su explicación a la vista. */
export function Choice<V extends string>({
  value,
  onChange,
  options,
  columns = 1,
  ...field
}: Common & {
  value: V | null;
  onChange: (value: V) => void;
  options: ReadonlyArray<ChoiceOption<V>>;
  columns?: 1 | 2 | 3;
}) {
  const name = useId();
  return (
    <Field {...field} group>
      {() => (
        <div className={cx(styles.choices, columns === 2 && styles.two, columns === 3 && styles.three)}>
          {options.map(({ value: own, label, hint, icon: Icon, disabled }) => (
            <label key={own} className={styles.choice}>
              <input
                type="radio"
                name={name}
                checked={value === own}
                disabled={field.disabled || disabled}
                onChange={() => onChange(own)}
              />
              <span>
                <strong>{label}</strong>
                {hint ? <small>{hint}</small> : null}
              </span>
              {Icon ? <Icon aria-hidden /> : null}
            </label>
          ))}
        </div>
      )}
    </Field>
  );
}

/** Opciones cortas que se prenden y se apagan. */
export function Chips<V extends string>({
  value,
  onChange,
  options,
  single,
  ...field
}: Common & {
  value: readonly V[];
  onChange: (value: V[]) => void;
  options: ReadonlyArray<Option<V>>;
  /** Solo una a la vez. */
  single?: boolean;
}) {
  return (
    <Field {...field} group>
      {() => (
        <div className={styles.chips}>
          {options.map((option) => {
            const on = value.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                className={styles.chip}
                aria-pressed={on}
                disabled={field.disabled || option.disabled}
                onClick={() =>
                  onChange(single ? [option.value] : on ? value.filter((item) => item !== option.value) : [...value, option.value])
                }
              >
                {on ? <CheckIcon aria-hidden /> : null}
                {option.label}
              </button>
            );
          })}
        </div>
      )}
    </Field>
  );
}

/** Lista de textos cortos que se van agregando con Enter: temas, objetivos, correos. */
export function TagsField({
  value,
  onChange,
  placeholder,
  max = 20,
  maxLength = 120,
  separator = /[\n;]+/,
  check,
  onPending,
  ...field
}: Common & {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  max?: number;
  maxLength?: number;
  /** Con qué se separan varios pegados juntos. */
  separator?: RegExp;
  /** Regresa qué está mal, o null. */
  check?: (text: string) => string | null;
  /** Dice si quedó algo escrito sin agregar, para no guardar sin ello. */
  onPending?: (pending: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const write = (next: string) => {
    setText(next);
    onPending?.(next.trim() !== "");
  };
  const add = (raw: string) => {
    const items = raw
      .split(separator)
      .map((item) => item.trim())
      .filter(Boolean);
    const next = [...new Set([...value, ...items])];
    const wrong = items.map((item) => check?.(item) ?? null).find(Boolean) ?? (next.length > max ? `Son ${max} como máximo.` : null);
    setProblem(wrong);
    if (wrong || items.length === 0) {
      return;
    }
    onChange(next);
    write("");
  };
  return (
    <Field {...field} error={problem ?? field.error}>
      {(wired) => (
        <>
          {value.length > 0 ? (
            <ul className={styles.tags}>
              {value.map((item) => (
                <li key={item} className={styles.tag}>
                  <span>{item}</span>
                  <button type="button" aria-label={`Quitar ${item}`} onClick={() => onChange(value.filter((other) => other !== item))}>
                    <X size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {value.length < max ? (
            <span className={styles.box} style={{ gap: 8 }}>
              <input
                {...wired}
                className={styles.input}
                value={text}
                disabled={field.disabled}
                maxLength={maxLength}
                enterKeyHint="done"
                autoComplete="off"
                onChange={(event) => {
                  write(event.target.value);
                  setProblem(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    add(text);
                  }
                }}
                onBlur={() => add(text)}
                {...(placeholder ? { placeholder } : {})}
              />
              <Button onClick={() => add(text)} disabled={!text.trim()}>
                Agregar
              </Button>
            </span>
          ) : null}
        </>
      )}
    </Field>
  );
}
