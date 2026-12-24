"use client";

/** Quién eres para TSC. Lo que la persona no puede cambiar dice a quién pedírselo. */
import { useRef, useState } from "react";
import { Camera, Images, LogOut, RotateCw } from "lucide-react";
import { api, upload } from "@/lib/api";
import type { Me } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { can, isStaff, isSuperAdmin, keepMe, useMe } from "@/lib/session";
import { logOut } from "@/shell/account";
import { ACCEPT, Avatar, Button, Buttons, Card, Dialog, Facts, FileButton, Problem, ROLE_LABEL, shrinkImage } from "@/ui";
import styles from "./profile.module.css";
import { SupportButton, supportName, usePublicInfo } from "./Support";

export function ProfileCard() {
  const me = useMe();
  const [choosing, setChoosing] = useState(false);
  const { service } = me;
  const position = [...new Set([me.jobTitle, service?.position])].filter(Boolean).join(" · ");
  return (
    <Card>
      <div className={styles.card}>
        <div className={styles.identity}>
          <Avatar person={me} size={88} />
          <div>
            <h2>{me.name}</h2>
            <p>{position || ROLE_LABEL[me.home]}</p>
          </div>
        </div>
        <Buttons>
          <Button icon={Camera} onClick={() => setChoosing(true)}>
            {me.photoUrl ? "Cambiar foto" : "Poner foto"}
          </Button>
          <Button icon={LogOut} onClick={() => void logOut()}>
            Salir
          </Button>
        </Buttons>
        <Facts
          items={[
            ["Servicio", service?.name],
            ["Cliente", service?.clientName],
            isStaff(me) && ["Acceso", me.roles.map((role) => ROLE_LABEL[role]).join(", ")],
            ["Número de empleado", me.employeeCode ? <span className="mono">{me.employeeCode}</span> : null]
          ]}
        />
        <Corrections me={me} />
      </div>
      {choosing ? <PhotoDialog me={me} onClose={() => setChoosing(false)} /> : null}
    </Card>
  );
}

function Corrections({ me }: { me: Me }) {
  const { data: info } = usePublicInfo();
  if (isSuperAdmin(me)) {
    return null;
  }
  if (can(me, "PEOPLE_MANAGE")) {
    return <p className={styles.note}>Tu puesto y tu acceso los cambia la superadministración.</p>;
  }
  const code = me.employeeCode ? `, número de empleado ${me.employeeCode}` : "";
  return (
    <div className={styles.corrections}>
      <p className={styles.note}>
        Así sale tu nombre en tus constancias. Si algo está mal, pídele a {supportName(info?.support)} que lo corrija.
      </p>
      <SupportButton
        support={info?.support}
        variant="quiet"
        label="Pedir corrección"
        message={`Hola, soy ${me.name}${code}. Quiero corregir un dato de mi cuenta de capacitación: `}
      />
    </div>
  );
}

function PhotoDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const phone = useMedia("(pointer: coarse)");
  const picked = useRef<File | null>(null);
  const [sent, setSent] = useState(0);
  const done = (next: Me) => {
    keepMe(next);
    onClose();
  };
  const save = useAction(
    async (picture: File) => {
      picked.current = picture;
      setSent(0);
      return upload<Me>("/me/photo", await shrinkImage(picture, 800), { onProgress: setSent });
    },
    { inline: true, ok: "Foto guardada.", onDone: done }
  );
  const remove = useAction(() => api.delete<Me>("/me/photo"), { inline: true, ok: "Quitamos tu foto.", onDone: done });
  const busy = save.busy || remove.busy;
  // Repetir solo sirve si no llegó. Un archivo que no es foto va a fallar igual.
  const again = save.problem && (save.problem.offline || save.problem.status >= 500);
  const pick = ([picture]: File[]) => picture && void save.run(picture);
  return (
    <Dialog open size="small" title="Tu foto" lead="De frente, con buena luz y sin lentes oscuros. Sale junto a tu nombre." onClose={onClose}>
      <div className={styles.photo}>
        <Avatar person={me} size={176} />
        {save.busy ? <p role="status">{sent > 0 && sent < 100 ? `Subiendo, ${sent}%` : "Guardando tu foto…"}</p> : null}
        <Problem
          of={save.problem ?? remove.problem}
          action={
            again ? (
              <Button size="sm" icon={RotateCw} onClick={() => picked.current && void save.run(picked.current)}>
                Reintentar
              </Button>
            ) : null
          }
        />
        {phone ? (
          <FileButton camera wide variant="primary" size="lg" icon={Camera} accept={ACCEPT.image} disabled={busy} onFiles={pick}>
            Tomar foto
          </FileButton>
        ) : null}
        <FileButton wide {...(phone ? {} : { variant: "primary" })} size="lg" icon={Images} accept={ACCEPT.image} disabled={busy} onFiles={pick}>
          {phone ? "Elegir de tus fotos" : "Elegir foto"}
        </FileButton>
        {me.photoUrl ? (
          <Button variant="quiet" wide disabled={busy} onClick={() => void remove.run()}>
            Quitar foto
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}
