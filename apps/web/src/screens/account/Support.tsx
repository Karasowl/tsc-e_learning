"use client";

/** A quién pedirle ayuda con la cuenta. Sale de los ajustes de la plataforma y puede no haber nadie. */
import { Mail, MessageCircle } from "lucide-react";
import type { PublicInfo, Support } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { Button } from "@/ui";

export const usePublicInfo = () => useApi<PublicInfo>("/public/info");

/** Para usarse dentro de una frase: "pídele a Capital humano de TSC tu enlace". */
export const supportName = (support: Support | undefined) => support?.name || "quien administra la plataforma";

/** Abre WhatsApp con el mensaje escrito. Si TSC solo puso un correo, abre el correo. */
export function SupportButton({
  support,
  message,
  label = "Pedir ayuda por WhatsApp",
  variant = "whatsapp",
  wide,
  className
}: {
  support: Support | undefined;
  message: string;
  label?: string;
  variant?: "whatsapp" | "secondary" | "quiet";
  wide?: boolean;
  className?: string | undefined;
}) {
  if (support?.whatsapp) {
    const phone = support.whatsapp.length === 10 ? `52${support.whatsapp}` : support.whatsapp;
    return (
      <Button
        variant={variant}
        icon={MessageCircle}
        wide={wide}
        className={className}
        href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
        target="_blank"
      >
        {label}
      </Button>
    );
  }
  if (support?.email) {
    const subject = encodeURIComponent("Ayuda con mi cuenta de capacitación");
    return (
      <Button
        variant={variant === "whatsapp" ? "secondary" : variant}
        icon={Mail}
        wide={wide}
        className={className}
        href={`mailto:${support.email}?subject=${subject}&body=${encodeURIComponent(message)}`}
      >
        Pedir ayuda por correo
      </Button>
    );
  }
  return null;
}
