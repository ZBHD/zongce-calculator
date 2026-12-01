# 虚拟院校验收演练

## Fixture

`server/scripts/seed_virtual_school.js` 默认只做 dry-run；写入必须显式使用
`--apply`，清理并重建必须使用 `--apply --reset`。fixture 使用 `VIRT26` 前缀，
只会删除自身前缀的数据，不会重置整库。

数据规模固定为：5 个学院、每院 3 个专业、每专业 2 个班、30 个班、每班 30 名学生、
每班稳定伪随机 2 名班委、每院 2 名辅导员且各管理 3 个班、5 名学院管理员和 1 名校级管理员。

## 临时凭据

使用 `--credentials-file=/root/<临时文件>` 时，脚本生成强随机密码并写入权限 `600` 的
文件，不把密码写入仓库。测试完成后必须执行 `shred -u /root/<临时文件>`（或等效的
安全删除命令）。

## 远端执行

```bash
cd /opt/zongce-root/server
set -a; . ./.env; set +a
node scripts/seed_virtual_school.js --apply --reset \
  --credentials-file=/root/zongce-fixture-credentials.json
PASS=$(node -e "const c=require('/root/zongce-fixture-credentials.json'); process.stdout.write(c.password)")
E2E_BASE_URL=https://HOST/api E2E_PASSWORD="$PASS" \
  node scripts/virtual-school-api-e2e.js
shred -u /root/zongce-fixture-credentials.json
```

API runner 是纯 HTTP 黑盒测试，覆盖登录/改密/注销、申报与重复申报、四级工作流、
申诉、报告范围、跨学院隔离、伪装文件拒绝、指标导入权限、并发重复提交、审计和学期锁定。
测试最后会锁定 fixture 学期；需要继续演示时重新执行一次不带
`--with-applications` 的 seed 重建即可。

## 真实浏览器验收

`artifacts/browser/full-ui-qa.mjs` 使用 Playwright Core 驱动真实 Chrome 页面，依次登录
校管、院管、辅导员、学生和班委，点击侧栏、打开学期/用户/填报/审核页面，并通过辅导员
页面实际创建一名学生。运行时通过环境变量注入临时密码：

```powershell
$env:UI_QA_PASSWORD = '临时密码'
$env:UI_QA_CHANGED_PASSWORD = '临时改密'
node artifacts/browser/full-ui-qa.mjs
```

脚本输出 `ui-flow-report.json`，并将每个角色的页面截图写入 `artifacts/browser/ui-flow-*.png`。
