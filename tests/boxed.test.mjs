import test from 'node:test';
import assert from 'node:assert/strict';
import './pi-runtime.mjs';

const {default: boxed} = await import('../config/extensions/approved/boxed.ts');
const {visibleWidth, stripTerminalSequences} = await import('@earendil-works/pi-tui');

function setup(t) {
  const handlers = {};
  const statuses = new Map();
  const view = {statuses, percent: 24, expanded: false, invalidations: 0};
  const theme = {
    bold: s => s,
    fg: (token, text) => `\x1b[${({accent:36, warning:33, error:31, muted:90})[token] ?? 37}m${text}\x1b[39m`,
    bg: (token, text) => {
      assert.equal(token, 'userMessageBg');
      return `\x1b[40m${text}\x1b[49m`;
    },
  };
  boxed({
    on: (name, fn) => { handlers[name] = fn; },
    registerMarkdownTransformer(fn) {
      view.render = (text, messageType = 'user') => stripTerminalSequences(fn(text, {messageType, availableWidth: 80}));
    }, registerToolRenderer() {},
    events: {on: () => () => {}}, getThinkingLevel: () => 'high',
  });
  t.after(() => handlers.session_shutdown());
  handlers.session_start(null, {
    mode: 'tui', cwd: '/test/文档', model: {id: 'example', reasoning: true},
    getContextUsage: () => ({percent: view.percent}),
    ui: {
      theme, setWidget() {}, getToolsExpanded: () => view.expanded,
      setHiddenThinkingLabel(label) {view.hiddenLabel = label;},
      setEditorComponent(factory) {
        const keys = {matches: (data, action) => (action === 'app.tools.expand' && data === '\x0f') || (action === 'tui.input.submit' && data === '\r')};
        view.editor = factory({terminal: {rows: 24}, requestRender() {}, invalidate() {view.invalidations++;}}, {borderColor: s => s}, keys);
        view.editor.onAction('app.tools.expand', () => {view.expanded = !view.expanded;});
      },
      setFooter(factory) {
        view.footer = factory({}, theme, {
          getGitBranch: () => 'main', getExtensionStatuses: () => statuses, onBranchChange() {},
        });
      },
    },
  });
  assert.equal(view.hiddenLabel, '');
  return view;
}

test('fold clipboard images only in user prose and reveal originals on Ctrl+O', t => {
  const view = setup(t);
  const path = '/var/folders/xy/abc/T/rex-clipboard-12345678-1234-1234-1234-123456789abc.png';
  const text = `Compare these\n${path}\n/tmp/pi-clipboard-12345678-1234-1234-1234-123456789abc.jpg`;
  assert.match(view.render(text), /Compare these\s+▸ 2 images/);
  assert.doesNotMatch(view.render(text), /clipboard-/);
  assert.ok(view.render(text, 'assistant').includes(path));
  assert.ok(view.render('```sh\n'+path+'\n```').includes(path));
  assert.ok(view.render('/tmp/other.png').includes('/tmp/other.png'));
  view.editor.handleInput('\x0f');
  assert.equal(view.invalidations, 1);
  assert.ok(view.render(text).includes(path));
  view.editor.handleInput('\x0f');
  assert.match(view.render(text), /▸ 2 images/);
});

test('real editor submits unmodified text and only actual large pastes fold', t => {
  const view = setup(t);
  let submitted;
  view.editor.onSubmit = text => {submitted = text;};
  const log = Array.from({length: 15}, (_, i) => `message ${i}`).join('\n');
  assert.ok(view.render(log).includes('message 14'));
  view.editor.setText('Check this:\n');
  view.editor.handleInput('\x1b[200~'+log+'\x1b[201~');
  view.editor.handleInput('\r');
  assert.equal(submitted, 'Check this:\n'+log);
  assert.match(view.render(submitted), /Check this:\s+▸ Pasted text · 15 lines/);
  assert.doesNotMatch(view.render(submitted), /message 14/);
  view.editor.handleInput('\x0f');
  assert.ok(view.render(submitted).includes('message 14'));
});

test('footer fills every cell even when Pi truncates a branch or status', t => {
  const {footer, statuses} = setup(t);
  assert.equal(footer.render(80).length, 1);
  for (const notice of ['Ready', '長い'.repeat(100)]) {
    statuses.set('notice', notice);
    for (let width = 1; width <= 160; width++) {
      const rows = footer.render(width);
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.equal(visibleWidth(row), width);
        assert.match(row, /^\x1b\[40m.*\x1b\[49m$/);
        assert.doesNotMatch(row.slice(0, -5), /\x1b\[(0|49)?m/);
      }
    }
  }
});

test('supporting details stay muted until context needs attention', t => {
  const view = setup(t);
  for (const [percent, color] of [[24, 90], [70, 33], [90, 31]]) {
    view.percent = percent;
    const [row] = view.footer.render(80);
    assert.ok(row.includes('\x1b[90mmain'));
    assert.ok(row.includes('\x1b[90m (high)'));
    assert.ok(stripTerminalSequences(row).includes(`example (high) • ${percent}% ctx`));
    assert.ok(row.includes(`\x1b[${color}m${percent}% ctx`));
  }
});

test('input rail spans draft rows without erasing text or scroll indicators', t => {
  const {editor} = setup(t);
  editor.setText('draft\n'.repeat(20) + 'a ─ b');
  for (const width of [16, 40, 80, 160]) {
    const rows = editor.render(width);
    assert.match(rows[0], /↑/);
    assert.doesNotMatch(stripTerminalSequences(rows[0] + rows.at(-1)), /─/);
    assert.ok(rows.join('').includes('a ─ b'));
    for (const row of rows.slice(1, -1)) {
      assert.equal(visibleWidth(row), width);
      assert.match(row, /\x1b\[33m  ▎ /);
    }
  }
});
