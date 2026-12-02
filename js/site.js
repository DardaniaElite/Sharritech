/* Storefront interactions. Everything here is enhancement only:
   the site is fully navigable with JavaScript disabled. */
(function () {
  'use strict';

  /* ------------------------------------------------------ mobile drawer
     The panel is marked role="dialog" aria-modal="true", which tells assistive
     technology that everything behind it is inert. That promise has to be kept:
     Tab must cycle inside the panel, and the rest of the page must not be
     reachable while it is open. */
  var drawer = document.getElementById('drawer');
  var openBtn = document.querySelector('[data-open-drawer]');
  var FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

  function drawerFocusables() {
    if (!drawer) return [];
    return Array.prototype.filter.call(
      drawer.querySelectorAll(FOCUSABLE),
      function (el) {
        return !el.hasAttribute('hidden') && el.getClientRects().length > 0;
      }
    );
  }

  function openDrawer() {
    if (!drawer) return;
    drawer.hidden = false;
    drawer.setAttribute('data-open', 'true');
    document.body.style.overflow = 'hidden';
    if (openBtn) {
      openBtn.setAttribute('aria-expanded', 'true');
      openBtn.setAttribute('tabindex', '-1');
    }
    var first = drawer.querySelector(FOCUSABLE);
    if (first) first.focus();
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.setAttribute('data-open', 'false');
    drawer.hidden = true;
    document.body.style.overflow = '';
    if (openBtn) {
      openBtn.setAttribute('aria-expanded', 'false');
      openBtn.removeAttribute('tabindex');
      openBtn.focus();
    }
  }

  if (openBtn) openBtn.addEventListener('click', openDrawer);
  if (drawer) {
    drawer.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-drawer]')) closeDrawer();
    });
    document.addEventListener('keydown', function (event) {
      var isOpen = drawer.getAttribute('data-open') === 'true';
      if (!isOpen) return;

      if (event.key === 'Escape') {
        closeDrawer();
        return;
      }

      if (event.key !== 'Tab') return;

      // Cycle focus within the open panel instead of letting it escape to the
      // page behind the modal.
      var items = drawerFocusables();
      if (!items.length) return;

      var first = items[0];
      var last = items[items.length - 1];
      var active = document.activeElement;

      if (event.shiftKey && (active === first || !drawer.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !drawer.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* ------------------------------------------------------ product gallery
     One photo per product today, but the shop will add more, so the controls
     are real navigation: left/right arrows, swiping on touch, and the arrow
     keys. Clicking the main image opens it full size. The counter tells the
     visitor where they are, which matters once a product has several angles. */
  var gallery = document.querySelector('[data-gallery]');
  if (gallery) {
    var mainImage = gallery.querySelector('[data-gallery-image]');
    var thumbs = Array.prototype.slice.call(gallery.querySelectorAll('[data-thumb]'));
    var counter = gallery.querySelector('[data-gallery-count]');
    var index = 0;

    var show = function (next) {
      if (!thumbs.length || !mainImage) return;
      // Wrap, so the last photo's right arrow returns to the first.
      index = ((next % thumbs.length) + thumbs.length) % thumbs.length;

      var src = thumbs[index].getAttribute('data-thumb');
      mainImage.src = src;
      mainImage.srcset = '';

      thumbs.forEach(function (thumb, i) {
        var current = i === index;
        thumb.setAttribute('aria-current', current ? 'true' : 'false');
        thumb.setAttribute('aria-selected', current ? 'true' : 'false');
        // Roving tabindex: the strip is one stop in the tab order, not N.
        thumb.tabIndex = current ? 0 : -1;
      });

      if (counter) {
        counter.textContent = index + 1 + ' / ' + thumbs.length;
      }
    };

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var crossfade = function () {
      if (!mainImage || reduce) return;
      mainImage.classList.remove('is-changing');
      // Force a reflow so the animation restarts on a repeat press.
      void mainImage.offsetWidth;
      mainImage.classList.add('is-changing');
    };

    var go = function (next) {
      crossfade();
      show(next);
    };

    thumbs.forEach(function (thumb, i) {
      thumb.addEventListener('click', function () {
        go(i);
        thumb.focus();
      });
      // Left/right inside the strip moves between photos.
      thumb.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          var step = event.key === 'ArrowRight' ? 1 : -1;
          go(index + step);
          if (thumbs[index]) thumbs[index].focus();
        }
      });
    });

    var prev = gallery.querySelector('[data-gallery-prev]');
    var next = gallery.querySelector('[data-gallery-next]');
    if (prev) prev.addEventListener('click', function () { go(index - 1); });
    if (next) next.addEventListener('click', function () { go(index + 1); });

    // Arrow keys anywhere in the gallery, as long as focus is not in a field.
    gallery.addEventListener('keydown', function (event) {
      if (event.target.matches('input, textarea, select')) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1); }
    });

    // Swipe on touch. A short horizontal drag is a page turn; a vertical one
    // is the visitor trying to scroll, so it is ignored.
    var startX = 0;
    var startY = 0;
    var tracking = false;
    var main = gallery.querySelector('[data-gallery-main]');
    if (main && thumbs.length > 1) {
      main.addEventListener('touchstart', function (event) {
        if (event.touches.length !== 1) return;
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        tracking = true;
      }, { passive: true });

      main.addEventListener('touchend', function (event) {
        if (!tracking) return;
        tracking = false;
        var touch = event.changedTouches[0];
        var dx = touch.clientX - startX;
        var dy = touch.clientY - startY;
        if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
        go(index + (dx < 0 ? 1 : -1));
      }, { passive: true });
    }

    // Start with exactly one thumbnail reachable by Tab.
    show(0);
  }

  /* ------------------------------------------------------ hover magnifier
     Drag the cursor over the photo and it becomes a zoom lens: the glass
     follows the pointer at 3x, and clicking locks it so the glass can be moved
     around independently. Clicking again releases it. Labels follow whatever
     mode the visitor is in, and none of it runs on touch (there is no hover to
     magnify) or for reduced-motion preferences. */
  var zoomBox = document.querySelector('[data-gallery-main]');
  var zoomImg = zoomBox && zoomBox.querySelector('[data-gallery-image]');
  var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var stillMode = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (zoomBox && zoomImg && canHover) {
    var ZOOM = 3;          // magnification
    var GLASS = 190;       // lens diameter in px
    var glass = document.createElement('div');
    glass.className = 'zoom-glass';
    glass.setAttribute('aria-hidden', 'true');
    glass.hidden = true;
    zoomBox.appendChild(glass);

    // The lens shows the same file at 3x, positioned so the point under the
    // cursor is the point at the centre of the glass.
    var paint = function (x, y) {
      var rect = zoomBox.getBoundingClientRect();
      var px = (x - rect.left) / rect.width;
      var py = (y - rect.top) / rect.height;
      glass.style.backgroundImage = 'url("' + zoomImg.src + '")';
      glass.style.backgroundSize = rect.width * ZOOM + 'px ' + rect.height * ZOOM + 'px';
      glass.style.backgroundPosition =
        -(px * rect.width * ZOOM - GLASS / 2) + 'px ' + -(py * rect.height * ZOOM - GLASS / 2) + 'px';
      glass.style.left = x - rect.left + 'px';
      glass.style.top = y - rect.top + 'px';
    };

    /* One visible hint, so the feature is discoverable: without it a visitor
       has no reason to think the photo can be magnified at all. */
    var hint = zoomBox.querySelector('[data-zoom-hint]');
    var setMode = function (mode) {
      if (mode === 'idle') zoomBox.removeAttribute('data-zoom');
      else zoomBox.setAttribute('data-zoom', mode);
      if (!hint) return;
      hint.textContent = hint.getAttribute(mode === 'locked' ? 'data-label-unlock' : 'data-label-zoom');
    };

    var inside = function (event) {
      return event.target === zoomImg || event.target === zoomBox;
    };

    // Hover: lens tracks the cursor.
    zoomBox.addEventListener('pointermove', function (event) {
      if (zoomBox.getAttribute('data-zoom') === 'locked') return;
      if (!inside(event)) { glass.hidden = true; zoomBox.removeAttribute('data-zoom'); return; }
      glass.hidden = false;
      paint(event.clientX, event.clientY);
      zoomBox.setAttribute('data-zoom', 'hover');
    });

    zoomBox.addEventListener('pointerleave', function () {
      if (zoomBox.getAttribute('data-zoom') !== 'locked') {
        glass.hidden = true;
        zoomBox.removeAttribute('data-zoom');
      }
    });

    // Click: lock the glass in place, or release it.
    zoomBox.addEventListener('click', function (event) {
      if (event.target.closest('button, a')) return;   // the arrows are not a zoom target
      if (!inside(event)) return;
      if (zoomBox.getAttribute('data-zoom') === 'locked') {
        zoomBox.removeAttribute('data-zoom');
        glass.hidden = true;
        setMode('idle');
        return;
      }
      event.preventDefault();
      glass.hidden = false;
      paint(event.clientX, event.clientY);
      setMode('locked');
    });

    // Keyboard: Enter or Space toggles the same lock, on the photo itself.
    /* Keyboard parity: the photo itself is the control, so Enter and Space do
       what a click does for everyone else. */
    zoomImg.setAttribute('tabindex', '0');
    zoomImg.setAttribute('role', 'button');
    setMode('idle');

    zoomImg.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      var rect = zoomBox.getBoundingClientRect();
      if (zoomBox.getAttribute('data-zoom') === 'locked') {
        zoomBox.removeAttribute('data-zoom');
        glass.hidden = true;
        setMode('idle');
      } else {
        glass.hidden = false;
        paint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        setMode('locked');
      }
    });

    if (stillMode) zoomBox.setAttribute('data-zoom-still', '');
  }

  /* ------------------------------------------------- auto-submit selects */
  document.querySelectorAll('[data-autosubmit]').forEach(function (select) {
    select.addEventListener('change', function () {
      if (select.form) select.form.submit();
    });
  });

  /* -------------------------------------------------- static catalogue search
     GitHub Pages has no server, so search runs in the browser over the cards
     already on the page. On the Node app the form posts normally and this is a
     no-op, because the request never reaches a page with data-static-form. */
  var staticForm = document.querySelector('form[data-static-form]');
  var catalog = document.querySelector('[data-catalog]');

  if (staticForm && catalog) {
    var cards = Array.prototype.slice.call(catalog.querySelectorAll('.product-card'));
    var empty = catalog.querySelector('[data-catalog-empty]');
    var counter = catalog.querySelector('[data-catalog-count]');

    function normalise(text) {
      return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''); // so "kërko" matches "kerko"
    }

    function applyFilter(term) {
      var needle = normalise(term.trim());
      var shown = 0;

      cards.forEach(function (card) {
        var haystack = normalise(card.textContent);
        var match = !needle || haystack.indexOf(needle) > -1;
        card.hidden = !match;
        if (match) shown += 1;
      });

      if (empty) empty.hidden = shown !== 0;
      if (counter) counter.textContent = String(shown);

      // Keep the URL shareable without reloading the page.
      var url = new URL(window.location.href);
      if (needle) url.searchParams.set('q', term.trim());
      else url.searchParams.delete('q');
      window.history.replaceState({}, '', url);
    }

    staticForm.addEventListener('submit', function (event) {
      event.preventDefault();
      applyFilter(staticForm.querySelector('input[name="q"]').value);
    });

    var box = staticForm.querySelector('input[name="q"]');
    if (box) {
      var timer;
      box.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          applyFilter(box.value);
        }, 140);
      });
    }

    // Honour ?q= on load so a shared search link works.
    var initial = new URLSearchParams(window.location.search).get('q');
    if (initial) {
      if (box) box.value = initial;
      applyFilter(initial);
    }
  }

  /* -------------------------------------------------- static enquiry form
     The static export has no server: GitHub Pages answers a POST to a file
     with 405 Method Not Allowed, so pressing Send looked like it worked and
     went nowhere. The build marks those forms data-static-contact and drops a
     visible notice next to them. Here Send becomes a mailto: draft built from
     whatever the visitor typed, so their words are not lost. */
  document.querySelectorAll('form[data-static-contact]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();

      var value = function (name) {
        var field = form.querySelector('[name="' + name + '"]');
        return field ? String(field.value || '').trim() : '';
      };

      var body = [
        value('message'),
        '',
        value('name') ? '— ' + value('name') : '',
        value('phone') ? value('phone') : '',
        value('email') ? value('email') : '',
      ]
        .join('\n')
        .trim();

      var subject = document.documentElement.lang === 'en'
        ? 'Enquiry from the SharriTech website'
        : document.documentElement.lang === 'de'
        ? 'Anfrage über die SharriTech-Website'
        : 'Kërkesë nga faqja e SharriTech';

      window.location.href =
        'mailto:info@sharritech.com?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(body);
    });
  });

  /* --------------------------------------------------- product card depth
     The shop photos are flat single-angle shots, so there is no real 360 view
     to show. Instead the card gives a gentle parallax tilt under the pointer,
     which reads as depth without pretending to be a turntable. Pointer-only:
     touch devices keep the static image, and reduced-motion users get nothing. */
  var finePointer = window.matchMedia
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var reducedMotion = window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (finePointer && !reducedMotion) {
    var MAX_TILT = 7; // degrees; any more and product text starts to warp

    document.querySelectorAll('.product-card .media, .gallery-main').forEach(function (media) {
      var img = media.querySelector('img');
      if (!img) return;

      var limit = media.classList.contains('gallery-main') ? 4 : MAX_TILT;
      var frame = 0;

      function paint(event) {
        var box = media.getBoundingClientRect();
        if (!box.width || !box.height) return;

        // -1 … 1, where 0 is dead centre.
        var px = (event.clientX - box.left) / box.width;
        var py = (event.clientY - box.top) / box.height;
        var tx = Math.min(1, Math.max(0, px));
        var ty = Math.min(1, Math.max(0, py));

        img.style.setProperty('--ry', ((tx - 0.5) * 2 * limit).toFixed(2) + 'deg');
        img.style.setProperty('--rx', ((0.5 - ty) * 2 * limit * 0.7).toFixed(2) + 'deg');
        media.style.setProperty('--mx', (tx * 100).toFixed(1) + '%');
        media.style.setProperty('--my', (ty * 100).toFixed(1) + '%');
      }

      media.addEventListener('pointermove', function (event) {
        if (frame) return;
        frame = window.requestAnimationFrame(function () {
          frame = 0;
          paint(event);
        });
      });

      media.addEventListener('pointerleave', function () {
        if (frame) {
          window.cancelAnimationFrame(frame);
          frame = 0;
        }
        img.style.removeProperty('--rx');
        img.style.removeProperty('--ry');
        media.style.removeProperty('--mx');
        media.style.removeProperty('--my');
      });
    });
  }

  /* --------------------------------------------------- clear search box */
  document.querySelectorAll('input[type="search"]').forEach(function (input) {
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        input.value = '';
        if (input.form && input.value === '') input.form.submit();
      }
    });
  });
})();
