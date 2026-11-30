// View counter. Calls the API once per browser session and caches the result,
// so refreshes don't inflate the count. On any failure the page keeps its "—" fallback.
(function () {
  var el = document.querySelector('[data-views-endpoint]');
  if (!el) return;
  var KEY = 'jrb.views';

  function show(value) {
    var n = Number(value);
    if (isFinite(n)) el.textContent = n.toLocaleString('en-US');
  }

  try {
    var cached = window.sessionStorage.getItem(KEY);
    if (cached !== null) { show(cached); return; }
  } catch (e) { /* sessionStorage unavailable: fall through and fetch */ }

  fetch(el.getAttribute('data-views-endpoint'), { method: 'GET', cache: 'no-store' })
    .then(function (res) { if (!res.ok) throw new Error('bad status'); return res.json(); })
    .then(function (data) {
      // Current Lambda returns a bare number; the planned /api/views returns {"views": n}.
      var value = (data && typeof data === 'object') ? data.views : data;
      show(value);
      try { window.sessionStorage.setItem(KEY, String(Number(value))); } catch (e) { /* ignore */ }
    })
    .catch(function () { /* keep the "—" fallback */ });
})();
