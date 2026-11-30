const InspectionWork = {
  orderKey(source, id) { return 'roadsense:order:' + source + ':' + id; },
  order(source, id) {
    try { return JSON.parse(localStorage.getItem(this.orderKey(source, id))) || null; }
    catch { return null; }
  },
  status(source, record) { return this.order(source, record.id)?.status || record.status || '未建单'; },
  visitEvidence(row, visit, record) {
    const initialCrop = record.observations?.length === 1 && Number(record.obs_count ?? record.observation_count) === 1 &&
      String(visit.decision || '').startsWith('new');
    const src = visit.image_url || (initialCrop ? record.image_url : null);
    const note = document.createElement('small');
    const score = visit.match_score;
    note.textContent = '匹配分数：' + (score == null ? '未提供' : String(score));
    row.append(note);
    if (src) {
      const img = document.createElement('img');
      img.className = 'visit-photo';
      img.alt = '本次观测的路面图像'; img.loading = 'lazy'; img.src = src;
      row.append(img);
    } else {
      const missing = document.createElement('small'); missing.textContent = '本次观测未附独立照片'; row.append(missing);
    }
  }
};
