import test from 'node:test';
import assert from 'node:assert/strict';
import './pi-runtime.mjs';

const {default: boxed} = await import('../config/extensions/approved/boxed.ts');
const {visibleWidth, stripTerminalSequences} = await import('@earendil-works/pi-tui');

function setup(t) {
  const handlers = {};
  const statuses = new Map();
  const view = {statuses, percent: 24};
  const theme = {
    fg: (token, text) => `\x1b[${({accent:36, warning:33, error:31, syntaxFunction:34})[token] ?? 37}m${text}\x1b[39m`,
    bg: (token, text) => {
      assert.equal(token, 'userMessageBg');
      return `\x1b[40m${text}\x1b[49m`;
    },
  };
  boxed({
    on: (name, fn) => { handlers[name] = fn; },
    registerMarkdownTransformer() {}, registerToolRenderer() {},
    events: {on: () => () => {}}, getThinkingLevel: () => 'high',
  });
  t.after(() => handlers.session_shutdown());
  handlers.session_start(null, {
    mode: 'tui', cwd: '/test/文档', model: {id: 'example', reasoning: true},
    getContextUsage: () => ({percent: view.percent}),
    ui: {
      theme, setWidget() {},
      setEditorComponent(factory) {
        view.editor = factory({terminal: {rows: 24}, requestRender() {}}, {borderColor: s => s}, {});
      },
      setFooter(factory) {
        view.footer = factory({}, theme, {
          getGitBranch: () => 'main', getExtensionStatuses: () => statuses, onBranchChange() {},
        });
      },
    },
  });
  return view;
}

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

test('branch and effort stay distinct as context reaches warning thresholds', t => {
  const view = setup(t);
  for (const [percent, color] of [[24, 36], [70, 33], [90, 31]]) {
    view.percent = percent;
    const [row] = view.footer.render(80);
    assert.ok(row.includes('\x1b[36mmain'));
    assert.ok(row.includes('\x1b[34mHigh'));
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
