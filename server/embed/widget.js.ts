// Owner: embed agent. Drop-in widget source served at GET /embed.js.
// Plain ES2019, no dependencies, no bundler. `__API_BASE__` is replaced by the
// handler with a JSON-encoded string literal (see server/embed/index.ts).
// Security: API data only reaches the DOM through textContent / setAttribute;
// hrefs must be https URLs. Keep under 8 KB.
export const WIDGET_PLACEHOLDER = "__API_BASE__";

export const WIDGET_SOURCE = String.raw`(function(){"use strict";
var w=window,d=document;
if(w.AutoBlog&&w.AutoBlog.render){w.AutoBlog.render();return}
var BASE=__API_BASE__,KEY=/^ab_pk_[A-Za-z0-9]{32}$/,MARK="data-autoblog-ready",ERR="Posts couldn't load.",fmt;
var CSS=":host{display:block;font:inherit;color:inherit}*{box-sizing:border-box}"+
".ab{font:inherit;color:inherit;line-height:1.5}"+
".ab-light{color:#1f2328;background:#fff;padding:16px;border-radius:8px}"+
".ab-dark{color:#e9eaec;background:#17191d;padding:16px;border-radius:8px}"+
"ul{list-style:none;margin:0;padding:0;display:grid;gap:12px}"+
".ab-grid ul{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}"+
"li{padding:14px 16px;border:1px solid rgba(127,127,127,.25);border:1px solid color-mix(in srgb,currentColor 16%,transparent);border-radius:8px}"+
".t{display:block;color:inherit;font-weight:600;font-size:1.05em;text-decoration:none}"+
"a.t:hover{text-decoration:underline}a.t:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:2px}"+
"p{margin:6px 0 0;opacity:.8}.m{margin-top:8px;font-size:.85em;opacity:.65}"+
".m>*+*:before{content:'\u00b7';margin:0 6px}"+
".msg{margin:0;font-size:.9em;opacity:.6}"+
"li.sk{height:72px;border:0;background:currentColor;opacity:.07;animation:p 1.4s ease-in-out infinite}"+
"@keyframes p{50%{opacity:.14}}@media (prefers-reduced-motion:reduce){li.sk{animation:none}}";
function el(t,c,x){var e=d.createElement(t);if(c)e.setAttribute("class",c);if(x!=null)e.textContent=String(x);return e}
function clear(n){while(n.firstChild)n.removeChild(n.firstChild)}
function httpBase(v){try{var u=new URL(v);if(u.protocol==="https:"||u.protocol==="http:")return u.origin+u.pathname.replace(/\/+$/,"")}catch(e){}return null}
function httpsUrl(v){if(typeof v!=="string"||!/^https:\/\//i.test(v))return null;try{return new URL(v).href}catch(e){return null}}
function parse(n){
var g=function(k){var v=n.getAttribute("data-"+k);return v==null?null:String(v).trim()};
var key=g("key")||"",lim=parseInt(g("limit")||"",10),th=g("theme"),sh=g("show"),api=g("api"),show={date:1,description:1,readingTime:1};
if(isNaN(lim))lim=6;lim=Math.max(1,Math.min(24,lim));
if(sh!=null){show={};sh.split(",").forEach(function(s){s=s.trim();if(s==="date"||s==="description"||s==="readingTime")show[s]=1})}
return{key:KEY.test(key)?key:null,limit:lim,layout:g("layout")==="grid"?"grid":"list",theme:th==="light"||th==="dark"?th:"inherit",show:show,base:api?httpBase(api):BASE}}
function msg(box,t){clear(box);box.removeAttribute("aria-busy");box.appendChild(el("p","msg",t))}
function fail(box,code){try{console.warn("[AutoBlog] "+ERR+" ("+code+")")}catch(e){}msg(box,ERR)}
function date(v){var t=new Date(v);if(isNaN(t.getTime()))return null;try{fmt=fmt||new Intl.DateTimeFormat(undefined,{year:"numeric",month:"short",day:"numeric"});return fmt.format(t)}catch(e){return t.toDateString()}}
function item(p,s){
var li=el("li"),u=httpsUrl(p.url),a=el(u?"a":"span","t",p.title==null?"":p.title);
if(u){a.setAttribute("href",u);a.setAttribute("rel","noopener")}
li.appendChild(a);
if(s.description&&p.description)li.appendChild(el("p",null,p.description));
var m=el("div","m"),dt=s.date&&p.publishedAt?date(p.publishedAt):null,rm=Number(p.readingMinutes);
if(dt){var tm=el("time",null,dt);tm.setAttribute("datetime",String(p.publishedAt));m.appendChild(tm)}
if(s.readingTime&&rm>0)m.appendChild(el("span",null,Math.round(rm)+" min read"));
if(m.firstChild)li.appendChild(m);
return li}
function posts(box,c,list){clear(box);box.removeAttribute("aria-busy");var ul=el("ul");ul.setAttribute("role","list");
for(var i=0;i<list.length&&i<c.limit;i++)if(list[i]&&typeof list[i]==="object")ul.appendChild(item(list[i],c.show));
box.appendChild(ul)}
function load(box,c){
fetch(c.base+"/posts?limit="+c.limit,{headers:{Authorization:"Bearer "+c.key},credentials:"omit"})
.then(function(r){return r.json().catch(function(){return null}).then(function(j){
if(!r.ok||!j||!Array.isArray(j.data))throw{code:j&&j.error&&j.error.code||"http_"+r.status};return j.data})})
.then(function(l){if(l.length)posts(box,c,l);else msg(box,"No posts yet.")})
.catch(function(e){fail(box,e&&e.code||"network_error")})}
function mount(n){
if(n.getAttribute(MARK)!=null)return;n.setAttribute(MARK,"");
var c=parse(n),root;
try{root=n.shadowRoot||n.attachShadow({mode:"open"})}catch(e){root=n}
clear(root);root.appendChild(el("style",null,CSS));
var box=el("div","ab ab-"+c.layout+" ab-"+c.theme);box.setAttribute("aria-live","polite");root.appendChild(box);
if(!c.key)return fail(box,"invalid_key");
if(!c.base)return fail(box,"invalid_api");
box.setAttribute("aria-busy","true");
var ul=el("ul");ul.setAttribute("aria-hidden","true");
for(var i=0;i<Math.min(c.limit,3);i++)ul.appendChild(el("li","sk"));
box.appendChild(ul);load(box,c)}
function render(r){r=r||d;var l=[];
if(r.getAttribute&&r.getAttribute("data-autoblog")!=null)l.push(r);
var q=r.querySelectorAll?r.querySelectorAll("[data-autoblog]"):[];
for(var i=0;i<q.length;i++)l.push(q[i]);
l.forEach(function(n){try{mount(n)}catch(e){try{console.warn("[AutoBlog]",e)}catch(x){}}})}
w.AutoBlog={render:render};
if(d.readyState==="loading")d.addEventListener("DOMContentLoaded",function(){render()});
render()})();
`;
