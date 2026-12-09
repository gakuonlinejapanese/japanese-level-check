// 確認専用: 幅と拡大率を表示。10秒後にアプリと同じ14pxの入力欄にカーソルを入れ、
// 40秒後に閉じてAI同意画面を出す(同意はしないので何も送信されない)。
(function () {
  var box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:4px;top:45%;z-index:2147483647;margin:0;padding:6px;background:#fff;color:#000;font:11px/1.4 monospace;pointer-events:none';
  var field, size = '-';
  function show() {
    var v = window.visualViewport || {};
    box.textContent = ['inner ' + innerWidth, 'visual ' + Math.round(v.width), 'scale ' + (v.scale || 0).toFixed(3), 'input font ' + size].join('\n');
    if (document.body.lastChild !== box) document.body.appendChild(box);
  }
  setInterval(show, 1000);
  setTimeout(function () {
    field = document.createElement('input');
    field.placeholder = 'test input';
    field.style.cssText = 'position:fixed;left:20px;top:30%;width:260px;padding:12px 14px;font-size:14px;z-index:2147483646';
    document.body.appendChild(field);
    size = getComputedStyle(field).fontSize;
    field.focus();
  }, 10000);
  setTimeout(function () {
    field.blur(); field.remove();
    window.fetch('/api/claude', { method: 'POST', body: '{}' }).catch(function () {});
  }, 40000);
})();
