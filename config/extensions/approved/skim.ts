import { stripVTControlCharacters } from 'node:util';
import type { ExtensionAPI, ExtensionContext, SessionEntry } from '@earendil-works/pi-coding-agent';
import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';

export function conversation(branch: readonly SessionEntry[]) {
  const turns: {label: string; text: string}[] = [];
  for (const entry of branch) {
    if (entry.type !== 'message') continue;
    const m = entry.message;
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const raw = typeof m.content === 'string' ? m.content : m.content.map(b => b.type === 'text' ? b.text : '').join('');
    const text = stripVTControlCharacters(raw).replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
      .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '').trimEnd();
    if (text) turns.push({ label: m.role === 'user' ? 'You' : 'Pi', text });
  }
  return turns;
}

// Match a closing fence of the same kind and at least the opening length.
export function fold(text: string) {
  const lines = text.split('\n'), out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^ {0,3}(`{3,}|~{3,})\s*(\S*)/.exec(lines[i]);
    if (!open) { out.push(lines[i]); continue; }
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`);
    const start = ++i;
    while (i < lines.length && !close.test(lines[i])) i++;
    const n = i - start;
    out.push(`▸ ${open[2] || 'code'} · ${n} ${n === 1 ? 'line' : 'lines'}`);
  }
  return out.join('\n');
}

export default function skim(pi: ExtensionAPI) {
  let active = false;
  async function open(ctx: ExtensionContext) {
    if (active || ctx.mode !== 'tui') return;
    const turns = conversation(ctx.sessionManager.getBranch());
    if (!turns.length) return ctx.ui.notify('No conversation text yet.', 'info');
    active = true;
    try {
      await ctx.ui.custom<void>((tui, theme, keys, done) => {
        let selected = turns.length - 1, offset = 0, page = 1, limit = 0, lastWidth = 0;
        const expanded = new Set<number>();
        const cache = new Map<number, string[]>();
        function scroll(delta: number) {
          offset = Math.max(0, Math.min(limit, offset + delta));
          tui.requestRender();
        }
        return {
          invalidate() { cache.clear(); },
          handleMouse(event) {
            if (event.type !== 'wheel') return;
            const delta = event.wheelDelta ?? 0;
            if (delta < 0 && offset === 0 && selected > 0) {
              selected--;
              offset = Number.MAX_SAFE_INTEGER; // Clamp to the previous message's end on render.
            } else if (delta > 0 && offset === limit && selected < turns.length - 1) {
              selected++;
              offset = 0;
            } else scroll(delta);
            return { handled: true };
          },
          handleInput(data) {
            if (keys.matches(data, 'tui.select.cancel') || matchesKey(data, 'q')) return done();
            if (keys.matches(data, 'tui.select.pageUp') || matchesKey(data, 'left')) return scroll(-page);
            if (keys.matches(data, 'tui.select.pageDown') || matchesKey(data, 'right')) return scroll(page);
            if (keys.matches(data, 'tui.select.up') || matchesKey(data, 'k')) selected = Math.max(0, selected - 1);
            else if (keys.matches(data, 'tui.select.down') || matchesKey(data, 'j')) selected = Math.min(turns.length - 1, selected + 1);
            else if (matchesKey(data, 'home')) selected = 0;
            else if (matchesKey(data, 'end')) selected = turns.length - 1;
            else if (matchesKey(data, 'space')) {
              if (!expanded.delete(selected)) expanded.add(selected);
              cache.delete(selected);
            } else return;
            offset = 0;
            tui.requestRender();
          },
          render(width) {
            const rows = Math.max(1, tui.terminal.rows);
            page = Math.max(1, rows - 4);
            const inner = Math.max(2, Math.min(width - 6, 84));
            if (inner !== lastWidth) { cache.clear(); lastWidth = inner; }
            function body(i: number) {
              let lines = cache.get(i);
              if (!lines) {
                const text = turns[i].text;
                lines = wrapTextWithAnsi(expanded.has(i) ? text : fold(text), inner);
                cache.set(i, lines);
              }
              return lines;
            }
            const heading = (i: number) => i === selected ? theme.fg('accent', theme.bold(`› ${turns[i].label}`)) : theme.fg('muted', `  ${turns[i].label}`);
            const lines = body(selected);
            limit = Math.max(0, lines.length - page);
            offset = Math.min(offset, limit);
            const indent = (s: string) => '  ' + s;
            const view = [heading(selected), ...lines.slice(offset, offset + page).map(indent)];
            // Fill spare space with nearby messages, never lay out the entire branch.
            for (let i = selected - 1; i >= 0 && view.length + 3 <= page + 1; i--) {
              const previous = body(i), room = page - view.length - 1;
              const tail = previous.slice(-room).map(indent);
              view.unshift(heading(i) + (previous.length > room ? ' …' : ''), ...tail, '');
            }
            for (let i = selected + 1; i < turns.length && view.length + 3 <= page + 1; i++) {
              view.push('', heading(i), ...body(i).slice(0, page - view.length - 1).map(indent));
            }
            while (view.length < page + 1) view.push('');
            const position = `${selected + 1} of ${turns.length}` + (limit ? `   lines ${offset + 1}–${offset + page}/${lines.length}` : '');
            const title = theme.bold('Skim') + theme.fg('muted', `   ${position}`);
            const help = width < 55 ? 'Esc close  ↑↓ move  ←→ page  Space code' : '↑↓ message    ←→ page    Space fold/unfold code    Esc close';
            const margin = ' '.repeat(Math.max(0, Math.floor((width - inner - 2) / 2)));
            return [title, '', ...view, theme.fg('muted', help)].slice(0, rows).map(line => {
              const clipped = truncateToWidth(margin + line, width);
              return clipped + ' '.repeat(Math.max(0, width - visibleWidth(clipped)));
            });
          },
        };
      }, { overlay: true, overlayOptions: { width: '100%', maxHeight: '100%' } });
    } finally { active = false; }
  }
  pi.registerCommand('skim', {description: 'Read the conversation without tool output', handler: (_, ctx) => open(ctx)});
  pi.registerShortcut('ctrl+shift+r', {description: 'Skim conversation', handler: open});
}
