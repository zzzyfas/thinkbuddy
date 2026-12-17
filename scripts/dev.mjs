import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {createReadStream} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {roomEndpoint} from '../lib/room-api.mjs';
import {Classroom as C} from '../lib/classroom-core.mjs';

const db=new DatabaseSync(process.env.TB_LOCAL_DB||'thinkbuddy-local.sqlite');
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, expires INTEGER NOT NULL, state TEXT NOT NULL)');
const select=db.prepare('SELECT state FROM rooms WHERE code=?');
const update=db.prepare('UPDATE rooms SET state=? WHERE code=?');
const access=code=>{const row=select.get(code);return row?JSON.parse(row.state):null;};
const storage={
  check(){db.prepare('SELECT 1 FROM rooms LIMIT 1').get();},
  create(room){
    db.prepare('DELETE FROM rooms WHERE expires <= ?').run(Date.now());
    db.prepare('INSERT INTO rooms VALUES (?,?,?)').run(room.code,room.expiresAt,JSON.stringify(room));
  },
  read:access,
  transact(code,change){
    db.exec('BEGIN IMMEDIATE');
    try{
      const room=access(code),result=change(room);
      update.run(JSON.stringify(room),code);
      db.exec('COMMIT');
      return result;
    }catch(err){db.exec('ROLLBACK');throw err;}
  }
};
const lan=process.argv.includes('--lan');
const generatedPassword=process.env.TB_TEACHER_PASSWORD?null:randomBytes(12).toString('base64url');
const teacherPassword=process.env.TB_TEACHER_PASSWORD||generatedPassword;
if(teacherPassword.length<12)throw new Error('TB_TEACHER_PASSWORD needs at least 12 characters.');
const endpoint=roomEndpoint({storage,teacherPassword});
const host=process.env.TB_HOST||(lan?'0.0.0.0':'127.0.0.1');
const port=Number(process.env.PORT||8080);
createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/classroom'){
    try{
      let size=0;
      const chunks=[];
      for await(const chunk of req){
        size+=chunk.length;
        if(size>16000){res.writeHead(413).end();return;}
        chunks.push(chunk);
      }
      const request=new Request(url,{method:req.method,headers:req.headers,
        ...(req.method==='GET'||req.method==='HEAD'?{}:{body:Buffer.concat(chunks)})});
      const reply=await endpoint(request);
      res.writeHead(reply.status,Object.fromEntries(reply.headers));
      res.end(await reply.text());
    }catch{res.writeHead(503).end();}
    return;
  }
  if(url.pathname==='/'||url.pathname==='/index.html'){
    res.setHeader('content-type','text/html; charset=utf-8');
    createReadStream(new URL('../index.html',import.meta.url)).on('error',()=>res.end()).pipe(res);
    return;
  }
  if(url.pathname==='/favicon.ico'){res.writeHead(204).end();return;}
  res.writeHead(404).end();
}).listen(port,host,function(){
  const servedPort=this.address().port;
  console.log('思伴 v'+C.version+'  http://127.0.0.1:'+servedPort);
  if(host==='0.0.0.0'){
    let addresses=[];
    try{
      addresses=Object.values(networkInterfaces()).flat().filter(item=>item.family==='IPv4'&&!item.internal
        &&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(item.address));
    }catch{}
    for(const item of addresses)console.log('同一局域网的师生网址  http://'+item.address+':'+servedPort);
    if(!addresses.length)console.log('未能自动获取局域网地址。可用本机的局域网 IPv4 地址和此端口。');
  }
  if(generatedPassword)console.log('本次服务的教师口令，请只给负责主持的人  '+generatedPassword);
  else console.log('教师口令使用启动时设置的 TB_TEACHER_PASSWORD。');
  console.log('教师登录并创建课程后，页面会生成发给学生的 8 位课程码。');
});
