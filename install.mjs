// Fresh installs only. Pi writes credentials and history outside this checkout.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 19)) throw new Error('Use Node 22.19+');
process.umask(0o077);
const root = join(homedir(), '.pi');
const profile = join(root, 'personal');
if (existsSync(profile)) {
  console.error(`${profile} already exists. Nothing changed. See README for updates.`);
  process.exit(1);
}
const source = file => new URL(`./config/${file}`, import.meta.url);
const settings = JSON.parse(readFileSync(source('settings.json'), 'utf8'));
const deps = JSON.parse(readFileSync(source('npm/package.json'), 'utf8')).dependencies;
for (const pkg of settings.packages) {
  const spec = typeof pkg === 'string' ? pkg : pkg.source;
  if (!Object.entries(deps).some(([name, v]) => spec === `npm:${name}@${v}`)) {
    throw new Error(`Check the pinned version for ${spec}`);
  }
}
mkdirSync(root, { recursive: true });
const tmp = mkdtempSync(join(root, '.personal-install-'));
try {
  for (const file of [
    'npm/package.json', 'npm/package-lock.json', 'web-search.json', 'compact-tools.json',
    'extensions/subagent/config.json', 'extensions/approved/boxed.ts', 'extensions/approved/roster.ts',
    'extensions/approved/files.ts', 'extensions/approved/questionnaire.ts',
    'themes/paper-day.json', 'themes/paper-night.json', 'instructions.md',
  ]) {
    const output = join(tmp, file === 'instructions.md' ? 'AGENTS.md' : file);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(source(file), output);
  }
  execFileSync('npm', ['ci', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: join(tmp, 'npm'), stdio: 'inherit',
  });
  const web = join(profile, 'npm/node_modules/pi-web-access/dist/index.js');
  settings.subagents.agentOverrides = {
    researcher: { extensions: [web] },
    'evidence-auditor': { extensions: [web] },
  };
  writeFileSync(join(tmp, 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
  writeFileSync(join(tmp, 'MEMORY.md'), '# Personal memory\n');
  if (existsSync(profile)) throw new Error('Profile appeared during install; stopping.');
  renameSync(tmp, profile);
} catch (err) {
  console.error(`Installation stopped. Staging directory: ${tmp}`);
  throw err;
}
console.log('Ready. On your personal machine run: pi --agent-dir ~/.pi/personal');
