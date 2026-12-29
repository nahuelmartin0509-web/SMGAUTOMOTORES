/* SMG Automotores · Catálogo público en vivo.
   - Lee la colección pública `catalogo` (documentos LIVIANOS: datos + portada en miniatura) con onSnapshot.
   - Caché persistente de Firestore (IndexedDB): las visitas siguientes pintan al instante y solo bajan los cambios.
   - Las galerías (`galeria/{id}`) se piden bajo demanda, cuando la tarjeta está por verse.
   - Mientras carga se muestran tarjetas "esqueleto" (nunca un catálogo viejo). Si Firebase falla, mensaje con WhatsApp. */
(function () {
  'use strict';
  const cfg = window.SMG_FIREBASE_CONFIG, wrap = document.getElementById('cars');
  if (!cfg || !wrap) return;
  const BASE = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const CAT = { sedan: 'Sedán', hatchback: 'Hatchback', suv: 'SUV', pickup: 'Pick-up / 4x4', utilitario: 'Utilitario' };
  const nf = new Intl.NumberFormat('es-AR');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICO_CAL = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  const ICO_KM = '<svg viewBox="0 0 24 24"><path d="M4 18a8 8 0 1116 0"/><path d="M12 18l4-6"/></svg>';
  const ICO_GNC = '<svg viewBox="0 0 24 24"><path d="M12 3c3 4 6 6.5 6 11a6 6 0 01-12 0c0-2 1-3.5 2-5 .5 1.5 1.5 2 2 2 0-3 0-5 2-8z"/></svg>';
  const ICO_OK = '<svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"/></svg>';

  const slide = (src, alt, lazy) => `<img src="${esc(src)}" alt="${alt}" ${lazy ? 'loading="lazy"' : ''} decoding="async" draggable="false">`;

  const fmtMoney = (val, cur) => (cur === 'USD' ? 'US$ ' : '$ ') + nf.format(Math.round(val));
  function parseMoneyInt(raw, cur) {
    if (raw == null || raw === '') return 0;
    let n = 0;
    if (typeof raw === 'number') {
      n = Math.round(raw);
    } else {
      let s = String(raw).trim().replace(/[^\d.,]/g, '');
      if (!s) return 0;
      if (/,\d{1,2}$/.test(s)) {
        s = s.replace(/\./g, '').replace(',', '.');
        n = Math.round(parseFloat(s));
      } else if (/\.\d{1,2}$/.test(s) && !/\.\d{3}\./.test(s)) {
        s = s.replace(/,/g, '');
        n = Math.round(parseFloat(s));
      } else {
        n = Math.round(Number(s.replace(/[.,]/g, '')));
      }
    }
    if (!Number.isFinite(n) || n <= 0) return 0;
    const maxCap = cur === 'USD' ? 250000 : 180000000;
    return Math.min(n, maxCap);
  }
  function buildCardWaUrl(fullName) {
    const label = (fullName || 'vehículo').trim();
    return 'https://wa.me/5493815847982?text=' + encodeURIComponent(`Hola, vi el ${label} en la web y me interesaría saber más.`);
  }

  function card(c, idx) {
    const reservado = c.estado === 'senado', titulo = esc(c.titulo || '');
    const fullName = ((c.titulo || c.marca || '') + (c.anio ? ' ' + c.anio : '')).trim();
    const pv = parseMoneyInt(c.precioVenta, c.moneda || 'ARS');
    const arsVal = parseMoneyInt(c.listaARS, 'ARS');
    const usdVal = parseMoneyInt(c.listaUSD, 'USD');
    const priVal = parseMoneyInt(c.precio, 'ARS');
    const rawPrice = pv > 0 ? pv : (arsVal > 0 ? arsVal : (usdVal > 0 ? usdVal : priVal));
    const currency = pv > 0 ? (c.moneda === 'USD' ? 'USD' : 'ARS') : (arsVal > 0 ? 'ARS' : (usdVal > 0 ? 'USD' : 'ARS'));
    const priceAttrs = rawPrice > 0 ? ` data-value="${rawPrice}" data-currency="${currency}"` : '';
    const tag = reservado ? '<span class="tag tag--res">Reservado / Señado</span>'
      : (c.etiqueta ? `<span class="tag">${esc(c.etiqueta)}</span>` : '');
    const km = Number(c.km) > 0 ? nf.format(c.km) + ' km' : '0 km';
    const extra = c.extra ? `<li>${/gnc/i.test(c.extra) ? ICO_GNC : ICO_OK}${esc(c.extra)}</li>` : '';
    const n = Math.min(8, Number(c.nfotos) || (Array.isArray(c.imagenes) ? c.imagenes.length : 0) || 0);
    const priceHtml = rawPrice > 0
      ? `<div class="car__price">${fmtMoney(rawPrice, currency)}</div>`
      : '<div class="car__price car__price--mut">Consultar precio</div>';
    const waHref = buildCardWaUrl(fullName);

    return `<article class="car reveal${reservado ? ' car--res' : ''}" data-cat="${esc(c.categoria || 'sedan')}" data-id="${esc(c.id)}" data-name="${esc(fullName)}"${priceAttrs} data-n="${n}">
        <div class="car__img">
          <div class="car__media">${slide(c.foto || 'LOGO.png', titulo, idx > 2)}</div>
          ${tag}
          <span class="year">${esc(c.anio)}</span>
        </div>
        <div class="car__body">
          <small class="car__type">${esc(c.marca)} · ${CAT[c.categoria] || 'Sedán'}</small>
          <h3>${titulo}</h3>
          <ul class="chips"><li>${ICO_CAL}${esc(c.anio)}</li><li>${ICO_KM}${km}</li>${extra}</ul>
          ${priceHtml}
          <div class="car__actions">
            <button type="button" class="btn btn--outline btn--cot" data-cot="${esc(c.id)}">Cotizar</button>
            <a class="btn btn--red btn--wa" target="_blank" rel="noopener" href="${waHref}">Consultar</a>
          </div>
        </div>
      </article>`;
  }

  /* ---------- Carrusel (delegado) ---------- */
  function go(box, to) {
    const n = box.querySelectorAll('.car__track img').length; if (n < 2) return;
    const i = (to + n) % n; box.dataset.i = i;
    box.querySelector('.car__track').style.transform = 'translateX(-' + (i * 100) + '%)';
    box.querySelectorAll('.car__dots i').forEach((d, k) => d.classList.toggle('on', k === i));
  }
  wrap.addEventListener('click', e => {
    const b = e.target.closest('.car__nav'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const box = b.closest('.car__img');
    go(box, (+box.dataset.i || 0) + (b.classList.contains('car__nav--next') ? 1 : -1));
  });
  let tx = 0, ty = 0, tb = null, moved = false;
  wrap.addEventListener('touchstart', e => {
    tb = e.target.closest('.has-gallery'); if (!tb) return;
    tx = e.touches[0].clientX; ty = e.touches[0].clientY; moved = false;
  }, { passive: true });
  wrap.addEventListener('touchmove', e => { if (tb && Math.abs(e.touches[0].clientX - tx) > 10) moved = true; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (!tb) return;
    const t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { e.stopPropagation(); go(tb, (+tb.dataset.i || 0) + (dx < 0 ? 1 : -1)); }
    tb = null;
  });
  wrap.addEventListener('click', e => { if (moved && e.target.closest('.has-gallery')) { e.stopPropagation(); e.preventDefault(); } moved = false; }, true);

  /** Convierte la foto única en carrusel cuando llegó la galería. La portada (miniatura) queda como primera diapositiva. */
  function upgrade(art, imgs) {
    const box = art.querySelector('.car__img'); if (!box || box.classList.contains('has-gallery')) return;
    const media = box.querySelector('.car__media'), first = media.querySelector('img');
    if (!media || !first || imgs.length < 2) return;
    const alt = first.getAttribute('alt') || '';
    media.innerHTML = '<div class="car__track">' + slide(first.getAttribute('src'), alt, false)
      + imgs.slice(1, 8).map(s => slide(s, alt, true)).join('') + '</div>';
    box.classList.add('has-gallery'); box.dataset.i = '0';
    const n = media.querySelectorAll('img').length;
    media.insertAdjacentHTML('afterend',
      '<button type="button" class="car__nav car__nav--prev" aria-label="Foto anterior">&#10094;</button><button type="button" class="car__nav car__nav--next" aria-label="Foto siguiente">&#10095;</button>'
      + '<div class="car__dots">' + Array.from({ length: n }, (_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('') + '</div>');
  }

  /* ---------- Estados de la lista ---------- */
  let lastSig = '', rendered = false, io = null, galFetch = null;
  const galCache = new Map();

  function showError() {
    if (rendered) return;
    document.body.classList.remove('cat-loading');
    wrap.innerHTML = `<div class="cat-error"><b>No pudimos cargar el catálogo en este momento.</b>
      <p>Probá de nuevo o consultanos directamente por WhatsApp.</p>
      <button type="button" class="btn btn--red btn--sm" id="catRetry">Reintentar</button>
      <a class="btn btn--outline btn--sm" href="https://wa.me/5493815847982" target="_blank" rel="noopener">WhatsApp</a></div>`;
    const r = document.getElementById('catRetry'); if (r) r.addEventListener('click', () => location.reload());
  }

  function observeGalleries() {
    if (io) io.disconnect();
    if (!('IntersectionObserver' in window)) return;
    io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target); loadGallery(e.target);
    }), { rootMargin: '300px 0px' });
    wrap.querySelectorAll('.car[data-n]').forEach(a => { if ((+a.dataset.n || 0) > 1) io.observe(a); });
  }
  async function loadGallery(art) {
    const id = art.dataset.id; if (!id || !galFetch) return;
    try {
      if (!galCache.has(id)) galCache.set(id, galFetch(id));
      const imgs = await galCache.get(id);
      if (imgs && imgs.length > 1 && art.isConnected) upgrade(art, imgs);
    } catch (e) { galCache.delete(id); /* sin galería: queda la portada */ }
  }

  wrap.addEventListener('click', e => {
    const cotBtn = e.target.closest('.btn--cot');
    if (!cotBtn) return;
    const id = cotBtn.dataset.cot;
    if (window.SMGPublicCotizador && typeof window.SMGPublicCotizador.selectVehicle === 'function') {
      window.SMGPublicCotizador.selectVehicle(id);
    }
    const sec = document.getElementById('cotizador');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function render(list) {
    const withPrice = list.filter(c => parseMoneyInt(c.precioVenta, c.moneda || 'ARS') > 0 || parseMoneyInt(c.listaARS, 'ARS') > 0 || parseMoneyInt(c.listaUSD, 'USD') > 0 || parseMoneyInt(c.precio, 'ARS') > 0).length;
    console.log('[SMG Catálogo]', list.length, 'unidades leídas de catalogo,', withPrice, 'con precio.');
    const sig = JSON.stringify(list.map(c => [c.id, c.estado, c.foto && c.foto.length, c.nfotos, c.titulo, c.anio, c.km, c.etiqueta, c.extra, c.categoria, c.orden, c.precioVenta, c.moneda, c.listaARS, c.listaUSD, c.precio]));
    if (sig === lastSig && rendered) return;
    lastSig = sig; rendered = true;
    wrap.innerHTML = list.map(card).join('');
    document.body.classList.remove('cat-loading');
    if (window.SMGCatalog) window.SMGCatalog.refresh();
    if (window.SMGPublicCotizador) window.SMGPublicCotizador.setVehicles(list);
    observeGalleries();
    // compatibilidad: documentos viejos con la galería embebida
    list.forEach(c => { if (Array.isArray(c.imagenes) && c.imagenes.length > 1) { const a = wrap.querySelector('.car[data-id="' + c.id + '"]'); if (a) upgrade(a, c.imagenes); } });
  }

  (async function () {
    const timer = setTimeout(showError, 12000);
    try {
      const [{ initializeApp }, fs] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-firestore.js')]);
      const app = initializeApp(cfg);
      let db;
      try { db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
      catch (e) { db = fs.getFirestore(app); }
      galFetch = async id => { const s = await fs.getDoc(fs.doc(db, 'galeria', id)); return s.exists() ? s.data().imagenes : null; };
      fs.onSnapshot(fs.collection(db, 'catalogo'), snap => {
        if (snap.empty && snap.metadata.fromCache) return; // caché vacía: esperar al servidor
        clearTimeout(timer);
        const list = snap.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => (a.orden || 0) - (b.orden || 0));
        render(list);
      }, err => { console.warn('Catálogo en vivo no disponible.', err); clearTimeout(timer); showError(); });
    } catch (e) { console.warn('Firebase no pudo cargarse.', e); clearTimeout(timer); showError(); }
  })();
})();
