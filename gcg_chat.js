/* Mod-Chat – Chat-Kern
   - Anonymer Twitch-IRC (wss://irc-ws.chat.twitch.tv:443, justinfan-Login, nur lesen, kein Login nötig)
   - Filter: "!"-Befehle, Nachrichten des Streamers, Bots
   - Mod-Ereignisse: CLEARMSG (gelöscht), CLEARCHAT (Timeout/Bann/Chat geleert), USERNOTICE (Subs, Raids)
   - Demo-Modus (?demo=1): simulierte IRC-Zeilen, alle Namen erfunden
   Abgeleitet aus dem Chat-Fokus-Dock (gcg_chat.js), eigenständig weiterentwickelt. */
(function(){
"use strict";
const P = new URLSearchParams(location.search);
const KONF = (typeof GCG_MODCHAT!=="undefined"&&GCG_MODCHAT)||{};
const STANDARD_BOTS = ["streamerbot","streamer_bot","nightbot","streamelements","moobot","fossabot","wizebot","sery_bot","soundalerts","streamlabs","pokemoncommunitygame","commanderroot","streamlootsbot","botrixoficial","kofistreambot","blerp","tangiabot","own3d","frostytoolsdotcom","lolrankbot","creatisbot"];
const kanal = (P.get("kanal")||KONF.kanal||"green_cap_guy").toLowerCase().replace(/^#/,"").replace(/[^a-z0-9_]/g,"");
const cfg = {
  kanal,
  demo: P.get("demo")==="1",
  tempo: parseFloat(P.get("demotempo")||"1")||1,
  bots: STANDARD_BOTS.concat((KONF.zusatzBots||[]).map(s=>String(s).toLowerCase()), (P.get("bots")||"").toLowerCase().split(",")).map(s=>s.trim()).filter(Boolean),
  ich: [kanal],
  erwaehnung: kanal
};

const PALETTE=["#FF4B4B","#4D7CFF","#2EE88A","#E0463C","#FF7F50","#9ACD32","#FF6A2B","#3BBF7F","#E3B02A","#D2802E","#5FB3B3","#35A0FF","#FF69B4","#A25CFF","#00FF9C"];
function hash(s){let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h;}
function hex2hsl(hex){const n=parseInt(hex.slice(1),16);let r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b);let h=0,s=0,l=(mx+mn)/2;if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60;}return [h,s,l];}
/* Dunkle Twitch-Farben werden aufgehellt, damit Namen auf dunklem Grund lesbar bleiben */
function lift(hex,minL){minL=minL||0.62;const [h,s,l]=hex2hsl(hex);return "hsl("+Math.round(h)+","+Math.round(Math.max(s,.55)*100)+"%,"+Math.round(Math.max(l,minL)*100)+"%)";}
function farbeFuer(name,tag){return /^#[0-9a-fA-F]{6}$/.test(tag||"")?tag:PALETTE[hash(name)%PALETTE.length];}

function entTag(v){return (v||"").replace(/\\s/g," ").replace(/\\:/g,";").replace(/\\\\/g,"\\");}
function parseIRC(line){
  let tags={},rest=line;
  if(rest[0]==="@"){const i=rest.indexOf(" ");rest.slice(1,i).split(";").forEach(kv=>{const j=kv.indexOf("=");if(j<0){tags[kv]="";return;}tags[kv.slice(0,j)]=entTag(kv.slice(j+1));});rest=rest.slice(i+1);}
  let prefix="";if(rest[0]===":"){const i=rest.indexOf(" ");prefix=rest.slice(1,i);rest=rest.slice(i+1);}
  const ti=rest.indexOf(" :");let trailing=null;if(ti>=0){trailing=rest.slice(ti+2);rest=rest.slice(0,ti);}
  const parts=rest.split(" ");return {tags,prefix,cmd:parts[0],params:parts.slice(1),text:trailing};
}
function badgeListe(s){return (s||"").split(",").filter(Boolean).map(b=>{const [set,v]=b.split("/");return {set,v:v||"1"};});}
function zuNachricht(p){
  let text=p.text||"",aktion=false;
  const m=text.match(/^\u0001ACTION (.*)\u0001$/);if(m){text=m[1];aktion=true;}
  const login=(p.prefix.split("!")[0]||"").toLowerCase();
  const name=p.tags["display-name"]||login;
  const teile=[];const em=[];
  if(p.tags.emotes){p.tags.emotes.split("/").forEach(e=>{const [id,pos]=e.split(":");(pos||"").split(",").forEach(r=>{const [a,b]=r.split("-").map(Number);if(!isNaN(a)&&!isNaN(b))em.push({id,a,b});});});}
  em.sort((x,y)=>x.a-y.a);
  const zeichen=Array.from(text);let pos=0;
  em.forEach(e=>{if(e.a<pos)return;if(e.a>pos)teile.push({t:"text",v:zeichen.slice(pos,e.a).join("")});teile.push({t:"emote",v:e.id,n:zeichen.slice(e.a,e.b+1).join("")});pos=e.b+1;});
  if(pos<zeichen.length)teile.push({t:"text",v:zeichen.slice(pos).join("")});
  const badges=badgeListe(p.tags.badges);
  const streamer=badges.some(b=>b.set==="broadcaster")||login===cfg.kanal;
  const mod=p.tags.mod==="1"||badges.some(b=>b.set==="moderator")||streamer;
  return {id:p.tags.id||(login+":"+Date.now()+":"+Math.random()),login,name,userId:p.tags["user-id"]||"",
          farbe:farbeFuer(login,p.tags.color),text,teile,aktion,mod,streamer,badges,
          erste:p.tags["first-msg"]==="1",ts:parseInt(p.tags["tmi-sent-ts"],10)||Date.now()};
}
/* Alle Gründe, warum eine Nachricht ausgeblendet werden kann: "befehl" | "streamer" | "bot" */
function filtergruende(m){
  const g=[];
  if(m.text.trim().startsWith("!"))g.push("befehl");
  if(cfg.ich.includes(m.login))g.push("streamer");
  if(cfg.bots.includes(m.login))g.push("bot");
  return g;
}
function istErwaehnung(m){return new RegExp("@"+cfg.erwaehnung+"\\b","i").test(m.text);}

/* Mod-Ereignisse aus IRC:
   {art:"msg",id,login} | {art:"user",login,userId,dauer(Sek. oder null = Bann)} | {art:"alles"} | null */
function loeschEreignis(p){
  if(p.cmd==="CLEARMSG"){
    const id=p.tags["target-msg-id"];if(!id)return null;
    return {art:"msg",id,login:(p.tags.login||"").toLowerCase()};
  }
  if(p.cmd==="CLEARCHAT"){
    const u=(p.text||"").trim().toLowerCase();
    if(!u)return {art:"alles"};
    const d=parseInt(p.tags["ban-duration"],10);
    return {art:"user",login:u,userId:p.tags["target-user-id"]||"",dauer:isNaN(d)?null:d};
  }
  return null;
}
/* Eine rohe IRC-Zeile verarbeiten (echte Verbindung und Demo laufen durch dieselbe Leitung) */
function ircZeile(l,h){
  const p=parseIRC(l);
  if(p.cmd==="JOIN"&&h.status)h.status("verbunden");
  if(p.cmd==="PRIVMSG"&&h.msg)h.msg(zuNachricht(p));
  if(p.cmd==="USERNOTICE"&&h.hinweis)h.hinweis({text:p.tags["system-msg"]||"",nachricht:p.text||"",art:p.tags["msg-id"]||"",ts:parseInt(p.tags["tmi-sent-ts"],10)||Date.now()});
  const le=loeschEreignis(p);if(le&&h.loesch)h.loesch(le);
  return p;
}

/* ---------- Echte Verbindung (anonym, nur lesen) ---------- */
function verbinden(h){
  let ws,versuch=0,stop=false;
  function go(){
    h.status&&h.status("verbinde");
    ws=new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    ws.onopen=()=>{versuch=0;ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");ws.send("PASS SCHMOOP");ws.send("NICK justinfan"+(10000+Math.floor(Math.random()*89999)));ws.send("JOIN #"+cfg.kanal);};
    ws.onmessage=ev=>{String(ev.data).split("\r\n").filter(Boolean).forEach(l=>{
      if(l.startsWith("PING")){ws.send("PONG :tmi.twitch.tv");return;}
      ircZeile(l,h);
    });};
    ws.onclose=()=>{if(stop)return;h.status&&h.status("getrennt");setTimeout(go,Math.min(30000,1000*Math.pow(2,versuch++)));};
    ws.onerror=()=>{try{ws.close()}catch(e){}};
  }
  go();return ()=>{stop=true;try{ws.close()}catch(e){}};
}

/* ---------- Demo (alle Namen und Texte erfunden) ----------
   a = Sekunde im Ablauf. Typen: m = Nachricht, del = CLEARMSG (Text beginnt mit), to = Timeout, ban = Bann, n = Hinweis (Raid/Sub) */
const DEMO=[
 {a:0.2,u:"Hegau_Hannes",c:"#35A0FF",t:"Moin Alex, schöner Stream heute 👋",b:"subscriber/6"},
 {a:0.8,u:"PixelPaula",c:"#FF69B4",t:"!befehle"},
 {a:1.4,u:"Nordlicht_Tom",c:"#2EE88A",t:"Baust du die Basis vor dem Blutmond noch um? Kappa"},
 {a:2.0,u:"StreamerBot",c:"#9ACD32",t:"Willkommen im Chat! Mit !discord kommst du auf den Server."},
 {a:2.6,u:"green_cap_guy",c:"#39FF14",t:"Erstmal die Wand fertig machen, dann seh ich weiter",b:"broadcaster/1"},
 {a:3.2,u:"KaffeeKlaus92",c:"#FF7F50",b:"vip/1",t:"Gibt es dieses Jahr wieder einen Advents-Stream?"},
 {a:3.8,u:"Nightbot",c:"#5FB3B3",t:"Folgt dem Kanal und schaut bei Skriptfrei vorbei!"},
 {a:4.4,u:"Lea_im_Wunderland",c:"#A25CFF",t:"@green_cap_guy die Musik ist gerade zu laut im Vergleich zu deiner Stimme",b:"moderator/1,subscriber/12"},
 {a:5.0,u:"Gratis_Follower_24",c:"#FF4B4B",t:"Billige Follower und Viewer gibts auf meiner Seite, schreib mich an!!!",erste:1},
 {a:5.6,u:"MaxPower_87",c:"#0000FF",t:"!lurk"},
 {a:6.2,u:"Tengener_Tobi",c:"#D2802E",t:"Wo findet man am schnellsten Beton und Holz?",b:"subscriber/3"},
 {a:6.8,typ:"del",beginnt:"Billige Follower"},
 {a:7.4,u:"StreamElements",c:"#FF4500",t:"Tengener_Tobi hat 500 Punkte gewonnen!"},
 {a:8.0,u:"Laut_und_Lustig",c:"#E3B02A",t:"HAHAHAHAHA SPAM SPAM SPAM SPAM SPAM"},
 {a:8.4,u:"Laut_und_Lustig",c:"#E3B02A",t:"SPAM SPAM SPAM SPAM SPAM SPAM SPAM"},
 {a:9.0,typ:"to",login:"laut_und_lustig",dauer:600},
 {a:9.6,u:"BitteLaecheln",c:"#4D7CFF",t:"Ich bin neu hier: Welches Mikro nutzt du eigentlich?",erste:1},
 {a:10.2,u:"PixelPaula",c:"#FF69B4",t:"@green_cap_guy wann kommt die nächste Folge Skriptfrei?"},
 {a:10.8,typ:"n",art:"raid",t:"12 Zuschauer kommen per Raid von Hegau_Gaming"},
 {a:11.4,u:"Troll_Toni",c:"#00FF9C",t:"Der Stream ist sowieso langweilig, alle wegklicken"},
 {a:12.0,typ:"ban",login:"troll_toni"},
 {a:12.6,u:"Hegau_Hannes",c:"#35A0FF",t:"Da vorne links steht noch eine Kiste, nur so als Tipp",b:"subscriber/6"},
 {a:13.2,u:"Moobot",c:"#9ACD32",t:"Bitte keine Spoiler im Chat!"},
 {a:13.8,u:"Nordlicht_Tom",c:"#2EE88A",t:"Danke für die Antwort vorhin, das hat echt geholfen"},
];
function esc(v){return String(v).replace(/\\/g,"\\\\").replace(/;/g,"\\:").replace(/ /g,"\\s");}
function uid(login){return String(100000000+hash(login)%800000000);}
function demo(h){
  let n=0,runde=0,laeuft=true;const tim=[];const gesendet=[];
  const raum="#"+cfg.kanal;
  function lauf(){
    const r=runde++;
    DEMO.forEach(e=>tim.push(setTimeout(()=>{if(!laeuft)return;
      const ts=Date.now();
      if(!e.typ){
        const login=e.u.toLowerCase(),id="demo-"+(n++);
        let emotes="";const k=e.t.indexOf("Kappa");if(k>=0)emotes="25:"+k+"-"+(k+4);
        const mod=/moderator|broadcaster/.test(e.b||"")?1:0;
        const tags="@badges="+(e.b||"")+";color="+e.c+";display-name="+e.u+";emotes="+emotes+";first-msg="+(e.erste&&r===0?1:0)+";id="+id+";mod="+mod+";room-id="+uid(cfg.kanal)+";tmi-sent-ts="+ts+";user-id="+uid(login);
        gesendet.push({id,text:e.t});
        ircZeile(tags+" :"+login+"!"+login+"@"+login+".tmi.twitch.tv PRIVMSG "+raum+" :"+e.t,h);
      }else if(e.typ==="del"){
        const m=gesendet.filter(x=>x.text.indexOf(e.beginnt)===0).pop();
        if(m)ircZeile("@login=x;room-id=1;target-msg-id="+m.id+";tmi-sent-ts="+ts+" :tmi.twitch.tv CLEARMSG "+raum+" :"+m.text,h);
      }else if(e.typ==="to"||e.typ==="ban"){
        ircZeile("@"+(e.typ==="to"?"ban-duration="+e.dauer+";":"")+"room-id=1;target-user-id="+uid(e.login)+";tmi-sent-ts="+ts+" :tmi.twitch.tv CLEARCHAT "+raum+" :"+e.login,h);
      }else if(e.typ==="n"){
        ircZeile("@msg-id="+e.art+";system-msg="+esc(e.t)+";tmi-sent-ts="+ts+" :tmi.twitch.tv USERNOTICE "+raum,h);
      }
    },e.a*1000/cfg.tempo)));
    tim.push(setTimeout(()=>{if(laeuft)lauf();},(DEMO[DEMO.length-1].a+6)*1000/cfg.tempo));
  }
  h.status&&h.status("demo");
  lauf();
  return ()=>{laeuft=false;tim.forEach(clearTimeout);};
}

window.GCGChat={cfg,P,parseIRC,zuNachricht,filtergruende,istErwaehnung,verbinden,demo,lift,farbeFuer,loeschEreignis,ircZeile};
})();
