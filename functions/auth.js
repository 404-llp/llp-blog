const COOKIE = "__Host-decap_oauth_state";
const GITHUB_AUTHORIZE = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN = "https://github.com/login/oauth/access_token";

const noStore = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};

function readCookie(request, name) {
  const prefix = name + "=";
  return (request.headers.get("Cookie") || "")
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(prefix))
    ?.slice(prefix.length) || "";
}

function newState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function clearStateCookie() {
  return COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax";
}

function textResponse(message, status, extraHeaders = {}) {
  return new Response(message, {
    status,
    headers: {
      ...noStore,
      "content-type": "text/plain; charset=utf-8",
      ...extraHeaders
    }
  });
}

async function startAuthorization(url, env) {
  if (!env.GITHUB_CLIENT_ID) {
    return textResponse("GitHub OAuth is not configured: missing GITHUB_CLIENT_ID.", 503);
  }

  const state = newState();
  const target = new URL(GITHUB_AUTHORIZE);
  target.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  target.searchParams.set("redirect_uri", url.origin + "/auth");
  target.searchParams.set("scope", env.GITHUB_SCOPE || "repo");
  target.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      ...noStore,
      location: target.toString(),
      "set-cookie": COOKIE + "=" + state +
        "; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=Lax"
    }
  });
}

async function finishAuthorization(request, url, env) {
  const state = url.searchParams.get("state") || "";
  const savedState = readCookie(request, COOKIE);
  const clearCookie = clearStateCookie();

  if (!state || !savedState || state !== savedState) {
    return textResponse(
      "OAuth state validation failed. Close this window and start sign-in again.",
      400,
      { "set-cookie": clearCookie }
    );
  }

  const githubError = url.searchParams.get("error");
  if (githubError) {
    return textResponse(
      "GitHub authorization was cancelled or denied. You can close this window.",
      400,
      { "set-cookie": clearCookie }
    );
  }

  const code = url.searchParams.get("code");
  if (!code) {
    return textResponse(
      "GitHub did not return an authorization code.",
      400,
      { "set-cookie": clearCookie }
    );
  }

  const missingConfiguration = [];
  if (!env.GITHUB_CLIENT_ID) missingConfiguration.push("GITHUB_CLIENT_ID");
  if (!env.GITHUB_CLIENT_SECRET) missingConfiguration.push("GITHUB_CLIENT_SECRET");

  if (missingConfiguration.length > 0) {
    return textResponse(
      "GitHub OAuth is not configured. Missing: " + missingConfiguration.join(", ") +
        ". Check the Pages Preview environment variables and secrets.",
      503,
      { "set-cookie": clearCookie }
    );
  }

  let token;
  try {
    const response = await fetch(GITHUB_TOKEN, {
      method: "POST",
      headers: {
        "accept": "application/json",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: url.origin + "/auth"
      })
    });

    const responseText = await response.text();
    try {
      token = JSON.parse(responseText);
    } catch {
      token = null;
    }

    if (!response.ok || !token || token.error || !token.access_token) {
      return textResponse(
        "GitHub token exchange failed. Check the OAuth App settings and try again.",
        502,
        { "set-cookie": clearCookie }
      );
    }
  } catch {
    return textResponse(
      "Could not reach GitHub to complete sign-in. Please retry.",
      502,
      { "set-cookie": clearCookie }
    );
  }

  const targetOrigin = JSON.stringify(url.origin);
  const payload = JSON.stringify({
    token: token.access_token,
    provider: "github"
  });

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Completing GitHub sign-in</title></head>
<body>
<p>正在完成 GitHub 登录…</p>
<script>
const targetOrigin = ${targetOrigin};
const payload = ${payload};

if (!window.opener) {
  document.body.textContent = "登录窗口已失去连接，请关闭后重试。";
} else {
  let completed = false;

  const sendAuthorization = origin => {
    if (completed) return;
    completed = true;
    window.removeEventListener("message", receive);
    window.opener.postMessage(
      "authorization:github:success:" + payload,
      origin
    );
    setTimeout(() => window.close(), 300);
  };

  const receive = event => {
    if (event.source !== window.opener ||
        event.origin !== targetOrigin ||
        event.data !== "authorizing:github") return;
    sendAuthorization(event.origin);
  };

  window.addEventListener("message", receive);
  window.opener.postMessage("authorizing:github", targetOrigin);

  // Some CMS/browser combinations miss the handshake reply.
  // Retry once against the already-known callback origin.
  setTimeout(() => sendAuthorization(targetOrigin), 1500);

  setTimeout(() => {
    if (!completed) {
      document.body.textContent = "登录结果未能返回编辑器，请关闭窗口并重试。";
    }
  }, 10000);
}
</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      ...noStore,
      "content-type": "text/html; charset=utf-8",
      "set-cookie": clearCookie,
      "content-security-policy":
        "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export async function onRequestGet(context) {
  try {
    const { request, env } = context;
    const url = new URL(request.url);

    if (url.searchParams.has("code") ||
        url.searchParams.has("state") ||
        url.searchParams.has("error")) {
      return await finishAuthorization(request, url, env);
    }

    return await startAuthorization(url, env);
  } catch {
    return textResponse(
      "The OAuth service encountered an unexpected error. Please retry.",
      500
    );
  }
}
