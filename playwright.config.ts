import { defineConfig, devices } from "@playwright/test";

/**
 * Pruebas de punta a punta: `pnpm e2e`.
 *
 * Usan la web del puerto 3000 y una API aparte, en el 4100, con su propia copia de los datos de
 * ejemplo (apps/api/demo/serve.ts). La base de trabajo no se toca. Las dos se encienden solas si no
 * lo están. Con otras ya encendidas: E2E_API_PORT=4103 E2E_WEB_URL=http://localhost:3001 pnpm e2e
 */
const apiPort = Number(process.env.E2E_API_PORT ?? 4100);
const webUrl = process.env.E2E_WEB_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  // Cada prueba crea a su gente y sus cursos, así que pueden ir juntas.
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: webUrl,
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    colorScheme: "dark",
    // La app instalada guarda pantallas para usarse sin señal. Aquí siempre se prueba lo más nuevo.
    serviceWorkers: "block",
    launchOptions: { args: [`--host-resolver-rules=MAP localhost:4000 localhost:${apiPort}`] },
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure"
  },
  projects: [
    { name: "telefono", use: { ...devices["Pixel 7"] } },
    { name: "computadora", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }
  ],
  webServer: [
    {
      name: "API",
      command: `pnpm --filter @tsc-capacita/api demo:serve ${apiPort}`,
      url: `http://localhost:${apiPort}/health`,
      reuseExistingServer: true,
      timeout: 400_000,
      stdout: "pipe"
    },
    {
      name: "Web",
      command: "pnpm dev:web",
      url: `${webUrl}/entrar`,
      reuseExistingServer: true,
      timeout: 120_000
    }
  ]
});
