import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {addBudgets, json, marker, source, templates} from '../profile.mjs';
const cwd = fileURLToPath(new URL('../',import.meta.url));

function fixture(t, legacy=false) {
  const home = mkdtempSync(join(tmpdir(),'pi-sync-test-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const dir = join(home,'.pi','personal');
  const set = (file,bytes) => {
    mkdirSync(join(dir,file,'..'),{recursive:true});
    writeFileSync(join(dir,file),bytes);
  };
  const get = file => readFileSync(join(dir,file),'utf8');
  const sync = (...args) => spawnSync(process.execPath,['sync.mjs',...args],{cwd,encoding:'utf8',env:{...process.env,HOME:home}});
  const base = templates(dir,legacy);
  for(const f in base.hashes) set(f,legacy ? execFileSync('git',['show','426a153:config/'+f],{cwd}) : readFileSync(source(f)));
  if(!legacy) {set(marker,json(base));set('keybindings.json',json(base.keys));}
  set('settings.json',json({...base.settings,defaultModel:'custom',enabledModels:['local/custom']}));
  set('models.json',json({providers:{local:{models:[{id:'custom',contextWindow:922000}]}}}));
  set('mcp.json','local only');
  return {get,set,sync};
}

test('collapse codemode without taking over questionnaire or subagent rows', () => {
  const config = JSON.parse(readFileSync(source('compact-tools.json'), 'utf8'));
  assert.equal(config.custom_tools.enabled, true);
  assert.equal(config.auto_compact.codemode, true);
  assert.equal(config.custom_tools.auto_compact, false);
  assert.ok(!config.custom_tools.exclude.includes('codemode'));
  for (const tool of ['subagent', 'questionnaire']) assert.ok(config.custom_tools.exclude.includes(tool));
});

test('dry run, local model budget, backup, preservation and idempotence',t=>{
  const {get,sync}=fixture(t);
  const original=get('settings.json');
  assert.match(sync().stdout,/Preview only/);
  assert.equal(get('settings.json'),original);
  const result=sync('--apply');assert.equal(result.status,0,result.stderr);
  const backup=result.stdout.match(/Backup: (.*)/)[1];
  assert.equal(readFileSync(join(backup,'settings.json'),'utf8'),original);
  const s=JSON.parse(get('settings.json'));
  assert.equal(s.defaultModel,'custom');assert.equal(s.compaction.modelOverrides['local/custom'].reserveTokens,622000);
  assert.equal(get('mcp.json'),'local only');assert.match(sync().stdout,/Already synced/);
});
test('adding a cycle model persists its budget alongside existing overrides',t=>{
  const {get,set,sync}=fixture(t);
  const settings=JSON.parse(get('settings.json'));
  settings.compaction={modelOverrides:{'local/old':{reserveTokens:9000}}};
  set('settings.json',json(settings));
  const result=sync('--apply');
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(get('settings.json')).compaction.modelOverrides,{
    'local/old':{reserveTokens:9000}, 'local/custom':{reserveTokens:622000},
  });
  assert.equal(sync().stdout.trim(),'Already synced.');
});
test('local edits block the whole sync',t=>{
  const {get,set,sync}=fixture(t);
  const original=get('settings.json');set('extensions/approved/skim.ts','local');
  assert.equal(sync('--apply').status,1);assert.equal(get('settings.json'),original);
  assert.equal(get('extensions/approved/skim.ts'),'local');
});
test('original installation can adopt Skim without losing local settings',t=>{
  const {get,sync}=fixture(t,true);
  assert.notEqual(sync('--apply').status,0);
  const result=sync('--from-original','--apply');assert.equal(result.status,0,result.stderr);
  assert.match(get('extensions/approved/skim.ts'),/ctrl\+shift\+r/);
  assert.match(get('extensions/approved/files.ts'),/ctrl\+shift\+l/);
  assert.match(get('keybindings.json'),/ctrl\+left/);
  assert.equal(JSON.parse(get('settings.json')).defaultModel,'custom');assert.match(sync().stdout,/Already synced/);
});
test('cover models outside the cycle without changing small windows or manual overrides',()=>{
  const s={enabledModels:['a/b','a/c'],compaction:{modelOverrides:{'a/c':{reserveTokens:9000}}}};
  assert.deepEqual(addBudgets(s,{providers:{a:{models:[{id:'b',contextWindow:200000},{id:'c',contextWindow:1000000},{id:'d',contextWindow:1000000}]}}}),['a/d']);
  assert.deepEqual(s.compaction.modelOverrides,{'a/c':{reserveTokens:9000},'a/d':{reserveTokens:700000}});
});
