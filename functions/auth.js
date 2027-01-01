const GH_AUTHORIZE = 'https://github.com/login/oauth/authorize';
const GH_TOKEN = 'https://github.com/login/oauth/access_token';

async function redirectToGitHub(url, env) {
  const target = `${GH_AUTHORIZE}?client_id=${env.GITHUB_CLIENT_ID}`
    + `&redirect_uri=${encodeURIComponent(url.origin + '/auth')}`
    + `&scope=${encodeURIComponent('repo')}`;
  return Response.redirect(target, 302);
}

async function exchangeCode(code, url, env) {
  const res = await fetch(GH_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: url.origin + '/auth',
    }),
  });
  return res.json();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  // 情况1：没有 code = 用户刚点"Login with GitHub"，先送他去授权
  if (!code) return redirectToGitHub(url, env);

  // 环境变量缺失时直接给出明确提示，而不是静默卡死
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return Response.json(
      { error: 'missing_env', hint: '请在 Cloudflare Pages 的 Environment variables & Secrets 中配置 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET（Production 环境）' },
      { status: 500 }
    );
  }

  // 情况2：有 code = GitHub 授权回来的回调，当场把 code 换成 token
  const data = await exchangeCode(code, url, env);

  // GitHub 出错时 HTTP 状态码往往仍是 200，必须检查响应体里的 error 字段
  if (data.error || !data.access_token) {
    return Response.json(
      { error: data.error || 'no_access_token', description: data.error_description || '' },
      { status: 400 }
    );
  }

  // 关键：# 后面直接跟参数，绝不能写成 #/（hash 路由会把 #/ 后内容当路径，导致 SPA 读不到 token）
  // state 原样带回，供 Decap 校验 nonce，防 CSRF
  const frag = 'access_token=' + encodeURIComponent(data.access_token)
    + '&token_type=' + encodeURIComponent(data.token_type || 'bearer')
    + (state ? '&state=' + encodeURIComponent(state) : '');
  return new Response(null, {
    status: 302,
    headers: { Location: url.origin + '/admin/#' + frag },
  });
}

export async function onRequestPost(context) {
  const url = new URL(context.request.url);
  return Response.json(await exchangeCode(url.searchParams.get('code'), url, context.env));
}
