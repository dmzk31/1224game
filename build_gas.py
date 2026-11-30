from pathlib import Path
import base64
p=Path(__file__).parent
html=(p/'index.html').read_text()
css=(p/'styles.css').read_text()
js=(p/'game.js').read_text()
for kind in ('sheep','wolf'):
    data='data:image/svg+xml;base64,'+base64.b64encode((p/'assets'/f'{kind}.svg').read_bytes()).decode('ascii')
    html=html.replace(f'assets/{kind}.svg',data)
    js=js.replace(f'assets/{kind}.svg',data)
html=html.replace('<link rel="stylesheet" href="styles.css">','<style>\n'+css+'\n</style>')
js=js.replace("  const SHARE_MESSAGE =", "  window.__SHEEP_WEB_APP_URL__ = '__SHEEP_CANONICAL_URL__';\n  const SHARE_MESSAGE =")
js=js.replace("window.location.href.split('#')[0]", "(window.__SHEEP_WEB_APP_URL__ || window.location.href.split('#')[0])")
html=html.replace('<script src="game.js" defer></script>','<script>\n'+js+'\n</script>')
(p/'Index.html').write_text(html)
print('Created GAS Index.html:',len(html.encode('utf-8')),'bytes')
