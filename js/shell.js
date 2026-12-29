/* Shared shell: menu, reading line, the 3D peak, arriving sections, pointer light. No dependencies. */
(function () {
  'use strict';
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches, mouse = matchMedia('(hover: hover)').matches;
  var all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  // ── Menu ──
  var gx = document.querySelector('.gx');
  if (gx) {
    var burger = gx.querySelector('.gx-burger'), drop = gx.querySelector('.gx-drop');
    var toggle = function (open) {
      gx.classList.toggle('open', open); burger.setAttribute('aria-expanded', open);
      gx.style.setProperty('--gxb', gx.getBoundingClientRect().bottom + 'px');
      document.documentElement.style.overflow = open ? 'hidden' : '';
      if (open && drop) drop.open = true;
      // Header buttons with no room on a phone (Logout, Admin, Get Pro) are listed in the menu instead
      var menu = gx.querySelector('.gx-menu'); all('.gx-x', menu).forEach(function (x) { x.remove(); });
      if (open) all('.gx-right .btn', gx).forEach(function (b) {
        var h = b.getAttribute('href'); if (b.offsetWidth || (h && all('a', menu).some(function (a) { return a.getAttribute('href') === h; }))) return;
        var a = document.createElement('a'); a.className = 'gx-x'; a.href = h || '#'; a.textContent = b.textContent;
        a.onclick = function (e) { e.preventDefault(); b.click(); }; menu.appendChild(a);
      });
    };
    if (burger) {
      burger.addEventListener('click', function () { toggle(!gx.classList.contains('open')); });
      gx.querySelector('.gx-menu').addEventListener('click', function (e) { if (e.target.closest('a')) { toggle(false); if (drop) drop.open = false; } });
      matchMedia('(min-width: 901px)').addEventListener('change', function () { toggle(false); if (drop) drop.open = false; });
    }
    document.addEventListener('click', function (e) { if (drop && drop.open && !gx.classList.contains('open') && !drop.contains(e.target)) drop.open = false; });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (gx.classList.contains('open')) { toggle(false); burger.focus(); } else if (drop && drop.open) { drop.open = false; drop.firstElementChild.focus(); }
    });
    var read = function () { var h = document.documentElement.scrollHeight - innerHeight; gx.style.setProperty('--read', h > 400 ? Math.min(1, scrollY / h) : 0); };
    addEventListener('scroll', read, { passive: true }); read();
  }

  // On phones the WhatsApp button waits until the first screen is passed, so it never covers it
  var fab = document.querySelector('.fab');
  if (fab) { var late = function () { fab.classList.toggle('late', innerWidth < 700 && scrollY < innerHeight * .7); }; addEventListener('scroll', late, { passive: true }); addEventListener('resize', late); late(); }

  // ── The peak: ridge lines in perspective, drawn far to near, each hiding what is behind it ──
  function peak(host) {
    var c = document.createElement('canvas'), g = c.getContext('2d'); if (!g) return;
    c.className = 'peak'; c.setAttribute('aria-hidden', 'true');
    host.classList.add('has-peak'); host.insertBefore(c, host.firstChild);
    var W, H, D, seen = false, raf = 0, last = 0, mx = 0, tx = 0, t0 = Math.random() * 50, big = host.hasAttribute('data-peak'), tall = big || host.classList.contains('t-hero'), text = host.querySelector('.hm'), low = 0;
    function size() {
      var r = c.getBoundingClientRect(); D = Math.min(devicePixelRatio || 1, 1.5);
      W = r.width; H = r.height; c.width = W * D; c.height = H * D;
      if (big && text.lastElementChild) low = text.lastElementChild.getBoundingClientRect().bottom - r.top;
      draw(performance.now());
    }
    function draw(now) {
      var t = t0 + now / 9000, narrow = W < 760, rows = narrow ? 22 : 34, step = narrow ? 7 : 9;
      var cx = narrow ? W * .62 : W * (big && text.querySelector('.ig-c') ? .56 : .73), wide = narrow ? W * .62 : Math.min(W * .3, 470), top = Math.min(H * (big ? .62 : .66), narrow ? 330 : 520), summit = tall && !(narrow && !big);
      if (!summit) top = 0; else if (narrow) { top = H * .855 - low - 62; if (top < 60) { top = 0; summit = false; } }
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = 'round';
      var sx = 0, sy = 1e9;
      for (var r = 0; r < rows; r++) {
        var z = r / (rows - 1), base = H * (narrow ? .8 : .7) + H * .42 * Math.pow(z, 1.5), near = .55 + z * .9;
        var shift = mx * (z - .3) * 60, front = Math.exp(-Math.pow((z - .26) / .24, 2));
        g.beginPath(); g.moveTo(-5, H + 5);
        for (var x = -step; x <= W + step; x += step) {
          var d = Math.abs(x - cx - shift) / wide, u = (x - shift) / 120;
          var rough = Math.sin(u * 1.7 + r * .9 + t) * .5 + Math.sin(u * 3.9 - r * 1.7) * .3 + Math.sin(u * 8.3 + r * 2.300) * .16;
          var m = d < 1 ? Math.pow(1 - d, 1.35) : 0, y = base - top * front * m * (1 + rough * .12 * d * 2) - (rough + .8) * 11 * near * (.5 + Math.min(1, d));
          g.lineTo(x, y);
          if (y < sy && d < .06) { sy = y; sx = x; }
        }
        g.lineTo(W + 5, H + 5); g.closePath(); g.fillStyle = '#101a43'; g.fill();
        var a = .16 + front * .5, k = g.createLinearGradient(cx + shift - wide, 0, cx + shift + wide, 0);
        k.addColorStop(0, 'rgba(120,142,222,' + a * (narrow ? .55 : .7) + ')'); k.addColorStop(.36, 'rgba(150,170,240,' + a + ')');
        k.addColorStop(.5, 'rgba(245,185,50,' + Math.min(1, summit ? a + front * .4 : a * .8) + ')');
        k.addColorStop(.64, 'rgba(150,170,240,' + a + ')'); k.addColorStop(1, 'rgba(120,142,222,' + a * .7 + ')');
        g.strokeStyle = k; g.lineWidth = .7 + z * .7; g.stroke();
      }
      if (!summit) return;
      var p = 1 + Math.sin(now / 700) * .15, h = g.createRadialGradient(sx, sy - 16, 0, sx, sy - 16, 46 * p);
      h.addColorStop(0, 'rgba(245,185,50,.55)'); h.addColorStop(1, 'rgba(245,185,50,0)');
      g.fillStyle = h; g.fillRect(sx - 60, sy - 76, 120, 120);
      g.beginPath(); g.arc(sx, sy - 16, narrow ? 6 : 9, 0, 7); g.fillStyle = '#f5b932'; g.fill();
    }
    function loop(now) {
      raf = seen && !document.hidden ? requestAnimationFrame(loop) : 0;
      if (now - last < 32) return; last = now; mx += (tx - mx) * .06; draw(now);
    }
    new ResizeObserver(size).observe(host); size();
    if (still) return;
    new IntersectionObserver(function (e) { seen = e[0].isIntersecting; if (seen && !raf) raf = requestAnimationFrame(loop); }).observe(host);
    document.addEventListener('visibilitychange', function () { if (seen && !raf) raf = requestAnimationFrame(loop); });
    if (mouse) host.addEventListener('pointermove', function (e) { tx = e.clientX / innerWidth * 2 - 1; });
  }
  all('[data-peak], .t-hero, .hero, .lp-hero, .lp2-hero, .layout #overview').forEach(peak);

  // ── Sections arrive as you reach them. Anything already on screen is left alone. ──
  if (!still && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting && e.boundingClientRect.top > 0) return;
        io.unobserve(e.target); e.target.classList.add('in');
        setTimeout(function () { e.target.classList.remove('rise', 'in'); e.target.style.removeProperty('--d'); }, 1500);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    all('[data-rise], .t-step, .t-feat, .t-plan, .layout .sec > h2, .stats, .ben-i, .who > div, .mods, .faqs, .section h2, .section .card').forEach(function (el) {
      if (el.getBoundingClientRect().top < innerHeight) return;
      var i = [].indexOf.call(el.parentNode.children, el);
      el.style.setProperty('--d', Math.min(i, 5) * 70 + 'ms'); el.classList.add('rise'); io.observe(el);
    });
  }

  // ── Light and tilt under the pointer ──
  if (mouse && !still) {
    document.addEventListener('pointermove', function (e) {
      var el = e.target.closest && e.target.closest('.lit'); if (!el) return;
      var r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      el.style.setProperty('--mx', x + 'px'); el.style.setProperty('--my', y + 'px');
      if (el.hasAttribute('data-tilt')) el.style.transform = 'perspective(1100px) rotateX(' + (.5 - y / r.height) * 5 + 'deg) rotateY(' + (x / r.width - .5) * 5 + 'deg)';
    }, { passive: true });
    all('[data-tilt]').forEach(function (el) { el.addEventListener('pointerleave', function () { el.style.transform = ''; }); });
  }
})();
