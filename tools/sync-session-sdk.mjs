import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const WORKSPACE = 'D:\\workspace';
const CANONICAL = path.join(WORKSPACE, 'archerlab', 'auth', 'public', 'widget.js');
const TARGETS = [
  'archerlab-games\\assets\\js\\archerlab-session.js',
  'chat\\assets\\js\\archerlab-session.js',
  'chatbot\\assets\\js\\archerlab-session.js',
  'cupid\\assets\\js\\archerlab-session.js',
  'golf\\assets\\js\\archerlab-session.js',
  'harem\\assets\\js\\archerlab-session.js',
  'itstory\\assets\\js\\archerlab-session.js',
  'karma\\assets\\js\\archerlab-session.js',
  'nevergrad\\assets\\js\\archerlab-session.js',
  'news\\public\\assets\\js\\archerlab-session.js',
  'webtoon\\assets\\js\\archerlab-session.js',
];

const checkOnly = process.argv.includes('--check');
const source = await fs.readFile(CANONICAL, 'utf8');
const sourceHash = crypto.createHash('sha256').update(source).digest('hex');

let drifted = 0;
for (const rel of TARGETS) {
  const full = path.join(WORKSPACE, rel);
  let current = '';
  try { current = await fs.readFile(full, 'utf8'); } catch {}
  const match = current === source;
  if (checkOnly) {
    if (!match) {
      console.error(`DRIFT: ${rel}`);
      drifted++;
    } else {
      console.log(`OK (${sourceHash.slice(0, 12)}): ${rel}`);
    }
  } else if (!match) {
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, source, 'utf8');
    console.log(`SYNCED: ${rel}`);
  } else {
    console.log(`UNCHANGED: ${rel}`);
  }
}

if (checkOnly && drifted > 0) {
  process.exit(1);
}
