// تعامل نقشهٔ مسیر و نقشهٔ ارتباط‌ها (vanilla). بدون JS هم همهٔ گره‌ها لینک عادی به صفحهٔ خودشان هستند.
const fa = new Intl.NumberFormat('fa-IR');
type Prog = Record<string, 'done' | 'learning' | 'skip'>;

function initRoadmap(root: HTMLElement) {
  const slug = root.dataset.rm!;
  const total = Number(root.dataset.total || 0);
  const key = `pbh.rm.${slug}`;
  const read = (): Prog => {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
      return {};
    }
  };
  let prog = read();
  const write = () => {
    try {
      localStorage.setItem(key, JSON.stringify(prog));
    } catch {}
  };

  // ───── نمایش (نقشه/فهرست) ─────
  const setView = (v: string) => {
    root.dataset.view = v;
    root.querySelectorAll<HTMLElement>('[data-rm-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rmView === v)));
    if (v === 'map') fit();
  };
  root.querySelectorAll<HTMLElement>('[data-rm-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.rmView!)));

  // ───── زوم: مقیاس CSS؛ حرکت با اسکرول طبیعی ─────
  const vp = root.querySelector<HTMLElement>('[data-rm-viewport]')!;
  const sizer = root.querySelector<HTMLElement>('[data-rm-sizer]')!;
  const canvas = root.querySelector<HTMLElement>('[data-rm-canvas]')!;
  const W = parseFloat(canvas.style.width);
  const H = parseFloat(canvas.style.height);
  let scale = 1;
  const apply = (s: number) => {
    scale = Math.min(1.5, Math.max(0.45, s));
    canvas.style.transform = `scale(${scale})`;
    sizer.style.width = `${W * scale}px`;
    sizer.style.height = `${H * scale}px`;
  };
  function fit() {
    const avail = vp.clientWidth - 2;
    if (avail > 0) apply(Math.min(1, avail / W));
  }
  root.querySelectorAll<HTMLElement>('[data-rm-zoom]').forEach((b) =>
    b.addEventListener('click', () => {
      const z = b.dataset.rmZoom;
      if (z === 'in') apply(scale * 1.15);
      else if (z === 'out') apply(scale / 1.15);
      else fit();
    })
  );
  vp.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      apply(scale * (e.deltaY < 0 ? 1.08 : 0.92));
    },
    { passive: false }
  );
  window.addEventListener('resize', () => root.dataset.view === 'map' && scale <= 1 && fit());
  fit();

  // ───── پیشرفت ─────
  const label = () => {
    const done = Object.values(prog).filter((v) => v === 'done').length;
    let el = root.querySelector<HTMLElement>('[data-rm-progress]');
    if (!el) {
      el = document.createElement('p');
      el.dataset.rmProgress = '';
      el.className = 'mb-3 text-sm text-muted';
      el.setAttribute('role', 'status');
      root.querySelector('.rm-view-toggle')?.parentElement?.after(el);
    }
    el.textContent = Object.keys(prog).length ? `پیشرفت شما: ${fa.format(done)} از ${fa.format(total)} موضوع انجام شد.` : '';
  };
  const paint = () => {
    root.querySelectorAll<HTMLElement>('[data-node]').forEach((el) => {
      const s = prog[el.dataset.node!];
      if (s) el.dataset.progress = s;
      else delete el.dataset.progress;
    });
    label();
  };
  paint();

  // ───── پنل جزئیات ─────
  const drawer = root.querySelector<HTMLElement>('[data-rm-drawer]')!;
  const titleEl = drawer.querySelector<HTMLElement>('[data-rm-title]')!;
  const bodyEl = drawer.querySelector<HTMLElement>('[data-rm-body]')!;
  const statusEl = drawer.querySelector<HTMLElement>('[data-rm-status]')!;
  let current = '';
  let opener: HTMLElement | null = null;
  const statusText: Record<string, string> = { published: 'منتشر شده', writing: 'در حال نوشتن', planned: 'برنامه‌ریزی‌شده' };
  const open = (id: string, from: HTMLElement) => {
    const tpl = root.querySelector<HTMLTemplateElement>(`template[data-rm-tpl="${id}"]`);
    if (!tpl) return false;
    current = id;
    opener = from;
    titleEl.textContent = tpl.dataset.title || '';
    statusEl.textContent = statusText[tpl.dataset.status || 'planned'];
    statusEl.className = 'mb-3 inline-block rounded-control border border-line px-2.5 py-0.5 text-sm text-muted';
    bodyEl.replaceChildren(tpl.content.cloneNode(true));
    const link = from.getAttribute('href');
    const page = drawer.querySelector<HTMLAnchorElement>('[data-rm-page]');
    if (page && link) page.href = link;
    drawer.hidden = false;
    drawer.querySelectorAll<HTMLElement>('[data-rm-set]').forEach((b) => b.setAttribute('aria-pressed', String((prog[id] ?? '') === b.dataset.rmSet)));
    titleEl.focus();
    return true;
  };
  const close = () => {
    drawer.hidden = true;
    opener?.focus();
  };
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const a = t.closest<HTMLAnchorElement>('a.rm-node, a[data-node-link]');
    if (a && !(e as MouseEvent).metaKey && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).shiftKey && (e as MouseEvent).button === 0) {
      const id = a.dataset.node || a.dataset.nodeLink!;
      if (open(id, a)) e.preventDefault();
      return;
    }
    if (t.closest('[data-rm-close]')) return close();
    const setBtn = t.closest<HTMLElement>('[data-rm-set]');
    if (setBtn && current) {
      const v = setBtn.dataset.rmSet as '' | 'done' | 'learning' | 'skip';
      if (v) prog[current] = v;
      else delete prog[current];
      write();
      paint();
      drawer.querySelectorAll<HTMLElement>('[data-rm-set]').forEach((b) => b.setAttribute('aria-pressed', String((prog[current] ?? '') === b.dataset.rmSet)));
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !drawer.hidden) close();
  });
  // باز کردن مستقیم با #node (هنگام بارگذاری و تغییر hash)
  const fromHash = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h) return;
    const el = root.querySelector<HTMLElement>(`a[data-node="${CSS.escape(h)}"]`);
    if (el) open(h, el);
  };
  fromHash();
  window.addEventListener('hashchange', fromHash);
}

function initNetwork(root: HTMLElement) {
  const svg = root.querySelector<SVGElement>('.net-svg')!;
  const nodes = [...svg.querySelectorAll<SVGGElement>('.net-node')];
  const links = [...svg.querySelectorAll<SVGLineElement>('.net-link')];
  const focus = (id: string | null) => {
    svg.classList.toggle('has-focus', !!id);
    const nb = new Set<string>(id ? [id] : []);
    links.forEach((l) => {
      const on = !!id && (l.dataset.s === id || l.dataset.t === id);
      l.classList.toggle('on', on);
      if (on) {
        nb.add(l.dataset.s!);
        nb.add(l.dataset.t!);
      }
    });
    nodes.forEach((n) => n.classList.toggle('on', nb.has(n.dataset.id!)));
  };
  nodes.forEach((n) => {
    n.addEventListener('mouseenter', () => focus(n.dataset.id!));
    n.addEventListener('mouseleave', () => focus(null));
    n.addEventListener('focusin', () => focus(n.dataset.id!));
    n.addEventListener('focusout', () => focus(null));
  });
  const q = root.querySelector<HTMLInputElement>('[data-net-search]');
  q?.addEventListener('input', () => {
    const v = q.value.trim().toLowerCase();
    svg.classList.toggle('has-focus', !!v);
    links.forEach((l) => l.classList.remove('on'));
    nodes.forEach((n) => n.classList.toggle('on', !!v && (n.dataset.title || '').toLowerCase().includes(v)));
  });
}

document.querySelectorAll<HTMLElement>('.rm-root').forEach(initRoadmap);
document.querySelectorAll<HTMLElement>('[data-net]').forEach(initNetwork);
