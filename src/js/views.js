// View counter. One POST (which counts a view) per browser session, then read-only GETs, so
// refreshing the page never adds a view. On any failure the page keeps its "—" fallback.
(function () {
  var el = document.querySelector('[data-views-endpoint]');
  if (!el) return;
  var url = el.getAttribute('data-views-endpoint');
  var FLAG = 'jrb.viewed';
  // SHA-256 of an empty body. CloudFront origin access control for a Lambda function URL
  // requires this header on POST requests.
  var EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

  var viewed = false;
  try { viewed = window.sessionStorage.getItem(FLAG) === '1'; } catch (e) { /* storage blocked: treat as new */ }

  var options = viewed
    ? { method: 'GET', cache: 'no-store' }
    : { method: 'POST', cache: 'no-store', headers: { 'x-amz-content-sha256': EMPTY_BODY_SHA256 } };

  fetch(url, options)
    .then(function (res) { if (!res.ok) throw new Error('bad status'); return res.json(); })
    .then(function (data) {
      var n = Number(data && data.views);
      if (!isFinite(n)) throw new Error('bad payload');
      el.textContent = n.toLocaleString('en-US');
      if (!viewed) { try { window.sessionStorage.setItem(FLAG, '1'); } catch (e) { /* ignore */ } }
    })
    .catch(function () { /* keep the "—" fallback */ });
})();
