"use client";

/**
 * El enlace para que alguien entre: activar su cuenta o recuperar el acceso. Muchos elementos
 * no tienen correo, así que se manda por WhatsApp, se copia o se escanea ahí mismo.
 *
 *   const access = useAccessLink();
 *   <Button icon={KeyRound} onClick={() => access.open(person)}>Enlace de acceso</Button>
 *   {access.dialog}
 *
 * Al dar de alta la API ya lo regresa: `access.show(created.access, person.name)`. Al darle un
 * cargo o más permisos lo de antes deja de servir: `access.renew(person, saved)`.
 */
import { useState, type ReactNode } from "react";
import { Copy, KeyRound, MailCheck, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { AccessClosed, AccessLink, PersonRef } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { useAction } from "@/lib/data";
import { dateTime, firstName } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Callout, confirmAction, Dialog, Qr, Stack, toast, type MenuItem } from "@/ui";
import styles from "./access.module.css";

type Who = Pick<PersonRef, "id" | "name">;

export type Access = ReturnType<typeof useAccessLink>;

export function useAccessLink() {
  const me = useMe();
  const [shown, setShown] = useState<{ access: AccessLink; name: string } | null>(null);
  const [password, setPassword] = useState<{ password: string; name: string } | null>(null);
  const link = useAction((person: Who) => api.post<AccessLink>(`/people/${person.id}/access-link`), {});
  const temporary = useAction((person: Who) => api.post<{ password: string }>(`/people/${person.id}/temporary-password`), {});

  const open = async (person: Who) => {
    const access = await link.run(person);
    if (access) {
      setShown({ access, name: person.name });
    }
  };
  const openPassword = async (person: Who) => {
    const sure = await confirmAction({
      title: `¿Dar una contraseña temporal a ${person.name}?`,
      body: "La que usa hoy deja de servir y se cierran sus sesiones. Al entrar con la temporal, la app le pide poner una suya.",
      confirm: "Dar contraseña temporal"
    });
    const made = sure ? await temporary.run(person) : undefined;
    if (made) {
      setPassword({ password: made.password, name: person.name });
    }
  };
  /** Si se quedó sin con qué entrar, aquí mismo sale su enlace nuevo. */
  const renew = async (person: Who, { needsLink }: AccessClosed) => {
    if (needsLink && can(me, "PEOPLE_MANAGE")) {
      await open(person);
    } else if (needsLink) {
      toast.info(`${firstName(person.name)} necesita un enlace nuevo para entrar. Pídelo a quien da de alta a los colaboradores.`);
    }
  };
  /** Las dos opciones, para el menú de una persona. */
  const menu = (person: Who): MenuItem[] => [
    { label: "Enlace para entrar", hint: "Por WhatsApp, copiado o con código QR", icon: MessageCircle, onSelect: () => void open(person) },
    { label: "Contraseña temporal", hint: "Para dictársela por teléfono", icon: KeyRound, onSelect: () => void openPassword(person) }
  ];
  const dialog: ReactNode = (
    <>
      {shown ? <AccessDialog access={shown.access} name={shown.name} onClose={() => setShown(null)} /> : null}
      {password ? <PasswordDialog password={password.password} name={password.name} onClose={() => setPassword(null)} /> : null}
    </>
  );
  return {
    open,
    openPassword,
    show: (access: AccessLink, name: string) => setShown({ access, name }),
    renew,
    menu,
    busy: link.busy || temporary.busy,
    dialog
  };
}

export function AccessDialog({ access, name, onClose }: { access: AccessLink; name: string; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Acceso de ${firstName(name)}`}
      lead={`Abre el enlace, pone su contraseña y ya entra. Vence el ${dateTime(access.expiresAt)} y sirve una sola vez.`}
      footer={<Button onClick={onClose}>Listo</Button>}
    >
      <Stack gap={5}>
        {access.emailSent ? (
          <Callout tone="ok" icon={MailCheck}>
            También se lo mandamos a su correo.
          </Callout>
        ) : null}
        <Stack gap={2}>
          {access.whatsappUrl ? (
            <Button variant="whatsapp" size="lg" wide icon={MessageCircle} href={access.whatsappUrl} target="_blank">
              Mandar por WhatsApp
            </Button>
          ) : null}
          <Button size="lg" wide icon={Copy} onClick={() => void copyText(access.message, "Mensaje copiado")}>
            Copiar el mensaje
          </Button>
        </Stack>
        <div className={styles.scan}>
          <Qr value={access.url} size={148} label={`Código QR con el enlace de acceso de ${name}`} />
          <p>
            <strong>Si está contigo</strong>
            Que lo escanee con la cámara de su teléfono y siga los pasos.
          </p>
        </div>
      </Stack>
    </Dialog>
  );
}

function PasswordDialog({ password, name, onClose }: { password: string; name: string; onClose: () => void }) {
  return (
    <Dialog
      open
      size="small"
      onClose={onClose}
      title={`Contraseña temporal de ${firstName(name)}`}
      lead="Díctasela ahora: al cerrar esta ventana ya no se puede volver a ver."
      footer={
        <>
          <Button icon={Copy} onClick={() => void copyText(password, "Contraseña copiada")}>
            Copiar
          </Button>
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        </>
      }
    >
      <p className={styles.password}>{password}</p>
    </Dialog>
  );
}
