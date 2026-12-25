#!/usr/bin/env bash
# Los comandos de la instalación en la oficina. La guía es docs/OFICINA.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
umask 077

ayuda() {
  cat << 'FIN'
Se usa así: ./tsc.sh COMANDO

  configurar        pregunta las direcciones y crea las llaves (una sola vez)
  encender          arma la versión que está en esta carpeta y la enciende
  primera-cuenta "Nombre Completo" correo@empresa.mx
                    la de superadministración, en una instalación nueva
  estado            qué está encendido y cuándo fue el último respaldo
  respaldar         hace un respaldo en este momento
  restaurar ARCHIVO regresa la base y los archivos a ese respaldo
  actualizar        respalda, baja la versión nueva y la enciende
  registro [PIEZA]  lo que ha pasado: api, web, db, puerta, respaldo o tunel
  apagar            apaga todo sin borrar nada
FIN
}

alto() {
  echo "$1" >&2
  exit 1
}

c() { docker compose "$@" < /dev/null; }

valor() { sed -n "s/^$1=//p" .env | tail -1; }

poner() {
  local nuevo
  nuevo="$(mktemp .env.XXXXXX)"
  CLAVE="$1" VALOR="$2" awk 'index($0, ENVIRON["CLAVE"] "=") == 1 { print ENVIRON["CLAVE"] "=" ENVIRON["VALOR"]; next } { print }' .env > "$nuevo"
  mv "$nuevo" .env
}

con_env() { [ -f .env ] || alto "Falta la configuración. Empieza con: ./tsc.sh configurar"; }

dominio() {
  local escrito
  read -rp "$1: " escrito
  escrito="${escrito#http*://}"
  escrito="${escrito%%/*}"
  [[ "$escrito" =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$ ]] || alto "\"$escrito\" no es una dirección. Ejemplo: capacita.empresa.mx"
  printf '%s' "${escrito,,}"
}

configurar() {
  [ ! -f .env ] || alto "Ya está configurada. Para cambiar algo, edita oficina/.env y corre: ./tsc.sh encender"
  local web api modo token="" llave
  web="$(dominio 'Dirección de la app, por ejemplo capacita.empresa.mx')"
  api="$(dominio 'Dirección de la API, por ejemplo api-capacita.empresa.mx')"
  [ "$web" != "$api" ] || alto "Tienen que ser dos direcciones distintas."
  echo "¿Cómo van a entrar los teléfonos?"
  echo "  1) Por un túnel de Cloudflare: no se abre nada en el módem"
  echo "  2) Por los puertos 80 y 443, abiertos en el módem hacia esta computadora"
  read -rp "Escribe 1 o 2: " modo
  case "$modo" in
    1) read -rsp "Token del túnel (no se ve al pegarlo): " token && echo && [ -n "$token" ] || alto "Falta el token del túnel." ;;
    2) ;;
    *) alto "Escribe 1 o 2." ;;
  esac
  trap 'rm -f .env .env.??????' ERR
  cp ejemplo.env .env
  poner WEB_DOMAIN "$web"
  poner API_DOMAIN "$api"
  poner VAPID_SUBJECT "https://$web"
  for llave in JWT_SECRET SEAL_SECRET POSTGRES_PASSWORD; do
    poner "$llave" "$(openssl rand -hex 32)"
  done
  if [ "$modo" = 1 ]; then
    poner COMPOSE_PROFILES tunel
    poner TUNNEL_TOKEN "$token"
    poner ESQUEMA http://
    poner CONFIAR_EN private_ranges
    # Quien esté en la red de la oficina también entra por el túnel, con HTTPS.
    poner PUERTO_HTTP 127.0.0.1:8080
    poner PUERTO_HTTPS 127.0.0.1:8443
  fi
  trap - ERR
  echo "Listo. Quedó en oficina/.env. Falta el correo (SMTP) si se va a usar. Sigue: ./tsc.sh encender"
}

encender() {
  con_env
  c build api web
  if [ -z "$(valor VAPID_PRIVATE_KEY)" ]; then
    local llaves
    llaves="$(docker run --rm localhost/tsc-api node --input-type=module -e 'import { generateVAPIDKeys } from "web-push"; const { publicKey, privateKey } = generateVAPIDKeys(); console.log(publicKey, privateKey)')"
    poner VAPID_PUBLIC_KEY "${llaves% *}"
    poner VAPID_PRIVATE_KEY "${llaves#* }"
  fi
  mkdir -p "$(carpeta)"
  c up -d --wait --wait-timeout 300 db api web puerta || {
    c logs --tail 30 prepara api
    alto "No encendió. Arriba está el motivo."
  }
  c up -d
  echo "Encendida en https://$(valor WEB_DOMAIN)"
}

carpeta() {
  local ruta
  ruta="$(valor CARPETA_RESPALDOS)"
  printf '%s' "${ruta:-./respaldos}"
}

respaldar() {
  con_env
  c run --rm respaldo ahora
}

restaurar() {
  con_env
  local archivo
  archivo="$(basename "${1:-}")"
  [ -n "$archivo" ] || alto "Di cuál. Los que hay: $(ls "$(carpeta)" | grep '\.dump$' | tr '\n' ' ')"
  c run --rm --no-deps --entrypoint test respaldo -f "/respaldos/$archivo" || alto "No existe $archivo en $(carpeta)."
  echo "Se va a regresar todo a $archivo. Lo que se hizo después deja de verse en la app."
  read -rp "Escribe SI para seguir: " sigue
  [ "$sigue" = SI ] || alto "No se cambió nada."
  c up -d --wait db
  c stop api respaldo
  # Por si se escogió el equivocado: antes se guarda cómo estaba.
  c run --rm respaldo ahora
  c run --rm --entrypoint sh respaldo -euc '
    dropdb --force --if-exists --maintenance-db=postgres "$PGDATABASE"
    createdb --maintenance-db=postgres "$PGDATABASE"
    pg_restore --no-owner --exit-on-error -d "$PGDATABASE" "/respaldos/$1"
    if [ -d /respaldos/archivos ]; then cp -ru /respaldos/archivos/. /archivos/; fi' sh "$archivo"
  c up -d
  echo "Listo. La app quedó como en $archivo."
}

actualizar() {
  respaldar
  git pull --ff-only
  encender
}

estado() {
  con_env
  c ps --all --format 'table {{.Service}}\t{{.Status}}'
  echo
  echo "Últimos respaldos en $(carpeta):"
  c run --rm --no-deps --entrypoint sh respaldo -c 'ls -1r /respaldos | grep "\.dump$" | head -3; df -h /respaldos | tail -1 | awk "{ print \"Espacio libre: \" \$4 }"'
}

case "${1:-}" in
  configurar) configurar ;;
  encender) encender ;;
  primera-cuenta) con_env && c exec -T api node dist/scripts/first-account.js "${2:-}" "${3:-}" ;;
  estado) estado ;;
  respaldar) respaldar ;;
  restaurar) restaurar "${2:-}" ;;
  actualizar) actualizar ;;
  registro) con_env && c logs --tail 200 ${2:+"$2"} ;;
  apagar) con_env && c stop ;;
  *) ayuda ;;
esac
