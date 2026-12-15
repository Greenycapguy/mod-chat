/* Mod-Chat – Oberfläche: gefilterte Liste, Mod-Knöpfe, Nutzerkarte, Einstellungen */
(function(){
"use strict";
const C=window.GCGChat, cfg=C.cfg, H=window.GCGHelix;
const $=s=>document.getElementById(s);
const body=document.body, liste=$("liste");
const MAX=800;

/* ---------- Einstellungen (localStorage) ---------- */
const LS="gcg_modchat_einstellungen";
const einst=Object.assign({befehle:true,streamer:true,bots:true,zeigeGefiltert:false,timeout:600,groesse:"m",zeit:true},
  (()=>{try{return JSON.parse(localStorage.getItem(LS)||"{}");}catch(e){return {};}})());
function speichern(){localStorage.setItem(LS,JSON.stringify(einst));}

/* ---------- Hilfen ---------- */
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
const ICON={
  del:'<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm4 2v8h1.6v-8H10Zm2.4 0v8H14v-8h-1.6Z"/></svg>',
  to:'<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm1 3v5.4l3.6 2.1-1 1.7L11 13.6V7h2Z"/></svg>',
  ban:'<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm6.3 5.1L7.1 18.3A8 8 0 0 0 18.3 7.1ZM12 4a8 8 0 0 0-6.3 12.9L16.9 5.7A8 8 0 0 0 12 4Z"/></svg>'
};
function tagText(t,lang,kurz){t.textContent="";t.appendChild(el("span","lang",lang));t.appendChild(el("span","kurz",kurz||lang));t.title=lang;return t;}
function kurzStatus(txt){return txt.replace(/^Timeout /,"⏱ ");}
function uhr(ts){const d=new Date(ts);return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");}
function dauerText(s){if(s<60)return s+" Sek.";if(s<3600)return Math.round(s/60)+" Min.";if(s<86400)return Math.round(s/3600)+" Std.";return Math.round(s/86400)+" Tage";}
function toast(titel,text,art){
  const t=el("div","toast"+(art?" "+art:""));t.appendChild(el("b","",titel));if(text)t.appendChild(document.createTextNode(text));
  $("toasts").appendChild(t);setTimeout(()=>t.remove(),art==="fehler"?7000:3500);
}
const BADGE={broadcaster:["b","Streamer"],moderator:["m","Mod"],vip:["v","VIP"],subscriber:["s","Sub"],founder:["s","Sub"]};
function badges(m){
  const b=el("span","badges");
  m.badges.forEach(x=>{const d=BADGE[x.set];if(d)b.appendChild(el("span","bd bd-"+d[0],d[1]));});
  return b;
}
function textTeile(m){
  const t=el("div","t");
  m.teile.forEach(p=>{
    if(p.t==="emote"&&/^[\w-]+$/.test(p.v)){const i=el("img");i.src="https://static-cdn.jtvnw.net/emoticons/v2/"+p.v+"/default/dark/2.0";i.alt=p.n;i.title=p.n;i.loading="lazy";t.appendChild(i);}
    else t.appendChild(document.createTextNode(p.t==="emote"?p.n:p.v));
  });
  return t;
}

/* ---------- Zustand ---------- */
const eintraege=new Map();   // Nachrichten-ID -> Eintrag
const nutzer=new Map();      // login -> {name,farbe,userId,badges,mod,ids:[]}
let folgen=true,neuZahl=0;

function darf(){const s=H.sitzung();return !!(s&&s.token&&s.modId&&s.bcId&&s.istMod!==false);}
function ausgeblendet(e){return e.gruende.some(g=>(g==="befehl"&&einst.befehle)||(g==="streamer"&&einst.streamer)||(g==="bot"&&einst.bots));}
const GRUND_TEXT={befehl:"Befehl",streamer:"Streamer",bot:"Bot"};

function nachrichtElement(e,klein){
  const m=e.m;
  const d=el("div","m");d.dataset.id=m.id;d.dataset.login=m.login;
  if(m.aktion)d.classList.add("aktion");
  if(m.mod)d.classList.add("geschuetzt");
  const kz=el("div","kz");
  kz.appendChild(el("span","zeit",uhr(m.ts)));
  kz.appendChild(badges(m));
  const n=el("button","name",m.name);n.type="button";n.style.color=C.lift(m.farbe);n.title="Nachrichten von "+m.name+" anzeigen";
  n.addEventListener("click",ev=>{ev.stopPropagation();nutzerkarte(m.login);});
  kz.appendChild(n);
  if(m.erste&&!klein){kz.appendChild(tagText(el("span","tag tag-erste"),"Erste Nachricht","Neu"));d.classList.add("erste");}
  kz.appendChild(el("span","tag tag-erw","@Erwähnung"));
  kz.appendChild(el("span","tag tag-filter",e.gruende.map(g=>GRUND_TEXT[g]).join(" · ")));
  kz.appendChild(el("span","tag tag-status",""));
  if(!klein){
    const akt=el("span","akt");
    [["del","Nachricht löschen"],["to","Timeout"],["ban","Bannen"]].forEach(([k,titel])=>{
      const b=el("button","ak "+k);b.type="button";b.title=titel;b.setAttribute("aria-label",titel+" ("+m.name+")");b.innerHTML=ICON[k];
      b.addEventListener("click",ev=>{ev.stopPropagation();modKnopf(k,e,b);});
      akt.appendChild(b);
    });
    kz.appendChild(akt);
  }
  d.appendChild(kz);
  d.appendChild(textTeile(m));
  return d;
}
function statusAnzeigen(e){
  [e.el].concat(e.klone||[]).forEach(d=>{
    if(!d||!d.isConnected&&d!==e.el)return;
    d.classList.remove("s-geloescht","s-timeout","s-gebannt");
    if(e.status){d.classList.add("weg","s-"+e.status);tagText(d.querySelector(".tag-status"),e.statusText,kurzStatus(e.statusText));const del=d.querySelector(".ak.del");if(del)del.disabled=true;}
  });
}
function filterAnwenden(e){
  const aus=ausgeblendet(e);
  e.el.classList.toggle("gefiltert",aus);
  e.el.classList.toggle("erw",!aus&&e.erw);
}
function zaehlen(){let n=0;eintraege.forEach(e=>{if(ausgeblendet(e))n++;});$("zAus").textContent=n;}
function sichtbar(e){return !ausgeblendet(e)||einst.zeigeGefiltert;}

/* ---------- Scrollen ---------- */
function amEnde(){return liste.scrollHeight-liste.scrollTop-liste.clientHeight<48;}
function nachUnten(){liste.scrollTop=liste.scrollHeight;folgen=true;neuZahl=0;$("neuBtn").hidden=true;}
let mausPause=false;
/* Wie bei Twitch: Solange die Maus über dem Chat ist (oder eine Auswahl offen ist), läuft er nicht weiter,
   damit die Knöpfe nicht unter dem Mauszeiger wegrutschen. */
function pausiert(){return mausPause||!$("popTimeout").hidden||!$("dlgBann").hidden;}
function weiter(){if(folgen&&!pausiert())nachUnten();}
liste.addEventListener("scroll",()=>{if(pausiert()&&!mausPause)return;folgen=amEnde();if(folgen&&!pausiert()){neuZahl=0;$("neuBtn").hidden=true;}});
["wheel","touchmove"].forEach(t=>liste.addEventListener(t,()=>popZu(),{passive:true}));
if(matchMedia("(hover:hover)").matches){
  liste.addEventListener("mouseenter",()=>{mausPause=true;});
  liste.addEventListener("mouseleave",()=>{mausPause=false;weiter();});
}
$("neuBtn").addEventListener("click",()=>{mausPause=false;nachUnten();});
function angehaengt(zaehlt){
  if(folgen&&!pausiert()){liste.scrollTop=liste.scrollHeight;}
  else if(zaehlt){neuZahl++;$("neuZahl").textContent="("+neuZahl+")";$("neuBtn").hidden=false;}
}
function aufraeumen(){
  while(eintraege.size>MAX){const [id,e]=eintraege.entries().next().value;e.el.remove();eintraege.delete(id);
    const u=nutzer.get(e.m.login);if(u)u.ids=u.ids.filter(x=>x!==id);}
  const sys=liste.querySelectorAll(".sys");if(sys.length>150)for(let i=0;i<sys.length-150;i++)sys[i].remove();
}

/* ---------- Eingang ---------- */
function neueNachricht(m){
  if(eintraege.has(m.id))return;
  const e={m,gruende:C.filtergruende(m),erw:C.istErwaehnung(m),status:null,statusText:"",klone:[]};
  e.el=nachrichtElement(e);
  eintraege.set(m.id,e);
  let u=nutzer.get(m.login);
  if(!u){u={ids:[]};nutzer.set(m.login,u);}
  Object.assign(u,{name:m.name,farbe:m.farbe,userId:m.userId||u.userId,badges:m.badges,mod:m.mod});u.ids.push(m.id);
  filterAnwenden(e);
  liste.appendChild(e.el);
  zaehlen();aufraeumen();
  angehaengt(sichtbar(e));
  if(offeneKarte===m.login)nutzerkarteFuellen();
}
function sysZeile(text,art){
  const d=el("div","sys"+(art?" "+art:""));d.appendChild(el("span","st",uhr(Date.now())));d.appendChild(document.createTextNode(text));
  liste.appendChild(d);angehaengt(true);
}
function setzeStatus(e,status,text){
  const rang={geloescht:1,timeout:2,gebannt:3};
  if(e.status&&rang[e.status]>rang[status])return;
  e.status=status;e.statusText=text;statusAnzeigen(e);
}
function loeschEreignis(le){
  if(le.art==="msg"){const e=eintraege.get(le.id);if(e)setzeStatus(e,"geloescht","Gelöscht");}
  else if(le.art==="user"){
    const u=nutzer.get(le.login);const name=(u&&u.name)||le.login;
    if(u)u.ids.forEach(id=>{const e=eintraege.get(id);if(e)setzeStatus(e,le.dauer?"timeout":"gebannt",le.dauer?"Timeout "+dauerText(le.dauer):"Gebannt");});
    sysZeile(le.dauer?name+": Timeout für "+dauerText(le.dauer):name+" wurde gebannt",le.dauer?"amber":"rot");
  }else if(le.art==="alles"){
    eintraege.forEach(e=>e.el.classList.add("geleert"));
    sysZeile("Der Chat wurde von einem Mod geleert","rot");
  }
  if(offeneKarte)nutzerkarteFuellen();
}
function hinweisEreignis(h){if(h.text||h.nachricht)sysZeile((h.text||"")+(h.nachricht?" – „"+h.nachricht+"“":""),"blau");}

/* ---------- Mod-Aktionen ---------- */
function nichtErlaubtGrund(){
  const s=H.sitzung();
  if(!s||!s.token)return "Melde dich zuerst mit Twitch an. Ohne Anmeldung ist der Mod-Chat nur zum Lesen.";
  if(s.istMod===false)return "Du bist als "+(s.modName||s.modLogin)+" angemeldet, aber in diesem Kanal kein Moderator.";
  return "Die Anmeldung wird noch geprüft. Bitte kurz warten.";
}
function fehlerAnzeigen(e){toast("Hat nicht geklappt",e&&e.message?e.message:"Unbekannter Fehler.","fehler");}
async function mitSperre(knopf,fn){
  if(knopf)knopf.disabled=true;
  try{return await fn();}catch(e){fehlerAnzeigen(e);return false;}
  finally{if(knopf&&!(knopf.classList.contains("del")&&knopf.closest(".weg")))knopf.disabled=false;}
}
function modKnopf(k,e,knopf){
  if(!darf()){toast("Nur lesen",nichtErlaubtGrund(),"info");return;}
  if(k==="del")loeschenAktion(e,knopf);
  else if(k==="to")popAuf(e,knopf);
  else bannDialog(e.m.login,e.m.text);
}
async function loeschenAktion(e,knopf){
  const ok=await mitSperre(knopf,async()=>{await H.nachrichtLoeschen(e.m.id);return true;});
  if(ok){setzeStatus(e,"geloescht","Gelöscht");toast("Gelöscht","Nachricht von "+e.m.name+" wurde entfernt.");}
}
async function timeoutAktion(login,dauer,knopf){
  const u=nutzer.get(login);if(!u||!u.userId){toast("Hat nicht geklappt","Für diesen Nutzer fehlt die Twitch-ID.","fehler");return;}
  const ok=await mitSperre(knopf,async()=>{await H.timeout(u.userId,dauer);return true;});
  if(ok){u.ids.forEach(id=>{const e=eintraege.get(id);if(e)setzeStatus(e,"timeout","Timeout "+dauerText(dauer));});toast("Timeout",u.name+" ist für "+dauerText(dauer)+" stummgeschaltet.");if(offeneKarte)nutzerkarteFuellen();}
}
async function bannAktion(login,grund,knopf){
  const u=nutzer.get(login);if(!u||!u.userId){toast("Hat nicht geklappt","Für diesen Nutzer fehlt die Twitch-ID.","fehler");return false;}
  const ok=await mitSperre(knopf,async()=>{await H.bannen(u.userId,grund);return true;});
  if(ok){u.ids.forEach(id=>{const e=eintraege.get(id);if(e)setzeStatus(e,"gebannt","Gebannt");});toast("Gebannt",u.name+" wurde dauerhaft gesperrt.");if(offeneKarte)nutzerkarteFuellen();}
  return ok;
}

/* Timeout-Auswahl */
let popLogin=null;
function popAuf(e,knopf){
  const p=$("popTimeout");popLogin=e.m.login;$("popWer").textContent=e.m.name;
  p.querySelectorAll("button").forEach(b=>b.classList.toggle("std",+b.dataset.v===einst.timeout));
  p.hidden=false;
  const r=knopf.getBoundingClientRect(),w=p.offsetWidth,h=p.offsetHeight;
  let top=r.bottom+6;if(top+h>innerHeight-8)top=r.top-h-6;
  p.style.top=Math.max(8,top)+"px";p.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+"px";
  const std=p.querySelector("button.std");if(std)std.focus();
}
function popZu(){if($("popTimeout").hidden)return;$("popTimeout").hidden=true;popLogin=null;weiter();}
$("popTimeout").addEventListener("click",ev=>{const b=ev.target.closest("button");if(!b||!popLogin)return;const l=popLogin;popZu();timeoutAktion(l,+b.dataset.v);});
document.addEventListener("click",ev=>{if(!ev.target.closest("#popTimeout")&&!ev.target.closest(".ak.to"))popZu();});

/* Bann-Dialog */
let bannLogin=null;
function bannDialog(login,zitat){
  const u=nutzer.get(login);bannLogin=login;
  $("bannWer").textContent=(u&&u.name)||login;$("bannZitat").textContent=zitat||"";$("bannGrund").value="";
  $("dlgBann").hidden=false;$("bannNein").focus();
}
function bannZu(){$("dlgBann").hidden=true;bannLogin=null;weiter();}
$("bannNein").addEventListener("click",bannZu);
$("dlgBann").addEventListener("click",ev=>{if(ev.target===$("dlgBann"))bannZu();});
$("bannJa").addEventListener("click",async()=>{if(!bannLogin)return;const ok=await bannAktion(bannLogin,$("bannGrund").value,$("bannJa"));if(ok)bannZu();});
$("bannGrund").addEventListener("keydown",ev=>{if(ev.key==="Enter")$("bannJa").click();});

/* ---------- Nutzerkarte ---------- */
let offeneKarte=null;
function nutzerkarte(login){offeneKarte=login;nutzerkarteFuellen();$("dlgNutzer").hidden=false;$("nZu").focus();}
function nutzerkarteFuellen(){
  const login=offeneKarte;const u=nutzer.get(login);if(!u)return;
  $("nTitel").textContent=u.name;$("nTitel").style.color=C.lift(u.farbe);
  const meta=$("nMeta");meta.textContent="";
  const b=badges({badges:u.badges});if(b.childNodes.length)meta.appendChild(b);
  const ids=u.ids.filter(id=>eintraege.has(id));
  meta.appendChild(el("span","",ids.length+(ids.length===1?" Nachricht":" Nachrichten")+" in dieser Sitzung"));
  const nl=$("nListe");nl.textContent="";
  if(!ids.length)nl.appendChild(el("div","leer","Noch keine Nachrichten"));
  ids.slice(-50).forEach(id=>{const e=eintraege.get(id);const d=nachrichtElement(e,true);
    if(e.gruende.length)d.appendChild(el("div","leise",""));
    if(ausgeblendet(e)){d.querySelector(".tag-filter").style.display="inline-block";}
    if(e.status){d.classList.add("weg","s-"+e.status);tagText(d.querySelector(".tag-status"),e.statusText,kurzStatus(e.statusText));}
    nl.appendChild(d);});
  nl.scrollTop=nl.scrollHeight;
  $("nAktionen").hidden=!!u.mod;
  $("nAktionen").querySelectorAll("button[data-v]").forEach(x=>x.classList.toggle("std",+x.dataset.v===einst.timeout));
  $("nLink").href="https://www.twitch.tv/popout/"+encodeURIComponent(cfg.kanal)+"/viewercard/"+encodeURIComponent(login);
}
function karteZu(){$("dlgNutzer").hidden=true;offeneKarte=null;}
$("nZu").addEventListener("click",karteZu);
$("dlgNutzer").addEventListener("click",ev=>{if(ev.target===$("dlgNutzer"))karteZu();});
$("nAktionen").addEventListener("click",ev=>{
  const b=ev.target.closest("button[data-v]");if(!b||!offeneKarte)return;
  if(!darf()){toast("Nur lesen",nichtErlaubtGrund(),"info");return;}
  if(b.dataset.v==="bann"){const u=nutzer.get(offeneKarte);const last=u.ids.filter(id=>eintraege.has(id)).pop();bannDialog(offeneKarte,last?eintraege.get(last).m.text:"");}
  else timeoutAktion(offeneKarte,+b.dataset.v,b);
});
document.addEventListener("keydown",ev=>{if(ev.key!=="Escape")return;if(!$("dlgBann").hidden)bannZu();else if(!$("popTimeout").hidden)popZu();else if(!$("dlgNutzer").hidden)karteZu();});

/* ---------- Einstellungen / Filter-Oberfläche ---------- */
function oberflaecheEinst(){
  $("fBefehle").checked=einst.befehle;$("fStreamer").checked=einst.streamer;$("fBots").checked=einst.bots;
  $("swZeige").checked=einst.zeigeGefiltert;$("fZeit").checked=einst.zeit;
  body.classList.toggle("zeige-gefiltert",einst.zeigeGefiltert);
  body.classList.toggle("ohne-zeit",!einst.zeit);
  body.classList.remove("gr-s","gr-m","gr-l");body.classList.add("gr-"+einst.groesse);
  $("segTimeout").querySelectorAll("button").forEach(b=>b.classList.toggle("an",+b.dataset.v===einst.timeout));
  $("segGroesse").querySelectorAll("button").forEach(b=>b.classList.toggle("an",b.dataset.v===einst.groesse));
}
function alleNeuFiltern(){const war=folgen;eintraege.forEach(filterAnwenden);zaehlen();if(war)nachUnten();}
[["fBefehle","befehle"],["fStreamer","streamer"],["fBots","bots"]].forEach(([id,k])=>$(id).addEventListener("change",ev=>{einst[k]=ev.target.checked;speichern();alleNeuFiltern();}));
$("swZeige").addEventListener("change",ev=>{einst.zeigeGefiltert=ev.target.checked;speichern();oberflaecheEinst();if(folgen)nachUnten();});
$("chipAus").addEventListener("click",()=>{$("swZeige").checked=!$("swZeige").checked;$("swZeige").dispatchEvent(new Event("change"));});
$("fZeit").addEventListener("change",ev=>{einst.zeit=ev.target.checked;speichern();oberflaecheEinst();});
$("segTimeout").addEventListener("click",ev=>{const b=ev.target.closest("button");if(!b)return;einst.timeout=+b.dataset.v;speichern();oberflaecheEinst();});
$("segGroesse").addEventListener("click",ev=>{const b=ev.target.closest("button");if(!b)return;einst.groesse=b.dataset.v;speichern();oberflaecheEinst();if(folgen)nachUnten();});
$("btnFilter").addEventListener("click",()=>{const p=$("filterpanel");p.hidden=!p.hidden;$("btnFilter").setAttribute("aria-expanded",String(!p.hidden));});

/* ---------- Konto ---------- */
function kontoAnzeigen(){
  const s=H.sitzung();const an=!!(s&&s.token);
  $("btnLogin").hidden=an;$("angemeldet").hidden=!an;
  body.classList.toggle("darf",darf());
  const punkt=$("modPunkt");punkt.className="";
  if(an){$("modName").textContent=s.modName||s.modLogin||"angemeldet";if(s.istMod===false)punkt.className="nein";else if(s.istMod!==true)punkt.className="unklar";
    punkt.title=s.istMod===true?"Moderator in diesem Kanal":s.istMod===false?"Kein Moderator in diesem Kanal":"Mod-Status nicht geprüft";}
  const h=$("hinweis");h.textContent="";h.className="hinweis";
  const zeilen=[];
  if(cfg.demo)zeilen.push(["demo","DEMO-MODUS: ","Alle Nachrichten sind simuliert, nichts davon ist echt."]);
  if(!an&&H.clientIdFehlt())zeilen.push(["","Einrichtung fehlt: ","In config.js ist noch keine Twitch-Client-ID eingetragen. Lesen geht, Anmelden erst danach."]);
  else if(!an)zeilen.push(["","Nur lesen: ","Melde dich mit Twitch an, um Nachrichten zu löschen, Timeouts zu geben oder zu bannen."]);
  else if(s.istMod===false)zeilen.push(["","Kein Mod: ","Du bist als "+(s.modName||s.modLogin)+" angemeldet, aber in "+cfg.kanal+" kein Moderator. Die Mod-Knöpfe sind gesperrt."]);
  zeilen.forEach(([art,fett,text],i)=>{if(i)h.appendChild(el("br"));if(art)h.classList.add(art);h.appendChild(el("b","",fett));h.appendChild(document.createTextNode(text));});
}
$("btnLogin").addEventListener("click",()=>{try{H.anmelden();}catch(e){toast("Anmelden nicht möglich",e.message,"fehler");}});
$("btnLogout").addEventListener("click",async()=>{await H.abmelden();kontoAnzeigen();toast("Abgemeldet","Der Mod-Chat ist jetzt nur zum Lesen.","info");});
H.beiAbgelaufen(()=>{kontoAnzeigen();toast("Anmeldung abgelaufen","Bitte melde dich neu mit Twitch an.","fehler");});

async function kontoStarten(){
  const rk=H.rueckkehrAuswerten();
  if(rk&&rk.fehler)toast("Anmeldung fehlgeschlagen",rk.fehler,"fehler");
  const neu=rk&&rk.token?rk:null;
  if(neu&&H.SCOPES.slice(0,2).some(sc=>neu.scopes.length&&!neu.scopes.includes(sc)))toast("Rechte fehlen","Twitch hat nicht alle nötigen Rechte erteilt. Bitte ab- und neu anmelden.","fehler");
  kontoAnzeigen();
  if(!neu&&!H.sitzung())return;
  try{const s=await H.einrichten(cfg.kanal,neu);if(neu&&s)toast("Angemeldet","Hallo "+s.modName+"! "+(s.istMod===false?"Du bist hier aber kein Moderator.":"Die Mod-Knöpfe sind jetzt aktiv."),s.istMod===false?"fehler":undefined);}
  catch(e){if(e.status!==401)toast("Anmeldung nicht vollständig",e.message,"fehler");}
  kontoAnzeigen();
}

/* ---------- Start ---------- */
$("kanalName").textContent=cfg.kanal;$("fStreamerName").textContent="("+cfg.kanal+")";
document.title="Mod-Chat · "+cfg.kanal;
function verbStatus(s){
  const p=$("verbPunkt"),t=$("verbText");
  const map={verbinde:["warte","verbinde …"],verbunden:["an","Chat live"],getrennt:["aus","getrennt – neuer Versuch …"],demo:["demo","Demo-Modus"]};
  const [k,txt]=map[s]||["",s];p.className="punkt "+k;t.textContent=txt;
  if(s==="getrennt")sysZeile("Verbindung zum Chat unterbrochen – verbinde neu …","amber");
}
oberflaecheEinst();
kontoStarten();
const h={msg:neueNachricht,status:verbStatus,loesch:loeschEreignis,hinweis:hinweisEreignis};
if(cfg.demo)C.demo(h);else C.verbinden(h);

/* Für Tests: rohe IRC-Zeilen einspeisen */
window.GCGModChat={irc:l=>C.ircZeile(l,h),einst,eintraege,nutzer};
})();
