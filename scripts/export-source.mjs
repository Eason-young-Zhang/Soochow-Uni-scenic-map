#!/usr/bin/env node
// Export tracked working-tree sources only. Runtime data is migrated separately.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--out' || !args[1])) {
  throw new Error('Usage: node scripts/export-source.mjs [--out NEW_DIRECTORY]');
}
const git = (...values) => execFileSync('git', values, { cwd: root, encoding: 'utf8' });
const excluded = /(^|\/)(node_modules|uploads|logs|backups|artifacts|versions|Pods|build|www|\.git)(\/|$)|(^|\/)\.env($|\.(?!example$))|\.(db(?:-.*)?|sqlite3?|log|tmp)$/i;
const files = git('ls-files', '-z').split('\0').filter(Boolean).filter(file => !excluded.test(file));
function hashFile(file) {
  const digest = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let position = 0;
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, position);
      if (!read) break;
      digest.update(buffer.subarray(0, read));
      position += read;
    }
  } finally {
    fs.closeSync(fd);
  }
  return digest.digest('hex');
}
const entries = files.map(file => {
  const source = path.join(root, file);
  if (!fs.lstatSync(source).isFile()) throw new Error(`Not a regular source file: ${file}`);
  return { path: file, sha256: hashFile(source) };
});
const manifest = {
  createdAt: new Date().toISOString(),
  commit: git('rev-parse', 'HEAD').trim(),
  branch: git('branch', '--show-current').trim(),
  dirty: Boolean(git('status', '--porcelain').trim()),
  note: 'Tracked working-tree source export; excludes runtime data. Not a verified stable release.',
  files: entries
};
if (!args.length) {
  console.log(JSON.stringify(manifest, null, 2));
} else {
  const requested = path.resolve(args[1]);
  // realpath 校验：防止通过父目录软链把导出写回仓库内部。
  const output = path.join(fs.realpathSync(path.dirname(requested)), path.basename(requested));
  const rootReal = fs.realpathSync(root);
  if (output === rootReal || output.startsWith(rootReal + path.sep)) throw new Error('Choose a new directory outside the repository');
  fs.mkdirSync(output, { recursive: false }); // Refuse existing destinations.
  for (const entry of entries) {
    const target = path.join(output, entry.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, entry.path), target, fs.constants.COPYFILE_EXCL);
  }
  // 复制后逐文件校验，防止“散列时与复制时源文件不同”。
  for (const entry of entries) {
    const target = path.join(output, entry.path);
    if (hashFile(target) !== entry.sha256) throw new Error(`Export checksum mismatch: ${entry.path}`);
  }
  manifest.verifiedAfterCopy = true;
  fs.writeFileSync(path.join(output, 'source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  console.log(`Exported ${entries.length} source files to ${output}`);
}
