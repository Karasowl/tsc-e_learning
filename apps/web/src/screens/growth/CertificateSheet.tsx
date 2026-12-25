"use client";

/**
 * La hoja tal como sale en el PDF, con su fondo y sus firmas. Si no se puede traer, por ejemplo sin
 * señal, se ve una versión sencilla con los mismos datos.
 */
import { useEffect, useState } from "react";
import useSWR from "swr";
import { download, type ApiProblem } from "@/lib/api";
import type { CertificateCard } from "@/lib/contract";
import { CertificateFace } from "@/parts/certificate";
import { Bones, useQrReady } from "@/ui";
import styles from "./certificates.module.css";

export function CertificateSheet({ certificate, stamp }: { certificate: CertificateCard; stamp?: string | undefined }) {
  const { id, status, course, personName, verifyUrl } = certificate;
  useQrReady();
  // Una revocada ya no se entrega. La clave va sin "/" para que no se guarde en el teléfono, donde una foto no
  // cabe, ni se vuelva a pedir sola cada vez que regresa la señal.
  const { data, error } = useSWR<Blob, ApiProblem>(
    status === "REVOKED" ? null : `hoja-de-constancia ${id}`,
    async () => (await download(`/certificates/${id}/image`, { timeoutMs: 20_000 })).blob,
    { revalidateOnFocus: false, revalidateIfStale: false, shouldRetryOnError: false }
  );
  const [url, setUrl] = useState<string>();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!data) {
      return;
    }
    const made = URL.createObjectURL(data);
    setUrl(made);
    setBroken(false);
    return () => URL.revokeObjectURL(made);
  }, [data]);

  if (status === "REVOKED" || broken || (error && !data)) {
    return <CertificateFace of={{ ...certificate, courseTitle: course.title }} verifyUrl={verifyUrl} stamp={stamp} />;
  }
  return (
    <div className={styles.sheet}>
      {url ? (
        <img src={url} width={1584} height={1224} alt={`Constancia de ${personName}, ${course.title}`} onError={() => setBroken(true)} />
      ) : (
        <Bones rows={1} height={240} />
      )}
      {stamp && url ? <strong className={styles.stamp}>{stamp}</strong> : null}
    </div>
  );
}
