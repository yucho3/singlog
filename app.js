'use strict';
const VERSION='0.3.1', STORES=['artists','albums','songs','sessions','performances','settings'];
let db, data={}, page='home', libMode='songs', query='', rankMode='best', rankSystem='', rankQuery='', detailId=null, modalSave=null, toastTimer, busy=false;
const $=id=>document.getElementById(id), app=$('app');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).trim();
const uid=()=>crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const now=()=>new Date().toISOString(), localDate=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}, date=v=>v?new Date(v).toLocaleString('ja-JP',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
const validScore=v=>v===null||(Number.isFinite(v)&&v>=0&&v<=100&&Math.round(v*1000)/1000===v);
const fmt=v=>v==null?'—':(Math.round((Number(v)+Number.EPSILON*Math.abs(v))*1000)/1000).toFixed(3), points=v=>v==null?'採点なし':fmt(v), avg=a=>a.length?a.reduce((s,p)=>s+Math.round(p.score*1000),0)/(1000*a.length):null;
const get=(store,id)=>data[store]?.find(x=>x.id===id), scored=a=>a.filter(p=>typeof p.score==='number'&&Number.isFinite(p.score)), order=a=>[...a].sort((a,b)=>b.at.localeCompare(a.at)), best=a=>[...scored(a)].sort((a,b)=>b.score-a.score||a.at.localeCompare(b.at))[0];
const songName=id=>get('songs',id)?.name||'不明な曲', artistName=s=>get('artists',s?.artistId)?.name||'不明な歌手', albumName=s=>get('albums',s?.albumId)?.name||'', performances=id=>data.performances.filter(p=>p.songId===id), active=()=>data.sessions.find(s=>!s.end), sessionRecords=id=>data.performances.filter(p=>p.sessionId===id), songText=s=>[s?.name,s?.reading,artistName(s),albumName(s)].join(' '), matches=(v,q)=>norm(q).split(/\s+/).every(t=>norm(v).includes(t));
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('singlog',1);r.onupgradeneeded=()=>{const d=r.result;for(const n of STORES){const s=d.createObjectStore(n,{keyPath:'id'});if(n==='performances'){s.createIndex('songId','songId');s.createIndex('sessionId','sessionId');s.createIndex('at','at');s.createIndex('score','score')}if(n==='songs')s.createIndex('artistId','artistId');if(n==='albums')s.createIndex('artistId','artistId')}};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('別のタブを閉じて再試行してください'))})}
function readAll(){return new Promise((resolve,reject)=>{const t=db.transaction(STORES,'readonly'), out={};for(const n of STORES){const r=t.objectStore(n).getAll();r.onsuccess=()=>out[n]=r.result}t.oncomplete=()=>{data=out;resolve()};t.onerror=e=>reject(e.target.error||t.error||new Error('読み込みに失敗しました'))})}
function mutate(ops){return new Promise((resolve,reject)=>{const t=db.transaction([...new Set(ops.map(o=>o[0]))],'readwrite');try{for(const [n,action,v] of ops){const s=t.objectStore(n);if(action==='clear')s.clear();else if(action==='delete')s.delete(v);else s.put(v)}}catch(e){t.abort();reject(e);return}t.oncomplete=resolve;t.onabort=()=>reject(t.error||new Error('保存が中断されました'));t.onerror=e=>reject(e.target.error||t.error||new Error('保存に失敗しました'))})}
async function commit(ops){await mutate(ops);await readAll();render()}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function go(p,id=null){page=p;detailId=id;render();window.scrollTo(0,0)}
const button=(label,action,id='',cls='secondary')=>`<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
const opt=(v,label,selected)=>`<option value="${esc(v)}"${v===selected?' selected':''}>${esc(label)}</option>`;
const field=(label,name,val='',type='text',extra='')=>`<label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(val)}" ${extra}>`;
const area=(label,name,val='')=>`<label for="f-${name}">${label}</label><textarea id="f-${name}" name="${name}">${esc(val)}</textarea>`;
const select=(label,name,opts)=>`<label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${opts}</select>`;
const empty=t=>`<div class="empty">${esc(t)}</div>`;
const stat=(label,v)=>`<div class="stat"><small>${label}</small><b>${esc(v)}</b></div>`;
const heading=(title,more='')=>`<div class="sectionhead"><h2>${title}</h2>${more}</div>`;
const tabs=(items,sel,act)=>`<div class="tabs">${items.map(([v,l])=>button(esc(l),act,v,'chip'+(v===sel?' active':''))).join('')}</div>`;
function songRow(s,p=null,rank=null,sub=''){return `<div class="entry">${rank===null?'<span class="cover">♫</span>':`<span class="rank">${rank}</span>`}<div class="grow"><button class="link truncate" data-action="song-detail" data-id="${esc(s.id)}">${esc(s.name)}</button><div class="muted truncate">${esc([artistName(s),albumName(s)].filter(Boolean).join(' / '))}${sub?' · '+esc(sub):''}</div></div><span class="score">${p?points(p.score):fmt(best(performances(s.id))?.score)}</span></div>`}
function perfRow(p){const s=get('songs',p.songId);return `<div class="entry"><span class="cover">♫</span><div class="grow"><button class="link truncate" data-action="song-detail" data-id="${esc(p.songId)}">${esc(s?.name||'不明')}</button><div class="muted">${esc(date(p.at))} · ${esc(p.system||'機種未指定')}</div></div><span class="score">${points(p.score)}</span>${button('編集','edit-performance',p.id,'secondary mini')}</div>`}
function sessionRow(s){const a=sessionRecords(s.id);return `<div class="entry"><div class="grow"><button class="link" data-action="session-detail" data-id="${esc(s.id)}">${esc(s.name)}</button><div class="muted">${esc(date(s.start))} · ${esc(s.venue||'店舗未設定')} · ${a.length}曲</div></div><span class="badge">${s.end?'完了':'進行中'}</span></div>`}
function render(){document.body.classList.toggle('light',get('settings','theme')?.value==='light');const nav=[['home','⌂','ホーム'],['library','♫','楽曲'],['session','◉','歌唱'],['rank','♜','順位'],['analysis','▥','分析']];$('nav').innerHTML=nav.map(([id,icon,label])=>`<button data-action="nav" data-id="${id}" class="${page===id||page==='song'&&id==='library'||page==='sessionDetail'&&id==='session'?'active':''}"><span>${icon}</span>${label}</button>`).join('');const views={home,library,session:sessionPage,rank,analysis,song:songDetail,sessionDetail,settings};app.innerHTML=(views[page]||home)();if(page==='library'){
  renderLibraryResults();
  if(libMode==='songs')$('search').onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault();
      document.querySelector('[data-action=web-song]').click();
    }
  };
}if(page==='rank')renderRankResults();}
function home(){const a=scored(data.performances),b=best(a),s=active();return `<div class="panel hero"><div class="eyebrow">PERSONAL BEST</div><div class="big">${fmt(b?.score)}</div><div>${b?esc(songName(b.songId)):'最初の記録を追加しよう'}</div><small>${b?esc(artistName(get('songs',b.songId))):'記録は端末に保存されます'}</small></div><div class="stats">${stat('楽曲',data.songs.length)}${stat('平均点',fmt(avg(a)))}${stat('歌唱回数',data.performances.length)}</div>${s?`<div class="panel"><div class="row"><h2>進行中のセッション</h2><span class="badge">歌唱中</span></div><p>${esc(s.name)} · ${sessionRecords(s.id).length}曲</p>${button('セッションを開く','session-detail',s.id,'primary full')}</div>`:button('＋ セッションを開始','new-session','','secondary full')}${button('＋ 得点・歌唱を記録','new-performance','','primary full')}${heading('最近の記録',button('ランキング','nav','rank','link'))}${order(data.performances).slice(0,5).map(perfRow).join('')||empty('まだ歌唱記録がありません。')}${heading('最近のセッション')}${[...data.sessions].sort((a,b)=>b.start.localeCompare(a.start)).slice(0,3).map(sessionRow).join('')||empty('セッションはまだありません。')}`}
function library(){return `<h1>ライブラリ</h1>${tabs([['songs','楽曲'],['artists','歌手'],['albums','アルバム']],libMode,'lib-mode')}<label for="search">${libMode==='songs'?'入力で登録曲を絞り込み、検索キーでAppleを検索':'検索'}</label><input id="search" type="search" enterkeyhint="search" placeholder="曲名・歌手・アルバム・読み仮名" value="${esc(query)}">${button('＋ '+({songs:'楽曲',artists:'歌手',albums:'アルバム'}[libMode])+'を追加','add-'+libMode,'','primary full')}${libMode==='songs'?button('ネット検索（Apple）','web-song','','secondary full'):''}<div id="libraryResults"></div>`}
function renderLibraryResults(){const root=$('libraryResults');if(!root)return;let rows=[];if(libMode==='songs'){rows=data.songs.filter(s=>matches(songText(s),query)).sort((a,b)=>a.name.localeCompare(b.name,'ja')).map(s=>songRow(s,null,null,`${performances(s.id).length}回`))}else if(libMode==='artists'){rows=data.artists.filter(a=>matches(a.name+' '+(a.reading||''),query)).sort((a,b)=>a.name.localeCompare(b.name,'ja')).map(a=>`<div class="entry"><div class="grow"><button class="link" data-action="filter-artist" data-id="${esc(a.id)}">${esc(a.name)}</button><div class="muted">${data.songs.filter(s=>s.artistId===a.id).length}曲</div></div>${button('編集','edit-artists',a.id,'secondary mini')}</div>`)}else{rows=data.albums.filter(a=>matches(a.name+' '+(get('artists',a.artistId)?.name||''),query)).sort((a,b)=>a.name.localeCompare(b.name,'ja')).map(a=>`<div class="entry"><span class="cover">◉</span><div class="grow"><button class="link" data-action="filter-album" data-id="${esc(a.id)}">${esc(a.name)}</button><div class="muted">${esc(get('artists',a.artistId)?.name)} · ${data.songs.filter(s=>s.albumId===a.id).length}曲</div></div>${button('編集','edit-albums',a.id,'secondary mini')}</div>`)}root.innerHTML=`<p class="muted">${rows.length}件</p>`+rows.join('')+(rows.length?'':empty(libMode==='songs'&&query.trim()?'登録曲に見つかりません。ネット検索で新しい曲を探せます。':'該当するデータがありません。'))}
function rank(){return `<h1>ランキング</h1>${tabs([['best','最高点'],['all','全記録'],['mean','平均点'],['count','歌唱回数']],rankMode,'rank-mode')}<label for="rankSearch">曲名・歌手・アルバム</label><input type="search" id="rankSearch" value="${esc(rankQuery)}" placeholder="ランキング内検索"><label for="rankSystem">メーカー・機種</label><select id="rankSystem">${opt('','すべて（機種混合）',rankSystem)}${[...new Set(data.performances.map(p=>p.system).filter(Boolean))].sort().map(s=>opt(s,s,rankSystem)).join('')}${opt('__none','未指定',rankSystem)}</select><div id="rankResults"></div>`}
function renderRankResults(){const a=data.performances.filter(p=>!rankSystem||(rankSystem==='__none'?!p.system:p.system===rankSystem)).filter(p=>matches(songText(get('songs',p.songId)),rankQuery));let r=[];if(rankMode==='all'){r=scored(a).sort((x,y)=>y.score-x.score||x.at.localeCompare(y.at)).map(p=>({s:get('songs',p.songId),p,v:p.score,sub:date(p.at)}))}else{const grouped=new Map();for(const p of a){if(!grouped.has(p.songId))grouped.set(p.songId,[]);grouped.get(p.songId).push(p)}for(const [id,ps] of grouped){const b=best(ps),v=rankMode==='count'?ps.length:rankMode==='mean'?avg(scored(ps)):b?.score;if(v!=null)r.push({s:get('songs',id),p:{score:v},v,sub:`${ps.length}回`})}r.sort((x,y)=>y.v-x.v||x.s.name.localeCompare(y.s.name,'ja'))}let last, place=0;$('rankResults').innerHTML=`<p class="muted">${r.length}件${rankMode==='mean'?' · 採点ありのみ平均':''}</p>`+r.map((x,i)=>{if(x.v!==last)place=i+1;last=x.v;if(rankMode==='count')return `<div class="entry"><span class="rank">${place}</span><div class="grow"><button class="link" data-action="song-detail" data-id="${esc(x.s.id)}">${esc(x.s.name)}</button><div class="muted">${esc(artistName(x.s))}</div></div><span class="score">${x.v}回</span></div>`;return songRow(x.s,x.p,place,x.sub)}).join('')+(r.length?'':empty('該当する記録がありません。'))}
function sessionPage(){const s=active();return `<h1>セッション</h1>${s?`<div class="panel hero"><span class="badge">歌唱中</span><h2>${esc(s.name)}</h2><p>${esc(date(s.start))} から · ${sessionRecords(s.id).length}曲</p>${button('セッションを開く','session-detail',s.id,'primary full')}</div>`:button('＋ セッションを開始','new-session','','primary full')}${button('セッションなしで記録','standalone-performance','','secondary full')}${heading('セッション履歴')}${[...data.sessions].sort((a,b)=>b.start.localeCompare(a.start)).map(sessionRow).join('')||empty('まだセッションがありません。')}`}
function sessionDetail(){const s=get('sessions',detailId);if(!s)return empty('セッションが見つかりません。');const ps=sessionRecords(s.id),a=scored(ps),mins=Math.max(0,Math.floor((new Date(s.end||now())-new Date(s.start))/60000));return `${button('← セッション一覧','nav','session','link')}<h1>${esc(s.name)}</h1><p class="muted">${esc(date(s.start))} 〜 ${s.end?esc(date(s.end)):'進行中'}<br>${esc([s.venue,s.people,s.system].filter(Boolean).join(' · '))}</p><div class="stats">${stat('歌唱数',ps.length)}${stat('平均点',fmt(avg(a)))}${stat('最高点',fmt(best(a)?.score))}${stat('時間',`${Math.floor(mins/60)}h ${mins%60}m`)}${stat('採点数',a.length)}${stat('費用',s.cost==null?'—':`¥${s.cost}`)}</div>${button('＋ このセッションに記録','session-performance',s.id,'primary full')}<div class="actions">${button('編集','edit-session',s.id)}${!s.end?button('終了','end-session',s.id):''}${button('削除','delete-session',s.id,'danger')}</div>${s.note?`<div class="panel">${esc(s.note)}</div>`:''}${heading('得点推移')}${chart(a)}${heading('セットリスト')}${[...ps].sort((x,y)=>x.at.localeCompare(y.at)||(x.created||'').localeCompare(y.created||'')||x.id.localeCompare(y.id)).map(perfRow).join('')||empty('まだ歌唱記録がありません。')}`}
function songDetail(){const s=get('songs',detailId);if(!s)return empty('楽曲が見つかりません。');const ps=performances(s.id),a=scored(ps);return `${button('← ライブラリ','nav','library','link')}<h1>${esc(s.name)}</h1><p class="muted">${esc([artistName(s),albumName(s)].filter(Boolean).join(' / '))}</p><div class="stats">${stat('最高点',fmt(best(a)?.score))}${stat('平均点',fmt(avg(a)))}${stat('歌唱回数',ps.length)}</div>${button('＋ この曲を記録','song-performance',s.id,'primary full')}<div class="actions">${button('楽曲編集','edit-songs',s.id)}${button('楽曲削除','delete-song',s.id,'danger')}</div>${s.note?`<div class="panel">${esc(s.note)}</div>`:''}${heading('得点推移')}${chart(a)}${heading('全歌唱履歴')}${order(ps).map(perfRow).join('')||empty('まだ歌唱記録がありません。')}`}
function chart(a){a=[...a].sort((x,y)=>x.at.localeCompare(y.at));if(!a.length)return empty('採点記録がありません。');const lo=Math.max(0,Math.min(90,Math.floor(Math.min(...a.map(x=>x.score))/5)*5)), hi=100, w=320,h=145, pts=a.map((p,i)=>[a.length===1?170:35+i*270/(a.length-1),12+(hi-p.score)/(hi-lo)*105]);return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="得点推移グラフ">${[lo,(lo+hi)/2,hi].map(v=>{const y=12+(hi-v)/(hi-lo)*105;return `<line x1="35" y1="${y}" x2="305" y2="${y}" stroke="var(--line)"/><text x="1" y="${y+4}" fill="var(--muted)" font-size="10">${v}</text>`}).join('')}<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${pts.map(p=>p.join(',')).join(' ')}"/>${pts.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="var(--accent)"/>`).join('')}<text x="35" y="138" font-size="10" fill="var(--muted)">${esc(a[0].at.slice(0,10))}</text><text x="305" y="138" text-anchor="end" font-size="10" fill="var(--muted)">${esc(a.at(-1).at.slice(0,10))}</text></svg>`}
function analysis(){const a=scored(data.performances), groups=new Map();for(const p of a){const k=localDate(p.at).slice(0,7);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p)}const months=[...groups].sort((x,y)=>y[0].localeCompare(x[0]));return `<h1>分析</h1><div class="stats">${stat('セッション',data.sessions.length)}${stat('採点回数',a.length)}${stat('平均点',fmt(avg(a)))}</div>${heading('得点帯・採点回数')}${[[0,90],[90,95],[95,98],[98,99],[99,101]].map(([l,h])=>{const n=a.filter(p=>p.score>=l&&p.score<h).length;return `<div class="row"><span>${l===0?'90点未満':h===101?'99点以上':`${l}〜${h}点未満`}</span><b>${n}</b></div><div class="bar"><i style="width:${a.length?n/a.length*100:0}%"></i></div>`}).join('')}${heading('月別平均点（機種混合）')}${months.map(([m,ps])=>`<div class="entry"><div class="grow">${m}<div class="muted">${ps.length}回</div></div><span class="score">${fmt(avg(ps))}</span></div>`).join('')||empty('まだ採点記録がありません。')}${heading('全体の得点推移（直近100件）')}${chart(order(a).slice(0,100))}<p class="note">メーカー・機種の違いがあるため、平均や推移は参考値です。</p>`}
function settings(){return `<h1>設定</h1><div class="panel"><h2>外観</h2><div class="actions">${button('ダーク','theme','dark')}${button('ライト','theme','light')}</div></div><div class="panel"><h2>データ保全</h2><p class="muted">記録はこのブラウザ内に保存されます。定期的にJSONを別の場所へ保存してください。</p>${button('JSONバックアップ','export','','primary full')}${button('JSONから復元','import','','secondary full')}${button('CSV歌唱履歴を書き出す','csv','','secondary full')}<p class="note">最終バックアップ：${esc(date(get('settings','lastBackup')?.value))}</p></div><div class="panel"><h2>オフライン・保存容量</h2><p id="offlineInfo">${navigator.serviceWorker?.controller?'アプリキャッシュ有効':'未制御：初回導入後に再起動してください'}</p>${button('保存容量を確認','storage','','secondary full')}${button('永続保存を要求','persist','','secondary full')}<p class="note">永続保存や容量は端末の判断によります。</p></div><p class="muted">singlog. v${VERSION} · 外部通信ライブラリなし</p>`}
function modal(title,html,save,label='保存'){ $('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('modalSubmit').textContent=label;$('modalError').textContent='';modalSave=save;setupMachine();setupLookup(setupSongChoices());if(!$('modal').open)$('modal').showModal()}
const val=(f,k)=>String(f.get(k)??'').trim();
const req=(v,label)=>{if(!v)throw new Error(`${label}を入力してください`);return v};
function artistOps(name,reading=''){let a=data.artists.find(x=>norm(x.name)===norm(name));if(a)return [a,[]];a={id:uid(),name,reading,created:now()};return [a,[['artists','put',a]]]}
function albumOps(name,artistId){if(!name)return [null,[]];let a=data.albums.find(x=>x.artistId===artistId&&norm(x.name)===norm(name));if(a)return [a,[]];a={id:uid(),artistId,name,created:now()};return [a,[['albums','put',a]]]}
function namesList(id,items){return `<datalist id="${id}">${[...new Set(items)].map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>`}
const machines={
  DAM:['LIVE DAM WAO!','LIVE DAM AiR','LIVE DAM Ai','LIVE DAM STADIUM','その他'],
  JOYSOUND:['JOYSOUND X1','JOYSOUND MAX GO','JOYSOUND MAX2','JOYSOUND MAX','その他']
};
function machineFields(value){
  return select('カラオケメーカー','maker','')+select('機種','model','')+
    '<input type="hidden" name="system" id="f-system" value="'+esc(value)+'">';
}
function setupMachine(){
  const maker=$('f-maker'),model=$('f-model'),system=$('f-system');
  if(!maker)return;
  const brands=Object.keys(machines);
  function sync(){
    system.value=maker.value+(model.value?' / '+model.value:'');
  }
  function populate(){
    const list=machines[maker.value]||[];
    model.innerHTML=opt('','未指定','')+list.map(m=>opt(m,m,'')).join('');
    model.disabled=!list.length;
  }
  function load(value){
    const brand=brands.find(b=>value===b||machines[b].some(m=>value===b+' / '+m));
    maker.innerHTML=opt('','未指定',value)+brands.map(b=>opt(b,b,brand)).join('');
    populate();
    if(brand&&value!==brand)model.value=value.slice(brand.length+3);
    if(value&&!brand)maker.add(new Option('以前の設定：'+value,value,true,true));
    system.value=value;
  }
  load(system.value);
  maker.onchange=()=>{populate();sync()};
  model.onchange=sync;
  const session=$('f-sessionId');
  if(session)session.onchange=()=>load(get('sessions',session.value)?.system??'');
}
const lookupFields='<div class="lookup"><label for="lookup">楽曲を検索</label><div class="lookupRow"><input type="search" id="lookup" placeholder="曲名・歌手名" maxlength="160" enterkeyhint="search"><button type="button" class="secondary" id="findTrack">ネット検索</button></div><small>ネット検索・検索キーで検索語をAppleに送信</small><div id="localHits" aria-live="polite"></div><div id="hits" aria-live="polite"></div></div>';
let lastLookup=0,lookupRequest;
// Keep the existing text fields as form values, including older backup values.
function choices(values){
  const map=new Map();
  for(const v of values)if(typeof v==='string'&&v.trim()&&!map.has(norm(v)))map.set(norm(v),v.trim());
  return [...map.values()].sort((a,b)=>a.localeCompare(b,'ja'));
}
const canonical=(items,v)=>items.find(x=>norm(x)===norm(v))||v.trim();
function picker(input,label,items,empty='未指定'){
  const menu=document.createElement('select');
  menu.id=input.id+'-pick';
  menu.setAttribute('aria-label',label);
  input.before(menu);
  input.removeAttribute('list');
  input.placeholder=label+'を入力';
  input.setAttribute('aria-label','新しい'+label);
  const required=input.required;
  menu.required=required;
  const caption=input.labels?.[0];
  if(caption)caption.htmlFor=menu.id;
  function apply(value,custom){
    input.hidden=!custom;
    input.required=custom;
    input.value=value;
  }
  function set(value='',options=items){
    items=options;
    const v=canonical(items,value);
    const index=items.indexOf(v);
    menu.replaceChildren(new Option(empty,''));
    items.forEach((name,i)=>menu.add(new Option(name,String(i))));
    menu.add(new Option('＋ 新しく追加','new'));
    menu.value=index>=0?String(index):v?'new':'';
    apply(v,menu.value==='new');
  }
  menu.onchange=()=>{
    const custom=menu.value==='new';
    apply(items[menu.value]||'',custom);
    input.dispatchEvent(new Event('input'));
    if(custom)input.focus();
  };
  input.addEventListener('change',()=>{
    if(input.value.trim()&&items.some(x=>norm(x)===norm(input.value)))set(input.value);
  });
  set(input.value);
  return {set,menu};
}
function setupSongChoices(){
  const artist=$('f-artist'),album=$('f-album');
  if(!artist)return;
  const singer=picker(artist,'歌手名',choices(data.artists.map(a=>a.name)),'歌手を選択');
  if(!album)return;
  function albums(){
    const a=data.artists.find(a=>norm(a.name)===norm(artist.value));
    return a?choices(data.albums.filter(b=>b.artistId===a.id).map(b=>b.name)):[];
  }
  const record=picker(album,'アルバム名',albums(),'アルバムなし');
  let previous=norm(artist.value);
  artist.addEventListener('input',()=>{
    if(previous!==norm(artist.value)){
      previous=norm(artist.value);
      record.set('',albums());
    }
  });
  return r=>{
    singer.set(r.artistName);
    previous=norm(artist.value);
    record.set(r.collectionName||'',albums());
  };
}
const peopleOf=s=>Array.isArray(s?.members)?s.members:s?.people&&s.people!=='ソロ'?[s.people]:[];
function setupSessionChoices(s){
  picker($('f-venue'),'店舗',choices(data.sessions.map(x=>x.venue)));
  const root=$('members'),names=choices(data.sessions.flatMap(peopleOf));
  const add=$('addMember');
  function update(){
    const rows=[...root.children];
    const solo=rows.length===1&&rows[0].querySelector('select').value==='';
    add.hidden=solo||rows.some(row=>!row.querySelector('select').value);
    rows.forEach(row=>{
      row.querySelector('button').hidden=rows.length===1;
      const menu=row.querySelector('select');
      menu.options[0].disabled=rows.length>1;
      menu.options[0].text=rows.length===1?'ソロ':'参加者を選択';
      menu.required=rows.length>1;
    });
  }
  let serial=0;
  function append(value=''){
    const row=document.createElement('div');
    row.className='memberRow';
    row.innerHTML='<div><input name="member" type="text"></div><button class="secondary" type="button" aria-label="参加者を外す">×</button>';
    root.append(row);
    const input=row.querySelector('input');
    input.id='member-'+(++serial);
    input.value=value;
    const {menu}=picker(input,'参加者',names,'ソロ');
    menu.addEventListener('change',update);
    row.querySelector('button').onclick=()=>{row.remove();update()};
    if(!value&&root.children.length>1){
      menu.options[0].text='参加者を選択';
      menu.required=true;
      if(!names.length){menu.value='new';menu.dispatchEvent(new Event('change'))}
    }
    update();
  }
  const people=peopleOf(s);
  if(people.length)people.forEach(name=>append(name));else append();
  add.onclick=()=>append();
}
function sessionCategories(f){
  const venue=canonical(choices(data.sessions.map(s=>s.venue)),val(f,'venue'));
  const items=choices(data.sessions.flatMap(peopleOf));
  const members=f.getAll('member').map(v=>canonical(items,v)).filter(Boolean);
  if(members.some(v=>norm(v)===norm('ソロ')))throw Error('一人の場合は「ソロ」を選んでください');
  if(choices(members).length!==members.length)throw Error('参加者が重複しています');
  return {venue,members,people:members.join('、')||'ソロ'};
}
function keyField(key){
  const options=Array.from({length:49},(_,i)=>i-24);
  return select('キー変更','key',opt('','未指定',key)+options.map(k=>opt(k,k===0?'原曲キー（0）':k>0?'+'+k:k,key)).join(''));
}

function setupLookup(fillSong){
  lookupRequest?.abort();
  const input=$('lookup'),hits=$('hits'),btn=$('findTrack');
  if(!input)return;
  let current;
  const cancel=()=>{current?.abort();hits.replaceChildren();btn.disabled=false};
  $('modal').onclose=cancel;
  const songs=$('f-songId'),local=$('localHits');
  function showMatches(){
    if(!songs)return;
    local.replaceChildren();
    const term=input.value.trim();
    if(!term)return;
    const found=data.songs.filter(s=>matches(songText(s),term));
    local.textContent=found.length?'登録済みの楽曲（'+found.length+'件）':'登録曲に一致なし。ネット検索か新規入力ができます。';
    for(const song of found){
      const pick=document.createElement('button');
      pick.type='button';pick.className='secondary';
      pick.textContent=song.name+' ／ '+artistName(song);
      pick.onclick=()=>{
        songs.value=song.id;
        songs.dispatchEvent(new Event('change'));
      };
      local.append(pick);
    }
  }
  input.oninput=()=>{cancel();showMatches()};
  if(songs)songs.addEventListener('change',()=>{
    cancel();local.replaceChildren();input.value='';
  });
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();btn.click()}
  };
  btn.onclick=async()=>{
    const term=input.value.trim();
    if(!term){hits.textContent='曲名か歌手名を入力してください';return}
    if(!navigator.onLine){hits.textContent='オフラインです。下の欄に直接入力できます。';return}
    if(Date.now()-lastLookup<3000){hits.textContent='数秒待ってから検索してください';return}
    lastLookup=Date.now();
    const req=current=lookupRequest=new AbortController();
    const timer=setTimeout(()=>req.abort('timeout'),12000);
    local.replaceChildren();hits.textContent='検索中…';btn.disabled=true;
    try{
      const params=new URLSearchParams({term,country:'JP',entity:'song',limit:'10',lang:'ja_jp'});
      const response=await fetch('https://itunes.apple.com/search?'+params,{
        credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:req.signal
      });
      if(!response.ok)throw Error();
      const {results}=await response.json();
      if(req.signal.aborted)return;
      hits.replaceChildren();
      for(const r of results){
        if(!r.trackName||!r.artistName)continue;
        const item=document.createElement('button');
        item.type='button';item.className='secondary';
        item.textContent=r.trackName+' ／ '+r.artistName+(r.collectionName?' · '+r.collectionName:'');
        item.onclick=()=>{
          if(songs){
            const existing=data.songs.find(s=>norm(s.name)===norm(r.trackName)&&norm(artistName(s))===norm(r.artistName));
            songs.value=existing?.id||'';
            songs.dispatchEvent(new Event('change'));
            if(existing){hits.textContent='登録済みの楽曲を選びました。';return}
          }
          fillSong(r);
          $('f-song').value=r.trackName;

          hits.textContent='入力しました。内容を確認して保存してください。';
        };
        hits.append(item);
      }
      if(!hits.childElementCount)hits.textContent='見つかりませんでした。検索語を変えてみてください。';
    }catch{
      if(!req.signal.aborted||req.signal.reason==='timeout')hits.textContent='検索できませんでした。下の欄に直接入力できます。';
    }finally{clearTimeout(timer);if(lookupRequest===req)btn.disabled=false}
  };
}
function songFields(s={}){return field('歌手名（必須）','artist',s.artistId?artistName(s):'','text','required')+field('アルバム名（任意）','album',albumName(s),'text','')+field('曲名（必須）','song',s.name,'text','required')+field('読み仮名','reading',s.reading)+area('備考', 'songNote',s.note)}
function makeSong(f,existing=null){const an=req(val(f,'artist'),'歌手名'),name=req(val(f,'song'),'曲名'),[a,ao]=artistOps(an),[al,alo]=albumOps(val(f,'album'),a.id);const duplicate=data.songs.find(x=>x.artistId===a.id&&norm(x.name)===norm(name)&&x.id!==existing?.id);if(duplicate&&existing)throw new Error('同じ歌手・曲名の楽曲が既にあります');if(duplicate){if(al&&duplicate.albumId&&duplicate.albumId!==al.id)throw new Error('同名曲が別アルバムに登録されています。既存曲を選択してください');if(al&&!duplicate.albumId){const s={...duplicate,albumId:al.id};return [s,[...ao,...alo,['songs','put',s]]]}return [duplicate,[]]}const s={...existing,id:existing?.id||uid(),artistId:a.id,albumId:al?.id||null,name,reading:val(f,'reading'),note:val(f,'songNote'),created:existing?.created||now()};return [s,[...ao,...alo,['songs','put',s]]]}
function songModal(id){const s=get('songs',id);modal(s?'楽曲を編集':'楽曲を追加',lookupFields+songFields(s),async f=>{const [song,ops]=makeSong(f,s);if(ops.length)await commit(ops);go('song',song.id);toast('楽曲を保存しました')})}
function artistModal(id){const a=get('artists',id);modal(a?'歌手を編集':'歌手を追加',field('歌手名','name',a?.name,'text','required')+field('読み仮名','reading',a?.reading)+(a?`<p class="note">関連楽曲は維持されます。</p>`:''),async f=>{const name=req(val(f,'name'),'歌手名');if(data.artists.some(x=>norm(x.name)===norm(name)&&x.id!==id))throw new Error('同じ歌手名が登録済みです');await commit([['artists','put',{...a,id:a?.id||uid(),name,reading:val(f,'reading'),created:a?.created||now()}]]);toast('歌手を保存しました')})}
function albumModal(id){const al=get('albums',id);modal(al?'アルバムを編集':'アルバムを追加',field('歌手名','artist',get('artists',al?.artistId)?.name,'text','required')+field('アルバム名','name',al?.name,'text','required')+field('発売日','release',al?.release,'date'),async f=>{const [a,ops]=artistOps(req(val(f,'artist'),'歌手名')),name=req(val(f,'name'),'アルバム名');if(al&&a.id!==al.artistId&&data.songs.some(s=>s.albumId===al.id))throw new Error('収録曲があるため歌手は変更できません');if(data.albums.some(x=>x.artistId===a.id&&norm(x.name)===norm(name)&&x.id!==id))throw new Error('同じアルバムが登録済みです');await commit([...ops,['albums','put',{...al,id:al?.id||uid(),artistId:a.id,name,release:val(f,'release'),created:al?.created||now()}]]);toast('アルバムを保存しました')})}
function performanceModal({id,songId,sessionId,standalone=false}={}){const p=get('performances',id),sid=p?p.sessionId:standalone?null:sessionId||active()?.id||null, selected=p?.songId||songId||'', session=get('sessions',sid);let options=opt('','＋ 新しい曲を登録',selected)+[...data.songs].sort((a,b)=>a.name.localeCompare(b.name,'ja')).map(s=>opt(s.id,`${s.name} / ${artistName(s)}`,selected)).join('');modal(p?'歌唱記録を編集':'歌唱・採点を記録',lookupFields+select('楽曲','songId',options)+`<div id="newSongFields">${songFields()}</div>`+field('得点（未採点なら空欄）','score',p?.score??'','number','min="0" max="100" step="0.001" inputmode="decimal"')+machineFields(p?.system??session?.system??get('settings','lastSystem')?.value??'')+field('日時','at',localDate(p?.at||now()),'datetime-local','required')+select('セッション','sessionId',opt('','所属なし',sid||'')+data.sessions.map(s=>opt(s.id,s.name,sid||'')).join(''))+keyField(p?.key)+area('コメント','note',p?.note)+(p?`<div class="actions">${button('この記録を削除','delete-performance',p.id,'danger')}</div>`:''),async f=>{let s=get('songs',val(f,'songId')),ops=[];if(!s)[s,ops]=makeSong(f);const raw=val(f,'score'),score=raw===''?null:Number(raw);if(!validScore(score))throw new Error('点数は0〜100、小数3桁以内です');const at=new Date(val(f,'at'));if(!Number.isFinite(at.getTime()))throw new Error('日時が不正です');const sess=val(f,'sessionId')||null;if(sess&&!get('sessions',sess))throw new Error('セッションが見つかりません');const system=val(f,'system'),prev=best(performances(s.id).filter(x=>x.id!==id&&x.system===system));const record={...p,id:p?.id||uid(),songId:s.id,sessionId:sess,score,system,at:at.toISOString(),key:val(f,'key')===''?null:Number(val(f,'key')),note:val(f,'note'),created:p?.created||now()};await commit([...ops,['performances','put',record],['settings','put',{id:'lastSystem',value:system}]]);toast(!p&&score!=null&&(!prev||score>prev.score)?'保存しました · この機種で自己ベスト！':'歌唱記録を保存しました')});const sync=()=>{const isNew=!$('f-songId').value;$('newSongFields').hidden=!isNew;for(const el of $('newSongFields').querySelectorAll('input,textarea,select,button'))el.disabled=!isNew};$('f-songId').addEventListener('change',sync);sync()}
function sessionModal(id,ending=false){const s=get('sessions',id);modal(ending?'セッションを終了':s?'セッションを編集':'セッションを開始',field('セッション名','name',s?.name||`${new Date().toLocaleDateString('ja-JP')}のカラオケ`,'text','required')+field('開始日時','start',localDate(s?.start||now()),'datetime-local','required')+(s?field('終了日時（空欄なら進行中）','end',localDate(ending?now():s.end||''),'datetime-local',ending?'required':''):'')+field('店舗','venue',s?.venue)+'<fieldset class="group"><legend>参加者</legend><div id="members"></div><button type="button" id="addMember" class="secondary">＋ 参加者を追加</button></fieldset>'+machineFields(s?.system??get('settings','lastSystem')?.value??'')+field('費用（円）','cost',s?.cost??'','number','min="0" step="1"')+area('感想・喉の調子など','note',s?.note),async f=>{const start=new Date(val(f,'start')),end=val(f,'end')?new Date(val(f,'end')):null;if(!Number.isFinite(start.getTime())||end&&(!Number.isFinite(end.getTime())||end<start))throw new Error('開始・終了日時を確認してください');if(!end&&data.sessions.some(x=>!x.end&&x.id!==id))throw new Error('進行中のセッションは1件までです');const rec={...s,id:s?.id||uid(),name:req(val(f,'name'),'名前'),start:start.toISOString(),end:end?.toISOString()||null,...sessionCategories(f),system:val(f,'system'),cost:val(f,'cost')===''?null:Number(val(f,'cost')),note:val(f,'note'),created:s?.created||now()};await commit([['sessions','put',rec]]);go('sessionDetail',rec.id);toast(ending?'セッションを終了しました':'セッションを保存しました')},ending?'終了する':s?'保存':'開始する');setupSessionChoices(s)}
function download(name,body,type){const url=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function validateBackup(obj){if(obj?.format!=='singlog-backup'||obj.schema_version!==1||!obj.data)throw new Error('対応するsinglogバックアップではありません');const d=obj.data;for(const n of STORES){if(!Array.isArray(d[n]))throw new Error(`${n} がありません`);const ids=new Set();for(const r of d[n]){if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id))throw new Error(`${n} のIDが不正または重複しています`);ids.add(r.id)}}const ids=n=>new Set(d[n].map(r=>r.id)), arts=ids('artists'),als=new Map(d.albums.map(r=>[r.id,r])),songs=ids('songs'),sess=ids('sessions');const isDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v,isName=v=>typeof v==='string'&&v.trim();for(const r of d.artists)if(!isName(r.name))throw new Error('歌手名が不正です');for(const r of d.albums)if(!isName(r.name)||!arts.has(r.artistId))throw new Error('アルバムの参照が不正です');for(const r of d.songs)if(!isName(r.name)||!arts.has(r.artistId)||r.albumId&&(!als.has(r.albumId)||als.get(r.albumId).artistId!==r.artistId))throw new Error('楽曲の参照が不正です');for(const r of d.sessions)if(r.members!==undefined&&(!Array.isArray(r.members)||r.members.some(m=>!isName(m))))throw Error('参加者が不正です');if(d.sessions.filter(r=>!r.end).length>1)throw new Error('進行中のセッションが複数あります');for(const r of d.sessions)if(!isName(r.name)||!isDate(r.start)||r.end&&(!isDate(r.end)||Date.parse(r.end)<Date.parse(r.start)))throw new Error('セッション日時が不正です');for(const r of d.performances)if(!songs.has(r.songId)||r.sessionId&&!sess.has(r.sessionId)||!isDate(r.at)||!validScore(r.score)||typeof r.system!=='string')throw new Error('歌唱履歴が不正です');return d}
async function action(act,id){switch(act){case 'nav':go(id);break;case 'lib-mode':libMode=id;query='';render();break;case 'rank-mode':rankMode=id;render();break;case 'song-detail':go('song',id);break;case 'session-detail':go('sessionDetail',id);break;case 'filter-artist':libMode='songs';query=get('artists',id)?.name||'';render();break;case 'filter-album':libMode='songs';query=get('albums',id)?.name||'';render();break;case 'web-song':songModal();$('lookup').value=query;if(query.trim())$('findTrack').click();else $('lookup').focus();break;case 'add-songs':case 'edit-songs':songModal(id);break;case 'add-artists':case 'edit-artists':artistModal(id);break;case 'add-albums':case 'edit-albums':albumModal(id);break;case 'new-performance':performanceModal();break;case 'standalone-performance':performanceModal({standalone:true});break;case 'song-performance':performanceModal({songId:id});break;case 'session-performance':performanceModal({sessionId:id});break;case 'edit-performance':performanceModal({id});break;case 'new-session':if(active())go('sessionDetail',active().id);else sessionModal();break;case 'edit-session':sessionModal(id);break;case 'end-session':sessionModal(id,true);break;case 'delete-performance':if(confirm('この歌唱履歴を削除しますか？')){await commit([['performances','delete',id]]);$('modal').close();toast('削除しました')}break;case 'delete-song':if(confirm('楽曲と関連するすべての歌唱履歴を削除しますか？')){await commit([['songs','delete',id],...performances(id).map(p=>['performances','delete',p.id])]);go('library');toast('削除しました')}break;case 'delete-session':if(confirm('セッションを削除しますか？ 歌唱履歴は所属なしとして残します。')){await commit([['sessions','delete',id],...sessionRecords(id).map(p=>['performances','put',{...p,sessionId:null}])]);go('session');toast('削除しました')}break;case 'theme':await commit([['settings','put',{id:'theme',value:id}]]);break;case 'export':{const saved=now();await commit([['settings','put',{id:'lastBackup',value:saved}]]);download(`singlog-backup-${saved.slice(0,10)}.json`,JSON.stringify({format:'singlog-backup',schema_version:1,app_version:VERSION,exported_at:saved,data},null,2),'application/json');toast('バックアップを出力しました');break}case 'import':$('importFile').click();break;case 'csv':{const cell=v=>{let s=String(v??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};const rows=[['日時','歌手','アルバム','曲名','点数','メーカー・機種','セッション','キー','コメント'],...order(data.performances).map(p=>{const s=get('songs',p.songId);return [p.at,artistName(s),albumName(s),s.name,p.score==null?'':fmt(p.score),p.system,get('sessions',p.sessionId)?.name,p.key,p.note]})];download('singlog-performances.csv','\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');toast('CSVを出力しました');break}case 'storage':{const est=await navigator.storage?.estimate?.();if(!est)throw new Error('この環境では容量を取得できません');$('offlineInfo').textContent=`使用量（推定）${((est.usage||0)/1048576).toFixed(2)} MB / 割当上限（推定）${((est.quota||0)/1048576).toFixed(0)} MB`;break}case 'persist':{const ok=await navigator.storage?.persist?.();toast(ok?'永続保存が許可されました':'永続保存は未許可・非対応です');break}}}
document.addEventListener('click',async e=>{const b=e.target.closest('button[data-action]');if(!b||busy)return;try{busy=true;await action(b.dataset.action,b.dataset.id)}catch(err){console.error(err);toast(err.message||'操作に失敗しました')}finally{busy=false}});
$('settingsBtn').addEventListener('click',()=>go('settings'));$('closeModal').addEventListener('click',()=>$('modal').close());$('cancelModal').addEventListener('click',()=>$('modal').close());$('modalForm').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;$('modalSubmit').disabled=true;try{await modalSave(new FormData(e.target));$('modal').close()}catch(err){console.error(err);$('modalError').textContent=err.message||'保存に失敗しました'}finally{busy=false;$('modalSubmit').disabled=false}});
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;renderLibraryResults()}if(e.target.id==='rankSearch'){rankQuery=e.target.value;renderRankResults()}});document.addEventListener('change',e=>{if(e.target.id==='rankSystem'){rankSystem=e.target.value;renderRankResults()}});
$('importFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const d=validateBackup(JSON.parse(await file.text()));if(!confirm(`復元すると現在の全データが置き換わります。先にバックアップしてください。復元対象：楽曲${d.songs.length}曲、歌唱${d.performances.length}件。続行しますか？`))return;await commit(STORES.flatMap(n=>[[n,'clear'],...d[n].map(r=>[n,'put',r])]));go('home');toast('バックアップを復元しました')}catch(err){toast('復元失敗：'+err.message)}});
(async()=>{try{db=await openDB();await readAll();render();if('serviceWorker'in navigator&&window.isSecureContext){navigator.serviceWorker.register('./sw.js').catch(e=>console.warn('Service Worker登録失敗',e))}}catch(e){app.textContent='データベースを開けませんでした。HTTPSまたはlocalhostで開いてください。 '+e.message}})();
