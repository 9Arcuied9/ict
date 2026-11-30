function openInspectionDetail(id, records) {
  const dialog = document.getElementById('detailView');
  const field = name => document.getElementById('detail-' + name);
  const input = field('number');
  const message = field('message');
  function show(number, submitted) {
    const record = records.find(row => String(row.id) === number);
    field('record').hidden = !record;
    message.hidden = !submitted && Boolean(record);
    if (!record) {
      message.textContent = '当前数据中找不到编号 ' + number + '，请检查后重新查询。';
      return;
    }
    dialog.dataset.recordId = number;
    message.textContent = submitted ? '已显示编号 ' + number + ' 的档案。' : '';
    field('heading').textContent = `病害 #${number} · ${TYPE_NAME[record.type] || ''} ${record.type}`;
    field('count').textContent = record.obs_count + ' 次';
    field('location').textContent = record.lat == null || record.lon == null
      ? '暂无可靠定位' : `${Number(record.lat).toFixed(6)} / ${Number(record.lon).toFixed(6)}`;
    const timeline = field('timeline');
    timeline.replaceChildren();
    for (const visit of record.observations) {
      const row = document.createElement('li');
      const time = visit.captured_at ? new Date(visit.captured_at).toLocaleString('zh-CN') : '时间未知';
      row.textContent = time + ' · ' + visit.trip_id;
      InspectionWork.visitEvidence(row,visit,record);
      timeline.append(row);
    }
    if (!record.observations.length) timeline.textContent = '暂无逐次观测明细';
    field('photo').hidden = !record.image_url;
    if (record.image_url) field('image').src = record.image_url;
    else field('image').removeAttribute('src');
  }
  field('back').onclick = () => dialog.close();
  field('form').onsubmit = event => {
    event.preventDefault();
    show(input.value.trim(), true);
  };
  dialog.dataset.recordId = '';
  input.value = String(id);
  show(input.value, false);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
