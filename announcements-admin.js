/* Announcements manager for admin.html (runs after admin.js)
   Adds: a short summary and up to 4 photos per announcement. */
(function () {
  var list = document.getElementById('ann-list');
  var form = document.getElementById('ann-form');
  if (!list || !form) return;

  var BUCKET = 'announcements';
  var MAX_PHOTOS = 4;
  var MAX_SIDE = 1600;                 // photos are shrunk to this many pixels (long side)
  var MAX_BYTES = 5 * 1024 * 1024;     // same limit as the storage bucket

  function getClient() {
    var getters = [
      function () { return supabaseClient; }, function () { return sb; },
      function () { return db; }, function () { return _supabase; },
      function () { return window.supabaseClient; }
    ];
    for (var i = 0; i < getters.length; i++) {
      try { var c = getters[i](); if (c && typeof c.from === 'function') return c; } catch (e) {}
    }
    try {
      if (window.supabase && SUPABASE_URL && SUPABASE_ANON_KEY)
        return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    } catch (e) {}
    return null;
  }
  var client = getClient();

  var $ = function (id) { return document.getElementById(id); };
  var rows = [], editingId = null;
  var photos = [];   // { url } = already saved,  { file, preview } = chosen but not uploaded yet

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, bad) {
    var box = $('admin-toast-container'); if (!box) return;
    var t = document.createElement('div');
    t.className = 'mb-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg text-white ' + (bad ? 'bg-red-600' : 'bg-primary');
    t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function fmtDate(d) {
    return new Date(d).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  /* ---------- Add the Summary + Photos fields to the form ---------- */
  var inputCls = 'w-full bg-background border border-border rounded-xl px-3 py-2 text-xs focus:bg-white focus:ring-2 focus:ring-primary focus:outline-none';
  (function injectFields() {
    if ($('ann-summary')) return;               // already written in the HTML
    var bodyWrap = $('ann-body').parentElement;

    var summaryWrap = document.createElement('div');
    summaryWrap.innerHTML =
      '<label for="ann-summary" class="block text-xs font-bold text-foreground mb-1">Maikling Buod (lalabas sa card)</label>' +
      '<textarea id="ann-summary" rows="2" maxlength="200" placeholder="Opsyonal. Kapag walang laman, kukunin ito mula sa simula ng nilalaman." class="' + inputCls + '"></textarea>';
    bodyWrap.parentNode.insertBefore(summaryWrap, bodyWrap);

    var photoWrap = document.createElement('div');
    photoWrap.innerHTML =
      '<label class="block text-xs font-bold text-foreground mb-1">Mga Larawan (hanggang ' + MAX_PHOTOS + ', opsyonal)</label>' +
      '<div id="ann-photo-preview" class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2"></div>' +
      '<input type="file" id="ann-photo-input" accept="image/jpeg,image/png,image/webp" multiple class="hidden">' +
      '<button type="button" id="ann-photo-add" class="px-4 py-2 rounded-full bg-secondary hover:bg-border text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed">+ Magdagdag ng larawan</button>' +
      '<p class="mt-1 text-[11px] text-muted-foreground">JPG, PNG o WEBP. Awtomatikong liliitan ang malalaking larawan. Ang una ang magiging cover ng card.</p>';
    bodyWrap.parentNode.insertBefore(photoWrap, bodyWrap.nextSibling);
  })();

  /* ---------- Photo picker ---------- */
  function renderPhotos() {
    var box = $('ann-photo-preview');
    box.innerHTML = '';
    photos.forEach(function (p, i) {
      var cell = document.createElement('div');
      cell.className = 'relative aspect-square rounded-xl overflow-hidden border border-border bg-secondary';
      var img = document.createElement('img');
      img.src = p.url || p.preview; img.alt = '';
      img.className = 'w-full h-full object-cover';
      cell.appendChild(img);
      if (i === 0) {
        var cover = document.createElement('span');
        cover.className = 'absolute bottom-1 left-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white';
        cover.textContent = 'Cover';
        cell.appendChild(cover);
      }
      var rm = document.createElement('button');
      rm.type = 'button'; rm.setAttribute('data-rm', i);
      rm.setAttribute('aria-label', 'Alisin ang larawan');
      rm.className = 'absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white text-sm leading-none hover:bg-black/80';
      rm.textContent = '×';
      cell.appendChild(rm);
      box.appendChild(cell);
    });
    $('ann-photo-add').disabled = photos.length >= MAX_PHOTOS;
  }

  function clearPhotos() {
    photos.forEach(function (p) { if (p.preview) URL.revokeObjectURL(p.preview); });
    photos = [];
    renderPhotos();
  }

  $('ann-photo-add').addEventListener('click', function () { $('ann-photo-input').click(); });

  $('ann-photo-input').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    var tooMany = false, badType = false;
    files.forEach(function (f) {
      if (photos.length >= MAX_PHOTOS) { tooMany = true; return; }
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { badType = true; return; }
      photos.push({ file: f, preview: URL.createObjectURL(f) });
    });
    if (tooMany) toast('Hanggang ' + MAX_PHOTOS + ' larawan lang bawat anunsyo.', true);
    if (badType) toast('JPG, PNG o WEBP lang ang tinatanggap.', true);
    renderPhotos();
  });

  $('ann-photo-preview').addEventListener('click', function (e) {
    var rm = e.target.closest('[data-rm]'); if (!rm) return;
    var p = photos.splice(parseInt(rm.getAttribute('data-rm'), 10), 1)[0];
    if (p && p.preview) URL.revokeObjectURL(p.preview);
    renderPhotos();
  });

  /* ---------- Shrink + upload ---------- */
  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(function () { return createImageBitmap(file); });
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  // Phone photos are often 3-8 MB; this makes them ~200-500 KB so they load fast
  async function shrink(file) {
    try {
      var bmp = await decode(file);
      var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
      var scale = Math.min(1, MAX_SIDE / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      var blob = await new Promise(function (res) { c.toBlob(res, 'image/jpeg', 0.85); });
      if (blob) return blob;
    } catch (e) { console.warn('Hindi ma-shrink ang larawan:', e); }
    return file.size <= MAX_BYTES ? file : null;
  }

  async function uploadPhoto(file) {
    var blob = await shrink(file);
    if (!blob) throw new Error('Masyadong malaki ang larawan (max 5 MB).');
    var ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    var path = 'posts/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    var up = await client.storage.from(BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg', cacheControl: '31536000', upsert: false
    });
    if (up.error) throw up.error;
    return { path: path, url: client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
  }

  var MARK = '/storage/v1/object/public/' + BUCKET + '/';
  function pathFromUrl(u) {
    u = String(u || '');
    var i = u.indexOf(MARK);
    return i < 0 ? null : decodeURIComponent(u.slice(i + MARK.length).split('?')[0]);
  }
  // delete photos that are no longer used, so the bucket doesn't fill up with leftovers
  async function removeFiles(urls) {
    var paths = (urls || []).map(pathFromUrl).filter(Boolean);
    if (!paths.length) return;
    var r = await client.storage.from(BUCKET).remove(paths);
    if (r.error) console.warn('Hindi nabura ang lumang larawan:', r.error);
  }

  /* ---------- List ---------- */
  function render() {
    if (!rows.length) {
      list.innerHTML = '<p class="p-8 text-center text-xs text-muted-foreground">Wala pang anunsyo. Gumawa ng una sa itaas.</p>';
      return;
    }
    list.innerHTML = rows.map(function (a) {
      var n = Array.isArray(a.images) ? a.images.length : 0;
      return '<div class="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">' +
        '<div class="min-w-0"><div class="flex flex-wrap items-center gap-2 text-[11px]">' +
        '<span class="font-bold text-primary uppercase">' + esc(a.label) + '</span>' +
        '<span class="text-muted-foreground">' + fmtDate(a.created_at) + '</span>' +
        (a.published
          ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold">Published</span>'
          : '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-bold">Hidden</span>') +
        (n ? '<span class="px-2 py-0.5 rounded-full bg-secondary text-foreground font-bold">' + n + ' larawan</span>' : '') +
        '</div><div class="mt-1 text-sm font-black text-foreground font-heading">' + esc(a.title) + '</div>' +
        '<div class="mt-0.5 text-xs text-muted-foreground line-clamp-2">' + esc(a.summary || a.body) + '</div></div>' +
        '<div class="flex items-center gap-1.5 shrink-0 text-[11px] font-bold">' +
        '<button data-act="edit" data-id="' + a.id + '" class="px-3 py-1.5 rounded-full bg-secondary hover:bg-border">I-edit</button>' +
        '<button data-act="toggle" data-id="' + a.id + '" class="px-3 py-1.5 rounded-full bg-secondary hover:bg-border">' + (a.published ? 'Itago' : 'I-publish') + '</button>' +
        '<button data-act="delete" data-id="' + a.id + '" class="px-3 py-1.5 rounded-full bg-red-50 text-red-700 hover:bg-red-100">Burahin</button>' +
        '</div></div>';
    }).join('');
  }

  async function load() {
    if (!client) { list.innerHTML = '<p class="p-8 text-center text-xs text-red-600">Walang koneksyon sa Supabase.</p>'; return; }
    var res = await client.from('announcements').select('*').order('created_at', { ascending: false });
    if (res.error) { console.error(res.error); toast('Hindi ma-load: ' + res.error.message, true); return; }
    rows = res.data; render();
  }

  function resetForm() {
    editingId = null; form.reset();
    clearPhotos();
    $('ann-published').checked = true;
    $('ann-form-title').textContent = 'Bagong Anunsyo';
    $('ann-submit-label').textContent = 'I-post ang Anunsyo';
    $('ann-cancel').classList.add('hidden');
  }

  /* ---------- Save ---------- */
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!client) return;
    var link = $('ann-link-url').value.trim();
    if (link && !/^(https?:|tel:|mailto:)/i.test(link)) {
      toast('Ang link ay dapat magsimula sa https://, tel:, o mailto:', true); return;
    }

    var submitBtn = form.querySelector('button[type="submit"]');
    var labelEl = $('ann-submit-label');
    if (submitBtn) submitBtn.disabled = true;
    var uploaded = [];   // files uploaded during this save (removed again if saving fails)

    try {
      var urls = [];
      if (photos.some(function (p) { return p.file; })) labelEl.textContent = 'Ina-upload ang mga larawan...';
      for (var i = 0; i < photos.length; i++) {
        var p = photos[i];
        if (p.url) { urls.push(p.url); continue; }
        var up = await uploadPhoto(p.file);
        uploaded.push(up.path);
        urls.push(up.url);
      }

      var payload = {
        label: $('ann-label').value.trim() || 'Anunsyo',
        title: $('ann-title').value.trim(),
        summary: $('ann-summary').value.trim() || null,
        body: $('ann-body').value.trim(),
        category: $('ann-category').value.trim() || null,
        link_url: link || null,
        link_text: $('ann-link-text').value.trim() || null,
        images: urls,
        published: $('ann-published').checked
      };

      labelEl.textContent = 'Sine-save...';
      var res, wasEditing = editingId, before = [];
      if (wasEditing) {
        var cur = rows.find(function (r) { return r.id === wasEditing; });
        before = (cur && Array.isArray(cur.images)) ? cur.images : [];
        payload.updated_at = new Date().toISOString();
        res = await client.from('announcements').update(payload).eq('id', wasEditing);
      } else {
        res = await client.from('announcements').insert(payload);
      }
      if (res.error) throw res.error;

      // photos that were taken out while editing are deleted from storage
      if (wasEditing) await removeFiles(before.filter(function (u) { return urls.indexOf(u) < 0; }));

      toast(wasEditing ? 'Na-update ang anunsyo.' : 'Na-post na! Makikita na ito sa public page.');
      resetForm(); load();
    } catch (err) {
      console.error(err);
      if (uploaded.length) client.storage.from(BUCKET).remove(uploaded);
      toast('Hindi na-save: ' + (err && err.message ? err.message : err), true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
      labelEl.textContent = editingId ? 'I-save ang Pagbabago' : 'I-post ang Anunsyo';
    }
  });

  $('ann-cancel').addEventListener('click', resetForm);

  /* ---------- Edit / hide / delete ---------- */
  list.addEventListener('click', async function (e) {
    var btn = e.target.closest('button[data-act]'); if (!btn) return;
    var id = btn.dataset.id, a = rows.find(function (r) { return r.id === id; });
    if (!a) return;
    if (btn.dataset.act === 'edit') {
      editingId = id;
      $('ann-label').value = a.label; $('ann-title').value = a.title; $('ann-body').value = a.body;
      $('ann-summary').value = a.summary || '';
      $('ann-category').value = a.category || ''; $('ann-link-url').value = a.link_url || '';
      $('ann-link-text').value = a.link_text || ''; $('ann-published').checked = a.published;
      clearPhotos();
      photos = (Array.isArray(a.images) ? a.images : []).map(function (u) { return { url: u }; });
      renderPhotos();
      $('ann-form-title').textContent = 'I-edit ang Anunsyo';
      $('ann-submit-label').textContent = 'I-save ang Pagbabago';
      $('ann-cancel').classList.remove('hidden');
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (btn.dataset.act === 'toggle') {
      var r1 = await client.from('announcements')
        .update({ published: !a.published, updated_at: new Date().toISOString() }).eq('id', id);
      if (r1.error) toast(r1.error.message, true); else { toast(a.published ? 'Naitago na sa public page.' : 'Published na.'); load(); }
    } else if (btn.dataset.act === 'delete') {
      if (!confirm('Burahin ang "' + a.title + '"? Hindi na ito maibabalik.')) return;
      var r2 = await client.from('announcements').delete().eq('id', id);
      if (r2.error) toast(r2.error.message, true);
      else { await removeFiles(a.images); toast('Nabura na.'); load(); }
    }
  });

  // Load (fresh) every time the Announcements tab is opened, so we are sure staff is logged in
  var tabBtn = document.querySelector('[data-tab="announcements"]');
  if (tabBtn) tabBtn.addEventListener('click', load);

  renderPhotos();
})();
