import {Classroom as C} from './classroom-core.mjs';

export function postgresStore(url,secret,{send=fetch,attempts=36}={}) {
  const base=new URL(url);
  if(base.protocol!=='https:'||base.username||base.password)throw new Error('Valid HTTPS Data API URL required');
  base.search='';
  base.hash='';
  const table=new URL(base);
  const root=table.pathname.replace(/\/+$/,'').replace(/\/rest\/v1$/,'');
  table.pathname=root+'/rest/v1/thinkbuddy_v6_rooms';
  async function query(method,filters={},body,prefer){
    const endpoint=new URL(table);
    for(const [key,value] of Object.entries(filters))endpoint.searchParams.set(key,value);
    const headers={apikey:secret,Authorization:'Bearer '+secret,Accept:'application/json'};
    if(prefer)headers.Prefer=prefer;
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await send(endpoint,{method,headers,
      ...(body!==undefined?{body:JSON.stringify(body)}:{}),
      signal:AbortSignal.timeout(4500)});
    if(!res.ok)throw new Error('Makers PostgreSQL operation failed ('+res.status+')');
    if(res.status===204||!res.headers.get('content-type')?.includes('json'))return null;
    return await res.json();
  }
  async function readRow(code) {
    const rows=await query('GET',{code:'eq.'+code,select:'state,revision',limit:'1'});
    return rows?.[0];
  }
  return {
    async check(){await query('GET',{select:'code',limit:'0'});},
    async create(room){
      await query('DELETE',{expires_at:'lte.'+Date.now()},undefined,'return=minimal');
      await query('POST',{}, {code:room.code,expires_at:room.expiresAt,revision:0,state:room},'return=minimal');
    },
    async read(code){return (await readRow(code))?.state;},
    async transact(code,mutate){
      for(let i=0;i<attempts;i++){
        const row=await readRow(code);
        const room=row?.state;
        const result=mutate(room);
        const updated=await query('PATCH',{code:'eq.'+code,revision:'eq.'+row.revision,select:'revision'},
          {revision:row.revision+1,state:room},'return=representation');
        if(updated?.length===1)return result;
        // Another request changed the room. Read the latest room and revalidate the action.
        if(i+1<attempts)await new Promise(r=>setTimeout(r,15+Math.floor(Math.random()*75)));
      }
      throw new C.ClassroomError('同一时间有多位同学提交，请再试一次。',409);
    }
  };
}
