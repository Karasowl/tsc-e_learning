/**
 * Correo saliente. Solo sale de verdad en producción y con el servidor de correo
 * configurado: ni en pruebas ni en desarrollo se le escribe a nadie.
 */
import nodemailer, { type TransportOptions, type Transporter } from "nodemailer";
import { getConfig } from "./config.js";
import { escapeHtml } from "./rich-text.js";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

export function emailEnabled(): boolean {
  const { nodeEnv, smtp } = getConfig();
  return nodeEnv === "production" && Boolean(smtp.host && smtp.user && smtp.password);
}

let transporter: Transporter | null = null;

/** Lanza si no se pudo entregar. Regresa la referencia que dio el servidor de correo. */
export async function sendEmail(message: EmailMessage): Promise<string | null> {
  const { smtp } = getConfig();
  transporter ??= nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.password },
    pool: true,
    maxConnections: 2,
    // Sin tope, si el servidor corta la llamada sin saludar se vuelve a marcar para siempre.
    maxRequeues: 1,
    // Un servidor de correo que no contesta no puede dejar esperando a la persona.
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000
  } as TransportOptions);
  const result = (await transporter.sendMail({ from: smtp.from, ...message })) as { messageId?: string };
  return result.messageId ?? null;
}

/** Dirección completa de una pantalla de la plataforma. */
export function webUrl(path: string): string {
  return `${getConfig().webPublicUrl.replace(/\/+$/, "")}${path}`;
}

/** Un solo formato para todos los correos: encabezado, párrafos y un botón. */
export function renderEmail(input: {
  heading: string;
  paragraphs: string[];
  action?: { label: string; url: string } | undefined;
  footer?: string;
}): { html: string; text: string } {
  const footer = input.footer ?? "Recibes este correo porque tienes una cuenta en la plataforma de capacitación de TSC.";
  const paragraphs = input.paragraphs
    .map((text) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55">${escapeHtml(text).replaceAll("\n", "<br>")}</p>`)
    .join("");
  const button = input.action
    ? `<p style="margin:22px 0"><a href="${escapeHtml(input.action.url)}" style="display:inline-block;background:#a82431;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:13px 24px;border-radius:8px">${escapeHtml(input.action.label)}</a></p>
<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#5b6a71;word-break:break-all">Si el botón no abre, copia esta dirección:<br>${escapeHtml(input.action.url)}</p>`
    : "";
  return {
    html: `<!doctype html><html lang="es"><body style="margin:0;background:#eef1f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#121e23">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden">
<div style="background:#121e23;border-bottom:4px solid #a82431;padding:18px 24px;color:#ffffff;font-size:15px;font-weight:700;letter-spacing:.06em">TSC CAPACITACIÓN</div>
<div style="padding:26px 24px 12px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.25">${escapeHtml(input.heading)}</h1>${paragraphs}${button}</div>
<div style="padding:14px 24px 22px;font-size:12px;line-height:1.5;color:#5b6a71">${escapeHtml(footer)}</div>
</div></body></html>`,
    text: [input.heading, ...input.paragraphs, ...(input.action ? [`${input.action.label}: ${input.action.url}`] : []), footer].join("\n\n")
  };
}
