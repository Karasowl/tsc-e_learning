"use client";

/**
 * Comprobar una constancia. La abre un cliente con el papel en la mano o con la cámara en el
 * código QR. Primero el veredicto, después de quién es. Que no se haya podido consultar nunca
 * se confunde con que la constancia no valga.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BadgeCheck, Ban, CalendarX, CloudOff, RotateCw, SearchX, type LucideIcon } from "lucide-react";
import type { ApiProblem } from "@/lib/api";
import { whenBackOnline } from "@/lib/connection";
import type { CertificateCheck } from "@/lib/contract";
import { useApi, type Loadable } from "@/lib/data";
import { dateLong, listText, plural } from "@/lib/format";
import { navigate, useParams, useTitle } from "@/lib/router";
import { Bones, Button, cx, Facts, TextField } from "@/ui";
import { Door, DoorHead } from "./Door";
import { supportName, usePublicInfo } from "./Support";
import styles from "./verify.module.css";

export default function Verify() {
  const { code = "" } = useParams<"code">();
  const check = useApi<CertificateCheck>(code ? `/certificates/verify/${encodeURIComponent(code)}` : null);
  const { data, reload, problem } = check;
  const certificate = data?.certificate;
  const offline = problem?.offline ?? false;
  useEffect(() => (offline ? whenBackOnline(() => void reload()) : undefined), [offline, reload]);
  return (
    <Door width={certificate ? 960 : 600}>
      {code ? (
        <div className={cx(styles.answer, certificate && styles.found)} aria-live="polite">
          <Answer check={check} code={code} />
        </div>
      ) : (
        <DoorHead title="Comprobar una constancia">
          Te decimos si la emitió TSC y si todavía vale. También puedes apuntar la cámara de tu teléfono a su código QR.
        </DoorHead>
      )}
      <Ask code={code} wrong={data?.result === "NOT_FOUND"} onRepeat={() => void reload()} />
    </Door>
  );
}

function Answer({ check, code }: { check: Loadable<CertificateCheck>; code: string }) {
  const { data: info } = usePublicInfo();
  const { data, problem } = check;
  const certificate = data?.certificate;
  useTitle(certificate ? `Constancia de ${certificate.personName}` : "Comprobar constancia");

  if (!data) {
    return problem ? <Unknown problem={problem} busy={check.refreshing} onRetry={() => void check.reload()} /> : <Bones rows={3} height={64} />;
  }
  if (data.result === "REVOKED") {
    return (
      <Verdict icon={Ban} tone="bad" title="Constancia revocada">
        TSC la canceló y ya no tiene valor. Si alguien te la presentó, avísale a {supportName(info?.support)}.
      </Verdict>
    );
  }
  if (!certificate) {
    return (
      <Verdict icon={SearchX} tone="none" title="Esa constancia no existe">
        TSC no tiene ninguna con <b className={styles.typed}>{code}</b>. Compara cada letra con el papel. Si está igual, no la emitió TSC.
      </Verdict>
    );
  }
  const { personName, courseTitle, issuedAt, validUntil, folio, hours, topics, signatories } = certificate;
  return (
    <>
      {data.result === "VALID" ? (
        <Verdict icon={BadgeCheck} tone="ok" title="Constancia válida">
          La emitió TSC y está vigente.
        </Verdict>
      ) : (
        <Verdict icon={CalendarX} tone="warn" title="Constancia vencida">
          La emitió TSC, pero ya no está vigente{validUntil ? `. Valió hasta el ${dateLong(validUntil)}` : ""}.
        </Verdict>
      )}
      <div className={styles.whose}>
        <h2>{personName}</h2>
        <p className={styles.course}>Acreditó {courseTitle}</p>
        <Facts
          items={[
            ["Emitida", dateLong(issuedAt)],
            [data.result === "VALID" ? "Vale hasta" : "Valió hasta", validUntil ? dateLong(validUntil) : "No caduca"],
            ["Folio", <span key="folio" className="mono">{folio}</span>],
            ["Duración", hours ? plural(hours, "hora", "horas") : null]
          ]}
        />
        {topics.length > 0 ? <p>Temas: {listText(topics, 8)}.</p> : null}
        {signatories.length > 0 ? <p>Firman: {listText(signatories.map((person) => person.name))}.</p> : null}
        <p className={styles.tip}>Revisa que el nombre y el folio sean los mismos que en la constancia que te enseñaron.</p>
      </div>
    </>
  );
}

function Verdict({ icon: Icon, tone, title, children }: { icon: LucideIcon; tone: "ok" | "warn" | "bad" | "none"; title: string; children: ReactNode }) {
  return (
    <div className={cx(styles.verdict, styles[tone])}>
      <Icon aria-hidden />
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

/** Sin respuesta no hay veredicto: ni color ni palabra que se parezca a uno. */
function Unknown({ problem, busy, onRetry }: { problem: ApiProblem; busy: boolean; onRetry: () => void }) {
  return (
    <>
      <DoorHead icon={CloudOff} title="No pudimos consultarla">
        Todavía no sabemos si vale. {problem.message}
      </DoorHead>
      {problem.status === 429 ? null : (
        <Button variant="primary" size="lg" wide icon={RotateCw} busy={busy} onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </>
  );
}

/** De una dirección pegada queda el código. Espacios y puntos se vuelven guiones, como en el papel. */
const readCode = (typed: string) =>
  (/\/verificar\/([^/?#\s]+)/i.exec(typed)?.[1] ?? typed).replace(/[^\p{L}\d_]+/gu, "-").replace(/^-+|-+$/g, "");

function Ask({ code, wrong, onRepeat }: { code: string; wrong: boolean; onRepeat: () => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  // Si no existe, lo escrito se queda para corregirlo.
  const value = typed ?? (wrong ? code : "");
  return (
    <form
      noValidate
      className={cx(styles.ask, code && styles.another)}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        const next = readCode(value);
        setMissing(!next);
        if (next === code) {
          onRepeat();
        } else if (next) {
          void navigate(`/verificar/${encodeURIComponent(next)}`);
        }
      }}
    >
      {code ? <h2>{wrong ? "Corregir el código" : "Comprobar otra"}</h2> : null}
      <TextField
        label="Código o folio de la constancia"
        hint="El folio está debajo del código QR. El código, al pie de la hoja."
        autoCapitalize="characters"
        maxLength={300}
        value={value}
        onChange={(next) => {
          setTyped(next);
          setMissing(false);
        }}
        {...(missing ? { error: "Escribe el código o el folio." } : {})}
      />
      <Button type="submit" variant={code ? "secondary" : "primary"} size="lg" wide>
        Comprobar
      </Button>
    </form>
  );
}
