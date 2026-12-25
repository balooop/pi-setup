// Display only. Read the optional local name once per session, never per redraw.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createRoster } from './roster.ts';
import { CustomEditor, getAgentDir, keyText, type ExtensionAPI, type Theme } from '@earendil-works/pi-coding-agent';
import { getKeybindings, stripTerminalSequences, truncateToWidth, visibleWidth, type Component, type TuiMouseEvent } from '@earendil-works/pi-tui';

// Keep Pi’s native row positions for mouse selection and autocomplete.
const left = 4, right = 2;
const inset = (width: number) => width >= 16 ? left + right : 0;
const clean = (s: string) => stripTerminalSequences(s).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');

// Pi adds ANSI resets even when truncating plain text. Strip them before styling the footer.
const clip = (text: string, width: number, pad = false) =>
  stripTerminalSequences(truncateToWidth(text, width, '...', pad));

// Only recognize clipboard-generated names. Never open a path from a transcript.
const clipboardImage = /(?<!\S)\/(?:[^\s`]+\/)?(?:rex|pi)-clipboard-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.(?:png|jpe?g|gif|webp)(?=\s|$)/gi;
const pasteMarker = /\[paste #\d+ \+?(\d+ (?:lines|chars))\]/g;
const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex');

function foldAttachments(text: string, theme: Theme, draft?: string) {
  const summary = (label: string) => theme.fg('accent', '▸') + theme.fg('muted', ' ' + label);
  const source = draft ?? text;
  if (!draft && !source.includes('clipboard-')) return source;
  const lines: string[] = [];
  let fence = '', count = 0;
  const flushImages = () => {
    if (!count) return;
    lines.push(summary(count === 1 ? '1 image' : count + ' images'));
    count = 0;
  };
  for (const line of source.split('\n')) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (marker || fence) {
      if (!fence) fence = marker!;
      else if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
    } else if (!line.includes('`') && !/^(?: {4}|\t)/.test(line)) {
      const images = line.match(clipboardImage);
      if (images) {
        const prose = line.replace(clipboardImage, '').trimEnd();
        if (prose) { flushImages(); lines.push(prose); }
        count += images.length;
        continue;
      }
    }
    flushImages();
    lines.push(line);
  }
  flushImages();
  const folded = lines.join('\n');
  return draft ? folded.replace(pasteMarker, (_, size) => summary(`Pasted text · ${size}`)) : folded;
}

// Only format top-level prose; leave tables, links, lists and code contents to Pi.
function readable(md:string, width:number) {
  const lines=md.split('\n');
  const cap=Math.min(96,width);
  let fence='';
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    const marker=line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim()===marker) fence='';
      continue;
    }
    if (marker) {
      const cmd=lines[i+1];
      if (/^```(?:bash|sh|zsh|shell)\s*$/.test(line) && lines[i+2]==='```' && cmd && cmd===cmd.trim() && !/[`\t]|  /.test(cmd) && visibleWidth(cmd)<=cap) {
        lines.splice(i,3,'`'+cmd+'`');
      } else fence=marker;
      continue;
    }
    if (/^#{3,6} /.test(line)) { lines[i]=line.replace(/^#{3,6} /,'## '); continue; }
    if (width<=96 || line.length<=96 || !/^[\p{L}\p{N}]/u.test(line) || /[|`\[\]<>_\\]|https?:|  |^\d+[.)] /.test(line)) continue;
    // Hard breaks only between words in a standalone paragraph, never inside a link.
    if (lines[i-1]?.trim() || lines[i+1]?.trim() || line.includes('*')) continue;
    let n=0;
    lines[i]=line.split(' ').map(word=>{
      const size=visibleWidth(word), wrap=n>0 && n+1+size>cap;
      const sep=wrap?'  \n':n?' ':'';
      n=wrap?size:n+size+sep.length;
      return sep+word;
    }).join('');
  }
  return lines.join('\n');
}

export default function boxed(pi: ExtensionAPI) {
  // Display only. Don't alter prompts, stored responses, code fences or thinking blocks.
  let colors: (() => Theme) | undefined;
  let userLabel = 'USER';
  let expanded = () => false;
  const drafts = new Map<string, string>();
  pi.registerMarkdownTransformer((md, info) => {
    if (!md.trim() || !colors) return md;
    const theme = colors();
    const user = info.messageType === 'user';
    if (!user) md=readable(md,info.availableWidth);
    else if (!expanded()) md = foldAttachments(md, theme, drafts.size ? drafts.get(fingerprint(md)) : undefined);
    const tag = theme.fg(user ? 'warning' : 'toolTitle',theme.bold(user ? `▪ ${userLabel}` : '◆ PI'));
    const block = /^[ \t]*(?:[#>`~*+_\-|<]|\d+[.)]\s)|^(?: {4}|\t)|\r?\n/.test(md);
    return tag + (block ? '\n\n' : '  ') + md;
  }, { messageTypes: ['user','assistant'] });

  // Decorate compact tools only. The delegated renderer still owns expansion and output.
  const inner = new WeakMap<Component,Component>();
  function rail(child: Component, theme: Theme, result: boolean) {
    const framed: Component = {
      invalidate: () => child.invalidate(),
      handleMouse: e => child.handleMouse?.({...e,x:e.x-2,width:Math.max(1,e.width-2)}),
      render(width) {
        if (width<12) return child.render(width);
        return child.render(width-2).map(line => {
          const plain = stripTerminalSequences(line);
          const content = result && /^\s*└ (Done|Failed)\b/.test(plain)
            ? theme.fg(plain.includes('Failed') ? 'error':'muted',plain) : line;
          return theme.fg('borderMuted',' ▎') + content;
        });
      },
    };
    inner.set(framed,child);
    return framed;
  }
  pi.registerToolRenderer((name,next) => {
    const base=next();
    if (!['bash','read','write','edit','grep','find','ls'].includes(name) || !base?.renderCall || !base.renderResult) return base;
    return {
      get renderShell(){return base.renderShell;},
      renderCall(args,theme,ctx) {
        const compact=base.renderShell==='self' && !ctx.expanded;
        let shown=args;
        if (compact && name==='read' && typeof args.path==='string' && visibleWidth(args.path)>68) {
          const tail=args.path.split('/').slice(-2);
          if (/^[0-9a-f-]{32,}$/i.test(tail[0])) tail[0]=tail[0].slice(0,6);
          shown={...args,path:'…/'+tail.join('/')};
        }
        const last=ctx.lastComponent;
        const child=base.renderCall!(shown,theme,{...ctx,lastComponent:last && (inner.get(last) ?? last)});
        return compact ? rail(child,theme,false) : child;
      },
      renderResult(value,options,theme,ctx) {
        const last=ctx.lastComponent;
        const child=base.renderResult!(value,options,theme,{...ctx,lastComponent:last && (inner.get(last) ?? last)});
        return base.renderShell==='self' && !options.expanded ? rail(child,theme,true) : child;
      },
    };
  });

  let roster: ReturnType<typeof createRoster> | undefined;
  pi.on('tool_execution_update', e => {
    if (e.toolName === 'subagent' && !e.args?.action && !e.args?.async) roster?.update(e.toolCallId,e.partialResult?.details,e.args);
  });
  pi.on('tool_result', e => {
    if (e.toolName === 'subagent' && !e.isError) roster?.remember(e.input,e.details);
  });
  pi.on('tool_execution_end', e => { if (e.toolName === 'subagent') roster?.end(e.toolCallId); });
  pi.on('session_shutdown', () => { colors=undefined; roster?.dispose(); roster = undefined; });
  pi.on('session_start', (_, ctx) => {
    if (ctx.mode !== 'tui') return;
    ctx.ui.setHiddenThinkingLabel('');
    drafts.clear();
    expanded = () => ctx.ui.getToolsExpanded();
    userLabel = 'USER';
    try {
      const name = readFileSync(join(getAgentDir(), 'display-name.txt'), 'utf8').trim();
      if (/^[\p{L}\p{M} .’-]{1,24}$/u.test(name)) userLabel = name.toUpperCase();
    } catch { /* Optional profile preference. */ }
    const roles = new Map<string, string>();
    try {
      const config = JSON.parse(readFileSync(join(getAgentDir(), 'model-roles.json'), 'utf8'));
      for (const [id, role] of Object.entries(config)) {
        if (typeof role === 'string' && /^(?:[a-zA-Z ]{1,16}|\${1,5})$/.test(role)) roles.set(id, role);
      }
    } catch { /* No local roles configured. */ }
    colors=()=>ctx.ui.theme;
    roster?.dispose();
    roster = createRoster(pi,ctx);
    class BoxedEditor extends CustomEditor {
      override handleInput(data: string) {
        if (!this.getText() && !this.isShowingAutocomplete() && roster?.input(data)) return;
        // Pi discards paste boundaries on submit. Keep only the short marker version in memory.
        const keys = getKeybindings();
        if (keys.matches(data, 'tui.input.submit') || keys.matches(data, 'app.message.followUp')) {
          const draft = this.getText().trim();
          if (draft.includes('[paste #')) {
            const original = this.getExpandedText().trim();
            if (draft !== original) {
              drafts.set(fingerprint(original), draft);
              if (drafts.size > 100) drafts.delete(drafts.keys().next().value!);
            }
          }
        }
        const before = expanded();
        super.handleInput(data);
        // User Markdown is cached separately from Pi's expandable tool components.
        if (expanded() !== before) this.tui.invalidate();
      }
      private bottom = '';
      protected override renderBottomBorder(width: number, hidden: number) {
        return this.bottom = super.renderBottomBorder(width, hidden);
      }
      override render(width: number) {
        if (!inset(width)) return super.render(width);
        const rows = super.render(width - inset(width));
        const end = rows.indexOf(this.bottom, 1);
        if (end < 2) return super.render(width);
        const theme = ctx.ui.theme;
        return rows.map((line, i) => {
          if (i > end) return ' '.repeat(left) + line + ' '.repeat(right);
          // Keep the scroll counts, but turn the horizontal rules into breathing room.
          const content = i === 0 || i === end ? line.replaceAll('─', ' ') : line;
          const prompt = i > 0 && i < end ? theme.fg('warning', '  ▎ ') : ' '.repeat(left);
          return theme.bg('userMessageBg', prompt + content + ' '.repeat(right));
        });
      }
      override handleMouse(e: TuiMouseEvent) {
        if (!inset(e.width)) return super.handleMouse(e);
        return super.handleMouse({...e,width:e.width-inset(e.width),x:Math.max(0,e.x-left)});
      }
    }
    ctx.ui.setEditorComponent((tui, theme, keys) => new BoxedEditor(tui, theme, keys));
    ctx.ui.setFooter((tui, theme, data) => ({
      dispose: data.onBranchChange(() => tui.requestRender()),
      invalidate() {},
      render(columns) {
        const pad = inset(columns) ? '  ' : '';
        const width = columns - pad.length * 2;
        const branch = clean(data.getGitBranch() ?? '');
        const folder = clean(basename(ctx.cwd) || ctx.cwd);
        const separator = theme.fg('muted', ' · ');
        const title = clean(pi.getSessionName?.() ?? '').trim();
        const model = clean(ctx.model?.id ?? 'no model');
        const level = pi.getThinkingLevel();
        const percent = ctx.getContextUsage()?.percent;
        const label = percent == null ? '? ctx' : `${Math.round(percent)}% ctx`;
        const tone = percent != null && percent >= 90 ? 'error' : percent != null && percent >= 70 ? 'warning' : 'muted';
        const context = theme.fg(tone, label);
        const name = theme.fg('userMessageText', model);
        const role = roles.get(ctx.model?.provider + '/' + model);
        const dot = theme.fg('muted', ' • ');
        const effort = ctx.model?.reasoning ? theme.fg('muted', ' (' + level + ')') : '';
        const compact = name + dot + context;
        const detail = name + effort + dot + context;
        const full = role ? theme.fg('warning', role) + dot + detail : detail;
        const shortcut = keyText('app.model.cycleForward');
        const hint = shortcut ? theme.fg('muted', shortcut + '  ') : '';
        const right = [hint + full, full, detail, compact].find(v => visibleWidth(v) + 8 <= width)
          ?? (visibleWidth(compact) <= width ? compact : theme.fg(tone, clip(label, width)));
        const space = width - visibleWidth(right);
        // Reflect /name on each redraw. Drop the title before crowding out context.
        const available = Math.max(0, space - 2);
        let path = theme.fg('userMessageText', clip(folder, available));
        const room = available - visibleWidth(path) - visibleWidth(separator);
        if (branch && room > 0) path += separator + theme.fg('muted', clip(branch, room));
        const named = path + separator + theme.fg('muted', title);
        if (title && visibleWidth(named) <= available) path = named;
        const lines = [path + ' '.repeat(space - visibleWidth(path)) + right];
        // Preserve active extensions' notices; don't spend a row when idle.
        const status = [...data.getExtensionStatuses().values()].map(clean).filter(Boolean).join(' · ');
        if (status) lines.push(theme.fg('muted', clip(status, width, true)));
        return lines.map(line => theme.bg('userMessageBg', pad + line + pad));
      },
    }));
  });
}
