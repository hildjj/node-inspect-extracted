#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const util = require('util');
const lastExtract = require('./lastExtract');

const root = path.resolve(__dirname, '..');
const nodeRoot = path.resolve(process.env.NODE_SOURCE || path.join(root, '../../track/node'));

function run(args, cwd, maxStatus = 0, input) {
  const { status, stdout, stderr, error } = spawnSync('git', args, {
    cwd, input, maxBuffer: 32 * 1024 * 1024,
  });
  if (error) throw error;
  if (status === null || status > maxStatus) {
    throw new Error(`git ${args.join(' ')} failed (${status}): ${stderr}`);
  }
  return { status, stdout };
}

function hash(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function merge(file, local, upstream) {
  const base = run(['show', `${file.commit}:${file.name}`], nodeRoot).stdout;
  if (hash(base) !== file.sha256) {
    throw new Error(`Recorded commit does not match baseline for ${file.name}`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inspect-merge-'));
  try {
    fs.writeFileSync(path.join(dir, 'local'), local);
    fs.writeFileSync(path.join(dir, 'base'), base);
    fs.writeFileSync(path.join(dir, 'upstream'), upstream);
    // Positive exit codes up to 127 count conflicts. Git errors are negative
    // before the shell converts them to unsigned exit codes.
    return run([
      'merge-file', '-p', '--diff3',
      '-L', file.local, '-L', file.commit, '-L', file.name,
      'local', 'base', 'upstream',
    ], dir, 127);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main(args) {
  const modes = {
    '-r': 'review', '--review': 'review',
    '-a': 'apply', '--apply': 'apply',
    '-d': 'diff', '--diff': 'diff',
    '-u': 'update', '--update': 'update',
  };
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: check.js [mode] [local or upstream paths...]
Default: list upstream hash mismatches.
-d, --diff    Show upstream changes since the last sync.
-r, --review  Preview three-way merges against local files.
-a, --apply   Write merges including conflict markers to clean local files.
-u, --update  Acknowledge reviewed upstream changes in lastExtract.js.
Set NODE_SOURCE to the Node.js checkout directory.`);
    return;
  }

  let mode = 'check';
  let files = lastExtract.files;
  const selected = new Set();
  for (const arg of args) {
    if (arg.startsWith('-')) {
      if (!modes[arg] || mode !== 'check') {
        throw new Error(`Invalid or conflicting option: ${arg}. See --help.`);
      }
      mode = modes[arg];
    } else {
      const file = files.find((f) => f.name === arg || f.local === arg);
      if (!file) throw new Error(`Unknown path: ${arg}`);
      selected.add(file);
    }
  }
  if (selected.size) files = files.filter((f) => selected.has(f));

  const writes = [];
  let updated = false;
  for (const file of files) {
    const { name, local } = file;
    if (mode === 'diff') {
      process.stdout.write(run(['diff', file.commit, '--', name], nodeRoot).stdout);
      continue;
    }
    const filename = path.join(nodeRoot, name);
    const upstream = fs.readFileSync(filename);
    const digest = hash(upstream);
    if (mode === 'review' || mode === 'apply') {
      if (!local) {
        if (digest !== file.sha256) console.log(`Upstream only: ${name} (use --diff)`);
        continue;
      }
      const destination = path.join(root, local);
      const current = fs.readFileSync(destination);
      if (digest === file.sha256) continue;
      const { status, stdout } = merge(file, current, upstream);
      if (current.equals(stdout)) {
        console.log(`Already integrated: ${local}`);
        continue;
      }
      console.log(`${status ? 'CONFLICT' : 'Clean merge'}: ${local}`);
      if (status) process.exitCode = 1;
      if (mode === 'review') {
        process.stdout.write(run(['diff', '--no-index', '--', local, '-'], root, 1, stdout).stdout);
      } else {
        if (run(['status', '--porcelain', '--', local], root).stdout.length) {
          throw new Error(`Refusing to overwrite local changes in ${local}`);
        }
        writes.push({ destination, stdout });
      }
    } else if (digest !== file.sha256) {
      if (mode === 'check') {
        console.error(`Hash mismatch for ${filename}, now: "${digest}"`);
        process.exitCode = 1;
        continue;
      }
      const commit = run(['log', '-1', '--format=%H', '--', name], nodeRoot).stdout.toString().trim();
      if (!commit || !run(['show', `${commit}:${name}`], nodeRoot).stdout.equals(upstream)) {
        throw new Error(`Upstream changes must be committed: ${name}`);
      }
      if (local && /^<<<<<<< /m.test(fs.readFileSync(path.join(root, local), 'utf8'))) {
        throw new Error(`Resolve conflicts in ${local} before updating`);
      }
      file.sha256 = digest;
      file.mtime = fs.statSync(filename).mtime.toISOString();
      file.commit = commit;
      updated = true;
    }
  }
  for (const { destination, stdout } of writes) {
    fs.writeFileSync(destination, stdout);
  }
  if (updated) {
    lastExtract.time = new Date().toISOString();
    lastExtract.files.sort((a, b) => a.name.localeCompare(b.name));
    fs.writeFileSync(path.join(__dirname, 'lastExtract.js'), `\
'use strict';

// This file is generated from \`node tools/check.js -u\`
// DO NOT MODIFY BY HAND
module.exports = ${util.inspect(lastExtract, { depth: Infinity, compact: false })};
`);
  }
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
}
