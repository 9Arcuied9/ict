(() => {
  const gallery = document.getElementById('gallery');
  const scene = document.getElementById('scene');
  const frames = Array.from(scene.querySelectorAll('[data-scene]'));
  const strip = gallery.querySelector('.scene-strip');
  const choices = Array.from(strip.querySelectorAll('button'));
  const toggle = document.getElementById('play-scenes');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let playing = !motion.matches;
  let index = 0;
  let timer;
  let transitionRequest = 0;

  async function show(next) {
    const request = ++transitionRequest;
    const button = choices[next];
    const id = button.dataset.id;
    const incoming = frames.find(frame => frame.dataset.scene === id);
    try { await incoming.querySelector('img').decode(); }
    catch { return; }
    if (request !== transitionRequest) return;
    choices[index].removeAttribute('aria-current');
    index = next;
    button.setAttribute('aria-current', 'true');
    for (const frame of frames) {
      frame.classList.toggle('is-current', frame === incoming);
      frame.setAttribute('aria-hidden', String(frame !== incoming));
    }
    scene.querySelector('figcaption').textContent =
      (index === 0 ? '自采标注图' : button.textContent.trim()) + ' · ICT_000' + id;
    strip.scrollLeft += button.getBoundingClientRect().left - strip.getBoundingClientRect().left -
      (strip.clientWidth - button.offsetWidth) / 2;
  }

  function schedule() {
    clearTimeout(timer);
    toggle.textContent = playing ? 'Ⅱ 暂停' : '▷ 播放';
    toggle.setAttribute('aria-label', playing ? '暂停轮播' : '播放轮播');
    if (!playing || document.hidden || location.hash === '#archive' || document.querySelector('dialog[open]')) return;
    timer = setTimeout(() => {
      show((index + 1) % choices.length);
      schedule();
    }, 6500);
  }

  choices.forEach((button, next) => button.addEventListener('click', () => {
    playing = false;
    show(next);
    schedule();
  }));
  toggle.addEventListener('click', () => { playing = !playing; schedule(); });
  motion.addEventListener('change', () => { playing = !motion.matches; schedule(); });
  window.addEventListener('hashchange', schedule);
  document.addEventListener('visibilitychange', schedule);
  new MutationObserver(schedule).observe(document.getElementById('detail'), {attributes:true, attributeFilter:['open']});
  schedule();
})();
