"use client";

/** El enlace que le mandaron: activa la cuenta por primera vez o pone una contraseña nueva. */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CloudOff, KeyRound, Link2Off, RotateCw, TimerOff } from "lucide-react";
import { api, type ApiProblem } from "@/lib/api";
import { whenBackOnline } from "@/lib/connection";
import type { AccessLinkInfo, Session } from "@/lib/contract";
import { useAction, useApi, type Action, type Loadable } from "@/lib/data";
import { firstName, phoneText } from "@/lib/format";
import { navigate, useParams, usePlace } from "@/lib/router";
import { closeSession, useSessionState } from "@/lib/session";
import { homeOf } from "@/routes";
import { Bones, Button, Callout, PasswordField, TextField } from "@/ui";
import styles from "./access-link.module.css";
import { Door, DoorHead } from "./Door";
import { check, KeepWith, LooseProblem, shortPassword, useCorrection } from "./forms";
import { useSharedPhone } from "./SharedPhone";
import { SupportButton, usePublicInfo } from "./Support";

type Activation = { password: string; phone?: string };

const isDead = ({ code }: ApiProblem) => code === "USED" || code === "EXPIRED" || code === "NOT_FOUND";

export default function AccessLink() {
  const { token } = useParams<"token">();
  const path = `/auth/invitation/${encodeURIComponent(token)}`;
  const link = useApi<AccessLinkInfo>(path);
  const shared = useSharedPhone();
  const activate = useAction(
    async (input: Activation) => {
      check({ password: shortPassword(input.password) });
      return api.post<Session>(`${path}/activate`, { ...input, shared: shared.shared });
    },
    {
      inline: true,
      onDone: (session) => {
        // Si estaba abierta la cuenta de otra persona, primero se cierra bien.
        closeSession();
        shared.open(session);
        void navigate(homeOf(session.user), { replace: true });
      }
    }
  );

  // El enlace se pudo usar o vencer en lo que se llenaba: entonces manda lo que contestó al guardar.
  if (activate.problem && isDead(activate.problem)) {
    return <Unusable problem={activate.problem} link={link} />;
  }
  if (link.data) {
    return <NewPassword info={link.data} activate={activate} shared={shared.field} />;
  }
  if (link.problem) {
    return <Unusable problem={link.problem} link={link} />;
  }
  return (
    <Door>
      <Bones rows={3} height={56} />
    </Door>
  );
}

function NewPassword({ info, activate, shared }: { info: AccessLinkInfo; activate: Action<[Activation], Session>; shared: ReactNode }) {
  const { me } = useSessionState();
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const form = useCorrection<HTMLFormElement>(activate.problem);
  const isNew = info.purpose === "ACTIVATION";
  return (
    <Door>
      <DoorHead title={`Hola, ${firstName(info.name)}`}>
        {isNew ? "Elige tu contraseña y empieza tu capacitación." : "Elige una contraseña nueva para volver a entrar."}
      </DoorHead>
      {me && me.name !== info.name ? (
        <Callout>Aquí está abierta la cuenta de {me.name}. Al terminar se cierra y entras tú.</Callout>
      ) : null}
      <form
        ref={form}
        method="post"
        noValidate
        className={styles.form}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void activate.run({ password, ...(phone.trim() ? { phone } : {}) });
        }}
      >
        <p className={styles.identity}>
          <span>Siempre vas a entrar con</span>
          <strong>{/^\d{10}$/.test(info.identifier) ? phoneText(info.identifier) : info.identifier}</strong>
        </p>
        <KeepWith identifier={info.identifier} />
        <PasswordField
          label="Tu contraseña nueva"
          hint="8 letras o números, o más. Que solo tú la sepas."
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={activate.fields.password}
        />
        {info.hasPhone ? null : (
          <TextField
            label="Tu celular"
            optional
            hint="Con él también puedes entrar."
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            maxLength={20}
            value={phone}
            onChange={setPhone}
            error={activate.fields.phone}
          />
        )}
        {shared}
        <LooseProblem of={activate.problem} />
        <Button type="submit" variant="primary" size="lg" wide busy={activate.busy}>
          {isNew ? "Activar mi cuenta" : "Guardar y entrar"}
        </Button>
      </form>
    </Door>
  );
}

/** Cada causa con su pantalla: qué pasó y cuál es la salida. */
function Unusable({ problem, link }: { problem: ApiProblem; link: Loadable<AccessLinkInfo> }) {
  const { me } = useSessionState();
  const { data: info } = usePublicInfo();
  const { reload } = link;
  useEffect(() => (problem.offline ? whenBackOnline(() => void reload()) : undefined), [problem.offline, reload]);
  // El de recuperar lo pidió ella misma y puede pedir otro. El de activar solo se lo puede dar el personal.
  const canAskAgain = usePlace().path.startsWith("/recuperar/");
  const askSupport = (
    <SupportButton
      support={info?.support}
      wide
      label="Pedir otro enlace por WhatsApp"
      message="Hola. Mi enlace para entrar a la plataforma de capacitación no sirve y necesito otro."
    />
  );
  const leave = me ? (
    <Button variant="quiet" wide href={homeOf(me)}>
      Ir a mi cuenta
    </Button>
  ) : (
    <Button variant="quiet" wide href="/entrar">
      Ir a la entrada
    </Button>
  );

  if (problem.code === "USED") {
    return (
      <Door>
        <DoorHead icon={KeyRound} tone="ok" title="Este enlace ya se usó">
          Cada enlace sirve una sola vez. Entra con la contraseña que elegiste.
        </DoorHead>
        <Button variant="primary" size="lg" wide href={me ? homeOf(me) : "/entrar"}>
          {me ? "Ir a mi cuenta" : "Ir a la entrada"}
        </Button>
        <Button variant="quiet" wide href="/recuperar">
          No recuerdo mi contraseña
        </Button>
      </Door>
    );
  }
  if (problem.code === "EXPIRED") {
    return (
      <Door>
        <DoorHead icon={TimerOff} tone="warn" title="Este enlace ya venció">
          {canAskAgain ? "Por seguridad duran poco tiempo. Pide otro y ábrelo en cuanto te llegue." : "Por seguridad duran unos días. Pide otro a quien te lo mandó."}
        </DoorHead>
        {canAskAgain ? (
          <Button variant="primary" size="lg" wide href="/recuperar">
            Pedir otro enlace
          </Button>
        ) : (
          askSupport
        )}
        {leave}
      </Door>
    );
  }
  if (problem.status === 404) {
    return (
      <Door>
        <DoorHead icon={Link2Off} tone="bad" title="Este enlace no existe">
          Tal vez se cortó al copiarlo. Ábrelo completo desde el mensaje que te mandaron o pide otro.
        </DoorHead>
        {askSupport}
        {leave}
      </Door>
    );
  }
  return (
    <Door>
      <DoorHead icon={CloudOff} title={problem.offline ? "No hay señal" : "No pudimos abrir tu enlace"}>
        {problem.offline ? "Tu enlace sigue sirviendo. En cuanto vuelva la señal lo abrimos aquí mismo." : problem.message}
      </DoorHead>
      <Button variant="primary" size="lg" wide icon={RotateCw} busy={link.refreshing} onClick={() => void reload()}>
        Reintentar
      </Button>
    </Door>
  );
}
