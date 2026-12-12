import readline from 'node:readline';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdirSync,renameSync,writeFileSync} from 'node:fs';
import {mkdtemp,readFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const exec=promisify(execFile);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const env={...process.env,HOME:'/data/home',DISPLAY:':77',XAUTHORITY:'/data/home/.vee-desktop-xauth',LANG:'C.UTF-8'};
const fields={x:{type:'integer',minimum:0,maximum:1279},y:{type:'integer',minimum:0,maximum:799},x1:{type:'integer',minimum:0,maximum:1279},y1:{type:'integer',minimum:0,maximum:799},x2:{type:'integer',minimum:0,maximum:1279},y2:{type:'integer',minimum:0,maximum:799},ticks:{type:'integer',minimum:-30,maximum:30},text:{type:'string',maxLength:2000},key:{type:'string',maxLength:48},url:{type:'string',maxLength:2048}};
const tool=(name,description,keys=[])=>({name,description,inputSchema:{type:'object',properties:Object.fromEntries(keys.map(k=>[k,fields[k]])),required:keys,additionalProperties:false}});
const tools=[
 tool('desktop_status','Check the live VPS :77 desktop and current window.'),
 tool('desktop_screenshot','Take a PNG screenshot of the live VPS :77 desktop.'),
 tool('desktop_move','Move the visible mouse cursor smoothly to screen coordinates.',['x','y']),
 tool('desktop_click','Move the visible mouse cursor smoothly and click at screen coordinates.',['x','y']),
 tool('desktop_scroll','Scroll mouse wheel (positive=down, negative=up) on the live desktop.',['ticks']),
 tool('desktop_drag','Smoothly click-and-drag from (x1,y1) to (x2,y2).',['x1','y1','x2','y2']),
 tool('desktop_key','Press an X11 key or shortcut such as Return or ctrl+l.',['key']),
 tool('desktop_type','Type text in the focused VPS desktop window.',['text']),
 tool('browser_open','Open an HTTP(S) URL in Chrome on the VPS desktop.',['url']),
];
const text=s=>({content:[{type:'text',text:s}]});
const ACTIVITY_DIR='/data/workspace/.vee-live-panel';
const ACTIVITY_FILE=`${ACTIVITY_DIR}/agent-activity.json`;
function recordActivity(op,extra={}){try{mkdirSync(ACTIVITY_DIR,{recursive:true});const ts=Date.now();const tmp=`${ACTIVITY_FILE}.tmp-${process.pid}`;writeFileSync(tmp,JSON.stringify({seq:ts*1000+Math.floor(Math.random()*1000),ts,op,...extra}));renameSync(tmp,ACTIVITY_FILE);}catch{}}
async function cmd(file,args){return (await exec(file,args,{env,timeout:6000,maxBuffer:12*1024*1024})).stdout;}
async function getMouse(){try{const out=await cmd('/usr/bin/xdotool',['getmouselocation','--shell']);const xm=/^X=(\d+)/m.exec(out);const ym=/^Y=(\d+)/m.exec(out);if(xm&&ym)return [Number(xm[1]),Number(ym[1])];}catch{}return null;}
async function smoothMove(tx,ty,steps=6,stepMs=14){
 const cur=await getMouse();
 if(!cur||Math.hypot(tx-cur[0],ty-cur[1])<18){await cmd('/usr/bin/xdotool',['mousemove',String(tx),String(ty)]);return;}
 const [sx,sy]=cur;
 for(let i=1;i<=steps;i++){
  const t=i/steps;
  const nx=Math.round(sx+(tx-sx)*t);
  const ny=Math.round(sy+(ty-sy)*t);
  await cmd('/usr/bin/xdotool',['mousemove',String(nx),String(ny)]);
  if(i<steps)await sleep(stepMs);
 }
}
function validXY(x,y){return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<1440&&y>=0&&y<1080;}
async function call(name,a){
 switch(name){
 case 'desktop_status':{const size=(await cmd('/usr/bin/xdotool',['getdisplaygeometry'])).trim();let window='';try{window=(await cmd('/usr/bin/xdotool',['getactivewindow','getwindowname'])).trim()}catch{} return text(`Vee Desktop utama (VPS :77, live di Watch Vee screen) ${size}; active window: ${window||'(none)'}`);}
 case 'desktop_screenshot':{recordActivity('look',{label:'Melihat layar'});const dir=await mkdtemp(join(tmpdir(),'vee-shot-'));const file=join(dir,'screen.png');try{await cmd('/usr/bin/scrot',['-z',file]);const png=await readFile(file);if(png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw new Error('Screenshot is not PNG');return {content:[{type:'image',mimeType:'image/png',data:png.toString('base64')}]};}finally{await unlink(file).catch(()=>{});await rmdir(dir).catch(()=>{});}}
 case 'desktop_move': if(!validXY(a.x,a.y))throw new Error('Coordinates out of bounds'); recordActivity('move',{x:a.x,y:a.y,label:`Gerak kursor (${a.x}, ${a.y})`}); await smoothMove(a.x,a.y); return text('Moved.');
 case 'desktop_click': if(!validXY(a.x,a.y))throw new Error('Coordinates out of bounds'); recordActivity('click',{x:a.x,y:a.y,label:`Klik (${a.x}, ${a.y})`}); await smoothMove(a.x,a.y); await sleep(15); await cmd('/usr/bin/xdotool',['click','1']); return text('Clicked.');
 case 'desktop_scroll':{const ticks=Math.trunc(Number(a.ticks)||0);if(!ticks||Math.abs(ticks)>30)throw new Error('Invalid ticks');if(validXY(a.x,a.y))await smoothMove(a.x,a.y,4,10);recordActivity('scroll',{label:`Scroll ${ticks>0?'bawah':'atas'} (${Math.abs(ticks)})`});const btn=ticks>0?'5':'4';await cmd('/usr/bin/xdotool',['click','--repeat',String(Math.abs(ticks)),'--delay','30',btn]);return text('Scrolled.');}
 case 'desktop_drag': if(!validXY(a.x1,a.y1)||!validXY(a.x2,a.y2))throw new Error('Coordinates out of bounds'); recordActivity('click',{x:a.x1,y:a.y1,label:`Seret (${a.x1},${a.y1}) -> (${a.x2},${a.y2})`}); await smoothMove(a.x1,a.y1,5,12); await cmd('/usr/bin/xdotool',['mousedown','1']); await sleep(30); await smoothMove(a.x2,a.y2,10,18); await sleep(30); await cmd('/usr/bin/xdotool',['mouseup','1']); return text('Dragged.');
 case 'desktop_key': if(typeof a.key!=='string'||!/^[A-Za-z0-9_]+(?:\+[A-Za-z0-9_]+){0,4}$/.test(a.key)||a.key.length>48)throw new Error('Invalid shortcut');recordActivity('key',{key:a.key,label:`Tombol: ${a.key}`});await cmd('/usr/bin/xdotool',['key','--clearmodifiers',a.key]);return text('Key pressed.');
 case 'desktop_type':if(typeof a.text!=='string'||a.text.length>2000||a.text.includes('\0'))throw new Error('Invalid text');{const preview=a.text.replace(/\s+/g,' ').slice(0,32);recordActivity('type',{text:preview,label:`Mengetik: "${preview}"`});}await cmd('/usr/bin/xdotool',['type','--clearmodifiers','--delay','1','--',a.text]);return text('Typed.');
 case 'browser_open': {if(typeof a.url!=='string'||a.url.length>2048)throw new Error('Invalid URL');const u=new URL(a.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('Use an HTTP(S) URL without embedded credentials');const preview=(u.hostname+u.pathname).slice(0,36);recordActivity('open',{url:u.href,label:`Membuka: ${preview}`});const c=spawn('/usr/local/bin/vee-chrome',[u.href],{env,detached:true,stdio:'ignore'});await new Promise((ok,fail)=>{c.once('spawn',ok);c.once('error',fail)});c.unref();return text('Chrome navigation requested.');}
 default:throw new Error('Unknown tool');
 }
}
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of rl){let m;try{m=JSON.parse(line)}catch{continue} if(m.id===undefined)continue;let r;try{switch(m.method){case 'initialize':r={protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'vee-desktop',version:'1.0.0'}};break;case 'ping':r={};break;case 'tools/list':r={tools};break;case 'tools/call':try{r=await call(m.params.name,m.params.arguments??{})}catch(e){r={...text(e.message),isError:true}}break;default:process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}})+'\n');continue;}process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r})+'\n')}catch{process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32603,message:'Internal error'}})+'\n')}}
