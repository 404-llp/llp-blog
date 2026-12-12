const GH_AUTHORIZE = 'https://github.com/login/oauth/authorize';
const GH_TOKEN = 'https://github.com/login/oauth/access_token';

async function redirectToGitHub(url, env) {
  const target = `${GH_AUTHORIZE}?client_id=${env.GITHUB_CLIENT_ID}`
    + `&redirect_uri=${encodeURIComponent(url.origin + '/auth')}`
    + `&scope=${encodeURIComponent('repo')}`;
  return Response.redirect(target, 302);
}

async function exchangeCode(url, env) {
  const res = await fetch(GH_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code: url.searchParams.get('code'),
      redirect_uri: url.origin + '/auth',
    }),
  });
  const data = await res.json();
  if (data.error) return Response.json({ error: data.error_description }, { status: 400 });
  return Response.json({ token: data.access_token });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');

  if (!code) return redirectToGitHub(url, env);

  const accept = request.headers.get('accept') || '';
  if (!accept.includes('application/json')) {
    return Response.redirect(`${url.origin}/admin/?code=${encodeURIComponent(code)}`, 302);
  }
  return exchangeCode(url, env);
}

export async function onRequestPost(context) {
  return exchangeCode(new URL(context.request.url), context.env);
}