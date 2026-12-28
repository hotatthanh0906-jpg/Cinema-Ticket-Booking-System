import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Read-only heuristic scan. Never print matching text or credential values.
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const patterns = [
  ['private-key-block', /(?:^|\n)(?:\+)?-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n/],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['github-classic-token', /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/],
  ['github-fine-grained-token', /\bgithub_pat_[A-Za-z0-9_]{60,255}\b/],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,255}\b/],
];
function categories(text) {
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const findings = [];
for (const file of tracked) {
  const location = path.join(root, file);
  if (fs.existsSync(location) && fs.statSync(location).isFile()) {
    for (const category of categories(fs.readFileSync(location, 'utf8'))) {
      findings.push({ scope: 'tracked', file, category });
    }
  }
}
const history = execFileSync(
  'git',
  [
    'log',
    '--all',
    '--no-ext-diff',
    '--format=commit:%H',
    '--diff-filter=AM',
    '-p',
    '--',
    '.',
    ':!package-lock.json',
  ],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  },
);
let revision = null;
for (const block of history.split(/(?=^commit:[a-f0-9]{40}$)/m)) {
  const match = block.match(/^commit:([a-f0-9]{40})/);
  if (match) revision = match[1];
  for (const category of categories(block)) findings.push({ scope: 'history', revision, category });
}
let builtFiles = 0;
function scanDist(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const location = path.join(directory, entry.name);
    if (entry.isDirectory()) scanDist(location);
    else {
      builtFiles += 1;
      for (const category of categories(fs.readFileSync(location, 'utf8'))) {
        findings.push({ scope: 'dist', file: path.relative(root, location), category });
      }
    }
  }
}
const dist = path.join(root, 'apps/web/dist');
if (fs.existsSync(dist)) scanDist(dist);
const trackedEnv = tracked.filter(
  (file) => /(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith('.env.example'),
);
process.stdout.write(
  JSON.stringify(
    {
      trackedFiles: tracked.length,
      historyRevisions: (history.match(/^commit:/gm) || []).length,
      builtFiles,
      trackedEnv,
      findings,
      limits:
        'Heuristic patterns only; not a complete secret detector. Test/example values and arbitrary passwords require separate review. Missing dist is reported as zero files.',
    },
    null,
    2,
  ) + '\n',
);
if (findings.length || trackedEnv.length) process.exitCode = 1;
