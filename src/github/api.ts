/**
 * Minimal GitHub REST client for one JSON file in a private repo.
 *
 * Security: the token is only ever sent in the Authorization header to
 * api.github.com. It is never logged, put in a URL, or included in errors.
 */

export interface RepoConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  path: string;
}

export const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
/** The file changed on GitHub since it was loaded (stale SHA). */
export class ConflictError extends GitHubError {}
export class NotFoundError extends GitHubError {}

type Fetch = typeof fetch;
let fetchImpl: Fetch = (...args) => fetch(...args);
/** For tests. */
export function setFetch(f: Fetch) {
  fetchImpl = f;
}

function encPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function repoUrl(cfg: RepoConfig, suffix: string): string {
  return `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${suffix}`;
}

async function request(cfg: RepoConfig, url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${cfg.token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new GitHubError('Could not reach GitHub. Check your network connection.', 0);
  }
  return res;
}

async function errorFrom(res: Response, what: string): Promise<GitHubError> {
  let detail = '';
  try {
    const body = await res.json();
    if (body && typeof body.message === 'string') detail = body.message;
  } catch {
    /* ignore */
  }
  const s = res.status;
  if (s === 401) return new GitHubError('GitHub rejected the token (401). Check it in Settings, and that it has not expired.', s);
  if (s === 403 && /rate limit/i.test(detail)) return new GitHubError('GitHub API rate limit reached. Try again in a few minutes.', s);
  if (s === 403) return new GitHubError(`GitHub refused access while ${what} (403). The token needs Contents: read and write on the data repo.`, s);
  if (s === 404) return new NotFoundError(`Not found while ${what} (404). Check the owner, repo, branch and file path, and that the token can access the repo.`, s);
  if (s === 409 || (s === 422 && /sha/i.test(detail))) {
    return new ConflictError('The file on GitHub changed since it was loaded (it was saved from somewhere else).', s);
  }
  return new GitHubError(`GitHub error while ${what} (${s})${detail ? `: ${detail}` : ''}.`, s);
}

/* ---------- UTF-8 <-> base64 ---------- */

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* ---------- Operations ---------- */

export interface LoadedFile {
  text: string;
  sha: string;
}

/** Fetch the data file at the branch head (or a specific commit/ref). */
export async function getFile(cfg: RepoConfig, ref = cfg.branch): Promise<LoadedFile> {
  const url = repoUrl(cfg, `/contents/${encPath(cfg.path)}?ref=${encodeURIComponent(ref)}`);
  const res = await request(cfg, url);
  if (!res.ok) throw await errorFrom(res, 'loading the data file');
  const body = await res.json();
  if (Array.isArray(body) || body.type !== 'file') throw new GitHubError(`${cfg.path} is not a file.`, 400);
  let b64: string = body.content ?? '';
  // Files over 1 MB come back without inline content: fetch the blob instead.
  if (!b64 || body.encoding === 'none') {
    const blobRes = await request(cfg, repoUrl(cfg, `/git/blobs/${body.sha}`));
    if (!blobRes.ok) throw await errorFrom(blobRes, 'loading the data file');
    b64 = (await blobRes.json()).content ?? '';
  }
  return { text: decodeBase64Utf8(b64), sha: body.sha };
}

export interface SaveResult {
  sha: string;
  commitSha: string;
  commitDate: string | null;
}

/**
 * Write the file. `sha` must be the blob SHA it was loaded with (null to
 * create it). Throws ConflictError if the file changed on GitHub meanwhile.
 */
export async function putFile(cfg: RepoConfig, text: string, sha: string | null, message: string): Promise<SaveResult> {
  const url = repoUrl(cfg, `/contents/${encPath(cfg.path)}`);
  const res = await request(cfg, url, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: encodeBase64Utf8(text),
      branch: cfg.branch,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) throw await errorFrom(res, 'saving');
  const body = await res.json();
  return {
    sha: body.content.sha,
    commitSha: body.commit.sha,
    commitDate: body.commit?.committer?.date ?? body.commit?.author?.date ?? null,
  };
}

export interface CommitInfo {
  sha: string;
  message: string;
  date: string;
  author: string;
  url: string;
}

/** Commits that touched the data file, newest first. */
export async function listCommits(cfg: RepoConfig, page = 1, perPage = 30): Promise<CommitInfo[]> {
  const q = `?path=${encodeURIComponent(cfg.path)}&sha=${encodeURIComponent(cfg.branch)}&per_page=${perPage}&page=${page}`;
  const res = await request(cfg, repoUrl(cfg, `/commits${q}`));
  if (!res.ok) throw await errorFrom(res, 'loading history');
  const body: any[] = await res.json(); // eslint-disable-line @typescript-eslint/no-explicit-any
  return body.map((c) => ({
    sha: c.sha,
    message: c.commit?.message ?? '',
    date: c.commit?.committer?.date ?? c.commit?.author?.date ?? '',
    author: c.commit?.author?.name ?? c.author?.login ?? '',
    url: c.html_url ?? '',
  }));
}

/** Date of the latest commit that touched the file, or null. */
export async function latestCommitDate(cfg: RepoConfig): Promise<string | null> {
  const list = await listCommits(cfg, 1, 1);
  return list[0]?.date ?? null;
}

export interface ConnectionCheck {
  ok: boolean;
  message: string;
  private?: boolean;
  canWrite?: boolean;
}

/** Check the token can see the repo, and report whether it's private and writable. */
export async function checkConnection(cfg: RepoConfig): Promise<ConnectionCheck> {
  const res = await request(cfg, repoUrl(cfg, ''));
  if (!res.ok) {
    const e = await errorFrom(res, 'checking the repository');
    return { ok: false, message: e.message };
  }
  const body = await res.json();
  const canWrite = !!body.permissions?.push;
  const isPrivate = !!body.private;
  const notes = [
    isPrivate ? 'Repository is private.' : 'Warning: this repository is PUBLIC. Use a private repo for your data.',
    canWrite ? 'Token can write.' : 'Warning: the token cannot write to this repo.',
  ];
  return { ok: true, message: notes.join(' '), private: isPrivate, canWrite };
}
