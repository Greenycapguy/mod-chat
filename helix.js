/* Mod-Chat – Twitch-Anmeldung (OAuth Implicit Grant) und Mod-Aktionen über die Helix-API.
   Der Zugangsschlüssel (Token) des Mods liegt NUR im localStorage seines eigenen Browsers
   und wird nur an id.twitch.tv und api.twitch.tv geschickt. */
(function(){
"use strict";
const KONF=(typeof GCG_MODCHAT!=="undefined"&&GCG_MODCHAT)||{};
const SCOPES=["moderator:manage:chat_messages","moderator:manage:banned_users","user:read:moderated_channels"];
const KEY="gcg_modchat_sitzung", STATE_KEY="gcg_modchat_state";
const API="https://api.twitch.tv/helix/";
let beiAbgelaufen=null;

function clientId(){return String(KONF.clientId||"").trim();}
function clientIdFehlt(){const c=clientId();return !c||/HIER_CLIENT_ID/i.test(c);}
function redirectUri(){return KONF.redirectUri||(location.origin+location.pathname);}

function sitzung(){try{return JSON.parse(localStorage.getItem(KEY)||"null");}catch(e){return null;}}
function speichern(s){localStorage.setItem(KEY,JSON.stringify(s));}
function loeschen(){localStorage.removeItem(KEY);}

class HelixFehler extends Error{constructor(status,roh,meldung){super(meldung);this.status=status;this.roh=roh;}}

function uebersetze(status,roh,aktion){
  const r=(roh||"").toLowerCase();
  if(status===401)return "Deine Twitch-Anmeldung ist abgelaufen oder wurde widerrufen. Bitte melde dich neu an.";
  if(status===403)return "Keine Berechtigung: Du bist in diesem Kanal kein Moderator, oder die Seite hat beim Anmelden nicht alle Rechte bekommen. Abmelden und neu anmelden hilft im zweiten Fall.";
  if(status===404&&aktion==="loeschen")return "Die Nachricht gibt es nicht mehr (schon gelöscht oder zu alt).";
  if(status===409)return "Twitch bearbeitet für diesen Nutzer gerade schon eine Aktion. Kurz warten und nochmal versuchen.";
  if(status===429)return "Zu viele Aktionen in kurzer Zeit. Bitte ein paar Sekunden warten.";
  if(status===400){
    if(/already banned/.test(r))return "Dieser Nutzer ist bereits gebannt.";
    if(/may not be banned|cannot be banned|can't be banned|is a moderator|broadcaster/.test(r))return "Diesen Nutzer kann man nicht sperren (Streamer, Mod oder Twitch-Mitarbeiter).";
    if(aktion==="loeschen")return "Diese Nachricht kann nicht gelöscht werden (älter als 6 Stunden oder vom Streamer bzw. einem Mod).";
    return "Twitch hat die Aktion abgelehnt"+(roh?": "+roh:".");
  }
  if(status>=500)return "Twitch hat gerade ein Problem (Fehler "+status+"). Bitte gleich nochmal versuchen.";
  return "Unerwarteter Fehler von Twitch ("+status+(roh?": "+roh:"")+").";
}

async function api(methode,pfad,opt){
  opt=opt||{};
  const s=sitzung();
  if(!s||!s.token)throw new HelixFehler(0,"","Du bist nicht angemeldet. Bitte zuerst mit Twitch anmelden.");
  const url=new URL(API+pfad);
  Object.entries(opt.query||{}).forEach(([k,v])=>{if(v!==undefined&&v!==null)url.searchParams.set(k,v);});
  const headers={"Client-Id":clientId(),"Authorization":"Bearer "+s.token};
  if(opt.body)headers["Content-Type"]="application/json";
  let r;
  try{r=await fetch(url.toString(),{method:methode,headers,body:opt.body?JSON.stringify(opt.body):undefined});}
  catch(e){throw new HelixFehler(0,"","Keine Verbindung zu Twitch. Bitte Internet prüfen und nochmal versuchen.");}
  if(r.status===204)return null;
  let j=null;try{j=await r.json();}catch(e){}
  if(!r.ok){
    const roh=(j&&j.message)||"";
    if(r.status===401){loeschen();if(beiAbgelaufen)beiAbgelaufen();}
    throw new HelixFehler(r.status,roh,uebersetze(r.status,roh,opt.aktion));
  }
  return j;
}

/* ---------- Anmelden / Abmelden ---------- */
function zufall(){const a=new Uint8Array(16);crypto.getRandomValues(a);return Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");}
function anmeldeUrl(state){
  const q=new URLSearchParams({response_type:"token",client_id:clientId(),redirect_uri:redirectUri(),scope:SCOPES.join(" "),state});
  return "https://id.twitch.tv/oauth2/authorize?"+q.toString();
}
function anmelden(){
  if(clientIdFehlt())throw new HelixFehler(0,"","Die Seite ist noch nicht fertig eingerichtet: In config.js fehlt die Client-ID der Twitch-App.");
  const state=zufall();sessionStorage.setItem(STATE_KEY,state);
  location.assign(anmeldeUrl(state));
}
/* Nach der Rückkehr von Twitch: Token aus der Adresse lesen und die Adresse sofort säubern.
   Rückgabe: null (kein Login-Rücksprung) | {token,scopes} | {fehler} */
function rueckkehrAuswerten(){
  const h=location.hash.replace(/^#/,"");const q=new URLSearchParams(location.search);
  const hp=new URLSearchParams(h);
  const fehler=hp.get("error")||q.get("error");
  if(!hp.get("access_token")&&!fehler)return null;
  history.replaceState(null,"",location.pathname+location.search.replace(/([?&])(error|error_description|state)=[^&]*/g,"").replace(/^&/,"?"));
  const erwartet=sessionStorage.getItem(STATE_KEY);sessionStorage.removeItem(STATE_KEY);
  if(fehler)return {fehler:fehler==="access_denied"?"Anmeldung abgebrochen: Du hast der Seite den Zugriff nicht erlaubt.":"Twitch hat die Anmeldung abgelehnt ("+(hp.get("error_description")||q.get("error_description")||fehler)+")."};
  if(!erwartet||hp.get("state")!==erwartet)return {fehler:"Anmeldung abgebrochen: Die Sicherheitsprüfung ist fehlgeschlagen. Bitte nochmal auf „Mit Twitch anmelden“ tippen."};
  return {token:hp.get("access_token"),scopes:(hp.get("scope")||"").split(" ").filter(Boolean)};
}

/* Sitzung einrichten bzw. prüfen: eigenes Konto, Kanal-ID, Mod-Status */
async function einrichten(kanal,neu){
  if(neu)speichern({token:neu.token,scopes:neu.scopes});
  const s=sitzung();if(!s)return null;
  const ich=await api("GET","users");
  const u=ich&&ich.data&&ich.data[0];if(!u)throw new HelixFehler(0,"","Twitch hat dein Konto nicht zurückgegeben. Bitte neu anmelden.");
  s.modId=u.id;s.modLogin=u.login;s.modName=u.display_name||u.login;
  if(s.kanal!==kanal||!s.bcId){
    const k=await api("GET","users",{query:{login:kanal}});
    const b=k&&k.data&&k.data[0];if(!b)throw new HelixFehler(0,"","Den Kanal „"+kanal+"“ gibt es auf Twitch nicht.");
    s.kanal=kanal;s.bcId=b.id;
  }
  s.istMod=null;
  if(s.modId===s.bcId)s.istMod=true;
  else{
    try{
      let after=null;s.istMod=false;
      for(let i=0;i<20;i++){
        const r=await api("GET","moderation/channels",{query:{user_id:s.modId,first:100,after}});
        if((r.data||[]).some(c=>c.broadcaster_id===s.bcId)){s.istMod=true;break;}
        after=r.pagination&&r.pagination.cursor;if(!after)break;
      }
    }catch(e){if(e.status===401)throw e;s.istMod=null;}
  }
  speichern(s);return s;
}

async function abmelden(){
  const s=sitzung();loeschen();
  if(s&&s.token&&!clientIdFehlt()){
    try{await fetch("https://id.twitch.tv/oauth2/revoke",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId(),token:s.token}).toString()});}catch(e){}
  }
}

/* ---------- Mod-Aktionen ---------- */
function ids(){const s=sitzung();if(!s||!s.bcId||!s.modId)throw new HelixFehler(0,"","Du bist nicht angemeldet. Bitte zuerst mit Twitch anmelden.");return {broadcaster_id:s.bcId,moderator_id:s.modId};}
function nachrichtLoeschen(messageId){
  return api("DELETE","moderation/chat",{aktion:"loeschen",query:Object.assign(ids(),{message_id:messageId})});
}
function sperren(userId,dauer,grund){
  const data={user_id:String(userId),reason:(grund||"").trim()||(dauer?"Timeout über Mod-Chat":"Bann über Mod-Chat")};
  if(dauer)data.duration=dauer;
  return api("POST","moderation/bans",{aktion:dauer?"timeout":"bann",query:ids(),body:{data}});
}

window.GCGHelix={SCOPES,clientIdFehlt,anmelden,anmeldeUrl,rueckkehrAuswerten,einrichten,abmelden,sitzung,nachrichtLoeschen,
  timeout:(userId,dauer,grund)=>sperren(userId,dauer,grund),bannen:(userId,grund)=>sperren(userId,null,grund),
  beiAbgelaufen:f=>{beiAbgelaufen=f;},HelixFehler};
})();
