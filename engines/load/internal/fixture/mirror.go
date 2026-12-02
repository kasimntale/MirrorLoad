package fixture

// This owned fixture explicitly opts harmless controls into browser replay.
const mirrorPage = `<!doctype html><html><head><meta charset="utf-8"><title>MirrorLoad browser fixture</title>
<style>body{font:18px system-ui;margin:32px}label,button,a{display:block;margin:16px 0}#bottom{margin-top:1800px}</style></head><body>
<h1>Authorized browser fixture</h1>
<a id="next" href="/mirror/next">Next page</a><a id="home" href="/mirror">Home</a>
<button id="counter" type="button" data-mirrorload-safe data-mirrorload-result="result">Increment local counter</button><output id="result">0</output>
<button id="spa" type="button" data-mirrorload-safe>Client navigation</button>
<button id="delayed" type="button" data-mirrorload-safe data-mirrorload-result="delayed-result">Delayed result</button><output id="delayed-result" hidden>Ready</output>
<label>Public test value<input id="public-value" data-mirrorload-public autocomplete="off"></label>
<label><input id="check" type="checkbox" data-mirrorload-public>Option</label>
<label><input id="radio-a" name="choice" type="radio" data-mirrorload-public value="a">Choice A</label><label><input id="radio-b" name="choice" type="radio" data-mirrorload-public value="b">Choice B</label>
<label>Selection<select id="selection" data-mirrorload-public><option value="one">One</option><option value="two">Two</option></select></label>
<button id="search" type="button" data-mirrorload-safe data-mirrorload-result="search-result">Search fixture</button><output id="search-result">No search yet</output>
<a id="categories" href="/mirror/categories">Categories</a>
<p id="journeys">Sample journeys: Next page then public input; Search fixture then selection; Categories then delayed result. A wait for missing-element intentionally fails.</p>
<label>Password (never mirrored)<input id="secret" type="password"></label>
<form method="post" action="/mirror/observe"><button id="submit">Submission disabled</button></form>
<div id="bottom">Scroll destination</div>
<script>
document.documentElement.dataset.document=crypto.randomUUID();
localStorage.setItem('session',localStorage.getItem('session')||crypto.randomUUID());
sessionStorage.setItem('session',sessionStorage.getItem('session')||crypto.randomUUID());
const observe=()=>fetch('/mirror/observe');
document.querySelector('#search').onclick=()=>{document.querySelector('#search-result').textContent='Results for '+document.querySelector('#public-value').value;observe()};
document.querySelector('#counter').onclick=()=>{document.querySelector('#result').textContent=String(Number(document.querySelector('#result').textContent)+1);observe()};
document.querySelector('#spa').onclick=()=>{history.pushState({},'', '/mirror/spa');observe()};
document.querySelector('#delayed').onclick=()=>{setTimeout(()=>{document.querySelector('#delayed-result').hidden=false;observe()},400)};
document.querySelectorAll('input,select').forEach(el=>el.addEventListener('change',()=>{if(el.type!=='password')observe()}));
</script></body></html>`
