"use client";

/** Lo que se repite en las pantallas de clientes, servicios y reportes. */
import type { ReactNode } from "react";
import { FileText, Mail, MailCheck, MailWarning, MessageCircle, Phone } from "lucide-react";
import type { ClientReportRow, SiteOrdersState } from "@/lib/contract";
import { dateBrief, normalize } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { Button, Chips, IconButton, IconTile, ListItem, Pill, Row, SITE_ORDERS, TextField } from "@/ui";
import { periodText, phoneLinks } from "./words";
import styles from "./clients.module.css";

/** Si caben dos columnas junto al menú. Con menos ancho, la principal queda hecha una tira. */
export const useBeside = () => useMedia("(min-width: 1200px)");

/** Un nombre y su dato debajo, para la columna principal de una tabla. */
export const Named = ({ children, detail, end }: { children: ReactNode; detail?: ReactNode; end?: ReactNode }) => (
  <span className={styles.named}>
    <strong>{children}</strong>
    {detail ? <small>{detail}</small> : null}
    {end}
  </span>
);

/**
 * Llamar, escribir por WhatsApp y mandar correo. Solo sale lo que se puede. En una lista: `icons`
 * los deja sin texto, y `plain` sin el verde, que repetido en cada renglón gana más que el nombre.
 * Lo de adentro son otros botones que van junto a estos.
 */
export function ContactButtons({
  name,
  phone,
  email = null,
  icons,
  plain,
  children
}: {
  name: string;
  phone: string | null;
  email?: string | null;
  icons?: boolean;
  plain?: boolean;
  children?: ReactNode;
}) {
  const links = phone ? phoneLinks(phone) : null;
  const ways = [
    links && { icon: Phone, text: "Llamar", label: `Llamar a ${name}`, href: links.call },
    links?.whatsapp ? { icon: MessageCircle, text: "WhatsApp", label: `Escribirle a ${name} por WhatsApp`, href: links.whatsapp } : null,
    email ? { icon: Mail, text: "Correo", label: `Mandarle un correo a ${name}`, href: `mailto:${email}` } : null
  ].filter((way) => way !== null);
  return icons ? (
    <Row gap={2} tight>
      {ways.map(({ icon, label, href }) => (
        <IconButton key={label} boxed icon={icon} label={label} href={href} />
      ))}
      {children}
    </Row>
  ) : (
    <div className={styles.contactButtons}>
      {ways.map(({ icon, text, label, href }) => (
        <Button
          key={label}
          icon={icon}
          href={href}
          aria-label={label}
          variant={text === "WhatsApp" && !plain ? "whatsapp" : "secondary"}
          target={text === "WhatsApp" ? "_blank" : undefined}
        >
          {text}
        </Button>
      ))}
      {children}
    </div>
  );
}

/** Las consignas de un servicio, cuando la columna o el apartado ya dice que son consignas. */
const ORDERS: Record<SiteOrdersState, string> = { MISSING: "Sin escribir", DRAFT: "En borrador", PUBLISHED: "Al día" };
export const OrdersPill = ({ of }: { of: SiteOrdersState }) => (
  <Pill tone={SITE_ORDERS[of].tone} icon={SITE_ORDERS[of].icon}>
    {ORDERS[of]}
  </Pill>
);

/** Si el reporte ya se le mandó al cliente. */
export const SentPill = ({ of }: { of: Pick<ClientReportRow, "sentAt"> }) =>
  of.sentAt ? (
    <Pill tone="ok" icon={MailCheck}>
      Mandado
    </Pill>
  ) : (
    <Pill tone="warn" icon={MailWarning}>
      Sin mandar
    </Pill>
  );

export function ReportItem({ report }: { report: ClientReportRow }) {
  return (
    <ListItem
      start={<IconTile icon={FileText} tone={report.sentAt ? "neutral" : "warn"} />}
      title={report.title}
      detail={
        <>
          {`Periodo ${periodText(report.from, report.to)}`}
          <br />
          {`Hecho el ${dateBrief(report.createdAt)}${report.createdByName ? ` por ${report.createdByName}` : ""}`}
        </>
      }
      status={<SentPill of={report} />}
      href={`/gestion/reportes/clientes/${report.id}`}
    />
  );
}

/** Texto libre con lo que ya se ha escrito antes a un toque, para no escribir lo mismo de tres maneras. */
export function SuggestField({
  options,
  value,
  onChange,
  label,
  ...field
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  error?: string | undefined;
  maxLength: number;
  placeholder?: string;
}) {
  const typed = normalize(value);
  const exact = options.find((option) => normalize(option) === typed);
  const near = options.filter((option) => !typed || exact || normalize(option).includes(typed)).slice(0, 8);
  return (
    <div className={styles.suggest}>
      <TextField label={label} value={value} onChange={onChange} optional autoCapitalize="sentences" {...field} />
      {near.length > 0 ? (
        <Chips
          label={`${label}, lo que ya se usa`}
          hideLabel
          value={exact ? [exact] : []}
          options={near.map((option) => ({ value: option, label: option }))}
          onChange={(next) => onChange(next.at(-1) ?? "")}
        />
      ) : null}
    </div>
  );
}

/** Los textos de una lista, sin repetir los que solo cambian en acentos o mayúsculas. */
export const unique = (texts: Array<string | null | undefined>): string[] => [
  ...new Map(texts.flatMap((text) => (text?.trim() ? [[normalize(text), text.trim()] as const] : []))).values()
];
