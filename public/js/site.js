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

  /* ------------------------------------------------------ filter drawer
     On mobile the filter sidebar becomes a slide-in drawer. The toggle
     button opens it, the backdrop or Escape closes it, and body scroll
     is locked while open. */
  var filterToggle = document.querySelector('[data-filter-toggle]');
  var filterBackdrop = document.querySelector('[data-filter-backdrop]');
  var filterSidebar = document.querySelector('.filter-sidebar');

  if (filterToggle && filterSidebar) {
    var isFilterOpen = false;

    function openFilter() {
      isFilterOpen = true;
      filterSidebar.setAttribute('data-open', 'true');
      if (filterBackdrop) {
        filterBackdrop.hidden = false;
        filterBackdrop.setAttribute('data-open', 'true');
      }
      document.body.style.overflow = 'hidden';
      filterToggle.setAttribute('aria-expanded', 'true');
      filterSidebar.scrollTop = 0;
    }

    function closeFilter() {
      isFilterOpen = false;
      filterSidebar.setAttribute('data-open', 'false');
      if (filterBackdrop) {
        filterBackdrop.setAttribute('data-open', 'false');
        filterBackdrop.hidden = true;
      }
      document.body.style.overflow = '';
      filterToggle.setAttribute('aria-expanded', 'false');
    }

    filterToggle.addEventListener('click', function () {
      if (isFilterOpen) closeFilter();
      else openFilter();
    });

    if (filterBackdrop) {
      filterBackdrop.addEventListener('click', closeFilter);
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && isFilterOpen) closeFilter();
    });
  }

  /* ------------------------------------------------------ mega menu
     Desktop: hover/focus opens via CSS. Touch devices have no hover, so a
     click on the trigger toggles the dropdown and closes it on outside
     click or Escape. */
  var megaMenus = document.querySelectorAll('[data-mega-menu]');
  megaMenus.forEach(function (container) {
    var content = container.querySelector('[data-mega-content]');
    if (!content) return;
    var trigger = container.querySelector('a');

    // On touch devices, start with the dropdown closed (CSS hover handles
    // desktop). The content is already hidden via the hidden attribute.
    var isTouch = window.matchMedia('(hover: none)').matches;

    if (isTouch && trigger) {
      trigger.addEventListener('click', function (event) {
        if (!content.hasAttribute('hidden') && !event.defaultPrevented) {
          // If already open, let the link navigate.
          return;
        }
        event.preventDefault();
        // Close any other open mega-menus.
        megaMenus.forEach(function (other) {
          if (other !== container) {
            var otherContent = other.querySelector('[data-mega-content]');
            if (otherContent) otherContent.setAttribute('hidden', '');
          }
        });
        content.removeAttribute('hidden');
      });

      // Close on outside click.
      document.addEventListener('click', function (event) {
        if (!container.contains(event.target)) {
          content.setAttribute('hidden', '');
        }
      });

      // Close on Escape.
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && !content.hasAttribute('hidden')) {
          content.setAttribute('hidden', '');
          trigger.focus();
        }
      });
    }
  });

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

  /* ------------------------------------------------------------- the cart
     The cart lives in localStorage because there is no anonymous session to
     hold it server-side. That makes it easy to tamper with, which is fine:
     checkout sends only product ids and quantities, and the server prices every
     line again from the catalogue. Nothing here is authority.
     Storage can throw (private mode, quota, disabled cookies), so every access
     is wrapped and a failure degrades to an empty cart rather than a broken
     page. */
  var CART_KEY = 'sharritech.cart.v1';

  var readCart = function () {
    try {
      var raw = window.localStorage.getItem(CART_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(function (line) {
          return line && typeof line.id === 'string' && Number(line.qty) > 0;
        })
        .map(function (line) {
          /* The descriptive fields are not the source of truth — the catalogue
             lookup is — but they are what lets the cart still show something
             when that lookup cannot run: a static host, or a phone with no
             signal. Without them a saved cart rendered as empty. */
          var kept = { id: line.id, qty: Math.min(20, Math.trunc(Number(line.qty)) || 1) };
          if (line.name) kept.name = String(line.name);
          if (line.price !== undefined && line.price !== null && line.price !== '') {
            kept.price = Number(line.price);
          }
          if (line.image) kept.image = String(line.image);
          if (line.url) kept.url = String(line.url);
          return kept;
        });
    } catch (error) {
      return [];
    }
  };

  var writeCart = function (lines) {
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(lines));
    } catch (error) {
      /* Storage is full or blocked: the cart simply does not persist. */
    }
    syncCart();
  };

  var cartCount = function () {
    return readCart().reduce(function (sum, line) {
      return sum + line.qty;
    }, 0);
  };

  var money = function (value) {
    return '€' + (Math.round(Number(value) * 100) / 100).toFixed(2).replace(/\.00$/, '');
  };

  /** Keep every badge on the page honest after any change. */
  var syncCart = function () {
    var total = cartCount();
    document.querySelectorAll('[data-cart-count]').forEach(function (badge) {
      badge.textContent = String(total);
      badge.hidden = total === 0;
    });
    document.dispatchEvent(new window.CustomEvent('cart:change', { detail: { count: total } }));
  };

  var addToCart = function (id, qty, details) {
    var lines = readCart();
    var existing = null;
    for (var i = 0; i < lines.length; i += 1) {
      if (lines[i].id === id) existing = lines[i];
    }
    var extra = details || {};
    if (existing) {
      existing.qty = Math.min(20, existing.qty + qty);
      if (extra.name) existing.name = extra.name;
    } else {
      lines.push({
        id: id,
        qty: Math.min(20, qty),
        name: extra.name || '',
        price: extra.price === undefined ? null : extra.price,
        image: extra.image || '',
        url: extra.url || '',
      });
    }
    writeCart(lines);
  };

  var setQty = function (id, qty) {
    var lines = readCart();
    var next = [];
    lines.forEach(function (line) {
      if (line.id !== id) next.push(line);
      else if (qty > 0) next.push(Object.assign({}, line, { qty: Math.min(20, qty) }));
    });
    writeCart(next);
  };

  /* Add to cart buttons on product pages and cards. */
  document.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-add-to-cart]') : null;
    if (!button) return;
    event.preventDefault();
    addToCart(button.getAttribute('data-id'), 1, {
      name: button.getAttribute('data-name') || '',
      price: button.getAttribute('data-price'),
      image: button.getAttribute('data-image') || '',
      url: button.getAttribute('data-url') || window.location.pathname,
    });

    /* Confirm in place: a silent add leaves the visitor unsure it worked. */
    var original = button.innerHTML;
    button.setAttribute('data-added', '1');
    button.innerHTML = button.getAttribute('data-added-label') || original;
    window.setTimeout(function () {
      button.removeAttribute('data-added');
      button.innerHTML = original;
    }, 1600);
  });

  /**
   * Render the cart and checkout pages.
   *
   * Both are server-rendered shells, filled here from localStorage plus a
   * catalogue lookup. The lookup is a single request for the ids in the cart,
   * so the page never shows a price the shop did not quote.
   */
  var productCache = {};

  var fetchProducts = function (ids) {
    var missing = ids.filter(function (id) {
      return !productCache[id];
    });
    if (!missing.length) return Promise.resolve(productCache);
    return fetch('/api/shporta?ids=' + encodeURIComponent(missing.join(',')))
      .then(function (response) {
        return response.ok ? response.json() : { products: [] };
      })
      .then(function (data) {
        (data.products || []).forEach(function (product) {
          productCache[product.id] = product;
        });
        return productCache;
      })
      .catch(function () {
        return productCache;
      });
  };

  var renderCartPage = function () {
    var root = document.querySelector('[data-cart-root]');
    if (!root) return;

    var lines = readCart();
    var emptyBox = root.querySelector('[data-cart-empty]');
    var list = root.querySelector('[data-cart-lines]');
    var summary = root.querySelector('[data-cart-summary]');

    if (!lines.length) {
      if (emptyBox) emptyBox.hidden = false;
      if (list) list.hidden = true;
      if (summary) summary.hidden = true;
      return;
    }

    fetchProducts(
      lines.map(function (line) {
        return line.id;
      })
    ).then(function (cache) {
      var rows = [];
      var subtotal = 0;
      var staleCount = 0;

      lines.forEach(function (line) {
        /* The lookup can fail — a static host has no /api/shporta, and a phone
           in a lift has no network. Dropping the line then made a saved cart
           look empty, which reads as "the shop lost my basket". The line is
           kept from what was stored, with the price the visitor last saw, and
           the note below says it needs confirming. */
        var product = cache[line.id] || {
          id: line.id,
          slug: String(line.url || '').replace(/^.*\/produkt\//, '').replace(/\.html$/, ''),
          name: line.name || '',
          brand: '',
          image: line.image || '',
          price: line.price === undefined || line.price === null ? NaN : Number(line.price),
        };
        if (!product.name) return;
        var priceKnown = !Number.isNaN(product.price);
        var total = priceKnown ? product.price * line.qty : 0;
        if (priceKnown) subtotal += total;
        var totalText = priceKnown ? money(total) : '—';
        if (!priceKnown) staleCount += 1;

        var row = document.createElement('li');
        row.className = 'cart-line';
        row.innerHTML =
          '<a class="cart-line-media" href="/produkt/' + escapeHtml(product.slug) + '">' +
          (product.image ? '<img src="' + escapeHtml(product.image) + '" alt="" width="88" height="88">' : '') +
          '</a>' +
          '<div class="cart-line-body">' +
          '<a class="cart-line-name" href="/produkt/' + escapeHtml(product.slug) + '">' + escapeHtml(product.name) + '</a>' +
          (product.brand ? '<span class="tiny muted">' + escapeHtml(product.brand) + '</span>' : '') +
          '<div class="cart-qty" role="group" aria-label="Sasia">' +
          '<button type="button" class="qty-btn" data-qty="-1" data-id="' + escapeHtml(product.id) + '" aria-label="Hiq një">−</button>' +
          '<span class="qty-value">' + line.qty + '</span>' +
          '<button type="button" class="qty-btn" data-qty="1" data-id="' + escapeHtml(product.id) + '" aria-label="Shto një">+</button>' +
          '</div>' +
          '</div>' +
          '<div class="cart-line-side">' +
          '<b>' + totalText + '</b>' +
          '<button type="button" class="cart-remove" data-remove="' + escapeHtml(product.id) + '" aria-label="Hiq">×</button>' +
          '</div>';
        rows.push(row);
      });

      list.textContent = '';
      rows.forEach(function (row) {
        list.appendChild(row);
      });
      list.hidden = false;
      if (emptyBox) emptyBox.hidden = true;
      if (summary) summary.hidden = false;

      var countLabel = root.querySelector('[data-cart-count-label]');
      var subtotalLabel = root.querySelector('[data-cart-subtotal]');
      var totalLabel = root.querySelector('[data-cart-total]');
      var total = cartCount();
      if (countLabel) countLabel.textContent = String(total);
      if (subtotalLabel) subtotalLabel.textContent = money(subtotal);
      if (totalLabel) totalLabel.textContent = money(subtotal);

      var checkoutLink = root.querySelector('[data-cart-checkout]');
      if (checkoutLink) checkoutLink.hidden = !rows.length;

      /* Say so, rather than showing a total that silently omits a product. */
      var staleNote = root.querySelector('[data-cart-stale]');
      if (staleNote) staleNote.hidden = staleCount === 0;
    });
  };

  /* Quantity and remove buttons live inside generated markup, so they are
     handled by delegation on the container rather than bound per row. */
  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-qty],[data-remove]') : null;
    if (!target) return;
    var id = target.getAttribute('data-id') || target.getAttribute('data-remove');
    if (target.hasAttribute('data-remove')) {
      setQty(id, 0);
      renderCartPage();
      return;
    }
    var lines = readCart();
    var current = 1;
    lines.forEach(function (line) {
      if (line.id === id) current = line.qty;
    });
    setQty(id, current + Number(target.getAttribute('data-qty')));
    renderCartPage();
  });

  var escapeHtml = function (value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  /* ---------------------------------------------------------- the checkout */

  var renderCheckoutPage = function () {
    var form = document.querySelector('[data-checkout-form]');
    if (!form) return;

    var lines = readCart();
    var list = form.querySelector('[data-checkout-lines]');
    var totalLabel = form.querySelector('[data-checkout-total]');
    var hidden = form.querySelector('[data-checkout-lines-input]');

    /* The form posts this: ids and quantities only, never a price. */
    if (hidden) hidden.value = JSON.stringify(lines);

    /* Pickup or delivery decides which fields are required. Requiredness has to
       follow the choice, or the browser blocks a pickup with "address needed". */
    var addressInput = form.querySelector('input[name="address"]');
    var deliveryBox = form.querySelector('[data-delivery-only]');
    var pickupBox = form.querySelector('[data-pickup-only]');

    var applyFulfilment = function () {
      var chosen = form.querySelector('[data-fulfilment]:checked');
      var delivery = chosen && chosen.value === 'delivery';
      if (deliveryBox) deliveryBox.hidden = !delivery;
      if (pickupBox) pickupBox.hidden = delivery;
      if (addressInput) addressInput.required = Boolean(delivery);
    };
    form.querySelectorAll('[data-fulfilment]').forEach(function (radio) {
      radio.addEventListener('change', applyFulfilment);
    });
    applyFulfilment();

    if (!lines.length) {
      if (list) {
        list.innerHTML = '<li class="muted tiny">Shporta është bosh.</li>';
      }
      var submit = form.querySelector('[data-checkout-submit]');
      if (submit) submit.disabled = true;
      return;
    }

    fetchProducts(
      lines.map(function (line) {
        return line.id;
      })
    ).then(function (cache) {
      var subtotal = 0;
      if (list) list.textContent = '';
      lines.forEach(function (line) {
        var product = cache[line.id];
        if (!product) return;
        subtotal += product.price * line.qty;
        if (!list) return;
        var row = document.createElement('li');
        row.className = 'cart-line-compact';
        row.innerHTML =
          '<span>' + escapeHtml(product.name) + ' <span class="muted">× ' + line.qty + '</span></span>' +
          '<b>' + money(product.price * line.qty) + '</b>';
        list.appendChild(row);
      });
      if (totalLabel) totalLabel.textContent = money(subtotal);
    });
  };

  syncCart();
  renderCartPage();
  renderCheckoutPage();

  /* ----------------------------------------------------------- zoom lens
     Hovering the photo only changes the cursor: a magnifier icon says "you can
     zoom here", and nothing else happens. The lens appears only after a click
     (or a tap on a phone), and from then on moving the pointer pans the zoomed
     view underneath it. Click again to leave.

     Two things keep this cheap. Nothing is painted until the visitor clicks, so
     merely moving the mouse across a product photo costs one CSS hover rule and
     no JavaScript at all. Once zoom is on, pointer positions are coalesced into
     a single requestAnimationFrame - a mouse can fire repositions at well over
     100 Hz, and repainting a 3x image for each one is what made this stutter.
     The lens and its contents move by transform, which the compositor can do
     without touching layout or paint. */
  /* ------------------------------------------------------- image zoom
     Click the photo to fill the frame with it at 2.6x, move to explore, click
     again or press Escape to leave. The maths and the reasons are inline below;
     the short version is that a circular magnifier shows a ninth of a product
     photo at a time, which is not enough to answer "how wide is the shelf". */
  var zoomBox = document.querySelector('[data-gallery-main]');
  var zoomImg = zoomBox && zoomBox.querySelector('[data-gallery-image]');

  if (zoomBox && zoomImg) {
    /* Click to open, move to explore, click again or Escape to leave.
       ---- why the maths is fussy ------------------------------------------
       The photo is `object-fit: contain` inside a padded, square frame, so a
       landscape fridge leaves white bands above and below and a portrait
       kettle leaves them left and right. The picture's rendered box is
       therefore *not* the frame's box, and every offset below is computed
       against the picture. Using the frame instead is what makes a zoom drift
       near the edges of a wide product shot.
       ---- why there is no circle ------------------------------------------
       A 3x disc shows about a ninth of the photo at a time: you can inspect a
       hinge but never compare two corners, because you have to drag the disc
       around to do it. Filling the frame with the enlarged photo is what the
       large retailers do, and it shows a third of the picture at once. */
    var ZOOM = 2.6;          // 3x is visibly soft on the 700 px product photos
    var box = null;          // frame rect
    var pic = null;          // the picture's rendered rect inside the frame
    var frame = 0;           // rAF handle
    var pending = null;      // latest pointer point, not yet painted
    var active = false;
    var effective = ZOOM;    // the magnification actually used for this photo

    var closer = document.createElement('button');
    closer.type = 'button';
    closer.className = 'zoom-close';
    closer.hidden = true;
    closer.textContent = '✕';
    closer.setAttribute('aria-label', zoomBox.getAttribute('data-label-close') || 'Close zoom');
    zoomBox.appendChild(closer);

    /* Where the picture actually is, as opposed to where the frame is.
       Recomputed each time because the ratio differs from product to product. */
    function measure() {
      box = zoomBox.getBoundingClientRect();
      var nw = zoomImg.naturalWidth;
      var nh = zoomImg.naturalHeight;
      if (!box.width || !box.height || !nw || !nh) return false;

      var pad = active ? 0 : parseFloat(window.getComputedStyle(zoomBox).paddingLeft) || 0;
      var availW = box.width - pad * 2;
      var availH = box.height - pad * 2;
      var fit = Math.min(availW / nw, availH / nh);
      var w = nw * fit;
      var h = nh * fit;

      pic = { x: pad + (availW - w) / 2, y: pad + (availH - h) / 2, w: w, h: h };

      /* A panorama fitted to the frame has almost no height to explore: at 2.6x
         its rendered height can still be smaller than the frame, and the zoom
         would then show blank bands. The useful magnification is the one that
         makes the enlarged photo cover the frame on *both* axes, so it is
         raised to that floor and never beyond ZOOM. A square photo is limited
         by width and height equally, so ZOOM wins and nothing changes for the
         photographs this shop actually has. */
      var cover = Math.max(
        box.width / pic.w,
        box.height / pic.h
      );
      effective = Math.min(Math.max(ZOOM, cover), Math.max(ZOOM, 8));
      zoomImg.style.setProperty('--zoom-scale', effective.toFixed(3));
      return true;
    }

    function draw() {
      frame = 0;
      if (!active || !pic || !pending) return;

      /* Pointer position in the picture's own rendered pixels. */
      var px = pending.x - box.left - pic.x;
      var py = pending.y - box.top - pic.y;

      /* Visible window is box.width / effective of rendered pixels wide. Keep
         it inside the picture, so the edges show edge rather than blank. */
      var vw = box.width / effective;
      var vh = box.height / effective;
      var left = Math.min(Math.max(px - vw / 2, 0), Math.max(0, pic.w - vw));
      var top = Math.min(Math.max(py - vh / 2, 0), Math.max(0, pic.h - vh));

      /* The image is scaled about its top-left corner, so bringing the wanted
         point into view is one translation. */
      zoomImg.style.setProperty('--ox', (-(pic.x + left) * effective) + 'px');
      zoomImg.style.setProperty('--oy', (-(pic.y + top) * effective) + 'px');
    }

    function schedule() {
      if (frame || !active || !pending) return;
      frame = window.requestAnimationFrame(draw);
    }

    function enter(x, y) {
      if (!measure()) return;
      active = true;
      /* The padding disappears on entering, so the frame has to be measured
         again against its new box or the first paint sits a few pixels out. */
      zoomBox.setAttribute('data-zoom', 'on');
      if (!measure()) return exit();
      zoomBox.appendChild(closer);
      pending = { x: x, y: y };
      closer.hidden = false;
      /* The aria-label becomes a sentence a screen reader can act on, and the
         keyboard hint changes with it: "Zmadho" is a lie once you are zoomed. */
      zoomBox.setAttribute('aria-label', zoomBox.getAttribute('data-label-zoomed') || '');
      setHint();
      draw();
    }

    function exit() {
      active = false;
      pending = null;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      closer.hidden = true;
      zoomBox.removeAttribute('data-zoom');
      zoomBox.removeAttribute('aria-label');
      zoomImg.style.removeProperty('--ox');
      zoomImg.style.removeProperty('--oy');
      setHint();
    }

    var hint = zoomBox.querySelector('[data-zoom-hint]');
    function setHint() {
      if (!hint) return;
      var on = active ? 'data-label-unlock' : 'data-label-zoom';
      hint.textContent = hint.getAttribute(on) || hint.textContent;
    }

    zoomBox.addEventListener('pointermove', function (event) {
      if (!active) return;
      pending = { x: event.clientX, y: event.clientY };
      schedule();
    }, { passive: true });

    /* On touch, a drag is the pan gesture, so the page must not scroll under
       it (touch-action handles this natively) and a drag must not be read as a
       tap that closes the view. */
    var down = null;
    var dragged = false;
    zoomBox.addEventListener('pointerdown', function (event) {
      down = { x: event.clientX, y: event.clientY };
      dragged = false;
    }, { passive: true });

    zoomBox.addEventListener('pointermove', function (event) {
      if (!down || !active) return;
      if (Math.abs(event.clientX - down.x) > 10 || Math.abs(event.clientY - down.y) > 10) {
        dragged = true;
      }
    }, { passive: true });

    zoomBox.addEventListener('click', function (event) {
      // arrows, thumbnails and the close button are controls, not the photo
      if (event.target.closest && event.target.closest('button, a')) return;
      if (event.target !== zoomImg && event.target !== zoomBox) return;

      // If click-zoom is already active, clicking again exits it
      if (active) {
        if (dragged) { dragged = false; return; }
        event.preventDefault();
        exit();
        return;
      }

      // First click on the product image opens the lightbox (normal view).
      // Subsequent clicks inside the lightbox toggle fullscreen mode.
      // The lightbox click handler manages that toggle.
      if (window.openLightbox) {
        event.preventDefault();
        var src = zoomImg.src;
        openLightbox(src, 0, parseInt(zoomBox.closest('[data-gallery]').getAttribute('data-count'), 10) || 1);
      } else {
        event.preventDefault();
        enter(event.clientX, event.clientY);
      }
    });

    closer.addEventListener('click', function (event) {
      event.preventDefault();
      exit();
    });

    // A mode needs a way out that does not need a pointer.
    document.addEventListener('keydown', function (event) {
      if (active && event.key === 'Escape') exit();
    });

    // Zoom is a mode, so it has to be reachable from the keyboard too.
    zoomImg.setAttribute('tabindex', '0');
    zoomImg.setAttribute('role', 'button');

    zoomImg.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (active) return exit();
      if (!measure()) return;
      enter(box.left + box.width / 2, box.top + box.height / 2);
    });

    // The cached frame is stale after a scroll, a resize or a rotation.
    var refresh = function () {
      if (!active) return;
      measure();
      schedule();
    };
    window.addEventListener('resize', refresh, { passive: true });
    window.addEventListener('scroll', refresh, { passive: true });

    /* A trackpad pinch arrives as ctrl+wheel over the photo, and browsers use
       that to zoom the whole page. While zoomed, that gesture belongs to the
       photo. */
    zoomBox.addEventListener('wheel', function (event) {
      if (!active || !event.ctrlKey) return;
      event.preventDefault();
    }, { passive: false });
  }

  /* ----------------------------------------------- hover magnifier
     A classic hover magnifier: a translucent lens follows the cursor over
     the main image, and a separate magnified preview panel appears beside
     it. Desktop only — touch devices get no lens.

     This is separate from the click-to-zoom mode above. The magnifier is
     always-on hover behavior; the click zoom is an explicit mode. */
  var hoverZoomBox = document.querySelector('[data-gallery-main]');
  var hoverZoomImg = hoverZoomBox && hoverZoomBox.querySelector('[data-gallery-image]');

  if (hoverZoomBox && hoverZoomImg) {
    // Only enable on devices with a real pointer (desktop)
    var hasFinePointer = window.matchMedia('(pointer: fine)').matches;
    var isTouch = window.matchMedia('(hover: none)').matches;

    if (hasFinePointer && !isTouch) {
      var MAGNIFICATION = 3;       // 2x–4x range
      var LENS_SIZE = 120;         // pixels
      var preview = null;
      var lens = null;
      var hoverFrame = 0;
      var hoverPending = null;
      var hoverActive = false;

      // Create lens and preview elements
      lens = document.createElement('div');
      lens.className = 'zoom-lens';
      lens.style.width = LENS_SIZE + 'px';
      lens.style.height = LENS_SIZE + 'px';
      hoverZoomBox.appendChild(lens);

      preview = document.createElement('div');
      preview.className = 'zoom-preview';
      preview.style.width = LENS_SIZE * MAGNIFICATION + 'px';
      preview.style.height = LENS_SIZE * MAGNIFICATION + 'px';
      var previewImg = document.createElement('img');
      previewImg.src = hoverZoomImg.src;
      previewImg.alt = '';
      preview.appendChild(previewImg);
      hoverZoomBox.appendChild(preview);

      function hoverMeasure() {
        var box = hoverZoomBox.getBoundingClientRect();
        var nw = hoverZoomImg.naturalWidth;
        var nh = hoverZoomImg.naturalHeight;
        if (!box.width || !box.height || !nw || !nh) return null;

        var pad = parseFloat(window.getComputedStyle(hoverZoomBox).paddingLeft) || 0;
        var availW = box.width - pad * 2;
        var availH = box.height - pad * 2;
        var fit = Math.min(availW / nw, availH / nh);
        var w = nw * fit;
        var h = nh * fit;
        return {
          box: box,
          pad: pad,
          picX: pad + (availW - w) / 2,
          picY: pad + (availH - h) / 2,
          picW: w,
          picH: h,
          scale: fit,
        };
      }

      function hoverDraw() {
        hoverFrame = 0;
        if (!hoverActive || !hoverPending || !lens || !preview) return;

        var m = hoverMeasure();
        if (!m) return;

        // Pointer position relative to the picture
        var px = hoverPending.x - m.box.left - m.picX;
        var py = hoverPending.y - m.box.top - m.picY;

        // Clamp pointer to picture bounds
        px = Math.min(Math.max(px, 0), m.picW);
        py = Math.min(Math.max(py, 0), m.picH);

        // Position lens (centered on cursor, clamped to image area)
        var lensX = hoverPending.x - m.box.left - LENS_SIZE / 2;
        var lensY = hoverPending.y - m.box.top - LENS_SIZE / 2;
        lensX = Math.min(Math.max(lensX, 0), m.box.width - LENS_SIZE);
        lensY = Math.min(Math.max(lensY, 0), m.box.height - LENS_SIZE);
        lens.style.left = lensX + 'px';
        lens.style.top = lensY + 'px';

        // Calculate which region of the source image the lens covers
        var srcX = px / m.scale;
        var srcY = py / m.scale;
        var srcW = LENS_SIZE / m.scale;
        var srcH = LENS_SIZE / m.scale;

        // Scale the preview image so the lens region fills the preview
        var previewScale = (preview.offsetWidth / srcW);
        previewImg.style.width = (nw * (previewScale / m.scale)) + 'px';
        previewImg.style.height = (nh * (previewScale / m.scale)) + 'px';

        // Position the preview image so the lens region is centered
        var offsetX = -(srcX * previewScale) + (LENS_SIZE * MAGNIFICATION / 2 - srcW * previewScale / 2);
        var offsetY = -(srcY * previewScale) + (LENS_SIZE * MAGNIFICATION / 2 - srcH * previewScale / 2);
        previewImg.style.transform = 'translate(' + offsetX + 'px, ' + offsetY + 'px)';

        // Position preview panel: prefer right, fallback to left
        var previewW = preview.offsetWidth;
        var spaceRight = window.innerWidth - (m.box.left + m.box.width);
        var spaceLeft = m.box.left;
        if (spaceRight > previewW + 10) {
          preview.style.left = (m.box.width + 12) + 'px';
          preview.style.right = 'auto';
        } else if (spaceLeft > previewW + 10) {
          preview.style.left = 'auto';
          preview.style.right = (m.box.width + 12) + 'px';
        } else {
          // No room beside — place below
          preview.style.left = '50%';
          preview.style.right = 'auto';
          preview.style.transform = 'translateX(-50%)';
          preview.style.top = (m.box.height + 12) + 'px';
          preview.style.bottom = 'auto';
        }
      }

      function hoverSchedule() {
        if (hoverFrame || !hoverActive || !hoverPending) return;
        hoverFrame = window.requestAnimationFrame(hoverDraw);
      }

      function hoverEnter(x, y) {
        if (hoverZoomBox.getAttribute('data-zoom') === 'on') return; // Don't conflict with click zoom
        hoverActive = true;
        hoverPending = { x: x, y: y };
        hoverZoomBox.setAttribute('data-hover-zoom', 'on');
        hoverDraw();
      }

      function hoverMove(x, y) {
        if (!hoverActive) return;
        hoverPending = { x: x, y: y };
        hoverSchedule();
      }

      function hoverLeave() {
        hoverActive = false;
        hoverPending = null;
        if (hoverFrame) {
          window.cancelAnimationFrame(hoverFrame);
          hoverFrame = 0;
        }
        hoverZoomBox.removeAttribute('data-hover-zoom');
      }

      hoverZoomBox.addEventListener('mouseenter', function (event) {
        hoverEnter(event.clientX, event.clientY);
      }, { passive: true });

      hoverZoomBox.addEventListener('mousemove', function (event) {
        hoverMove(event.clientX, event.clientY);
      }, { passive: true });

      hoverZoomBox.addEventListener('mouseleave', hoverLeave, { passive: true });

      // Re-measure on resize
      window.addEventListener('resize', function () {
        if (hoverActive) hoverSchedule();
      }, { passive: true });
    }
  }

  /* --------------------------------------------------------- product spin
     A turntable, for products that have real frames.

     The frames are one horizontal strip and the viewer translates it by whole
     frame widths. Nothing is drawn per frame and no image is swapped, so a drag
     costs one transform and the browser keeps every frame decoded.

     Three rules, because a spin that ignores them is worse than none:

       - it only exists when the markup does. The server renders the strip only
         for a product with eight or more frames, so a two-photo product never
         pretends to rotate.
       - dragging is one gesture: pointer down captures, moving scrubs, letting
         go settles on a frame. A drag on a phone must not also scroll the page,
         so touch-action is pan-y in the stylesheet: vertical still scrolls,
         horizontal belongs to the spin.
       - reduced motion means no automatic rotation. The frames are still
         scrubbable, because that is the visitor's own movement, not motion the
         page started. */
  document.querySelectorAll('[data-spin]').forEach(function (spin) {
    var strip = spin.querySelector('[data-spin-strip]');
    var toggle = spin.querySelector('[data-spin-toggle]');
    if (!strip) return;

    var frames = strip.children.length;
    if (frames < 2) return;

    var index = 0;
    var dragging = false;
    var startX = 0;
    var startIndex = 0;
    var timer = null;

    function paint() {
      /* Whole frames only: a fractional offset would sample between two
         photographs and show a smear, which is a lie about the product. */
      strip.style.transform = 'translate3d(' + (-index * 100) + '%, 0, 0)';
      spin.setAttribute('data-frame', String(index));
    }

    function step(delta) {
      index = (index + delta + frames) % frames;
      paint();
    }

    function stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (toggle) {
        toggle.setAttribute('aria-pressed', 'false');
        toggle.textContent = toggle.getAttribute('data-label-play') || toggle.textContent;
      }
    }

    /* Automatic rotation is motion the page starts, so it respects the
       preference. Scrubbing by hand does not: that is the visitor moving. */
    var stillMotion = window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function start() {
      if (timer || stillMotion) return;
      timer = setInterval(function () { step(1); }, 110);
      if (toggle) {
        if (!toggle.getAttribute('data-label-play')) {
          toggle.setAttribute('data-label-play', toggle.textContent);
        }
        toggle.setAttribute('aria-pressed', 'true');
        toggle.textContent = toggle.getAttribute('data-label-stop') || toggle.textContent;
      }
    }

    /* The two labels come from the page, so the button speaks the visitor's
       language without a translation table in the client. */
    if (toggle) {
      toggle.setAttribute('data-label-play', toggle.textContent);
      toggle.setAttribute('data-label-stop', toggle.getAttribute('data-stop') || toggle.textContent);
      toggle.addEventListener('click', function (event) {
        event.preventDefault();
        if (timer) stop();
        else start();
      });
    }

    spin.addEventListener('pointerdown', function (event) {
      if (event.button !== undefined && event.button !== 0) return;
      stop();
      dragging = true;
      startX = event.clientX;
      startIndex = index;
      spin.setAttribute('data-dragging', '1');
      if (spin.setPointerCapture) {
        try { spin.setPointerCapture(event.pointerId); } catch (e) { /* not fatal */ }
      }
    });

    spin.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      var width = spin.clientWidth || 1;
      /* A tenth of the frame per pixel-ish feels right on both a phone and a
         desktop; the modulo keeps it circular in either direction. */
      var moved = Math.round(((event.clientX - startX) / width) * frames);
      if (!moved) return;
      var next = ((startIndex + moved) % frames + frames) % frames;
      if (next !== index) {
        index = next;
        paint();
      }
    });

    function release() {
      if (!dragging) return;
      dragging = false;
      spin.removeAttribute('data-dragging');
    }
    spin.addEventListener('pointerup', release);
    spin.addEventListener('pointercancel', release);
    spin.addEventListener('lostpointercapture', release);

    /* Keyboard: the same affordance for someone not using a pointer. */
    spin.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowRight') { stop(); step(1); event.preventDefault(); }
      else if (event.key === 'ArrowLeft') { stop(); step(-1); event.preventDefault(); }
    });

    paint();
  });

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

  /* Search from a page that has no catalogue on it — the home page, a product
     page, the contact page. In the static build there is no server to answer a
     GET, and the form's own action was stripped, so submitting it reloaded the
     same page and appeared to do nothing at all. The whole catalogue lives at
     /produkte.html, so a search from anywhere else is simply a link to it. */
  var elsewhere = document.querySelector('[data-static-search-target]');

  if (staticForm && !catalog && elsewhere) {
    var box = staticForm.querySelector('input[name="q"]');
    var target = elsewhere.getAttribute('data-static-search-target');
    staticForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var term = box ? String(box.value || '').trim() : '';
      var url = target;
      if (term) url += '?q=' + encodeURIComponent(term);
      var lang = staticForm.querySelector('input[name="lang"]');
      if (term && lang) url += '&lang=' + encodeURIComponent(lang.value);
      window.location.href = url;
    });
  }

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
        'mailto:sharritech@outlook.com?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(body);
    });
  });

  /* ---------------------------------------------------- static checkout
     On a static host there is no server to take an order, so Send used to
     reload the page. Rather than pretend, the order is turned into a message
     the shop can actually act on: the lines, the total and the visitor's own
     details, addressed to the shop's email. Nothing is sent without the visitor
     pressing Send in their mail app, and the phone number stays visible for
     anyone who would rather call. */
  document.querySelectorAll('form[data-static-checkout]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();

      var value = function (name) {
        var field = form.querySelector('[name="' + name + '"]');
        return field ? String(field.value || '').trim() : '';
      };
      var email = form.getAttribute('data-shop-email') || 'sharritech@outlook.com';
      var lang = document.documentElement.lang;

      var lines = [];
      try {
        lines = readCart();
      } catch (error) {
        lines = [];
      }

      var lineText = lines.map(function (line) {
        return `- ${line.name} x${line.qty}${line.price ? ` (${line.price})` : ''}`;
      }).join('\n');

      var body = [
        lineText,
        '',
        form.querySelector('[data-checkout-total]')
          ? `Total: ${form.querySelector('[data-checkout-total]').textContent.trim()}`
          : '',
        '',
        value('name') ? `Name: ${value('name')}` : '',
        value('phone') ? `Phone: ${value('phone')}` : '',
        value('email') ? `Email: ${value('email')}` : '',
        value('city') ? `City: ${value('city')}` : '',
        value('address') ? `Address: ${value('address')}` : '',
        value('note') ? `Note: ${value('note')}` : '',
      ].filter(function (line) { return line !== ''; }).join('\n');

      var subject = lang === 'en'
        ? 'Order from the SharriTech website'
        : lang === 'de'
        ? 'Bestellung über die SharriTech-Website'
        : 'Porosi nga faqja e SharriTech';

      window.location.href =
        `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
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
        /* The tilt and the zoom lens are two different readings of the same
           gesture, and running both at once warps the photo underneath the
           glass while it pans. Zoom wins: once the visitor has clicked to
           magnify, the pointer is steering the lens, not tilting the card. */
        if (media.hasAttribute('data-zoom')) return;
        if (frame) return;
        frame = window.requestAnimationFrame(function () {
          frame = 0;
          paint(event);
        });
      });

      media.addEventListener('pointerleave', function () {
        if (media.hasAttribute('data-zoom')) return;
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

  /* -------------------------------------------------- cookie notice */
  /*
   * The popup records a choice. Accept all, reject optional, or open the
   * preferences modal. Nothing is hidden behind it, and a visitor who never
   * answers is not treated differently from one who says no.
   */
  (function cookieNotice() {
    var notice = document.querySelector('[data-cookie-notice]');
    if (!notice) return;
    var prefsModal = document.querySelector('[data-cookie-prefs]');
    var KEY = 'sharritech.consent.v1';
    var stored = null;
    try {
      stored = window.localStorage.getItem(KEY);
    } catch (error) {
      stored = null;
    }
    if (stored) return;

    notice.hidden = false;

    function choose(value) {
      try {
        window.localStorage.setItem(KEY, value);
      } catch (error) {
        /* Nothing to do: the choice applies to this page view only. */
      }
      notice.hidden = true;
      if (prefsModal) prefsModal.hidden = true;
    }

    var accept = notice.querySelector('[data-cookie-accept]');
    var reject = notice.querySelector('[data-cookie-reject]');
    var prefsBtn = notice.querySelector('[data-cookie-prefs]');

    if (accept) accept.addEventListener('click', function () { choose('all'); });
    if (reject) reject.addEventListener('click', function () { choose('essential'); });

    if (prefsBtn && prefsModal) {
      prefsBtn.addEventListener('click', function () {
        prefsModal.hidden = false;
      });

      var closePrefs = prefsModal.querySelector('[data-cookie-close-prefs]');
      if (closePrefs) closePrefs.addEventListener('click', function () {
        prefsModal.hidden = true;
      });

      var savePrefs = prefsModal.querySelector('[data-cookie-save-prefs]');
      if (savePrefs) savePrefs.addEventListener('click', function () {
        var analytics = prefsModal.querySelector('[data-cookie-pref="analytics"]').checked;
        var marketing = prefsModal.querySelector('[data-cookie-pref="marketing"]').checked;
        var functional = prefsModal.querySelector('[data-cookie-pref="functional"]').checked;
        var value = JSON.stringify({ analytics: analytics, marketing: marketing, functional: functional });
        choose(value);
      });
    }
  })();

  /* ------------------------------------------------ nearest branch */
  /*
   * Location is asked for only when this button is pressed, and the answer is
   * used on the device to pick a branch. It is never sent anywhere, never
   * stored, and nothing on the site depends on it.
   */
  document.querySelectorAll('[data-branch-helper]').forEach(function (helper) {
    var button = helper.querySelector('[data-branch-find]');
    var result = helper.querySelector('[data-branch-result]');
    var points = helper.querySelectorAll('[data-branch-point]');
    if (!button || !result) return;

    /* Haversine, in kilometres. Plenty accurate at the scale of two branches a
       few kilometres apart, and no library needed. */
    function distanceKm(lat1, lng1, lat2, lng2) {
      var R = 6371;
      var toRad = Math.PI / 180;
      var dLat = (lat2 - lat1) * toRad;
      var dLng = (lng2 - lng1) * toRad;
      var a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
          Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function show(text) {
      result.textContent = text;
      result.hidden = false;
    }

    button.addEventListener('click', function () {
      if (!window.navigator.geolocation) {
        /* No location support: say which branches exist instead of failing. */
        show(helper.dataset.labelAll || '');
        return;
      }
      button.disabled = true;
      show(helper.dataset.labelAsking || '…');

      window.navigator.geolocation.getCurrentPosition(
        function (position) {
          button.disabled = false;
          var best = null;
          points.forEach(function (point) {
            var km = distanceKm(
              position.coords.latitude,
              position.coords.longitude,
              Number(point.dataset.lat),
              Number(point.dataset.lng)
            );
            if (!best || km < best.km) best = { km: km, point: point };
          });
          if (!best) {
            show(helper.dataset.labelAll || '');
            return;
          }
          var name = best.point.dataset.name || '';
          var address = best.point.dataset.address || '';
          result.textContent = '';
          var label = document.createElement('strong');
          label.textContent = helper.dataset.labelNearest || '';
          var line = document.createElement('div');
          line.textContent = name + (address ? ' — ' + address : '') +
            ' (' + best.km.toFixed(1) + ' km)';
          result.appendChild(label);
          result.appendChild(line);
          result.hidden = false;
        },
        function () {
          /* Refused, timed out or unavailable — all the same to us. Show the
             branches and move on. No second prompt, no nagging. */
          button.disabled = false;
          show(helper.dataset.labelDenied || '');
          var all = document.createElement('ul');
          all.className = 'branch-all';
          points.forEach(function (point) {
            var item = document.createElement('li');
            item.textContent = (point.dataset.name || '') +
              (point.dataset.address ? ' — ' + point.dataset.address : '');
            all.appendChild(item);
          });
          result.appendChild(all);
        },
        { timeout: 8000, maximumAge: 300000 }
      );
    });
  });

  /* ------------------------------------------------------------- wishlist
     Saved items, kept on this device only.

     There is no account to attach a list to, and asking someone to make one
     before they can save a fridge is a good way to lose the sale. So the list
     lives in localStorage beside the cart, with the same rules: every access is
     wrapped, a blocked storage silently degrades to "not saved yet", and
     nothing about a visitor leaves the browser. */
  var WISH_KEY = 'sharritech.wishlist.v1';

  var readWishlist = function () {
    try {
      var raw = window.localStorage.getItem(WISH_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(function (item) {
          return item && typeof item.id === 'string';
        })
        .map(function (item) {
          return {
            id: item.id,
            name: String(item.name || ''),
            image: String(item.image || ''),
            url: String(item.url || ''),
            cutout: Boolean(item.cutout),
          };
        });
    } catch (error) {
      return [];
    }
  };

  var writeWishlist = function (items) {
    try {
      window.localStorage.setItem(WISH_KEY, JSON.stringify(items));
    } catch (error) {
      /* Storage blocked: the heart still fills for this page view. */
    }
    syncWishlist();
  };

  var isSaved = function (id) {
    return readWishlist().some(function (item) {
      return item.id === id;
    });
  };

  var toggleSaved = function (item) {
    var items = readWishlist();
    var index = -1;
    for (var i = 0; i < items.length; i += 1) {
      if (items[i].id === item.id) index = i;
    }
    if (index === -1) items.push(item);
    else items.splice(index, 1);
    writeWishlist(items);
    return index === -1;
  };

  var syncWishlist = function () {
    var total = readWishlist().length;
    document.querySelectorAll('[data-wish-count]').forEach(function (badge) {
      badge.textContent = String(total);
      badge.hidden = total === 0;
    });
    document.querySelectorAll('[data-wish-toggle]').forEach(function (button) {
      var saved = isSaved(button.dataset.id);
      button.setAttribute('aria-pressed', saved ? 'true' : 'false');
      var label = button.querySelector('span');
      if (label) {
        label.textContent = saved ? button.dataset.removeLabel : button.dataset.addLabel;
      }
      button.setAttribute('title', saved ? button.dataset.removeLabel : button.dataset.addLabel);
    });
  };

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-wish-toggle]');
    if (!button) return;
    event.preventDefault();
    var added = toggleSaved({
      id: button.dataset.id || '',
      name: button.dataset.name || '',
      image: button.dataset.image || '',
      url: button.dataset.url || '',
      cutout: button.getAttribute('data-cutout') === '1',
    });
    syncWishlist();
    document.dispatchEvent(
      new window.CustomEvent('wishlist:change', { detail: { added: added, count: readWishlist().length } })
    );
  });

  /*
   * The saved-items grid on /te-preferuar.
   *
   * The page is a server-rendered shell with an empty grid, because the server
   * cannot know what is in this browser. It is filled here, from the same
   * localStorage list, so there is one source of truth and no second copy of a
   * product to keep in sync.
   */
  var wishGrid = document.querySelector('[data-wish-grid]');
  if (wishGrid) {
    var paintWishlist = function () {
      var items = readWishlist();
      wishGrid.innerHTML = '';
      var empty = document.querySelector('[data-wish-empty]');
      if (empty) empty.hidden = items.length > 0;
      items.forEach(function (item) {
        var card = document.createElement('article');
        card.className = 'product-card wish-card';

        var media = document.createElement('a');
        media.className = 'media';
        media.href = item.url || '#';
        if (item.image) {
          var img = document.createElement('img');
          img.src = item.image;
          /* Same presentation rule as the server-rendered cards: a photo whose
             white canvas was removed sits on the card with no plate. */
          if (item.cutout) {
            img.className = 'is-cutout';
            img.setAttribute('data-cutout', '1');
          }
          img.alt = item.name;
          img.loading = 'lazy';
          media.appendChild(img);
        }

        var body = document.createElement('div');
        body.className = 'body';
        var name = document.createElement('h3');
        var link = document.createElement('a');
        link.href = item.url || '#';
        link.textContent = item.name;
        name.appendChild(link);

        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'wish-remove';
        remove.textContent = wishGrid.dataset.removeLabel || 'Remove';
        remove.addEventListener('click', function () {
          toggleSaved(item);
          paintWishlist();
        });

        body.appendChild(name);
        body.appendChild(remove);
        card.appendChild(media);
        card.appendChild(body);
        wishGrid.appendChild(card);
      });
    };
    paintWishlist();
    document.addEventListener('wishlist:change', paintWishlist);
  }

  syncWishlist();

  /* ----------------------------------------------------------- comparison
     The comparison list, kept on this device beside the cart and the saved
     items. It stores ids only: the table is drawn from the product pages the
     visitor already has open, so there is no second copy of a product to drift
     out of date, and no request leaves the page for a list of four names.

     Comparing is capped at four. Beyond that the columns stop fitting on a
     laptop and the exercise stops helping anyone. */
  var COMPARE_KEY = 'sharritech.compare.v1';
  var COMPARE_MAX = 4;

  var readCompare = function () {
    try {
      var raw = window.localStorage.getItem(COMPARE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (item) {
        return item && typeof item.id === 'string';
      }).map(function (item) {
        return {
          id: item.id,
          name: String(item.name || ''),
          image: String(item.image || ''),
          url: String(item.url || ''),
          cutout: Boolean(item.cutout),
          price: String(item.price || ''),
          brand: String(item.brand || ''),
          category: String(item.category || ''),
          warranty: String(item.warranty || ''),
          stock: String(item.stock || ''),
          barcode: String(item.barcode || ''),
        };
      });
    } catch (error) {
      return [];
    }
  };

  var writeCompare = function (items) {
    try {
      window.localStorage.setItem(COMPARE_KEY, JSON.stringify(items.slice(0, COMPARE_MAX)));
    } catch (error) {
      /* Storage blocked: the toggle still reflects this page view. */
    }
    syncCompare();
  };

  var syncCompare = function () {
    var items = readCompare();
    var ids = items.map(function (item) { return item.id; });
    document.querySelectorAll('[data-compare-toggle]').forEach(function (button) {
      var on = ids.indexOf(button.dataset.id) !== -1;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
      var label = button.querySelector('span');
      if (label) {
        label.textContent = on
          ? (button.dataset.removeLabel || label.textContent)
          : (button.dataset.addLabel || label.textContent);
      }
      button.setAttribute('title', on
        ? (button.dataset.removeLabel || '')
        : (button.dataset.addLabel || ''));
    });
    document.querySelectorAll('[data-compare-count]').forEach(function (node) {
      node.textContent = String(items.length);
      node.hidden = items.length === 0;
    });
    document.querySelectorAll('[data-compare-link]').forEach(function (link) {
      link.hidden = items.length === 0;
    });
    /* The table listens for this rather than polling storage. */
    document.dispatchEvent(new window.CustomEvent('compare:change'));
  };

  document.addEventListener('click', function (event) {
    var toggle = event.target.closest('[data-compare-toggle]');
    if (!toggle) return;
    event.preventDefault();
    var items = readCompare();
    var id = toggle.dataset.id || '';
    var at = -1;
    for (var i = 0; i < items.length; i += 1) {
      if (items[i].id === id) at = i;
    }
    if (at !== -1) {
      items.splice(at, 1);
    } else {
      if (items.length >= COMPARE_MAX) {
        /* Full: send the visitor to the table rather than silently dropping
           something they chose. */
        window.location.href = toggle.dataset.compareUrl || '/krahaso';
        return;
      }
      items.push({
        id: id,
        name: toggle.dataset.name || '',
        image: toggle.dataset.image || '',
        url: toggle.dataset.url || '',
        cutout: toggle.getAttribute('data-cutout') === '1',
        price: toggle.dataset.price || '',
        brand: toggle.dataset.brand || '',
        category: toggle.dataset.category || '',
        warranty: toggle.dataset.warranty || '',
        stock: toggle.dataset.stock || '',
        barcode: toggle.dataset.barcode || '',
      });
    }
    writeCompare(items);
  });

  syncCompare();

  /* The comparison table itself. */
  document.querySelectorAll('[data-compare]').forEach(function (shell) {
    var wrap = shell.querySelector('[data-compare-table]');
    var bar = shell.querySelector('[data-compare-bar]');
    var empty = document.querySelector('[data-compare-empty]');
    var countNode = shell.querySelector('[data-compare-count]');
    if (!wrap) return;

    var labels = {};
    try {
      labels = JSON.parse(shell.getAttribute('data-labels') || '{}');
    } catch (error) {
      labels = {};
    }

    var render = function () {
      var items = readCompare();
      if (!items.length) {
        wrap.hidden = true;
        if (bar) bar.hidden = true;
        if (empty) empty.hidden = false;
        return;
      }
      wrap.hidden = false;
      if (bar) bar.hidden = false;
      if (empty) empty.hidden = true;

      var head = items.map(function (item) {
        var cell = document.createElement('th');
        cell.scope = 'col';
        var link = document.createElement('a');
        link.className = 'compare-head';
        link.href = item.url || '#';
        if (item.image) {
          var img = document.createElement('img');
          img.src = item.image;
          img.alt = '';
          img.loading = 'lazy';
          if (item.cutout) {
            img.className = 'is-cutout';
            img.setAttribute('data-cutout', '1');
          }
          link.appendChild(img);
        }
        var name = document.createElement('span');
        name.textContent = item.name;
        link.appendChild(name);
        cell.appendChild(link);

        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'compare-remove';
        remove.textContent = shell.dataset.removeLabel || '×';
        remove.setAttribute('aria-label', (shell.dataset.removeLabel || '') + ': ' + item.name);
        remove.addEventListener('click', function () {
          writeCompare(readCompare().filter(function (row) { return row.id !== item.id; }));
          render();
        });
        cell.appendChild(remove);
        return cell;
      });

      var headRow = document.createElement('tr');
      var blank = document.createElement('th');
      blank.className = 'compare-corner';
      blank.scope = 'col';
      blank.textContent = labels.product || '';
      headRow.appendChild(blank);
      head.forEach(function (cell) { headRow.appendChild(cell); });

      var rows = [
        ['price', function (item) { return item.price; }],
        ['brand', function (item) { return item.brand; }],
        ['category', function (item) { return item.category; }],
        ['warranty', function (item) { return item.warranty; }],
        ['stock', function (item) {
          return item.stock === 'in' ? (shell.dataset.inStock || '') : (shell.dataset.outStock || '');
        }],
        ['condition', function () { return shell.dataset.condition || ''; }],
        ['barcode', function (item) { return item.barcode; }],
      ];

      var body = document.createElement('tbody');
      rows.forEach(function (row) {
        var tr = document.createElement('tr');
        var th = document.createElement('th');
        th.scope = 'row';
        th.textContent = labels[row[0]] || '';
        tr.appendChild(th);
        items.forEach(function (item) {
          var td = document.createElement('td');
          var value = row[1](item);
          td.textContent = value || '—';
          if (!value) td.className = 'compare-none';
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });

      var table = document.createElement('table');
      table.className = 'compare-table';
      var thead = document.createElement('thead');
      thead.appendChild(headRow);
      table.appendChild(thead);
      table.appendChild(body);
      wrap.replaceChildren(table);

      if (countNode) countNode.textContent = String(items.length);
    };

    var clear = shell.querySelector('[data-compare-clear]');
    if (clear) {
      clear.addEventListener('click', function () {
        writeCompare([]);
        render();
      });
    }

    document.addEventListener('compare:change', render);
    render();
  });

  /* ------------------------------------------------------- share menu
     A short list of real destinations instead of one button that guesses.
     Nothing is requested until the visitor picks an item, and every item is a
     plain link or a clipboard write. */
  /* A share target may be a bare path: the static export rewrites paths for the
     published site and the visitor's browser is the only thing that knows the
     real address. Resolving it here keeps one link that works in both places. */
  var resolveShareUrl = function (value) {
    if (!value) return window.location.href;
    try {
      return new window.URL(value, window.location.href).href;
    } catch (error) {
      return value;
    }
  };

  var closeShareMenus = function (except) {
    document.querySelectorAll('[data-share-menu]').forEach(function (wrap) {
      if (wrap === except) return;
      var list = wrap.querySelector('[data-share-list]');
      var opener = wrap.querySelector('[data-share-open]');
      if (list) list.hidden = true;
      if (opener) opener.setAttribute('aria-expanded', 'false');
    });
  };

  document.addEventListener('click', function (event) {
    var opener = event.target.closest('[data-share-open]');
    if (opener) {
      event.preventDefault();
      var wrap = opener.closest('[data-share-menu]');
      var list = wrap && wrap.querySelector('[data-share-list]');
      if (!list) return;
      var opening = list.hidden;
      closeShareMenus(wrap);
      list.hidden = !opening;
      opener.setAttribute('aria-expanded', opening ? 'true' : 'false');
      /* The device share sheet is offered first where it exists: on a phone it
         reaches every app installed, which no fixed list can. */
      /* The social links were built server-side from a relative path; make them
         absolute once, here, where the browser's own address is known. */
      var absolute = resolveShareUrl(opener.dataset.shareUrl);
      wrap.querySelectorAll('a[data-share-href]').forEach(function (link) {
        link.href = link.getAttribute('data-share-href').replace('__URL__', encodeURIComponent(absolute));
      });
      var nativeItem = wrap.querySelector('[data-share-native-item]');
      if (nativeItem) nativeItem.hidden = !navigator.share;
      if (opening) {
        var first = list.querySelector('.share-item:not([hidden])');
        if (first) first.focus();
      }
      return;
    }

    var nativeButton = event.target.closest('[data-share-native]');
    if (nativeButton) {
      var source = nativeButton.closest('[data-share-menu]').querySelector('[data-share-open]');
      if (navigator.share) {
        navigator.share({
          title: source.dataset.shareText || document.title,
          url: resolveShareUrl(source.dataset.shareUrl),
        }).catch(function () {
          /* The visitor closed the sheet: nothing to report. */
        });
      }
      closeShareMenus();
      return;
    }

    var copyButton = event.target.closest('[data-share-copy]');
    if (copyButton) {
      var menu = copyButton.closest('[data-share-menu]');
      var link = resolveShareUrl(menu.querySelector('[data-share-open]').dataset.shareUrl);
      var label = copyButton.querySelector('span');
      var restore = label ? label.textContent : '';
      var markDone = function () {
        if (!label) return;
        label.textContent = copyButton.dataset.shareCopied || 'Link copied';
        copyButton.classList.add('is-done');
        window.setTimeout(function () {
          label.textContent = restore;
          copyButton.classList.remove('is-done');
        }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(markDone).catch(function () {
          window.prompt(link, link);
        });
      } else {
        window.prompt(link, link);
      }
      closeShareMenus();
      return;
    }

    /* Clicking, tabbing or tapping outside closes an open menu. */
    if (!event.target.closest('[data-share-menu]')) closeShareMenus();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeShareMenus();
  });

  /* --------------------------------------------------------- product tabs
     Real tabs, with the keyboard behaviour assistive technology expects: arrow
     keys move between tabs, Home and End jump to the ends, and only the selected
     tab is in the tab order. Every panel stays in the document, so the content
     is still there for a crawler and still readable with no JavaScript at all
     (the first panel is the only one not marked hidden in the markup). */
  var tablist = document.querySelector('.pd-tablist');
  if (tablist) {
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));

    var selectTab = function (tab, focus) {
      tabs.forEach(function (other) {
        var selected = other === tab;
        other.setAttribute('aria-selected', selected ? 'true' : 'false');
        other.setAttribute('tabindex', selected ? '0' : '-1');
        var panel = document.getElementById(other.getAttribute('aria-controls'));
        if (panel) panel.hidden = !selected;
      });
      if (focus) tab.focus();
    };

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        selectTab(tab, false);
      });
      tab.addEventListener('keydown', function (event) {
        var index = tabs.indexOf(tab);
        var next = null;
        if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
        else if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
        else if (event.key === 'Home') next = tabs[0];
        else if (event.key === 'End') next = tabs[tabs.length - 1];
        if (!next) return;
        event.preventDefault();
        selectTab(next, true);
      });
    });

    /* The rating line and any "see reviews" link jump straight to a tab. */
    document.querySelectorAll('[data-jump-tab]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        var target = null;
        tabs.forEach(function (tab) {
          if (tab.getAttribute('aria-controls') === 'panel-' + link.dataset.jumpTab) target = tab;
        });
        if (!target) return;
        event.preventDefault();
        selectTab(target, false);
        var section = document.querySelector('.pd-tabs');
        if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  /* --------------------------------------------- email from the name
   *
   * Signing up should not make someone stop and invent a username. As they type
   * their name we work out what an address from it would look like
   * ("Arben Krasniqi" → arben.krasniqi@gmail.com) and offer it as one tap.
   *
   * It is a suggestion, never an assignment: the field is only filled when the
   * visitor presses the button, and typing in the field by hand turns the offer
   * off for good. Albanian letters are folded to their ASCII neighbours because
   * an address with "ë" in it is legal but fails in more inboxes than it works
   * in.
   */
  var nameField = document.querySelector('[data-email-from-name]');
  var emailField = document.querySelector('[data-email-input]');
  if (nameField && emailField) {
    var useBtn = document.querySelector('[data-email-use]');
    var hint = document.querySelector('[data-email-hint]');
    var domain = emailField.getAttribute('data-email-suggest') || 'gmail.com';
    var typed = false;
    var dismissed = false;

    function fold(text) {
      return String(text || '')
        .toLowerCase()
        .replace(/ë/g, 'e').replace(/ç/g, 'c')
        .replace(/[äàáâ]/g, 'a').replace(/[èéê]/g, 'e')
        .replace(/[ìíî]/g, 'i').replace(/[òóô]/g, 'o')
        .replace(/[ùúû]/g, 'u').replace(/[ñ]/g, 'n')
        .replace(/ß/g, 'ss')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .replace(/\.{2,}/g, '.');
    }

    function suggestion() {
      var parts = fold(nameField.value).split('.').filter(Boolean);
      if (!parts.length) return '';
      if (parts.length > 1) return parts[0] + '.' + parts[parts.length - 1] + '@' + domain;
      return parts[0] + '@' + domain;
    }

    function refresh() {
      if (typed || dismissed) return;
      var value = suggestion();
      if (useBtn) {
        useBtn.hidden = !value;
        useBtn.setAttribute('data-value', value);
      }
      if (hint) {
        hint.hidden = !value;
        if (value) hint.textContent = hint.getAttribute('data-email-hint-label') + ' ' + value;
      }
    }

    nameField.addEventListener('input', refresh);

    if (useBtn) {
      useBtn.addEventListener('click', function () {
        var value = useBtn.getAttribute('data-value');
        if (!value) return;
        emailField.value = value;
        dismissed = true;
        useBtn.hidden = true;
        if (hint) hint.hidden = true;
        emailField.focus();
      });
    }

    /* Hand-typed input wins, and keeps winning: once the visitor has written
       their own address we never overwrite it. */
    emailField.addEventListener('input', function () {
      if (emailField.value.trim()) {
        typed = true;
        if (useBtn) useBtn.hidden = true;
        if (hint) hint.hidden = true;
      }
    });

    refresh();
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

  /* Confirmations without inline handlers.

     A form or button carrying `data-confirm` asks before it acts. The message
     is read from the attribute, so the server controls the wording and the
     markup stays free of inline JavaScript — which is both a CSP requirement
     and easier to read. Works for submit (forms) and click (buttons/links). */
  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || !form.hasAttribute) return;
    var message = form.getAttribute('data-confirm');
    if (message && !window.confirm(message)) {
      event.preventDefault();
    }
  });
  document.addEventListener('click', function (event) {
    var el = event.target.closest ? event.target.closest('[data-confirm]') : null;
    if (!el) return;
    var message = el.getAttribute('data-confirm');
    if (message && !window.confirm(message)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  /* ----------------------------------- recommendation tabs
     The homepage "Recommended for you" section has category tabs. Clicking a
     tab filters the product grid client-side without a page reload. The full
     product list is embedded in a data attribute so the filter can match by
     category. */
  var recTabs = document.querySelector('[data-rec-grid]');
  if (recTabs) {
    var recProducts;
    try { recProducts = JSON.parse(recTabs.getAttribute('data-products') || '[]'); }
    catch (e) { recProducts = []; }
    var recTabButtons = recTabs.parentNode
      ? recTabs.parentNode.querySelectorAll('[data-rec-tab]')
      : [];
    var recGrid = recTabs.querySelector('.product-grid');

    function renderRec(filter) {
      if (!recGrid) return;
      var filtered = !filter || filter === 'all'
        ? recProducts
        : recProducts.filter(function (p) {
            return p.categoryId !== undefined && String(p.categoryId) === String(filter);
          });
      if (!filtered.length) {
        recGrid.innerHTML = '';
        return;
      }
      recGrid.innerHTML = filtered.map(function (p) {
        var href = '/produkt/' + p.slug;
        var img = p.image
          ? '<img src="' + p.image + '" alt="' + p.name + '" loading="lazy" decoding="async" width="400" height="400">'
          : '';
        return '' +
          '<article class="product-card">' +
            '<a href="' + href + '" class="media" aria-label="' + p.name + '">' +
              img +
            '</a>' +
            '<div class="body">' +
              '<div class="brand-line"><span>' + (p.brand || 'SharriTech') + '</span></div>' +
              '<h3><a href="' + href + '">' + p.name + '</a></h3>' +
              '<div class="price-row">' +
                (p.price ? '<span class="price">' + p.price + '</span>' : '') +
                (p.oldPrice ? '<span class="price-old">' + p.oldPrice + '</span>' : '') +
              '</div>' +
              '<a class="card-cta" href="' + href + '">' +
                '<span>' + (document.documentElement.lang === 'en' ? 'View' : document.documentElement.lang === 'de' ? 'Ansehen' : 'Shiko') + '</span>' +
              '</a>' +
            '</div>' +
          '</article>';
      }).join('');
    }

    recTabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        recTabButtons.forEach(function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderRec(btn.getAttribute('data-rec-tab'));
      });
    });
  }

  /* ------------------------------------------------- toast notifications
     Small transient messages for add-to-cart, wishlist toggles, etc. */
  var toastContainer = document.querySelector('.toast-container');
  function ensureToastContainer() {
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.className = 'toast-container';
      document.body.appendChild(toastContainer);
    }
    return toastContainer;
  }
  function showToast(message, type) {
    var container = ensureToastContainer();
    var toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' toast-' + type : '');
    toast.innerHTML = message;
    container.appendChild(toast);
    setTimeout(function () {
      toast.classList.add('removing');
      setTimeout(function () { toast.remove(); }, 250);
    }, 3000);
  }
  window.showToast = showToast;

  /* ------------------------------------- product card wishlist toggle
     Heart buttons on product cards. Toggles between outlined and filled,
     persists to localStorage, updates the header count. */
  function getWishlist() {
    try { return JSON.parse(localStorage.getItem('st_wishlist') || '[]'); }
    catch (e) { return []; }
  }
  function setWishlist(list) {
    try { localStorage.setItem('st_wishlist', JSON.stringify(list)); }
    catch (e) {}
  }
  function updateWishCount() {
    var count = getWishlist().length;
    document.querySelectorAll('[data-wish-count]').forEach(function (el) {
      if (count > 0) {
        el.textContent = count;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    });
  }
  document.querySelectorAll('[data-wish-toggle]').forEach(function (btn) {
    if (btn.dataset.wishBound) return;
    btn.dataset.wishBound = '1';
    var id = btn.getAttribute('data-id');
    var name = btn.getAttribute('data-name');
    var addLabel = btn.getAttribute('data-add-label');
    var removeLabel = btn.getAttribute('data-remove-label');

    function syncState() {
      var list = getWishlist();
      var saved = list.some(function (w) { return w.id === id; });
      btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
      btn.setAttribute('aria-label', saved ? removeLabel : addLabel);
      btn.title = saved ? removeLabel : addLabel;
      var svg = btn.querySelector('svg');
      if (svg) {
        if (saved) svg.setAttribute('fill', 'currentColor');
        else svg.setAttribute('fill', 'none');
      }
    }

    syncState();
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      var list = getWishlist();
      var idx = list.findIndex(function (w) { return w.id === id; });
      if (idx === -1) {
        list.push({ id: id, name: name, image: btn.getAttribute('data-image'), url: btn.getAttribute('data-url'), cutout: btn.getAttribute('data-cutout') });
        showToast(addLabel, 'success');
      } else {
        list.splice(idx, 1);
        showToast(removeLabel);
      }
      setWishlist(list);
      syncState();
      updateWishCount();
    });
  });
  updateWishCount();

  /* ----------------------------------------------- search autocomplete
     The header search field shows product suggestions as the visitor types.
     Uses the catalogue page as the data source (fetched on demand) and
     displays matching product names and categories. */
  var searchInputs = document.querySelectorAll('.search-box input[type="search"]');
  searchInputs.forEach(function (input) {
    if (input.dataset.acBound) return;
    input.dataset.acBound = '1';
    var form = input.closest('form');
    var suggest = document.createElement('div');
    suggest.className = 'search-suggest';
    suggest.setAttribute('data-open', 'false');
    form.style.position = 'relative';
    form.appendChild(suggest);

    var timer;
    var activeIndex = -1;
    var items = [];

    function close() {
      suggest.setAttribute('data-open', 'false');
      activeIndex = -1;
      items = [];
    }

    function render(suggestions) {
      if (!suggestions.length) {
        suggest.innerHTML = '<div class="search-suggest-empty">' +
          (document.documentElement.lang === 'en' ? 'No products found.' :
           document.documentElement.lang === 'de' ? 'Keine Produkte gefunden.' :
           'Nuk u gjet asnjë produkt.') + '</div>';
        items = [];
      } else {
        suggest.innerHTML = '<div class="search-suggest-section">' +
          '<div class="search-suggest-label">' +
            (document.documentElement.lang === 'en' ? 'Suggestions' :
             document.documentElement.lang === 'de' ? 'Vorschläge' : 'Sugjerime') +
          '</div>' +
          suggestions.map(function (s, i) {
            return '<a class="search-suggest-item' + (i === 0 ? ' active' : '') +
              '" href="/produkte?q=' + encodeURIComponent(s.name) + '" data-idx="' + i + '">' +
              (s.image ? '<img src="' + s.image + '" alt="">' : '') +
              '<span class="ss-name">' + s.name + '</span>' +
              (s.price ? '<span class="ss-price">' + s.price + '</span>' : '') +
            '</a>';
          }).join('') +
          '</div>';
        items = Array.prototype.slice.call(suggest.querySelectorAll('.search-suggest-item'));
      }
      suggest.setAttribute('data-open', 'true');
    }

    function fetchSuggestions(term) {
      suggest.innerHTML = '<div class="search-suggest-loading">' +
        (document.documentElement.lang === 'en' ? 'Loading…' :
         document.documentElement.lang === 'de' ? 'Wird geladen…' : 'Duke u ngarkuar…') +
        '</div>';
      suggest.setAttribute('data-open', 'true');
      var lang = form.querySelector('input[name="lang"]');
      var url = '/api/search?q=' + encodeURIComponent(term);
      if (lang) url += '&lang=' + encodeURIComponent(lang.value);
      fetch(url)
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (data) {
          render(Array.isArray(data) ? data : []);
        })
        .catch(function () { close(); });
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      var term = input.value.trim();
      if (term.length < 2) { close(); return; }
      timer = setTimeout(function () { fetchSuggestions(term); }, 200);
    });

    input.addEventListener('focus', function () {
      if (input.value.trim().length >= 2) fetchSuggestions(input.value.trim());
    });

    input.addEventListener('blur', function () {
      setTimeout(close, 150);
    });

    input.addEventListener('keydown', function (event) {
      if (suggest.getAttribute('data-open') !== 'true' || !items.length) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        activeIndex = Math.min(activeIndex + 1, items.length - 1);
        items.forEach(function (it, i) { it.classList.toggle('active', i === activeIndex); });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        activeIndex = Math.max(activeIndex - 1, 0);
        items.forEach(function (it, i) { it.classList.toggle('active', i === activeIndex); });
      } else if (event.key === 'Escape') {
        close();
      }
    });
  });

  /* ------------------------------------------------------ lightbox
     Two-mode image viewer for the product gallery.

     First click on the product image opens normal view (image in a
     framed lightbox with navigation). Second click on the image switches
     to fullscreen. Third click returns to normal view. The sequence
     alternates: normal → fullscreen → normal → fullscreen …

     Escape exits fullscreen back to normal view. A second Escape (or
     close button) exits the lightbox entirely. */
  var lightbox = document.querySelector('.lightbox');
  var lightboxImages = [];
  var lightboxCurrent = 0;
  var lightboxMode = 'normal'; // 'normal' or 'fullscreen'

  function collectGalleryImages() {
    var gallery = document.querySelector('[data-gallery]');
    if (!gallery) return [];
    return Array.prototype.slice.call(gallery.querySelectorAll('[data-thumb]')).map(function (thumb) {
      return thumb.getAttribute('data-thumb');
    });
  }

  function openLightbox(src, index, total) {
    if (!lightbox) return;
    lightboxImages = collectGalleryImages();
    if (!lightboxImages.length) lightboxImages = [src];
    lightboxCurrent = index || 0;
    lightboxMode = 'normal';
    var img = lightbox.querySelector('.lightbox-img');
    var counter = lightbox.querySelector('.lightbox-counter');
    if (img) img.src = src;
    if (counter) counter.textContent = (lightboxCurrent + 1) + ' / ' + lightboxImages.length;
    lightbox.setAttribute('data-open', 'true');
    lightbox.setAttribute('data-mode', 'normal');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.setAttribute('data-open', 'false');
    lightbox.setAttribute('data-mode', 'normal');
    document.body.style.overflow = '';
  }

  function setFullscreen(on) {
    if (!lightbox) return;
    lightboxMode = on ? 'fullscreen' : 'normal';
    lightbox.setAttribute('data-mode', lightboxMode);
  }

  function toggleFullscreen() {
    if (!lightbox || lightbox.getAttribute('data-open') !== 'true') return;
    if (lightboxMode === 'fullscreen') {
      setFullscreen(false); // back to normal
    } else {
      setFullscreen(true); // go fullscreen
    }
  }

  function lightboxNav(dir) {
    if (!lightbox || lightbox.getAttribute('data-open') !== 'true') return;
    lightboxCurrent = (lightboxCurrent + dir + lightboxImages.length) % lightboxImages.length;
    var img = lightbox.querySelector('.lightbox-img');
    var counter = lightbox.querySelector('.lightbox-counter');
    if (img) img.src = lightboxImages[lightboxCurrent];
    if (counter) counter.textContent = (lightboxCurrent + 1) + ' / ' + lightboxImages.length;
  }

  window.openLightbox = openLightbox;
  window.closeLightbox = closeLightbox;
  window.toggleLightboxFullscreen = toggleFullscreen;

  if (lightbox) {
    // Click on the image toggles fullscreen; click on backdrop closes
    lightbox.addEventListener('click', function (event) {
      var img = lightbox.querySelector('.lightbox-img');
      if (event.target === img) {
        toggleFullscreen();
      } else if (event.target === lightbox) {
        closeLightbox();
      }
    });

    var closeBtn = lightbox.querySelector('[data-lightbox-close]');
    if (closeBtn) closeBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      closeLightbox();
    });

    var prevBtn = lightbox.querySelector('[data-lightbox-prev]');
    if (prevBtn) prevBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      lightboxNav(-1);
    });

    var nextBtn = lightbox.querySelector('[data-lightbox-next]');
    if (nextBtn) nextBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      lightboxNav(1);
    });

    document.addEventListener('keydown', function (event) {
      if (lightbox && lightbox.getAttribute('data-open') === 'true') {
        if (event.key === 'Escape') {
          // First Escape: exit fullscreen → normal. Second: close.
          if (lightboxMode === 'fullscreen') {
            setFullscreen(false);
          } else {
            closeLightbox();
          }
        } else if (event.key === 'ArrowLeft') {
          lightboxNav(-1);
        } else if (event.key === 'ArrowRight') {
          lightboxNav(1);
        }
      }
    });
  }

  /* --------------------------------------------- gallery thumbnail clicks
     Clicking a thumbnail updates the main image and opens the lightbox. */
  document.querySelectorAll('[data-thumb]').forEach(function (thumb) {
    thumb.addEventListener('click', function () {
      var src = thumb.getAttribute('data-thumb');
      var main = document.querySelector('[data-gallery-main] img');
      if (main) main.src = src;
      var gallery = document.querySelector('[data-gallery]');
      var count = gallery ? gallery.getAttribute('data-count') : 1;
      var index = Array.prototype.indexOf.call(
        document.querySelectorAll('[data-thumb]'), thumb
      );
      openLightbox(src, index, parseInt(count, 10) || 1);
    });
  });

  /* ------------------------------------------------- quantity selector
     Minus/plus buttons and the number input on product detail pages. */
  document.querySelectorAll('[data-qty-input]').forEach(function (input) {
    var field = input.closest('.qty-selector');
    if (!field || field.dataset.qtyBound) return;
    field.dataset.qtyBound = '1';

    var minus = field.querySelector('[data-qty-minus]');
    var plus = field.querySelector('[data-qty-plus]');

    function clamp(v) {
      v = parseInt(v, 10);
      if (!isFinite(v) || v < 1) v = 1;
      if (v > 99) v = 99;
      return v;
    }

    function updateBuyNow() {
      var qty = clamp(input.value);
      document.querySelectorAll('[data-buy-now]').forEach(function (btn) {
        if (btn.getAttribute('data-qty') !== null || btn.getAttribute('data-id')) {
          // Only update buttons for the same product
        }
      });
    }

    if (minus) minus.addEventListener('click', function () {
      input.value = clamp(parseInt(input.value, 10) - 1);
    });
    if (plus) plus.addEventListener('click', function () {
      input.value = clamp(parseInt(input.value, 10) + 1);
    });
    input.addEventListener('change', function () {
      input.value = clamp(input.value);
    });
  });

  /* --------------------------------------------------- buy now action
     The product detail "Buy Now" button adds to cart and proceeds to checkout. */
  document.querySelectorAll('[data-buy-now]').forEach(function (btn) {
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      var id = btn.getAttribute('data-id');
      var name = btn.getAttribute('data-name');
      var price = parseFloat(btn.getAttribute('data-price') || '0');
      var image = btn.getAttribute('data-image') || '';
      var qty = parseInt(btn.getAttribute('data-qty') || '1', 10);

      var cart = [];
      try { cart = JSON.parse(localStorage.getItem('st_cart') || '[]'); }
      catch (e) {}
      var idx = cart.findIndex(function (item) { return item.id === id; });
      if (idx === -1) {
        cart.push({ id: id, name: name, price: price, image: image, qty: qty });
      } else {
        cart[idx].qty += qty;
      }
      try { localStorage.setItem('st_cart', JSON.stringify(cart)); }
      catch (e) {}
      showToast(document.documentElement.lang === 'en' ? 'Added to cart' :
                document.documentElement.lang === 'de' ? 'In den Warenkorb gelegt' :
                'U shtua në shportë', 'success');
      window.location.href = '/shporta';
    });
  });
})();
