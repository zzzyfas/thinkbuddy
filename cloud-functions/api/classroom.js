import {roomEndpoint} from '../../lib/room-api.mjs';
import {postgresStore} from '../../lib/postgres-store.mjs';
import {Classroom as C} from '../../lib/classroom-core.mjs';

let endpoint;
export async function onRequest({request,env}) {
  const url=env?.TB_PG_URL||process.env.TB_PG_URL;
  const secret=env?.TB_PG_SECRET_KEY||process.env.TB_PG_SECRET_KEY;
  const teacherPassword=env?.TB_TEACHER_PASSWORD||process.env.TB_TEACHER_PASSWORD;
  if(!url||!secret||!teacherPassword||teacherPassword.length<12){
    return new Response(JSON.stringify({ready:false,version:C.version,reason:'setup',error:'课堂同步尚未配置，可使用个人演练。'}),{status:503,headers:{
      'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'
    }});
  }
  endpoint||=roomEndpoint({storage:postgresStore(url,secret),teacherPassword});
  return endpoint(request);
}
