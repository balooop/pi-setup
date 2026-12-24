// Fresh installs only. Pi writes credentials and history outside this checkout.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { files, source, templates, marker, json, installPackages } from './profile.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 19)) throw new Error('Use Node 22.19+');
process.umask(0o077);
const root = join(homedir(), '.pi');
const profile = join(root, 'personal');
if (existsSync(profile)) {
  console.error(`${profile} already exists. Nothing changed. See README for updates.`);
  process.exit(1);
}
const baseline = templates(profile);
mkdirSync(root, { recursive: true });
const tmp = mkdtempSync(join(root, '.personal-install-'));
try {
  for (const file of [...files, 'instructions.md', 'keybindings.json']) {
    const output = join(tmp, file === 'instructions.md' ? 'AGENTS.md' : file);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(source(file), output);
  }
  installPackages(join(tmp, 'npm'));
  writeFileSync(join(tmp, 'settings.json'), json(baseline.settings));
  writeFileSync(join(tmp, marker), json(baseline));
  writeFileSync(join(tmp, 'MEMORY.md'), '# Personal memory\n');
  if (existsSync(profile)) throw new Error('Profile appeared during install; stopping.');
  renameSync(tmp, profile);
} catch (err) {
  console.error(`Installation stopped. Staging directory: ${tmp}`);
  throw err;
}
console.log('Ready. On your personal machine run: pi --agent-dir ~/.pi/personal');
