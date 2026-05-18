#!/bin/bash

echo "=== 综测计算器系统部署脚本 ==="
echo "目标目录: /www/wwwroot/zongce_web/"
echo "访问URL: https://zhangzixuan2007.cn/zongce"
echo ""

# 1. 停止现有服务
echo "1. 停止现有服务..."
ssh your_server "cd /www/wwwroot/zongce && pm2 stop zongce-server || true"

# 2. 清理目标目录
echo "2. 清理目标目录..."
ssh your_server "rm -rf /www/wwwroot/zongce_web/*"

# 3. 复制前端文件
echo "3. 复制前端构建文件..."
scp -r client/dist/* your_server:/www/wwwroot/zongce_web/

# 4. 复制后端文件
echo "4. 复制后端文件..."
scp -r server/* your_server:/www/wwwroot/zongce_web/server/

# 5. 复制环境变量配置
echo "5. 复制配置文件..."
scp .env your_server:/www/wwwroot/zongce_web/server/.env

# 6. 创建上传目录
echo "6. 创建上传目录..."
ssh your_server "mkdir -p /www/wwwroot/zongce_web/server/uploads"

# 7. 设置权限
echo "7. 设置文件权限..."
ssh your_server "chmod -R 755 /www/wwwroot/zongce_web"
ssh your_server "chown -R www-data:www-data /www/wwwroot/zongce_web"

# 8. 启动后端服务
echo "8. 启动后端服务..."
ssh your_server "cd /www/wwwroot/zongce_web/server && npm install --production && pm2 start src/index.js --name zongce-server"

# 9. 重启Nginx
echo "9. 重启Nginx..."
ssh your_server "sudo systemctl restart nginx"

echo ""
echo "=== 部署完成！ ==="
echo "请验证:"
echo "1. 检查PM2进程: ssh your_server 'pm2 list'"
echo "2. 检查Nginx状态: ssh your_server 'sudo systemctl status nginx'"
echo "3. 查看日志: ssh your_server 'pm2 logs zongce-server --lines 20'"
echo ""
echo "访问地址: https://zhangzixuan2007.cn/zongce"