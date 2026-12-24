import test from 'node:test';
import assert from 'node:assert/strict';
import './pi-runtime.mjs';
const {default:skim, conversation, fold} = await import('../config/extensions/approved/skim.ts');
const {visibleWidth,matchesKey} = await import('@earendil-works/pi-tui');
const msg=(role,content)=>({type:'message',message:{role,content}});
const branch=[msg('user','first'),msg('toolResult','noise'),{type:'compaction'},msg('assistant',[{type:'toolCall'},{type:'thinking',thinking:'hidden'}]),msg('assistant',[{type:'text',text:'reply\n```js\nanswer()\n```\nafter'}])];
test('only conversational text, including pre-compaction turns',()=>{
  assert.deepEqual(conversation(branch).map(m=>m.text),['first','reply\n```js\nanswer()\n```\nafter']);
  assert.deepEqual(conversation([msg('user','\x1b[31m   ')]),[]);
});
test('folds matching fences, longer delimiters, multiple and unfinished blocks',()=>{
  assert.equal(fold('````ts\nx\n```\n````\nok\n~~~\ny'), '▸ ts · 2 lines\nok\n▸ code · 1 line');
  assert.equal(fold('inline `x`'), 'inline `x`');
});
function setup(entries=branch){
  let command, shortcut, view, closed=false;
  skim({registerCommand:(_,v)=>command=v,registerShortcut:(key,v)=>{assert.equal(key,'ctrl+shift+r');shortcut=v}});
  const ctx={mode:'tui',sessionManager:{getBranch:()=>entries},ui:{custom(fn){view=fn({terminal:{rows:14},requestRender(){}},{fg:(_,s)=>s,bold:s=>s},{matches:(k,id)=>id==='tui.select.'+k},()=>closed=true)}}};
  shortcut.handler(ctx);
  return {view,command,closed:()=>closed,screen:()=>view.render(72).join('\n')};
}
test('open latest, expand, navigate, resize and dismiss',()=>{
  const {view,closed,screen}=setup(); assert.match(screen(),/2 of 2/);assert.doesNotMatch(screen(),/answer\(\)|noise/);
  view.handleInput(' ');assert.match(screen(),/answer\(\)/);view.handleInput('up');assert.match(screen(),/1 of 2/);
  view.handleInput('down');assert.match(screen(),/2 of 2/);view.handleInput(' ');assert.doesNotMatch(screen(),/answer\(\)/);
  view.handleMouse({type:'wheel',wheelDelta:-1});assert.match(screen(),/1 of 2/);
  view.handleMouse({type:'wheel',wheelDelta:1});assert.match(screen(),/2 of 2/);
  view.handleInput('cancel');assert(closed());
});
test('long turns scroll, wide characters fit',()=>{
  const {screen,view}=setup([msg('user','界\n'.repeat(15)+'last line')]); assert.doesNotMatch(screen(),/last line/);
  view.handleMouse({type:'wheel',wheelDelta:30});assert.match(screen(),/last line/);
  for(const width of [8,25,60]) assert(view.render(width).every(l=>visibleWidth(l)<=width));
});
test('terminal Ctrl+arrow sequences parse as word keys',()=>{
  assert(matchesKey('\x1b[1;5D','ctrl+left'));assert(matchesKey('\x1b[1;5C','ctrl+right'));
});
