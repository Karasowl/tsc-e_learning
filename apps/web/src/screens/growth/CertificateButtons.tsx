"use client";

/** Lo que se hace con una constancia: bajarla, mandarla y enseñar su código para que la comprueben. */
import { useState } from "react";
import { Link2, QrCode } from "lucide-react";
import type { CertificateCard } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { DownloadButton, ShareButton } from "@/parts/files";
import { Button, Dialog, Qr } from "@/ui";
import styles from "./certificates.module.css";

type Props = {
  certificate: CertificateCard;
  /** Bajarla es lo principal. Si ya venció, lo principal es renovarla. */
  main: boolean;
  /** Bajarla y el código quedan siempre a la mano, abajo de la pantalla. */
  docked: boolean;
};

export function CertificateButtons({ certificate: { id, course, personName, folio, verifyUrl }, main, docked }: Props) {
  const [showing, setShowing] = useState(false);
  const pdf = { path: `/certificates/${id}/pdf`, query: { variant: "digital", download: 1 } };
  const first = (
    <>
      <DownloadButton {...pdf} variant={main ? "primary" : "secondary"}>
        Descargar PDF
      </DownloadButton>
      <Button icon={QrCode} onClick={() => setShowing(true)}>
        Código QR
      </Button>
    </>
  );
  const rest = (
    <>
      <ShareButton {...pdf} text={`Constancia de ${course.title}, folio ${folio}. Compruébala en ${verifyUrl}`} />
      <Button icon={Link2} onClick={() => void copyText(verifyUrl, "Enlace copiado")}>
        Copiar enlace
      </Button>
    </>
  );
  return (
    <>
      {docked ? (
        <>
          <div className={styles.dock} data-pinned>
            {first}
          </div>
          <div className={styles.buttons}>{rest}</div>
        </>
      ) : (
        <div className={styles.buttons}>
          {first}
          {rest}
        </div>
      )}
      <Dialog
        open={showing}
        onClose={() => setShowing(false)}
        size="small"
        title="Código para comprobarla"
        lead="Que lo escaneen con la cámara de su teléfono. Ahí ven si la constancia vale."
      >
        <div className={styles.code}>
          <Qr value={verifyUrl} size={248} label={`Código QR de la constancia ${folio}`} />
          <strong>{personName}</strong>
          <span>{course.title}</span>
          <span className="mono">{folio}</span>
        </div>
      </Dialog>
    </>
  );
}
