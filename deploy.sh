#!/bin/bash
set -e
cd /www/wwwroot/zongce

TARGET_DIR=/www/wwwroot/personal_website/zongce

echo "[1/6] git pull..."
git pull origin master

echo "[2/6] 写入 .env..."
cat > /www/wwwroot/zongce/server/.env << 'ENVEOF'
PORT=3000
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF
DB_NAME=zongce_db
JWT_SECRET=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF
ALLOWED_ORIGINS=http://123.56.5.107,https://zhangzixuan2007.cn
ENVEOF

echo 'VITE_API_URL=/zongce/api' > /www/wwwroot/zongce/client/.env

echo "[3/6] 构建前端..."
cd /www/wwwroot/zongce/client
npm install --legacy-peer-deps
npm run build

echo "[4/6] 重建前端发布目录..."
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

echo "[5/6] 复制 dist..."
cp -r dist/* "$TARGET_DIR/"

echo "[6/6] 重启后端..."
pm2 restart zongce-server --update-env

echo "✓ 部署完成"
