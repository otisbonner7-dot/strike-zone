const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, "public")));
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const DATA_FILE = path.join(__dirname, "player-data.json");

const weaponDefs = {
  assault: { label:"Assault Rifle", damage:28, delay:145, range:95, mag:30, reserve:120, spread:.055 },
  smg:     { label:"SMG",           damage:19, delay:85,  range:62, mag:36, reserve:144, spread:.075 },
  sniper:  { label:"Sniper Rifle",  damage:100,delay:900, range:150,mag:5,  reserve:30,  spread:.012 },
  shotgun: { label:"Shotgun",       damage:72, delay:650, range:22, mag:8,  reserve:48,  spread:.18 },
  lmg:     { label:"LMG",           damage:32, delay:210, range:105,mag:60, reserve:180, spread:.065 },
  pistol:  { label:"Pistol",        damage:24, delay:250, range:48, mag:12, reserve:60,  spread:.045 }
};
const mapNames = ["Harbor District", "Dustline Base", "Metro Ruins", "Frostline Facility"];
const modes = ["Team Deathmatch", "Free For All"];
const players = new Map(), rooms = new Map(), queues = new Map();
let progression = {};
try { progression = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch {}

function saveProgress() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(progression, null, 2)); } catch {}
}
function profileFor(name) {
  const key = String(name || "Operator").toLowerCase().slice(0,24);
  if (!progression[key]) progression[key] = { xp:0, level:1, kills:0, deaths:0, wins:0 };
  return progression[key];
}
function publicPlayer(p) {
  return { id:p.id, name:p.name, x:p.x, y:p.y, z:p.z, yaw:p.yaw, team:p.team,
    weapon:p.weapon, kills:p.kills, deaths:p.deaths, streak:p.streak, level:p.profile.level };
}
function sendRoom(room, event, payload) { if (room) io.to(room.id).emit(event, payload); }
function roomFor(p) { return p && p.room ? rooms.get(p.room) : null; }
function snapshot(room) { return room.players.map(id=>players.get(id)).filter(Boolean).map(publicPlayer); }
function roomKey(mode, teamSize) { return `${mode}|${teamSize}`; }

function createMatch(mode, teamSize, ids) {
  const id = crypto.randomBytes(5).toString("hex");
  const room = { id, mode, teamSize, map:mapNames[Math.floor(Math.random()*mapNames.length)],
    players:ids.slice(), score:[0,0], targetScore:mode==="Free For All"?25:75, started:Date.now() };
  rooms.set(id, room);
  ids.forEach((pid,i)=>{
    const p=players.get(pid); if(!p) return;
    p.room=id; p.kills=0; p.deaths=0; p.streak=0;
    p.team=mode==="Free For All"?i:(i<teamSize?0:1);
    const side=p.team===0?-1:1;
    p.x=side*12; p.y=1.7; p.z=(i%teamSize-(teamSize-1)/2)*3;
    const s=io.sockets.sockets.get(pid); if(s) s.join(id);
  });
  sendRoom(room,"matchStart",{id:room.id,mode,teamSize,map:room.map,players:snapshot(room),targetScore:room.targetScore});
  sendRoom(room,"state",{players:snapshot(room),score:room.score});
}
function removeFromQueue(id) {
  for (const [key,list] of queues) queues.set(key,list.filter(x=>x!==id));
}
function leaveMatch(socket) {
  const p=players.get(socket.id); if(!p||!p.room)return;
  const room=rooms.get(p.room); socket.leave(p.room); p.room=null;
  if(room){room.players=room.players.filter(x=>x!==socket.id);sendRoom(room,"state",{players:snapshot(room),score:room.score});
    if(!room.players.length)rooms.delete(room.id);}
}
function joinQueue(socket, mode, teamSize) {
  const p=players.get(socket.id); if(!p)return;
  if(!modes.includes(mode))return socket.emit("notice","Choose a supported game mode.");
  teamSize=Math.max(1,Math.min(5,Number(teamSize)||1));
  removeFromQueue(socket.id); leaveMatch(socket);
  const key=roomKey(mode,teamSize), list=queues.get(key)||[];
  list.push(socket.id); queues.set(key,list);
  socket.emit("queueStatus",{mode,teamSize,waiting:true});
  const required=mode==="Free For All"?Math.max(2,teamSize*2):teamSize*2;
  while(list.length>=required){
    const ids=list.splice(0,required).filter(id=>players.has(id));
    if(ids.length>=2)createMatch(mode,teamSize,ids);
  }
}
function awardXP(p, amount, kind) {
  const old=p.profile.level; p.profile.xp+=amount;
  p.profile.level=Math.floor(p.profile.xp/500)+1;
  if(p.profile.level>old)io.to(p.id).emit("levelUp",{level:p.profile.level});
  if(kind==="kill")p.profile.kills++;
  if(kind==="death")p.profile.deaths++;
  saveProgress();
}
function finishIfNeeded(room) {
  let winner=null;
  if(room.mode==="Free For All"){
    const top=Math.max(...room.players.map(id=>players.get(id)?.kills||0));
    if(top>=room.targetScore)winner=room.players.find(id=>(players.get(id)?.kills||0)===top);
  } else if(room.score[0]>=room.targetScore)winner=0;
  else if(room.score[1]>=room.targetScore)winner=1;
  if(winner===null)return false;
  const winnerIds=room.mode==="Free For All"?[winner]:room.players.filter(id=>players.get(id)?.team===winner);
  winnerIds.forEach(id=>{const p=players.get(id);if(p){p.profile.wins++;awardXP(p,250);}});
  sendRoom(room,"matchEnd",{winner:room.mode==="Free For All"?(players.get(winner)?.name||"Operator"):(winner===0?"BLUE TEAM":"RED TEAM"),players:snapshot(room)});
  room.players.forEach(id=>{const p=players.get(id);if(p)p.room=null;const s=io.sockets.sockets.get(id);if(s)s.leave(room.id);});
  rooms.delete(room.id);return true;
}

io.on("connection", socket=>{
  const p={id:socket.id,name:"Operator",x:0,y:1.7,z:0,yaw:0,team:0,weapon:"assault",room:null,
    kills:0,deaths:0,streak:0,lastShot:0,lastMove:0,admin:false,profile:null};
  p.profile=profileFor(p.name); players.set(socket.id,p);
  socket.emit("welcome",{id:socket.id,weapons:weaponDefs,maps:mapNames,modes});

  socket.on("setName",value=>{
    p.name=String(value||"Operator").replace(/[<>]/g,"").trim().slice(0,18)||"Operator";
    p.profile=profileFor(p.name);socket.emit("profile",p.profile);
  });
  socket.on("queue",d=>joinQueue(socket,d?.mode,d?.teamSize));
  socket.on("leaveMatch",()=>{removeFromQueue(socket.id);leaveMatch(socket);});
  socket.on("chooseWeapon",key=>{if(weaponDefs[key])p.weapon=key;});
  socket.on("move",d=>{
    const room=roomFor(p);if(!room||!d)return;
    const now=Date.now();if(now-p.lastMove<45)return;
    const dt=Math.min(.25,(now-p.lastMove)/1000||.05);p.lastMove=now;
    const nx=Math.max(-48,Math.min(48,Number(d.x)||0));
    const nz=Math.max(-48,Math.min(48,Number(d.z)||0));
    const maxDelta=9*dt+1.2;
    if(Math.hypot(nx-p.x,nz-p.z)>maxDelta)return;
    p.x=nx;p.z=nz;p.y=1.7;p.yaw=Number(d.yaw)||0;
    sendRoom(room,"state",{players:snapshot(room),score:room.score});
  });
  socket.on("shoot",targetId=>{
    const room=roomFor(p),w=weaponDefs[p.weapon];if(!room||typeof targetId!=="string")return;
    const now=Date.now();if(now-p.lastShot<w.delay)return;p.lastShot=now;
    const target=players.get(targetId);
    if(!target||target.room!==room.id||target.id===p.id||(room.mode!=="Free For All"&&target.team===p.team))return;
    const dx=target.x-p.x,dz=target.z-p.z,dist=Math.hypot(dx,dz);
    const aim=Math.atan2(dx,dz),delta=Math.atan2(Math.sin(aim-p.yaw),Math.cos(aim-p.yaw));
    const tolerance=w.spread+(p.admin?.025:0);
    if(dist>w.range||Math.abs(delta)>tolerance)return;
    target.deaths++;target.streak=0;p.kills++;p.streak++;
    awardXP(p,100,"kill");awardXP(target,25,"death");
    if(room.mode==="Free For All"){}else room.score[p.team]++;
    const event={attacker:p.id,target:target.id,players:snapshot(room),score:room.score};
    sendRoom(room,"elimination",event);
    if(p.streak===3||p.streak===5||p.streak===7)socket.emit("killstreakReady",{streak:p.streak,label:({3:"UAV",5:"Precision Support",7:"Recon Sweep"})[p.streak]});
    finishIfNeeded(room);
  });
  socket.on("useKillstreak",kind=>{
    const room=roomFor(p);if(!room||!["UAV","Precision Support","Recon Sweep"].includes(kind)||p.streak<3)return;
    sendRoom(room,"killstreak",{from:p.name,kind});p.streak=0;
  });
  socket.on("adminLogin",password=>{
    if(!ADMIN_PASSWORD)return socket.emit("adminResult",{ok:false,message:"Server owner has not configured ADMIN_PASSWORD."});
    const a=Buffer.from(String(password||"")),b=Buffer.from(ADMIN_PASSWORD);
    const ok=a.length===b.length&&crypto.timingSafeEqual(a,b);p.admin=ok;
    socket.emit("adminResult",{ok,message:ok?"Admin access granted.":"Incorrect password."});
  });
  socket.on("adminTool",tool=>{
    if(!p.admin)return socket.emit("notice","Admin permission required.");
    if(!["aimAssist","xray"].includes(tool))return;
    socket.emit("adminToolState",{tool,enabled:true});
  });
  socket.on("adminNotice",message=>{
    if(!p.admin)return;
    const room=roomFor(p);if(room)sendRoom(room,"notice",String(message||"ADMIN MESSAGE").slice(0,100));
  });
  socket.on("disconnect",()=>{removeFromQueue(socket.id);leaveMatch(socket);players.delete(socket.id);});
});

server.listen(PORT,()=>console.log(`Strike Zone MW3-inspired server listening on ${PORT}`));
