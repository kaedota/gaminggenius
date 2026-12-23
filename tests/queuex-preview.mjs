// Synthetic names and match data. Used only on localhost with ?queuex=demo.
function example(status) {
  if (status === 'offline') throw Error('simulated outage');
  const names = ['Comet','Lime','Aster','墨鱼','Rocket','Cobalt','Panda','Nova','Tiger','Dash','Nori','Orbit','Kiwi','Rook','Jade','Miso'];
  const pair = (index, first = null, second = null) =>
    [{name:names[index],score:first},{name:names[index+1],score:second}];
  return {
    test:true,
    event:{name:'GG Weekly Night Battle', status, url:'https://queuex.co/', start:'2027-01-05T12:30:00Z',
      ...(status==='upcoming' ? {entries:0,capacity:16,registration:'open'} : {})},
    floor:status === 'upcoming' ? {
      stadiums:['Stadium A','Stadium B'].map(name => ({name,state:'open',sides:[]})), count:null, waiting:[]
    } : status === 'live' ? {
      stadiums:[
        {name:'1',state:'playing',sides:pair(0,3,2)},
        {name:'2',state:'called',sides:pair(2)},
        {name:'3',state:'playing',sides:pair(4,1,0)},
        {name:'4',state:'playing',sides:pair(6,2,2)},
        {name:'5',state:'called',sides:pair(8)},
        {name:'6',state:'open',sides:[]}
      ],
      count:3,
      waiting:[10,12,14].map((index,i) => ({position:i+1,sides:pair(index)}))
    } : null,
    table:status === 'upcoming' ? null : {
      final:status === 'completed',
      rows:[0,4,11,1,15,3,7,10,2,9,5,14,6,8,13,12].map((n,i)=>{
        const final = status === 'completed';
        const wins = final ? (i===0?4:i<5?3:i<11?2:i<15?1:0) : (i<2?3:i<8?2:i<14?1:0);
        return {rank:i+1, player:names[n], wins, losses:(final?4:3)-wins, ties:0, diff:[9,7,6,5,4,3,2,1,-1,-2,-3,-4,-5,-6,-7,-9][i]};
      })
    }
  };
}

export function showDemo(root, mountBoard) {
  const bar = document.createElement('div');
  bar.className = 'qx-preview';
  bar.dataset.noTranslate = '';
  const caption = document.createElement('strong');
  bar.append(caption);
  root.before(bar);
  let state = 'live';
  const refresh = mountBoard(root, async () => example(state));
  const views = [['live','Live','比赛中'],['upcoming','Upcoming','赛前'],['completed','Final','赛后'],['offline','Offline','断线']];
  for (const [id] of views) {
    const button = document.createElement('button');
    button.type = 'button';
    button.onclick = () => { state = id; sync(); void refresh(); };
    bar.append(button);
  }
  function sync() {
    const zh = document.documentElement.lang.startsWith('zh');
    caption.textContent = zh ? '预览 · 模拟数据' : 'DEMO · SAMPLE DATA';
    views.forEach(([id,en,cn],i) => {
      bar.children[i+1].textContent = zh ? cn : en;
      bar.children[i+1].setAttribute('aria-pressed',String(state === id));
    });
  }
  sync();
  window.addEventListener('gg-language-change',sync);
}
