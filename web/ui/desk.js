(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const source = params.get('source') === 'database' ? 'database' : 'snapshot';
  const types = {D00:'纵向裂缝', D10:'横向裂缝', D20:'龟裂', D40:'坑槽'};
  const records = new Map();
  let renderedCloudId = null;
  const home = 'overview.html' + (source === 'database' ? '?source=database' : '');
  document.querySelectorAll('[data-home]').forEach(a => { a.href = home + a.hash; });
  if (source === 'database') {
    $('map-link').href = 'map.html?source=database';
    $('local-order-title').hidden = false;
  }
  $('order-map').href = $('map-link').href;
  $('photo-close').onclick = () => $('photo-view').close();
  $('photo-view').addEventListener('close', () => RoadSenseAssistant.setContext());

  function route() {
    const pages = ['upload','review','orders'];
    const active = pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'upload';
    for (const id of pages) {
      $(id).hidden = id !== active;
      const link = document.querySelector('.desk-tabs a[href="#' + id + '"]');
      if (id === active) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    document.title = $(active).querySelector('h1').textContent + ' · 路医生';
    $('data-state').hidden = active === 'upload';
    if (active === 'orders') showCloudDraft(records.get($('order-record').value));
  }
  window.addEventListener('hashchange', route);
  route();

  function label(record) { return '#' + record.id + ' · ' + (types[record.type] || record.type); }
  function evidence(container, record) {
    container.replaceChildren();
    if (!record) return;
    if (record.image_url) {
      const expand = document.createElement('button');
      expand.type = 'button'; expand.className = 'photo-expand';
      expand.setAttribute('aria-label','放大' + label(record) + '的现场图');
      expand.onclick = () => {
        $('photo-title').textContent = label(record) + ' · 现场图';
        $('full-photo').alt = image.alt; $('full-photo').src = record.image_url;
        const photo = $('photo-view');
        RoadSenseAssistant.setContext(photo, record.id);
        photo.showModal();
      };
      const image = new Image(); image.src = record.image_url;
      image.className = 'evidence'; image.alt = label(record) + ' 现场证据';
      image.onerror = () => expand.replaceWith('现场图读取失败');
      expand.append(image); container.append(expand);
    } else container.append('暂无现场图');
    const coords = [record.lat, record.lon].every(Number.isFinite)
      ? [record.lat, record.lon,'WGS84'] : [record.lat_gcj, record.lng_gcj,'GCJ-02'];
    const text = document.createElement('p'); text.className = 'facts';
    text.textContent = coords.slice(0,2).every(Number.isFinite)
      ? coords[2] + ' · ' + coords[0].toFixed(6) + ', ' + coords[1].toFixed(6) : '暂无可靠定位';
    const summary = document.createElement('div');
    summary.className = 'detail-summary';
    const title = document.createElement('b');
    title.textContent = label(record);
    summary.append(title, text);
    container.prepend(summary);
  }

  function reviewKey() {
    return ['roadsense:review', source, $('candidate').value, $('reference').value].join(':');
  }
  function review() {
    const left = records.get($('candidate').value), right = records.get($('reference').value);
    evidence($('candidate-card'), left); evidence($('reference-card'), right);
    const valid = left && right && left !== right;
    const note = $('review-note');
    let choice = null;
    try {
      if (valid) choice = localStorage.getItem(reviewKey());
      note.textContent = valid ? '本机复核结论：' + (choice || '尚未记录') : '请选择两份不同的档案。';
    } catch { note.textContent = '浏览器未允许保存本机复核结论。'; }
    for (const button of $('decisions').children) {
      button.disabled = !valid;
      button.setAttribute('aria-pressed', String(button.dataset.choice === choice));
    }
  }
  $('candidate').onchange = $('reference').onchange = review;
  $('decisions').onclick = event => {
    const decision = event.target.closest('[data-choice]');
    if (!decision || decision.disabled) return;
    try { localStorage.setItem(reviewKey(), decision.dataset.choice); review(); }
    catch { $('review-note').textContent = '保存失败，请检查浏览器存储权限。'; }
  };

  function showCloudDraft(record) {
    if (source !== 'database' || $('orders').hidden) return;
    const pane = $('database-order');
    pane.hidden = !record;
    if (!record || renderedCloudId === record.id) return;
    renderedCloudId = record.id;
    pane.replaceChildren();
    InspectionMaintenance.mount(pane, record.id, {showQuestion:false});
  }

  function orderEditor() {
    const record = records.get($('order-record').value);
    const order = record && InspectionWork.order(source,record.id);
    const mapTarget = new URL($('map-link').href);
    if (order?.status) mapTarget.searchParams.set('status',order.status);
    $('order-map').href = mapTarget.href;
    evidence($('order-card'),record);
    $('level').value = order?.level || '';
    $('order-status').value = order?.status || '待处理';
    $('order-save').disabled = !record;
    $('order-save').textContent = order ? '保存工单' : '创建工单';
    $('order-note').textContent = order ? '此工单已保存在本机。' : '';
    showCloudDraft(record);
  }
  function orderList() {
    const list = $('order-list'); list.replaceChildren();
    for (const record of records.values()) {
      const order = InspectionWork.order(source,record.id);
      if (!order) continue;
      const li = document.createElement('li'), open = document.createElement('button');
      li.append(label(record) + ' · ' + order.level + ' · ' + order.status);
      open.textContent = '查看'; open.onclick = () => {
        $('order-record').value = String(record.id); orderEditor(); $('order-record').focus();
      };
      li.append(open); list.append(li);
    }
    if (!list.children.length) list.textContent = '尚无工单。';
  }
  $('order-record').onchange = orderEditor;
  $('order-form').onsubmit = event => {
    event.preventDefault(); const id = $('order-record').value;
    if (!records.has(id)) return;
    try {
      localStorage.setItem(InspectionWork.orderKey(source,id), JSON.stringify({
        level:$('level').value, status:$('order-status').value
      }));
      orderEditor(); orderList(); $('order-note').textContent = '已保存，可在地图按处理状态筛选。';
    } catch { $('order-note').textContent = '保存失败，请检查浏览器存储权限。'; }
  };

  async function loadRecords() {
    try {
      let list;
      if (source === 'database') {
        const res = await fetch('/api/defects',{cache:'no-store'});
        if (!res.ok) throw new Error('HTTP ' + res.status); list = await res.json();
      } else list = window.ROAD_INSPECTION_SNAPSHOT.map(r => ({...r,image_url:'ui/snapshot/' + r.image_file}));
      for (const r of list) records.set(String(r.id),r);
      for (const id of ['candidate','reference','order-record']) {
        for (const r of records.values()) $(id).add(new Option(label(r),r.id));
      }
      if (records.size > 1) $('reference').selectedIndex = 1;
      if (records.has(params.get('id'))) $('order-record').value = params.get('id');
      $('data-state').textContent = (source === 'database' ? '巡检数据库' : '项目巡检快照') + ' · ' + records.size + ' 份档案';
    } catch (error) { $('data-state').textContent = '档案读取失败：' + error.message; }
    orderEditor(); orderList(); review();
  }
  loadRecords();
  window.addEventListener('storage', () => { orderEditor(); orderList(); review(); });

  if (source === 'database') {
    cloudTrips();
    return;
  }

  function cloudTrips() {
    const form = $('trip-form'), submit = $('trip-submit'), note = $('trip-note');
    const list = $('trip-list'), progress = $('trip-progress');
    const statuses = {queued:'排队中',processing:'识别、定位与跨行程比对中',completed:'已完成',failed:'处理失败'};
    let limits = null, sending = false, refreshTimer = null;
    $('trip-intro').textContent = '提交同一趟巡检的视频和 GPX。识别结果与历史档案比对去重后，写入数据库并更新地图。';
    $('trip-start-field').hidden = false;
    $('trip-start').required = true;
    $('trip-list-title').textContent = '云端处理记录';
    $('trip-gpx-guide').textContent = 'GPX 里的轨迹点需要同时包含经纬度和时间戳。视频的开录时间按北京时间填写。';
    $('trip-last-title').textContent = '查看识别结果';
    $('trip-last-guide').textContent = '重复上传同一视频会复用原结果。不同视频确认是同一处病害时，会在原档案新增一条观测。处理完成后可打开病害地图，或点击编号查看档案。没有可靠 GPS 的结果只显示在档案中。';
    submit.textContent = '上传并开始处理';
    submit.disabled = true;
    progress.max = 100;
    progress.setAttribute('aria-label','文件上传进度');

    function render(jobs) {
      list.replaceChildren();
      if (!jobs.length) list.textContent = '尚无处理记录。';
      for (const job of jobs) {
        const item = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = job.name;
        const status = document.createElement('span');
        status.className = 'trip-job-status';
        status.dataset.status = job.status;
        status.textContent = statuses[job.status] || job.status;
        const detail = document.createElement('p');
        detail.className = 'trip-job-detail';
        detail.textContent = new Date(job.created_at).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai'})
          + (job.message ? ' · ' + job.message : '');
        item.append(title, status, detail);
        if (job.defect_ids.length) {
          const map = document.createElement('a');
          map.className = 'trip-job-link';
          map.href = 'map.html?source=database&id=' + encodeURIComponent(job.defect_ids[0]);
          map.textContent = '在地图查看';
          item.append(map);
        }
        for (const id of job.defect_ids.slice(0, 8)) {
          const link = document.createElement('a');
          link.className = 'trip-job-link';
          link.href = 'overview.html?source=database&id=' + encodeURIComponent(id) + '#archive';
          link.textContent = 'RD-' + String(id).padStart(4, '0');
          item.append(link);
        }
        if (job.defect_ids.length > 8) {
          const link = document.createElement('a');
          link.className = 'trip-job-link';
          link.href = 'overview.html?source=database#archive';
          link.textContent = '查看全部档案';
          item.append(link);
        }
        list.append(item);
      }
    }

    async function refresh() {
      clearTimeout(refreshTimer);
      if ($('upload').hidden) return;
      try {
        const response = await fetch('/api/trips');
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || '无法读取处理记录。');
        limits = data;
        $('video-tip').textContent = '建议 MP4，最长 ' + data.max_seconds
          + ' 秒、1080p、' + data.video_bytes / 1024**2 + ' MiB。';
        render(data.jobs);
      } catch (error) {
        limits = null;
        list.textContent = error instanceof TypeError ? '无法连接云端处理服务。' : error.message;
      } finally {
        submit.disabled = sending || !limits;
        if (!$('upload').hidden) refreshTimer = setTimeout(refresh, 5000);
      }
    }

    form.onsubmit = async event => {
      event.preventDefault();
      if (sending || !limits) return;
      const video = $('video-file').files[0], track = $('track-file').files[0];
      if (!video?.size || video.size > limits.video_bytes || !track?.size || track.size > limits.track_bytes) {
        note.textContent = '视频或轨迹为空，或者超过上传大小限制。';
        return;
      }
      const date = $('trip-start').value;
      const body = new FormData();
      body.append('video', video);
      body.append('track', track);
      body.append('start', (date.length === 16 ? date + ':00' : date) + '+08:00');
      sending = submit.disabled = true;
      progress.value = 0;
      note.textContent = '正在上传视频和轨迹…';
      try {
        await new Promise((resolve, reject) => {
          const upload = new XMLHttpRequest();
          upload.open('POST', '/api/trips');
          upload.responseType = 'json';
          upload.timeout = 600000;
          upload.upload.onprogress = event => {
            if (event.lengthComputable) progress.value = Math.round(event.loaded / event.total * 100);
          };
          upload.onload = () => upload.status === 202 ? resolve() : reject(new Error(
            upload.response?.detail || (upload.status === 413 ? '上传文件超过大小限制。' : '上传失败，请重试。')
          ));
          upload.onerror = upload.ontimeout = () => reject(new Error('上传连接中断，请重试。'));
          upload.send(body);
        });
        progress.value = 100;
        note.textContent = '文件已上传。可以离开此页，稍后回来查看处理结果。';
        form.reset();
      } catch (error) {
        note.textContent = error.message;
      } finally {
        sending = false;
        await refresh();
      }
    };
    window.addEventListener('hashchange', refresh);
    refresh();
  }

  // Persist the pair atomically, including the files needed for a later submission.
  const database = new Promise((resolve,reject) => {
    const request = indexedDB.open('roadsense-trip-files',1);
    request.onupgradeneeded = () => request.result.createObjectStore('trips',{keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function trips() {
    const db = await database;
    const request = db.transaction('trips').objectStore('trips').openCursor(null,'prev');
    const list = $('trip-list'); list.replaceChildren();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { if (!list.children.length) list.textContent = '尚无已保存的行程。'; return; }
      const trip = cursor.value, li = document.createElement('li');
      li.textContent = trip.video.name + ' + ' + trip.track.name + ' · ' + trip.points + ' 个轨迹点 · 已保存，等待处理服务';
      for (const [file, title] of [[trip.video,'取回视频'],[trip.track,'取回轨迹']]) {
        const download = document.createElement('button');
        download.textContent = title;
        download.onclick = () => {
          const url = URL.createObjectURL(file), link = document.createElement('a');
          link.href = url; link.download = file.name; link.click();
          setTimeout(() => URL.revokeObjectURL(url),1000);
        };
        li.append(download);
      }
      list.append(li); cursor.continue();
    };
    request.onerror = () => { list.textContent = '无法读取本机行程。'; };
  }
  trips().catch(() => { $('trip-list').textContent = '浏览器未允许本机文件存储。'; });
  $('trip-form').onsubmit = async event => {
    event.preventDefault();
    const submit = $('trip-form').querySelector('button');
    if (submit.disabled) return;
    const video = $('video-file').files[0], track = $('track-file').files[0];
    const progress = $('trip-progress'), note = $('trip-note');
    submit.disabled = true; progress.value = 0;
    try {
      if (!video?.size || (!video.type.startsWith('video/') && !/\.(mp4|mov|avi|mkv|webm)$/i.test(video.name))) throw new Error('请选择有效的视频文件。');
      progress.value = 1; note.textContent = '正在检查轨迹…';
      const doc = new DOMParser().parseFromString(await track.text(),'application/xml');
      const points = [...doc.getElementsByTagNameNS('*','trkpt')].filter(el => {
        const lat = el.getAttribute('lat'), lon = el.getAttribute('lon');
        return lat?.trim() && lon?.trim() && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;
      });
      if (doc.documentElement.localName !== 'gpx' || !points.length) throw new Error('GPX 需要包含有效经纬度的轨迹点。');
      progress.value = 2; note.textContent = '正在保存两个文件…';
      const db = await database;
      await new Promise((resolve,reject) => {
        const tx = db.transaction('trips','readwrite');
        tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
        tx.objectStore('trips').add({id:Date.now()+'-'+crypto.randomUUID(),video,track,points:points.length});
      });
      progress.value = 3; note.textContent = '文件准备完成。模型处理尚未开始。'; $('trip-form').reset(); await trips();
    } catch (error) { note.textContent = '行程未保存：' + (error?.message || '存储空间不足或不可用'); }
    finally { submit.disabled = false; }
  };
})();
