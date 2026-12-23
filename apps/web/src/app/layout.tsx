import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono, Saira_Condensed } from "next/font/google";
import "./globals.css";

const display = Saira_Condensed({ subsets: ["latin"], display: "swap", weight: ["600", "700"], variable: "--font-saira" });
const body = Hanken_Grotesk({ subsets: ["latin"], display: "swap", variable: "--font-hanken" });
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  display: "swap",
  weight: ["500", "600"],
  variable: "--font-plex-mono",
  // Solo sale en folios y relojes: no compite con lo que hace falta para el primer vistazo.
  preload: false
});

export const metadata: Metadata = {
  applicationName: "TSC Capacita",
  title: "TSC Capacita",
  description: "Capacitación del personal de seguridad de TSC: cursos, exámenes, crecimiento y constancias.",
  // Es una herramienta interna: solo entra quien tiene cuenta.
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Capacita" },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/icons/favicon-48.png", type: "image/png", sizes: "48x48" }
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }]
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // La app llega hasta las orillas y cada barra deja libre la muesca y la barra de gestos.
  viewportFit: "cover",
  themeColor: "#0d161a"
};

/**
 * Corre antes de pintar: pone el tema y el tamaño de letra que escogió la persona, borra de la
 * dirección una contraseña que haya llegado ahí por error, y si la app no arranca en doce
 * segundos lo dice (señal muy lenta, navegador muy viejo).
 */
const beforePaint = `(function(){try{
var d=document.documentElement,s=localStorage;
if(s.getItem("tsc_theme")==="light"){d.dataset.theme="light"}
var t=s.getItem("tsc_text");if(t==="large"||t==="xlarge"){d.dataset.text=t}
if(/[?&]password=/.test(location.search)){history.replaceState(history.state,"",location.pathname)}
setTimeout(function(){if(d.dataset.ready===undefined){d.dataset.slow=""}},12000)
}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-MX" className={`${display.variable} ${body.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: beforePaint }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
