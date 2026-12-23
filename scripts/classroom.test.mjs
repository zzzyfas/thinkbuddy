import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {roomEndpoint} from '../lib/room-api.mjs';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {Classroom as C} from '../lib/classroom-core.mjs';

const q1='全班都独立是均衡，其他队保持独立时，自己改联合只能得 1 分，低于原来独立的 3 分。';
const q2='联合时保持可以得 5 分，改独立只会得 3 分。可先和其他队约定，避免有人担心落单。';
test('the rules and learning checks reject empty, repeated, and placeholder text',()=>{
  for(const invalid of ['111','＄！！！','不知道','哈哈哈哈哈哈哈哈哈哈','ABABABAB','我我我我我我我我'])assert(C.inputError(invalid));
  assert(C.inputError(C.questions[0].title,'reason'));
  assert.deepEqual(C.validatePair({q1,q2}),[q1,q2]);
  assert.deepEqual(C.validatePair({q1:'留下比改选更划算',q2:'大家可以预先交换各自的想法'}),['留下比改选更划算','大家可以预先交换各自的想法']);
  assert.equal(C.pointsFor('joint',1),6);
  assert.equal(C.pointsFor('joint',2),0);
  assert.equal(C.pointsFor('solo',0),2);
  for(const [stable,expected] of [[['solo','solo','solo'],false],[['joint','joint','joint'],false],[['joint','solo','solo'],true],[['joint','joint','solo'],false]]){
    const n=stable.filter(s=>s==='joint').length;
    const check=stable.every(s=>C.pointsFor(s,n)>=C.pointsFor(s==='solo'?'joint':'solo',n+(s==='solo'?1:-1)));
    assert.equal(check,expected);
  }
});
test('roles cover 3 to 6 people and reserve all three required jobs',()=>{
  for(const jobs of [['host','scribe','voice'],['host','scribe','voice','challenge'],['host','scribe','voice','challenge','time'],['host','scribe','voice','challenge','time','voice']]){
    const r=C.createRoom({code:'F000BEA7',names:['甲队','乙队']});
    for(const [i] of jobs.entries()){const id='m'+i;C.addMember(r,{id,name:'甲'+i,team:'t1'});Object.assign(r.members[id],{answers:[q1,q2],vote:'solo'});}
    r.phase='settled';r.lessonStage=3;
    for(const [i,role] of jobs.entries())C.updateStudent(r,r.members['m'+i],'role',{role});
    assert.equal(Object.values(r.members).filter(m=>m.role==='voice').length,jobs.length===6?2:1);
    assert.throws(()=>C.updateStudent(r,r.members.m0,'role',{role:'scribe'}));
    C.updateStudent(r,r.members.m0,'role',{role:''});
    assert.equal(r.members.m0.role,null);
  }
  const r=C.createRoom({code:'C000BEA7',names:['甲队','乙队']});
  for(let i=0;i<4;i++){const id='m'+i;C.addMember(r,{id,name:'甲'+i,team:'t1'});Object.assign(r.members[id],{answers:[q1,q2],vote:'solo'});}
  r.phase='settled';r.lessonStage=3;
  C.updateStudent(r,r.members.m0,'role',{role:'time'});
  assert.throws(()=>C.updateStudent(r,r.members.m1,'role',{role:'challenge'}),/保留席位/);
});

async function ephemeralPort(){
  const handle=createServer();
  await new Promise((resolve,reject)=>handle.once('error',reject).listen(0,'127.0.0.1',resolve));
  const {port}=handle.address();
  await new Promise(resolve=>handle.close(resolve));
  return port;
}

test('separate HTTP sessions run a full live lesson, including two simultaneous role claims',async t=>{
  const port=await ephemeralPort();
  const password='testing-only-very-long-key';
  const proc=spawn(process.execPath,['scripts/dev.mjs'],{cwd:new URL('../',import.meta.url),
    env:{...process.env,PORT:String(port),TB_HOST:'127.0.0.1',TB_LOCAL_DB:':memory:',TB_TEACHER_PASSWORD:password},
    stdio:['ignore','pipe','pipe']});
  t.after(()=>proc.kill());
  await new Promise((resolve,reject)=>{
    proc.stdout.once('data',resolve);proc.once('error',reject);proc.once('exit',code=>reject(new Error('Local server '+code)));
  });
  const url='http://127.0.0.1:'+port+'/api/classroom';
  async function request(action,session={},args={},status=200){
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action,...session,args})});
    const payload=await r.json();
    assert.equal(r.status,status,action+': '+JSON.stringify(payload).slice(0,140));
    return payload;
  }
  await request('teacher-login',{}, {password:'wrong'},403);
  await request('create',{}, {title:'未验证'},403);
  const access=(await request('teacher-login',{}, {password})).access;
  assert.equal((await request('teacher-check',{credential:access})).teacher,true);
  const teacher=(await request('create',{credential:access},{title:'试验班'})).session;
  const students=[];
  for(let i=0;i<9;i++)students.push((await request('join',{code:teacher.code},{name:'同学'+i,
    pet:{species:i===0?'cat':'dragon',name:i===0?'花花':'火球',growth:0}})).session);
  const initial=(await request('state',teacher)).state;
  assert.equal(initial.metrics.enrolled,9);
  assert.equal(initial.metrics.grouped,0);
  assert(initial.roster.every(m=>m.team===null));
  await request('teacher-check',students[0],{},403);

  await request('open',teacher,{},409);
  for(const [index,code] of ['0101','0102','0103'].entries()){
    const captain=students[index*3];
    await request('team-join',captain,{code:'101'},400);
    await request('team-join',captain,{code});
    await request('team-confirm',captain,{ready:true});
    for(let peer=1;peer<=2;peer++)await request('team-join',students[index*3+peer],{code});
    const teammate=(await request('state',students[index*3+1])).state;
    assert(!teammate.teams.find(t=>t.id===teammate.me.team).confirmed);
    await request('team-confirm',students[index*3+1],{ready:true},403);
  }
  await request('open',teacher,{},409);
  for(const i of [0,3,6])await request('team-confirm',students[i],{ready:true});
  const moved=await request('team-join',students[2],{code:'0102'});
  assert.equal(moved.state.teams.find(t=>t.id===moved.state.me.team).count,4);
  await request('open',teacher,{},409);
  await request('team-join',students[2],{code:'0101'});
  for(const i of [0,3])await request('team-confirm',students[i],{ready:true});
  assert.equal((await request('lookup',{code:teacher.code})).room.teams[0].count,3);
  assert.equal((await request('state',teacher)).state.metrics.grouped,9);
  await request('pet-profile',students[0],{species:'cat',name:'花花',growth:1});
  const firstMessage={id:'test-join-001',text:'我是花花的搭档，等一下我来比较收益。'};
  await request('team-chat',students[0],firstMessage);
  await request('team-chat',students[0],firstMessage);
  const teamState=(await request('state',students[1])).state;
  assert(teamState.peers.some(m=>m.pet.name==='花花'&&m.pet.growth===1));
  assert.equal(teamState.teamMessages.length,1);
  assert.equal(teamState.teamMessages[0].text,firstMessage.text);
  const outGroup=(await request('state',students[3])).state;
  assert.equal(outGroup.teamMessages.length,0);
  assert(!outGroup.peers.some(m=>m.pet.name==='花花'));
  assert(!(await request('state',teacher)).state.teamMessages);
  await request('open',students[0],{},403);
  await request('open',teacher);
  await request('vote',students[0],{choice:'joint'},409);
  await request('advance',students[0],{stage:1},403);
  await request('advance',teacher,{stage:1});
  await request('advance',teacher,{stage:1},409);
  await request('advance',teacher,{stage:2},409);
  await request('join',{code:teacher.code},{name:'迟到'},409);
  await request('team-leave',students[0],{},409);
  await request('vote',students[0],{choice:'joint'});
  const before=(await request('state',students[1])).state;
  assert.equal(before.result,null);
  assert.equal(before.peers.some(x=>'vote' in x),false);
  assert.equal(JSON.stringify(before).includes('tokenHash'),false);
  await Promise.all(students.slice(1).map((st,i)=>request('vote',st,{choice:i<5?'joint':'solo'})));
  let [s0,s1,s2,s3]=await Promise.all(students.slice(0,4).map(s=>request('state',s).then(x=>x.state)));
  assert.equal(s0.result.jointCount,2);
  assert.deepEqual(s0.result.teams.map(x=>[x.key,x.points,x.xp]),[['loss',0,1],['loss',0,1],['draw',2,2]]);
  assert.equal((await request('settle',teacher)).state.result.total,2);
  await request('answer',students[0],{q:0,text:q1},409);
  await request('advance',teacher,{stage:2});
  await request('answer',students[0],{q:0,text:'111'},400);
  const half=(await request('answer',students[0],{q:0,text:q1})).state;
  assert.equal(half.me.answerParts[0],q1);
  assert.equal(half.me.answers,null);
  assert(!half.rewards.some(x=>x.id==='answer'));
  await request('answer',students[0],{q:1,text:q2});
  s1=(await request('state',students[1])).state;
  assert(s1.peers.every(x=>x.answers===null));
  await Promise.all(students.slice(1,6).map(st=>request('answer',st,{q1,q2})));
  s0=(await request('state',students[0])).state;
  assert.deepEqual(s0.peers.find(x=>x.id===s1.me.id).answers,[q1,q2]);
  await request('advance',teacher,{stage:3});
  await request('review',students[0],{target:s3.me.id,q:0,score:3,note:'请解释联合队计数是否包括自己'},400);
  await Promise.all(students.slice(0,6).map(async (st,i)=>{
    const info=(await request('state',st)).state,target=info.peers.find(x=>x.id!==info.me.id).id;
    await request('review',st,{target,q:0,score:2,note:'可以补充换路后为什么只有一队联合'});
    if(i===0)await request('review',st,{target,q:0,score:3,note:'可以补充收益不同对稳定有何影响'});
  }));
  const competing=await Promise.all(students.slice(0,2).map(st=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'role',...st,args:{role:'scribe'}})})));
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  const writer=competing[0].status===200?0:1, other=1-writer;
  await request('role',students[other],{role:'host'});
  await request('role',students[2],{role:'voice'});
  await request('group',students[other],{q1,q2},403);
  await request('group',students[writer],{q:0,text:'111'},400);
  await request('group',students[writer],{q:0,text:q1});
  assert.equal((await request('state',students[other])).state.group,null);
  assert.equal((await request('state',students[other])).state.groupParts,null);
  await request('group',students[writer],{q:1,text:q2});
  for(let i=3;i<6;i++)await request('role',students[i],{role:['scribe','host','voice'][i-3]});
  await request('group',students[3],{q1,q2});
  s2=(await request('state',students[2])).state;
  assert.equal(s2.group.answers[0],q1);
  assert(s2.me.canExchange);
  assert.deepEqual((await request('state',students[3])).state.group.answers,[q1,q2]);
  await request('post',students[2],{q:1,text:q2},409);
  await request('advance',teacher,{stage:4});
  const privatePost='我的私人草稿先留给自己';
  const saved=(await request('post-draft',students[2],{q:1,text:privatePost})).state;
  assert.equal(saved.me.privatePosts[1],privatePost);
  assert(!saved.rewards.some(x=>x.id==='written'));
  for(const session of [students[3],teacher])assert(!JSON.stringify((await request('state',session)).state).includes(privatePost));
  await request('post',students[2],{q:1,text:q2});
  const posted=(await request('post',students[2],{q:0,text:q1})).state;
  assert.equal(posted.rewards.filter(r=>r.id==='written'&&r.coins===1).length,1);
  const otherPosts=(await request('state',students[3])).state.posts;
  assert.equal(otherPosts.length,2);
  assert(otherPosts.every(x=>x.author===s2.me.id));
  const postId=otherPosts.find(x=>x.q===1).id;
  await request('like',students[2],{target:postId},400);
  await Promise.all([request('like',students[3],{target:postId}),request('like',students[3],{target:postId})]);
  await request('hand',students[2],{up:true});
  assert.equal((await request('state',teacher)).state.roster.find(x=>x.id===s2.me.id).hand,true);
  await request('select',teacher,{target:s2.me.id});
  await request('select',teacher,{target:s2.me.id});
  await request('observe',teacher,{team:'t1',note:'能够固定其他队策略并比较收益。'});
  await request('reflection',students[2],{text:'111'},409);
  await request('quiz',students[2],{choice:'b'});
  await request('reflection',students[2],{text:q1},409);
  await request('advance',teacher,{stage:5});
  await request('reflection',students[2],{text:'111'},400);
  const privateNote='我会先固定其他队伍的选择，再比较本队改选的收益。';
  s2=(await request('reflection',students[2],{text:privateNote})).state;
  await request('quiz',students[3],{choice:'b'});
  assert.equal((await request('state',students[3])).state.reflections.length,0);
  assert(!JSON.stringify((await request('state',teacher)).state).includes(privateNote));
  await request('reflection-post',students[2],{text:privateNote});
  const feed=(await request('state',students[3])).state.reflections;
  assert.equal(feed[0].text,privateNote);
  assert.equal(feed[0].author,s2.me.id);
  await request('reflection-like',students[2],{target:feed[0].id},400);
  await Promise.all([request('reflection-like',students[3],{target:feed[0].id}),request('reflection-like',students[3],{target:feed[0].id})]);
  await request('reflection',students[2],{text:'私人新感悟不应替换公开版本。'});
  s2=(await request('state',students[2])).state;
  assert.equal(s2.reflections[0].text,privateNote);
  assert.equal(s2.reflections[0].count,1);
  for(const reason of ['round','review','written','like-1','speaker','reflect','reflection-like-1'])
    assert.equal(s2.rewards.filter(x=>x.id===reason).length,1);
  assert.equal(s2.posts.find(x=>x.id===postId).count,1);
  assert.equal(s2.me.selected,true);
  const last=(await request('state',teacher)).state;
  assert.equal(last.roster.find(x=>x.id===s2.me.id).quiz,'答对');
  assert.equal(last.observations.t1,'能够固定其他队策略并比较收益。');
  assert.deepEqual([last.metrics.grouped,last.metrics.answered,last.metrics.published,last.metrics.quizPassed,last.metrics.reflected],
    [9,6,1,2,1]);
  assert.equal(last.teamMetrics.t1.selected,1);

  // Verify the requested exhibition size in a fresh room on the same HTTP server.
  for(const [botChoice,vote,expected] of [['solo','joint',6],['solo','solo',2],['joint','joint',0]]){
    const live=(await request('create',{credential:access},{title:'一人联机验证'})).session;
    const one=(await request('join',{code:live.code},{name:'真实学生'})).session;
    await request('team-join',one,{code:'0101'});
    await request('team-confirm',one,{ready:true});
    const opened=(await request('open',live,{botChoice})).state;
    assert.equal(opened.roster.filter(member=>member.bot).length,5);
    assert.equal(opened.metrics.enrolled,1);
    assert.equal(opened.teams.length,2);
    await request('advance',live,{stage:1});
    const scored=(await request('vote',one,{choice:vote})).state;
    assert.equal(scored.result.teams.find(team=>team.id===scored.me.team).points,expected);
    await request('advance',live,{stage:2});
    await request('advance',live,{stage:3});
    const beforeReview=(await request('answer',one,{q1,q2})).state;
    const bot=beforeReview.peers.find(peer=>peer.bot);
    assert(bot.answers);
    await request('review',one,{target:bot.id,q:0,score:2,note:'建议分别补充改选前后两项金额。'});
    const discussed=(await request('role',one,{role:'host'})).state;
    assert(discussed.me.canExchange);
    await request('advance',live,{stage:4});
    await request('quiz',one,{choice:'b'});
    await request('advance',live,{stage:5});
    await request('reflection',one,{text:'我学会了固定其他队，再对比自己改选前后的返现。'});
  }

  for(const [title,codes,bots,botCount] of [
    ['两人同队',['2012','2012'],false,0],
    ['两队各一人',['2012','3456'],false,0],
    ['教师开启陪练',['2012','2012'],true,4],
    ['三人不补员',['2012','2012','2012','3456'],true,2]
  ]){
    const teacher=(await request('create',{credential:access},{title})).session;
    const people=[];
    for(const [i,code] of codes.entries()){
      const person=(await request('join',{code:teacher.code},{name:'同学'+i})).session;
      await request('team-join',person,{code});
      people.push(person);
    }
    for(const code of new Set(codes))await request('team-confirm',people[codes.indexOf(code)],{ready:true});
    const opened=(await request('open',teacher,bots?{bots}:{})).state;
    assert.equal(opened.roster.filter(member=>member.bot).length,botCount);
    if(bots)continue;
    await request('advance',teacher,{stage:1});
    for(const person of people)await request('vote',person,{choice:'solo'});
    await request('advance',teacher,{stage:2});
    await request('advance',teacher,{stage:3});
    for(const person of people)await request('answer',person,{q1,q2});
    for(const [i,person] of people.entries()){
      const {state}=await request('state',person);
      const solo=state.peers.length===1;
      const target=solo?state.me.id:state.peers.find(peer=>peer.id!==state.me.id).id;
      await request('review',person,{target,q:0,score:2,note:'可以再解释别人不改时本队的收益。'});
      await request('role',person,{role:solo||i===0?'scribe':'host'});
    }
    for(const code of new Set(codes))await request('group',people[codes.indexOf(code)],{q1,q2});
    await request('advance',teacher,{stage:4});
    await request('advance',teacher,{stage:5});
    for(const person of people){
      assert((await request('state',person)).state.me.canExchange);
      await request('quiz',person,{choice:'b'});
      await request('reflection',person,{text:'我会用改选前后的返现检验自己的判断。'});
    }
  }

  const exhibition=(await request('create',{credential:access},{title:'30 人课堂展示'})).session;
  const exhibitionStudents=await Promise.all(Array.from({length:30},async (_,i)=>
    (await request('join',{code:exhibition.code},{name:'展示同学'+i})).session));
  assert.equal((await request('state',exhibition)).state.metrics.enrolled,30);
  for(let start=0;start<exhibitionStudents.length;start+=6){
    const code=String(start).padStart(4,'0');
    await request('team-join',exhibitionStudents[start],{code});
    await Promise.all(exhibitionStudents.slice(start+1,start+6).map(student=>request('team-join',student,{code})));
    await request('team-confirm',exhibitionStudents[start],{ready:true});
  }
  await request('open',exhibition);
  await request('advance',exhibition,{stage:1});
  await Promise.all(exhibitionStudents.map(student=>request('vote',student,{choice:'joint'})));
  const exhibitionState=(await request('state',exhibition)).state;
  assert.equal(exhibitionState.metrics.voted,30);
  assert.equal(exhibitionState.result.teams.length,5);
  assert.equal(exhibitionState.result.total,0);
  assert(exhibitionState.teams.every(team=>team.count===6));
  const refreshed=await Promise.all(exhibitionStudents.map(student=>request('state',student)));
  assert(refreshed.every(({state})=>state.result.total===0&&state.peers.length===6));
});

test('classroom copy is rendered without standalone practice',async ()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert(!html.includes('领蛋并开始演练'));
  assert(!html.includes('模拟教师点名'));
  assert(html.includes('五个小组选了 6、6、2、2、2'));
  assert(html.includes('你来啦<br>让我们一起开始学习吧'));
  assert(html.includes('今天学到了什么？和我分享一下吧！'));
});

test('EdgeOne Data API adapter detects conflicting updates and revalidates before retry',async ()=>{
  const {postgresStore}=await import('../lib/postgres-store.mjs');
  const room=C.createRoom({code:'ABCD0123',names:['森林队','灯塔队']});
  const records=new Map();
  let stagedReads=0, collisions=0, release;
  const readBarrier=new Promise(r=>{release=r;});
  const fakeDataApi=async (url,init)=>{
    assert.equal(url.pathname,'/rest/v1/thinkbuddy_v6_rooms');
    assert.equal(init.headers.apikey,'sk_fixture');
    const filter=url.searchParams, key=filter.get('code')?.slice(3);
    if(init.method==='DELETE')return new Response(null,{status:204});
    if(init.method==='POST'){
      const data=JSON.parse(init.body);
      records.set(data.code,data);
      return new Response(null,{status:204});
    }
    const record=records.get(key);
    if(init.method==='GET'){
      const detached=JSON.parse(JSON.stringify(record||null));
      if(stagedReads<2){
        stagedReads++;
        if(stagedReads===2)release();
        await readBarrier;
      }
      return Response.json(detached?[detached]:[]);
    }
    if('eq.'+record.revision!==filter.get('revision')){
      collisions++;
      return Response.json([]);
    }
    Object.assign(record,JSON.parse(init.body));
    return Response.json([{revision:record.revision}]);
  };
  const storage=postgresStore('https://test.invalid/rest/v1','sk_fixture',{send:fakeDataApi});
  await storage.create(room);
  const add=id=>storage.transact(room.code,r=>{
    C.addMember(r,{id,name:'同学 '+id,team:'t1'});
    return true;
  });
  await Promise.all([add('first'),add('second')]);
  assert.equal(collisions,1);
  assert.equal(Object.keys((await storage.read(room.code)).members).length,2);
});

test('30 simultaneous students join, form five groups, regroup and vote through the EdgeOne storage adapter',async ()=>{
  const {postgresStore}=await import('../lib/postgres-store.mjs');
  const records=new Map();
  let conflicts=0, gate;
  const send=async (url,init)=>{
    const code=url.searchParams.get('code')?.slice(3);
    if(init.method==='DELETE')return new Response(null,{status:204});
    if(init.method==='POST'){
      const row=JSON.parse(init.body);
      records.set(row.code,row);
      return new Response(null,{status:204});
    }
    const row=records.get(code);
    if(init.method==='GET'){
      const snapshot=structuredClone(row);
      if(gate?.remaining>0){
        const batch=gate;
        if(--batch.remaining===0)batch.release();
        await batch.pending;
      }
      await new Promise(resolve=>setTimeout(resolve,10));
      return Response.json(snapshot?[snapshot]:[]);
    }
    await new Promise(resolve=>setTimeout(resolve,10));
    if(url.searchParams.get('revision')!=='eq.'+row.revision){
      conflicts++;
      return Response.json([]);
    }
    Object.assign(row,JSON.parse(init.body));
    return Response.json([{revision:row.revision}]);
  };
  const password='test-30-students-key';
  const handle=roomEndpoint({teacherPassword:password,storage:postgresStore('https://example.invalid','fixture',{send})});
  async function call(action,session={},args={},status=200){
    const response=await handle(new Request('https://example.invalid/api/classroom',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify({action,...session,args})}));
    const payload=await response.json();
    assert.equal(response.status,status,action+' '+(payload.error||''));
    return payload;
  }
  function simultaneous(items,send){
    const {promise,resolve}=Promise.withResolvers();
    gate={remaining:items.length,pending:promise,release:resolve};
    return Promise.all(items.map(send));
  }
  const {access}=await call('teacher-login',{}, {password});
  const {session:teacher}=await call('create',{credential:access},{title:'30 students'});
  const students=await simultaneous(Array.from({length:30},(_,i)=>i),async i=>{
    const {session}=await call('join',{code:teacher.code},{name:'Student '+(i+1)});
    return session;
  });
  assert.equal(new Set(students.map(s=>s.credential)).size,30);
  const groupCode=i=>String(3010+Math.floor(i/6));
  await simultaneous(students,(session,i)=>call('team-join',session,{code:groupCode(i)}));
  let {state}=await call('state',teacher);
  assert.equal(state.metrics.enrolled,30);
  assert.equal(state.metrics.grouped,30);
  assert.equal(state.teams.length,5);
  assert(state.teams.every(team=>team.count===6&&!team.confirmed));
  await call('team-join',students[0],{code:groupCode(6)},409);
  await call('open',teacher,{},409);
  const movers=students.filter((_,i)=>i%6===0);
  await simultaneous(movers,session=>call('team-leave',session));
  await simultaneous(movers,(session,i)=>call('team-join',session,{code:groupCode(((i+1)%5)*6)}));
  const snapshots=await Promise.all(students.map(session=>call('state',session).then(r=>r.state)));
  const leaders=students.filter((_,i)=>snapshots[i].me.teamLead);
  assert.equal(leaders.length,5);
  assert(snapshots.every(s=>s.teams.find(team=>team.id===s.me.team).count===6));
  await simultaneous(leaders,session=>call('team-confirm',session,{ready:true}));
  await call('open',teacher);
  await call('advance',teacher,{stage:1});
  await simultaneous(students,session=>call('vote',session,{choice:'solo'}));
  assert.equal((await call('vote',students[0],{choice:'solo'})).state.me.vote,'solo');
  await call('vote',students[0],{choice:'joint'},409);
  ({state}=await call('settle',teacher));
  assert.equal(state.metrics.enrolled,30);
  assert.equal(state.submitted,30);
  assert(state.result.teams.every(team=>team.points===2));
  assert(conflicts>=29);
});

test('the built online pages support gated teacher entry, student joining, and roster refresh',async t=>{
  const port=await ephemeralPort();
  const password='fixture-only-live-teacher-key';
  const proc=spawn(process.execPath,['scripts/dev.mjs','--lan'],{
    cwd:new URL('../',import.meta.url),
    env:{...process.env,PORT:String(port),TB_HOST:'0.0.0.0',TB_LOCAL_DB:':memory:',TB_TEACHER_PASSWORD:password},
    stdio:['ignore','pipe','pipe']
  });
  t.after(()=>proc.kill());
  await new Promise((resolve,reject)=>{
    proc.stdout.once('data',resolve);
    proc.once('error',reject);
    proc.once('exit',code=>reject(new Error('Local server '+code)));
  });
  const origin='http://127.0.0.1:'+port;
  const html=await fetch(origin).then(res=>res.text());
  const clientCode=html.split('<script>')[1].split('</script>')[0];
  assert(html.includes('认识左栏的三个功能'));
  function client(search='',local=new Map(),request=fetch){
    const box={innerHTML:'',focus(){},classList:{add(){},remove(){}}};
    const session=new Map();
    const cache=map=>({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
    const global={
      assert,password,crypto,TypeError,AbortController,AbortSignal,URLSearchParams,console,
      fetch:(path,options)=>request(new URL(path,origin),options),
      location:{protocol:'http:',search,origin,pathname:'/'},
      setInterval:()=>{},setTimeout:(fn,delay)=>delay<1000?setImmediate(fn):null,clearTimeout:()=>{},Image:class {},
      window:{scrollTo(){}},localStorage:cache(local),sessionStorage:cache(session),
      document:{querySelector:()=>box,querySelectorAll:()=>[],addEventListener(){},body:box}
    };
    const world={};
    runInNewContext(clientCode+'\nworld.run=code=>eval(code);', {...global,world});
    return {run:world.run,box,local};
  }
  assert.deepEqual(await fetch(origin+'/api/classroom').then(r=>r.json()),{ready:true,version:C.version});
  const teacher=client(),b=client();
  await teacher.run('checkClassroom()');
  await teacher.run("action({dataset:{action:'teacher'}})");
  assert(teacher.box.innerHTML.includes('data-form="password"'));
  assert(teacher.box.innerHTML.includes('局域网看启动终端'));
  assert(!teacher.box.innerHTML.includes('创建课程并生成课程码'));
  await teacher.run("teacherGateAction(password)");
  assert(teacher.box.innerHTML.includes('创建课程并生成课程码'));
  await teacher.run("teacherAction('create',{title:'v8.1 教学测试'})");
  const code=teacher.run('teacherData.code');
  assert.match(code,/^[A-F0-9]{8}$/);
  assert(teacher.box.innerHTML.includes('复制学生入课链接'));
  assert.equal(teacher.run('classroomInvite(teacherData.code)'),origin+'/?class='+code);
  const sends={join:[], 'team-join':[]};
  const a=client('?class='+code,new Map(),async (url,options)=>{
    const body=options?.body&&JSON.parse(options.body);
    const tracked=sends[body?.action];
    if(!tracked)return fetch(url,options);
    tracked.push(options.body);
    if(tracked.length>1)return fetch(url,options);
    if(body.action==='team-join')return Response.json({error:'Temporary service outage'},{status:503});
    const response=await fetch(url,options);
    assert.equal(response.status,200);
    await response.text();
    throw new TypeError('The first successful response was lost');
  });
  await a.run('checkClassroom()');
  assert(a.box.innerHTML.includes('领蛋并加入班级')&&a.box.innerHTML.includes('value="'+code+'"'));
  for(const [client,nick] of [[a,'同学甲'],[b,'同学乙']]){
    await client.run("localForm.nickname='"+nick+"';localForm.code='"+code+"';serverReady=true;join()");
    assert(client.box.innerHTML.includes('4 位数字小组码'));
  }
  await teacher.run('sync(true)');
  assert(teacher.box.innerHTML.includes('待分组 2 人')&&teacher.box.innerHTML.includes('同学甲、同学乙'));
  await a.run("localForm.groupCode='0123';action({dataset:{action:'team-join'}})");
  await b.run("localForm.groupCode='0123';action({dataset:{action:'team-join'}})");
  const team=a.run('studentData.me.team');
  assert.equal(b.run('studentData.me.team'),team);
  for(const bodies of Object.values(sends)){
    assert.equal(bodies.length,2);
    assert.equal(bodies[0],bodies[1]);
  }
  a.run("view='class';render()");
  assert(a.box.innerHTML.includes('等待老师开始'));
  a.run("view='team';render()");
  await a.run('sync(true)');
  assert(a.box.innerHTML.includes('同学乙'));
  await a.run("s.drafts['team-chat-"+team+"']='我们先一起比较收益吧';action({dataset:{action:'team-chat'}})");
  await b.run('sync(true)');
  assert(b.box.innerHTML.includes('我们先一起比较收益吧'));
  await teacher.run("teacherPanel='observe';sync(true)");
  assert(teacher.box.innerHTML.includes('0123 组 · 2 人'));
  assert(teacher.box.innerHTML.includes('完成分组'));
  assert(!teacher.box.innerHTML.includes('我们先一起比较收益吧'));
  assert(!teacher.box.innerHTML.includes('保存观察'));
  await a.run("action({dataset:{action:'team-confirm'}})");
  await teacher.run("teacherPanel='control';sync(true)");
  assert(teacher.run('teacherData.readyToOpen'));
  await teacher.run("action({dataset:{action:'teacher-open'}})");
  await a.run('sync(true)');
  assert(a.box.innerHTML.includes('进入课堂导学'));
  a.run("s.guide=2;view='class';render()");
  assert(a.box.innerHTML.includes('等老师开放下一阶段'));
  await a.run("action({dataset:{action:'language'}})");
  assert(a.box.innerHTML.includes('Waiting for your teacher to unlock the next stage'));
  assert(a.run("localized(judgmentDemo())").includes('How can you test for a Nash equilibrium?'));
  assert(a.run("localized(judgmentDemo())").includes('Five groups choose 6, 6, 2, 2 and 2.'));
  assert(a.run("localized(userText('理解题'))").includes('理解题'));
  assert.match(a.run("localized(errors.call(null) + statusCard('记录员请先完成一次有理由的互评。'))"),/recorder must submit one peer review/);
  assert.match(a.run("localized(textFor('有两组选加 6 分时，这两组得 0 分。第一组可以改拿 2 分。',true))"),/both earn 0/);
  assert.match(a.run("localized(recordsMarkup([['个人理解题','理解题原文']]))"),/My understanding check[\s\S]*理解题原文/);
  await teacher.run("action({dataset:{action:'language'}})");
  assert.match(teacher.box.innerHTML,/Class progress/);
  const pages=a.run("[guidePage(),roundPage(studentData),judgmentDemo(),independentPage(studentData),discussionPage(studentData),exchangePage(studentData),reflectionPage(studentData),summaryPage(),houseView(),recordView()].map(localized)");
  for(const html of pages)assert.doesNotMatch(html.replace(/<span translate="no">.*?<\/span>/gs,''),/\p{Script=Han}/u);
  await a.run("action({dataset:{action:'language'}})");
  const soloPage=a.run('independentPage(studentData)');
  assert(soloPage.indexOf('作答提示与 AI 引导')<soloPage.indexOf('上一阶段'));
  assert(soloPage.includes('思考提示')&&soloPage.includes('aria-label="加分规则"'));
  await teacher.run("teacherAction('advance',{stage:1})");
  await a.run("studentAction('vote',{choice:'solo'})");
  await b.run("studentAction('vote',{choice:'solo'})");
  await teacher.run("teacherAction('settle')");
  await a.run('sync(true)');
  a.run("s.resultSeen=true;applyState(studentData);s.inventory.berry=1;persist()");
  assert.equal(a.run('s.coins'),2);
  const refreshed=client('?class='+code,a.local);
  assert.equal(refreshed.run('s.coins'),2);
  await refreshed.run('sync(true)');
  while(refreshed.run('polling'))await new Promise(resolve=>setImmediate(resolve));
  const member=refreshed.run('studentData.me.id');
  await refreshed.run("action({dataset:{action:'reset'}})");
  assert.equal(refreshed.run('s.coins'),0);
  assert.equal(refreshed.run('s.ledger.length'),0);
  assert.equal(refreshed.run('s.inventory.berry'),1);
  await refreshed.run("serverReady=true;join()");
  assert.equal(refreshed.run('studentData.me.id'),member);
  refreshed.run('s.resultSeen=true;applyState(studentData)');
  assert.equal(refreshed.run('s.coins'),0);
  await teacher.run('sync(true)');
  assert.equal(teacher.run('teacherData.metrics.enrolled'),2);
  await teacher.run("teacherAction('create',{title:'另一场课堂'})");
  const newCode=teacher.run('teacherData.code');
  await refreshed.run("action({dataset:{action:'reset'}})");
  await refreshed.run("localForm.code='"+newCode+"';join()");
  assert.equal(refreshed.run('s.coins'),0);
  assert.equal(refreshed.run('studentData.code'),newCode);
  assert.equal(refreshed.run('s.inventory.berry'),1);
  await b.run("action({dataset:{action:'teacher'}})");
  assert(b.box.innerHTML.includes('data-form="password"'));
  assert(!b.box.innerHTML.includes('教师控制台'));
});
