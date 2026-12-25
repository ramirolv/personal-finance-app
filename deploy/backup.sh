#!/usr/bin/env bash
# Ejecutar en el nodo donde corre la base de datos.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
db=$(docker ps -q --filter label=com.docker.swarm.service.name=finanzas_db | head -n1)
[ -n "$db" ] || { echo "La base de datos no corre en este nodo" >&2; exit 1; }
file="backups/finanzas-$(date +%Y%m%d-%H%M%S).sql.gz"
docker exec "$db" pg_dump -U finanzas --clean --if-exists finanzas | gzip > "$file.tmp"
mv "$file.tmp" "$file"
echo "$file"
