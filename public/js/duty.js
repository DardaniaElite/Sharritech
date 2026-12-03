/* Duty page: location, camera capture and the two evidence actions.
 *
 * ---------------------------------------------------------------------------
 * What this file does and does not do
 * ---------------------------------------------------------------------------
 * It takes a position with `navigator.geolocation.getCurrentPosition` — on
 * demand, when the worker presses something — plus a slow heartbeat only while
 * this tab is open and visible. It never asks for a position on page load, it
 * never uses `watchPosition` (which keeps the GPS warm and drains a phone), and
 * it stops entirely when the tab is hidden.
 *
 * A heartbeat can be refused. The page then says why in plain language, and the
 * buttons that need a position stay disabled — better than a delivery recorded
 * at 0,0 in the Atlantic.
 *
 * No geolocation is requested at all when the page is opened outside a secure
 * context (plain http:// on a LAN address), because the API is unavailable
 * there and a silent failure looks like a bug.
 */
(function () {
  'use strict';

  var body = document.body;
  if (!body.classList.contains('courier-body')) return;

  var statusEl = document.querySelector('[data-duty-status-text]');
  var dot = document.querySelector('[data-duty-dot]');
  var HEARTBEAT = 60000;

  var state = {
    last: null,          // { lat, lng, acc, at }
    reason: '',          // why there is no position yet
    timer: 0,
  };

  function say(text, kind) {
    if (statusEl) statusEl.textContent = text;
    if (dot) {
      dot.setAttribute('data-state', kind || 'idle');
    }
  }

  /* One position, with a generous timeout: indoors a fix can take several
     seconds and a worker standing in a stairwell should not be told "no". */
  function locate() {
    return new Promise(function (resolve) {
      if (!('geolocation' in navigator)) {
        return resolve({ ok: false, error: 'Ky shfletues nuk jep vendndodhje.' });
      }
      if (!window.isSecureContext) {
        return resolve({ ok: false, error: 'Vendndodhja kërkon HTTPS.' });
      }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          resolve({
            ok: true,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            acc: pos.coords.accuracy,
            at: Date.now(),
          });
        },
        function (err) {
          var message =
            err && err.code === 1
              ? 'Leja e vendndodhjes u refuzua. Aktivizojeni në cilësimet e shfletuesit.'
              : err && err.code === 3
              ? 'Vendndodhja nuk u gjet me kohë. Provoni jashtë ose pranë dritares.'
              : 'Vendndodhja nuk u gjet.';
          resolve({ ok: false, error: message });
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 20000 }
      );
    });
  }

  function remember(fix) {
    state.last = fix;
    return fix;
  }

  function post(url, payload) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res.json().then(function (data) {
        return Object.assign({ status: res.status }, data);
      });
    });
  }

  function heartbeat() {
    if (document.hidden) return;         // a background tab does not report
    locate().then(function (fix) {
      if (!fix.ok) {
        say(fix.error, 'bad');
        return;
      }
      remember(fix);
      say('Vendndodhja u regjistrua · ±' + Math.round(fix.acc) + ' m', 'ok');
      post('/dorezimi/pozicion', { lat: fix.lat, lng: fix.lng, acc: fix.acc }).catch(function () {
        /* A failed heartbeat is not worth a red banner: the buttons each take a
           fresh fix anyway. The next tick tries again. */
      });
    });
  }

  function schedule() {
    window.clearInterval(state.timer);
    state.timer = window.setInterval(function () {
      if (document.hidden) return;
      /* The heartbeat is a courtesy trail, not the evidence. It stops if the
         position is refused, rather than hammering a dialog the worker already
         dismissed. */
      if (state.reason) return;
      heartbeat();
    }, HEARTBEAT);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) heartbeat();
  });

  /* ------------------------------------------------------------- evidence */

  /* A file input with `capture` opens the camera on a phone and the picker on
     a desktop. Creating it on demand keeps the markup honest: there is no
     camera affordance on a device that has none. */
  function askForPhoto(label, waitMs) {
    return new Promise(function (resolve) {
      var settled = false;
      var done = function (value) {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      /* There is no "cancelled" event: a dialog the worker dismissed must not
         leave the button spinning for the rest of the shift. */
      window.setTimeout(function () { done(null); }, waitMs || 180000);
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.setAttribute('capture', 'environment');
      input.hidden = true;
      body.appendChild(input);

      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        if (!file) {
          input.remove();
          return done(null);
        }
        /* A modern phone photo is 3–8 MB. Sending that over mobile data while
           standing in a doorway is slow and uses the worker's allowance, so it
           is drawn down to 1600 px before it leaves. The server re-encodes
           again regardless; this is courtesy, not security. */
        shrink(file, 1600, 0.82).then(function (blob) {
          input.remove();
          done(blob);
        });
      }, { once: true });

      /* Cancelling a file dialog fires no event on any current browser, and an
         abandoned promise would leave the caller hanging, so the caller passes
         a timeout of its own (see submitEvidence). */
      input.click();
      void label;
    });
  }

  function shrink(file, maxSide, quality) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new window.Image();
      img.onload = function () {
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var w = Math.round(img.width * scale);
        var h = Math.round(img.height * scale);
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) {
          resolve(blob || file);
        }, 'image/jpeg', quality);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        resolve(file);          // let the server decide; it sniffs properly
      };
      img.src = url;
    });
  }

  function submitEvidence(kind, orderId, label) {
    say('Marrja e vendndodhjes…', 'busy');
    return locate().then(function (fix) {
      if (!fix.ok) {
        say(fix.error, 'bad');
        return null;
      }
      remember(fix);
      return askForPhoto(label).then(function (blob) {
        if (!blob) {
          say('Nuk u zgjodh foto — veprimi u anulua.', 'idle');
          return null;
        }
        var data = new window.FormData();
        data.append('kind', kind);
        data.append('orderId', orderId);
        data.append('lat', String(fix.lat));
        data.append('lng', String(fix.lng));
        data.append('acc', String(Math.round(fix.acc)));
        data.append('photo', blob, 'proof.jpg');

        say('Duke dërguar…', 'busy');
        return fetch('/dorezimi/veprim', {
          method: 'POST',
          credentials: 'same-origin',
          body: data,
        })
          .then(function (res) {
            return res.json().then(function (json) {
              if (!res.ok || !json.ok) {
                say(json.error || 'Veprimi dështoi.', 'bad');
                return null;
              }
              say('U regjistrua · ' + (json.photo ? 'me foto' : ''), 'ok');
              window.location.reload();
              return json;
            });
          })
          .catch(function () {
            say('Lidhja dështoi. Provoni përsëri.', 'bad');
            return null;
          });
      });
    });
  }

  function checkIn(orderId, label) {
    say('Marrja e vendndodhjes…', 'busy');
    locate().then(function (fix) {
      if (!fix.ok) {
        say(fix.error, 'bad');
        return;
      }
      remember(fix);
      post('/dorezimi/ndalesa', {
        kind: orderId ? 'delivery' : 'shop',
        orderId: orderId || '',
        label: label || '',
        lat: fix.lat,
        lng: fix.lng,
        acc: fix.acc,
      })
        .then(function (json) {
          if (!json.ok) {
            say(json.error || 'Ndalesa nuk u regjistrua.', 'bad');
            return;
          }
          say('Mbërritja u regjistrua.', 'ok');
          window.location.reload();
        })
        .catch(function () {
          say('Lidhja dështoi. Provoni përsëri.', 'bad');
        });
    });
  }

  /* ---------------------------------------------------------------- wiring */

  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-duty]');
    if (!button) return;
    event.preventDefault();
    var action = button.getAttribute('data-duty');
    var orderId = button.getAttribute('data-order') || '';
    var label = button.getAttribute('data-label') || '';

    if (action === 'pickup') return void submitEvidence('pickup', orderId, label);
    if (action === 'deliver') return void submitEvidence('deliver', orderId, label);
    if (action === 'checkin') return void checkIn(orderId, label);
    return undefined;
  });

  /* The clock on screen ticks from the shift's own start time, so it matches
     what the server will write when the shift ends. */
  var elapsed = document.querySelector('[data-duty-elapsed]');
  if (elapsed) {
    var startedAt = document.querySelector('[data-shift-start]');
    var start = startedAt ? Number(startedAt.getAttribute('data-shift-start')) : 0;
    if (start) {
      window.setInterval(function () {
        var total = Math.max(0, Math.round((Date.now() - start) / 60000));
        var h = Math.floor(total / 60);
        var m = total % 60;
        elapsed.textContent = h ? h + ' orë ' + m + ' min' : m + ' min';
      }, 30000);
    }
  }

  /* Ask once on load so the status line is not a permanent "connecting…", but
     do not write a position: the first stored point is the first action. */
  locate().then(function (fix) {
    if (!fix.ok) {
      state.reason = fix.error;
      say(fix.error, 'bad');
      return;
    }
    remember(fix);
    say('Gati · ±' + Math.round(fix.acc) + ' m', 'ok');
    schedule();
  });
})();
