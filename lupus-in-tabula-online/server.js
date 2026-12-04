
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = new Map();
const MAX_PLAYERS = 20;

const defaultRoles = [
  { id: "wolf", name: "Lupo", team: "wolves", count: 2, ability: "kill", description: "Di notte scegliete una vittima." },
  { id: "villager", name: "Contadino", team: "village", count: 3, ability: "none", description: "Trova i lupi e vota durante il giorno." },
  { id: "seer", name: "Veggente", team: "village", count: 1, ability: "inspect", description: "Ogni notte controlla un giocatore." },
  { id: "healer", name: "Guaritore", team: "village", count: 1, ability: "protect", description: "Ogni notte protegge un giocatore." }
];

const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const clean = (s, n=24) => String(s || "").trim().replace(/[<>]/g, "").slice(0, n);
const publicPlayer = p => ({ id:p.id, name:p.name, avatar:p.avatar, alive:p.alive, ready:p.ready });
const roomPlayers = r => [...r.players.values()].map(publicPlayer);
const emitRoom = r => {
  for (const p of r.players.values()) {
    const own = r.players.get(p.id);
    const wolves = own.role?.team === "wolves"
      ? [...r.players.values()].filter(x => x.role?.team === "wolves").map(x => ({id:x.id,name:x.name,alive:x.alive}))
      : [];
    io.to(p.id).emit("game:update", {
      code:r.code, hostId:r.hostId, phase:r.phase, day:r.day, players:roomPlayers(r),
      roles:r.roles.map(x=>({id:x.id,name:x.name,team:x.team,count:x.count,ability:x.ability,description:x.description})),
      myRole: own.role ? {...own.role} : null, wolves,
      voted: own.voted || false, nightDone: own.nightDone || false,
      messages:r.messages.filter(m => m.channel === "day" || (m.channel === "wolves" && own.role?.team === "wolves")),
      notice:r.notice, winner:r.winner, votes:r.phase === "day" ? r.players.size : undefined
    });
  }
};
const addMessage = (r, channel, player, text) => {
  r.messages.push({channel, playerId:player.id, playerName:player.name, text:clean(text,500), time:Date.now()});
  if (r.messages.length > 250) r.messages.shift();
};
function resetNight(r) {
  r.nightActions = new Map();
  for (const p of r.players.values()) p.nightDone = false;
}
function requiredNightActors(r) {
  return [...r.players.values()].filter(p => p.alive && p.role && p.role.ability !== "none");
}
function checkWin(r) {
  const alive = [...r.players.values()].filter(p=>p.alive);
  const wolves = alive.filter(p=>p.role?.team==="wolves").length;
  const villagers = alive.length - wolves;
  if (wolves === 0) r.winner = "village";
  else if (wolves >= villagers) r.winner = "wolves";
  if (r.winner) {
    r.phase = "ended";
    r.notice = r.winner === "village" ? "Il villaggio ha vinto!" : "I lupi hanno conquistato il villaggio!";
    return true;
  }
  return false;
}
function finishNight(r) {
  const aliveWolves = [...r.players.values()].filter(p=>p.alive && p.role?.ability==="kill");
  const kills = aliveWolves.map(p=>r.nightActions.get(p.id)?.target).filter(Boolean);
  let victimId = null;
  if (kills.length) {
    const tally = {};
    kills.forEach(id=>tally[id]=(tally[id]||0)+1);
    victimId = Object.entries(tally).sort((a,b)=>b[1]-a[1])[0][0];
  }
  const protectors = [...r.players.values()].filter(p=>p.alive && p.role?.ability==="protect");
  const protectedIds = protectors.map(p=>r.nightActions.get(p.id)?.target).filter(Boolean);
  if (victimId && !protectedIds.includes(victimId)) {
    const victim = r.players.get(victimId);
    if (victim) { victim.alive = false; addMessage(r,"day", {id:"system",name:"Narratore"}, `${victim.name} è stato eliminato durante la notte.`); }
  } else if (victimId) {
    addMessage(r,"day", {id:"system",name:"Narratore"}, "Qualcuno è stato attaccato, ma è sopravvissuto.");
  } else {
    addMessage(r,"day", {id:"system",name:"Narratore"}, "La notte è trascorsa senza vittime.");
  }
  for (const p of r.players.values()) {
    const action = r.nightActions.get(p.id);
    if (p.alive && p.role?.ability==="inspect" && action?.target) {
      const target = r.players.get(action.target);
      if (target) io.to(p.id).emit("game:private", {text:`La tua indagine: ${target.name} ${target.role?.team==="wolves" ? "è un lupo." : "non è un lupo."}`});
    }
  }
  if (!checkWin(r)) {
    r.phase = "day"; r.day += 1; r.notice = `È giorno ${r.day}. Discutete e votate.`;
    for (const p of r.players.values()) { p.voted = false; p.vote = null; }
  }
  emitRoom(r);
}
function maybeFinishNight(r) {
  const required = requiredNightActors(r);
  if (required.every(p => r.nightActions.has(p.id))) finishNight(r);
  else emitRoom(r);
}
function maybeFinishVote(r) {
  const alive = [...r.players.values()].filter(p=>p.alive);
  if (!alive.every(p=>p.vote)) return;
  const tally = {};
  alive.forEach(p=>tally[p.vote]=(tally[p.vote]||0)+1);
  const max = Math.max(...Object.values(tally));
  const top = Object.entries(tally).filter(([,v])=>v===max).map(([id])=>id);
  if (top.length === 1) {
    const out = r.players.get(top[0]);
    if (out) { out.alive = false; addMessage(r,"day",{id:"system",name:"Narratore"},`${out.name} è stato eliminato dal voto.`); }
  } else {
    addMessage(r,"day",{id:"system",name:"Narratore"},"Pareggio: nessuno viene eliminato.");
  }
  if (!checkWin(r)) {
    r.phase = "night"; r.notice = "Scende la notte. I ruoli speciali agiscono.";
    resetNight(r);
  }
  emitRoom(r);
}

io.on("connection", socket => {
  socket.on("room:create", ({name,avatar}) => {
    let c = code(); while (rooms.has(c)) c = code();
    const p = {id:socket.id,name:clean(name)||"Narratore",avatar:clean(avatar,8)||"🧙",alive:true,ready:true,role:null,vote:null,voted:false,nightDone:false};
    const r = {code:c,hostId:socket.id,players:new Map([[socket.id,p]]),roles:defaultRoles.map(x=>({...x})),phase:"lobby",day:0,messages:[],nightActions:new Map(),notice:"Invita gli amici con il codice della stanza.",winner:null};
    rooms.set(c,r); socket.join(c); socket.emit("room:created",{code:c}); emitRoom(r);
  });
  socket.on("room:join", ({code:c,name,avatar}) => {
    const r = rooms.get(clean(c,8).toUpperCase());
    if (!r) return socket.emit("error:message","Stanza non trovata.");
    if (r.phase !== "lobby") return socket.emit("error:message","La partita è già iniziata.");
    if (r.players.size >= MAX_PLAYERS) return socket.emit("error:message","La stanza è piena (massimo 20 giocatori).");
    const p = {id:socket.id,name:clean(name)||"Giocatore",avatar:clean(avatar,8)||"🧑",alive:true,ready:true,role:null,vote:null,voted:false,nightDone:false};
    r.players.set(socket.id,p); socket.join(r.code); emitRoom(r);
  });
  socket.on("room:configure", ({roles}) => {
    const r = [...rooms.values()].find(x=>x.players.has(socket.id));
    if (!r || r.hostId!==socket.id || r.phase!=="lobby") return;
    if (!Array.isArray(roles) || roles.length===0) return socket.emit("error:message","Inserisci almeno un ruolo.");
    const normalized = roles.slice(0,12).map((x,i)=>({
      id:clean(x.id||`role${i}`,24), name:clean(x.name,30), team:x.team==="wolves"?"wolves":"village",
      count:Math.max(0,Math.min(20,Number(x.count)||0)),
      ability:["kill","inspect","protect","none"].includes(x.ability)?x.ability:"none",
      description:clean(x.description,160)
    })).filter(x=>x.name && x.count>0);
    const total = normalized.reduce((s,x)=>s+x.count,0);
    if (total !== r.players.size) return socket.emit("error:message",`I ruoli devono essere esattamente ${r.players.size}. Al momento sono ${total}.`);
    if (!normalized.some(x=>x.team==="wolves" && x.count>0)) return socket.emit("error:message","Serve almeno un ruolo della squadra dei lupi.");
    r.roles=normalized; emitRoom(r);
  });
  socket.on("game:start", () => {
    const r = [...rooms.values()].find(x=>x.players.has(socket.id));
    if (!r || r.hostId!==socket.id || r.phase!=="lobby") return;
    if (r.players.size<5) return socket.emit("error:message","Servono almeno 5 giocatori.");
    const pool=[];
    r.roles.forEach(role=>{for(let i=0;i<role.count;i++) pool.push({...role});});
    if (pool.length!==r.players.size) return socket.emit("error:message","Il numero dei ruoli non coincide con i giocatori.");
    for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
    const players=[...r.players.values()];
    players.forEach((p,i)=>{p.role=pool[i];p.alive=true;p.vote=null;p.voted=false;p.nightDone=false;});
    r.phase="night";r.day=1;r.notice="La prima notte è iniziata.";resetNight(r);
    addMessage(r,"day",{id:"system",name:"Narratore"},"La partita è iniziata.");
    emitRoom(r); maybeFinishNight(r);
  });
  socket.on("chat:send", ({channel,text}) => {
    const r=[...rooms.values()].find(x=>x.players.has(socket.id)); if(!r) return;
    const p=r.players.get(socket.id); if(!p.alive || !["day","wolves"].includes(channel)) return;
    if(channel==="day" && r.phase!=="day") return socket.emit("error:message","La chat del villaggio è disponibile di giorno.");
    if(channel==="wolves" && (r.phase!=="night" || p.role?.team!=="wolves")) return socket.emit("error:message","Chat riservata ai lupi durante la notte.");
    const msg=clean(text,500); if(!msg) return;
    addMessage(r,channel,p,msg); emitRoom(r);
  });
  socket.on("vote:cast", ({targetId}) => {
    const r=[...rooms.values()].find(x=>x.players.has(socket.id)); if(!r || r.phase!=="day") return;
    const p=r.players.get(socket.id), target=r.players.get(targetId);
    if(!p.alive || p.vote || !target || !target.alive || target.id===p.id) return socket.emit("error:message","Voto non valido.");
    p.vote=targetId;p.voted=true;maybeFinishVote(r);
  });
  socket.on("night:act", ({targetId}) => {
    const r=[...rooms.values()].find(x=>x.players.has(socket.id)); if(!r || r.phase!=="night") return;
    const p=r.players.get(socket.id), target=r.players.get(targetId);
    if(!p.alive || !p.role || p.role.ability==="none" || r.nightActions.has(p.id)) return;
    if(!target || !target.alive || target.id===p.id) return socket.emit("error:message","Bersaglio non valido.");
    if(p.role.ability==="kill" && target.role?.team==="wolves") return socket.emit("error:message","I lupi non possono scegliere un altro lupo.");
    r.nightActions.set(p.id,{target:targetId});p.nightDone=true;maybeFinishNight(r);
  });
  socket.on("disconnect", () => {
    for(const r of rooms.values()){
      if(r.players.has(socket.id)){
        const p=r.players.get(socket.id);
        if(r.phase==="lobby"){r.players.delete(socket.id);if(r.hostId===socket.id)r.hostId=r.players.keys().next().value||null;if(!r.players.size)rooms.delete(r.code);else emitRoom(r);}
        else {p.connected=false; p.name += " (disconnesso)"; emitRoom(r);}
        break;
      }
    }
  });
});

const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`Lupus Online in ascolto su ${PORT}`));
