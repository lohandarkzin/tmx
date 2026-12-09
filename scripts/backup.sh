#!/usr/bin/env bash
# TMX — Backup do banco e dos uploads
#
# Uso (na pasta do projeto):
#   chmod +x scripts/backup.sh
#   ./scripts/backup.sh
#
# Cria backups/tmx-backup-AAAA-MM-DD-HHMMSS.tar.gz com data/ e uploads/
# e mantém apenas os 7 backups mais recentes.
# Para restaurar: pare o TMX, extraia o .tar.gz na pasta do projeto e suba de novo.

set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p backups
STAMP="$(date +%Y-%m-%d-%H%M%S)"
FILE="backups/tmx-backup-${STAMP}.tar.gz"

# Para o banco SQLite não ser copiado no meio de uma escrita,
# fazemos uma cópia consistente com o comando .backup do sqlite3
# quando ele existir; senão, copiamos os arquivos diretamente.
if command -v sqlite3 >/dev/null 2>&1 && [ -f data/tmx.db ]; then
  mkdir -p .backup-tmp
  sqlite3 data/tmx.db ".backup .backup-tmp/tmx.db"
  tar -czf "$FILE" .backup-tmp/tmx.db uploads
  rm -rf .backup-tmp
else
  tar -czf "$FILE" data uploads
fi

# Mantém só os 7 mais recentes
ls -t backups/tmx-backup-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm -f

echo "Backup criado: $FILE"
ls -lh "$FILE"
