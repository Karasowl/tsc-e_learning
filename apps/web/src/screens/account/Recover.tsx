"use client";

/**
 * No puedo entrar. La API contesta igual exista o no la cuenta, así que aquí nunca se dice si
 * el correo salió: se explican las dos salidas, porque muchos no tienen correo registrado.
 */
import { useState, type FormEvent } from "react";
import { MailCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { Ok } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { BackLink, Button, TextField } from "@/ui";
import { Door, DoorHead } from "./Door";
import { check, LooseProblem, useCorrection } from "./forms";
import styles from "./recover.module.css";
import { SupportButton, supportName, usePublicInfo } from "./Support";

export default function Recover() {
  const [identifier, setIdentifier] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const recover = useAction(
    async (typed: string) => {
      check({ identifier: !typed && "Escribe tu correo, tu celular o tu número de empleado." });
      await api.post<Ok>("/auth/recover", { identifier: typed });
      return typed;
    },
    { inline: true, onDone: setSent }
  );
  const form = useCorrection<HTMLFormElement>(recover.problem);

  if (sent) {
    return (
      <Door>
        <DoorHead icon={MailCheck} title="Revisa tu correo" fresh>
          Si <b className={styles.typed}>{sent}</b> {sent.includes("@") ? "está registrado" : "tiene un correo registrado"}, en unos minutos te llega un
          enlace para elegir tu contraseña. Sirve durante una hora.
        </DoorHead>
        <p className={styles.soft}>¿No lo ves? Búscalo también en correo no deseado.</p>
        <OtherWay typed={sent} />
        <div className={styles.end}>
          <Button wide href="/entrar">
            Volver a la entrada
          </Button>
          <Button variant="quiet" wide onClick={() => setSent(null)}>
            Escribir otro dato
          </Button>
        </div>
      </Door>
    );
  }
  return (
    <Door>
      <BackLink href="/entrar" label="Volver a la entrada" />
      <DoorHead title="¿No puedes entrar?">Elige una contraseña nueva con un enlace. Hay dos formas de recibirlo.</DoorHead>
      <form
        ref={form}
        method="post"
        noValidate
        className={styles.way}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void recover.run(identifier.trim());
        }}
      >
        <h2>Si tienes correo registrado</h2>
        <TextField
          label="Tu correo, celular o número de empleado"
          name="identifier"
          autoComplete="username"
          autoCapitalize="none"
          maxLength={160}
          value={identifier}
          onChange={setIdentifier}
          error={recover.fields.identifier}
        />
        <LooseProblem of={recover.problem} />
        <Button type="submit" variant="primary" size="lg" wide busy={recover.busy}>
          Mandarme el enlace
        </Button>
      </form>
      <OtherWay typed={identifier.trim()} />
    </Door>
  );
}

/** La salida de quien no tiene correo. Con lo que escribió, quien ayuda lo encuentra más rápido. */
function OtherWay({ typed }: { typed: string }) {
  const { data: info } = usePublicInfo();
  return (
    <section className={styles.way}>
      <h2>Si no tienes correo</h2>
      <p className={styles.soft}>Pídele tu enlace a tu supervisor o a {supportName(info?.support)}. Te lo mandan por WhatsApp y lo abres en tu teléfono.</p>
      <SupportButton
        support={info?.support}
        wide
        label="Pedir mi enlace por WhatsApp"
        message={`Hola. No puedo entrar a la plataforma de capacitación y necesito mi enlace.${typed ? ` Entro con: ${typed}` : ""}`}
      />
    </section>
  );
}
