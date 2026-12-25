#!/usr/bin/env bash
# Uso:  ./deploy/deploy.sh                       -> HTTP :3000
#       DOMAIN=finanzas.ejemplo.com ./deploy/deploy.sh   -> HTTPS
# Varios nodos:  IMAGE=registro.ejemplo.com/finanzas:1.0 ./deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(docker info --format '{{.Swarm.ControlAvailable}}')" != "true" ]; then
  echo "Este nodo no es manager de un Swarm. Ejecuta primero: docker swarm init" >&2
  exit 1
fi

export IMAGE="${IMAGE:-finanzas:$(date +%Y%m%d%H%M%S)}"
nodes=$(docker node ls -q | wc -l)
if [ "$nodes" -gt 1 ] && [[ "$IMAGE" != */* ]]; then
  echo "Con $nodes nodos, IMAGE debe apuntar a un registro (ej. registro.ejemplo.com/finanzas:1.0)" >&2
  exit 1
fi

docker build -t "$IMAGE" .
if [[ "$IMAGE" == */* ]]; then docker push "$IMAGE"; fi

# Fija la base de datos a un nodo (este, si aún no hay ninguno marcado)
if [ -z "$(docker node ls -q --filter node.label=finanzas.db=true)" ]; then
  docker node update --label-add finanzas.db=true "$(docker info --format '{{.Swarm.NodeID}}')" >/dev/null
fi

random() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
if ! docker secret inspect finanzas_db_password >/dev/null 2>&1; then
  random | docker secret create finanzas_db_password - >/dev/null
fi
if ! docker secret inspect finanzas_app_password >/dev/null 2>&1; then
  password="${APP_PASSWORD:-$(random)}"
  printf '%s' "$password" | docker secret create finanzas_app_password - >/dev/null
  echo "================================================================"
  echo " Usuario: ${APP_USER:-admin}"
  echo " Contraseña: $password"
  echo " Guárdala ahora: no se vuelve a mostrar."
  echo "================================================================"
fi

overlay=stack.local.yml
if [ -n "${DOMAIN:-}" ]; then overlay=stack.tls.yml; fi

docker stack deploy --detach=false --prune -c stack.yml -c "$overlay" finanzas
