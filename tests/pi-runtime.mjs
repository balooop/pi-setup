import {registerHooks} from 'node:module';
import {homedir} from 'node:os';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
const install = homedir() + '/.pi/agent/install';
const managed = existsSync(install + '/current-version')
  ? install + '/releases/' + readFileSync(install + '/current-version', 'utf8').trim() + '/node_modules'
  : undefined;
const modules = process.env.PI_NODE_MODULES || managed || execFileSync('npm', ['root','-g'], {encoding:'utf8'}).trim();
const requirePi = createRequire(modules + '/@earendil-works/pi-coding-agent/package.json');
const packages = new Map([
  ['@earendil-works/pi-tui', pathToFileURL(requirePi.resolve('@earendil-works/pi-tui')).href],
  ['@earendil-works/pi-coding-agent', pathToFileURL(modules + '/@earendil-works/pi-coding-agent/dist/index.js').href],
]);
registerHooks({resolve(name, context, next) {
  const url = packages.get(name);
  return url ? {url, shortCircuit:true} : next(name, context);
}});
