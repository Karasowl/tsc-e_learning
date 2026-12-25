# Instalar en una computadora de la oficina

Todo corre en una sola computadora: la web, la API, la base, los respaldos diarios y la entrada con
HTTPS. No hace falta Vercel ni el servidor de Hostinger. Los comandos están en `oficina/tsc.sh`.

## Qué hace falta

| Qué | Para qué |
| --- | --- |
| Linux de 64 bits (Debian o Ubuntu Server) con Docker, git y openssl | Puede ser una máquina virtual. Con 2 procesadores, 6 GB de memoria y 60 GB de disco alcanza para empezar. Los videos subidos son lo que más ocupa. |
| Dos direcciones de internet propias, una para la app y otra para la API | Por ejemplo `capacita.empresa.mx` y `api-capacita.empresa.mx`. La de la app sale en el código QR de cada constancia, así que conviene que sea la definitiva. |
| Una forma de entrar desde fuera | Ver abajo. Los guardias usan la app en su servicio, con sus datos, no en la red de la oficina. |
| Un segundo disco, un NAS o una carpeta de red | Para los respaldos. En el mismo disco no sirven si se descompone. |
| Un no-break (UPS) | Aguanta los cortes breves y evita dañar el disco. |

**El HTTPS no es opcional.** Con una dirección como `http://192.168.x.x` la app abre, pero el teléfono no
deja instalarla, usarla sin señal ni recibir avisos, y Google no permite entrar.

## Cómo entran los teléfonos

| | Túnel de Cloudflare | Puertos del módem |
| --- | --- | --- |
| Qué se hace | Se crea un túnel en Cloudflare y se copia su token. La computadora se conecta sola hacia afuera. | Se abren el 80 y el 443 del módem hacia esta computadora, y las dos direcciones apuntan a la IP de la oficina. |
| Sirve si el proveedor no da IP pública o la cambia | Sí | No |
| La oficina queda expuesta a internet | No | Sí, esos dos puertos |
| Qué pide | Que el dominio use los servidores de nombres de Cloudflare. Antes de cambiarlos se copian todos los registros, sobre todo los del correo. | Una IP pública fija |

Se recomienda el túnel. En Cloudflare se agregan las dos direcciones al túnel, y las dos apuntan a
`http://puerta:80`.

En los dos casos la velocidad **de subida** de la oficina reparte las clases a todos. Los videos pesados
conviene subirlos a YouTube como "no listado" y pegar el enlace en la clase.

## Instalar

```bash
git clone https://github.com/Karasowl/tsc-e_learning.git && cd tsc-e_learning/oficina
```

```bash
./tsc.sh configurar
```

Pregunta las dos direcciones y la forma de entrar, y crea las llaves en `oficina/.env`. Ahí mismo se
llenan, si se van a usar:

- **Correo:** `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` y `SMTP_FROM`. Sin ellos la app funciona, y los
  enlaces de acceso se mandan por WhatsApp.
- **Respaldos:** `CARPETA_RESPALDOS`, con la ruta completa del otro disco.
- **Google:** `GOOGLE_CLIENT_ID`. En la consola de Google se autoriza la dirección de la app.

```bash
./tsc.sh encender
```

La primera vez tarda varios minutos. Después se crea la primera cuenta, que enseña un enlace para elegir
su contraseña:

```bash
./tsc.sh primera-cuenta "Nombre Completo" correo@empresa.mx
```

### Si se traen los datos del servidor anterior

En lugar de crear la primera cuenta:

1. En `oficina/.env` se pone `SUPERADMIN_EMAIL` con el correo de una cuenta de administración que ya existe.
2. En el servidor anterior se saca la base con `pg_dump -Fc` y se copia a la carpeta de respaldos con el
   nombre `base-anterior.dump`. Sus archivos (`/app/storage`) se copian a `archivos/`, en esa misma carpeta.
3. `./tsc.sh restaurar base-anterior.dump`. Pone la base al día con esta versión.
4. Se sigue "La primera vez con esta versión", en [PUBLICAR.md](./PUBLICAR.md).

El servidor anterior se deja encendido, sin que nadie lo use, hasta comprobar que todo pasó bien.

## Que vuelva sola después de un apagón

La app se enciende con Docker. Falta que la computadora y Docker también lo hagan:

- Docker al arrancar: `sudo systemctl enable docker`.
- En el BIOS, la opción de encender al regresar la luz ("Restore on AC Power Loss" o parecida).
- Si es una máquina virtual, su opción de iniciar con el servidor.
- Que la computadora no se suspenda.

Se comprueba una vez de verdad: se desconecta, se conecta y, sin tocar nada, la app tiene que abrir.

## Respaldos

Se hace uno cada día a las 3 de la mañana. Si la computadora estaba apagada, se hace al encender. Se
guardan los últimos 30 de la base y una copia de todos los archivos. Las llaves van en `secretos.env`, así
que esa carpeta se cuida como una contraseña.

```bash
./tsc.sh estado
```

```bash
./tsc.sh respaldar
```

```bash
./tsc.sh restaurar base-AAAA-MM-DD_HHMMSS.dump
```

Restaurar guarda antes cómo estaba todo. Conviene practicarlo cada tres meses.

**Si se descompone la computadora:** en la nueva se clona el proyecto, se copia `secretos.env` como
`oficina/.env`, se corrige ahí `CARPETA_RESPALDOS`, y se corre `./tsc.sh encender` y luego `restaurar`.

## Poner una versión nueva

A una hora en que nadie esté presentando un examen:

```bash
./tsc.sh actualizar
```

Respalda, baja la versión nueva y la enciende. Si algo sale mal, se regresa con `git checkout` a la versión
anterior, `./tsc.sh encender` y `./tsc.sh restaurar` con el respaldo que se acaba de hacer.

## Qué está probado

El 25 de diciembre de 2026 se instaló completa en una computadora de prueba con certificados internos:
primera cuenta, entrada con HTTPS, respaldo, apagar todas las piezas de golpe y recuperar un respaldo con su
base y sus archivos. Falta probar en la computadora real el túnel, el certificado público, el correo y un
apagón de verdad.
