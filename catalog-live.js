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

  const COT_RATES = { uva: 25, fijo: 55 };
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
  function calcPublicQuote(price, pctDown, mod, plazo) {
    const safeDown = Math.max(50, Math.min(90, Number(pctDown) || 50));
    const anticipo = Math.round(price * (safeDown / 100));
    const saldo = Math.max(0, price - anticipo);
    const rateAnnual = COT_RATES[mod] || COT_RATES.uva;
    const pctTotal = rateAnnual * (plazo / 12);
    const cuota = Math.round((saldo * (1 + pctTotal / 100)) / plazo);
    return { safeDown, anticipo, saldo, cuota, pctTotal };
  }
  function buildCardWaUrl(title, price, cur, mod, q, plazo) {
    if (!(price > 0)) {
      return 'https://wa.me/5493815847982?text=' + encodeURIComponent('Hola SMG Automotores, quiero consultar por el ' + title);
    }
    const modLabel = mod === 'fijo' ? 'FIJO (55% anual)' : 'UVA (25% anual)';
    const msg = [
      `Hola SMG Automotores, quiero consultar por el ${title}.`,
      `• Precio: ${fmtMoney(price, cur)}`,
      `• Modalidad: ${modLabel}`,
      `• Anticipo (${q.safeDown}%): ${fmtMoney(q.anticipo, cur)}`,
      `• Saldo estimado: ${fmtMoney(q.saldo, cur)}`,
      `• Plazo: ${plazo} cuotas orientativas de ${fmtMoney(q.cuota, cur)}`
    ].join('\n');
    return 'https://wa.me/5493815847982?text=' + encodeURIComponent(msg);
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

    let cotHtml = '<p class="car__cot-empty">Financiación UVA o Fija · Anticipo desde 50%</p>';
    let waHref = buildCardWaUrl(c.titulo || '', 0, currency, 'uva', null, 24);
    if (rawPrice > 0) {
      const defMod = 'uva', defDown = 50, defPlazo = 24;
      const q = calcPublicQuote(rawPrice, defDown, defMod, defPlazo);
      waHref = buildCardWaUrl(c.titulo || '', rawPrice, currency, defMod, q, defPlazo);
      cotHtml = `<div class="car__cot" data-mod="${defMod}" data-down="${defDown}" data-plazo="${defPlazo}">
        <div class="car__cot-top">
          <strong class="car__cot-price">${fmtMoney(rawPrice, currency)}</strong>
          <span class="car__cot-min">Anticipo mín. 50%</span>
        </div>
        <div class="car__cot-row">
          <div class="car__cot-mods" role="group" aria-label="Modalidad">
            <button type="button" class="car__cot-mode is-on" data-mod="uva">UVA</button>
            <button type="button" class="car__cot-mode" data-mod="fijo">FIJO</button>
          </div>
          <select class="car__cot-plazo" aria-label="Plazo en cuotas">
            <option value="12">12 ctas</option>
            <option value="18">18 ctas</option>
            <option value="24" selected>24 ctas</option>
            <option value="36">36 ctas</option>
            <option value="42">42 ctas</option>
          </select>
        </div>
        <label class="car__cot-slider-lbl">
          <span>Anticipo <b class="car__cot-pct">${defDown}%</b> (<b class="car__cot-ant">${fmtMoney(q.anticipo, currency)}</b>)</span>
          <input type="range" class="car__cot-range" min="50" max="90" step="5" value="${defDown}">
        </label>
        <div class="car__cot-res">
          <span>Saldo: <b class="car__cot-saldo">${fmtMoney(q.saldo, currency)}</b></span>
          <span>Cuota: <b class="car__cot-cuota">${fmtMoney(q.cuota, currency)}</b></span>
        </div>
      </div>`;
    }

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
          ${cotHtml}
          <a class="btn btn--red btn--block btn--wa" target="_blank" rel="noopener" href="${waHref}">Consultar</a>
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

  function syncCardQuote(art) {
    const cot = art.querySelector('.car__cot'); if (!cot) return;
    const price = Number(art.dataset.value) || 0;
    if (!(price > 0)) return;
    const cur = art.dataset.currency || 'ARS';
    const mod = cot.dataset.mod || 'uva';
    const down = Number(cot.dataset.down) || 50;
    const plazo = Number(cot.dataset.plazo) || 24;
    const q = calcPublicQuote(price, down, mod, plazo);
    const pctEl = cot.querySelector('.car__cot-pct'); if (pctEl) pctEl.textContent = q.safeDown + '%';
    const antEl = cot.querySelector('.car__cot-ant'); if (antEl) antEl.textContent = fmtMoney(q.anticipo, cur);
    const salEl = cot.querySelector('.car__cot-saldo'); if (salEl) salEl.textContent = fmtMoney(q.saldo, cur);
    const cuoEl = cot.querySelector('.car__cot-cuota'); if (cuoEl) cuoEl.textContent = fmtMoney(q.cuota, cur);
    const waBtn = art.querySelector('.btn--wa');
    const title = (art.querySelector('h3') && art.querySelector('h3').textContent) || art.dataset.name || '';
    if (waBtn) waBtn.href = buildCardWaUrl(title, price, cur, mod, q, plazo);
  }
  wrap.addEventListener('click', e => {
    const mBtn = e.target.closest('.car__cot-mode');
    if (!mBtn) return;
    const cot = mBtn.closest('.car__cot'), art = mBtn.closest('.car[data-id]');
    if (!cot || !art) return;
    cot.dataset.mod = mBtn.dataset.mod || 'uva';
    cot.querySelectorAll('.car__cot-mode').forEach(b => b.classList.toggle('is-on', b === mBtn));
    syncCardQuote(art);
  });
  wrap.addEventListener('input', e => {
    if (!e.target.classList.contains('car__cot-range')) return;
    const cot = e.target.closest('.car__cot'), art = e.target.closest('.car[data-id]');
    if (!cot || !art) return;
    cot.dataset.down = Math.max(50, Math.min(90, Number(e.target.value) || 50));
    syncCardQuote(art);
  });
  wrap.addEventListener('change', e => {
    if (!e.target.classList.contains('car__cot-plazo')) return;
    const cot = e.target.closest('.car__cot'), art = e.target.closest('.car[data-id]');
    if (!cot || !art) return;
    cot.dataset.plazo = Number(e.target.value) || 24;
    syncCardQuote(art);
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
