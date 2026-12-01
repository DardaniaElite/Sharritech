/* Storefront interactions. Everything here is enhancement only:
   the site is fully navigable with JavaScript disabled. */
(function () {
  'use strict';

  /* ------------------------------------------------------ mobile drawer */
  var drawer = document.getElementById('drawer');
  var openBtn = document.querySelector('[data-open-drawer]');

  function openDrawer() {
    if (!drawer) return;
    drawer.hidden = false;
    drawer.setAttribute('data-open', 'true');
    document.body.style.overflow = 'hidden';
    if (openBtn) openBtn.setAttribute('aria-expanded', 'true');
    var first = drawer.querySelector('a, button');
    if (first) first.focus();
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.setAttribute('data-open', 'false');
    drawer.hidden = true;
    document.body.style.overflow = '';
    if (openBtn) {
      openBtn.setAttribute('aria-expanded', 'false');
      openBtn.focus();
    }
  }

  if (openBtn) openBtn.addEventListener('click', openDrawer);
  if (drawer) {
    drawer.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-drawer]')) closeDrawer();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && drawer.getAttribute('data-open') === 'true') closeDrawer();
    });
  }

  /* ------------------------------------------------------ product gallery */
  var gallery = document.querySelector('[data-gallery]');
  if (gallery) {
    var mainImage = gallery.querySelector('[data-gallery-image]');
    gallery.querySelectorAll('[data-thumb]').forEach(function (thumb) {
      thumb.addEventListener('click', function () {
        if (!mainImage) return;
        mainImage.src = thumb.getAttribute('data-thumb');
        gallery.querySelectorAll('[data-thumb]').forEach(function (other) {
          other.setAttribute('aria-current', other === thumb ? 'true' : 'false');
        });
      });
    });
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
