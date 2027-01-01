# Decap CMS OAuth Worker

本目录用于单独部署 GitHub OAuth 代理。它不是 Cloudflare Pages Function，应该创建为独立 Cloudflare Worker。

## Cloudflare Worker 配置

1. Cloudflare 控制台 → Workers & Pages → Create → Worker，名称建议 `llp-blog-decap-auth`。
2. 打开 Worker 编辑器，把本目录的 `worker.js` 全部复制进去并部署。
3. Settings → Variables and Secrets 添加：
   - `GITHUB_CLIENT_ID`：OAuth App 的 Client ID（普通变量即可）。
   - `GITHUB_CLIENT_SECRET`：OAuth App 的 Client Secret，类型必须选 Secret。
   - `CMS_ORIGIN`：`https://llp-blog.cc.cd`。
   - 私有仓库才需要额外设置 `GITHUB_SCOPE` 为 `repo,user`；公开仓库默认 `public_repo,user`。
4. 保存并部署，复制 Worker 地址，例如 `https://llp-blog-decap-auth.<账号>.workers.dev`。

## GitHub OAuth App

新建一个 OAuth App，不要覆盖现有应用：

- Homepage URL：填 Worker 地址。
- Authorization callback URL：Worker 地址后加 `/callback`，例如 `https://llp-blog-decap-auth.<账号>.workers.dev/callback`。

## CMS

在 `public/admin/config.yml` 中把 `backend.base_url` 的占位值替换为 Worker 地址，保留 `auth_endpoint: /auth`。完成后提交到 main，Pages 自动部署后访问 `https://llp-blog.cc.cd/admin/`。

## 图片

上传文件存入仓库 `public/uploads/`，正文中引用 `/uploads/文件名`。Astro 会将 public 目录原样复制到网站根目录。不要把 `/_astro` 用作上传目录；它是构建生成的资源目录。

## 安全

Worker 在 GitHub OAuth 授权时生成 256-bit 随机 state，并用 Secure、HttpOnly、SameSite=Lax Cookie 校验回调；Client Secret 只放 Cloudflare Secret；回传消息目标固定为 `CMS_ORIGIN`。不要把任何 Secret、token 或密码发到聊天或提交到仓库。
