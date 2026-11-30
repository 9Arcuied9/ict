function selectPlotPoint(plot, id) {
  plot.dataset.selectedId = String(id);
  for (const button of plot.querySelectorAll('.plot-dot')) {
    button.classList.toggle('chosen', button.dataset.id === plot.dataset.selectedId);
  }
}

// Keep geolocated records accessible while the tile service is unavailable.
function drawCoordinatePlot(list, liveMap, selectRecord) {
  const plot = document.getElementById('coord-plot');
  plot.hidden = Boolean(liveMap);
  if (liveMap) return;
  const make = (tag,cls,text) => {
    const el=document.createElement(tag); el.className=cls;
    if(text)el.textContent=text; return el;
  };
  plot.replaceChildren(make('strong','plot-name','坐标分布图'),make('span','plot-note','北 ↑  ·  GCJ-02  ·  按定位坐标绘制'));
  const points=list.filter(hasCoordinates);
  if(!points.length){plot.append(make('span','plot-empty','暂无可显示的定位点'));return;}
  const bounds=points.reduce(([west,east,south,north],d)=>[
    Math.min(west,d.lng_gcj),Math.max(east,d.lng_gcj),Math.min(south,d.lat_gcj),Math.max(north,d.lat_gcj)
  ],[Infinity,-Infinity,Infinity,-Infinity]);
  const [west,east,south,north]=bounds;
  const cx=(west+east)/2,cy=(north+south)/2,cos=Math.cos(cy*Math.PI/180);
  const width=plot.clientWidth||800,height=plot.clientHeight||400;
  const scale=Math.min(width*.78/Math.max(.00001,(east-west)*cos),height*.66/Math.max(.00001,north-south));
  for(const d of points) {
    const left=(50+(d.lng_gcj-cx)*cos*scale/width*100)+'%',top=(50-(d.lat_gcj-cy)*scale/height*100)+'%';
    if(document.getElementById('showHeat').checked){const glow=make('i','heat-spot');Object.assign(glow.style,{left,top});plot.append(glow);}
    if(!document.getElementById('showPoints').checked)continue;
    const b=make('button','plot-dot');b.type='button';b.style.setProperty('--point',CFG.damageColors[d.type]||'#4b685a');
    b.style.setProperty('--point-rim',inspectionMarkerRim(d.type));
    Object.assign(b.style,{left,top});b.setAttribute('aria-label','查看病害 #'+d.id);
    b.dataset.id=d.id;b.append(make('span','','#'+d.id));b.onclick=()=>{
      selectPlotPoint(plot,d.id);
      selectRecord(d);
    };plot.append(b);
  }
  const id=plot.dataset.selectedId || new URLSearchParams(location.search).get('id');
  if(id)selectPlotPoint(plot,id);
}
