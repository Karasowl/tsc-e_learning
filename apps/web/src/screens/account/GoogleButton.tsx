"use client";

/**
 * Entrar con Google. Su código se trae hasta que hace falta: solo si TSC lo tiene configurado.
 * Si no llega (mala señal, bloqueado), el botón no sale y se entra con contraseña.
 */
import { useEffect, useRef, useState } from "react";
import { useMedia } from "@/lib/hooks";
import { useLook } from "@/lib/theme";
import styles from "./login.module.css";

type GoogleId = {
  initialize: (options: { client_id: string; callback: (answer: { credential?: string }) => void }) => void;
  renderButton: (place: HTMLElement, look: Record<string, string | number>) => void;
};
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

/** Sin el idioma aquí, el botón sale en el del teléfono. */
const CODE = "https://accounts.google.com/gsi/client?hl=es-419";
let coming: Promise<GoogleId> | null = null;

function googleId(): Promise<GoogleId> {
  coming ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    const failed = () => {
      coming = null;
      script.remove();
      reject(new Error("No llegó el código de Google"));
    };
    script.src = CODE;
    script.async = true;
    script.onload = () => {
      const id = window.google?.accounts?.id;
      if (id) {
        resolve(id);
      } else {
        failed();
      }
    };
    script.onerror = failed;
    document.head.append(script);
  });
  return coming;
}

export function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const place = useRef<HTMLDivElement>(null);
  const latest = useRef(onCredential);
  latest.current = onCredential;
  const [google, setGoogle] = useState<GoogleId | null>(null);
  const { theme } = useLook();
  const small = useMedia("(max-width: 389px)");

  useEffect(() => {
    let current = true;
    void googleId().then(
      (id) => {
        if (!current) {
          return;
        }
        id.initialize({
          client_id: clientId,
          callback: ({ credential }) => {
            if (credential) {
              latest.current(credential);
            }
          }
        });
        setGoogle(id);
      },
      () => {}
    );
    return () => {
      current = false;
    };
  }, [clientId]);

  useEffect(() => {
    if (google && place.current) {
      place.current.replaceChildren();
      google.renderButton(place.current, {
        theme: theme === "dark" ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        locale: "es-419",
        width: small ? 300 : 340
      });
    }
  }, [google, theme, small]);

  return (
    <div className={styles.google} hidden={!google}>
      <span className={styles.or}>o</span>
      <div ref={place} />
    </div>
  );
}
