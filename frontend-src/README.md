# 口语复盘 · 每日美式口语闯关（纯前端 + Google Apps Script 同步）

## 部署到 GitHub Pages
1. 新建 GitHub 仓库，把本压缩包里的全部内容（`.github/` 和 `frontend/`）上传到仓库根目录，推送到 `main` 分支。
2. 仓库 Settings → Pages → Build and deployment → Source 选「GitHub Actions」。
3. 每次推送到 main 会自动构建并发布，地址形如 `https://你的用户名.github.io/仓库名/`。
   （已设置 Vite `base: './'` + HashRouter，子路径不白屏，刷新子页面不 404。）

## 本地开发
```bash
cd frontend
yarn install
yarn dev      # http://localhost:3000
yarn build    # 产物在 frontend/dist
```

## 配置 Google Apps Script
- 打开应用「设置」→ 复制「Apps Script 示例代码」→ 粘贴到复盘文档的 扩展程序 → Apps Script → 部署为 Web 应用（执行身份：我；谁可以访问：任何人）。
- 把 Web 应用 URL 粘贴到「设置」并保存（保存在浏览器 localStorage）；也可以直接修改 `frontend/src/lib/config.ts` 里的 `DEFAULT_GAS_URL`。
- 同一个链接：不带参数返回复盘原文；`?action=getState` 读取进度与生词本；POST（text/plain）`saveProgress` / `upsertVocab` / `deleteVocab` 写入。
- 未配置或网络不通时自动使用本地数据（本地模式 / 离线模式），恢复后自动补传。
