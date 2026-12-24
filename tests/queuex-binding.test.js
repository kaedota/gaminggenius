import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the staff panel in isolation from the room's login and polling startup.
const source=readFileSync(new URL('../battle-room/app.mjs',import.meta.url),'utf8');
const panelCode=source.slice(source.indexOf('let playerBindingDraft='),source.indexOf('function candidateLabels('));
function el(tag,textContent,className){
  return {tag,textContent,className,dataset:{},children:[],
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    setAttribute(key,value){this[key]=value;},
    all(){return [this,...this.children.flatMap(child=>child.all())];}};
}
function render({qx=true,role='owner',authorized=true}={}){
  const root=el('div');
  const entries=['ply_Gold','ply_Silver'].map(id=>({id,displayName:'Comet',personKey:'same',locked:false}));
  const state={viewer:{staff:role!=='player',role},queuex:qx?{mode:'test'}:null,
    control:authorized?{playerBindings:{entries,candidates:[]}}:null};
  runInNewContext(panelCode+'\nrenderPlayerBindingControls(root);',{
    root,state,el,section:()=>el('section'),select:()=>el('select'),
    btn:(text,onclick)=>Object.assign(el('button',text),{onclick}),
    refreshIdentity:()=>role,document:{createTextNode:text=>el('#text',text)},
    clearTimeout(){},setTimeout(fn){fn();}
  });
  const search=root.all().find(node=>node.type==='search');
  return {
    root,search,filter(value){search.value=value;search.oninput();},
    labels:()=>root.all().filter(n=>n.className==='binding-entry').map(n=>n.children[0].children[1].textContent),
    allSlots:()=>root.all().filter(n=>n.textContent==='选此人的全部 Slot')
  };
}

test('QX binding distinguishes equal names by entry ID for staff only',()=>{
  for(const role of ['admin','owner']){
    const panel=render({role});
    assert.deepEqual(panel.labels(),['Comet · ply_Gold · 尚未绑定','Comet · ply_Silver · 尚未绑定']);
    assert.equal(panel.allSlots().length,0);
    panel.filter(' PLY_silver ');
    assert.deepEqual(panel.labels(),['Comet · ply_Silver · 尚未绑定']);
    assert.ok(panel.root.all().some(n=>n['aria-label']==='绑定 Slot Comet · ply_Silver'));
    panel.filter('comet');
    assert.equal(panel.labels().length,2);
  }
  for(const options of [{role:'player'},{role:'judge'},{authorized:false}])
    assert.equal(render(options).root.children.length,0);
});

test('native GG binding keeps name-only search and group selection',()=>{
  const panel=render({qx:false});
  assert.deepEqual(panel.labels(),['Comet · 尚未绑定','Comet · 尚未绑定']);
  panel.allSlots()[0].onclick();
  assert.equal(panel.root.all().filter(n=>n.checked).length,2);
  panel.filter('ply_Gold');
  assert.deepEqual(panel.labels(),[]);
});
