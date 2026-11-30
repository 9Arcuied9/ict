// 与 coords.py 一致。巡检 CSV 保留 WGS84，只在高德地图展示时转换。
function inspectionMapCoords(lng, lat) {
  if (!(73.66 < lng && lng < 135.05 && 3.86 < lat && lat < 53.55)) return [lng, lat];
  const x = lng - 105, y = lat - 35;
  const sinPi = value => Math.sin(value * Math.PI);
  const common = (20 * sinPi(6 * x) + 20 * sinPi(2 * x)) * 2 / 3;
  const dLat = -100 + 2*x + 3*y + 0.2*y*y + 0.1*x*y + 0.2*Math.sqrt(Math.abs(x)) + common
    + (20*sinPi(y) + 40*sinPi(y/3) + 160*sinPi(y/12) + 320*sinPi(y/30)) * 2/3;
  const dLng = 300 + x + 2*y + 0.1*x*x + 0.1*x*y + 0.1*Math.sqrt(Math.abs(x)) + common
    + (20*sinPi(x) + 40*sinPi(x/3) + 150*sinPi(x/12) + 300*sinPi(x/30)) * 2/3;
  const rad = lat * Math.PI / 180;
  const e = 0.00669342162296594323, a = 6378245;
  const m = 1 - e * Math.sin(rad) ** 2;
  return [lng + dLng * 180 / (a / Math.sqrt(m) * Math.cos(rad) * Math.PI),
          lat + dLat * 180 / (a * (1-e) / (m * Math.sqrt(m)) * Math.PI)];
}

function readInspectionCsv(text, archiveUrl) {
  // visits 字段内的 JSON 可以含逗号、双引号及换行。
  const rows = [];
  let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && c === ',') {
      row.push(field);
      field = '';
    } else if (!quoted && (c === '\n' || c === '\r')) {
      if (row.length || field) rows.push([...row, field]);
      row = [];
      field = '';
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += c;
    }
  }
  if (quoted) throw new Error('CSV 引号未闭合。');
  if (row.length || field) rows.push([...row, field]);
  const headers = rows.shift() || [];
  for (const name of ['defect_id', 'class', 'last_seen', 'observation_count', 'lat', 'lon', 'crop']) {
    if (!headers.includes(name)) throw new Error('巡检档案缺少列 ' + name);
  }
  return rows.map((cells, index) => {
    if (cells.length !== headers.length) throw new Error('巡检档案第 ' + (index + 2) + ' 行列数有误。');
    const record = Object.fromEntries(headers.map((name, i) => [name, cells[i]]));
    const lon = Number(record.lon), lat = Number(record.lat);
    const located = record.lon.trim() && record.lat.trim() && Number.isFinite(lon) && Number.isFinite(lat);
    const [lng_gcj, lat_gcj] = located ? inspectionMapCoords(lon, lat) : [null, null];
    const image = /^crops\/[\w.-]+\.jpe?g$/i.test(record.crop) ? new URL(record.crop, archiveUrl).href : null;
    const visits = JSON.parse(record.visits || '{}');
    const observations = Object.entries(visits).map(([trip_id, visit]) => ({
      trip_id, captured_at: visit.captured_at || null, decision:visit.decision,
      match_score:visit.match_score ?? null,
      image_url:/^crops\/[\w.-]+\.jpe?g$/i.test(visit.crop || '') ? new URL(visit.crop,archiveUrl).href : null,
    })).sort((a, b) => (Date.parse(a.captured_at) || Infinity) - (Date.parse(b.captured_at) || Infinity));
    return { id: record.defect_id, type: record.class, last_seen: record.last_seen,
             lat: located ? lat : null, lon: located ? lon : null, observations,
             obs_count: Number(record.observation_count), lng_gcj, lat_gcj, image_url: image };
  });
}
