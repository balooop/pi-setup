// Read-only view of pi-subagents 0.90's public v1 snapshot and foreground tool events.
import { randomUUID } from 'node:crypto';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey, stripTerminalSequences, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';

const states = ['failed', 'blocked', 'paused', 'partial', 'running', 'queued', 'stopped', 'complete'];
type Row = { state: string; task: string; model: string; start?: number; end?: number };
type Child = {
  id?: string; kind: string; state: string; label?: string; agent?: string; model?: string;
  startedAt?: number; endedAt?: number; activity?: {state?: string}; children?: Child[];
};
type Snapshot = {version: number; runs: Child[]; omitted?: {runs?: number; children?: number}};
const clean = (s?: string) => typeof s === 'string' ? stripTerminalSequences(s.slice(0,256)).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim() : '';
const modelName = (s?: string) => clean(s) || '—';
const generic = /^(?:task|step|agent)[-_: ]*\d+$/i;
const useful = (...values: unknown[]) => values.map(v=>typeof v==='string'?clean(v):'').find(s=>s && !generic.test(s) && !/^\[?redacted\]?$/i.test(s));
type Labels = { root?:string; tasks:Map<string,string> };
function taskLabel(t:any) {
  // Only the short launch title / first clause; never load child prompts from disk.
  const first = typeof t?.task==='string' ? t.task.split(/[\r\n.!?]/,1)[0].replace(/^(please |your task is to )/i,'') : '';
  return useful(t?.label, first && truncateToWidth(clean(first),62));
}
const active = (s: string) => ['running','queued','blocked','paused'].includes(s);
function elapsed(row: Row) {
  const end = row.end ?? (row.state === 'running' || row.state === 'blocked' ? Date.now() : undefined);
  if (!row.start || !end || end < row.start) return '—';
  const s = Math.floor((end - row.start) / 1000);
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s/60)}m${String(s%60).padStart(2,'0')}` : `${Math.floor(s/3600)}h${Math.floor(s/60)%60}m`;
}

// Don't count workflow parents, wrapper records or non-agent host checks.
function children(node: Child, rows: Row[], names?: Labels) {
  if (node.kind === 'host-step') return;
  const nested = node.children ?? [];
  if (node.kind === 'step' || (node.kind === 'subagent' && !nested.some(n => n.kind === 'step'))) {
    const state = node.state === 'rejected' ? 'failed' : node.state === 'running' && node.activity?.state === 'needs_attention' ? 'blocked' : node.state;
    const launch = names?.tasks.get(node.id??'') ?? names?.tasks.get(node.label??'');
    const task = useful(node.label!==node.agent && node.label, launch, names?.root, node.agent, node.label) ?? 'Subagent';
    rows.push({state,task,model:modelName(node.model),start:node.startedAt,end:node.endedAt});
  }
  for (const child of nested) children(child, rows, names);
}

export function createRoster(pi: ExtensionAPI, ctx: ExtensionContext) {
  const foreground = new Map<string, Map<number, Row>>();
  const titles = new Map<string,Labels>();
  function remember(input:any, details:any, notify=true) {
    if (!input || input.action || !details) return;
    const id = details.asyncId ?? details.runId;
    if (!id || typeof id!=='string') return;
    const tasks = new Map<string,string>();
    const items = input.args?.tasks ?? input.tasks;
    if (Array.isArray(items)) items.forEach((t,i)=>{
      const label=taskLabel(t);
      if (label) tasks.set(`task-${i+1}`,label);
    });
    const root = taskLabel(input);
    if (root || tasks.size) {
      titles.set(id,{root,tasks});
      if (titles.size>100) titles.delete(titles.keys().next().value!);
      if (notify) refresh();
    }
  }
  // On reload, match only the current branch's structured launch/results by call ID.
  // Don't open child transcripts or guess from the order in which steps finished.
  function restoreNames() {
    const calls = new Map<string,unknown>();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type!=='message') continue;
      const msg=entry.message;
      if (msg.role==='assistant') {
        for (const part of msg.content) if (part.type==='toolCall' && part.name==='subagent') calls.set(part.id,part.arguments);
      } else if (msg.role==='toolResult' && msg.toolName==='subagent' && !msg.isError) {
        remember(calls.get(msg.toolCallId),msg.details,false);
      }
    }
  }
  let restored=false;
  let background: Row[] = [], limited = false, expanded = false, page = 0, pages = 1;
  let redraw = () => {};
  const key = 'boxed:subagents';
  const rows = () => [...background, ...Array.from(foreground.values()).flatMap(group => [...group.values()])];
  const toggle = () => { expanded = !expanded; page = 0; redraw(); };
  function input(data: string) {
    if (!rows().length) return false;
    if (!expanded && matchesKey(data,Key.down)) toggle();
    else if (expanded && (matchesKey(data,Key.up) || (ctx.isIdle() && matchesKey(data,Key.escape)))) toggle();
    else if (expanded && pages > 1 && matchesKey(data,Key.down)) { page = (page + 1) % pages; redraw(); }
    else return false;
    return true;
  }

  ctx.ui.setWidget(key, (tui, theme) => {
    redraw = () => tui.requestRender();
    return {
      invalidate() {},
      handleMouse(e) {
        if (e.type === 'click' && e.button === 'left' && e.y === 0 && rows().length) { toggle(); return {handled:true}; }
      },
      render(w) {
        const list = rows().sort((a,b)=>states.indexOf(a.state)-states.indexOf(b.state));
        if (!list.length) { expanded = false; page = 0; return []; }
        const count = (state: string) => list.filter(r => r.state === state).length;
        const failed = count('failed'), blocked = count('blocked') + count('paused');
        const fit = (s:string,n:number) => truncateToWidth(s,Math.max(0,n),'…',true);
        const n = Math.max(1, Math.min(8, Math.floor(tui.terminal.rows / 3) - 2));
        pages = Math.ceil(list.length/n); page = Math.min(page,pages-1);
        const header = theme.fg('warning',expanded?'▾ ':'▸ ') + theme.bold(`${list.length}${limited?'+':''} subagent${list.length===1&&!limited?'':'s'}`)
          + (failed ? theme.fg('error',` · ${failed} failed`) : '')
          + (blocked ? theme.fg('warning',` · ${blocked} waiting`) : '');
        const hint = !expanded ? '↓ expand' : pages>1 ? `↓ next ${page+1}/${pages} · ↑ fold` : '↑ fold';
        // Align to the longest visible values, not the edge of the terminal.
        const wide = w >= 72;
        const indent = wide ? '  ' : ' ';
        const gap = ' '.repeat(wide ? 4 : w >= 44 ? 2 : 1);
        const age = w >= 52 ? 6 : 0;
        const fixed = 1 + 2*indent.length + 7 + gap.length*2 + (age ? gap.length+age : 0);
        const available = Math.max(2, Math.min(w,96) - fixed);
        const longestModel = Math.max(14,...list.map(r=>visibleWidth(r.model)));
        const longestTask = Math.max(34,...list.map(r=>visibleWidth(r.task)));
        const model = Math.min(longestModel,Math.max(1,available-8),Math.max(14,Math.floor(available*.45)));
        const task = Math.min(longestTask,available-model);
        const width = Math.min(w,fixed+model+task);
        const rail = theme.fg('warning','▎')+indent;
        const prompt = visibleWidth(header)+visibleWidth(hint)+9<=width ? hint : expanded?'↑':'↓';
        const lines = [theme.bg('userMessageBg',fit(rail+header+'   '+theme.fg('toolTitle',theme.bold(prompt)),width))];
        if (!expanded) return lines;
        const format = (status:string, label:string, name:string, time:string, heading=false) => {
          const fields = [fit(status,7),fit(label,task),fit(name,model)];
          if (age) fields.push(time.padStart(age));
          const text = fields.map((value,i)=>heading ? theme.bold(theme.fg('muted',value)) :
            i<2 ? value : theme.fg(i===2?'muted':'dim',value)).join(gap);
          return truncateToWidth(rail+text,width);
        };
        lines.push(format('Status','Task','Model','Time',true));
        if (tui.terminal.rows >= 20) lines.push(rail+theme.fg('borderMuted','━'.repeat(Math.max(0,width-1-2*indent.length))));
        for (const r of list.slice(page*n,(page+1)*n)) {
          const tone = r.state==='failed'?'error':r.state==='running'?'accent':r.state==='complete'?'success':r.state==='queued'?'dim':'warning';
          const label = r.state==='complete'?'Done':r.state[0].toUpperCase()+r.state.slice(1);
          lines.push(format(theme.fg(tone,label),r.task,r.model,elapsed(r)));
        }
        // Give the editor breathing room outside the box, not inside the typing area.
        if (tui.terminal.rows >= 22) lines.push('');
        return lines;
      },
    };
  },{placement:'aboveEditor'});

  // One request in flight. Coalesce bursts; no status polling, transcripts or disk access.
  let disposed = false, dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined, expiry: ReturnType<typeof setTimeout> | undefined;
  let cancelRequest: (()=>void) | undefined;
  function refresh() {
    if (disposed || timer) return;
    if (cancelRequest) { dirty = true; return; }
    timer = setTimeout(() => {
      timer = undefined;
      const requestId = randomUUID();
      const finish = () => { off(); clearTimeout(timeout); cancelRequest = undefined; if (dirty) {dirty=false; refresh();} };
      const off = pi.events.on(`subagents:rpc:v1:reply:${requestId}`, raw => {
        const msg = raw as {success:boolean; data?:{asyncSnapshot?:Snapshot}};
        finish();
        const snapshot = msg?.data?.asyncSnapshot;
        if (disposed || !msg?.success || snapshot?.version!==1 || !Array.isArray(snapshot.runs)) return;
        const runs = snapshot.runs.filter(r => active(r.state) || (r.endedAt??0)>Date.now()-30000);
        background = []; limited = !!(snapshot.omitted?.runs || snapshot.omitted?.children);
        if (!restored && runs.length && ctx.sessionManager) { restored=true; restoreNames(); }
        for (const run of runs) children(run,background,run.id ? titles.get(run.id) : undefined);
        clearTimeout(expiry);
        const until = Math.min(...runs.filter(r=>!active(r.state)&&r.endedAt).map(r=>r.endedAt! + 30000));
        if (Number.isFinite(until)) expiry = setTimeout(refresh, Math.max(1,until-Date.now()));
        redraw();
      });
      const timeout = setTimeout(finish,4000);
      cancelRequest = finish;
      pi.events.emit('subagents:rpc:v1:request',{version:1,requestId,method:'status',params:{}});
    }, 200);
  }
  const off = ['subagents:rpc:v1:ready','subagent:jobs-changed','subagent:async-started','subagent:child-status','subagent:async-complete','subagent:process-terminal'].map(name=>pi.events.on(name,refresh));
  refresh();
  return {
    input, remember,
    update(id:string, d:any, args?:any) {
      if (!d || d.mode==='management' || d.asyncId || !Array.isArray(d.results)) return;
      const prior = foreground.get(id);
      const items = new Map<number, Row>();
      d.results.forEach((r:any,i:number) => {
        const index = r.index ?? r.progress?.index ?? i;
        const p = r.progress ?? d.progress?.find((v:any)=>v.index===index) ?? {};
        const status = r.stopped?'stopped':r.interrupted||r.detached?'paused':p.status ?? (r.exitCode==null?'running':r.exitCode===0?'complete':'failed');
        const state = status==='pending'?'queued':status==='completed'?'complete':status;
        const start = p.startedAt ?? r.startedAt ?? prior?.get(index)?.start ?? (state==='running'?Date.now():undefined);
        const launch=args?.args?.tasks?.[index] ?? args?.tasks?.[index];
        items.set(index,{state,task:useful(r.label,taskLabel(launch),taskLabel(r),taskLabel(p),r.sessionName,p.sessionName,args?.label,r.agent) || 'Subagent',
          model:modelName(r.model || p.model), start, end:r.endedAt ?? (start&&r.durationMs!=null?start+r.durationMs:undefined)});
      });
      if (items.size) { foreground.set(id,items); redraw(); }
    },
    end(id:string) { if (foreground.delete(id)) redraw(); refresh(); },
    dispose() { disposed=true; clearTimeout(timer); clearTimeout(expiry); cancelRequest?.(); off.forEach(unsubscribe=>unsubscribe()); foreground.clear(); background=[]; },
  };
}
