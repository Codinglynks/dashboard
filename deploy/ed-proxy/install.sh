#!/usr/bin/env bash
# Installation d'ed-proxy sur Ubuntu Server 22.04 / 24.04 (à lancer en root).
#   sudo ./install.sh relais.exemple.fr
# Installe Node.js 22 et Caddy, copie le relais dans /opt/ed-proxy, génère la clé, active le service systemd
# et configure HTTPS. Idempotent : relançable pour mettre à jour (la clé existante est conservée).
set -euo pipefail

DOMAIN="${1:-}"
if [[ -z "$DOMAIN" ]]; then
  echo "Usage : sudo ./install.sh <nom-de-domaine>   (ex. relais.exemple.fr)" >&2
  exit 1
fi
if [[ $EUID -ne 0 ]]; then
  echo "Ce script doit être lancé en root (sudo)." >&2
  exit 1
fi
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

echo "==> Paquets de base"
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https openssl ufw

echo "==> Node.js 22 (NodeSource)"
if ! command -v node >/dev/null || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> Caddy (dépôt officiel)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Relais dans /opt/ed-proxy"
install -d -m 755 /opt/ed-proxy
install -m 644 "$HERE/server.mjs" /opt/ed-proxy/server.mjs
install -m 644 "$HERE/ed-proxy.service" /etc/systemd/system/ed-proxy.service

echo "==> Port local du relais (un port libre est choisi automatiquement)"
systemctl stop ed-proxy 2>/dev/null || true   # libère son propre port avant de tester
port_busy() { ss -ltn "( sport = :$1 )" 2>/dev/null | tail -n +2 | grep -q .; }
PORT="$(grep -s '^PORT=' /etc/ed-proxy.env | cut -d= -f2 || true)"
PORT="${PORT:-18080}"
while port_busy "$PORT"; do
  echo "    le port $PORT est déjà utilisé par un autre service, essai du suivant"
  PORT=$((PORT + 1))
done
echo "    port retenu : $PORT"

echo "==> Configuration /etc/ed-proxy.env (clé conservée si elle existe déjà)"
if [[ ! -f /etc/ed-proxy.env ]]; then
  KEY="$(openssl rand -base64 36 | tr -d '\n')"
  umask 077
  cat > /etc/ed-proxy.env <<ENV
RELAY_KEY=$KEY
PORT=$PORT
HOST=127.0.0.1
TRUST_PROXY=1
RATE_LIMIT_PER_MINUTE=120
ENV
else
  sed -i "s/^PORT=.*/PORT=$PORT/" /etc/ed-proxy.env
fi
chmod 600 /etc/ed-proxy.env

echo "==> Caddy : https://$DOMAIN -> 127.0.0.1:$PORT"
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	# Pas de journal d'accès (aucune directive « log ») : les requêtes contiennent des identifiants.
	reverse_proxy 127.0.0.1:$PORT
}
CADDY

echo "==> Validation de la configuration Caddy"
if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  echo "Caddyfile invalide :" >&2
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >&2 || true
  exit 1
fi

echo "==> Pare-feu (SSH, HTTP pour Let's Encrypt, HTTPS)"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "==> Démarrage"
systemctl daemon-reload
systemctl enable --now ed-proxy
systemctl restart ed-proxy
systemctl restart caddy || { journalctl -u caddy -n 30 --no-pager; exit 1; }
sleep 2

systemctl is-active --quiet ed-proxy && echo "ed-proxy : actif" || { journalctl -u ed-proxy -n 20 --no-pager; exit 1; }
curl -fsS "http://127.0.0.1:$PORT/healthz" && echo

KEY_VALUE="$(grep '^RELAY_KEY=' /etc/ed-proxy.env | cut -d= -f2-)"
cat <<DONE

============================================================
 Relais installé.

 À reporter dans Cloudflare, Worker « panel-api » :
   variable ED_API_BASE   = https://$DOMAIN/v3
   secret   ED_RELAY_KEY  = $KEY_VALUE

 Test (depuis n'importe où) :
   curl -s https://$DOMAIN/healthz
   curl -s -o /dev/null -w '%{http_code}\n' https://$DOMAIN/v3/login.awp        # 401 sans clé
============================================================
DONE
