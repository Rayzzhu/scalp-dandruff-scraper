import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};

async function collectFiles() {
  const files = [
    'index.html',
    'styles.css',
    'manifest.webmanifest',
    'icon.svg',
    'icon-192.png',
    'icon-512.png',
    'apple-touch-icon.png',
  ];

  async function walk(dirRel) {
    const abs = path.join(ROOT, dirRel);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    for (const ent of entries) {
      const rel = path.posix.join(dirRel.replaceAll('\\', '/'), ent.name);
      if (ent.isDirectory()) await walk(rel);
      else if (ent.isFile()) files.push(rel);
    }
  }

  await walk('vendor');
  await walk('js');
  return files;
}

async function cfPost(url, jwt, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!res.ok || !data?.success) {
    throw new Error(`Cloudflare API ${url} failed (${res.status}): ${text}`);
  }
  return data;
}

async function main() {
  const jwt = process.env.CF_PAGES_UPLOAD_JWT;
  if (!jwt) throw new Error('Missing CF_PAGES_UPLOAD_JWT');

  const relFiles = await collectFiles();
  const payloads = [];
  const manifest = {};
  const allKeys = [];

  for (const rel of relFiles) {
    const buf = await fs.readFile(path.join(ROOT, rel));
    const base64 = buf.toString('base64');
    const ext = path.extname(rel).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';
    const key = crypto
      .createHash('sha256')
      .update(base64 + ext)
      .digest('hex')
      .slice(0, 32);

    manifest[`/${rel}`] = key;
    allKeys.push(key);
    payloads.push({
      rel,
      item: {
        key,
        value: base64,
        metadata: { contentType },
        base64: true,
      },
    });
  }

  // Upload vendor bundle alone; other smaller files in batches of 4
  const batches = [];
  let cur = [];
  for (const p of payloads) {
    if (p.rel.startsWith('vendor/')) {
      batches.push([p.item]);
    } else {
      cur.push(p.item);
      if (cur.length >= 4) {
        batches.push(cur);
        cur = [];
      }
    }
  }
  if (cur.length > 0) batches.push(cur);

  for (let i = 0; i < batches.length; i++) {
    await cfPost('https://api.cloudflare.com/client/v4/pages/assets/upload', jwt, batches[i]);
    console.error(`Uploaded batch ${i + 1}/${batches.length} (${batches[i].length} files)`);
  }

  await cfPost('https://api.cloudflare.com/client/v4/pages/assets/upsert-hashes', jwt, {
    hashes: allKeys,
  });
  console.error(`Upserted ${allKeys.length} asset hashes.`);

  const outPath = path.join(__dirname, 'cf-manifest.json');
  const manifestStr = JSON.stringify(manifest);
  await fs.writeFile(outPath, manifestStr, 'utf8');
  console.log(manifestStr);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
