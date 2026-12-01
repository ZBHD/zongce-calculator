# 平台超管部署手册

## 域名

- 主业务：`https://zc.example.com`
- 平台控制台：`https://admin.zc.example.com`

两个域名共用 Node 服务端口，但前端路由和权限独立。只有 `super_admin` 可以访问 `/platform/*` 和 `/api/platform/*`。

## 首次引导

部署完成并确认迁移成功后，在服务器上执行：

```bash
cd /opt/zongce-root/server
node scripts/bootstrap-platform-admin.js
```

命令只在终端输出一次性账号和密码。密码不得写入仓库、工单、审计 metadata、shell 历史或截图；首次登录必须修改密码。

## 发布与回滚

部署脚本会在交换目录前备份应用和数据库，执行幂等迁移 `add-platform-admin.js`，配置两个 Nginx server block，并申请两个域名的证书。失败时恢复上一版 `client/` 与 `server/`，不会执行数据库重置。

## 验证清单

```bash
curl -fsS https://admin.zc.example.com/api/health
curl -I https://admin.zc.example.com/platform/dashboard
```

登录后验证：

1. 超管进入 `/platform/dashboard`。
2. 校管访问 `/api/platform/overview` 返回 `403`。
3. 总览、注册信息、账号治理、审计详情、安全设置均可加载。
4. 修改平台设置后审计日志包含 request_id、actor_role、before_state、after_state。
5. 主业务域名的学生、院级、校级入口保持可用。
