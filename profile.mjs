import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Nothing discovered dynamically: never take auth, models, MCP, sessions or memory from Git.
export const files = [
  'npm/package.json', 'npm/package-lock.json', 'web-search.json', 'compact-tools.json',
  'extensions/subagent/config.json', 'extensions/approved/boxed.ts', 'extensions/approved/roster.ts',
  'extensions/approved/files.ts', 'extensions/approved/questionnaire.ts', 'extensions/approved/skim.ts',
  'themes/paper-day.json', 'themes/paper-night.json',
];
export const source = file => new URL(`./config/${file}`, import.meta.url);
export const json = value => JSON.stringify(value, null, 2) + '\n';
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const marker = '.pi-setup.json';
// The original one-shot installer had no baseline. Read its pinned templates
// as data (never execute a prior checkout) to support a first sync on that Mac.
export function templates(profile, legacy = false) {
  const read = legacy ? file => execFileSync('git', ['show',
    '426a1535c83bfec81eba5084650a2d6004bb5ff1:config/' + file], {cwd: new URL('.', import.meta.url)})
    : file => readFileSync(source(file));
  const settings = JSON.parse(read('settings.json'));
  const deps = JSON.parse(read('npm/package.json')).dependencies;
  const managed = legacy ? files.filter(f => !f.endsWith('/skim.ts')) : files;
  for (const pkg of settings.packages) {
    const spec = typeof pkg === 'string' ? pkg : pkg.source;
    if (!Object.entries(deps).some(([name, v]) => spec === `npm:${name}@${v}`)) {
      throw new Error(`Check the pinned version for ${spec}`);
    }
  }
  const web = join(profile, 'npm/node_modules/pi-web-access/dist/index.js');
  settings.subagents.agentOverrides = {
    researcher: { extensions: [web] }, 'evidence-auditor': { extensions: [web] },
  };
  return {
    hashes: Object.fromEntries(managed.map(file => [file, hash(read(file))])),
    settings, keys: legacy ? {} : JSON.parse(read('keybindings.json')),
  };
}

// The 300k target travels in Git; provider IDs, endpoints and limits stay local.
export function addBudgets(settings, models) {
  const added = [];
  for (const [provider, spec] of Object.entries(models.providers ?? {})) {
    for (const {id, contextWindow} of spec.models ?? []) {
      const name = `${provider}/${id}`;
      if (!settings.enabledModels?.includes(name) || !Number.isSafeInteger(contextWindow) || contextWindow < 316384) continue;
      const compaction = settings.compaction ??= {};
      const overrides = compaction.modelOverrides ??= {};
      const entry = overrides[name] ??= {};
      if (entry.reserveTokens !== undefined) continue;
      entry.reserveTokens = contextWindow - 300000;
      added.push(name);
    }
  }
  return added;
}

export function installPackages(cwd) {
  execFileSync('npm', ['ci', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd, stdio: 'inherit',
  });
}
