// Pi 1.10 · display only. No tools, shortcuts, storage, or network calls.
import { basename } from 'node:path';
import { createRoster } from './roster.ts';
import { CustomEditor, type ExtensionAPI, type Theme } from '@earendil-works/pi-coding-agent';
import { stripTerminalSequences, truncateToWidth, visibleWidth, type Component, type TuiMouseEvent } from '@earendil-works/pi-tui';

// Four cells on the left (edge + prompt), two on the right. No extra vertical rows.
const left = 4, right = 2;
const inset = (width: number) => width >= 16 ? left + right : 0;
const clean = (s: string) => stripTerminalSequences(s).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');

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
  pi.registerMarkdownTransformer((md, info) => {
    if (!md.trim() || !colors) return md;
    const theme = colors();
    const user = info.messageType === 'user';
    if (!user) md=readable(md,info.availableWidth);
    const tag = theme.fg(user ? 'warning' : 'toolTitle',theme.bold(user ? '▪ USER' : '◆ PI'));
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
    if (!['bash','read','grep','find','ls'].includes(name) || !base?.renderCall || !base.renderResult) return base;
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
    colors=()=>ctx.ui.theme;
    roster?.dispose();
    roster = createRoster(pi,ctx);
    class BoxedEditor extends CustomEditor {
      override handleInput(data: string) {
        if (!this.getText() && !this.isShowingAutocomplete() && roster?.input(data)) return;
        super.handleInput(data);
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
        // Fill all cells, including the half-cells behind the box glyphs.
        const theme = ctx.ui.theme;
        const fill = (s:string) => theme.bg('userMessageBg',s);
        const stroke = (s:string) => this.focused ? theme.bold(s) : s;
        const edge = (s:string) => this.borderColor(stroke(s));
        return rows.map((line,i) => {
          if (i > end) return ' '.repeat(left) + line + ' '.repeat(right);
          if (i === 0) return fill(edge('╭───') + stroke(line) + edge('─╮'));
          if (i === end) return fill(edge('╰───') + stroke(line) + edge('─╯'));
          const prompt = i === 1 ? theme.fg('warning',' › ') : '   ';
          return fill(edge('│') + prompt + line + edge(' │'));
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
      render(width) {
        const branch = data.getGitBranch();
        const folder = basename(ctx.cwd) || ctx.cwd;
        const project = clean(branch ? `${folder} · ${branch}` : folder);
        const title = clean(pi.getSessionName?.() ?? '').trim();
        const model = clean(ctx.model?.id ?? 'no model');
        const level = pi.getThinkingLevel();
        const percent = ctx.getContextUsage()?.percent;
        const label = percent == null ? '? ctx' : `${Math.round(percent)}% ctx`;
        const tone = percent != null && percent >= 90 ? 'error' : percent != null && percent >= 70 ? 'warning' : 'dim';
        const context = theme.fg(tone, label);
        const detail = ctx.model?.reasoning ? `${model} · ${level[0].toUpperCase() + level.slice(1)}` : model;
        const right = [detail, model].map(v => theme.fg('muted', v) + '  ' + context)
          .find(v => visibleWidth(v) + 8 <= width) ?? (visibleWidth(model)+2+visibleWidth(context)<=width ? theme.fg('muted',model)+'  '+context : truncateToWidth(context,width));
        const space = width - visibleWidth(right);
        // Reflect /name on each redraw. Drop the title before crowding out context.
        const named = `${project} · ${title}`;
        const left = title && visibleWidth(named) + 2 <= space ? named : project;
        const path = truncateToWidth(left, Math.max(0, space - 2));
        const lines = [theme.fg('dim', path) + ' '.repeat(Math.max(0, space - visibleWidth(path))) + right];
        // Preserve active extensions' notices; don't spend a row when idle.
        const status = [...data.getExtensionStatuses().values()].map(clean).filter(Boolean).join(' · ');
        if (status) lines.push(theme.fg('muted', truncateToWidth(status, width)));
        return lines;
      },
    }));
  });
}
