import type { MetadataRoute } from "next";

/** Con qué nombre, icono y color queda instalada en el teléfono. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TSC Capacita",
    short_name: "Capacita",
    description: "Capacitación del personal de seguridad de TSC: cursos, exámenes, crecimiento y constancias.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "es-MX",
    dir: "ltr",
    categories: ["education", "business"],
    theme_color: "#0d161a",
    background_color: "#121e23",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ],
    // Lo que enseña el teléfono o la computadora al ofrecer instalarla. Son de la empresa inventada.
    screenshots: [
      { src: "/capturas/inicio.webp", sizes: "780x1688", type: "image/webp", form_factor: "narrow", label: "Lo que sigue, a un toque" },
      { src: "/capturas/curso.webp", sizes: "780x1688", type: "image/webp", form_factor: "narrow", label: "Cada curso dice qué te falta" },
      { src: "/capturas/constancias.webp", sizes: "780x1688", type: "image/webp", form_factor: "narrow", label: "Tus constancias, siempre a la mano" },
      { src: "/capturas/crecimiento.webp", sizes: "780x1688", type: "image/webp", form_factor: "narrow", label: "Tu ruta de puestos" },
      { src: "/capturas/tablero.webp", sizes: "1896x1200", type: "image/webp", form_factor: "wide", label: "Qué atender hoy y cómo va la capacitación" }
    ],
    // Al dejar el dedo sobre el icono.
    shortcuts: [
      { name: "Mis cursos", url: "/cursos", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Mis constancias", url: "/constancias", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Avisos", url: "/avisos", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] }
    ]
  };
}
