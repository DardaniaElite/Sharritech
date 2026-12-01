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
