#!/usr/bin/env bash
set -euo pipefail
APP=${APP:-/opt/zongce-root}
DOMAIN=${DOMAIN:-zc.example.com}
ADMIN_DOMAIN=${ADMIN_DOMAIN:-admin.zc.example.com}
RESET_DATABASE=${RESET_DATABASE:-false}
mkdir -p "$APP"
ARCHIVE=${ARCHIVE:-/tmp/deploy-root.tar.gz}
if [ ! -s "$ARCHIVE" ]; then
  echo "deployment archive is missing or empty: $ARCHIVE" >&2
  exit 1
fi
if ! tar -tzf "$ARCHIVE" >/dev/null 2>&1; then
  echo "deployment archive is not a valid gzip tar: $ARCHIVE" >&2
  exit 1
fi
stamp=$(date +%Y%m%d-%H%M%S)
staging=$(mktemp -d "$APP/.deploy-staging.XXXXXX")
previous=""
swap_active=0
client_saved=0
server_saved=0
client_installed=0
server_installed=0
rollback_deployment() {
  status=$?
  if [ "$status" -ne 0 ] && [ "$swap_active" -eq 1 ] && [ -n "$previous" ] && [ -d "$previous" ]; then
    if [ "$client_installed" -eq 1 ]; then rm -rf "$APP/client"; fi
    if [ "$server_installed" -eq 1 ]; then rm -rf "$APP/server"; fi
    if [ "$client_saved" -eq 1 ]; then mv "$previous/client" "$APP/client"; fi
    if [ "$server_saved" -eq 1 ]; then
      mv "$previous/server" "$APP/server"
      pm2 restart zongce-root-server --update-env >/dev/null 2>&1 || true
    fi
  fi
  rm -rf "$staging"
  exit "$status"
}
trap rollback_deployment EXIT
tar -xzf "$ARCHIVE" -C "$staging"
if [ ! -d "$staging/client" ] || [ ! -d "$staging/server" ] || [ ! -f "$staging/server/package.json" ]; then
  echo "deployment archive has an unexpected layout (expected client/, server/package.json)" >&2
  exit 1
fi
if [ -d "$APP/server" ]; then
  # Carry runtime state into the validated release before swapping directories.
  for runtime_dir in uploads logs; do
    if [ -d "$APP/server/$runtime_dir" ]; then
      mkdir -p "$staging/server/$runtime_dir"
      cp -a "$APP/server/$runtime_dir/." "$staging/server/$runtime_dir/"
    fi
  done
  if [ -f "$APP/server/.env" ]; then
    cp -a "$APP/server/.env" "$staging/server/.env"
  fi
fi
if [ -d "$APP/server" ]; then
  mkdir -p "$APP/backups"
  tar --exclude='server/.env' --exclude='server/node_modules' --exclude='server/uploads' --exclude='server/logs' \
    -czf "$APP/backups/app-$stamp.tar.gz" -C "$APP" client server
  chmod 600 "$APP/backups/app-$stamp.tar.gz"
  if mariadb -uroot -e 'USE zongce_db' >/dev/null 2>&1; then
    mariadb-dump -uroot --single-transaction --routines --events zongce_db | gzip > "$APP/backups/db-$stamp.sql.gz"
    chmod 600 "$APP/backups/db-$stamp.sql.gz"
  fi
fi
previous=$(mktemp -d "$APP/.deploy-previous.XXXXXX")
swap_active=1
if [ -e "$APP/client" ]; then
  mv "$APP/client" "$previous/client"
  client_saved=1
fi
if [ -e "$APP/server" ]; then
  mv "$APP/server" "$previous/server"
  server_saved=1
fi
mv "$staging/client" "$APP/client"
client_installed=1
mv "$staging/server" "$APP/server"
server_installed=1
mkdir -p "$APP/server/uploads" "$APP/server/logs"
if [ ! -f "$APP/.db_password" ]; then
  openssl rand -base64 36 > "$APP/.db_password"
  chmod 600 "$APP/.db_password"
fi
DBPASS=$(cat "$APP/.db_password")
if [ "$RESET_DATABASE" = "true" ]; then
  # Destructive operation is opt-in and keeps a rollback dump first.
  mkdir -p "$APP/backups"
  if mariadb -uroot -e 'USE zongce_db' >/dev/null 2>&1; then
    mariadb-dump -uroot --single-transaction --routines --events zongce_db | gzip > "$APP/backups/zongce_db-$(date +%Y%m%d-%H%M%S).sql.gz"
  fi
  mariadb -uroot -e 'DROP DATABASE IF EXISTS zongce_db; CREATE DATABASE zongce_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
fi
mariadb -uroot -e 'CREATE DATABASE IF NOT EXISTS zongce_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
TABLE_COUNT=$(mariadb -N -uroot zongce_db -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='zongce_db' AND table_name='users'")
if [ "$TABLE_COUNT" = "0" ]; then
  mariadb -uroot zongce_db < "$APP/server/init.sql"
fi
mariadb -uroot <<SQL
CREATE USER IF NOT EXISTS 'zongce_app'@'127.0.0.1' IDENTIFIED BY '$DBPASS';
ALTER USER 'zongce_app'@'127.0.0.1' IDENTIFIED BY '$DBPASS';
GRANT ALL PRIVILEGES ON zongce_db.* TO 'zongce_app'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
if [ ! -f "$APP/server/.env" ]; then
  JWT=$(openssl rand -hex 48)
  cat > "$APP/server/.env" <<EOF
NODE_ENV=production
PORT=3001
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=zongce_app
DB_PASSWORD=$DBPASS
DB_NAME=zongce_db
JWT_SECRET=$JWT
ALLOWED_ORIGINS=https://$DOMAIN,https://$ADMIN_DOMAIN
BUSINESS_DOMAIN=https://$DOMAIN
PLATFORM_DOMAIN=https://$ADMIN_DOMAIN
COOKIE_SECURE=true
COOKIE_SAMESITE=lax
COOKIE_PATH=/
AUTH_COOKIE_ONLY=true
ENABLE_HSTS=true
EOF
else
  # Keep existing secrets and operational settings; update only public-origin security flags.
  sed -i "s#^ALLOWED_ORIGINS=.*#ALLOWED_ORIGINS=https://${DOMAIN},https://${ADMIN_DOMAIN}#" "$APP/server/.env"
  if grep -q '^BUSINESS_DOMAIN=' "$APP/server/.env"; then sed -i "s#^BUSINESS_DOMAIN=.*#BUSINESS_DOMAIN=https://${DOMAIN}#" "$APP/server/.env"; else printf '\nBUSINESS_DOMAIN=https://%s\n' "$DOMAIN" >> "$APP/server/.env"; fi
  if grep -q '^PLATFORM_DOMAIN=' "$APP/server/.env"; then sed -i "s#^PLATFORM_DOMAIN=.*#PLATFORM_DOMAIN=https://${ADMIN_DOMAIN}#" "$APP/server/.env"; else printf '\nPLATFORM_DOMAIN=https://%s\n' "$ADMIN_DOMAIN" >> "$APP/server/.env"; fi
  sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' "$APP/server/.env"
  sed -i 's/^ENABLE_HSTS=.*/ENABLE_HSTS=true/' "$APP/server/.env"
fi
chmod 600 "$APP/server/.env"
cd "$APP/server"
npm ci --omit=dev --no-audit --registry=https://registry.npmmirror.com
node -e "require('dotenv'); require('express'); console.log('runtime dependencies verified')"
node src/migrations/add-audit-events-table.js
node src/migrations/add-revoked-tokens-table.js
node src/migrations/add-attachment-metric-binding.js
node src/migrations/add-platform-admin.js
node src/migrations/add-platform-control-plane.js
npm install -g pm2 >/dev/null 2>&1 || true
pm2 delete zongce-root-server >/dev/null 2>&1 || true
pm2 start src/index.js --name zongce-root-server
pm2 save >/dev/null
cat > /etc/nginx/sites-available/zongce-root <<'NGINX'
server {
    listen 80;
    server_name __ZONGCE_DOMAIN__;
    client_max_body_size 12m;
    location = /zongce { return 301 /; }
    location ^~ /zongce/ { return 301 /; }
    location /api/ {
        proxy_pass http://127.0.0.1:3001/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location /uploads/ {
        proxy_pass http://127.0.0.1:3001/uploads/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location / {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX
sed -i "s/__ZONGCE_DOMAIN__/${DOMAIN}/g" /etc/nginx/sites-available/zongce-root
ln -sf /etc/nginx/sites-available/zongce-root /etc/nginx/sites-enabled/zongce-root
nginx -t
systemctl reload nginx
if ! command -v certbot >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq certbot python3-certbot-nginx
fi
certbot --nginx --non-interactive --agree-tos --register-unsafely-without-email --redirect -d "$DOMAIN"
cat > /etc/nginx/sites-available/zongce-admin <<'NGINX'
server {
    listen 80;
    server_name __ZONGCE_ADMIN_DOMAIN__;
    client_max_body_size 12m;
    location /api/ {
        proxy_pass http://127.0.0.1:3001/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location /uploads/ {
        proxy_pass http://127.0.0.1:3001/uploads/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location / {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX
sed -i "s/__ZONGCE_ADMIN_DOMAIN__/${ADMIN_DOMAIN}/g" /etc/nginx/sites-available/zongce-admin
ln -sf /etc/nginx/sites-available/zongce-admin /etc/nginx/sites-enabled/zongce-admin
certbot --nginx --non-interactive --agree-tos --register-unsafely-without-email --redirect -d "$ADMIN_DOMAIN"
pm2 restart zongce-root-server --update-env >/dev/null
pm2 save >/dev/null
nginx -t
systemctl reload nginx
sleep 2
curl -fsS -H "Host: $ADMIN_DOMAIN" http://127.0.0.1:3001/api/health
curl -fsS -H "Host: $DOMAIN" https://127.0.0.1/api/health -k
curl -fsS -H "Host: $DOMAIN" -o /dev/null -w '\nweb:%{http_code}\n' https://127.0.0.1/ -k
curl -fsS -H "Host: $ADMIN_DOMAIN" -o /dev/null -w '\nadmin-web:%{http_code}\n' https://127.0.0.1/ -k
rm -rf "$previous"
swap_active=0
rm -f "$ARCHIVE"
