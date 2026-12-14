(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const live = new URLSearchParams(location.search).get('source') === 'database';
  const types = {D00:'纵向裂缝', D10:'横向裂缝', D20:'龟裂', D40:'坑槽'};
  const colors = window.MAP_CONFIG.damageColors;
  for (const box of document.querySelectorAll('.detection')) {
    const type = box.querySelector('b').textContent;
    box.style.setProperty('--damage-color', colors[type] || '#59685e');
  }
  const paths = {
    map:'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2z M9 3v15 M15 6v15',
    arrow:'M4 12h15 M13 6l6 6-6 6',
    layers:'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
    scan:'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M3 16v5h5 M3 12h18',
    pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14 10a2 2 0 1 1-4 0a2 2 0 0 1 4 0',
    image:'M3 4h18v16H3z M4 17l5-5 4 4 3-3 5 5 M15 9h.01',
    enter:'M7 17L18 6 M8 6h10v10'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    for (const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[name]); svg.append(path); return svg;
  }
  for (const slot of document.querySelectorAll('[data-icon]')) slot.append(icon(slot.dataset.icon));
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  const located = r => Number.isFinite(r.lng_gcj) && Number.isFinite(r.lat_gcj);
  const code = id => 'RD-' + String(id).padStart(4,'0');
  const datetime = value => {
    if (!value || !Number.isFinite(Date.parse(value))) return ['时间未知',''];
    const date = new Date(value);
    return [date.toLocaleDateString('sv-SE'), date.toLocaleTimeString('en-GB')];
  };
  const mapURL = live ? 'map.html?source=database' : 'local-preview/index.html?source=snapshot';
  for (const link of document.querySelectorAll('.work-links a')) {
    if (live) link.search = '?source=database';
  }
  $('nav-map').href = $('hero-map').href = mapURL;
  let records = [], ready = false, request = 0;
  let archive = false;
  function switchView() {
    archive = location.hash === '#archive';
    document.body.classList.toggle('archive',archive);
    $('hero').hidden = $('overview').hidden = $('breakdown').hidden = $('all-link').hidden = archive;
    $('tools').hidden = $('archive-count').hidden = !archive;
    for (const [id,on] of [['nav-home',!archive],['nav-archive',archive]]) {
      $(id).classList.toggle('active',on);
      if (on) $(id).setAttribute('aria-current','page'); else $(id).removeAttribute('aria-current');
    }
    $('records-title').textContent = archive ? '病害档案' : '最近病害档案';
    document.title = '路医生 RoadSense · '+(archive?'病害档案':'巡检总览');
    renderRows();
  }
  function filtered() {
    const query = $('search').value.trim().toLowerCase();
    return records.filter(r => (!$('type-choice').value || r.type === $('type-choice').value) &&
      [String(r.id),code(r.id),r.type,types[r.type]].join(' ').toLowerCase().includes(query));
  }
  function renderRows() {
    const list = archive ? filtered() : records.slice(0,5);
    $('rows').replaceChildren(...list.map(r => {
      const tr = node('tr'), first = node('td'), time = node('td',null,'time');
      const title = node('button',null,'record-link'), identity = node('span');
      title.type = 'button'; title.onclick = () => openDetail(r);
      const thumb = r.image_url ? node('img') : node('span',null,'thumb');
      if (r.image_url) {thumb.alt = ''; thumb.src = r.image_url; thumb.onerror = () => thumb.replaceWith(node('span',null,'thumb'));}
      identity.append(node('b',types[r.type] || r.type),node('small',code(r.id)+' · '+r.type));
      title.append(thumb,identity); first.append(title);
      const [day,hour] = datetime(r.last_seen);
      time.append(document.createTextNode(day),node('small',hour));
      const place = node('td'), action = node('td'), btn = node('button',null,'open-record');
      place.append(node('span',located(r)?'已定位':'缺定位','location-tag'+(located(r)?'':' missing')));
      btn.setAttribute('aria-label','查看 '+code(r.id)); btn.append(icon('enter')); btn.onclick=title.onclick;
      action.append(btn); tr.append(first,time,place,action); return tr;
    }));
    $('empty').hidden = !ready || list.length !== 0;
    $('archive-count').textContent = ready ? '显示 '+list.length+' / '+records.length+' 份档案' : '';
    $('export').disabled = !list.length;
  }
  function renderSummary() {
    const values = [records.length,records.reduce((n,r)=>n+(Number(r.obs_count)||0),0),records.filter(located).length,records.filter(r=>r.image_url).length];
    ['total','observations','located','photos'].forEach((id,i)=>$(id).textContent=ready?values[i]:'—');
    $('last-update').textContent = records[0]?.last_seen ? '最近观测 '+datetime(records[0].last_seen).join(' ') : '';
    $('distribution').replaceChildren(...Object.entries(types).map(([key,title]) => {
      const n=records.filter(r=>r.type===key).length;
      const button=node('button',null,'bar-row'), line=node('div',null,'bar-line');
      line.append(node('span',key,'bar-code'),node('span',title,'bar-name'),node('span',ready?n:'—','bar-number'));
      const track=node('div',null,'bar-track'),fill=node('div',null,'bar-fill');
      fill.style.width=(records.length?100*n/records.length:0)+'%';fill.style.background=colors[key];
      track.append(fill);button.append(line,track);
      button.onclick=()=>{$('type-choice').value=key;$('search').value='';location.hash='archive';switchView();};
      return button;
    }));
  }
  async function load() {
    ready=false; $('notice').hidden=true;
    try {
      if (live) {
        const response=await fetch('/api/defects',{cache:'no-store'});
        if (!response.ok) throw new Error('HTTP '+response.status);
        records=await response.json();
      } else {
        records=window.ROAD_INSPECTION_SNAPSHOT.map(r=>({...r,image_url:'ui/snapshot/'+r.image_file}));
      }
      records.sort((a,b)=>(Date.parse(b.last_seen)||0)-(Date.parse(a.last_seen)||0));
      ready=true;
    } catch (error) {
      records=[]; const retry=node('button','重新读取','outline');retry.onclick=load;
      $('notice').replaceChildren(document.createTextNode('病害档案读取失败（'+error.message+'）。'),retry);$('notice').hidden=false;
    }
    $('source-label').textContent=live?(ready?'巡检数据库':'数据库未连接'):'巡检数据快照';
    renderSummary(); switchView();
    const id = new URLSearchParams(location.search).get('id');
    if (id && ready) {
      const selected = records.find(r => String(r.id) === id);
      if (selected) openDetail(selected);
      else { $('notice').textContent = '当前档案中找不到编号 ' + id; $('notice').hidden = false; }
    }
  }
  async function openDetail(r) {
    const current=++request, dialog=$('detail');
    $('detail-title').textContent=code(r.id)+' · '+(types[r.type]||r.type);
    $('detail-facts').replaceChildren();
    $('detail-body').replaceChildren();$('detail-msg').textContent='正在读取档案…';
    RoadSenseAssistant.setContext(dialog, r.id);
    if(!dialog.open)dialog.showModal();
    try {
      let detail=r;
      if(live) {
        const response=await fetch('/api/defects/'+encodeURIComponent(r.id));
        if(!response.ok)throw new Error('HTTP '+response.status);
        detail=await response.json();
      }
      if(current!==request || !dialog.open)return;
      $('detail-msg').textContent='';
      const body=$('detail-body'),facts=$('detail-facts');
      const coord=Number.isFinite(detail.lat)&&Number.isFinite(detail.lon)?detail.lat.toFixed(6)+' / '+detail.lon.toFixed(6):'暂无可靠定位';
      for(const [k,v] of [['类别',r.type],['累计观测',(detail.observation_count??r.obs_count)+' 次'],['纬度 / 经度 · WGS84',coord]]) {
        const box=node('div');box.append(node('dt',k),node('dd',v));facts.append(box);
      }
      const actions=node('div',null,'detail-tools');
      body.append(actions);
      if(detail.image_url){const im=node('img',null,'detail-image');im.alt='病害 '+r.id+' 现场代表图';im.src=detail.image_url;im.onerror=()=>im.replaceWith(node('p','现场图暂时无法读取'));body.append(im);}
      body.append(node('h3','观测时间线'));const ol=node('ol',null,'visits');
      for(const visit of detail.observations||[]){
        const li=node('li',datetime(visit.captured_at).join(' '));li.append(node('small',visit.trip_id));
        InspectionWork.visitEvidence(li,visit,detail);ol.append(li);
      }
      body.append(ol.children.length?ol:node('p','暂无逐次观测明细'));
      if(located(r)){const a=node('a','在地图中定位 ↗','detail-action');a.href=mapURL+'&id='+encodeURIComponent(r.id);actions.append(a);}
      if(live){
        const panel=InspectionMaintenance.mount(body,r.id);
        for(const [title,section] of [['养护工单','[data-orders]'],['盘古问答','[data-qa]']]){
          const button=node('button',title,'detail-action');
          button.type='button';
          button.onclick=()=>panel.querySelector(section).scrollIntoView({block:'start'});
          actions.append(button);
        }
        if(location.hash==='#maintenance') panel.scrollIntoView({block:'start'});
      }
      const work=node('a',live?'打开养护工作台 ↗':'查看养护工单 ↗','detail-action');
      work.href='desk.html?source='+(live?'database':'snapshot')+'&id='+encodeURIComponent(r.id)+'#orders';actions.append(work);
    } catch(error){if(current===request)$('detail-msg').textContent='档案读取失败（'+error.message+'）。';}
  }
  $('close').onclick=()=>$('detail').close();
  $('detail').addEventListener('close',()=>{request++;RoadSenseAssistant.setContext();});
  for(const [key,label] of Object.entries(types))$('type-choice').append(new Option(key+' '+label,key));
  $('type-choice').onchange=renderRows;$('search').oninput=renderRows;
  $('export').onclick=()=>{
    const cells=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
    const rows=[['编号','类别','最近观测','观测次数','经度 GCJ-02','纬度 GCJ-02'],...filtered().map(r=>[r.id,r.type,r.last_seen,r.obs_count,r.lng_gcj,r.lat_gcj])];
    const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.map(cells).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=node('a');a.href=url;a.download='路医生-病害档案.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  window.addEventListener('hashchange',()=>{switchView();window.scrollTo(0,0);});
  switchView();load();
})();
