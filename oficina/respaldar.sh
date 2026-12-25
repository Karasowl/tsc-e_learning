#!/bin/sh
# Respaldo diario. Corre dentro del contenedor `respaldo`.
#   respaldar.sh        espera la hora de cada día. Si la computadora estuvo apagada, lo hace al encender
#   respaldar.sh ahora  hace uno en este momento
#
# En la carpeta quedan:
#   base-FECHA.dump   la base completa, uno por día
#   archivos/         copia de fotos, videos y documentos. Nunca cambian una vez subidos, así que solo
#                     se agregan los nuevos, y los que alguien borre en la app se conservan aquí
#   secretos.env      las llaves. Sin ellas, las constancias ya emitidas no se comprueban
set -eu
umask 077
cd /respaldos

respaldar() {
  nombre="base-$(date +%Y-%m-%d_%H%M%S).dump"
  rm -f ./*.a-medias
  pg_dump -Fc -f "$nombre.a-medias"
  # Uno que no se puede leer no es un respaldo.
  pg_restore --list "$nombre.a-medias" > /dev/null
  mkdir -p archivos
  cp -ru /archivos/. archivos/
  cp /secretos.env secretos.env
  sync
  mv "$nombre.a-medias" "$nombre"
  # Se cuentan archivos y no días: tras un mes apagada no se borran todos de golpe.
  ls -1r base-*.dump | tail -n +"$((DIAS_RESPALDO + 1))" | while read -r viejo; do rm -f "$viejo"; done
  echo "$(date '+%F %T') Respaldo listo: $nombre ($(du -h "$nombre" | cut -f1))"
}

if [ "${1:-}" = "ahora" ]; then
  respaldar
  exit
fi

while true; do
  ultimo="$(ls -1r base-*.dump 2> /dev/null | head -1 | cut -c6-15)"
  hora="$(date +%H)"
  hoy="$(date +%F)"
  ayer="$(date -d "@$(($(date +%s) - 86400))" +%F)"
  # Toca si hoy no hay y ya es la hora, o si tampoco lo hubo ayer.
  if [ "$ultimo" != "$hoy" ] && { [ "${hora#0}" -ge "$HORA_RESPALDO" ] || [ "$ultimo" != "$ayer" ]; }; then
    # En otro proceso: dentro de un `if`, sh no se detiene en el primer error.
    sh "$0" ahora || echo "$(date '+%F %T') FALLÓ el respaldo. Se intenta otra vez en diez minutos." >&2
  fi
  sleep 600
done
