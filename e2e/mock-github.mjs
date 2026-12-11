// An in-memory stand-in for the parts of the GitHub REST API the app uses.
// Used by the end-to-end check to run the real app without a real repo.
import { createHash } from 'node:crypto';

export function createMockGitHub({ owner = 'test-owner', repo = 'lab-planner-data', branch = 'main', path = 'planner.json', token = 'github_pat_TEST_SECRET_123' } = {}) {
  const commits = []; // newest last: { sha, message, date, text, blobSha }
  const requests = [];
  let clock = Date.parse('2026-12-10T21:40:00Z');
  const blobSha = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');
  const head = () => commits[commits.length - 1] ?? null;

  function addCommit(text, message) {
    clock += 60_000;
    const c = { sha: createHash('sha1').update(String(Math.random()) + text).digest('hex'), message, date: new Date(clock).toISOString(), text, blobSha: blobSha(text) };
    commits.push(c);
    return c;
  }

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    requests.push({ method: req.method(), url: req.url(), auth: req.headers()['authorization'] ?? '' });
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.headers()['authorization'] !== `Bearer ${token}`) return json(401, { message: 'Bad credentials' });
    const base = `/repos/${owner}/${repo}`;
    const p = url.pathname;
    if (p === base && req.method() === 'GET') return json(200, { private: true, permissions: { push: true } });
    if (p === `${base}/contents/${path}`) {
      if (req.method() === 'GET') {
        const ref = url.searchParams.get('ref') ?? branch;
        const c = ref === branch ? head() : commits.find((x) => x.sha === ref);
        if (!c) return json(404, { message: 'Not Found' });
        return json(200, { type: 'file', sha: c.blobSha, encoding: 'base64', content: Buffer.from(c.text, 'utf8').toString('base64') });
      }
      if (req.method() === 'PUT') {
        const body = JSON.parse(req.postData());
        const h = head();
        if (h && body.sha !== h.blobSha) return json(409, { message: `${path} does not match ${body.sha}` });
        if (!h && body.sha) return json(422, { message: 'sha is invalid' });
        const text = Buffer.from(body.content, 'base64').toString('utf8');
        const c = addCommit(text, body.message);
        return json(h ? 200 : 201, { content: { sha: c.blobSha }, commit: { sha: c.sha, committer: { date: c.date } } });
      }
    }
    if (p === `${base}/commits`) {
      const page = Number(url.searchParams.get('page') ?? 1);
      const per = Number(url.searchParams.get('per_page') ?? 30);
      const list = [...commits].reverse().slice((page - 1) * per, page * per);
      return json(200, list.map((c) => ({ sha: c.sha, html_url: '', commit: { message: c.message, committer: { date: c.date }, author: { name: 'Owner', date: c.date } } })));
    }
    return json(404, { message: 'Not Found (mock)' });
  }

  return { owner, repo, branch, path, token, commits, requests, handle, head, addCommit };
}
