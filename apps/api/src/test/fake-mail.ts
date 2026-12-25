/**
 * Servidor de correo de prueba, en esta máquina. Acepta, rechaza o corta como uno de verdad:
 * así los errores son los que daría en producción, y no se le escribe a nadie.
 */
import nodemailer, { type TransportOptions, type Transporter } from "nodemailer";
import { createServer, type Socket } from "node:net";
import { after, mock } from "node:test";
import type { AppConfig } from "../lib/config.js";
import type { EmailMessage } from "../lib/email.js";

export async function fakeMail() {
  /** Lo que llegó, en orden. */
  const inbox: EmailMessage[] = [];
  const mode = {
    /** Direcciones que el servidor no conoce. */
    unknown: new Set<string>(),
    login: true,
    /** Deja mandar con la dirección de TSC. */
    sender: true,
    /** Ya no acepta más mensajes por hoy. */
    full: false,
    /** Corta la llamada en cuanto entra. */
    hangUp: false
  };

  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    if (mode.hangUp) {
      socket.end();
      return;
    }
    const say = (line: string) => socket.write(`${line}\r\n`);
    const answers: Record<string, (line: string) => string> = {
      EHLO: () => "250-pruebas\r\n250 AUTH PLAIN",
      AUTH: () => (mode.login ? "235 Adelante" : "535 5.7.8 Usuario cuenta-secreta o clave incorrecta"),
      MAIL: () => (mode.sender ? "250 Bien" : "550 5.7.1 cuenta-secreta no puede usar esta direccion"),
      RCPT: (line) => (mode.unknown.has(/<(.*?)>/.exec(line)![1]!) ? "550 5.1.1 No existe en servidor-interno" : "250 Bien"),
      DATA: () => "354 Escribe",
      QUIT: () => "221 Adios"
    };
    let pending = "";
    let writing = false;
    say("220 pruebas");
    socket.on("data", (chunk) => {
      pending += chunk.toString("latin1");
      const lines = pending.split("\r\n");
      pending = lines.pop()!;
      for (const line of lines) {
        if (writing && line !== ".") {
          continue;
        }
        const verb = line.slice(0, 4).toUpperCase();
        const received = mode.full ? "550 5.4.5 cuenta-secreta llego a su limite diario" : "250 Recibido";
        say(writing ? received : (answers[verb]?.(line) ?? "250 Bien"));
        writing = !writing && verb === "DATA";
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : 0;

  const hangUpAll = () => sockets.forEach((socket) => socket.destroy());
  const open = new Set<Transporter>();
  const createTransport = nodemailer.createTransport.bind(nodemailer);
  mock.method(nodemailer, "createTransport", (options: TransportOptions) => {
    const transport = createTransport(options);
    open.add(transport);
    const send = transport.sendMail.bind(transport);
    return Object.assign(transport, {
      sendMail: async (message: EmailMessage) => {
        const result = await send(message);
        inbox.push(message);
        return result;
      }
    });
  });
  // Aquí y no al abrir la conexión: dentro de una prueba, se cerraría al terminar esa prueba.
  after(() => {
    open.forEach((transport) => transport.close());
    hangUpAll();
    server.close();
  });

  return {
    inbox,
    /** Cambia cómo contesta desde la siguiente conexión. */
    set(change: Partial<typeof mode>) {
      Object.assign(mode, change);
      hangUpAll();
    },
    /** La configuración con la que los correos sí salen, hacia aquí. */
    config: (base: AppConfig): AppConfig => ({
      ...base,
      nodeEnv: "production",
      webPublicUrl: "https://capacitacion.pruebas.local",
      smtp: { host: "127.0.0.1", port, user: "cuenta-secreta", password: "clave-secreta", from: "TSC <avisos@pruebas.local>" }
    })
  };
}
