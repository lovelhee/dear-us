// 공유 링크를 짧게 만들어 주는 작은 저장소.
// 저장하는 것: "링크로 공유"를 누른 결과 묶음(숫자, 이름, 자주 쓴 말, 첫 마디)뿐. 대화 원문은 애초에 오지 않는다.
// 90일이 지나면 자동으로 지워진다. 누가 올렸는지(IP 등)는 기록하지 않는다.
const ALLOWED = ['https://lovelhee.github.io', 'http://127.0.0.1:8791', 'http://localhost:8791'];
const TTL = 90 * 24 * 3600;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(l, o, 0, 1)는 뺐다

function cors(req) {
  const origin = req.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
const reply = (req, body, status = 200, type = 'text/plain; charset=utf-8') =>
  new Response(body, { status, headers: { ...cors(req), 'Content-Type': type, 'Cache-Control': 'no-store' } });

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });

    // 저장: 본문은 페이지가 만든 결과 묶음 문자열("1." + base64url)
    if (req.method === 'POST' && url.pathname === '/s') {
      if (!ALLOWED.includes(req.headers.get('Origin'))) return reply(req, 'forbidden', 403);
      const body = await req.text();
      if (body.length > 12000 || !/^[01]\.[A-Za-z0-9_-]+$/.test(body)) return reply(req, 'bad request', 400);
      for (let i = 0; i < 3; i++) {
        const id = newId();
        if (await env.SHARES.get(id)) continue;
        await env.SHARES.put(id, body, { expirationTtl: TTL });
        return reply(req, JSON.stringify({ id }), 200, 'application/json');
      }
      return reply(req, 'try again', 503);
    }

    // 꺼내기
    const m = /^\/s\/([a-z2-9]{8})$/.exec(url.pathname);
    if (req.method === 'GET' && m) {
      const body = await env.SHARES.get(m[1]);
      return body ? reply(req, body) : reply(req, 'not found', 404);
    }
    return reply(req, 'not found', 404);
  },
};
