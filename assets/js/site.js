// assets/js/site.js
//
// Progressive enhancement only — every page is complete without it.
//
// 1. Index filters: chips are links to the headings (#program, #sound, …).
//    Here they become toggles that hide every [data-filter] element whose
//    space-separated keys don't include the chosen id. "All" (empty id)
//    shows everything again. The choice is kept in the URL hash.
// 2. Lazy embed: .embed-lazy holds a hidden "Show events" button; reveal
//    it, and on click swap in the iframe from data-embed-src.

(function () {
  var chips = document.querySelectorAll('[data-filter-chip]');
  var targets = document.querySelectorAll('[data-filter]');

  function applyFilter(id) {
    var known = false;
    chips.forEach(function (chip) {
      var on = chip.getAttribute('data-filter-chip') === id;
      if (on) known = true;
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (!known) id = '';
    targets.forEach(function (el) {
      el.hidden = id !== '' && el.getAttribute('data-filter').split(' ').indexOf(id) === -1;
    });
    if (id === '') document.querySelector('[data-filter-chip=""]').setAttribute('aria-pressed', 'true');
  }

  if (chips.length) {
    chips.forEach(function (chip) {
      chip.addEventListener('click', function (event) {
        event.preventDefault();
        var id = chip.getAttribute('data-filter-chip');
        applyFilter(id);
        history.replaceState(null, '', id ? '#' + id : location.pathname + location.search);
      });
    });
    applyFilter(decodeURIComponent(location.hash.slice(1)));
  }

  document.querySelectorAll('.embed-lazy').forEach(function (box) {
    var button = box.querySelector('.embed-load');
    if (!button) return;
    button.hidden = false;
    button.addEventListener('click', function () {
      var frame = document.createElement('iframe');
      frame.src = box.getAttribute('data-embed-src');
      frame.title = box.getAttribute('data-embed-title') || 'Embedded content';
      frame.className = 'embed-frame';
      frame.setAttribute('allowfullscreen', '');
      box.replaceChild(frame, button);
    });
  });
})();
