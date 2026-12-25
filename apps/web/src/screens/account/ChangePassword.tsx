"use client";

/** Entró con una contraseña temporal: antes de seguir, pone la suya. La raíz de la app lo lleva después a donde iba. */
import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/data";
import { checkPush } from "@/lib/push";
import { keepMe, keepToken, useMe } from "@/lib/session";
import { logOut } from "@/shell/account";
import { Button, PasswordField } from "@/ui";
import styles from "./access-link.module.css";
import { Door, DoorHead } from "./Door";
import { check, KeepWith, LooseProblem, shortPassword, useCorrection } from "./forms";

export default function ChangePassword() {
  const me = useMe();
  const [password, setPassword] = useState("");
  const save = useAction(
    async () => {
      check({ newPassword: shortPassword(password) });
      return api.post<{ token: string }>("/me/password", { newPassword: password });
    },
    {
      inline: true,
      ok: "Listo. Esta es tu contraseña de ahora en adelante.",
      onDone: ({ token }) => {
        keepToken(token);
        keepMe({ ...me, mustChangePassword: false, hasPassword: true });
        void checkPush();
      }
    }
  );
  const form = useCorrection<HTMLFormElement>(save.problem);
  return (
    <Door>
      <DoorHead icon={KeyRound} title="Elige tu contraseña">
        La que usaste es temporal y alguien más la conoce. Cámbiala por una que solo tú sepas para seguir.
      </DoorHead>
      <form
        ref={form}
        method="post"
        noValidate
        className={styles.form}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save.run();
        }}
      >
        <KeepWith identifier={me.employeeCode ?? me.phone ?? me.email ?? ""} />
        <PasswordField
          label="Tu contraseña nueva"
          hint="8 letras o números, o más."
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={save.fields.newPassword}
        />
        <LooseProblem of={save.problem} />
        <Button type="submit" variant="primary" size="lg" wide busy={save.busy}>
          Guardar y seguir
        </Button>
      </form>
      <Button variant="quiet" wide onClick={() => void logOut()}>
        Salir
      </Button>
    </Door>
  );
}
