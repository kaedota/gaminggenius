// GG Ranking collectible. IDs and results come only from the active standings.
// Only the linked account can edit. Public views use explicitly published photos.
(() => {
  'use strict';
  const mascots=['Orange Cat','Kimmy','Lion','Wolf','Dragon','Shark'];
  const path=new URL('.',document.currentScript.src);
  const accessModule=()=>import('./card-access.mjs?v=public-photo-1');
  const artURL=new URL('art/avatars.png',path).href;
  const logoURL=new URL('logo.png',path).href;
  const now=()=>window.GGData||{};
  const season=()=>String(now().season||'Season 01').toUpperCase();
  const clean=(s,max=28)=>Array.from(String(s||'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')).slice(0,max).join('');
  // Never migrate v1. Anyone could have written those unsigned preferences.
  const key=(i,uid)=>'gg.card.v2.'+uid+'.'+id(players[i][1]);
  function initials(name){
    const words=name.trim().split(/\s+/u);
    const letters=Array.from(words[0]);
    if(/[一-龥]/u.test(letters[0]))return letters[0];
    const b=words.length>1?Array.from(words[words.length-1])[0]:letters[1];
    return (letters[0]+(b||'')).toUpperCase();
  }
  function defaults(i){
    const number=players[i][1];
    return {avatar:number===52?0:number===32?1:-1,clan:'',bey:'',photo:''};
  }
  function saved(i,uid){
    let p;try{p=JSON.parse(localStorage.getItem(key(i,uid)))}catch{}
    if(!p)return defaults(i);
    return {
      avatar:Number.isInteger(p.avatar)&&p.avatar>=-2&&p.avatar<6?p.avatar:-1,
      clan:clean(p.clan,18),bey:clean(p.bey),
      photo:typeof p.photo==='string'&&/^data:image\/jpeg;base64,/.test(p.photo)?p.photo:''
    };
  }
  function persist(i,uid,p,keepLocal){
    const k=key(i,uid);
    const local=keepLocal?p:{...p,photo:'',avatar:p.avatar===-2?defaults(i).avatar:p.avatar};
    const reset=!local.photo&&local.avatar===defaults(i).avatar&&!local.clan&&!local.bey;
    try{if(reset)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(local));return true}
    catch{return false}
  }
  function image(src){
    if(now().loadCardImage)return now().loadCardImage(src);
    return new Promise(resolve=>{
      const im=new Image();
      im.onload=()=>resolve(im);
      im.onerror=()=>resolve(null);
      im.src=src;
    });
  }
  let sheet,logo,font;
  const loadSheet=()=>sheet||(sheet=image(artURL));
  async function portrait(p){
    if(p.avatar===-2&&p.photo)return image(p.photo);
    if(p.avatar>=0)return loadSheet();
    return null;
  }
  // Crop and re-encode before upload. Leave out metadata and the source file.
  function cover(ctx,im,rect,tile=-2){
    let x=0,y=0,w=im.naturalWidth,h=im.naturalHeight;
    if(tile>=0){w/=3;h/=2;x=(tile%3)*w;y=Math.floor(tile/3)*h}
    const side=Math.min(w,h)*(tile>=0 ? .965 : 1);
    ctx.drawImage(im,x+(w-side)/2,y+(h-side)/2,side,side,...rect);
  }
  function encodePhoto(im,size=512,max=112000){
    if(!im?.naturalWidth||!im.naturalHeight)throw Error('Invalid image');
    const c=document.createElement('canvas');
    c.width=c.height=size;
    cover(c.getContext('2d'),im,[0,0,size,size]);
    for(const q of [.86,.76,.64,.5,.4]){
      const jpeg=c.toDataURL('image/jpeg',q);
      if(jpeg.startsWith('data:image/jpeg;base64,')&&jpeg.length<max)return jpeg;
    }
    throw Error('Image too large');
  }
  const palette=rank=>rank===1?['#ffca59','#fff8cc','#653709','#bf790a']:
    rank===2?['#d4e3fd','#ffffff','#384768','#8197bd']:
    rank===3?['#ffa36a','#ffe2c1','#672813','#ae552e']:
    rank<=8?['#eabd62','#fff3b6','#513414','#ac7e30']:
    ['#ff204b','#ffc2c9','#620c26','#bd0d35'];
  function asOf(){
    const s=now().asOf||'2026-12-21';
    const d=new Date(s);
    if(!Number.isFinite(+d))return clean(s,25).toUpperCase();
    return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kuala_Lumpur'}).toUpperCase();
  }
  async function draw(i,p){
    const [name,n,events,pts,,,rank]=players[i];
    const [,art,mark]=await Promise.all([
      /[一-龥]/u.test(name)?document.fonts?.load('700 90px GGNames',name).catch(()=>[]):null,
      portrait(p),logo||(logo=image(logoURL)),
      font||(font=document.fonts?.load('700 90px Barlow').catch(()=>[]))
    ]);
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1350;
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',name+' · '+id(n)+' · Rank '+rank+', '+pts+' points, '+events+' events');
    const g=canvas.getContext('2d');
    g.imageSmoothingQuality='high';
    const [a,light,deep,shade]=palette(rank);
    const black='#090a10',white='#f9f9fa',fog='#c4c8d5';
    function grad(x,y,xx,yy,...colors){
      const v=g.createLinearGradient(x,y,xx,yy);
      colors.forEach((c,j)=>v.addColorStop(j/(colors.length-1),c));
      return v;
    }
    const metal=grad(0,0,970,380,shade,a,light,a,shade,light,a);
    const foil=grad(100,650,944,800,shade,a,light,a,shade);
    function box(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
    function poly(c,...v){
      g.beginPath();g.moveTo(v[0],v[1]);for(let k=2;k<v.length;k+=2)g.lineTo(v[k],v[k+1]);g.closePath();
      if(c){g.fillStyle=c;g.fill()}
    }
    function type(t,x,y,size,color=white,width=900,align='center',label=false,slant=false){
      g.save();g.translate(x,y);if(slant)g.transform(1,0,-.095,1,0,0);
      g.font='700 '+size+'px '+(label?'Barlow, GGNames, Arial, sans-serif':'Barlow, GGNames, Impact, sans-serif');
      g.textAlign=align;g.textBaseline='middle';g.fillStyle=color;
      g.fillText(t,0,0,width);g.restore();
    }
    // Full-bleed foil stock with recessed surfaces.
    box(0,0,1080,1350,metal);
    box(12,12,1056,1326,black);
    box(25,25,1030,1300,grad(0,0,0,1350,'#252732','#0c0d14',black,'#1b1d26',black));
    g.save();g.beginPath();g.rect(25,25,1030,1300);g.clip();
    const bg=g.createRadialGradient(540,401,60,540,401,637);
    bg.addColorStop(0,shade);bg.addColorStop(.55,deep);bg.addColorStop(1,black);
    box(25,25,1030,738,bg);
    g.save();g.globalAlpha=.68;
    for(let j=-14;j<30;j++){
      const x=j*80;
      poly(j%6===0?shade:'#090b174d',x,20,x+30,20,x-520,800,x-585,800);
    }
    g.restore();
    for(let j=0;j<2;j++){
      g.save();if(j){g.translate(1080,0);g.scale(-1,1)}
      // Speed streaks radiate away from the central player emblem.
      poly(a,0,178,305,318,0,201);
      poly(light,0,222,233,326,0,232);
      poly(shade,0,600,377,467,0,704);
      poly(a,0,613,246,529,0,627);
      for(let y=250;y<670;y+=19)for(let x=32;x<256;x+=19){
        const r=(262-x)*.016;
        g.fillStyle='#fff4';g.beginPath();g.arc(x+(y%2)*6,y,r,0,Math.PI*2);g.fill()
      }
      poly('#10121d',0,548,288,681,330,832,0,773);
      poly(metal,0,546,285,676,298,695,0,565);
      poly(shade,0,577,296,711,299,716,0,587);
      poly('#10111b',0,855,207,855,385,671,0,667);
      g.restore();
    }
    box(25,737,1030,165,grad(0,737,0,900,'#11121b','#12131a00'));
    // Distinct header with the original venue mark and a season tab.
    box(25,25,1030,123,'#0c0c12');
    box(25,147,1030,4,metal);
    if(mark)g.drawImage(mark,55,40,119,92);
    box(201,53,3,68,'#ffffff40');
    type('PLAYER ID',230,83,67,white,410,'left');
    poly(metal,728,25,1055,25,1055,145,671,145);
    poly(shade,701,25,714,25,657,145,644,145);
    type(season(),870,85,52,black,272,'center',false,true);
    // Precision octagonal aperture with a dark gasket.
    function lens(r,fill){
      const x=540,y=444,k=.66*r;
      poly(fill,x-k,y-r,x+k,y-r,x+r,y-k,x+r,y+k,x+k,y+r,x-k,y+r,x-r,y+k,x-r,y-k);
    }
    lens(272,metal);lens(263,black);lens(252,shade);lens(249,black);
    g.save();lens(244);g.clip();
    if(art)cover(g,art,[296,200,488,488],p.avatar);
    else {
      box(270,180,540,530,grad(290,150,740,695,shade,deep,'#10101c','#0a0b12',deep));
      // A stamped spinner with a two-letter team monogram.
      g.save();g.translate(540,442);g.rotate((n%19)/10);
      for(let j=0;j<8;j++){
        g.rotate(Math.PI/4);
        poly('#ffffff16',-25,-236,98,-205,121,-162,26,-180,-88,-110);
        poly('#ffffff32',-25,-236,98,-205,68,-204,-53,-222);
      }
      g.restore();
      g.save();g.shadowBlur=16;g.shadowColor='#000';g.shadowOffsetY=14;
      type(initials(name),537,427,/[一-龥]/u.test(name)?232:307,white,350,'center',false,true);
      g.restore();
    }
    g.restore();
    // Small geometric rank marks.
    for(let col of [155,925]){
      const count=rank===1?3:rank<=8?2:1;
      for(let j=0;j<count;j++){
        const y=430+56*(j-(count-1)/2);
        poly(j===0?light:a,col-48,y-26,col,y-1,col+48,y-26,col+48,y+4,col,y+29,col-48,y+4)
      }
    }
    const title=String(now().title?.(i)||(rank===1?'Season leader':rank<=8?'Top 8':'GG Blader')).toUpperCase();
    poly(black,166,657,963,657,906,763,108,763);
    poly(foil,178,667,943,667,896,753,130,753);
    type(title,540,708,54,black,698,'center',false,true);
    const custom=[p.clan&&'CLAN  '+p.clan,p.bey&&'BEY  '+p.bey].filter(Boolean).join('     /     ').toUpperCase();
    type(name.toUpperCase(),540,custom?826:842,/[一-龥]/u.test(name)?98:125,white,920,'center',false,true);
    type(id(n),540,custom?910:949,53,rank<=8?a:'#ff5b74',600);
    if(custom)type(custom,540,968,34,fog,905,'center',true);
    // Public standings and dated footer stay independent from optional local fields.
    box(59,1009,962,3,metal);
    box(59,1012,962,190,'#090b11be');
    for(const x of [380,700])box(x,1040,2,132,'#454753');
    for(const [x,value,label] of [[220,'#'+rank,'RANK'],[540,pts,'POINTS'],[860,events,'EVENTS']]){
      type(String(value),x,1083,105,white,270,'center',false,true);
      type(label,x,1164,34,fog,270,'center',true);
    }
    box(59,1202,962,2,'#414453');
    type('GAMINGGENIUS.MY',64,1262,36,white,352,'left');
    for(let j=0;j<5;j++)poly(j<3?a:shade,463+j*28,1247,481+j*28,1247,462+j*28,1280,444+j*28,1280);
    type(asOf(),1014,1262,36,fog,367,'right');
    g.restore();
    return canvas;
  }
  const png=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('PNG unavailable')),'image/png'));
  const filename=i=>'GG-'+season().replace(/[^0-9a-z]+/gi,'')+'-'+id(players[i][1])+'.png';
  // Offline batch exports stay deterministic. Live samples use only the public API.
  const render=i=>draw(i,defaults(i));
  const publicSettings=(i,photo)=>photo?{...defaults(i),avatar:-2,photo}:defaults(i);
  async function renderPublic(i){
    let photo;
    try{photo=await (await accessModule()).publicPhoto(id(players[i][1]))}catch{}
    return draw(i,publicSettings(i,photo));
  }
  async function thumbnails(ids){return (await accessModule()).thumbnails(ids)}
  async function blob(i){return png(await render(i))}
  function download(b,i){
    const link=document.createElement('a');link.href=URL.createObjectURL(b);link.download=filename(i);document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
  }
  let unmount=()=>{};
  async function mount(host,i){
    unmount();
    const playerId=id(players[i][1]);
    const wrap=document.createElement('div');
    wrap.className='ggCard';
    wrap.innerHTML=`
      <div class="gcFace"><span>Preparing player card…</span></div>
      <div class="gcActions">
        <button type="button" data-save disabled>Save PNG</button>
        <button type="button" data-share disabled>Share</button>
        <button type="button" data-edit hidden disabled>Customize</button>
      </div>
      <div class="gcAccess" role="status">Checking player link…</div>
      <fieldset class="gcEditor" hidden disabled>
        <div class="gcLabel">Choose an avatar</div>
        <div class="gcAvatars">
          <button type="button" data-avatar="-1" title="Initials" aria-label="Use initials"></button>
          ${mascots.map((name,j)=>'<button type="button" data-avatar="'+j+'" aria-label="Use '+name+'" title="'+name+'"></button>').join('')}
        </div>
        <div class="gcPhoto"><img alt="Player photo preview" width="62" height="62" hidden><button type="button" data-upload>Choose a photo</button></div>
        <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
        <p data-photo-note role="status"></p>
        <button type="button" data-publish hidden>Make this photo public</button>
        <button type="button" data-remove hidden>Remove photo</button>
        <label>Clan <input type="text" maxlength="18" placeholder="Optional clan name" autocomplete="off"></label>
        <label>Signature Bey <input type="text" maxlength="28" placeholder="Optional Bey name" autocomplete="off"></label>
        <p>Clan, Bey and preset avatars stay on this device.</p>
        <button type="button" data-reset>Restore default preview</button>
        <p class="gcVisibility"><strong>New photos are public.</strong> When you save a new photo, anyone can see, download or share it with your Player ID. Only upload a photo you have permission to publish.</p>
        <div class="gcActions"><button type="button" data-commit>Save changes</button><button type="button" data-cancel>Cancel</button></div>
      </fieldset>
      <div class="gcNotice" role="status"></div>`;
    host.replaceChildren(wrap);
    const at=s=>wrap.querySelector(s);
    const [clan,bey]=wrap.querySelectorAll('input[type=text]');
    const upload=at('input[type=file]'),editor=at('.gcEditor'),edit=at('[data-edit]'),save=at('[data-save]'),share=at('[data-share]'),status=at('.gcNotice'),face=at('.gcFace');
    const access=at('.gcAccess'),actions=at('.gcActions');
    const preview=at('.gcPhoto img'),photoNote=at('[data-photo-note]'),commit=at('[data-commit]');
    let remote=null,decoding=false,publishPhoto=false,loaded=false;
    let owner=null,observer,disposed=false,busy=false,editing=false;
    let original=defaults(i),p={...original},version=0,fileVersion=0,cached=null,delay;
    const live=()=>!disposed&&wrap.isConnected;
    const canEdit=()=>live()&&!!owner&&editing&&!busy;
    const shareFiles=typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&typeof File==='function';
    const paintSettings=()=>{
      clan.value=p.clan;bey.value=p.bey;
      wrap.querySelectorAll('[data-avatar]').forEach(el=>el.setAttribute('aria-pressed',String(+el.dataset.avatar===p.avatar)));
      at('[data-upload]').textContent=p.avatar===-2?'Replace photo':'Choose a photo';
      const hasPhoto=!!p.photo&&p.avatar===-2;
      at('[data-publish]').hidden=!hasPhoto||remote?.isPublic||publishPhoto;
      preview.hidden=at('[data-remove]').hidden=!hasPhoto;
      if(hasPhoto)preview.src=p.photo;else preview.removeAttribute('src');
      photoNote.textContent=hasPhoto
        ? (publishPhoto?'Tap Save changes to publish this photo for everyone.':
           remote?.isPublic?'This photo is public.':'This older photo is private. Choose Make this photo public to publish it.')
        : (remote?.photo?'Save changes will remove your photo from your Player ID.':'JPG, PNG or WebP up to 8 MB.');
    };
    paintSettings();at('[data-avatar="-1"]').textContent=initials(players[i][0]);
    const paint=async()=>{
      const v=++version;
      cached=null;save.disabled=share.disabled=true;
      try{
        const canvas=await draw(i,{...p});
        if(v!==version||!live())return;
        face.replaceChildren(canvas);
        if(editing)return;
        const b=await png(canvas);
        if(v!==version||!live())return;
        cached=b;save.disabled=false;
        share.disabled=false;
        if(!shareFiles)share.textContent='Copy PNG';
        if(!shareFiles&&!(navigator.clipboard?.write&&typeof ClipboardItem==='function'))share.hidden=true;
      }catch{
        if(v===version)status.textContent='Could not export this card. Open the hosted page and try again.';
      }
    };
    function update(){
      status.textContent='';
      ++version;save.disabled=share.disabled=true;
      clearTimeout(delay);delay=setTimeout(paint,100);
    }
    function controls(){
      actions.hidden=editing;
      editor.hidden=!editing||!owner;
      editor.disabled=editor.hidden||busy;
      edit.hidden=!owner;
      edit.disabled=!owner||busy;
      commit.disabled=busy||decoding;
    }
    function closeEditor(){
      ++fileVersion;clearTimeout(delay);
      upload.value='';editing=false;busy=false;decoding=false;publishPhoto=false;
      p={...original};paintSettings();controls();
    }
    function accessChanged(state){
      if(!live())return;
      const uid=state.kind==='owner'?state.uid:null;
      if(!loaded||uid!==owner||(!uid&&original.photo!==(state.publicPhoto||''))){
        loaded=true;
        owner=uid;
        remote=owner?state.privateCard:null;
        original=owner?saved(i,owner):publicSettings(i,state.publicPhoto);
        if(remote?.photo)original={...original,avatar:-2,photo:remote.photo};
        else if(remote?.version&&original.avatar===-2)original={...original,avatar:defaults(i).avatar,photo:''};
        closeEditor();status.textContent='';face.replaceChildren();
        if(owner&&original.photo&&!remote?.isPublic)
          status.textContent='Your previous photo is private. To share it, open Customize and choose Make this photo public.';
        void paint();
      }
      access.replaceChildren();
      if(owner)return;
      if(state.kind==='checking'){access.textContent='Checking player link…';return}
      if(state.kind==='unavailable'){
        const retry=document.createElement('button');
        retry.type='button';retry.textContent='Retry';
        retry.onclick=()=>{access.textContent='Checking player link…';void checkLink()};
        access.append('Could not verify the player link or load the photo. ',retry);return;
      }
      const link=document.createElement('a');
      const guest=state.kind==='guest';
      link.href=guest?'/member-test/index.html?mode=login#claim-profile':'/member-test/index.html#claim-profile';
      link.textContent=guest?'Sign in to GG':'View profile links';
      access.append(link,guest?' and link '+playerId+' to customize this card.':' · Only the account linked to '+playerId+' can customize this card.');
    }
    async function checkLink(){
      try{
        if(observer)return await observer.refresh();
        const {observeBinding}=await accessModule();
        if(live()&&!observer)observer=observeBinding(playerId,accessChanged);
      }catch{accessChanged({kind:'unavailable'})}
    }
    unmount=()=>{
      disposed=true;++version;++fileVersion;clearTimeout(delay);
      observer?.dispose();owner=null;remote=null;cached=null;original=p=defaults(i);
      preview.removeAttribute('src');
      wrap.remove();unmount=()=>{};
    };
    async function withLink(action){
      if(!live()||busy||!owner)return;
      const uid=owner;
      busy=true;controls();status.textContent='Checking player link…';
      const verified=await observer.refresh();
      if(!live()||owner!==uid)return;
      busy=false;controls();status.textContent='';
      if(verified!==uid){status.textContent='Player link changed. Please try again.';return}
      action();
    }
    edit.onclick=()=>withLink(()=>{
        editing=true;controls();
        loadSheet().then(im=>{
          if(!im||!canEdit())return;
          for(const b of wrap.querySelectorAll('[data-avatar]')){
            const n=+b.dataset.avatar;
            if(n===-1)continue;
            b.style.backgroundImage='url("'+artURL+'")';
            b.style.backgroundPosition=(n%3)*50+'% '+Math.floor(n/3)*100+'%';
          }
        });
        editor.scrollIntoView({block:'nearest'});
        at('[data-avatar="-1"]').focus({preventScroll:true});
    });
    function finish(){
      closeEditor();void paint();
      face.scrollIntoView({block:'nearest'});edit.focus({preventScroll:true});
    }
    commit.onclick=()=>{
      if(!canEdit()||decoding)return;
      void withLink(async()=>{
        const uid=owner,epoch=fileVersion;
        const active=()=>live()&&owner===uid&&epoch===fileVersion&&editing;
        const next={...p};
        const changed=publishPhoto||(!next.photo&&!!remote.photo);
        busy=true;controls();
        try{
          if(changed){
            status.textContent=next.photo?'Publishing photo…':'Removing photo…';
            const im=next.photo?await image(next.photo):null;
            const thumbnail=next.photo?encodePhoto(im,80,10800):null;
            if(next.photo&&next.photo.length>=112000)next.photo=encodePhoto(im);
            if(!active())return;
            const result=await observer.savePhoto(uid,next.photo||null,remote.version,thumbnail);
            if(!active())return;
            remote=result;
            document.dispatchEvent(new CustomEvent('gg-photo-changed',{detail:{playerId}}));
          }
          original=next;
          const localOk=persist(i,uid,original,!!next.photo&&!remote.photo);
          status.textContent=changed?(next.photo?'Photo published. Everyone can now see it on your Player ID.':'Photo removed from your GG account.'):'Changes saved on this device.';
          if(!localOk)status.textContent=(changed?status.textContent+' ':'')+'Could not save device preferences.';
          finish();
        }catch(error){
          if(!active())return;
          busy=false;controls();
          status.textContent=/CONFLICT/.test(error?.message)
            ? 'This photo changed on another device. Reopen your card to load the latest version.'
            : 'Photo sync could not be confirmed. Check your connection and try again.';
          if(/NOT_YOUR_PLAYER|AUTH_REQUIRED/.test(error?.message))void observer.refresh();
        }
      });
    };
    at('[data-cancel]').onclick=()=>{if(canEdit()){status.textContent='';finish()}};
    function chooseAvatar(avatar){
      if(!canEdit())return;
      fileVersion++;decoding=false;publishPhoto=false;p.avatar=avatar;p.photo='';controls();paintSettings();update();
    }
    wrap.querySelectorAll('[data-avatar]').forEach(b=>b.onclick=()=>chooseAvatar(+b.dataset.avatar));
    at('[data-remove]').onclick=()=>chooseAvatar(defaults(i).avatar);
    at('[data-publish]').onclick=()=>{
      if(canEdit()&&!decoding&&p.photo){publishPhoto=true;paintSettings();commit.focus()}
    };
    at('[data-reset]').onclick=()=>{if(canEdit()){p=defaults(i);chooseAvatar(p.avatar)}};
    clan.oninput=()=>{if(canEdit()){p.clan=clean(clan.value,18);update()}};
    bey.oninput=()=>{if(canEdit()){p.bey=clean(bey.value);update()}};
    at('[data-upload]').onclick=()=>{if(canEdit())upload.click()};
    upload.onchange=async()=>{
      const f=upload.files?.[0];upload.value='';
      if(!canEdit()||!f)return;
      const v=++fileVersion;
      decoding=true;controls();status.textContent='';
      let url;
      try{
        if(!/^image\/(?:jpeg|png|webp)$/.test(f.type)||f.size>8*1024*1024){photoNote.textContent='Photo unchanged. Choose a JPG, PNG or WebP up to 8 MB.';return}
        photoNote.textContent='Preparing photo…';
        url=URL.createObjectURL(f);
        const im=await image(url);if(v!==fileVersion||!canEdit())return;
        p.photo=encodePhoto(im);p.avatar=-2;publishPhoto=true;paintSettings();update();
      }catch{if(v===fileVersion&&canEdit())photoNote.textContent='Photo unchanged. Choose a different photo.'}
      finally{
        if(url)URL.revokeObjectURL(url);
        if(v===fileVersion&&live()){decoding=false;controls()}
      }
    };
    save.onclick=()=>{if(live()&&!editing&&cached)download(cached,i)};
    share.onclick=async()=>{
      if(!live()||editing||!cached)return;
      try{
        if(shareFiles){
          const files=[new File([cached],filename(i),{type:'image/png'})];
          if(navigator.canShare({files})){await navigator.share({title:'GG Player ID',files});return}
        }
        await navigator.clipboard.write([new ClipboardItem({'image/png':cached})]);status.textContent='Card copied. Paste it into your chat.';
      }catch(error){if(error.name!=='AbortError')status.textContent='Sharing is unavailable in this browser. Save the PNG and share it from your device.'}
    };
    void checkLink();
  }
  window.GGCard={mount,render,renderPublic,thumbnails,blob,filename,unmount:()=>unmount()};
})();
