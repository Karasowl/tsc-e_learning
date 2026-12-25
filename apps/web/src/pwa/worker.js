/*
 * Lo que corre aparte de la página en la app instalada: la abre sin señal, muestra los avisos
 * en el teléfono y se entera de que hay una versión nueva. Lo sirve app/sw.js/route.ts, que
 * pone VERSION.
 *
 * Solo toca archivos de este sitio. Lo que se le pide a la API pasa directo: aquí nunca se
 * guarda nada de una persona.
 */
const SHELL = `tsc-app-${VERSION}`;
const EXTRAS = ["/offline.html", "/icons/icon-192.png", "/icons/badge-96.png", "/brand/shield.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const page = await fetch("/", { cache: "reload" });
      if (!page.ok) {
        throw new Error(`No se pudo guardar la app: ${page.status}`);
      }
      const html = await page.clone().text();
      await cache.put("/", page);
      // El código y las letras que pide la página para abrir. Lo demás se guarda al usarse.
      const files = new Set(html.match(/\/_next\/static\/[^"'\\\s)<]+/g) ?? []);
      await Promise.all(
        [...files].map(async (file) => {
          // Lo que no cambió desde la versión anterior no se vuelve a bajar.
          const known = await caches.match(file);
          await (known ? cache.put(file, known) : cache.add(file));
        })
      );
      await Promise.all(EXTRAS.map((file) => cache.add(file).catch(() => {})));
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name !== SHELL) {
          await caches.delete(name);
        }
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "ACTUALIZAR") {
    void self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  // Todas las pantallas son la misma página: la guardada abre al instante, con o sin señal.
  if (request.mode === "navigate" && !url.pathname.includes(".")) {
    event.respondWith(fromCache("/", request).catch(async () => (await caches.match("/offline.html")) ?? Response.error()));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(fromCache(request, request, true));
  } else if (EXTRAS.includes(url.pathname)) {
    event.respondWith(fromCache(request, request));
  }
});

/** Lo guardado. Si no está, de la red (y con `keep` se queda para la próxima). */
async function fromCache(key, request, keep = false) {
  const saved = await caches.match(key);
  if (saved) {
    return saved;
  }
  const response = await fetch(request);
  if (keep && response.ok) {
    const copy = response.clone();
    void caches.open(SHELL).then((cache) => cache.put(key, copy));
  }
  return response;
}

// ---------------------------------------------------------------------------
// Avisos en el teléfono
// ---------------------------------------------------------------------------

self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data?.json() ?? {};
  } catch {
    // Llegó sin contenido: igual se avisa, porque el teléfono exige enseñar algo.
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(notice.title ?? "Tienes un aviso nuevo", {
        body: notice.body ?? "",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        lang: "es-MX",
        // El mismo aviso repetido reemplaza al anterior en vez de amontonarse.
        ...(notice.id ? { tag: notice.id, renotify: true } : {}),
        data: { href: notice.href ?? "/avisos", reads: notice.reads ?? "" }
      });
      await tellPages({ type: "AVISO" });
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { href: asked = "/avisos", reads = "" } = event.notification.data ?? {};
  const target = new URL(asked, self.location.origin);
  if (target.origin !== self.location.origin) {
    return;
  }
  const href = target.pathname + target.search;
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = pages.find((page) => page.visibilityState === "visible") ?? pages[0];
      if (open) {
        await open.focus().catch(() => {});
        open.postMessage({ type: "ABRIR", href, reads });
      } else {
        await self.clients.openWindow(reads ? `${href}#aviso=${encodeURIComponent(reads)}` : href);
      }
    })()
  );
});

// El navegador cambió la dirección de avisos de este teléfono: la app la registra otra vez.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(tellPages({ type: "RENOVAR_AVISOS" }));
});

async function tellPages(message) {
  for (const page of await self.clients.matchAll({ type: "window" })) {
    page.postMessage(message);
  }
}
