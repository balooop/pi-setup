// Review a pull first. This command never fetches or starts Pi.
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { addBudgets, files, hash, installPackages, json, marker, source, templates } from './profile.mjs';

process.umask(0o077);
const profile = join(homedir(), '.pi', 'personal');
const dest = file => join(profile, file);
const read = file => JSON.parse(readFileSync(dest(file), 'utf8'));
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const legacy = args.includes('--from-original');
if (args.some(a => !['--apply','--from-original'].includes(a))) throw new Error('Usage: node sync.mjs [--from-original] [--apply]');
if (existsSync(dest(marker)) === legacy) throw new Error('Baseline mismatch. See README for first install or migration.');
const base = legacy ? templates(profile, true) : read(marker);
const next = templates(profile);
const changes = new Map();
const conflicts = [];

// Only touch whitelisted paths. In particular, never follow a symlink into a checkout.
for (const file of [...files, 'settings.json', 'keybindings.json', marker]) {
  for (let path = dest(file); path !== dirname(profile); path = dirname(path)) {
    if (lstatSync(path, {throwIfNoEntry:false})?.isSymbolicLink()) throw new Error(`Refusing linked target: ${path}`);
  }
}
for (const file of files) {
  const current = existsSync(dest(file)) ? hash(readFileSync(dest(file))) : undefined;
  if (current === next.hashes[file]) continue;
  if (current !== base.hashes[file]) conflicts.push(file);
  else changes.set(file, readFileSync(source(file)));
}

// Three-way merge at top-level key granularity. Preserve local preferences when the
// template hasn't changed, and stop before writing if both sides edited one key.
function merge(file, before, after) {
  const local = legacy && file === 'keybindings.json' && !existsSync(dest(file)) ? {} : read(file);
  // addBudgets mutates nested overrides; keep the comparison baseline intact.
  const merged = structuredClone(local);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (equal(before[key], after[key]) || equal(local[key], after[key])) continue;
    if (!equal(local[key], before[key])) { conflicts.push(`${file}: ${key}`); continue; }
    if (Object.hasOwn(after,key)) merged[key] = after[key];
    else delete merged[key];
  }
  if (file === 'settings.json' && existsSync(dest('models.json'))) {
    const added = addBudgets(merged, read('models.json'));
    if (added.length) console.log(`300k compaction: ${added.length} new model overrides`);
  }
  if (!equal(merged,local)) changes.set(file, json(merged));
}
merge('settings.json', base.settings, next.settings);
merge('keybindings.json', base.keys, next.keys);
if (!equal(base,next)) changes.set(marker, json(next));
if (conflicts.length) {
  console.error('Local changes; reconcile first. Nothing written:', conflicts.join(', '));
  process.exit(1);
}
if (!changes.size) { console.log('Already synced.'); process.exit(0); }
for (const file of changes.keys()) console.log(`  ${file}`);
const deps = [...changes.keys()].some(f => f.startsWith('npm/'));
if (deps) console.log('Rebuild pinned dependencies in a fresh npm directory.');
if (!apply) { console.log('Preview only. Exit Pi in this profile, then run node sync.mjs --apply.'); process.exit(0); }

const stage = mkdtempSync(join(dirname(profile), '.personal-sync-'));
const backup = join(stage,'before');
mkdirSync(backup);
console.log(`Backup: ${backup}`);
const targets = [...changes.keys()].filter(file => !file.startsWith('npm/'));
if (deps) {
  mkdirSync(join(stage,'npm'));
  for (const file of ['npm/package.json','npm/package-lock.json']) copyFileSync(source(file), join(stage,file));
  installPackages(join(stage,'npm'));
  targets.unshift('npm');
}
for (const file of targets) {
  if (file === 'npm') continue;
  mkdirSync(dirname(join(stage,file)), {recursive:true});
  writeFileSync(join(stage,file), changes.get(file));
  if (existsSync(dest(file))) {
    mkdirSync(dirname(join(backup,file)), {recursive:true});
    copyFileSync(dest(file), join(backup,file));
  }
}
const installed = [];
try {
  for (const file of targets) {
    mkdirSync(dirname(dest(file)), {recursive:true});
    if (file === 'npm') renameSync(dest(file), join(backup,file));
    installed.push(file);
    renameSync(join(stage,file), dest(file));
  }
} catch (error) {
  for (const file of installed.reverse()) {
    if (existsSync(dest(file))) renameSync(dest(file), join(stage,`failed-${file.replaceAll('/','-')}`));
    if (existsSync(join(backup,file))) renameSync(join(backup,file),dest(file));
  }
  throw error;
}
console.log('Synced. Start Pi again.');
