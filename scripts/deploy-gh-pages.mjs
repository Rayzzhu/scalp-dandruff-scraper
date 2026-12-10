import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OWNER = 'Rayzzhu';
const REPO = 'scalp-dandruff-scraper';
const BRANCH = 'main';

function getToken() {
  return execSync('gh auth token', { encoding: 'utf8' }).trim();
}

async function ghApi(token, apiPath, options = {}) {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'scalp-dandruff-scraper-deployer',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return {
    status: res.status,
    ok: res.ok,
    reqId: res.headers.get('x-github-request-id') || '',
    data: json,
    text,
  };
}

async function collectFiles() {
  const files = [
    'README.md',
    '.gitignore',
    'package.json',
    'server.mjs',
    'start-game.bat',
    'index.html',
    'styles.css',
    'manifest.webmanifest',
    'icon.svg',
    'vendor/three.module.min.js',
  ];

  async function walk(dirRel) {
    const abs = path.join(ROOT, dirRel);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name === 'cf-manifest.json') continue;
      const rel = path.posix.join(dirRel.replaceAll('\\', '/'), ent.name);
      if (ent.isDirectory()) await walk(rel);
      else if (ent.isFile()) files.push(rel);
    }
  }

  await walk('js');
  await walk('scripts');
  return files;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const token = getToken();
  if (!token) throw new Error('No GitHub token from gh auth token');

  // 1. Ensure repository exists
  let repoRes = await ghApi(token, `/repos/${OWNER}/${REPO}`);
  if (repoRes.status === 404) {
    console.log(`Creating public repository ${OWNER}/${REPO}...`);
    const createRes = await ghApi(token, '/user/repos', {
      method: 'POST',
      body: {
        name: REPO,
        private: false,
        auto_init: true,
        description: '头皮屑刮除 | Scalp Dandruff Scraper - 3D Macro Web Game',
      },
    });
    if (!createRes.ok) {
      throw new Error(
        `Repo creation failed (${createRes.status}, reqId=${createRes.reqId}): ${createRes.text}`
      );
    }
    await sleep(1800);
  } else if (!repoRes.ok) {
    throw new Error(
      `Repo lookup failed (${repoRes.status}, reqId=${repoRes.reqId}): ${repoRes.text}`
    );
  }

  // 2. Get current main branch HEAD SHA
  let refRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  for (let i = 0; i < 4 && !refRes.ok; i++) {
    await sleep(1000);
    refRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  }
  if (!refRes.ok) {
    throw new Error(`Cannot read heads/${BRANCH}: ${refRes.status} (reqId=${refRes.reqId}) ${refRes.text}`);
  }
  const parentSha = refRes.data.object.sha;

  // 3. Upload blobs
  const relFiles = await collectFiles();
  console.log(`Uploading ${relFiles.length} project files + .nojekyll...`);

  const treeEntries = [];
  const nojekyllBlob = await ghApi(token, `/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: { content: '', encoding: 'utf-8' },
  });
  if (!nojekyllBlob.ok) {
    throw new Error(`Failed .nojekyll blob (${nojekyllBlob.status}, reqId=${nojekyllBlob.reqId}): ${nojekyllBlob.text}`);
  }
  treeEntries.push({
    path: '.nojekyll',
    mode: '100644',
    type: 'blob',
    sha: nojekyllBlob.data.sha,
  });

  for (const rel of relFiles) {
    const buf = await fs.readFile(path.join(ROOT, rel));
    const blobRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/blobs`, {
      method: 'POST',
      body: {
        content: buf.toString('base64'),
        encoding: 'base64',
      },
    });
    if (!blobRes.ok) {
      throw new Error(
        `Blob upload failed for ${rel} (${blobRes.status}, reqId=${blobRes.reqId}): ${blobRes.text}`
      );
    }
    treeEntries.push({
      path: rel,
      mode: '100644',
      type: 'blob',
      sha: blobRes.data.sha,
    });
  }

  // 4. Create Git tree & commit & update ref
  const treeRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/trees`, {
    method: 'POST',
    body: { tree: treeEntries },
  });
  if (!treeRes.ok) throw new Error(`Tree failed (${treeRes.status}, reqId=${treeRes.reqId}): ${treeRes.text}`);

  const commitRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/commits`, {
    method: 'POST',
    body: {
      message: 'Add full v2.0 project with bilingual README and mobile PWA support',
      tree: treeRes.data.sha,
      parents: [parentSha],
    },
  });
  if (!commitRes.ok) throw new Error(`Commit failed (${commitRes.status}, reqId=${commitRes.reqId}): ${commitRes.text}`);

  const updateRef = await ghApi(token, `/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
    method: 'PATCH',
    body: { sha: commitRes.data.sha, force: true },
  });
  if (!updateRef.ok) throw new Error(`Ref update failed (${updateRef.status}, reqId=${updateRef.reqId}): ${updateRef.text}`);
  console.log(`Committed ${commitRes.data.sha.slice(0, 7)} to ${OWNER}/${REPO}:${BRANCH}`);

  // 5. Enable GitHub Pages
  const pagesEnable = await ghApi(token, `/repos/${OWNER}/${REPO}/pages`, {
    method: 'POST',
    body: { source: { branch: BRANCH, path: '/' } },
  });
  if (!pagesEnable.ok && pagesEnable.status !== 409) {
    throw new Error(`Pages enable failed (${pagesEnable.status}, reqId=${pagesEnable.reqId}): ${pagesEnable.text}`);
  }

  // 6. Poll build status
  let pagesUrl = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;
  for (let i = 0; i < 30; i++) {
    const p = await ghApi(token, `/repos/${OWNER}/${REPO}/pages`);
    if (p.ok && p.data) {
      if (p.data.html_url) pagesUrl = p.data.html_url;
      console.log(`Pages status [${i + 1}/30]: ${p.data.status || 'pending'}`);
      if (p.data.status === 'built') break;
    }
    await sleep(3000);
  }

  // 7. Verify live HTTP 200
  for (let i = 0; i < 10; i++) {
    const check = await fetch(pagesUrl).catch(() => null);
    if (check && check.ok) {
      console.log(`LIVE_URL=${pagesUrl} (HTTP ${check.status})`);
      return;
    }
    await sleep(2000);
  }
  console.log(`PAGES_URL=${pagesUrl} (still propagating)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
