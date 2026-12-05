// سرور جعلی GitHub (فقط بخشی از Git Data API) برای تست ناشر بدون توکن واقعی
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha1').update(s).digest('hex');

export async function fakeGithub({ owner = 'tester', repo = 'pbh-site', token = 'github_pat_TESTTOKEN0123456789abcdefghijklmnopqrstuvwx', seed = {} } = {}) {
  const state = {
    token,
    blobs: new Map(), // sha → Buffer
    trees: new Map(), // sha → Map(path → blobSha)
    commits: new Map(), // sha → {tree, parents, message}
    head: null,
    log: [],
    injectConflict: 0, // چند بار PATCH ref با تعارض مواجه شود
    forceStatus: null, // {status, message, headers}
    patchAttempts: 0,
  };
  const seedTree = new Map();
  seedTree.set('src/content/projects/example/project.yaml', (() => { const b = Buffer.from('title: x'); const s = sha('blob' + b); state.blobs.set(s, b); return s; })());
  for (const [path, content] of Object.entries(seed)) {
    const b = Buffer.from(content);
    const bs = sha('blob' + b.toString('latin1') + b.length);
    state.blobs.set(bs, b);
    seedTree.set(path, bs);
  }
  const seedTreeSha = sha('seed-tree');
  state.trees.set(seedTreeSha, seedTree);
  const c0 = sha('c0');
  state.commits.set(c0, { tree: seedTreeSha, parents: [], message: 'init' });
  state.head = c0;

  const files = () => state.trees.get(state.commits.get(state.head).tree);
  const fileText = (path) => {
    const s = files().get(path);
    return s ? state.blobs.get(s).toString('utf8') : undefined;
  };
  const fileBuf = (path) => {
    const s = files().get(path);
    return s ? state.blobs.get(s) : undefined;
  };

  const base = `/repos/${owner}/${repo}`;
  const server = createServer(async (req, res) => {
    const cors = { 'access-control-expose-headers': 'x-ratelimit-remaining', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,accept,x-github-api-version', 'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS' };
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...cors, ...extra });
      res.end(body == null ? '' : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(204, null);
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    let body = '';
    for await (const ch of req) body += ch;
    const json = body ? JSON.parse(body) : {};
    state.log.push(`${req.method} ${path}`);
    if (req.headers.authorization !== `Bearer ${state.token}`) return send(401, { message: 'Bad credentials' });
    if (state.forceStatus) return send(state.forceStatus.status, { message: state.forceStatus.message }, state.forceStatus.headers);
    if (path === base && req.method === 'GET') return send(200, { full_name: `${owner}/${repo}`, permissions: { push: true } });
    if (!path.startsWith(base)) return send(404, { message: 'Not Found' });
    const rest = path.slice(base.length);
    if (rest === '/git/ref/heads/main') return send(200, { object: { sha: state.head } });
    let m;
    if ((m = rest.match(/^\/git\/commits\/([0-9a-f]+)$/)) && req.method === 'GET') {
      const c = state.commits.get(m[1]);
      return c ? send(200, { sha: m[1], tree: { sha: c.tree } }) : send(404, { message: 'Not Found' });
    }
    if (rest === '/git/blobs' && req.method === 'POST') {
      const b = Buffer.from(json.content, 'base64');
      const s = sha('blob' + b.toString('latin1') + b.length);
      state.blobs.set(s, b);
      return send(201, { sha: s });
    }
    if (rest === '/git/trees' && req.method === 'POST') {
      const baseFiles = new Map(state.trees.get(state.commits.get(state.head).tree));
      for (const e of json.tree) baseFiles.set(e.path, e.sha);
      const s = sha('tree' + [...baseFiles].join(','));
      state.trees.set(s, baseFiles);
      return send(201, { sha: s });
    }
    if (rest === '/git/commits' && req.method === 'POST') {
      const s = sha('commit' + json.tree + json.parents.join() + json.message + Math.random());
      state.commits.set(s, { tree: json.tree, parents: json.parents, message: json.message });
      return send(201, { sha: s });
    }
    if (rest === '/git/refs/heads/main' && req.method === 'PATCH') {
      state.patchAttempts++;
      if (state.injectConflict > 0) {
        state.injectConflict--;
        // شبیه‌سازی push هم‌زمان کس دیگر: head جلو می‌رود
        const s = sha('other' + Math.random());
        state.commits.set(s, { tree: state.commits.get(state.head).tree, parents: [state.head], message: 'concurrent' });
        state.head = s;
        return send(422, { message: 'Update is not a fast forward' });
      }
      const c = state.commits.get(json.sha);
      if (!c || c.parents[0] !== state.head) return send(422, { message: 'Update is not a fast forward' });
      state.head = json.sha;
      return send(200, { object: { sha: state.head } });
    }
    if ((m = rest.match(/^\/contents\/(.+)$/)) && req.method === 'GET') {
      const p = decodeURIComponent(m[1]);
      const f = files();
      if (f.has(p)) return send(200, { type: 'file', path: p, content: fileBuf(p).toString('base64') });
      const seen = new Set();
      const items = [];
      for (const k of f.keys()) {
        if (!k.startsWith(p + '/')) continue;
        const rest2 = k.slice(p.length + 1);
        const seg = rest2.split('/')[0];
        if (rest2.includes('/')) {
          if (!seen.has(seg)) { seen.add(seg); items.push({ type: 'dir', name: seg, path: p + '/' + seg }); }
        } else items.push({ type: 'file', name: seg, path: k });
      }
      return items.length ? send(200, items) : send(404, { message: 'Not Found' });
    }
    return send(404, { message: 'Not Found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { state, owner, repo, token, url: `http://127.0.0.1:${server.address().port}`, files, fileText, fileBuf, close: () => new Promise((r) => server.close(r)) };
}
