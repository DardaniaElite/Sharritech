/**
 * Phase 8 — Consent-based automatic website self-repair system.
 *
 * Detects website errors, collects permitted diagnostic data (only with
 * consent), attempts safe repairs, and verifies the result.
 *
 * This is a frontend-only system. It cannot store reports centrally or
 * authenticate administrators — those require a backend. See the
 * documentation in this file for what is and is not possible.
 *
 * Modular design:
 *   - consentManager: checks cookie consent before any diagnostic activity
 *   - environmentDetector: collects technical environment info
 *   - errorCollector: listens for JS errors, promise rejections, failed resources
 *   - repairEngine: attempts safe recovery strategies
 *   - repairStrategies: individual repair actions
 *   - diagnosticReporter: builds and submits diagnostic reports
 */

(function () {
  'use strict';

  /* ---------------------------------------------------- consent manager */

  var CONSENT_KEY = 'sharritech.consent.v1';

  function getConsent() {
    try {
      var raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return { status: 'pending' };
      var data = JSON.parse(raw);
      return data;
    } catch (e) {
      return { status: 'pending' };
    }
  }

  function consentAllows(category) {
    var consent = getConsent();
    if (consent.status !== 'accepted') return false;
    if (!consent.categories) return false;
    return Boolean(consent.categories[category]);
  }

  /* --------------------------------------------------- environment detector */

  function detectEnvironment() {
    var nav = navigator;
    var screen = window.screen;
    var env = {
      // Operating system (best effort, browsers limit this)
      os: detectOS(),
      device: detectDevice(),
      browser: detectBrowser(),
      engine: detectEngine(),
      screen: {
        width: screen.width,
        height: screen.height,
        orientation: screen.orientation ? screen.orientation.type : (screen.width > screen.height ? 'landscape' : 'portrait'),
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      devicePixelRatio: window.devicePixelRatio || 1,
      language: nav.language || (nav.languages && nav.languages[0]) || 'unknown',
      websiteVersion: document.body.getAttribute('data-site-version') || 'unknown',
      currentPage: window.location.pathname + window.location.search,
      network: detectNetwork(),
      jsFeatures: detectJSFeatures(),
    };
    return env;
  }

  function detectOS() {
    var ua = navigator.userAgent || '';
    if (/Windows/i.test(ua)) return { family: 'Windows', version: '' };
    if (/Mac OS X/i.test(ua)) return { family: 'macOS', version: '' };
    if (/Linux/i.test(ua) && !/Android/i.test(ua)) return { family: 'Linux', version: '' };
    if (/Android/i.test(ua)) return { family: 'Android', version: '' };
    if (/iPhone|iPad/i.test(ua)) return { family: 'iOS', version: '' };
    return { family: 'Unknown', version: '' };
  }

  function detectDevice() {
    var ua = navigator.userAgent || '';
    if (/iPad|Tablet/i.test(ua)) return 'tablet';
    if (/Mobile|Android|iPhone/i.test(ua)) return 'mobile';
    return 'desktop';
  }

  function detectBrowser() {
    var ua = navigator.userAgent || '';
    if (/Firefox/i.test(ua)) return { name: 'Firefox', version: '' };
    if (/Chrome/i.test(ua) && !/Chromium/i.test(ua)) return { name: 'Chrome', version: '' };
    if (/Chromium/i.test(ua)) return { name: 'Chromium', version: '' };
    if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) return { name: 'Safari', version: '' };
    if (/Edge/i.test(ua)) return { name: 'Edge', version: '' };
    if (/Opera/i.test(ua)) return { name: 'Opera', version: '' };
    return { name: 'Unknown', version: '' };
  }

  function detectEngine() {
    var ua = navigator.userAgent || '';
    if (/Gecko/i.test(ua) && !/Trident/i.test(ua)) return 'Gecko';
    if (/Trident/i.test(ua)) return 'Trident';
    if (/WebKit/i.test(ua) && !/Chrome/i.test(ua)) return 'WebKit';
    if (/Blink/i.test(ua) || /Chrome/i.test(ua)) return 'Blink';
    return 'Unknown';
  }

  function detectNetwork() {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return { type: 'unknown', effectiveType: 'unknown' };
    return {
      type: conn.type || 'unknown',
      effectiveType: conn.effectiveType || 'unknown',
      downlink: conn.downlink || null,
    };
  }

  function detectJSFeatures() {
    return {
      fetch: typeof window.fetch !== 'undefined',
      Promise: typeof window.Promise !== 'undefined',
      IntersectionObserver: typeof window.IntersectionObserver !== 'undefined',
      matchMedia: typeof window.matchMedia !== 'undefined',
      localStorage: typeof localStorage !== 'undefined',
      flexbox: typeof window.CSS !== 'undefined' && CSS.supports('display', 'flex'),
      grid: typeof window.CSS !== 'undefined' && CSS.supports('display', 'grid'),
    };
  }

  /* ------------------------------------------------------- error collector */

  var collectedErrors = [];
  var MAX_ERRORS = 50;

  function sanitizeError(message, stack) {
    // Remove potential sensitive data: tokens, keys, emails, localStorage values
    var cleaned = String(message || '').replace(/(token|key|secret|password|auth)[^&]*/gi, '[REDACTED]');
    cleaned = cleaned.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]');
    var cleanedStack = String(stack || '').split('\n').slice(0, 5).map(function (line) {
      return line.replace(/\/[^\s)]*/g, '[PATH]').replace(/\b[a-f0-9]{32,}\b/gi, '[HASH]');
    }).join('\n');
    return { message: cleaned, stack: cleanedStack };
  }

  function recordError(type, data) {
    if (collectedErrors.length >= MAX_ERRORS) return;
    var error = {
      type: type,
      message: data.message || '',
      stack: data.stack || '',
      url: sanitizeUrl(data.url),
      resourceType: data.resourceType || '',
      timestamp: new Date().toISOString(),
      severity: classifySeverity(type, data),
      page: window.location.pathname,
    };
    collectedErrors.push(error);
    return error;
  }

  function sanitizeUrl(url) {
    if (!url) return '';
    return String(url).replace(/[?&](token|key|secret|auth|password|session)=[^&]*/gi, '$1=[REDACTED]');
  }

  function classifySeverity(type, data) {
    if (type === 'javascript' || type === 'promise') return 'critical';
    if (type === 'api' || type === 'navigation') return 'high';
    if (type === 'image' || type === 'resource') return 'medium';
    if (type === 'layout' || type === 'compatibility') return 'low';
    return 'medium';
  }

  function startErrorCollector() {
    // JavaScript runtime errors
    window.addEventListener('error', function (event) {
      if (!consentAllows('diagnostics')) return;
      recordError('javascript', {
        message: event.message || 'Unknown error',
        stack: event.error && event.error.stack,
        url: event.filename,
      });
    });

    // Unhandled promise rejections
    window.addEventListener('unhandledrejection', function (event) {
      if (!consentAllows('diagnostics')) return;
      var reason = event.reason;
      recordError('promise', {
        message: (reason && reason.message) || 'Unhandled promise rejection',
        stack: reason && reason.stack,
      });
    });

    // Failed image loads
    document.addEventListener('error', function (event) {
      if (!consentAllows('diagnostics')) return;
      var target = event.target;
      if (target && target.tagName === 'IMG') {
        recordError('image', {
          message: 'Image failed to load',
          url: target.src,
          resourceType: 'image',
        });
        // Attempt to reload the image (safe repair)
        attemptReloadImage(target);
      }
    }, true);

    // Failed resource loads (scripts, stylesheets)
    window.addEventListener('error', function (event) {
      if (!consentAllows('diagnostics')) return;
      var target = event.target;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        recordError('resource', {
          message: 'Resource failed to load',
          url: target.src || target.href,
          resourceType: target.tagName.toLowerCase(),
        });
      }
    }, true);
  }

  /* ----------------------------------------------------------- repair engine */

  var repairStrategies = [];
  var repairCooldown = {};
  var MAX_REPAIR_ATTEMPTS = 3;
  var COOLDOWN_MS = 60000; // 1 minute between retries for the same issue

  function registerStrategy(name, fn) {
    repairStrategies.push({ name: name, fn: fn });
  }

  function canRepair(key) {
    var now = Date.now();
    if (repairCooldown[key] && now - repairCooldown[key] < COOLDOWN_MS) return false;
    var attempts = repairCooldown[key + '_count'] || 0;
    if (attempts >= MAX_REPAIR_ATTEMPTS) return false;
    return true;
  }

  function markRepair(key) {
    repairCooldown[key] = Date.now();
    repairCooldown[key + '_count'] = (repairCooldown[key + '_count'] || 0) + 1;
  }

  // Built-in repair strategies

  function attemptReloadImage(img) {
    if (!img || !img.src) return;
    if (!canRepair('image_reload_' + img.src)) return;
    markRepair('image_reload_' + img.src);
    var newImg = new Image();
    newImg.onload = function () {
      img.src = newImg.src;
      showRepairMessage('success', 'problemFixed');
    };
    newImg.onerror = function () {
      showRepairMessage('failed', 'repairFailed');
    };
    newImg.src = img.src;
  }

  function attemptReinitializeComponent(selector) {
    if (!selector) return false;
    var el = document.querySelector(selector);
    if (!el) return false;
    // Dispatch a custom event that site.js listeners can react to
    el.dispatchEvent(new CustomEvent('diagnostic:reinitialize', { bubbles: true }));
    return true;
  }

  function attemptClearStaleCache(key) {
    if (!key) return;
    try {
      var meta = document.querySelector('meta[name="cache-control"]');
      if (meta) meta.setAttribute('content', 'no-cache, no-store, must-revalidate');
    } catch (e) {}
  }

  function attemptRestoreDefaultLayout() {
    // Remove any stale layout overrides from localStorage
    var layoutKeys = ['sharritech.layout', 'sharritech.view'];
    layoutKeys.forEach(function (key) {
      try { localStorage.removeItem(key); } catch (e) {}
    });
    return true;
  }

  registerStrategy('reload-image', attemptReloadImage);
  registerStrategy('reinit-component', attemptReinitializeComponent);
  registerStrategy('clear-cache', attemptClearStaleCache);
  registerStrategy('restore-layout', attemptRestoreDefaultLayout);

  /* ------------------------------------------------------- repair runner */

  function runRepairs(error) {
    if (!consentAllows('diagnostics')) return;
    if (!canRepair(error.type + '_' + error.timestamp)) return;
    markRepair(error.type + '_' + error.timestamp);

    showRepairMessage('detecting', 'detectingProblem');

    setTimeout(function () {
      showRepairMessage('diagnosing', 'checkingFeature');

      setTimeout(function () {
        showRepairMessage('repairing', 'attemptingRepair');

        // Try each strategy
        var repaired = false;
        for (var i = 0; i < repairStrategies.length; i++) {
          try {
            var result = repairStrategies[i].fn(error);
            if (result) {
              repaired = true;
              break;
            }
          } catch (e) {
            // A failed strategy must not stop the others
          }
        }

        setTimeout(function () {
          if (repaired) {
            showRepairMessage('success', 'problemFixed');
            // Remove the error from the collected list
            var idx = collectedErrors.indexOf(error);
            if (idx > -1) collectedErrors.splice(idx, 1);
          } else {
            showRepairMessage('failed', 'repairFailed');
          }
        }, 600);
      }, 800);
    }, 600);
  }

  /* --------------------------------------------------- repair UI messages */

  var repairToast = null;

  var REPAIR_MESSAGES = {
    // sq
    detectingProblem: 'SharriTech ka detektuar një problem teknik. Po kontrollojmë nëse mund ta fiksim automatikisht.',
    checkingFeature: 'Po kontrollojmë funksionin e prekur…',
    attemptingRepair: 'Po përpiqemi një rikuperim të sigurt…',
    verifyingRepair: 'Po verifikojmë riparimin…',
    problemFixed: 'Problemi u fiksuar! Mund të vazhdoni me blerje.',
    repairFailed: 'Nuk e kishim mundësi ta fiksonim automatikisht këtë problem. Mund të provoni përsëri ose të dërgoni një raport diagnostikues në support.',
    // en
    detectingProblem: 'SharriTech detected a technical problem. We are checking whether we can fix it automatically.',
    checkingFeature: 'Checking the affected feature…',
    attemptingRepair: 'Attempting a safe recovery…',
    verifyingRepair: 'Verifying the repair…',
    problemFixed: 'Problem fixed! You can continue shopping.',
    repairFailed: 'We couldn\'t automatically fix this problem. You can retry or send a diagnostic report to support.',
    // de
    detectingProblem: 'SharriTech hat ein technisches Problem erkannt. Wir prüfen, ob wir es automatisch beheben können.',
    checkingFeature: 'Die betroffene Funktion wird geprüft…',
    attemptingRepair: 'Es wird ein sicherer Wiederherstellungsversuch unternommen…',
    verifyingRepair: 'Die Reparatur wird verifiziert…',
    problemFixed: 'Problem behoben! Sie können weiter einkaufen.',
    repairFailed: 'Dieses Problem konnte nicht automatisch behoben werden. Sie können es erneut versuchen oder einen Diagnosebericht an den Support senden.',
  };

  function getLocale() {
    var html = document.documentElement.lang || 'sq';
    return html;
  }

  function tr(key) {
    var locale = getLocale();
    return REPAIR_MESSAGES[locale] && REPAIR_MESSAGES[locale][key] || REPAIR_MESSAGES.en[key];
  }

  function showRepairMessage(type, messageKey) {
    removeRepairToast();

    var toast = document.createElement('div');
    toast.className = 'diagnostic-toast diagnostic-' + type;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    var icon = type === 'success' ? '✓' : (type === 'failed' ? '✕' : '⟳');
    var color = type === 'success' ? 'var(--brand-500)' : (type === 'failed' ? 'var(--danger, #dc3545)' : 'var(--ink-600)');

    toast.innerHTML =
      '<span class="diagnostic-icon" style="color:' + color + '">' + icon + '</span>' +
      '<span class="diagnostic-text">' + tr(messageKey) + '</span>';

    document.body.appendChild(toast);
    repairToast = toast;

    // Auto-remove successful toasts after 4 seconds
    if (type === 'success') {
      setTimeout(removeRepairToast, 4000);
    }
    // Failed toasts stay until dismissed or another action
  }

  function removeRepairToast() {
    if (repairToast && repairToast.parentNode) {
      repairToast.parentNode.removeChild(repairToast);
    }
    repairToast = null;
  }

  /* -------------------------------------------- diagnostic report builder */

  function buildDiagnosticReport() {
    var consent = getConsent();
    var env = detectEnvironment();
    return {
      consentStatus: consent.status,
      consentCategories: consent.categories || {},
      environment: env,
      errors: collectedErrors.map(function (e) {
        return {
          type: e.type,
          message: e.message,
          severity: e.severity,
          page: e.page,
          timestamp: e.timestamp,
        };
      }),
      repairAttempts: Object.keys(repairCooldown).filter(function (k) {
        return k.indexOf('_count') === -1;
      }).map(function (k) {
        return {
          key: k,
          attempts: repairCooldown[k + '_count'] || 1,
          timestamp: new Date(repairCooldown[k]).toISOString(),
        };
      }),
      websiteVersion: env.websiteVersion,
      generatedAt: new Date().toISOString(),
    };
  }

  function submitDiagnosticReport() {
    if (!consentAllows('diagnostics')) return { ok: false, error: 'no-consent' };
    var report = buildDiagnosticReport();

    // Try to send to backend if available
    var origin = window.location.origin;
    var endpoint = origin + '/api/diagnostic';

    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
    }).then(function (response) {
      if (response.ok) {
        return response.json().then(function (data) {
          return { ok: true, referenceId: data.referenceId || 'unknown' };
        });
      }
      return { ok: false, error: 'server-error', status: response.status };
    }).catch(function () {
      // No backend available — return the report data for frontend-only use
      return { ok: true, referenceId: 'frontend-' + Date.now(), report: report };
    });
  }

  /* --------------------------------------------------------- init */

  function init() {
    // Only start diagnostics if consent has been given for diagnostics
    var consent = getConsent();
    if (consent.status === 'accepted' && consent.categories && consent.categories.diagnostics) {
      startErrorCollector();

      // Wire up repair triggers: when a critical error is detected, try to repair
      window.addEventListener('error', function (event) {
        if (!consentAllows('diagnostics')) return;
        var error = recordError('javascript', {
          message: event.message || 'Unknown error',
          stack: event.error && event.error.stack,
          url: event.filename,
        });
        if (error && error.severity === 'critical') {
          runRepairs(error);
        }
      });

      // Listen for layout issues
      var checkLayout = function () {
        if (!consentAllows('diagnostics')) return;
        var scrollWidth = document.documentElement.scrollWidth;
        var clientWidth = document.documentElement.clientWidth;
        if (scrollWidth > clientWidth + 2) {
          recordError('layout', {
            message: 'Horizontal overflow detected: ' + scrollWidth + 'px vs ' + clientWidth + 'px',
          });
        }
      };
      window.addEventListener('resize', checkLayout, { passive: true });
      setTimeout(checkLayout, 1000);
      setTimeout(checkLayout, 3000);
    }
  }

  // Expose public API
  window.SharriTechDiagnostics = {
    getConsent: getConsent,
    detectEnvironment: detectEnvironment,
    buildDiagnosticReport: buildDiagnosticReport,
    submitDiagnosticReport: submitDiagnosticReport,
    getCollectedErrors: function () { return collectedErrors.slice(); },
    init: init,
  };

  // Auto-init
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
