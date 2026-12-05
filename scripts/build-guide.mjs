// تبدیل یک راهنمای Markdown به یک صفحهٔ HTML تک‌فایلی (RTL، فونت Vazir توکار، دکمهٔ کپی برای دستورها، تیک‌زدنی‌بودن قدم‌ها)
//   node scripts/build-guide.mjs docs/QUICKSTART.fa.md out.html
import { marked } from 'marked';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inFile, outFile] = process.argv;
if (!inFile || !outFile) {
  console.error('استفاده: node scripts/build-guide.mjs in.md out.html');
  process.exit(1);
}
const md = readFileSync(inFile, 'utf8');
const tok = JSON.parse(readFileSync(new URL('../src/config/tokens.json', import.meta.url), 'utf8')).themes;
const font = (f) => readFileSync(new URL(`../public/fonts/${f}`, import.meta.url)).toString('base64');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const renderer = new marked.Renderer();
renderer.code = ({ text }) => `<div class="code"><button type="button" class="copy" aria-label="کپی دستور">کپی</button><pre dir="ltr"><code>${esc(text)}</code></pre></div>`;
const title = (md.match(/^#\s+(.+)$/m) || [, 'راهنما'])[1];
let html = marked.parse(md, { renderer, gfm: true });
html = html.replace(/<table>/g, '<div class="tw"><table>').replace(/<\/table>/g, '</table></div>');

const vars = (t) => Object.entries(t).map(([k, v]) => `--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`).join(';');
const page = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="robots" content="noindex">
<style>
@font-face{font-family:Vazir;font-weight:400;src:url(data:font/woff2;base64,${font('vazir-400.woff2')}) format('woff2');font-display:swap}
@font-face{font-family:Vazir;font-weight:700;src:url(data:font/woff2;base64,${font('vazir-700.woff2')}) format('woff2');font-display:swap}
:root{${vars(tok.light)};color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
html{scroll-padding-top:calc(env(safe-area-inset-top,0px) + 1rem)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${vars(tok.dark)};color-scheme:dark}}
:root[data-theme="dark"]{${vars(tok.dark)};color-scheme:dark}
*,*::before,*::after{box-sizing:inherit}
body{margin:0;background:var(--bg);color:var(--text);font-family:Vazir,Tahoma,system-ui,sans-serif;font-size:17px;line-height:1.95}
main{max-width:46rem;margin:0 auto;padding:1.25rem 1rem 4rem}
h1{font-size:1.9rem;line-height:1.5;margin:1rem 0 .25rem}
h2{font-size:1.4rem;margin:2.5rem 0 .75rem;padding:.35rem .9rem;background:var(--tint);border-inline-start:6px solid var(--brand);border-radius:.6rem}
h3{font-size:1.1rem;margin:1.75rem 0 .5rem;color:var(--brand)}
p{margin:.6rem 0}
a{color:var(--brand)}
code{direction:ltr;unicode-bidi:isolate;background:color-mix(in srgb,var(--text) 9%,transparent);border-radius:.3rem;padding:.05rem .35rem;font-size:.92em}
.code{position:relative;margin:.75rem 0}
.code pre{margin:0;padding:.9rem 1rem;padding-inline-end:4.5rem;background:var(--surface);border:1px solid var(--border);border-radius:.75rem;overflow-x:auto;text-align:left;line-height:1.6;font-size:.9rem}
.code code{background:none;padding:0}
.copy{position:absolute;inset-block-start:.5rem;inset-inline-end:.5rem;font:inherit;font-size:.8rem;padding:.15rem .7rem;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);cursor:pointer}
.copy:hover,.copy:focus-visible{border-color:var(--brand);outline:2px solid var(--brand);outline-offset:1px}
ol{padding-inline-start:0;list-style:none;counter-reset:s}
ol>li{counter-increment:s;position:relative;margin:.9rem 0;padding:.75rem 1rem;padding-inline-start:3.4rem;padding-inline-end:2.8rem;background:var(--surface);border:1px solid var(--border);border-radius:.9rem}
ol>li::before{content:counter(s);position:absolute;inset-inline-start:.8rem;inset-block-start:.7rem;width:1.8rem;height:1.8rem;border-radius:50%;background:var(--brand);color:var(--on-brand);text-align:center;line-height:1.8rem;font-weight:700;font-size:.95rem}
ol>li.done{opacity:.6}
ol>li.done::before{content:"✓"}
ol>li .chk{position:absolute;inset-inline-end:.7rem;inset-block-start:.8rem;width:1.15rem;height:1.15rem;accent-color:var(--brand)}
ul{padding-inline-start:1.4rem}
ol ol,ol ul{margin-block:.4rem}
.tw{overflow-x:auto;margin:.8rem 0}
table{border-collapse:collapse;width:100%;min-width:30rem;font-size:.95rem}
th,td{border:1px solid var(--border);padding:.45rem .7rem;text-align:start;vertical-align:top}
th{background:var(--tint)}
hr{border:0;border-top:1px solid var(--border);margin:2rem 0}
.top{display:flex;justify-content:flex-end;margin-block-end:.5rem}
.top button{font:inherit;font-size:.85rem;padding:.2rem .8rem;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);cursor:pointer}
@media print{.copy,.chk,.top{display:none}ol>li{break-inside:avoid}}
</style>
</head>
<body>
<main>
<div class="top"><button type="button" id="theme" aria-label="تغییر تم">تم روشن/تیره</button></div>
${html}
</main>
<script>
(function(){
  var KEY='pbh-guide:'+location.pathname;
  var st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
  var save=function(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}};
  document.querySelectorAll('main > ol > li').forEach(function(li,i){
    var id=(li.previousElementSibling&&li.previousElementSibling.tagName)+i;
    var c=document.createElement('input');c.type='checkbox';c.className='chk';c.setAttribute('aria-label','انجام شد');
    var key=(li.textContent||'').trim().slice(0,30);
    if(st[key]){c.checked=true;li.classList.add('done')}
    c.addEventListener('change',function(){li.classList.toggle('done',c.checked);if(c.checked)st[key]=1;else delete st[key];save()});
    li.appendChild(c);
  });
  document.querySelectorAll('.copy').forEach(function(b){
    b.addEventListener('click',function(){
      var t=b.parentNode.querySelector('code').textContent;
      var ok=function(){b.textContent='کپی شد';setTimeout(function(){b.textContent='کپی'},1500)};
      var fail=function(){var r=document.createRange();r.selectNodeContents(b.parentNode.querySelector('code'));var s=getSelection();s.removeAllRanges();s.addRange(r);b.textContent='انتخاب شد؛ Ctrl+C'};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(ok,fail);else fail();
    });
  });
  document.getElementById('theme').addEventListener('click',function(){
    var d=document.documentElement,cur=d.getAttribute('data-theme');
    var dark=cur?cur==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
    d.setAttribute('data-theme',dark?'light':'dark');
  });
})();
</script>
</body>
</html>`;
writeFileSync(outFile, page);
console.log(`ساخته شد: ${outFile} (${(page.length / 1024).toFixed(0)} KB)`);
