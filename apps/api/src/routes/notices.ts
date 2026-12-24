/** La bandeja de cada persona, qué quiere que le suene y en qué teléfonos. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Notice, NoticePrefs, NoticesPage, Ok } from "../contract.js";
import { authenticate } from "../lib/auth.js";
import { getConfig } from "../lib/config.js";
import { pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { announcementHref, NOTICE_KINDS, readNoticePrefs, transaction } from "../lib/notify.js";
import { isPushEndpoint, sendTestPush } from "../lib/push.js";
import { iso } from "../lib/views.js";

/** Teléfonos, tabletas y computadoras de una misma persona. */
const MAX_DEVICES = 10;

const readInput = z.object({ ids: z.array(z.string().max(60)).max(200).optional() });
const prefsInput = z.object({ mutedKinds: z.array(z.enum(NOTICE_KINDS)).max(NOTICE_KINDS.length), email: z.boolean() });

const endpoint = z.string().max(2000).refine(isPushEndpoint, "Este navegador no puede recibir avisos. Prueba con otro.");
const bytes = (value: string) => Buffer.from(value, "base64url").byteLength;
const subscriptionInput = z.object({
  endpoint,
  keys: z.object({
    p256dh: z.string().max(200).refine((value) => bytes(value) === 65),
    auth: z.string().max(100).refine((value) => bytes(value) === 16)
  })
});

const noticeSelect = {
  id: true,
  kind: true,
  title: true,
  body: true,
  href: true,
  linkType: true,
  linkId: true,
  readAt: true,
  createdAt: true
} satisfies Prisma.NotificationSelect;

function noticeItem(row: Prisma.NotificationGetPayload<{ select: typeof noticeSelect }>): Notice {
  return {
    id: row.id,
    kind: NOTICE_KINDS.find((kind) => kind === row.kind) ?? "SYSTEM",
    title: row.title,
    body: row.body,
    // Los de anuncios de antes se guardaron sin la dirección del suyo.
    href: row.linkType === "announcement" && row.linkId ? announcementHref(row.linkId) : row.href,
    read: row.readAt !== null,
    date: iso(row.createdAt)
  };
}

const unreadCount = (userId: string) => getPrisma().notification.count({ where: { userId, readAt: null } });

export async function registerNoticeRoutes(server: FastifyInstance) {
  server.get("/me/notices", async (request): Promise<NoticesPage> => {
    const { userId } = await authenticate(request);
    const query = parse(pageQuery, request.query);
    const [rows, total, unread] = await Promise.all([
      getPrisma().notification.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
        select: noticeSelect
      }),
      getPrisma().notification.count({ where: { userId } }),
      unreadCount(userId)
    ]);
    return { ...pageResult(rows.map(noticeItem), total, query), unread };
  });

  server.post("/me/notices/read", async (request): Promise<{ unread: number }> => {
    const { userId } = await authenticate(request);
    const { ids } = parse(readInput, request.body ?? {});
    await getPrisma().notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() }
    });
    return { unread: await unreadCount(userId) };
  });

  // -------------------------------------------------------------------------
  // Preferencias
  // -------------------------------------------------------------------------

  server.get("/me/notice-prefs", async (request): Promise<NoticePrefs> => {
    const { userId } = await authenticate(request);
    const user = await getPrisma().user.findUniqueOrThrow({ where: { id: userId }, select: { notificationPrefs: true } });
    return readNoticePrefs(user.notificationPrefs);
  });

  server.put("/me/notice-prefs", async (request): Promise<NoticePrefs> => {
    const { userId } = await authenticate(request);
    const prefs = readNoticePrefs(parse(prefsInput, request.body));
    await transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { notificationPrefs: prefs } });
      // Lo que ya esperaba a la mañana siguiente tampoco suena.
      await tx.notification.updateMany({
        where: { userId, kind: { in: prefs.mutedKinds }, pushedAt: null, pushAt: { not: null } },
        data: { pushAt: null }
      });
    });
    return prefs;
  });

  // -------------------------------------------------------------------------
  // Teléfonos
  // -------------------------------------------------------------------------

  server.get("/push/key", async (request): Promise<{ key: string | null }> => {
    await authenticate(request);
    return { key: getConfig().push?.publicKey ?? null };
  });

  server.post("/push/subscriptions", async (request): Promise<Ok> => {
    const { userId } = await authenticate(request);
    const input = parse(subscriptionInput, request.body);
    const { pushSubscription } = getPrisma();
    const device = {
      userId,
      ...input.keys,
      userAgent: request.headers["user-agent"]?.slice(0, 300) ?? null,
      failedCount: 0,
      lastUsedAt: new Date()
    };
    // Si en ese teléfono entró otra persona, los avisos son de quien lo tiene ahora.
    await pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { endpoint: input.endpoint, ...device },
      update: device
    });
    const extra = await pushSubscription.findMany({
      where: { userId },
      orderBy: [{ failedCount: "asc" }, { lastUsedAt: "desc" }, { id: "desc" }],
      skip: MAX_DEVICES,
      select: { id: true }
    });
    if (extra.length > 0) {
      await pushSubscription.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
    }
    return { ok: true };
  });

  server.delete("/push/subscriptions", async (request): Promise<Ok> => {
    const { userId } = await authenticate(request);
    const { endpoint: address } = parse(z.object({ endpoint: z.string().max(2000) }), request.body);
    await getPrisma().pushSubscription.deleteMany({ where: { endpoint: address, userId } });
    return { ok: true };
  });

  server.post(
    "/push/test",
    { config: { rateLimit: { max: 3, timeWindow: "1 minute" } } },
    async (request): Promise<{ sent: number }> => {
      const { userId } = await authenticate(request);
      return { sent: await sendTestPush(userId) };
    }
  );
}
