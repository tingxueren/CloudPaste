# CloudPaste

- 文本和文件默认私密。修复预览、下载或缓存问题时，保留未登录访问限制。只用合成数据测试，别把真实分享、凭证或用户照片带进日志和截图。
- 窄桌面、手机主屏幕和横屏都要能在当前窗口完成操作。改布局时兼顾长标题、中英文和安全区，保留返回列表时的上下文。

## 本地验收

在仓库根目录用 Node.js 24。首次配置或锁文件变化后，在干净工作区执行以下命令。

```sh
(cd backend && npm ci --ignore-scripts)
(cd frontend && npm ci)
(cd frontend/tests && npm ci && npx playwright install chromium webkit)
```

Linux 缺少浏览器系统库时，参考 [发布检查](.github/workflows/release-checks.yml) 的安装步骤。完整验收只需运行 `npm --prefix frontend/tests test`，无需生产配置。

## 排查失败

- 在 `frontend/tests/test-results/` 或 Actions 的 `layout-failures` 里查看失败页面、语言、尺寸和截图。按原顺序缩放复现，静态打开同一宽度可能看不出问题。
- 新路由和交互分别补到 `frontend/tests/layout/run.cjs`、`scenes.cjs`。调整覆盖数量时说明原因。避免用放宽阈值或跳过浏览器处理回归。
- 发布走仓库工作流。保留发布前检查依赖，失败时先修复并重跑。仅验证时可手动运行 CloudPaste release checks。
