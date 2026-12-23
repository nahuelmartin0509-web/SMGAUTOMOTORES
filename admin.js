/* SMG Automotores · Panel Staff (UI). Los datos se leen/escriben SOLO vía window.SMGData (admin-data.js). */
(function () {
  'use strict';
  const { Auth, Db, isoDate, addDays } = window.SMGData;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ---------- catálogos ---------- */
  const ESTADOS = { disponible: 'Disponible', senado: 'Señado / Reservado', taller: 'En Taller', vendido: 'Vendido / Entregado' };
  const ORIGEN = { propio: 'Propio / Agencia', consignacion: 'Consignación' };
  const RES_ESTADOS = { esperando_credito: 'Esperando crédito', esperando_transferencia: 'Esperando transferencia', listo_entrega: 'Listo para entregar' };
  const DOCS = [
    ['titulo', 'Título'], ['cedula', 'Cédula'], ['f08', 'Formulario 08'],
    ['f12', 'Verificación Policial F12'], ['informe', 'Informe de dominio'], ['informeMulta', 'Informe de multa'],
    ['duplicado', 'Duplicado'], ['manuales', 'Manuales']
  ];
  const DOC_FILES = ['titulo', 'informe', 'informeMulta']; // documentos que admiten adjuntar PDF / PNG / JPG
  const DOC_LABEL = Object.fromEntries(DOCS);
  const PAGAN = { agencia: 'Agencia', cliente: 'Cliente', titular: 'Titular (consignante)' };
  const CATEGORIAS = { sedan: 'Sedán', hatchback: 'Hatchback', suv: 'SUV', pickup: 'Pick-up / 4x4', utilitario: 'Utilitarios' };
  const VIEW_TITLES = { inventory: 'Inventario y Ficha 360°', ops: 'Registrar operación', debts: 'Deudas y Cuentas Corrientes', cotizador: 'Cotizador de Financiación', data: 'Datos / Firebase' };

  const S = { user: null, vehicles: [], reservations: [], receivables: [], settings: { tc: 1400 }, view: 'inventory', debtTab: 'cobrar', drawer: null, modalSubmit: null, cot: { custom: {} } };
  const isAdmin = () => !!S.user && S.user.role === 'admin';

  /* ---------- formato ---------- */
  const nf = new Intl.NumberFormat('es-AR');
  const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const ars = n => '$ ' + nf.format(Math.round(n || 0));
  const usd = n => 'US$ ' + nf.format(Math.round(n || 0));
  const cash = (n, mon) => (mon === 'USD' ? usd(n) : ars(n));
  const tc = () => S.settings.tc || 1;
  const toUSD = (a, u) => num(u) + num(a) / tc();
  const fmtDate = iso => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const daysTo = iso => Math.round((new Date(iso + 'T00:00:00') - today0()) / 864e5);
  const addMonth = iso => { const d = new Date((iso || isoDate(new Date())) + 'T00:00:00'); d.setMonth(d.getMonth() + 1); return isoDate(d); };
  const moneyPair = (a, u) => {
    const hasU = num(u) > 0, hasA = num(a) > 0;
    if (hasU && hasA) return `${usd(u)}<span class="t2">${ars(a)}</span>`;
    if (hasU) return usd(u);
    if (hasA) return ars(a);
    return '—';
  };
  const dueBadge = (iso, active = true) => {
    if (!iso) return '<span class="b">Sin fecha</span>';
    if (!active) return fmtDate(iso);
    const d = daysTo(iso);
    if (d < 0) return `<span class="b b--red">Vencida hace ${-d} d</span><span class="t2">${fmtDate(iso)}</span>`;
    if (d === 0) return `<span class="b b--amber">Vence hoy</span><span class="t2">${fmtDate(iso)}</span>`;
    if (d <= 7) return `<span class="b b--amber">Vence en ${d} d</span><span class="t2">${fmtDate(iso)}</span>`;
    return `<span class="b b--ok">En ${d} d</span><span class="t2">${fmtDate(iso)}</span>`;
  };
  const label = v => [v.marca, v.modelo, v.version].filter(Boolean).join(' ');
  const vById = id => S.vehicles.find(v => v.id === id);
  const docsDone = v => DOCS.filter(([k]) => v.docs && v.docs[k]).length;
  const docsMissing = v => DOCS.filter(([k]) => !(v.docs && v.docs[k])).map(([, l]) => l);
  const debtOf = v => num(v.deudaPatentes && v.deudaPatentes.monto) + num(v.deudaMultas && v.deudaMultas.monto);
  const saldo = c => {
    const cuota = num(c.montoCuota) || (c.cuotasTotal ? num(c.total) / c.cuotasTotal : 0);
    return Math.max(0, num(c.total) - num(c.cuotasPagadas) * cuota);
  };

  function toast(msg, ok) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('ok', !!ok); t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- helpers de formulario ---------- */
  const fld = (lab, name, val, type = 'text', extra = '') =>
    `<label class="f"><span>${lab}</span><input type="${type}" name="${name}" value="${esc(val)}" ${type === 'number' ? 'step="any" min="0"' : ''} ${extra}></label>`;
  const opts = (map, val) => Object.entries(map).map(([k, l]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${l}</option>`).join('');
  const sel = (lab, name, map, val, extra = '') => `<label class="f"><span>${lab}</span><select name="${name}" ${extra}>${opts(map, val)}</select></label>`;
  const chk = (lab, name, on) => `<label class="f f--chk"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span>${lab}</span></label>`;
  const monSel = (name, val) => `<select name="${name}"><option value="ARS" ${val === 'ARS' ? 'selected' : ''}>ARS</option><option value="USD" ${val === 'USD' ? 'selected' : ''}>USD</option></select>`;

  function setPath(obj, path, val) {
    const ks = path.split('.'); let o = obj;
    ks.slice(0, -1).forEach(k => { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; });
    o[ks[ks.length - 1]] = val;
  }
  function collect(form, base) {
    const out = clone(base);
    [...form.elements].forEach(el => {
      if (!el.name || el.disabled) return;
      let val;
      if (el.type === 'checkbox') val = el.checked;
      else if (el.type === 'number') val = num(el.value);
      else val = el.value.trim ? el.value.trim() : el.value;
      setPath(out, el.name, val);
    });
    return out;
  }

  /* ---------- carga y render ---------- */
  async function load() {
    const [v, r, c, s] = await Promise.all([Db.list('vehicles'), Db.list('reservations'), Db.list('receivables'), Db.getSettings()]);
    Object.assign(S, { vehicles: v, reservations: r, receivables: c, settings: s });
    if (S.user) renderAll();
  }
  function renderAll() {
    $('#tcInput').value = S.settings.tc;
    renderInventory(); renderOps(); renderDebts(); renderCotizador(); renderData();
  }

  /* ===== VISTA 1: INVENTARIO ===== */
  function renderInventory() {
    const now = new Date();
    const stock = S.vehicles.filter(v => v.estado !== 'vendido').length;
    const taller = S.vehicles.filter(v => v.estado === 'taller').length;
    const sen = S.vehicles.filter(v => v.estado === 'senado').length;
    const vend = S.vehicles.filter(v => {
      if (v.estado !== 'vendido' || !v.fechaVenta) return false;
      const d = new Date(v.fechaVenta + 'T00:00:00');
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
    $('#kpis').innerHTML =
      `<div class="kpi kpi--g"><small>Total en stock</small><strong>${stock}</strong><em>disponibles + señados + taller</em></div>
       <div class="kpi kpi--k"><small>En preparación / taller</small><strong>${taller}</strong><em>en alistamiento</em></div>
       <div class="kpi kpi--y"><small>Señados</small><strong>${sen}</strong><em>reservas activas</em></div>
       <div class="kpi"><small>Vendidos en el mes</small><strong>${vend}</strong><em>${now.toLocaleString('es-AR', { month: 'long', year: 'numeric' })}</em></div>`;

    const q = $('#invSearch').value.trim().toLowerCase(), e = $('#invEstado').value, o = $('#invOrigen').value;
    const list = S.vehicles.filter(v =>
      (!e || v.estado === e) && (!o || v.origen === o) &&
      (!q || [v.dominio, v.marca, v.modelo, v.version, v.anio, v.color].join(' ').toLowerCase().includes(q)));
    $('#invBody').innerHTML = list.map(v => {
      const dn = docsDone(v), pct = Math.round(dn / DOCS.length * 100), debt = debtOf(v);
      return `<tr class="click" data-id="${v.id}">
        <td><span class="t1">${esc(label(v))}</span><span class="t2">${esc(v.dominio)}${v.color ? ' · ' + esc(v.color) : ''}</span></td>
        <td>${esc(v.anio)}</td><td class="num">${nf.format(v.km || 0)} km</td>
        <td>${ORIGEN[v.origen] || '—'}${v.origen === 'consignacion' && v.consignante ? `<span class="t2">${esc(v.consignante)}</span>` : ''}</td>
        <td><span class="b b--${v.estado}">${ESTADOS[v.estado] || v.estado}</span></td>
        <td class="num">${moneyPair(v.listaARS, v.listaUSD)}</td>
        <td><div class="prog ${pct < 60 ? 'low' : ''}" style="--p:${pct}%"><i></i>${dn}/${DOCS.length}</div></td>
        <td>${debt ? `<span class="b b--red">${ars(debt)}</span>` : '<span class="b b--ok">Sin deudas</span>'}</td>
        <td class="col-act admin-only"><button type="button" class="btn-trash" data-act="del-veh" title="Eliminar vehículo" aria-label="Eliminar ${esc(label(v))}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg></button></td>
      </tr>`;
    }).join('');
    $('#invEmpty').hidden = list.length > 0;
  }

  /* ----- Ficha 360° ----- */
  function openDrawer(id) {
    const isNew = !id;
    const v = isNew ? Db.newVehicle() : clone(vById(id));
    if (!v) return;
    // Fotos: los autos nuevos guardan la galería en `fotos/{id}` (se pide al abrir la ficha). Los viejos aún pueden traerla embebida.
    const legacyImgs = Array.isArray(v.imagenes) && v.imagenes.length;
    const imgs = legacyImgs ? v.imagenes.slice() : (v.foto ? [v.foto] : []);
    const needFotos = !isNew && !legacyImgs && num(v.nfotos) > 0;
    // Gastos por unidad: filas {concepto, detalle, valor, moneda}. Si el auto solo tenía los totales viejos, se migran a una fila.
    let gastos = Array.isArray(v.gastosItems) ? clone(v.gastosItems) : [];
    if (!gastos.length) {
      if (num(v.gastosARS)) gastos.push({ concepto: 'GASTOS DE ALISTAMIENTO', detalle: 'Total cargado antes del detalle por ítem', valor: num(v.gastosARS), moneda: 'ARS' });
      if (num(v.gastosUSD)) gastos.push({ concepto: 'GASTOS DE ALISTAMIENTO', detalle: 'Total cargado antes del detalle por ítem', valor: num(v.gastosUSD), moneda: 'USD' });
    }
    // Comprobantes adjuntos (solo metadatos; el contenido está en la colección `archivos` y se pide al abrirlo)
    const files = {};
    DOC_FILES.forEach(k => { if (v.archivos && v.archivos[k]) files[k] = Object.assign({}, v.archivos[k]); });
    S.drawer = { isNew, base: v, imgs, busy: needFotos, fotosFailed: false, gastos, files, removed: [] };
    $('#drEyebrow').textContent = isNew ? 'Nuevo ingreso' : 'Ficha 360°';
    $('#drTitle').textContent = isNew ? 'Alta de vehículo' : `${label(v)} · ${v.dominio || 'sin dominio'}`;
    $('#drDelete').hidden = isNew || !isAdmin();
    $('#drBody').innerHTML = drawerHTML(v, isNew);
    $$('#drTabs .tab').forEach(t => t.classList.toggle('is-active', t.dataset.pane === 'tec'));
    $$('#drBody .pane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === 'tec'));
    $('#scrim').hidden = false;
    $('#drawer').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false');
    updateProfit(); toggleConsig(); renderThumbs(); renderGastos(); renderDocFiles();
    if (needFotos) loadFotos(S.drawer);
  }
  /** Trae la galería completa del vehículo (documento aparte). Si falla, NO se tocan las fotos al guardar. */
  async function loadFotos(d) {
    try {
      const g = await Db.getFotos(d.base.id);
      if (S.drawer !== d) return;
      if (g && g.length) d.imgs = g;
      else if (num(d.base.nfotos) > 1) d.fotosFailed = true;
    } catch (err) { console.error(err); if (S.drawer === d) { d.fotosFailed = true; toast('No se pudieron cargar las fotos de este vehículo.'); } }
    if (S.drawer !== d) return;
    d.busy = false; renderThumbs();
  }
  function closeDrawer() {
    $('#drawer').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true');
    if ($('#modal').hidden) $('#scrim').hidden = true;
    S.drawer = null;
  }
  function drawerHTML(v, isNew) {
    const adm = isAdmin();
    const activeRes = S.reservations.find(r => r.vehicleId === v.id && r.estado !== 'entregado');
    const pat = v.deudaPatentes || { monto: 0, paga: 'agencia' }, mul = v.deudaMultas || { monto: 0, paga: 'agencia' };
    return `
    <div class="pane is-active" data-pane="tec">
      ${activeRes ? `<div class="alert-res">${tipoOf(activeRes) === 'operacion' ? 'Operación en curso' : (tipoOf(activeRes) === 'reserva' ? 'Reservado' : 'Señado')} por <b>${esc(activeRes.cliente)}</b> · ${activeRes.vencimiento ? 'vence / entrega ' + fmtDate(activeRes.vencimiento) : 'activa'}.</div>` : ''}
      <div class="sub">Identificación</div>
      <div class="row2">${fld('Dominio (Patente)', 'dominio', v.dominio, 'text', 'style="text-transform:uppercase" placeholder="AB 123 CD"')}${fld('Marca', 'marca', v.marca, 'text', 'required')}</div>
      <div class="row2">${fld('Modelo', 'modelo', v.modelo, 'text', 'required')}${fld('Versión', 'version', v.version)}</div>
      <div class="row3">${fld('Año', 'anio', v.anio, 'number')}${fld('Kilometraje', 'km', v.km, 'number')}${fld('Color', 'color', v.color)}</div>
      <div class="row2">${fld('Chasis', 'chasis', v.chasis)}${fld('Motor', 'motor', v.motor)}</div>
      <div class="sub">Estado y ubicación</div>
      <div class="row2">${sel('Estado', 'estado', ESTADOS, v.estado)}${sel('Origen', 'origen', ORIGEN, v.origen)}</div>
      <div id="consigBox">${fld('Titular / Consignante', 'consignante', v.consignante)}</div>
      <div class="row2">${fld('Ubicación física', 'ubicacion', v.ubicacion, 'text', 'placeholder="Salón, playa, taller…"')}${fld('Fecha de ingreso', 'fechaIngreso', v.fechaIngreso, 'date')}</div>
      ${chk('Cuenta con 2da llave', 'segundaLlave', v.segundaLlave)}
      <div class="sub" style="margin-top:1.2rem">Publicación en el sitio web</div>
      <p class="note" style="margin:-.4rem 0 .8rem">index.html muestra los autos <b>Disponibles</b> y los <b>Señados</b> (con cartel "Reservado"). En Taller y Vendidos se ocultan.</p>
      <div class="row3">${sel('Categoría', 'categoria', CATEGORIAS, v.categoria || 'sedan')}${fld('Etiqueta en la foto', 'etiqueta', v.etiqueta, 'text', 'placeholder="Ej: 0km, Destacado"')}${fld('Detalle destacado', 'extra', v.extra, 'text', 'placeholder="Ej: GNC de 5ta"')}</div>
      <div class="sub" style="margin-top:1.2rem">Fotos (galería)</div>
      <div class="photo-bar">
        <input type="file" id="fotoFile" accept="image/*" multiple hidden>
        <button type="button" class="btn btn--outline btn--sm" id="fotoPick">Subir fotos</button>
        <span class="note" id="fotoNote"></span>
      </div>
      <div class="thumbs" id="thumbs"></div>
    </div>

    <div class="pane" data-pane="pre">
      <div class="sub">Precio de lista público</div>
      <div class="row2">${fld('Lista · USD', 'listaUSD', v.listaUSD, 'number')}${fld('Lista · ARS', 'listaARS', v.listaARS, 'number')}</div>
      <div class="sub">Precio mínimo de contado</div>
      <div class="row2">${fld('Mínimo · USD', 'minUSD', v.minUSD, 'number')}${fld('Mínimo · ARS', 'minARS', v.minARS, 'number')}</div>
      <div class="sub">Costos y gastos de la unidad</div>
      <div id="gastosBox"></div>
      ${adm ? `
      <div class="sub">Costo de toma (solo Administrador)</div>
      <div class="row3">${fld('Costo · USD', 'costoUSD', v.costoUSD, 'number')}${fld('Costo · ARS', 'costoARS', v.costoARS, 'number')}${fld('Venta final · USD', 'precioVentaUSD', v.precioVentaUSD, 'number')}</div>
      <div class="profit" id="profitBox"></div>` : `<p class="note">Costo de toma y ganancia neta: solo visibles para Administrador.</p>`}
      <p class="note">Tipo de cambio de referencia: 1 USD = ${ars(tc())}.</p>
    </div>

    <div class="pane" data-pane="doc">
      <div class="sub">Checklist de documentación</div>
      ${DOCS.map(([k, l]) => chk(l, 'docs.' + k, v.docs && v.docs[k]) + (DOC_FILES.includes(k) ? `<div class="docfile" data-tipo="${k}"></div>` : '')).join('')}
      <div class="sub" style="margin-top:1.2rem">Deudas</div>
      <div class="debt-box">
        <div class="row2">${fld('Deuda de patentes (Rentas) · ARS', 'deudaPatentes.monto', pat.monto, 'number')}${sel('¿Quién abona?', 'deudaPatentes.paga', PAGAN, pat.paga)}</div>
      </div>
      <div class="debt-box">
        <div class="row2">${fld('Deuda de multas · ARS', 'deudaMultas.monto', mul.monto, 'number')}${sel('¿Quién abona?', 'deudaMultas.paga', PAGAN, mul.paga)}</div>
      </div>
    </div>`;
  }
  function toggleConsig() {
    const f = $('#vForm'); if (!f.elements.origen) return;
    $('#consigBox').hidden = f.elements.origen.value !== 'consignacion';
  }
  function updateProfit() {
    const box = $('#profitBox'); if (!box) return;
    const els = $('#vForm').elements, g = n => num(els[n] && els[n].value);
    const lista = g('listaUSD') + g('listaARS') / tc(), min = g('minUSD') + g('minARS') / tc();
    const gt = gastosTotals(S.drawer && S.drawer.gastos);
    const gastos = gt.usd + gt.ars / tc(), costo = g('costoUSD') + g('costoARS') / tc(), venta = g('precioVentaUSD');
    const cl = n => n >= 0 ? 'pos' : 'neg';
    const gl = lista - costo - gastos, gm = min - costo - gastos, gr = venta - costo - gastos;
    const cons = els.origen && els.origen.value === 'consignacion';
    box.innerHTML = `<h4>Rentabilidad (USD · TC ${nf.format(tc())})</h4>
      <div><span>Costo de toma + gastos</span><span>${usd(costo + gastos)}</span></div>
      <div><span>Ganancia sobre precio de lista</span><span class="${cl(gl)}">${usd(gl)}</span></div>
      <div><span>Ganancia sobre precio mínimo</span><span class="${cl(gm)}">${usd(gm)}</span></div>
      <div class="big"><span>${venta ? 'Ganancia neta real' : 'Ganancia neta real (sin venta aún)'}</span><span class="${venta ? cl(gr) : ''}">${venta ? usd(gr) : '—'}</span></div>
      ${cons ? '<div><span style="color:#9a9aa2;font-size:.8rem">Consignación: cargá costo 0 y el resultado equivale a la comisión.</span></div>' : ''}`;
  }
  /* ----- Galería de fotos (máx. 8, comprimidas en el navegador y guardadas como dataURL en Firestore) ----- */
  const MAX_FOTOS = 8, MAX_W = 1000, FOTO_BUDGET = 95000; // ~70 KB binarios por foto => 8 fotos < 800 KB (límite Firestore: 1 MB por documento)
  function renderThumbs() {
    if (!S.drawer) return;
    const imgs = S.drawer.imgs;
    $('#thumbs').innerHTML = imgs.map((src, i) => `
      <div class="thumb ${i === 0 ? 'is-cover' : ''}" data-i="${i}">
        <img src="${esc(src)}" alt="Foto ${i + 1}">
        ${i === 0 ? '<span class="thumb__cover">Portada</span>' : '<button type="button" class="thumb__make" data-act="cover" title="Usar como portada">Hacer portada</button>'}
        <button type="button" class="thumb__x" data-act="del" aria-label="Eliminar foto" title="Eliminar">×</button>
      </div>`).join('');
    $('#fotoNote').textContent = S.drawer.busy && !imgs.length ? 'Cargando fotos…'
      : S.drawer.fotosFailed ? 'No se pudo cargar la galería: las fotos no se modificarán al guardar.'
      : imgs.length
      ? `${imgs.length} de ${MAX_FOTOS} fotos. La primera es la portada en la web. Se guardan al presionar "Guardar cambios".`
      : 'Sin fotos: en la web se mostrará el logo.';
    $('#fotoPick').disabled = imgs.length >= MAX_FOTOS || S.drawer.busy || S.drawer.fotosFailed;
  }
  /** Redimensiona a máx. 1000 px de ancho y comprime a JPEG (calidad inicial 0.75); si pesa de más, baja calidad y luego tamaño. */
  function resizeImage(file, maxW = MAX_W, budget = FOTO_BUDGET) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        let w = Math.min(img.width, maxW), q = 0.75, out;
        for (let n = 0; n < 12; n++) {
          const c = document.createElement('canvas');
          c.width = Math.round(w); c.height = Math.round(img.height * (w / img.width));
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', q);
          if (out.length <= budget) break;
          if (q > 0.5) q -= 0.08; else w *= 0.88;
        }
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }
  async function addFotos(files) {
    const d = S.drawer; if (!d) return;
    const free = MAX_FOTOS - d.imgs.length;
    const list = [...files].filter(f => /^image\//.test(f.type));
    if (!list.length) return;
    if (list.length > free) toast(`Máximo ${MAX_FOTOS} fotos por vehículo: se agregan ${Math.max(free, 0)}.`);
    d.busy = true; renderThumbs();
    $('#fotoNote').textContent = 'Comprimiendo fotos…';
    try {
      for (const f of list.slice(0, Math.max(free, 0))) {
        const data = await resizeImage(f);
        if (S.drawer !== d) return; // se cerró la ficha mientras tanto
        d.imgs.push(data);
      }
    } catch (err) { toast('No se pudo procesar una de las imágenes.'); }
    d.busy = false; renderThumbs();
  }
  /* ----- Costos y gastos por unidad ----- */
  const GASTO_SUGERIDOS = ['DETAILING', 'CHAPA Y PINTURA', 'MECÁNICA', 'SERVICE', 'NEUMÁTICOS', 'LAVADO', 'GESTORÍA', 'PATENTES', 'MULTAS', 'GRABADO DE CRISTALES', 'TAPICERÍA', 'ELECTRICIDAD'];
  function gastosTotals(list) {
    const t = { ars: 0, usd: 0 };
    (list || []).forEach(g => { if (g.moneda === 'USD') t.usd += num(g.valor); else t.ars += num(g.valor); });
    return t;
  }
  function gastosTotalHTML() {
    const t = gastosTotals(S.drawer && S.drawer.gastos), eq = t.usd + t.ars / tc();
    const parts = [];
    if (t.usd) parts.push(usd(t.usd));
    if (t.ars) parts.push(ars(t.ars));
    return `<span>Total de gastos</span><b>${parts.length ? parts.join(' + ') : '—'}</b>${t.usd && t.ars ? `<small>≈ ${usd(eq)}</small>` : ''}`;
  }
  function renderGastos() {
    const box = $('#gastosBox'); if (!box || !S.drawer) return;
    const rows = S.drawer.gastos.map((g, i) => `
      <div class="grow" data-i="${i}">
        <input class="g-concepto" data-k="concepto" list="gConceptos" placeholder="Ej: DETAILING" value="${esc(g.concepto)}" aria-label="Concepto">
        <input data-k="detalle" placeholder="Descripción o nota del trabajo" value="${esc(g.detalle)}" aria-label="Detalles">
        <input data-k="valor" type="number" step="any" min="0" placeholder="0" value="${g.valor === 0 || g.valor === '' ? '' : esc(g.valor)}" aria-label="Valor">
        <select data-k="moneda" aria-label="Moneda"><option value="ARS" ${g.moneda === 'USD' ? '' : 'selected'}>ARS</option><option value="USD" ${g.moneda === 'USD' ? 'selected' : ''}>USD</option></select>
        <button type="button" class="grow__x" data-act="gdel" aria-label="Eliminar gasto" title="Eliminar">×</button>
      </div>`).join('');
    box.innerHTML = `
      <datalist id="gConceptos">${GASTO_SUGERIDOS.map(c => `<option value="${c}">`).join('')}</datalist>
      <div class="ghead"><span>Concepto</span><span>Detalles</span><span>Valor</span><span>Mon.</span><span></span></div>
      ${rows || '<p class="note" style="margin:.2rem 0 .6rem">Todavía no hay gastos cargados para esta unidad.</p>'}
      <div class="gfoot"><button type="button" class="btn btn--outline btn--sm" data-act="gadd">+ Agregar gasto</button><div class="gtotal" id="gTotal">${gastosTotalHTML()}</div></div>`;
  }

  /* ----- Comprobantes adjuntos (Título, Informe de dominio, Informe de multa) ----- */
  const FILE_MAX_CHARS = 950000; // ~700 KB binarios: Firestore limita cada documento a 1 MB
  const fmtSize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  function renderDocFiles() {
    if (!S.drawer) return;
    $$('#drBody .docfile').forEach(box => {
      const k = box.dataset.tipo, f = S.drawer.files[k];
      box.innerHTML = f
        ? `<span class="docfile__name" title="${esc(f.nombre)}"><b>${/pdf/i.test(f.mime) ? 'PDF' : 'IMG'}</b> ${esc(f.nombre)} <small>· ${fmtSize(f.size)}${f.data ? ' · sin guardar' : ''}</small></span>
           <button type="button" class="link" data-fa="view" data-k="${k}">Ver</button>
           <button type="button" class="link" data-fa="pick" data-k="${k}">Reemplazar</button>
           <button type="button" class="link link--mut" data-fa="del" data-k="${k}">Quitar</button>`
        : `<button type="button" class="btn btn--outline btn--sm" data-fa="pick" data-k="${k}">Adjuntar ${esc(DOC_LABEL[k].toLowerCase())}</button><small>PDF, PNG o JPG</small>`;
    });
  }
  const readAsDataURL = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('read')); r.readAsDataURL(file); });
  async function attachFile(k, file) {
    const d = S.drawer; if (!d || !file) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const isImg = /^image\/(png|jpe?g)$/i.test(file.type) || /\.(png|jpe?g)$/i.test(file.name);
    if (!isPdf && !isImg) { toast('Formato no permitido. Usá PDF, PNG o JPG.'); return; }
    try {
      let data, mime;
      if (isPdf) {
        data = await readAsDataURL(file); mime = 'application/pdf';
        if (data.length > FILE_MAX_CHARS) { toast(`El PDF pesa ${fmtSize(file.size)}. El máximo es ~700 KB: comprimilo o adjuntá una foto.`); return; }
      } else {
        data = await resizeImage(file, 1600, FILE_MAX_CHARS - 20000); mime = 'image/jpeg'; // imágenes: se comprimen automáticamente
      }
      if (S.drawer !== d) return;
      d.files[k] = { nombre: file.name, mime, size: Math.round(data.length * 0.75), fecha: isoDate(new Date()), data };
      const cb = $('#vForm').elements['docs.' + k]; if (cb) cb.checked = true; // al adjuntar, el ítem queda tildado
      renderDocFiles();
      toast('Archivo listo. Se guarda al presionar "Guardar cambios".', true);
    } catch (err) { console.error(err); toast('No se pudo procesar el archivo.'); }
  }
  async function viewFile(k) {
    const d = S.drawer, f = d && d.files[k]; if (!f) return;
    const w = window.open('', '_blank'); // se abre sincrónicamente para evitar el bloqueador de ventanas
    try {
      let data = f.data;
      if (!data) { const a = await Db.getArchivo(d.base.id, k); data = a && a.data; }
      if (!data) throw new Error('vacío');
      const [head, b64] = data.split(','), mime = (head.match(/:(.*?);/) || [])[1] || f.mime;
      const bin = atob(b64), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: mime }));
      if (w) w.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) { console.error(err); if (w) w.close(); toast('No se pudo abrir el archivo.'); }
  }
  function removeFile(k) {
    const d = S.drawer; if (!d || !d.files[k]) return;
    if (!d.files[k].data && !d.removed.includes(k)) d.removed.push(k); // ya estaba guardado: se borra al guardar
    delete d.files[k];
    renderDocFiles();
  }

  /** Miniatura de portada (720 px, ~40-60 KB) para el listado del CRM y el catálogo público. Las rutas de archivo no se tocan. */
  const THUMB_BUDGET = 70000;
  function makeThumb(src) {
    return new Promise(resolve => {
      if (!src || src.indexOf('data:') !== 0 || src.length <= THUMB_BUDGET) { resolve(src || ''); return; }
      const img = new Image();
      img.onload = () => {
        let w = Math.min(img.width, 720), q = 0.72, out = src;
        for (let n = 0; n < 10; n++) {
          const c = document.createElement('canvas');
          c.width = Math.round(w); c.height = Math.round(img.height * (w / img.width));
          const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', q);
          if (out.length <= THUMB_BUDGET) break;
          if (q > 0.5) q -= 0.07; else w *= 0.85;
        }
        resolve(out);
      };
      img.onerror = () => resolve(src);
      img.src = src;
    });
  }
  /** Migración única de fotos (solo Administrador): sacarlas de los documentos principales para que todo cargue liviano. */
  async function runPhotoMigration(auto) {
    if (!isAdmin()) return;
    try {
      const n = await Db.migrateFotos(makeThumb, (i, t) => toast(`Optimizando fotos del catálogo ${i}/${t}… no cierres esta pestaña.`, true));
      if (auto) await Db.saveSettings({ fotosV2: true });
      if (n) toast(`Listo: ${n} vehículos optimizados. El catálogo y el CRM ahora cargan mucho más rápido.`, true);
      return n;
    } catch (err) {
      console.error(err);
      toast('No se pudo optimizar las fotos (' + (err.code || err.message) + '). Revisá que las reglas nuevas estén publicadas.');
      throw err;
    }
  }

  async function saveVehicle(e) {
    e.preventDefault();
    if (!S.drawer) return;
    const f = $('#vForm');
    const out = collect(f, S.drawer.base);
    out.dominio = (out.dominio || '').toUpperCase();
    if (!out.marca || !out.modelo) { toast('Completá Marca y Modelo.'); return; }
    if (out.dominio && S.vehicles.some(v => v.id !== out.id && (v.dominio || '').replace(/\s/g, '') === out.dominio.replace(/\s/g, ''))) { toast('Ya existe un vehículo con ese dominio.'); return; }
    if (out.estado === 'vendido' && !out.fechaVenta) out.fechaVenta = isoDate(new Date());
    if (out.estado !== 'vendido') out.fechaVenta = '';
    if (S.drawer.busy) { toast('Esperá: se están cargando o comprimiendo las fotos.'); return; }
    const d = S.drawer;
    if (d.fotosFailed) {
      delete out.imagenes; // galería sin cargar: no se toca lo que ya está guardado
    } else {
      const imgs = d.imgs.slice();
      if (JSON.stringify(imgs).length > 900000) { toast('Las fotos pesan demasiado para guardarse. Quitá alguna.'); return; }
      out.imagenes = imgs;                          // la galería completa va a `fotos/{id}` (y `galeria/{id}` si se publica)
      out.foto = await makeThumb(imgs[0] || '');   // en el documento del auto queda solo la portada en miniatura
      out.nfotos = imgs.length;
    }
    const wasNew = d.isNew;
    // Gastos por unidad: se guardan las filas y los totales (gastosARS / gastosUSD) dentro del documento del vehículo
    const items = d.gastos.map(g => ({ concepto: String(g.concepto || '').trim(), detalle: String(g.detalle || '').trim(), valor: num(g.valor), moneda: g.moneda === 'USD' ? 'USD' : 'ARS' }))
      .filter(g => g.concepto || g.valor);
    const gt = gastosTotals(items);
    out.gastosItems = items; out.gastosARS = gt.ars; out.gastosUSD = gt.usd;
    // Comprobantes: metadatos en el vehículo, contenido en la colección `archivos`
    out.archivos = {};
    Object.entries(d.files).forEach(([k, f]) => { out.archivos[k] = { nombre: f.nombre, mime: f.mime, size: f.size, fecha: f.fecha }; });
    let saved;
    try { saved = await Db.save('vehicles', out); }
    catch (err) { console.error(err); toast('No se pudo guardar (' + (err.code || err.message) + ').'); return; }
    try {
      for (const k of d.removed) if (!d.files[k]) await Db.removeArchivo(saved.id, k);
      for (const [k, f] of Object.entries(d.files)) {
        if (f.data) await Db.saveArchivo(saved.id, k, { nombre: f.nombre, mime: f.mime, size: f.size, fecha: f.fecha, data: f.data });
      }
    } catch (err) {
      console.error(err); closeDrawer();
      toast('El vehículo se guardó, pero falló la carga de un comprobante (' + (err.code || err.message) + ').');
      return;
    }
    closeDrawer();
    toast(wasNew ? 'Vehículo ingresado al stock.' : 'Ficha actualizada.', true);
  }
  async function deleteVehicleById(id) {
    if (!isAdmin()) return;
    const v = vById(id);
    if (!v) return;
    if (!confirm(`¿Eliminar ${label(v)} (${v.dominio || 'sin dominio'}) del sistema? Esta acción no se puede deshacer.`)) return;
    await Db.remove('vehicles', v.id);
    if (S.drawer && S.drawer.base && S.drawer.base.id === v.id) closeDrawer();
    toast('Vehículo eliminado.');
  }
  async function deleteVehicle() {
    if (!S.drawer || S.drawer.isNew) return;
    return deleteVehicleById(S.drawer.base.id);
  }

    /* ===== VISTA 2: REGISTRAR OPERACIÓN ===== */
  function payResume(r) {
    const p = r.pago || {}, out = [];
    if (p.efectivo && num(p.efectivo.monto)) out.push('Efvo ' + cash(p.efectivo.monto, p.efectivo.mon));
    if (p.transferencia && num(p.transferencia.monto)) out.push('Transf ' + cash(p.transferencia.monto, p.transferencia.mon));
    if (p.financiacion && num(p.financiacion.monto)) out.push('Financ ' + cash(p.financiacion.monto, p.financiacion.mon));
    return out.length ? out.map(x => `<span class="t2" style="color:var(--ink)">${x}</span>`).join('') : '—';
  }

  /* Tipos de registro dentro de "Registrar operación". Los registros anteriores no tienen `tipo`: eran todos señas. */
  const TIPOS = { sena: 'Seña', reserva: 'Reserva', operacion: 'Operación' };
  const TIPO_BADGE = { sena: 'b--amber', reserva: '', operacion: 'b--ok' };
  const tipoOf = r => (r && r.tipo && TIPOS[r.tipo]) ? r.tipo : 'sena';
  const ALL_RES = Object.assign({}, RES_ESTADOS, { reservada: 'Reservada' });
  const estadosFor = t => t === 'reserva'
    ? { reservada: 'Reservada', listo_entrega: RES_ESTADOS.listo_entrega }
    : RES_ESTADOS;
  function renderOps() {
    const f = $('#opsFilter').value, t = $('#opsTipo').value;
    const list = S.reservations
      .filter(r => (f === 'todas' || (f === 'entregadas' ? r.estado === 'entregado' : r.estado !== 'entregado')) && (!t || tipoOf(r) === t))
      .sort((a, b) => (a.vencimiento || '').localeCompare(b.vencimiento || ''));
    Object.keys(TIPOS).forEach(k => {
      const el = $('#cnt-' + k);
      if (el) { const n = S.reservations.filter(r => tipoOf(r) === k && r.estado !== 'entregado').length; el.textContent = n + (n === 1 ? ' activa' : ' activas'); }
    });
    $('#opsBody').innerHTML = list.map(r => {
      const v = vById(r.vehicleId), done = r.estado === 'entregado', tp = tipoOf(r);
      const est = Object.assign({}, estadosFor(tp)); if (!est[r.estado] && !done) est[r.estado] = ALL_RES[r.estado] || r.estado;
      return `<tr class="${done ? 'muted' : ''}" data-id="${r.id}">
        <td><span class="b ${TIPO_BADGE[tp]}">${TIPOS[tp]}</span></td>
        <td>${v ? `<a class="t1 link" data-open="${v.id}">${esc(label(v))}</a><span class="t2">${esc(v.dominio)}</span>` : '<span class="t2">Vehículo eliminado</span>'}</td>
        <td><span class="t1">${esc(r.cliente)}</span><span class="t2">${esc(r.telefono)}</span></td>
        <td>${esc(r.vendedor)}</td>
        <td class="num">${moneyPair(r.montoARS, r.montoUSD)}</td>
        <td>${dueBadge(r.vencimiento, !done)}</td>
        <td>${done ? '<span class="b b--vendido">Entregado</span>' :
          `<select class="inl" data-act="estado">${opts(est, r.estado)}</select>`}</td>
        <td>${r.permuta && r.permuta.activa ? `<span class="b b--amber">${r.permuta.llaveXLlave ? 'Llave x llave' : 'Permuta'}</span><span class="t2">${esc(r.permuta.descripcion)}${num(r.permuta.valorUSD) ? ' · ' + usd(r.permuta.valorUSD) : ''}</span>` : '<span class="t2">—</span>'}</td>
        <td>${payResume(r)}</td>
        <td><div class="acts">
          ${done ? '' : `<button class="link" data-act="edit">Editar</button><button class="link" data-act="deliver">Entregar</button><button class="link link--mut" data-act="cancel">Cancelar</button>`}
          ${done ? `<button class="link" data-act="edit">Ver</button>` : ''}
        </div></td>
      </tr>`;
    }).join('');
    $('#opsEmpty').hidden = list.length > 0;
  }

  function blankRes(tipo) {
    tipo = TIPOS[tipo] ? tipo : 'sena';
    return {
      tipo, vehicleId: '', cliente: '', telefono: '', vendedor: S.user ? S.user.user : '', montoARS: 0, montoUSD: 0,
      vencimiento: addDays(tipo === 'reserva' ? 3 : 7), estado: tipo === 'reserva' ? 'reservada' : 'esperando_credito', notas: '',
      permuta: { activa: false, llaveXLlave: false, descripcion: '', dominio: '', valorUSD: 0 },
      pago: { efectivo: { monto: 0, mon: 'USD' }, transferencia: { monto: 0, mon: 'USD' }, financiacion: { monto: 0, mon: 'USD', cuotas: 0, montoCuota: 0, primerVenc: '' } }
    };
  }
  /** Formulario único para los tres tipos: Seña (deja dinero), Reserva (aparta sin dinero) y Operación (venta completa). */
  function openResModal(id, tipoNuevo) {
    const base = id ? clone(S.reservations.find(r => r.id === id)) : blankRes(tipoNuevo);
    const tipo = tipoOf(base);
    const locked = base.estado === 'entregado';
    const T = {
      sena: { veh: 'Vehículo señado', venc: 'Vencimiento de la seña', nuevo: 'Nueva seña' },
      reserva: { veh: 'Vehículo reservado', venc: 'Vencimiento de la reserva', nuevo: 'Nueva reserva' },
      operacion: { veh: 'Vehículo de la operación', venc: 'Fecha prevista de entrega', nuevo: 'Crear operación' }
    }[tipo];
    const vopts = S.vehicles.filter(v => v.id === base.vehicleId || v.estado === 'disponible' || v.estado === 'taller')
      .map(v => `<option value="${v.id}" ${v.id === base.vehicleId ? 'selected' : ''}>${esc(label(v))} · ${esc(v.dominio)} (${ESTADOS[v.estado]})</option>`).join('');
    const est = Object.assign({}, estadosFor(tipo));
    if (!est[base.estado] && !locked) est[base.estado] = ALL_RES[base.estado] || base.estado;
    const estVal = locked ? Object.keys(est)[0] : base.estado;
    const withMoney = tipo !== 'reserva', withPay = tipo !== 'reserva';
    const p = base.pago, pm = base.permuta;
    const moneyLbl = tipo === 'operacion' ? 'Seña / anticipo' : 'Seña';
    const body = `
      <div class="sub">${TIPOS[tipo]}</div>
      <label class="f"><span>${T.veh}</span><select name="vehicleId" required><option value="">Seleccionar…</option>${vopts}</select></label>
      <div class="row2">${fld('Cliente', 'cliente', base.cliente, 'text', 'required')}${fld('Teléfono', 'telefono', base.telefono, 'tel')}</div>
      ${withMoney
        ? `<div class="row3">${fld('Vendedor asignado', 'vendedor', base.vendedor)}${fld(moneyLbl + ' · USD', 'montoUSD', base.montoUSD, 'number')}${fld(moneyLbl + ' · ARS', 'montoARS', base.montoARS, 'number')}</div>`
        : fld('Vendedor asignado', 'vendedor', base.vendedor)}
      <div class="row2">${fld(T.venc, 'vencimiento', base.vencimiento, 'date')}${sel('Estado', 'estado', est, estVal)}</div>
      <label class="f"><span>Notas</span><textarea name="notas" placeholder="${tipo === 'reserva' ? 'Ej: el cliente confirma el viernes' : 'Observaciones de la operación'}">${esc(base.notas || '')}</textarea></label>
      ${withPay ? `
      <div class="sub" style="margin-top:.6rem">Permuta</div>
      ${chk('Entra un auto en permuta', 'permuta.activa', pm.activa)}
      <div id="permBox" ${pm.activa ? '' : 'hidden'}>
        ${chk('Operación llave por llave', 'permuta.llaveXLlave', pm.llaveXLlave)}
        <div class="row3">${fld('Vehículo recibido', 'permuta.descripcion', pm.descripcion, 'text', 'placeholder="Marca, modelo, año"')}${fld('Dominio', 'permuta.dominio', pm.dominio)}${fld('Valor tomado · USD', 'permuta.valorUSD', pm.valorUSD, 'number')}</div>
      </div>

      <div class="sub" style="margin-top:.6rem">Desglose de pago</div>
      <div class="row3">
        <div class="f"><span>Efectivo</span><div class="cur"><input type="number" step="any" min="0" name="pago.efectivo.monto" value="${p.efectivo.monto}">${monSel('pago.efectivo.mon', p.efectivo.mon)}</div></div>
        <div class="f"><span>Transferencia</span><div class="cur"><input type="number" step="any" min="0" name="pago.transferencia.monto" value="${p.transferencia.monto}">${monSel('pago.transferencia.mon', p.transferencia.mon)}</div></div>
        <div class="f"><span>Financiación / Pagarés</span><div class="cur"><input type="number" step="any" min="0" name="pago.financiacion.monto" value="${p.financiacion.monto}">${monSel('pago.financiacion.mon', p.financiacion.mon)}</div></div>
      </div>
      <div class="row3">${fld('Cantidad de cuotas', 'pago.financiacion.cuotas', p.financiacion.cuotas, 'number')}${fld('Monto de cuota', 'pago.financiacion.montoCuota', p.financiacion.montoCuota, 'number')}${fld('1er vencimiento', 'pago.financiacion.primerVenc', p.financiacion.primerVenc, 'date')}</div>` : ''}
      ${tipo === 'operacion' && !locked ? chk('Vehículo entregado en el acto (venta directa): el auto pasa a Vendido', '_entregarYa', false) : ''}
      <p class="note">${tipo === 'reserva' ? 'La reserva aparta la unidad sin dinero: el auto pasa a Señado / Reservado hasta que venza, se cancele o se convierta en operación.'
        : 'Al marcar la operación como <b>Entregada</b>, si hay financiación se crea automáticamente la cuenta corriente en Deudas por Cobrar.'}</p>`;
    const title = id ? (locked ? `${TIPOS[tipo]} entregada` : `Editar ${TIPOS[tipo].toLowerCase()}`) : T.nuevo;
    openModal(title, body, async form => {
      const out = collect(form, base);
      const entregarYa = !!out._entregarYa; delete out._entregarYa;
      out.tipo = tipo;
      if (locked) out.estado = 'entregado';
      if (!out.vehicleId) { toast('Seleccioná un vehículo.'); return false; }
      if (tipo === 'sena' && !num(out.montoUSD) && !num(out.montoARS)) { toast('Una seña necesita un monto (USD o ARS). Si no hay dinero, usá Reserva.'); return false; }
      const veh = vById(out.vehicleId);
      const saved = await Db.save('reservations', out);
      // Libera el auto anterior si cambió
      if (base.vehicleId && base.vehicleId !== out.vehicleId) {
        const old = vById(base.vehicleId);
        if (old && old.estado === 'senado') { old.estado = 'disponible'; await Db.save('vehicles', old); }
      }
      // Seña, reserva u operación en curso => el auto pasa automáticamente a "Señado / Reservado"
      if (veh && !locked && veh.estado !== 'senado') { veh.estado = 'senado'; await Db.save('vehicles', veh); }
      if (entregarYa && !locked) { await finalizeDelivery(saved); return saved; }
      toast(id ? `${TIPOS[tipo]} actualizada.` : {
        sena: 'Seña registrada. El auto quedó como Señado.',
        reserva: 'Reserva registrada. El auto quedó como Señado / Reservado.',
        operacion: 'Operación creada. El auto queda reservado hasta la entrega.'
      }[tipo], true);
      return saved;
    });
  }

  /** Pasa la operación a "Entregado", el auto a "Vendido" y, si hay financiación, crea la cuenta corriente. */
  async function finalizeDelivery(r) {
    const v = vById(r.vehicleId);
    r.estado = 'entregado';
    await Db.save('reservations', r);
    if (v) { v.estado = 'vendido'; v.fechaVenta = isoDate(new Date()); await Db.save('vehicles', v); }
    const fin = r.pago && r.pago.financiacion;
    if (fin && num(fin.monto) > 0 && !S.receivables.some(c => c.reservaId === r.id)) {
      const n = num(fin.cuotas) || 1;
      await Db.save('receivables', {
        reservaId: r.id, cliente: r.cliente, telefono: r.telefono,
        vehiculo: v ? `${label(v)} ${v.anio} (${v.dominio})` : '', moneda: fin.mon, total: num(fin.monto),
        cuotasTotal: n, cuotasPagadas: 0, montoCuota: num(fin.montoCuota) || Math.round(num(fin.monto) / n),
        proxVenc: fin.primerVenc || addDays(30), notas: 'Generada automáticamente desde la operación.'
      });
      toast('Entregado. Se creó la cuenta corriente del cliente.', true);
    } else toast('Vehículo entregado.', true);
  }
  async function deliverRes(id) {
    const r = S.reservations.find(x => x.id === id); if (!r) return;
    const v = vById(r.vehicleId);
    if (!confirm(`¿Marcar como entregado${v ? ' el ' + label(v) : ''} a ${r.cliente}?`)) return;
    await finalizeDelivery(r);
  }
  async function cancelRes(id) {
    const r = S.reservations.find(x => x.id === id); if (!r) return;
    if (!confirm(`¿Cancelar la ${TIPOS[tipoOf(r)].toLowerCase()} de ${r.cliente}? El auto vuelve a Disponible.`)) return;
    await Db.remove('reservations', id);
    const v = vById(r.vehicleId);
    if (v && v.estado === 'senado') { v.estado = 'disponible'; await Db.save('vehicles', v); }
    toast(`${TIPOS[tipoOf(r)]} cancelada.`);
  }

  /* ===== VISTA 3: DEUDAS ===== */
  function renderDebts() {
    // --- por cobrar ---
    const rec = S.receivables.slice().sort((a, b) => (a.proxVenc || '9').localeCompare(b.proxVenc || '9'));
    const sUSD = rec.filter(c => c.moneda === 'USD').reduce((s, c) => s + saldo(c), 0);
    const sARS = rec.filter(c => c.moneda === 'ARS').reduce((s, c) => s + saldo(c), 0);
    const venc = rec.filter(c => saldo(c) > 0 && c.proxVenc && daysTo(c.proxVenc) < 0).length;
    $('#recKpis').innerHTML =
      `<div class="kpi kpi--g"><small>Saldo a cobrar · USD</small><strong>${usd(sUSD)}</strong></div>
       <div class="kpi kpi--k"><small>Saldo a cobrar · ARS</small><strong>${ars(sARS)}</strong></div>
       <div class="kpi ${venc ? '' : 'kpi--g'}"><small>Cuotas vencidas</small><strong>${venc}</strong><em>cuentas con atraso</em></div>`;
    $('#recBody').innerHTML = rec.map(c => {
      const s = saldo(c), paid = s <= 0;
      return `<tr data-id="${c.id}" class="${paid ? 'muted' : ''}">
        <td><span class="t1">${esc(c.cliente)}</span><span class="t2">${esc(c.telefono)}</span></td>
        <td>${esc(c.vehiculo)}${c.notas ? `<span class="t2">${esc(c.notas)}</span>` : ''}</td>
        <td class="num">${cash(c.total, c.moneda)}</td>
        <td class="num">${c.cuotasPagadas}/${c.cuotasTotal}<span class="t2">${cash(num(c.montoCuota), c.moneda)} c/u</span></td>
        <td class="num"><b>${cash(s, c.moneda)}</b></td>
        <td>${paid ? '<span class="b b--ok">Cancelada</span>' : dueBadge(c.proxVenc)}</td>
        <td><div class="acts">${paid ? '' : '<button class="link" data-act="pay">Registrar cuota</button>'}<button class="link" data-act="edit">Editar</button><button class="link link--mut" data-act="del">Eliminar</button></div></td>
      </tr>`;
    }).join('');
    $('#recEmpty').hidden = rec.length > 0;

    // --- stock ---
    const stock = S.vehicles.filter(v => v.estado !== 'vendido');
    const trabados = stock.filter(v => debtOf(v) > 0 || docsMissing(v).length);
    const tPat = stock.reduce((s, v) => s + num(v.deudaPatentes && v.deudaPatentes.monto), 0);
    const tMul = stock.reduce((s, v) => s + num(v.deudaMultas && v.deudaMultas.monto), 0);
    $('#stKpis').innerHTML =
      `<div class="kpi"><small>Patentes adeudadas</small><strong>${ars(tPat)}</strong></div>
       <div class="kpi kpi--y"><small>Multas adeudadas</small><strong>${ars(tMul)}</strong></div>
       <div class="kpi kpi--k"><small>Autos con trabas</small><strong>${trabados.length}<span style="font-size:1rem;color:var(--muted)"> / ${stock.length}</span></strong><em>para poder transferir</em></div>`;
    $('#stBody').innerHTML = trabados.map(v => {
      const miss = docsMissing(v), pat = v.deudaPatentes || {}, mul = v.deudaMultas || {};
      const ok = !debtOf(v) && !miss.length;
      return `<tr class="click" data-id="${v.id}">
        <td><span class="t1">${esc(label(v))}</span><span class="t2">${esc(v.dominio)} · ${esc(v.anio)}</span></td>
        <td><span class="b b--${v.estado}">${ESTADOS[v.estado]}</span></td>
        <td>${num(pat.monto) ? `<b>${ars(pat.monto)}</b><span class="t2">Abona: ${PAGAN[pat.paga] || '—'}</span>` : '<span class="t2">—</span>'}</td>
        <td>${num(mul.monto) ? `<b>${ars(mul.monto)}</b><span class="t2">Abona: ${PAGAN[mul.paga] || '—'}</span>` : '<span class="t2">—</span>'}</td>
        <td>${miss.length ? miss.map(m => `<span class="chip-miss">${m}</span>`).join('') : '<span class="b b--ok">Completa</span>'}</td>
        <td>${ok ? '<span class="b b--ok">Lista</span>' : '<span class="b b--red">Bloqueada</span>'}</td>
      </tr>`;
    }).join('');
    $('#stEmpty').hidden = trabados.length > 0;
  }

  function openRecModal(id) {
    const base = id ? clone(S.receivables.find(c => c.id === id)) :
      { reservaId: '', cliente: '', telefono: '', vehiculo: '', moneda: 'USD', total: 0, cuotasTotal: 12, cuotasPagadas: 0, montoCuota: 0, proxVenc: addDays(30), notas: '' };
    const body = `
      <div class="row2">${fld('Cliente', 'cliente', base.cliente, 'text', 'required')}${fld('Teléfono', 'telefono', base.telefono, 'tel')}</div>
      ${fld('Vehículo retirado', 'vehiculo', base.vehiculo, 'text', 'required placeholder="Marca modelo año (dominio)"')}
      <div class="row3">${sel('Moneda', 'moneda', { USD: 'USD', ARS: 'ARS' }, base.moneda)}${fld('Monto total financiado', 'total', base.total, 'number', 'required')}${fld('Próx. vencimiento', 'proxVenc', base.proxVenc, 'date')}</div>
      <div class="row3">${fld('Cuotas totales', 'cuotasTotal', base.cuotasTotal, 'number')}${fld('Cuotas pagadas', 'cuotasPagadas', base.cuotasPagadas, 'number')}${fld('Monto de cuota', 'montoCuota', base.montoCuota, 'number')}</div>
      <label class="f"><span>Notas</span><textarea name="notas">${esc(base.notas)}</textarea></label>`;
    openModal(id ? 'Editar cuenta corriente' : 'Nueva cuenta corriente', body, async form => {
      const out = collect(form, base);
      if (!out.cuotasTotal || out.cuotasTotal < 1) out.cuotasTotal = 1;
      if (!num(out.montoCuota)) out.montoCuota = Math.round(num(out.total) / out.cuotasTotal);
      await Db.save('receivables', out);
      toast('Cuenta corriente guardada.', true);
    });
  }
  async function payInstallment(id) {
    const c = S.receivables.find(x => x.id === id); if (!c) return;
    c.cuotasPagadas = Math.min(c.cuotasTotal, num(c.cuotasPagadas) + 1);
    c.proxVenc = saldo(c) <= 0 ? '' : addMonth(c.proxVenc);
    await Db.save('receivables', c);
    toast(saldo(c) <= 0 ? 'Cuenta cancelada por completo.' : 'Cuota registrada.', true);
  }

  /* ===== VISTA 4: COTIZADOR ===== */
  function renderCotizador() {
    const selEl = $('#cotVeh'); if (!selEl) return;
    const prev = selEl.value;
    const optsHtml = S.vehicles.filter(v => v.estado !== 'vendido')
      .sort((a, b) => label(a).localeCompare(label(b), 'es'))
      .map(v => `<option value="${v.id}">${esc(label(v))} ${esc(v.anio)}${v.dominio ? ' · ' + esc(v.dominio) : ''}</option>`).join('');
    selEl.innerHTML = `<option value="">— Carga manual —</option>${optsHtml}`;
    if (prev && S.vehicles.some(v => v.id === prev && v.estado !== 'vendido')) selEl.value = prev;
    calcCotizador();
  }
  function loadVehicleIntoCot(v) {
    if (!v) return;
    const selEl = $('#cotVeh');
    if (v.id && [...selEl.options].some(o => o.value === v.id)) selEl.value = v.id;
    else selEl.value = '';
    $('#cotVehTxt').value = `${label(v)} ${v.anio || ''}`.trim();
    const note = $('#cotTcNote');
    if (num(v.listaARS) > 0) {
      $('#cotMon').value = 'ARS'; $('#cotValor').value = Math.round(num(v.listaARS));
      note.hidden = true;
    } else if (num(v.listaUSD) > 0) {
      $('#cotMon').value = 'ARS'; $('#cotValor').value = Math.round(num(v.listaUSD) * tc());
      note.textContent = `Convertido desde ${usd(v.listaUSD)} al TC 1 USD = ${ars(tc())} (podés editar el valor o cambiar la moneda).`;
      note.hidden = false;
    } else {
      $('#cotValor').value = ''; note.hidden = true;
    }
    S.cot.custom = {};
    calcCotizador();
  }
  function calcPctPlazo(pctAnual, plazo) {
    return Math.round(num(pctAnual) * (num(plazo) / 12) * 100) / 100;
  }
  function fmtPct(p) {
    return String(p).replace('.', ',');
  }
  function calcCuotaAuto(saldoFin, plazo, pctAnual) {
    if (saldoFin <= 0 || !plazo) return 0;
    const pctTotal = calcPctPlazo(pctAnual, plazo);
    return Math.round(saldoFin * (1 + pctTotal / 100) / plazo);
  }
  function cotModLabel(mod, pctTasa, pctUva) {
    if (mod === 'uva') return `UVA (${pctUva}% anual)`;
    if (mod === 'ambas') return `Tasa (${pctTasa}% anual) / UVA (${pctUva}% anual)`;
    return `Tasa (${pctTasa}% anual)`;
  }
  function calcCotizador() {
    const mon = $('#cotMon').value || 'ARS';
    const valor = num($('#cotValor').value);
    const entrega = num($('#cotEntrega').value);
    const usadoAct = $('#cotUsadoChk').checked;
    const usadoVal = usadoAct ? num($('#cotUsadoVal').value) : 0;
    const usadoTxt = $('#cotUsadoTxt').value.trim();
    const saldoFin = Math.max(0, valor - entrega - usadoVal);
    const mod = $('#cotMod').value || 'tasa';
    const pctTasa = num($('#cotPctTasa').value);
    const pctUva = num($('#cotPctUva').value);
    $('#cotPctTasaBox').hidden = mod === 'uva';
    $('#cotPctUvaBox').hidden = mod === 'tasa';

    const sumBox = $('#cotSummary');
    if (sumBox) {
      sumBox.innerHTML = `<h4>Resumen (${mon}) · ${cotModLabel(mod, pctTasa, pctUva)}</h4>
        <div><span>Valor de la unidad</span><span>${cash(valor, mon)}</span></div>
        <div><span>Entrega inicial</span><span>- ${cash(entrega, mon)}</span></div>
        ${usadoAct ? `<div><span>Usado${usadoTxt ? ' (' + esc(usadoTxt) + ')' : ''}</span><span>- ${cash(usadoVal, mon)}</span></div>` : ''}
        <div class="big"><span>Saldo a financiar</span><span class="${saldoFin > 0 ? 'pos' : ''}">${cash(saldoFin, mon)}</span></div>`;
    }

    const checks = $$('#cotPlazos input[type=checkbox]:checked').map(c => +c.value);
    const plansBox = $('#cotPlans');
    if (!plansBox) return;
    if (!checks.length) {
      plansBox.innerHTML = '<p class="note">Seleccioná al menos un plazo de cuotas (12, 18, 24, 36 o 48).</p>';
      return;
    }
    const sym = mon === 'USD' ? 'US$' : '$';
    if (mod === 'ambas') {
      plansBox.innerHTML = `<div class="cot-plan-head"><span>Plazo</span><span>Tasa (${pctTasa}% anual)</span><span>UVA (${pctUva}% anual)</span></div>` + checks.map(plazo => {
        const kT = 'tasa_' + plazo, kU = 'uva_' + plazo;
        const vT = kT in S.cot.custom ? S.cot.custom[kT] : calcCuotaAuto(saldoFin, plazo, pctTasa);
        const vU = kU in S.cot.custom ? S.cot.custom[kU] : calcCuotaAuto(saldoFin, plazo, pctUva);
        const pT = fmtPct(calcPctPlazo(pctTasa, plazo)), pU = fmtPct(calcPctPlazo(pctUva, plazo));
        return `<div class="cot-plan cot-plan--both" data-plazo="${plazo}">
          <div><b>${plazo} cuotas</b><small style="display:block;text-align:left;font-size:.68rem">${pT}% / ${pU}%</small></div>
          <div class="cot-plan__inp"><span>${sym}</span><input type="number" data-kind="tasa" min="0" step="any" value="${vT || ''}" placeholder="0" aria-label="Tasa ${plazo} cuotas"></div>
          <div class="cot-plan__inp"><span>${sym}</span><input type="number" data-kind="uva" min="0" step="any" value="${vU || ''}" placeholder="0" aria-label="UVA ${plazo} cuotas"></div>
        </div>`;
      }).join('');
      return;
    }
    const kind = mod === 'uva' ? 'uva' : 'tasa';
    const pct = kind === 'uva' ? pctUva : pctTasa;
    plansBox.innerHTML = checks.map(plazo => {
      const k = kind + '_' + plazo, hasCustom = k in S.cot.custom;
      const val = hasCustom ? S.cot.custom[k] : calcCuotaAuto(saldoFin, plazo, pct);
      const pctPlazo = fmtPct(calcPctPlazo(pct, plazo));
      return `<div class="cot-plan" data-plazo="${plazo}">
        <b>${plazo} cuotas</b>
        <div class="cot-plan__inp">
          <span>${sym}</span>
          <input type="number" data-kind="${kind}" min="0" step="any" value="${val || ''}" placeholder="0" aria-label="Cuota en ${plazo} meses">
        </div>
        <small class="${hasCustom ? 'is-man' : ''}">${hasCustom ? 'Manual' : `${pctPlazo}% total`}</small>
      </div>`;
    }).join('');
  }
  function getCotData() {
    const vehiculo = $('#cotVehTxt').value.trim();
    const mon = $('#cotMon').value || 'ARS';
    const valorTotal = num($('#cotValor').value);
    const entrega = num($('#cotEntrega').value);
    const usadoAct = $('#cotUsadoChk').checked;
    const usadoVal = usadoAct ? num($('#cotUsadoVal').value) : 0;
    const saldoFin = Math.max(0, valorTotal - entrega - usadoVal);
    const mod = $('#cotMod').value || 'tasa';
    const pctTasa = num($('#cotPctTasa').value);
    const pctUva = num($('#cotPctUva').value);
    if (!vehiculo) { toast('Ingresá o seleccioná un vehículo.'); return null; }
    if (valorTotal <= 0) { toast('Ingresá el valor total del vehículo.'); return null; }
    const cuotas = $$('#cotPlans .cot-plan').map(row => {
      const plazo = +row.dataset.plazo;
      if (mod === 'ambas') {
        const tasa = num($('input[data-kind="tasa"]', row).value);
        const uva = num($('input[data-kind="uva"]', row).value);
        return { plazo, tasa, uva, manual: ('tasa_' + plazo) in S.cot.custom || ('uva_' + plazo) in S.cot.custom };
      }
      const kind = mod === 'uva' ? 'uva' : 'tasa';
      const valor = num($('input', row).value);
      return { plazo, valor, manual: (kind + '_' + plazo) in S.cot.custom };
    });
    if (!cuotas.length) { toast('Seleccioná al menos un plazo de cuotas.'); return null; }
    return {
      vehiculo, moneda: mon, valorTotal, entrega,
      usado: { activo: usadoAct, detalle: $('#cotUsadoTxt').value.trim(), valor: usadoVal },
      saldo: saldoFin, cliente: $('#cotCliente').value.trim(), telefono: $('#cotTel').value.trim(),
      mod, pctTasa, pctUva, modLabel: cotModLabel(mod, pctTasa, pctUva), cuotas
    };
  }
  function normalizeWaPhone(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('0')) d = d.slice(1);
    if (d.length === 10) return '549' + d;
    if (d.startsWith('54') && d.length === 12 && d[2] !== '9') return '549' + d.slice(2);
    return d;
  }
  function buildCotWaText(c) {
    const fmt = n => cash(n, c.moneda);
    const lines = [
      c.cliente ? `Hola *${c.cliente}*! Te paso la cotización de financiación desde *SMG Automotores*:` : 'Hola! Te paso la cotización de financiación desde *SMG Automotores*:',
      '',
      `*Unidad:* ${c.vehiculo}`,
      `*Valor total:* ${fmt(c.valorTotal)}`,
      `*Entrega inicial:* ${fmt(c.entrega)}`
    ];
    if (c.usado.activo && c.usado.valor > 0) {
      lines.push(`*Usado en parte de pago${c.usado.detalle ? ' (' + c.usado.detalle + ')' : ''}:* ${fmt(c.usado.valor)}`);
    }
    lines.push(`*Saldo a financiar:* ${fmt(c.saldo)}`, `*Modalidad:* ${c.modLabel}`, '', '*Opciones de cuotas:*');
    if (c.mod === 'ambas') {
      c.cuotas.forEach(q => lines.push(`• *${q.plazo} cuotas:* Tasa ${fmt(q.tasa)} | UVA ${fmt(q.uva)}`));
    } else {
      c.cuotas.forEach(q => lines.push(`• *${q.plazo} cuotas* de ${fmt(q.valor)}`));
    }
    lines.push('', '_Te adjunto la ficha en PDF con el detalle completo._', 'SMG Automotores · Lavalle 2219, San Miguel de Tucumán');
    return lines.join('\n');
  }

  /* ===== VISTA 4: DATOS ===== */
  function renderData() {
    if (!isAdmin()) return;
    $('#dataInfo').innerHTML =
      `<dt>Backend</dt><dd>${Db.backend} · ${esc(Db.projectId)}</dd>
       <dt>Vehículos</dt><dd>${S.vehicles.length}</dd>
       <dt>Reservas / operaciones</dt><dd>${S.reservations.length}</dd>
       <dt>Cuentas corrientes</dt><dd>${S.receivables.length}</dd>
       <dt>Tipo de cambio</dt><dd>1 USD = ${ars(tc())}</dd>
       <dt>Sesión</dt><dd>${esc(S.user.user)} · ${esc(S.user.label)}</dd>`;
    $('#schemaBox').textContent =
`vehicles/{id}        dominio, marca, modelo, version, anio, km, color, chasis, motor, ubicacion, segundaLlave,
                     estado (disponible|senado|taller|vendido), origen (propio|consignacion), consignante,
                     fechaIngreso, fechaVenta, listaARS/USD, minARS/USD, gastosItems[{concepto,detalle,valor,moneda}], gastosARS/USD (totales),
                     costoARS/USD*, precioVentaUSD*, archivos{titulo,informe,informeMulta}(metadatos),
                     docs{titulo,cedula,f08,f12,informe,informeMulta,duplicado,manuales}, deudaPatentes{monto,paga}, deudaMultas{monto,paga}
archivos/{vehiculoId__tipo}  vehicleId, tipo, nombre, mime, size, fecha, data (dataURL PDF/PNG/JPG, máx ~700 KB)
reservations/{id}    vehicleId, cliente, telefono, vendedor, montoARS, montoUSD, vencimiento,
                     estado (esperando_credito|esperando_transferencia|listo_entrega|entregado),
                     permuta{activa,llaveXLlave,descripcion,dominio,valorUSD}, pago{efectivo,transferencia,financiacion}
receivables/{id}     reservaId, cliente, telefono, vehiculo, moneda, total, cuotasTotal, cuotasPagadas, montoCuota, proxVenc, notas
settings             tc (tipo de cambio ARS/USD)
* campos solo para rol admin (aplicar en Firestore Security Rules)`;
  }

  /* ---------- modal genérico ---------- */
  function openModal(title, bodyHTML, onSubmit) {
    $('#mdTitle').textContent = title;
    $('#mdBody').innerHTML = bodyHTML;
    S.modalSubmit = onSubmit;
    $('#modal').hidden = false; $('#scrim').hidden = true;
  }
  function closeModal() {
    $('#modal').hidden = true; S.modalSubmit = null;
    if (!$('#drawer').classList.contains('open')) $('#scrim').hidden = true;
  }

  /* ---------- navegación ---------- */
  function setView(v) {
    if (v === 'data' && !isAdmin()) v = 'inventory';
    S.view = v;
    $$('.nav-i').forEach(b => b.classList.toggle('is-active', b.dataset.view === v));
    $$('.view').forEach(s => s.classList.toggle('is-active', s.id === 'view-' + v));
    $('#viewTitle').textContent = VIEW_TITLES[v];
    $('#side').classList.remove('open');
    window.scrollTo(0, 0);
  }
  function setDebtTab(t) {
    S.debtTab = t;
    $$('#debtTabs .tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === t));
    $('#debt-cobrar').hidden = t !== 'cobrar'; $('#debt-stock').hidden = t !== 'stock';
  }

  /* ---------- sesión ---------- */
  const dbMsg = err => (err && err.code === 'permission-denied')
    ? 'Sin permisos en Firestore. Publicá las reglas de firestore.rules en la consola de Firebase.'
    : 'No se pudo conectar con la base de datos (' + ((err && (err.code || err.message)) || 'error') + ').';

  /** Se dispara con cada cambio de sesión de Firebase Auth (login, logout y recarga de página). */
  async function onAuth(session) {
    if (!session) {
      if (S.user) { Db.stop(); resetUI(); }
      return;
    }
    if (S.user && S.user.uid === session.uid) return;
    const btn = $('#lgBtn'); btn.disabled = true; btn.textContent = 'Conectando…';
    try { await Db.start(session); enter(session); }
    catch (err) { console.error(err); $('#lgErr').textContent = dbMsg(err); await Auth.logout(); }
    finally { btn.disabled = false; btn.textContent = 'Ingresar'; }
  }

  function enter(session) {
    S.user = session;
    document.body.classList.remove('is-login', 'role-admin', 'role-vendedor');
    document.body.classList.add('role-' + session.role);
    $('#app').hidden = false;
    $('#whoName').textContent = session.user;
    $('#whoRole').textContent = session.label;
    $('#rolePill').textContent = session.role === 'admin' ? 'Administrador' : 'Vendedor / Gestoría';
    $('#tcInput').readOnly = session.role !== 'admin';
    setView('inventory');
    load().then(() => {
      if (!isAdmin()) return;
      if (!S.settings.fotosV2) runPhotoMigration(true).catch(() => { });
      if (!S.settings.preciosPublicosV1) {
        Db.resyncCatalog().then(() => Db.saveSettings({ preciosPublicosV1: true })).catch(() => { });
      }
    });
  }
  function resetUI() {
    S.user = null; S.vehicles = []; S.reservations = []; S.receivables = [];
    closeDrawer(); closeModal();
    $('#app').hidden = true;
    document.body.className = 'is-login';
    $('#loginForm').reset();
  }
  const leave = () => Auth.logout();

  /* ---------- eventos ---------- */
  function bind() {
    $('#loginForm').addEventListener('submit', async e => {
      e.preventDefault();
      $('#lgErr').textContent = '';
      const btn = $('#lgBtn'); btn.disabled = true;
      try { await Auth.login({ user: $('#lgUser').value, password: $('#lgPass').value }); } // onAuth() hace el resto
      catch (err) { $('#lgErr').textContent = err.message; btn.disabled = false; }
    });
    $('#logoutBtn').addEventListener('click', leave);
    $('#sideToggle').addEventListener('click', () => $('#side').classList.toggle('open'));
    $$('.nav-i').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
    $$('#debtTabs .tab').forEach(b => b.addEventListener('click', () => setDebtTab(b.dataset.tab)));

    $('#tcInput').addEventListener('change', async e => {
      const v = num(e.target.value); if (v > 0 && isAdmin()) { await Db.saveSettings({ tc: v }); toast('Tipo de cambio actualizado.', true); }
      else e.target.value = S.settings.tc;
    });

    // inventario
    ['invSearch', 'invEstado', 'invOrigen'].forEach(id => $('#' + id).addEventListener('input', renderInventory));
    $('#newVehicleBtn').addEventListener('click', () => openDrawer(null));
    $('#fichaBtn').addEventListener('click', async e => {
      const btn = e.currentTarget, list = S.vehicles.filter(v => v.estado === 'disponible');
      if (!list.length) { toast('No hay unidades disponibles para exportar.'); return; }
      btn.disabled = true; const txt = btn.textContent; btn.textContent = 'Generando PDF…';
      try { await window.SMGPdf.stock(list); toast('Ficha descargada.', true); }
      catch (err) { console.error(err); toast('No se pudo generar el PDF. Revisá tu conexión e intentá de nuevo.'); }
      finally { btn.disabled = false; btn.textContent = txt; }
    });
    $('#invBody').addEventListener('click', async e => {
      const delBtn = e.target.closest('[data-act="del-veh"]');
      if (delBtn) {
        e.stopPropagation();
        const tr = delBtn.closest('tr[data-id]');
        if (tr) await deleteVehicleById(tr.dataset.id);
        return;
      }
      const tr = e.target.closest('tr[data-id]');
      if (tr) openDrawer(tr.dataset.id);
    });
    $('#stBody').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) openDrawer(tr.dataset.id); });

    // drawer
    $('#drClose').addEventListener('click', closeDrawer);
    $('#drCancel').addEventListener('click', closeDrawer);
    $('#scrim').addEventListener('click', () => { if (!$('#modal').hidden) closeModal(); else closeDrawer(); });
    $('#drTabs').addEventListener('click', e => {
      const t = e.target.closest('.tab'); if (!t) return;
      $$('#drTabs .tab').forEach(b => b.classList.toggle('is-active', b === t));
      $$('#drBody .pane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === t.dataset.pane));
    });
    $('#vForm').addEventListener('input', updateProfit);
    $('#vForm').addEventListener('change', e => { if (e.target.name === 'origen') { toggleConsig(); updateProfit(); } });
    $('#vForm').addEventListener('submit', saveVehicle);
    $('#drDelete').addEventListener('click', deleteVehicle);
    $('#drQuote').addEventListener('click', () => {
      if (!S.drawer) return;
      const v = collect($('#vForm'), S.drawer.base);
      closeDrawer();
      setView('cotizador');
      loadVehicleIntoCot(v);
    });

    // foto del vehículo: se redimensiona en el navegador y se guarda como dataURL en Firestore (sin Storage)
    $('#drBody').addEventListener('click', e => {
      if (e.target.id === 'fotoPick') { $('#fotoFile').click(); return; }
      // gastos por unidad
      const ga = e.target.closest('[data-act="gadd"],[data-act="gdel"]');
      if (ga && S.drawer) {
        if (ga.dataset.act === 'gadd') S.drawer.gastos.push({ concepto: '', detalle: '', valor: '', moneda: 'ARS' });
        else S.drawer.gastos.splice(+ga.closest('.grow').dataset.i, 1);
        renderGastos(); updateProfit(); return;
      }
      // comprobantes
      const fa = e.target.closest('[data-fa]');
      if (fa && S.drawer) {
        const k = fa.dataset.k;
        if (fa.dataset.fa === 'pick') { const inp = $('#docFileInput'); inp.dataset.k = k; inp.click(); }
        else if (fa.dataset.fa === 'view') viewFile(k);
        else if (fa.dataset.fa === 'del') removeFile(k);
        return;
      }
      const b = e.target.closest('[data-act]'), t = e.target.closest('.thumb');
      if (!b || !t || !S.drawer) return;
      const i = +t.dataset.i, imgs = S.drawer.imgs;
      if (b.dataset.act === 'del') imgs.splice(i, 1);
      else if (b.dataset.act === 'cover') imgs.unshift(imgs.splice(i, 1)[0]);
      renderThumbs();
    });
    // gastos: actualiza el estado y el total sin re-renderizar (no pierde el foco al escribir)
    $('#drBody').addEventListener('input', e => {
      const row = e.target.closest('.grow'); if (!row || !S.drawer) return;
      const g = S.drawer.gastos[+row.dataset.i], k = e.target.dataset.k; if (!g || !k) return;
      g[k] = k === 'valor' ? e.target.value : e.target.value;
      const t = $('#gTotal'); if (t) t.innerHTML = gastosTotalHTML();
      updateProfit();
    });
    $('#docFileInput').addEventListener('change', async e => {
      const f = e.target.files[0], k = e.target.dataset.k; e.target.value = '';
      if (f && k) await attachFile(k, f);
    });
    $('#drBody').addEventListener('change', async e => {
      if (e.target.matches('.grow select') && S.drawer) {
        S.drawer.gastos[+e.target.closest('.grow').dataset.i].moneda = e.target.value;
        const t = $('#gTotal'); if (t) t.innerHTML = gastosTotalHTML();
        updateProfit(); return;
      }
      if (e.target.id !== 'fotoFile') return;
      const files = [...e.target.files]; e.target.value = '';
      await addFotos(files);
    });

    // operaciones
    $('#opsFilter').addEventListener('change', renderOps);
    $('#opsTipo').addEventListener('change', renderOps);
    $$('[data-new-op]').forEach(btn => btn.addEventListener('click', () => openResModal(null, btn.dataset.newOp)));
    $('#opsBody').addEventListener('click', e => {
      const open = e.target.closest('[data-open]'); if (open) { openDrawer(open.dataset.open); return; }
      const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
      const id = b.closest('tr').dataset.id;
      ({ edit: openResModal, deliver: deliverRes, cancel: cancelRes }[b.dataset.act] || (() => { }))(id);
    });
    $('#opsBody').addEventListener('change', async e => {
      if (e.target.dataset.act !== 'estado') return;
      const r = S.reservations.find(x => x.id === e.target.closest('tr').dataset.id); if (!r) return;
      r.estado = e.target.value; await Db.save('reservations', r); toast('Estado de la operación actualizado.', true);
    });

    // deudas
    $('#newRecBtn').addEventListener('click', () => openRecModal(null));
    $('#recBody').addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const id = b.closest('tr').dataset.id;
      if (b.dataset.act === 'pay') payInstallment(id);
      else if (b.dataset.act === 'edit') openRecModal(id);
      else if (b.dataset.act === 'del' && confirm('¿Eliminar esta cuenta corriente?')) { await Db.remove('receivables', id); toast('Cuenta eliminada.'); }
    });

    // modal
    $('#mdClose').addEventListener('click', closeModal);
    $('#mdCancel').addEventListener('click', closeModal);
    $('#mdBody').addEventListener('change', e => {
      if (e.target.name === 'permuta.activa') $('#permBox').hidden = !e.target.checked;
    });
    $('#mdForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (!S.modalSubmit) return;
      const r = await S.modalSubmit(e.target);
      if (r !== false) closeModal();
    });

    // cotizador
    $('#cotVeh').addEventListener('change', e => {
      const v = vById(e.target.value);
      if (v) loadVehicleIntoCot(v);
      else { $('#cotTcNote').hidden = true; S.cot.custom = {}; calcCotizador(); }
    });
    ['cotValor', 'cotMon', 'cotEntrega', 'cotUsadoTxt', 'cotUsadoVal', 'cotPctTasa', 'cotPctUva'].forEach(id => {
      $('#' + id).addEventListener('input', () => { S.cot.custom = {}; calcCotizador(); });
    });
    $('#cotMod').addEventListener('change', calcCotizador);
    $('#cotUsadoChk').addEventListener('change', e => {
      $('#cotUsadoBox').hidden = !e.target.checked;
      S.cot.custom = {}; calcCotizador();
    });
    $('#cotPlazos').addEventListener('change', calcCotizador);
    $('#cotAllPlazos').addEventListener('click', () => {
      $$('#cotPlazos input[type=checkbox]').forEach(c => { c.checked = true; });
      calcCotizador();
    });
    $('#cotOnePlazo').addEventListener('click', () => {
      $$('#cotPlazos input[type=checkbox]').forEach((c, i) => { c.checked = i === 0; });
      calcCotizador();
    });
    $('#cotRecalc').addEventListener('click', () => { S.cot.custom = {}; calcCotizador(); toast('Cuotas recalculadas.', true); });
    $('#cotPlans').addEventListener('input', e => {
      const row = e.target.closest('.cot-plan'); if (!row) return;
      const plazo = +row.dataset.plazo, kind = e.target.dataset.kind || 'tasa', key = kind + '_' + plazo;
      if (e.target.value === '') delete S.cot.custom[key];
      else S.cot.custom[key] = num(e.target.value);
      const tag = $('small', row);
      if (tag && !row.classList.contains('cot-plan--both')) {
        const mod = $('#cotMod').value || 'tasa';
        const pct = mod === 'uva' ? num($('#cotPctUva').value) : num($('#cotPctTasa').value);
        tag.textContent = key in S.cot.custom ? 'Manual' : `${fmtPct(calcPctPlazo(pct, plazo))}% total`;
        tag.classList.toggle('is-man', key in S.cot.custom);
      }
    });
    $('#cotPdfBtn').addEventListener('click', async e => {
      const data = getCotData(); if (!data) return;
      const btn = e.currentTarget, txt = btn.textContent; btn.disabled = true; btn.textContent = 'Generando PDF…';
      try { await window.SMGPdf.cotizacion(data); toast('Cotización descargada en PDF.', true); }
      catch (err) { console.error(err); toast('No se pudo generar el PDF.'); }
      finally { btn.disabled = false; btn.textContent = txt; }
    });
    $('#cotWaBtn').addEventListener('click', async e => {
      const data = getCotData(); if (!data) return;
      const btn = e.currentTarget, txt = btn.textContent; btn.disabled = true; btn.textContent = 'Preparando…';
      try { await window.SMGPdf.cotizacion(data); } catch (err) { console.error(err); }
      finally { btn.disabled = false; btn.textContent = txt; }
      const phone = normalizeWaPhone(data.telefono);
      const url = `https://wa.me/${phone}?text=${encodeURIComponent(buildCotWaText(data))}`;
      window.open(url, '_blank', 'noopener');
      toast('PDF descargado. Adjuntalo en el chat de WhatsApp.', true);
    });

    // datos
    $('#exportBtn').addEventListener('click', async () => {
      const data = await Db.exportAll();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = 'smg-backup-' + isoDate(new Date()) + '.json'; a.click(); URL.revokeObjectURL(a.href);
    });
    $('#syncBtn').addEventListener('click', async () => {
      try { await runPhotoMigration(true); await Db.resyncCatalog(); toast('Catálogo público re-sincronizado.', true); }
      catch (err) { console.error(err); toast('No se pudo sincronizar el catálogo.'); }
    });

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('#modal').hidden) closeModal(); else if (S.drawer) closeDrawer();
    });
    ['vehicles', 'reservations', 'receivables', 'settings'].forEach(c => Db.subscribe(c, load));
  }

  bind();
  Auth.onChange(onAuth).catch(err => { console.error(err); $('#lgErr').textContent = 'No se pudo cargar Firebase. Revisá tu conexión.'; });
})();
