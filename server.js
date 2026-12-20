const http=require('http'),fs=require('fs'),path=require('path');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;const PUB=fs.existsSync(path.join(__dirname,'public','index.html'))?path.join(__dirname,'public'):__dirname;console.log('serving from',PUB);
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{let u;try{u=decodeURIComponent((req.url||'/').split('?')[0])}catch(e){u='/'}if(u==='/health'||u==='/ping'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end('ok '+players.size)}if(u==='/')u='/index.html';if(/server\.js|package|houses\.json|node_modules/.test(u)){res.writeHead(404);return res.end()}const f=path.normalize(path.join(PUB,u));
 if(!f.startsWith(PUB)){res.writeHead(403);return res.end()}
 fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('not found')}res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(d)})});
const wss=new WebSocketServer({server,maxPayload:20000});
const MAX=30;let nid=1;const players=new Map();let houses={};
const DB=path.join(__dirname,'houses.json');try{houses=JSON.parse(fs.readFileSync(DB,'utf8'))}catch(e){}
let dirty=false;setInterval(()=>{if(dirty){dirty=false;try{fs.writeFileSync(DB,JSON.stringify(houses))}catch(e){}}},15000);
const send=(ws,o)=>{if(ws.readyState===1)ws.send(JSON.stringify(o))};
const bcast=(o,ex)=>{const s=JSON.stringify(o);for(const p of players.values())if(p!==ex&&p.readyState===1)p.send(s)};
const hu=i=>bcast({t:'hu',i,o:houses[i]?houses[i].o:null,open:houses[i]?houses[i].open:0});
function drop(ws){if(!ws.id||!players.has(ws.id))return;players.delete(ws.id);bcast({t:'leave',id:ws.id},ws)}
wss.on('connection',ws=>{try{ws._socket.setNoDelay(true)}catch(e){}ws.last=Date.now();ws.on('pong',()=>{ws.last=Date.now()});ws.cnt=0;ws.win=Date.now();
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}if(!m||typeof m.t!=='string')return;ws.last=Date.now();
  const nw=Date.now();if(nw-ws.win>1000){ws.win=nw;ws.cnt=0}if(++ws.cnt>40)return;
  if(m.t==='join'){if(ws.id)return;const name=String(m.name||'').trim().slice(0,12);if(!name)return send(ws,{t:'error',msg:'اسم بنویس'});
   for(const p of players.values())if(p.name===name){if(p.readyState!==1||Date.now()-p.last>6000){try{p.terminate()}catch(e){}drop(p)}else return send(ws,{t:'error',msg:'یه نفر با این اسم الان توی بازیه. چند ثانیه صبر کن یا اسم دیگه بنویس.'})}
   if(players.size>=MAX)return send(ws,{t:'error',msg:'شهر پره (۳۰ نفر). بعداً بیا.'});
   ws.id=nid++;ws.name=name;players.set(ws.id,ws);
   send(ws,{t:'welcome',now:Date.now(),id:ws.id,houses,players:[...players.values()].filter(p=>p!==ws).map(p=>({id:p.id,name:p.name,s:p.state}))});bcast({t:'join',id:ws.id,name},ws);return}
  if(!ws.id)return;
  if(m.t==='s'){const s={x:+m.x||0,z:+m.z||0,yaw:+m.yaw||0,sp:+m.sp||0,car:Number.isInteger(m.car)?m.car:-1,cc:String(m.cc||'').slice(0,9),look:m.look&&typeof m.look==='object'?{skin:String(m.look.skin||'').slice(0,9),shirt:String(m.look.shirt||'').slice(0,9),pants:String(m.look.pants||'').slice(0,9),hair:String(m.look.hair||'').slice(0,9),acc:String(m.look.acc||'').slice(0,8)}:undefined,job:typeof m.job==='string'?m.job.slice(0,10):null,ts:+m.ts||0,y:+m.y||0,th:m.th&&typeof m.th==='object'?{x:+m.th.x||0,z:+m.th.z||0,yaw:+m.th.yaw||0,sp:+m.th.sp||0}:null};
   ws.state=s;bcast(Object.assign({t:'s',id:ws.id},s),ws);return}
  if(m.t==='arr'){const o=players.get(m.to);if(o&&o.readyState===1)send(o,{t:'arrested'});return}
  if(m.t==='chat'){const text=String(m.text||'').slice(0,80);if(text)bcast({t:'chat',id:ws.id,name:ws.name,text},ws);return}
  const i=Number.isInteger(m.i)&&m.i>=0&&m.i<200?m.i:-1;if(i<0)return;
  if(m.t==='hb'){if(houses[i])return send(ws,{t:'hf',i});houses[i]={o:ws.name,open:0};dirty=true;hu(i)}
  else if(m.t==='hc'){if(!houses[i]){houses[i]={o:ws.name,open:0};dirty=true;hu(i)}}
  else if(m.t==='hs'){if(houses[i]&&houses[i].o===ws.name){delete houses[i];dirty=true;hu(i)}}
  else if(m.t==='ho'){if(houses[i]&&houses[i].o===ws.name){houses[i].open=m.open?1:0;dirty=true;hu(i)}}});
 ws.on('close',()=>drop(ws));ws.on('error',()=>{})});
setInterval(()=>{for(const p of players.values()){if(Date.now()-p.last>45000){try{p.terminate()}catch(e){}drop(p)}else{try{p.ping()}catch(e){}}}},15000);
setInterval(()=>bcast({t:'time',now:Date.now()}),20000);
server.on('error',e=>console.log('server error',e.message));process.on('uncaughtException',e=>console.log('err',e.message));
server.listen(PORT,'0.0.0.0',()=>console.log('city on',PORT));
