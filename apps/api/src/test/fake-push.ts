/**
 * Teléfonos y servicios de avisos de mentira. El cifrado es de verdad: si el teléfono no
 * puede leer el mensaje, la prueba truena. Nada sale a la red.
 */
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { mock } from "node:test";
import type { PushMessage } from "../lib/push.js";

export type FakePhone = {
  /** Lo que el navegador le manda a la API al aceptar los avisos. */
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  /** Lo que ha sonado. */
  rang: Array<PushMessage & { ttl: number; urgency: string }>;
  /** Cómo contesta su servicio de avisos. */
  answer: number | "SIN_RED";
  /** Cuántas veces lo llamaron, haya sonado o no. */
  calls: number;
};

/** Sustituye la red por estos teléfonos mientras dure el archivo de pruebas. */
export function fakePushServices() {
  const phones = new Map<string, { phone: FakePhone; read: (body: Buffer) => PushMessage }>();

  mock.method(https, "request", (options: https.RequestOptions, onResponse: (response: EventEmitter) => void) => {
    const target = phones.get(`https://${options.hostname}${options.path}`);
    if (!target) {
      throw new Error(`Una prueba quiso salir a la red: ${options.hostname}`);
    }
    const { phone, read } = target;
    const headers = options.headers as Record<string, string | number>;
    const chunks: Buffer[] = [];
    const request = new EventEmitter();
    return Object.assign(request, {
      write: (chunk: Buffer) => chunks.push(chunk),
      end: () =>
        setImmediate(() => {
          phone.calls += 1;
          if (phone.answer === "SIN_RED") {
            request.emit("error", new Error("connect ETIMEDOUT"));
            return;
          }
          if (phone.answer < 300) {
            phone.rang.push({ ...read(Buffer.concat(chunks)), ttl: Number(headers.TTL), urgency: String(headers.Urgency) });
          }
          const response = Object.assign(new EventEmitter(), { statusCode: phone.answer, headers: {} });
          onResponse(response);
          response.emit("end");
        })
    });
  });

  return {
    phone(endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(12).toString("hex")}`): FakePhone {
      const keys = createECDH("prime256v1");
      const publicKey = keys.generateKeys();
      const auth = randomBytes(16);
      const phone: FakePhone = {
        subscription: { endpoint, keys: { p256dh: publicKey.toString("base64url"), auth: auth.toString("base64url") } },
        rang: [],
        answer: 201,
        calls: 0
      };
      phones.set(endpoint, { phone, read: (body) => decrypt(body, keys, auth) });
      return phone;
    }
  };
}

/** Abre un mensaje como lo hace el navegador (RFC 8188 y 8291). */
function decrypt(body: Buffer, keys: ReturnType<typeof createECDH>, auth: Buffer): PushMessage {
  const salt = body.subarray(0, 16);
  const senderEnd = 21 + body[20]!;
  const sender = body.subarray(21, senderEnd);
  const sealed = body.subarray(senderEnd);
  const derive = (secret: Buffer, from: Buffer, info: Buffer, size: number) =>
    Buffer.from(hkdfSync("sha256", secret, from, info, size));

  const shared = keys.computeSecret(sender);
  const secret = derive(shared, auth, Buffer.concat([Buffer.from("WebPush: info\0"), keys.getPublicKey(), sender]), 32);
  const decipher = createDecipheriv(
    "aes-128-gcm",
    derive(secret, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
    derive(secret, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
  );
  decipher.setAuthTag(sealed.subarray(-16));
  const padded = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  // El 2 marca dónde termina el mensaje y empieza el relleno.
  return JSON.parse(padded.subarray(0, padded.lastIndexOf(2)).toString("utf8")) as PushMessage;
}
