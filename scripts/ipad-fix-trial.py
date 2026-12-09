# 確認専用: 修正案(iOSの入力欄の文字を16px以上にする)を src/index.js に当てる
p = 'src/index.js'
s = open(p, encoding='utf-8').read()
mark = "  document.body.appendChild(strip);\n"
assert s.count(mark) == 1
s = s.replace(mark, mark + """  // iOS zooms the whole page when a field with text under 16px gets focus, and stays zoomed.
  const noZoom = document.createElement('style');
  noZoom.textContent = 'input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:max(16px,calc(16px * var(--gaku-fs,1))) !important}';
  document.head.appendChild(noZoom);
""")
open(p, 'w', encoding='utf-8').write(s)
