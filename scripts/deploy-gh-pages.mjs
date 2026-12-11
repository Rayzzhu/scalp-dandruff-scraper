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
    'icon-192.png',
    'icon-512.png',
    'apple-touch-icon.png',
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
  const allowCreateRepo = process.argv.includes('--create-repo');
  const msgIdx = process.argv.indexOf('--message');
  const commitMessage =
    msgIdx !== -1 && process.argv[msgIdx + 1]
      ? process.argv[msgIdx + 1]
      : 'Update Face & Scalp Spa Simulator';

  // 1. Check repository existence
  const repoRes = await ghApi(token, `/repos/${OWNER}/${REPO}`);
  if (repoRes.status === 404) {
    if (!allowCreateRepo) {
      throw new Error(`Repository ${OWNER}/${REPO} not found. Pass --create-repo explicitly to create it.`);
    }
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

  // 2. Get current main branch HEAD SHA & base_tree SHA
  let refRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  for (let i = 0; i < 4 && !refRes.ok; i++) {
    await sleep(1000);
    refRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  }
  if (!refRes.ok) {
    throw new Error(`Cannot read heads/${BRANCH}: ${refRes.status} (reqId=${refRes.reqId}) ${refRes.text}`);
  }
  const parentSha = refRes.data.object.sha;
  const parentCommitRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/commits/${parentSha}`);
  if (!parentCommitRes.ok) {
    throw new Error(`Cannot read commit ${parentSha}: ${parentCommitRes.text}`);
  }
  const baseTreeSha = parentCommitRes.data.tree.sha;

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

  // 4. Create Git tree anchored to base_tree (preserves remote files) & fast-forward ref (force: false)
  const treeRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/trees`, {
    method: 'POST',
    body: { base_tree: baseTreeSha, tree: treeEntries },
  });
  if (!treeRes.ok) throw new Error(`Tree failed (${treeRes.status}, reqId=${treeRes.reqId}): ${treeRes.text}`);

  const commitRes = await ghApi(token, `/repos/${OWNER}/${REPO}/git/commits`, {
    method: 'POST',
    body: {
      message: commitMessage,
      tree: treeRes.data.sha,
      parents: [parentSha],
    },
  });
  if (!commitRes.ok) throw new Error(`Commit failed (${commitRes.status}, reqId=${commitRes.reqId}): ${commitRes.text}`);

  const newCommitSha = commitRes.data.sha;
  const updateRef = await ghApi(token, `/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
    method: 'PATCH',
    body: { sha: newCommitSha, force: false },
  });
  if (!updateRef.ok) throw new Error(`Ref update failed (${updateRef.status}, reqId=${updateRef.reqId}): ${updateRef.text}`);
  console.log(`Committed ${newCommitSha.slice(0, 7)} to ${OWNER}/${REPO}:${BRANCH}`);

  // 5. Ensure GitHub Pages enabled
  const pagesEnable = await ghApi(token, `/repos/${OWNER}/${REPO}/pages`, {
    method: 'POST',
    body: { source: { branch: BRANCH, path: '/' } },
  });
  if (!pagesEnable.ok && pagesEnable.status !== 409) {
    throw new Error(`Pages enable failed (${pagesEnable.status}, reqId=${pagesEnable.reqId}): ${pagesEnable.text}`);
  }

  // 6. Poll build status until the latest build matches newCommitSha
  let pagesUrl = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;
  for (let i = 0; i < 30; i++) {
    const [p, b] = await Promise.all([
      ghApi(token, `/repos/${OWNER}/${REPO}/pages`),
      ghApi(token, `/repos/${OWNER}/${REPO}/pages/builds/latest`),
    ]);
    if (p.ok && p.data?.html_url) pagesUrl = p.data.html_url;
    const buildCommit = b.ok ? b.data?.commit : null;
    const buildStatus = b.ok ? b.data?.status : p.data?.status;
    console.log(`Pages build [${i + 1}/30]: status=${buildStatus || 'pending'} commit=${buildCommit ? buildCommit.slice(0, 7) : 'none'}`);
    if (buildStatus === 'built' && buildCommit === newCommitSha) break;
    await sleep(3000);
  }

  // 7. Verify live HTTP 200
  for (let i = 0; i < 10; i++) {
    const check = await fetch(pagesUrl).catch(() => null);
    if (check && check.ok) {
      console.log(`LIVE_URL=${pagesUrl} (HTTP ${check.status}, commit=${newCommitSha.slice(0, 7)})`);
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
