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

  // 情况1：没有 code = 用户刚点"Login with GitHub"，先送他去授权
  if (!code) return redirectToGitHub(url, env);

  // 情况2：有 code = GitHub 授权回来的回调，当场把 code 换成 token，
  // 再用 #access_token 形式送回 SPA（这是 Decap 真正会读的格式）
  const data = await exchangeCode(code, url, env);
  if (data.error) {
    return Response.json({ error: data.error_description }, { status: 400 });
  }
  return Response.redirect(
    `${url.origin}/admin/#access_token=${encodeURIComponent(data.access_token)}&token_type=bearer`,
    302
  );
}

export async function onRequestPost(context) {
  const url = new URL(context.request.url);
  return Response.json(await exchangeCode(url.searchParams.get('code'), url, context.env));
}