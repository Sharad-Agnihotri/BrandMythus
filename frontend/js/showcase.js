(() => {
  const menu = document.querySelector('#landingMenu');
  const toggle = document.querySelector('#landingMenuBtn');
  toggle.addEventListener('click', () => {
    menu.showModal();
    menu.scrollTop = 0;
    toggle.setAttribute('aria-expanded', 'true');
  });
  menu.addEventListener('close', () => toggle.setAttribute('aria-expanded', 'false'));
  menu.addEventListener('click', event => {
    if (event.target.closest('a,button') || event.clientX < menu.getBoundingClientRect().left) menu.close();
  });
  addEventListener('pagehide', () => menu.close());
  addEventListener('popstate', () => menu.close());

  const scene = document.querySelector('.scene');
  const deck = scene.querySelector('.deck');
  const posters = [...deck.children];
  const controls = document.querySelector('.controls');
  // Each ellipse is a line of ink on the record sleeve.
  const print = document.querySelector('#wavePrint');
  for (let i = 0; i < 96; i++) {
    const t = i / 95;
    const line = document.createElementNS(print.namespaceURI, 'ellipse');
    line.setAttribute('rx', 108 + 28 * Math.sin(t * Math.PI));
    line.setAttribute('ry', 44 + 16 * Math.cos(t * Math.PI * 2));
    line.setAttribute('transform', `translate(${95 + t * 210} ${170 + 44 * Math.sin(t * Math.PI * 2)}) rotate(${-52 + t * 218})`);
    print.append(line);
  }
  const title = controls.querySelector('span');
  let index = 1;
  function change(direction) {
    index = (index + direction + posters.length) % posters.length;
    posters.forEach((poster, i) => {
      poster.dataset.slot = (i - index + 4) % 3 - 1;
      poster.setAttribute('aria-hidden', String(i !== index));
    });
    title.querySelector('small').textContent = '0' + ((index + 2) % 3 + 1) + ' / 03';
    title.lastChild.textContent = ' ' + posters[index].dataset.name;
  }
  controls.querySelector('button').onclick = () => change(-1);
  controls.lastElementChild.onclick = () => change(1);
  controls.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') change(-1);
    if (event.key === 'ArrowRight') change(1);
  });
  let start;
  scene.addEventListener('touchstart', e => {
    start = e.touches.length === 1 ? e.touches[0] : null;
  }, { passive:true });
  scene.addEventListener('touchend', e => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.clientX;
    const dy = e.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > Math.max(40, Math.abs(dy))) change(-Math.sign(dx));
    start = null;
  });

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const nav = document.querySelector('.nav');
  const sections = [...document.querySelectorAll('main, main section[id]')];
  const links = document.querySelectorAll('.nav-links a[href^="#"], #landingMenu a[href^="#"]');
  const panels = document.querySelectorAll('.panel, .cards');
  let frame, x = 0, y = 0;
  function render() {
    frame = 0;
    const tops = sections.map(section => section.getBoundingClientRect().top);
    const active = sections[tops.findLastIndex(top => top <= 100)] || sections[0];
    const angles = [...panels].map(panel => {
      const top = panel.getBoundingClientRect().top;
      return motion.matches ? 0 : Math.max(0, Math.min(16, (top / innerHeight - .32) * 26));
    });
    nav.classList.toggle('scrolled', scrollY > 16);
    links.forEach(link => {
      if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    panels.forEach((panel, i) => panel.style.setProperty('--angle', angles[i] + 'deg'));
    const progress = Math.min(1, scrollY / innerHeight);
    deck.style.setProperty('--rx', (motion.matches ? 0 : y + progress * 12) + 'deg');
    deck.style.setProperty('--ry', (motion.matches ? 0 : x - progress * 15) + 'deg');
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  scene.addEventListener('pointermove', event => {
    if (motion.matches || event.pointerType !== 'mouse') return;
    const rect = scene.getBoundingClientRect();
    x = ((event.clientX - rect.left) / rect.width - .5) * 10;
    y = (.5 - (event.clientY - rect.top) / rect.height) * 8;
    schedule();
  });
  scene.addEventListener('pointerleave', () => { x = y = 0; schedule(); });
  motion.addEventListener('change', schedule);
  for (const type of ['scroll', 'resize', 'pageshow']) addEventListener(type, schedule);
  render();
})();