'use strict';

const common = require('./common');
if (!common.hasCrypto) common.skip('missing crypto');
const assert = require('assert');
const { spawnSync, execFileSync } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');
const tmpdir = require('./common/tmpdir');

// The Node version matrix runs this test in parallel.
tmpdir.path += `-${process.pid}`;
tmpdir.refresh();
const node = tmpdir.resolve('node');
const repo = tmpdir.resolve('repo');
const tools = path.join(repo, 'tools');
const manifest = path.join(tools, 'lastExtract.js');
const local = path.join(repo, 'adapted.js');
const read = (name) => fs.readFileSync(name, 'utf8');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function commit(cwd) {
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
}

function check(status, ...args) {
  const result = spawnSync(process.execPath, [path.join(tools, 'check.js'), ...args], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, NODE_SOURCE: node },
  });
  assert.strictEqual(result.status, status, result.stderr + result.stdout);
  return result.stdout;
}

for (const cwd of [node, repo]) {
  fs.mkdirSync(cwd);
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'core.hooksPath', path.join(cwd, '.git', 'fixture-hooks'));
  git(cwd, 'config', 'core.autocrlf', 'false');
}
fs.mkdirSync(tools);
const base = 'original\n2\n3\n4\n5\nend\n';
const adapted = base.replace('original', 'local');
const files = [
  { name: 'source.js', local: 'adapted.js' },
  { name: 'other.js', local: 'other.js' },
];
for (const file of files) {
  fs.writeFileSync(path.join(node, file.name), base);
  fs.writeFileSync(path.join(repo, file.local), adapted);
}
commit(node);
for (const file of files) {
  file.commit = git(node, 'rev-parse', 'HEAD');
  file.sha256 = createHash('sha256').update(base).digest('hex');
}
fs.copyFileSync(require.resolve('../tools/check'), path.join(tools, 'check.js'));
fs.writeFileSync(manifest, `module.exports = ${JSON.stringify({ files })};`);
const before = read(manifest);
commit(repo);
fs.writeFileSync(path.join(node, 'source.js'), base.replace('end', 'new'));
fs.writeFileSync(path.join(node, 'other.js'), base.replace('original', 'upstream'));
commit(node);

assert.match(check(1, '--review'), /CONFLICT: other\.js/);
assert.strictEqual(read(local), adapted);
assert.strictEqual(read(manifest), before);
const other = path.join(repo, 'other.js');
fs.appendFileSync(other, 'dirty');
check(2, '--apply');
assert.strictEqual(read(local), adapted);
assert.strictEqual(read(other), adapted + 'dirty');
fs.writeFileSync(other, adapted);
check(0, '--apply', 'source.js');
assert.strictEqual(read(local), adapted.replace('end', 'new'));
assert.strictEqual(read(other), adapted);
assert.match(check(0, '-r', 'adapted.js'), /Already integrated/);
check(1, '-a', 'other.js');
assert.match(read(other), /<<<<<<< other\.js\nlocal\n\|{7} .*\noriginal\n=======\nupstream/);
check(2, '-u');
assert.strictEqual(read(manifest), before);
check(0, '-u', 'adapted.js');
check(0, 'source.js');
check(1, 'other.js');
