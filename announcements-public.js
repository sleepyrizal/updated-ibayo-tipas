/* Loads announcements from Supabase into announcements.html
   Cards show a cover photo, the title and a short summary.
   Click a card to open the full post (all text + up to 4 photos). */
(function () {
  var grid = document.getElementById('announcements-grid');
  if (!grid) return;

  // Finds the Supabase client created in supabase-config.js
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

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // safe text: escape first, then **bold** and line breaks
  function fmt(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
  }
  function safeUrl(u) { return /^(https?:|tel:|mailto:)/i.test(u || '') ? u : ''; }
  function fmtDate(d) {
    try { return new Date(d).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); }
    catch (e) { return ''; }
  }

  // plain text version (no ** marks, single spaces)
  function plain(s) { return String(s == null ? '' : s).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); }

  // Summary shown on the card: the saved summary, or the start of the post if none was written
  function summaryOf(a) {
    var s = plain(a.summary);
    if (s) return s;
    var t = plain(a.body);
    if (t.length <= 140) return t;
    var cut = t.slice(0, 140), sp = cut.lastIndexOf(' ');
    return (sp > 80 ? cut.slice(0, sp) : cut) + '…';
  }

  // Only https photo links are accepted
  function photosOf(a) {
    return (Array.isArray(a.images) ? a.images : []).filter(function (u) { return /^https:\/\//i.test(u); });
  }

  var posts = {};

  /* ---------------- Cards ---------------- */
  function card(a) {
    var imgs = photosOf(a), cover = '';
    if (imgs.length) {
      cover = '<div class="relative -mx-6 -mt-6 mb-4 aspect-video overflow-hidden rounded-t-2xl bg-secondary">' +
        '<img src="' + esc(imgs[0]) + '" alt="" loading="lazy" class="h-full w-full object-cover">' +
        (imgs.length > 1
          ? '<span class="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">+' + (imgs.length - 1) + ' pa</span>'
          : '') +
        '</div>';
    }
    return '<article data-id="' + esc(a.id) + '" tabindex="0" role="button" aria-label="Basahin: ' + esc(a.title) + '" ' +
      'class="rounded-2xl border border-border bg-card p-6 shadow-sm transition-all hover:shadow-md card-hover flex flex-col justify-between cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary">' +
      '<div>' + cover +
      '<time datetime="' + esc(a.created_at) + '" class="text-xs font-semibold uppercase tracking-wide text-primary">' +
      esc(a.label) + ' <span class="normal-case font-medium text-muted-foreground">· ' + fmtDate(a.created_at) + '</span></time>' +
      '<h3 class="mt-2 text-lg font-bold font-heading text-foreground">' + esc(a.title) + '</h3>' +
      '<p class="mt-2 line-clamp-3 text-xs sm:text-sm leading-relaxed text-muted-foreground">' + esc(summaryOf(a)) + '</p></div>' +
      '<div class="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs">' +
      '<span class="text-muted-foreground">' + esc(a.category || '') + '</span>' +
      '<span class="text-primary font-bold flex items-center gap-1">Basahin pa <span aria-hidden="true">&rarr;</span></span>' +
      '</div></article>';
  }

  function message(text) {
    grid.innerHTML = '<p class="col-span-full text-center text-sm text-muted-foreground py-10">' + esc(text) + '</p>';
  }

  /* ---------------- Popup with the full post ---------------- */
  var modal = document.createElement('div');
  modal.id = 'ann-modal';
  modal.className = 'fixed inset-0 z-[70] hidden items-center justify-center bg-black/60 p-4 backdrop-blur-sm';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'ann-modal-title');
  modal.innerHTML =
    '<div class="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">' +
    '<button type="button" id="ann-modal-close" aria-label="Isara" ' +
    'class="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-lg leading-none text-white hover:bg-black/70">&times;</button>' +
    '<div id="ann-modal-scroll" class="overflow-y-auto"></div></div>';
  document.body.appendChild(modal);

  var scroller = modal.querySelector('#ann-modal-scroll');
  var galleryStep = null;   // set while a post with photos is open
  var lastFocus = null;

  function isOpen() { return !modal.classList.contains('hidden'); }

  function closePost() {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.body.style.overflow = '';
    galleryStep = null;
    scroller.innerHTML = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function openPost(id, trigger) {
    var a = posts[id];
    if (!a) return;
    lastFocus = trigger || null;

    var imgs = photosOf(a), idx = 0, gallery = '';
    if (imgs.length) {
      gallery = '<div class="relative bg-black">' +
        '<img id="ann-main" src="' + esc(imgs[0]) + '" alt="' + esc(a.title) + '" class="mx-auto block max-h-[55vh] w-full object-contain">' +
        (imgs.length > 1
          ? '<button type="button" data-nav="-1" aria-label="Nakaraang larawan" class="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-xl text-white hover:bg-black/70">&#8249;</button>' +
            '<button type="button" data-nav="1" aria-label="Susunod na larawan" class="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-xl text-white hover:bg-black/70">&#8250;</button>' +
            '<span id="ann-count" class="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">1 / ' + imgs.length + '</span>'
          : '') +
        '</div>' +
        (imgs.length > 1
          ? '<div class="flex gap-2 overflow-x-auto bg-secondary/40 p-3">' +
            imgs.map(function (u, i) {
              return '<button type="button" data-thumb="' + i + '" aria-label="Larawan ' + (i + 1) + '" class="h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ' + (i === 0 ? 'border-primary' : 'border-transparent') + '">' +
                '<img src="' + esc(u) + '" alt="" class="h-full w-full object-cover"></button>';
            }).join('') + '</div>'
          : '');
    }

    var url = safeUrl(a.link_url), right = '';
    if (url) {
      var ext = /^https?:/i.test(url);
      right = '<a href="' + esc(url) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') +
        ' class="text-primary font-bold hover:underline">' + esc(a.link_text || 'Tingnan') + (ext ? ' &#8599;' : '') + '</a>';
    }

    scroller.innerHTML = gallery +
      '<div class="p-6">' +
      '<div class="text-xs font-semibold uppercase tracking-wide text-primary">' + esc(a.label) +
      ' <span class="normal-case font-medium text-muted-foreground">· ' + fmtDate(a.created_at) + '</span></div>' +
      '<h2 id="ann-modal-title" class="mt-2 text-xl font-black font-heading text-foreground">' + esc(a.title) + '</h2>' +
      '<div class="mt-3 text-sm leading-relaxed text-foreground/80">' + fmt(a.body) + '</div>' +
      '<div class="mt-5 pt-3 border-t border-border flex items-center justify-between gap-3 text-xs">' +
      '<span class="text-muted-foreground">' + esc(a.category || '') + '</span>' + right + '</div></div>';
    scroller.scrollTop = 0;

    // photo gallery behaviour
    if (imgs.length) {
      var main = scroller.querySelector('#ann-main');
      var count = scroller.querySelector('#ann-count');
      var thumbs = Array.prototype.slice.call(scroller.querySelectorAll('[data-thumb]'));
      var show = function (i) {
        idx = (i + imgs.length) % imgs.length;
        main.src = imgs[idx];
        if (count) count.textContent = (idx + 1) + ' / ' + imgs.length;
        thumbs.forEach(function (t, k) {
          t.classList.toggle('border-primary', k === idx);
          t.classList.toggle('border-transparent', k !== idx);
        });
      };
      galleryStep = imgs.length > 1 ? function (d) { show(idx + d); } : null;
      scroller.onclick = function (e) {
        var nav = e.target.closest('[data-nav]');
        if (nav) { show(idx + parseInt(nav.getAttribute('data-nav'), 10)); return; }
        var th = e.target.closest('[data-thumb]');
        if (th) show(parseInt(th.getAttribute('data-thumb'), 10));
      };
    } else {
      galleryStep = null;
      scroller.onclick = null;
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';
    modal.querySelector('#ann-modal-close').focus();
  }

  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.closest('#ann-modal-close')) closePost();
  });
  document.addEventListener('keydown', function (e) {
    if (!isOpen()) return;
    if (e.key === 'Escape') closePost();
    else if (e.key === 'ArrowLeft' && galleryStep) galleryStep(-1);
    else if (e.key === 'ArrowRight' && galleryStep) galleryStep(1);
  });

  // open from the cards (mouse or keyboard)
  grid.addEventListener('click', function (e) {
    if (e.target.closest('a')) return;
    var el = e.target.closest('article[data-id]');
    if (el) openPost(el.getAttribute('data-id'), el);
  });
  grid.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var el = e.target.closest('article[data-id]');
    if (!el) return;
    e.preventDefault();
    openPost(el.getAttribute('data-id'), el);
  });

  /* ---------------- Load ---------------- */
  async function load() {
    var client = getClient();
    if (!client) { message('Hindi ma-load ang mga anunsyo (walang koneksyon sa database).'); return; }
    message('Naglo-load ng mga anunsyo...');
    var res = await client.from('announcements').select('*')
      .eq('published', true).order('created_at', { ascending: false });
    if (res.error) { console.error(res.error); message('Hindi ma-load ang mga anunsyo. Pakisubukang muli mamaya.'); return; }
    if (!res.data.length) { message('Wala pang anunsyo sa ngayon.'); return; }
    posts = {};
    res.data.forEach(function (a) { posts[a.id] = a; });
    grid.innerHTML = res.data.map(card).join('');
    if (window.lucide) lucide.createIcons();
  }

  load();
})();
