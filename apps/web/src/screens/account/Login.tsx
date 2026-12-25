"use client";

/**
 * La entrada. Lo urgente es el formulario, que cabe completo en el teléfono con el teclado
 * abierto. Lo demás va debajo y no lo empuja.
 */
import { useState, type FormEvent } from "react";
import { BadgeCheck, Download, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import type { LoginInput, Session } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { useSessionState, type SessionState } from "@/lib/session";
import { Button, Callout, PasswordField, TextField } from "@/ui";
import { Shield } from "@/shell/brand";
import { Door, DoorHead } from "./Door";
import { check, LooseProblem, useCorrection } from "./forms";
import { GoogleButton } from "./GoogleButton";
import { useHere } from "./here";
import { useInstallGuide } from "./InstallGuide";
import styles from "./login.module.css";
import { useSharedPhone } from "./SharedPhone";
import { SupportButton, usePublicInfo } from "./Support";

export default function Login() {
  const { ended } = useSessionState();
  const { data: info } = usePublicInfo();
  const { state: installState, start: startInstall, guide } = useInstallGuide();
  const phone = useSharedPhone();
  const withKeyboard = useMedia("(pointer: fine)");
  const here = useHere();
  const [typed, setTyped] = useState({ identifier: "", password: "" });

  const login = useAction(
    async (input: LoginInput) => {
      check({
        identifier: !input.identifier && "Escribe tu correo, tu celular o tu número de empleado.",
        password: !input.password && "Escribe tu contraseña."
      });
      return api.post<Session>("/auth/login", input);
    },
    { inline: true, onDone: phone.open }
  );
  const google = useAction((credential: string) => api.post<Session>("/auth/google", { credential, shared: phone.shared }), {
    inline: true,
    onDone: phone.open
  });
  const problem = login.problem ?? google.problem;
  const form = useCorrection<HTMLFormElement>(problem, login.problem?.status === 401 ? "password" : undefined);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    google.clear();
    // Se lee del formulario: hay teléfonos que ponen la contraseña guardada sin avisarle a la página.
    const data = new FormData(event.currentTarget);
    const next = { identifier: String(data.get("identifier")).trim(), password: String(data.get("password")) };
    setTyped(next);
    void login.run({ ...next, shared: phone.shared });
  };

  return (
    <div className={styles.entrance}>
      <div className={styles.brand}>
        <Shield height={148} />
        <p>Tus cursos, tus exámenes y tus constancias en un solo lugar.</p>
      </div>
      <Door>
        <DoorHead title="Entra a tu cuenta" />
        <Ended why={ended} />
        {installState === "inside" ? (
          <Callout
            icon={ExternalLink}
            title="Estás dentro de otra app"
            action={
              <Button size="sm" onClick={startInstall}>
                Ver cómo
              </Button>
            }
          >
            Ábrela en tu navegador para que tu sesión no se pierda.
          </Callout>
        ) : null}
        <form ref={form} method="post" noValidate className={styles.form} onSubmit={submit}>
          <TextField
            label="Correo, celular o número de empleado"
            name="identifier"
            autoComplete="username"
            autoCapitalize="none"
            value={typed.identifier}
            onChange={(identifier) => setTyped({ ...typed, identifier })}
            maxLength={160}
            autoFocus={withKeyboard}
            error={login.fields.identifier}
          />
          <PasswordField
            label="Contraseña"
            value={typed.password}
            onChange={(password) => setTyped({ ...typed, password })}
            error={login.fields.password}
          />
          {phone.field}
          <LooseProblem
            of={problem}
            action={
              problem?.code === "DISABLED" ? (
                <SupportButton
                  support={info?.support}
                  variant="secondary"
                  label="Escribir por WhatsApp"
                  message="Hola. Mi cuenta de la plataforma de capacitación está suspendida y necesito volver a entrar."
                />
              ) : null
            }
          />
          <Button type="submit" variant="primary" size="lg" wide busy={login.busy || google.busy}>
            Entrar
          </Button>
        </form>
        <Button variant="quiet" wide href="/recuperar">
          No puedo entrar
        </Button>
        {info?.googleClientId ? <GoogleButton clientId={info.googleClientId} onCredential={(credential) => void google.run(credential)} /> : null}
        <div className={styles.more}>
          <Button variant="quiet" icon={BadgeCheck} href="/verificar">
            Comprobar una constancia
          </Button>
          <SupportButton support={info?.support} variant="quiet" message="Hola. Necesito ayuda para entrar a la plataforma de capacitación." />
          {installState === "ready" || installState === "ios" ? (
            <Button variant="quiet" icon={Download} onClick={startInstall}>
              Instalar la app en {here}
            </Button>
          ) : null}
        </div>
      </Door>
      {guide}
    </div>
  );
}

/** Si la sesión se cerró sola, dice por qué. */
function Ended({ why }: { why: SessionState["ended"] }) {
  if (why === "expired") {
    return (
      <Callout title="Tu sesión se cerró">Pasó mucho tiempo, cambió tu contraseña o te dieron permisos nuevos. Entra otra vez y sigues donde te quedaste.</Callout>
    );
  }
  if (why === "idle") {
    return <Callout title="Cerramos la sesión anterior">Pasaron 20 minutos sin uso. Entra con tu cuenta.</Callout>;
  }
  return null;
}
