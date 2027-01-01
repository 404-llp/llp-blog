/**
 * Decap CMS GitHub OAuth proxy. Deploy as a separate Cloudflare Worker.
 * Required bindings: GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET (Secret), CMS_ORIGIN.
 * Optional GITHUB_SCOPE: public_repo,user (public repo) or repo,user (private repo).
 */
const COOKIE = "__Host-decap_oauth_state";
const randomState = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
};
const getCookie = (request, name) => {
  const prefix = name + "=";
  return (request.headers.get("Cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(prefix))?.slice(prefix.length) || "";
};
const originOnly = value => {
  try { const u = new URL(value); return u.protocol === "https:" && u.origin === value ? value : null; }
  catch { return null; }
};
const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

async function auth(request, env, url) {
  const cmsOrigin = originOnly(env.CMS_ORIGIN || "");
  if (!env.GITHUB_CLIENT_ID || !cmsOrigin) return new Response("Worker configuration missing or CMS_ORIGIN invalid.", { status: 503 });
  const state = randomState();
  const target = new URL("https://github.com/login/oauth/authorize");
  target.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  target.searchParams.set("redirect_uri", url.origin + "/callback");
  target.searchParams.set("scope", env.GITHUB_SCOPE || "public_repo,user");
  target.searchParams.set("state", state);
  return new Response(null, { status: 302, headers: {
    ...noStore, location: target.toString(),
    "set-cookie": COOKIE + "=" + state + "; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=Lax"
  }});
}

async function callback(request, env, url) {
  const cmsOrigin = originOnly(env.CMS_ORIGIN || "");
  const clearCookie = COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax";
  const state = url.searchParams.get("state") || "";
  const saved = getCookie(request, COOKIE);
  if (!cmsOrigin || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return new Response("Worker configuration missing.", { status: 503 });
  if (!state || !saved || state !== saved) return new Response("OAuth state validation failed. Close this window and retry.", { status: 400, headers: { ...noStore, "set-cookie": clearCookie } });
  const code = url.searchParams.get("code");
  if (!code) return new Response("GitHub did not return an authorization code.", { status: 400, headers: { ...noStore, "set-cookie": clearCookie } });

  let token;
  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "accept": "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: url.origin + "/callback" })
    });
    const responseText = await tokenResponse.text();
    try { token = JSON.parse(responseText); } catch { token = null; }
    if (!tokenResponse.ok || !token || token.error || !token.access_token) {
      return new Response("GitHub token exchange failed. Check the OAuth App settings and try again.", { status: 502, headers: { ...noStore, "set-cookie": clearCookie } });
    }
  } catch {
    return new Response("Could not reach GitHub to complete sign-in. Please close this window and retry.", { status: 502, headers: { ...noStore, "set-cookie": clearCookie } });
  }

  const target = JSON.stringify(cmsOrigin);
  const payload = JSON.stringify({ token: token.access_token, provider: "github" });
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>Completing sign-in</title></head><body><p>正在完成 GitHub 登录…</p><script>
    const target = ${target};
    const payload = ${payload};
    if (!window.opener) { document.body.textContent = "登录窗口已失去连接，请关闭后重试。"; }
    else {
      const receive = event => {
        if (event.origin !== target || event.source !== window.opener) return;
        window.removeEventListener("message", receive);
        window.opener.postMessage("authorization:github:success:" + payload, target);
        window.close();
      };
      window.addEventListener("message", receive);
      window.opener.postMessage("authorizing:github", target);
      setTimeout(() => { document.body.textContent = "仍在等待编辑器响应。请关闭此窗口并重试。"; }, 10000);
    }
  </script></body></html>`;
  return new Response(page, { headers: {
    ...noStore, "content-type": "text/html; charset=utf-8", "set-cookie": clearCookie,
    "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
  }});
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { ...noStore, allow: "GET" } });
      if (url.pathname === "/auth") return await auth(request, env, url);
      if (url.pathname === "/callback") return await callback(request, env, url);
      return new Response("Decap OAuth proxy is running.", { headers: noStore });
    } catch {
      return new Response("The OAuth service encountered an unexpected error. Please retry.", { status: 500, headers: noStore });
    }
  }
};
