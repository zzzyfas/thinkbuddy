import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {Classroom as C} from './classroom-core.mjs';

const studentActions=new Set(['vote','catchup','answer','review','role','group','post','post-draft','like','hand','quiz','reflection','reflection-post','reflection-like','team-join','team-leave','team-confirm','team-chat','pet-profile']);
const teacherActions=new Set(['open','advance','settle','select','observe']);
const codePattern=/^[A-F0-9]{8}$/;
const tokenPattern=/^[a-f0-9]{64}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const sameHash=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64
  &&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const token=()=>randomBytes(32).toString('hex');

function reply(value,status=200) {
  return new Response(JSON.stringify(value),{status,headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
  }});
}
function authorize(room,credential){
  if(!tokenPattern.test(typeof credential==='string'?credential:''))throw new C.ClassroomError('当前设备的班级会话无效。',403);
  const digest=hash(credential);
  if(sameHash(digest,room.teacherHash))return {teacher:true,member:null};
  const member=Object.values(room.members).find(m=>sameHash(m.tokenHash,digest));
  if(!member)throw new C.ClassroomError('这个班级会话已经失效。',403);
  return {teacher:false,member};
}
function current(room) {
  if(!room||room.expiresAt<=Date.now())throw new C.ClassroomError('没有找到这个班级，或体验场次已过期。',404);
  return room;
}

export function roomEndpoint({storage,teacherPassword}) {
  const configured=typeof teacherPassword==='string'&&teacherPassword.length>=12;
  const signature=message=>createHmac('sha256',teacherPassword).update('thinkbuddy.teacher.v63:'+message).digest('hex');
  const issue=()=>{
    const body=(Date.now()+8*3600000)+'.'+randomBytes(16).toString('hex');
    return body+'.'+signature(body);
  };
  const teacherAccess=value=>{
    if(!configured||typeof value!=='string'||!/^[0-9]{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(value))return false;
    const [expiry,nonce,mac]=value.split('.');
    return Number(expiry)>Date.now()&&sameHash(signature(expiry+'.'+nonce),mac);
  };
  return async request=>{
    try{
      if(request.method==='GET'){
        const status={ready:false,version:C.version};
        if(!configured)return reply({...status,reason:'teacher-setup'});
        try{
          await storage.check?.();
          return reply({...status,ready:true});
        }catch{return reply({...status,reason:'classroom-storage'},503);}
      }
      if(request.method!=='POST')return reply({error:'仅支持 POST。'},405);
      if(!request.headers.get('content-type')?.startsWith('application/json')||
        ['cross-site','same-site'].includes(request.headers.get('sec-fetch-site')))return reply({error:'请从同一网页提交。'},403);
      const body=await request.text();
      if(body.length>6000)return reply({error:'输入过长。'},413);
      let requestData;
      try{requestData=JSON.parse(body);}catch{return reply({error:'请求格式有误。'},400);}
      const {action,code,credential,args={}}=requestData||{};
      if(!args||typeof args!=='object'||Array.isArray(args))return reply({error:'请求参数有误。'},400);
      if(action==='teacher-login'){
        if(!configured)return reply({error:'服务端尚未配置教师口令。'},503);
        if(typeof args.password!=='string'||!sameHash(hash(args.password),hash(teacherPassword)))return reply({error:'教师口令不正确。请联系课堂主持人。'},403);
        return reply({access:issue()});
      }
      if(action==='teacher-check'){
        return teacherAccess(credential)?reply({teacher:true}):reply({error:'请重新验证教师口令。'},403);
      }
      if(action==='create'){
        if(!teacherAccess(credential))return reply({error:'请先验证教师口令。'},403);
        const auth=token(), code=randomBytes(4).toString('hex').toUpperCase();
        const room=C.createRoom({code,title:args.title,names:Array.isArray(args.names)?args.names:[],teacherHash:hash(auth)});
        await storage.create(room);
        return reply({session:{code,credential:auth},state:C.snapshot(room,true,null)});
      }
      if(!codePattern.test(typeof code==='string'?code:''))return reply({error:'课程码是 8 位数字或 A–F 字母。'},400);
      if(action==='teacher-resume'){
        if(!teacherAccess(credential))return reply({error:'请先验证教师口令。'},403);
        const auth=token();
        return reply(await storage.transact(code,room=>{
          current(room).teacherHash=hash(auth);
          return {session:{code,credential:auth},state:C.snapshot(room,true,null)};
        }));
      }
      if(action==='lookup')return reply({room:C.publicRoom(current(await storage.read(code)))});
      if(action==='state'){
        const room=current(await storage.read(code));
        const {teacher,member}=authorize(room,credential);
        return reply({state:C.snapshot(room,teacher,member)});
      }
      const response=await storage.transact(code,room=>{
        current(room);
        if(action==='join'){
          const auth=typeof args.joinKey==='string'&&tokenPattern.test(args.joinKey)?args.joinKey:token();
          const digest=hash(auth);
          const existing=Object.values(room.members).find(x=>sameHash(x.tokenHash,digest));
          if(existing)return {session:{code,credential:auth},state:C.snapshot(room,false,existing)};
          const id=randomBytes(10).toString('hex');
          const member=C.addMember(room,{id,tokenHash:digest,name:args.name,pet:args.pet});
          return {session:{code,credential:auth},state:C.snapshot(room,false,member)};
        }
        const {teacher,member}=authorize(room,credential);
        if(teacher&&teacherActions.has(action))C.updateTeacher(room,action,args);
        else if(!teacher&&studentActions.has(action))C.updateStudent(room,member,action,args);
        else throw new C.ClassroomError('你没有执行此操作的权限。',403);
        return {state:C.snapshot(room,teacher,member)};
      });
      return reply(response);
    }catch(err){
      if(err instanceof C.ClassroomError)return reply({error:err.message},err.status);
      return reply({error:'班级服务暂时无法处理此请求，请稍后重试。'},503);
    }
  };
}
