// 確認専用: 画面の幅の数値を表示し、40秒後にAI同意画面を出す(同意はしないので何も送信されない)。
(function () {
  var box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:4px;top:45%;z-index:2147483647;margin:0;padding:6px;background:#fff;color:#000;font:11px/1.4 monospace;pointer-events:none';
  function show() {
    var v = window.visualViewport || {};
    box.textContent = ['inner ' + innerWidth + 'x' + innerHeight, 'client ' + document.documentElement.clientWidth,
      'scrollW ' + document.documentElement.scrollWidth, 'screen ' + screen.width + 'x' + screen.height,
      'visual ' + Math.round(v.width) + ' scale ' + v.scale, 'dpr ' + devicePixelRatio].join('\n');
    if (document.body.lastChild !== box) document.body.appendChild(box);
  }
  setInterval(show, 1000);
  setTimeout(function () { window.fetch('/api/claude', { method: 'POST', body: '{}' }).catch(function () {}); }, 40000);
})();
