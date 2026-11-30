// 高德开放平台 -> 应用管理 -> 添加 Key，服务平台选 “Web端(JS API)”。
// 两个值都要填；不要把真实密钥提交到公开仓库。
window.MAP_CONFIG = {
  key: '48795b0a548268d975b13926f75a3cb7',
  securityJsCode: 'a226cc9d96e8da8063b717f9f5c83d93',
  defectsUrl: '/api/defects', // 病害列表由同源后端提供；前端独立调试使用 local-preview/
  trackUrl: 'track.json',     // 可选：画出行程轨迹，用来核对坐标是否落在路面上
  damageColors: { D00: '#0072b2', D10: '#87469c', D20: '#c65309', D40: '#00795c' },
};

let focusedInspectionMarker;
function inspectionMarkerRim(type) {
  const color = window.MAP_CONFIG.damageColors[type] || '#868e96';
  const channels = color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
  return '#' + channels.map(channel => Math.round(channel * 0.45 + 255 * 0.55).toString(16).padStart(2, '0')).join('');
}

function focusInspectionMarker(map, marker, type) {
  if (focusedInspectionMarker && focusedInspectionMarker !== marker) {
    focusedInspectionMarker.setOptions({ radius: 8, strokeColor: '#fff', strokeWeight: 2, zIndex: 20 });
  }
  focusedInspectionMarker = marker;
  marker.setOptions({ radius: 12, strokeColor: inspectionMarkerRim(type), strokeWeight: 4, zIndex: 40 });
  map.setZoomAndCenter(Math.max(map.getZoom(), 18), marker.getCenter());
}

document.addEventListener('DOMContentLoaded', () => {
  const typeSelect = document.getElementById('type');
  if (!typeSelect || !document.getElementById('map')) return;

  const colors = window.MAP_CONFIG.damageColors;
  const legend = document.createElement('aside');
  legend.className = 'damage-type-legend';
  legend.setAttribute('aria-label', '病害类型图例');
  const title = document.createElement('strong');
  title.textContent = '病害类型';
  legend.append(title);
  for (const option of typeSelect.options) {
    if (!colors[option.value]) continue;
    const item = document.createElement('span');
    const dot = document.createElement('i');
    dot.style.backgroundColor = colors[option.value];
    item.append(dot, option.textContent.trim());
    legend.append(item);
  }
  const style = document.createElement('style');
  style.textContent = `
    .damage-type-legend { grid-area: map; align-self: start; justify-self: end; position: relative;
      z-index: 2; pointer-events: none; margin: 10px; padding: 8px 12px; display: grid;
      grid-template-columns: repeat(2, max-content); gap: 3px 12px; font-size: 12px;
      background: #fff; color: #1f2933; border: 1px solid #cbd5df; border-radius: 5px; }
    .damage-type-legend strong { grid-column: 1 / -1; }
    .damage-type-legend span { display: flex; align-items: center; gap: 5px; }
    .damage-type-legend i { width: 10px; height: 10px; border-radius: 50%; }
  `;
  document.head.append(style);
  document.body.append(legend);

  // 正式地图每次重绘时更新 #count，并按已定位记录的顺序创建 CircleMarker。
  // 在同一轮 DOM 更新结束后，通过高德接口给这些点着色，保留原页面的筛选和点击处理。
  const severityLegend = document.getElementById('legend');
  if (severityLegend) {
    severityLegend.hidden = true;
    const boundMarkers = new WeakSet();
    const previous = document.referrer ? new URL(document.referrer) : null;
    const fromPreview = previous?.origin === location.origin && previous.pathname === '/';
    let returnId = new URLSearchParams(location.search).get('id') ||
      (fromPreview ? previous.searchParams.get('id') || '1' : null);
    function colorMapMarkers() {
      if (!markers.length) return;
      const located = filtered().filter(hasCoordinates);
      markers.forEach((marker, i) => {
        const defect = located[i];
        marker.setOptions({ fillColor: colors[defect.type] || '#868e96' });
        if (!boundMarkers.has(marker)) {
          boundMarkers.add(marker);
          marker.on('click', () => {
            focusInspectionMarker(map, marker, defect.type);
            if (!databaseMap) {
              infoWindow.setContent(infoHtml(defect) +
                `<a href="${detailUrl(defect)}">查看病害详情</a>`);
            }
          });
        }
      });
      if (returnId) {
        const index = located.findIndex(d => String(d.id) === returnId);
        returnId = null;
        if (index >= 0) markers[index].emit('click', { target: markers[index] });
      }
    }
    new MutationObserver(colorMapMarkers).observe(document.getElementById('count'), { childList: true });
    colorMapMarkers();
  }
});
