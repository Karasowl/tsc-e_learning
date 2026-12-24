import type { NextConfig } from "next";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");
const isDev = process.env.NODE_ENV === "development";

/** Cambia con cada publicación: así la app instalada se entera de que hay una versión nueva. */
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.APP_VERSION ?? String(Date.now());

const contentPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://accounts.google.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "font-src 'self'",
  `img-src 'self' data: blob: https: ${API_URL}`,
  `media-src 'self' blob: https: ${API_URL}`,
  `connect-src 'self' ${API_URL} https://accounts.google.com${isDev ? " ws: wss:" : ""}`,
  "frame-src blob: https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://drive.google.com https://accounts.google.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  // Las fotos las entrega la API ya reducidas: el optimizador de Next no se usa y se queda apagado.
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_VERSION: VERSION },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // YouTube no reproduce si no sabe de qué sitio viene: se manda el dominio y nunca la ruta.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" }
        ]
      }
    ];
  },
  /**
   * Una sola página atiende todas las pantallas y la app decide cuál toca (src/routes.tsx).
   * Así cambia de una a otra sin esperar a la red y abre también sin señal.
   */
  async rewrites() {
    return [{ source: "/:path((?!_next/|.*\\..*).*)", destination: "/" }];
  }
};

export default nextConfig;
