# TSC Capacita

La plataforma de capacitación de TSC. Los colaboradores toman sus cursos y presentan sus exámenes en
el teléfono, los instructores los arman y refuerzan a quien reprueba, y TSC le demuestra a cada
cliente que su gente está capacitada.

Qué hace, quién la usa y qué reglas sigue: [docs/PRODUCTO.md](./docs/PRODUCTO.md).

## Levantarla

Hace falta Node 24, pnpm y PostgreSQL 16 en el puerto 5433. Si no lo tienes, `docker compose up -d db`
lo enciende.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
pnpm preparar
```

```bash
pnpm dev
```

La web queda en `http://localhost:3000` y la API en `http://localhost:4000`.

`pnpm preparar` crea las tablas y siembra los datos de ejemplo: un año de una empresa inventada, con
cursos y exámenes, gente que aprobó, que reprobó y que va tarde, constancias, servicios y reportes.
Tarda dos o tres minutos y nunca escribe sobre una base con gente. Para empezar de nuevo, borrando lo
que haya:

```bash
pnpm db:seed --desde-cero
```

### Cuentas de ejemplo

Todas entran con `Capacita2026!` y solo existen en los datos de ejemplo.

| Cuenta | Quién es |
| --- | --- |
| `super@tsc.local` | Superadministración |
| `admin@tsc.local` | Administración con todos los permisos |
| `rh@tsc.local` | Administración de capital humano, con permisos recortados |
| `instructor@tsc.local` | Instructor que arma cursos y también los toma |
| `instructor2@tsc.local` | Instructora que además responde por servicios |
| `supervisor@tsc.local` | Supervisor: capacita y refuerza a su gente, y no arma cursos |
| `guardia@tsc.local` | Colaborador |

## Cómo está hecha

| Carpeta | Qué hay |
| --- | --- |
| `apps/web` | La app: Next.js y React. Una sola página que decide la pantalla según la dirección y el rol. |
| `apps/api` | La API: Fastify y Prisma. Sus datos de ejemplo están en `demo`. |
| `packages/db` | El esquema de la base. |
| `packages/wp-compat` | Contraseñas de la plataforma anterior y las nuevas. |
| `e2e` | Pruebas de punta a punta con navegador. |
| `tools` | Lo que se usó para traer los datos de la plataforma anterior. |

La web y la API se entienden por un solo archivo, `apps/api/src/contract.ts`. La web usa una copia:
después de cambiarlo se corre `pnpm contract`.

## Antes de subir un cambio

```bash
pnpm typecheck
```

```bash
pnpm test
```

```bash
pnpm e2e
```

Las pruebas usan sus propias bases desechables en el mismo servidor de PostgreSQL y no tocan la de
trabajo.

## Documentos

- [PRODUCTO.md](./docs/PRODUCTO.md): qué hace la plataforma y sus reglas. Es lo vigente.
- [RETOMAR.md](./docs/RETOMAR.md): qué falta por terminar y qué queda por decidir.
- [API_RUNTIME.md](./docs/API_RUNTIME.md): cómo trabaja la API por dentro.
- [WEB.md](./docs/WEB.md): cómo está hecha la web y cómo se agrega una pantalla.
- [PUBLICAR.md](./docs/PUBLICAR.md): cómo publicar una versión y cómo regresar.
- [OPERATIONS.md](./docs/OPERATIONS.md): cómo se opera la que está en uso.
- [PLAY_STORE.md](./docs/PLAY_STORE.md): cómo llevarla a la tienda de Android.
- [REDISENO-FLUJOS.md](./docs/REDISENO-FLUJOS.md): decisiones de diseño de la primera versión.
- [MIGRATION_STRATEGY.md](./docs/MIGRATION_STRATEGY.md) y
  [WORDPRESS_FUNCTIONS_AUDIT.md](./docs/WORDPRESS_FUNCTIONS_AUDIT.md): de dónde venimos.
