#!/usr/bin/env bash
# TMX — Deploy em VPS Ubuntu/Debian com Docker + Caddy (HTTPS automático)
#
# Uso (dentro da pasta do projeto, já clonada no VPS):
#   chmod +x scripts/deploy-vps.sh
#   ./scripts/deploy-vps.sh
#
# O script:
#   1. Instala Docker e Caddy, se ainda não existirem
#   2. Pergunta o domínio e a senha do admin (sem mostrar na tela)
#   3. Cria/atualiza o .env com JWT_SECRET, ADMIN_PASSWORD e CORS_ORIGIN
#   4. Sobe o TMX com docker compose (banco e uploads em volumes)
#   5. Configura o Caddy com o seu domínio e recarrega (HTTPS automático)
#
# Pré-requisito: o DNS do domínio já deve apontar para o IP deste VPS
# (registro A), senão o Caddy não consegue emitir o certificado.
# NUNCA commite o .env gerado por este script.

set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode com sudo: sudo ./scripts/deploy-vps.sh"
  exit 1
fi

# --- 0. Ir para a raiz do projeto (pasta acima de scripts/) ---
cd "$(dirname "$0")/.."
if [ ! -f docker-compose.yml ]; then
  echo "Erro: docker-compose.yml não encontrado. Rode dentro da pasta do TMX."
  exit 1
fi

# --- 1. Dependências ---
echo "[1/5] Instalando Docker e Caddy (se necessário)..."
apt-get update -qq
apt-get install -y -qq curl git openssl debian-keyring debian-archive-keyring apt-transport-https > /dev/null

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Erro: Docker Compose não disponível após a instalação."
  exit 1
fi
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list > /dev/null
  apt-get update -qq
  apt-get install -y -qq caddy > /dev/null
fi

# --- 2. Perguntas ---
read -r -p "Domínio do TMX (ex: tmx.seudominio.com): " DOMAIN
if [ -z "$DOMAIN" ]; then echo "Domínio é obrigatório."; exit 1; fi

read -r -s -p "Senha do administrador inicial (não aparece na tela): " ADMIN_PASSWORD
echo
if [ "${#ADMIN_PASSWORD}" -lt 8 ]; then echo "A senha precisa ter ao menos 8 caracteres."; exit 1; fi

read -r -p "E-mail do admin [admin@tmx.local]: " ADMIN_EMAIL
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@tmx.local}"
read -r -p "Usuário do admin [admin]: " ADMIN_USERNAME
ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"

# --- 3. .env ---
echo "[2/5] Configurando .env..."
JWT_SECRET="$(openssl rand -hex 32)"
if [ ! -f .env ]; then
  cp .env.example .env
fi
# Atualiza (ou adiciona) as chaves sem duplicar e sem exibir valores no log.
set_env() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
}
set_env JWT_SECRET "$JWT_SECRET"
set_env ADMIN_USERNAME "$ADMIN_USERNAME"
set_env ADMIN_EMAIL "$ADMIN_EMAIL"
set_env ADMIN_PASSWORD "$ADMIN_PASSWORD"
set_env CORS_ORIGIN "https://${DOMAIN}"
set_env PORT "3000"
set_env NODE_ENV "production"
chmod 600 .env

# --- 4. Subir o TMX ---
echo "[3/5] Subindo o TMX com Docker..."
mkdir -p data uploads
docker compose up --build -d
sleep 5
if ! curl -fsS http://localhost:3000/api/health >/dev/null; then
  echo "Atenção: o TMX não respondeu em http://localhost:3000/api/health"
  echo "Veja os logs com: docker compose logs -f"
  exit 1
fi

# --- 5. Caddy (HTTPS) ---
echo "[4/5] Configurando Caddy para https://${DOMAIN}..."
sed "s/tmx.seudominio.com/${DOMAIN}/" Caddyfile > /etc/caddy/Caddyfile
systemctl enable --now caddy >/dev/null 2>&1 || true
systemctl reload caddy
sleep 3

echo "[5/5] Pronto!"
echo "Acesse: https://${DOMAIN}"
echo "Login: ${ADMIN_USERNAME} (${ADMIN_EMAIL})"
echo "Troque a senha no primeiro acesso, em Perfil."
echo "Logs: docker compose logs -f"
echo "Backup: ./scripts/backup.sh"
