import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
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
  assert.equal(C.pointsFor('joint',1),1);
  assert.equal(C.pointsFor('joint',2),5);
  assert.equal(C.pointsFor('solo',0),3);
  for(const [stable,expected] of [[['solo','solo','solo'],true],[['joint','joint','joint'],true],[['joint','solo','solo'],false],[['joint','joint','solo'],false]]){
    const n=stable.filter(s=>s==='joint').length;
    const check=stable.every(s=>C.pointsFor(s,n)>=C.pointsFor(s==='solo'?'joint':'solo',n+(s==='solo'?1:-1)));
    assert.equal(check,expected);
  }
});
test('roles cover 3 to 6 people and reserve all three required jobs',()=>{
  for(const jobs of [['host','scribe','voice'],['host','scribe','voice','challenge'],['host','scribe','voice','challenge','time'],['host','scribe','voice','challenge','time','voice']]){
    const r=C.createRoom({code:'F000BEA7',names:['甲队','乙队']});
    for(const [i] of jobs.entries()){const id='m'+i;C.addMember(r,{id,name:'甲'+i,team:'t1'});Object.assign(r.members[id],{answers:[q1,q2],vote:'solo'});}
    r.phase='settled';
    for(const [i,role] of jobs.entries())C.updateStudent(r,r.members['m'+i],'role',{role});
    assert.equal(Object.values(r.members).filter(m=>m.role==='voice').length,jobs.length===6?2:1);
    assert.throws(()=>C.updateStudent(r,r.members.m0,'role',{role:'scribe'}));
    C.updateStudent(r,r.members.m0,'role',{role:''});
    assert.equal(r.members.m0.role,null);
  }
  const r=C.createRoom({code:'C000BEA7',names:['甲队','乙队']});
  for(let i=0;i<4;i++){const id='m'+i;C.addMember(r,{id,name:'甲'+i,team:'t1'});Object.assign(r.members[id],{answers:[q1,q2],vote:'solo'});}
  r.phase='settled';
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
  for(const [index,name] of ['甲队','乙队','丙队'].entries()){
    const captain=(await request('team-create',students[index*3],{name})).state;
    const team=captain.me.team;
    for(let peer=1;peer<=2;peer++)await request('team-join',students[index*3+peer],{team});
  }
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
  assert.deepEqual(s0.result.teams.map(x=>[x.key,x.points,x.xp]),[['win',5,3],['win',5,3],['draw',3,2]]);
  assert.equal((await request('settle',teacher)).state.result.total,13);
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
  const exhibition=(await request('create',{credential:access},{title:'30 人课堂展示'})).session;
  const exhibitionStudents=await Promise.all(Array.from({length:30},async (_,i)=>
    (await request('join',{code:exhibition.code},{name:'展示同学'+i})).session));
  assert.equal((await request('state',exhibition)).state.metrics.enrolled,30);
  for(let start=0;start<exhibitionStudents.length;start+=6){
    const team=(await request('team-create',exhibitionStudents[start],{name:'展示组'+(start/6+1)})).state.me.team;
    await Promise.all(exhibitionStudents.slice(start+1,start+6).map(student=>request('team-join',student,{team})));
  }
  await request('open',exhibition);
  await Promise.all(exhibitionStudents.map(student=>request('vote',student,{choice:'joint'})));
  const exhibitionState=(await request('state',exhibition)).state;
  assert.equal(exhibitionState.metrics.voted,30);
  assert.equal(exhibitionState.result.teams.length,5);
  assert.equal(exhibitionState.result.total,25);
  assert(exhibitionState.teams.every(team=>team.count===6));
  const refreshed=await Promise.all(exhibitionStudents.map(student=>request('state',student)));
  assert(refreshed.every(({state})=>state.result.total===25&&state.peers.length===6));
});

test('standalone UI runs through the learner flow and preserves v5 pet progress',async ()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const js=html.split('<script>')[1].split('</script>')[0];
  const sandbox={assert,q1,q2,crypto,URLSearchParams,console,location:{protocol:'file:'},
    setInterval:()=>{},setTimeout:()=>{},clearTimeout:()=>{},Image:class {},
    window:{scrollTo:()=>{}},sessionStorage:{getItem:()=>null}};
  const legacy={joined:true,nickname:'体验者',petName:'云朵',pet:'sheep',coins:7,sat:2,growth:2,initial:'此前的想法'};
  const stored=new Map([['thinkbuddy-v2.0',JSON.stringify(legacy)]]);
  sandbox.localStorage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
  const blank={innerHTML:'',focus(){},classList:{add(){},remove(){}}};
  sandbox.document={querySelector:()=>blank,querySelectorAll:()=>[],addEventListener:()=>{},body:blank};
  await runInNewContext(js+`
    (async()=>{
      assert.equal(s.coins,7);
      assert.equal(s.growth,2);
      assert(s.legacy.some(([,text])=>text==='此前的想法'));
      s={...clone(learnerDefault)};
      pick='cat';localForm.nickname='体验者';localForm.petName='花花';
      assert(welcome().includes('领蛋并开始演练'));
      serverReady=false;
      await action({dataset:{action:'mode',value:'class'}});
      assert(welcome().includes('联网班级暂不可用')&&!welcome().includes('查找班级'));
      await action({dataset:{action:'practice-start'}});
      assert(s.mode==='practice');
      assert(s.joined&&s.growth===0&&s.maxUnlocked===0);
      const simulate=(actionName,value='')=>action({dataset:{action:actionName,value}});
      assert.equal(view,'team');
      assert(teamView().includes('示例 · 小岚')&&teamView().includes('示例 · 阿沐'));
      assert(teamView().includes('花花')&&teamView().includes('组内留言'));
      s.drafts['team-chat-t1']='我想比较两种收益';
      await simulate('team-chat');
      assert(teamView().includes('已发给同组队友')&&teamView().includes('我想比较两种收益'));
      assert.equal(load(KEY,{}).practiceRoom.chat.t1[0].text,'我想比较两种收益');
      await simulate('nav','class');
      assert(classView().includes('我的小组 · 3 人'));
      for(let i=0;i<3;i++)await simulate('guide-next');
      await simulate('guide-complete');
      assert(s.stage===1&&s.growth===0);
      assert.match(petCard(),/petstage[^]*data-pet-speech[^]*petart/);
      assert(classView().includes('去小屋'));
      await simulate('vote','joint');
      assert(s.growth===1&&s.coins===0);
      await simulate('round-read');
      assert(s.growth===2&&s.coins===5);
      const coinBefore=s.coins;
      await simulate('round-read');
      assert.equal(s.coins,coinBefore);
      await simulate('step-next');
      s.drafts.own0='111';
      s.drafts.own1=q2;
      await simulate('answer');
      assert(s.maxUnlocked===2&&lastError.includes('理解题'));
      s.drafts.own0=q1;
      assert(independentPage(currentInfo()).includes('给你的作答提示'));
      assert(independentPage(currentInfo()).includes('买食物或装备'));
      await simulate('answer');
      assert.equal(answerIndex,1);
      assert(currentInfo().me.answerParts[0]===q1&&!currentInfo().me.answers);
      await simulate('answer');
      assert.equal(s.maxUnlocked,3);
      await simulate('step-next');
      s.drafts['review-ys-0']='这份答案可以多写一个稳定结果的理由。';
      localForm.score=2;
      await simulate('review','ys');
      await simulate('role','host');
      await simulate('sample-group');
      assert.equal(s.maxUnlocked,4);
      await simulate('step-next');
      s.drafts.post0=q1;
      await simulate('post');
      await simulate('hand');
      assert(currentInfo().me.hand&&currentInfo().posts.some(post=>post.author==='practice'));
      assert(exchangePage(currentInfo()).includes('去做应用检验'));
      assert(exchangePage(currentInfo()).includes('示例 · 阿竹'));
      await simulate('practice-select');
      assert(currentInfo().me.selected&&!currentInfo().me.hand);
      await simulate('exchange-tab','2');
      await simulate('quiz','a');
      assert(!s.completed[4]&&exchangePage(currentInfo()).includes('答错可以重试'));
      await simulate('quiz','b');
      assert(exchangePage(currentInfo()).includes('进入学习感悟'));
      await simulate('step-next');
      s.drafts.reflection='111';
      await simulate('reflection');
      assert.equal(s.maxUnlocked,5);
      s.drafts.reflection='我知道怎样用收益来检验有没有队伍想独自换方案了。';
      await simulate('reflection');
      await simulate('step-next');
      assert.equal(s.stage,6);
      assert(archiveRows().length>=6);
      viewSelect('house');
      assert(houseView().includes('我的背包')&&houseView().includes('data-pet-speech'));
      await simulate('teacher');
      assert(view==='teacher-demo'&&teacherDemo().includes('教学安排'));
      assert(!teacherDemo().includes('创建课程并生成课程码'));
      await simulate('teacher-tab','1');
      assert(teacherDemo().includes('示例课程名单')&&teacherDemo().includes('随机抽选一位'));
      await simulate('teacher-select','demo-1');
      assert(teacherDemo().includes('示例点名已完成')&&demoRoom.selected['demo-1']);
      await simulate('teacher-tab','2');
      assert(teacherDemo().includes('应用检验已作答 1 人'));
      assert(teacherDemo().includes('已被点名'));
    })();
  `,sandbox);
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
  function client(search=''){
    const box={innerHTML:'',focus(){},classList:{add(){},remove(){}}};
    const local=new Map(),session=new Map();
    const cache=map=>({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
    const global={
      assert,password,crypto,AbortController,AbortSignal,URLSearchParams,console,
      fetch:(path,options)=>fetch(new URL(path,origin),options),
      location:{protocol:'http:',search,origin,pathname:'/'},
      setInterval:()=>{},setTimeout:()=>{},clearTimeout:()=>{},Image:class {},
      window:{scrollTo(){}},localStorage:cache(local),sessionStorage:cache(session),
      document:{querySelector:()=>box,querySelectorAll:()=>[],addEventListener(){},body:box}
    };
    const world={};
    runInNewContext(clientCode+'\nworld.run=code=>eval(code);', {...global,world});
    return {run:world.run,box};
  }
  assert.deepEqual(await fetch(origin+'/api/classroom').then(r=>r.json()),{ready:true,version:'6.4'});
  const teacher=client(),b=client();
  await teacher.run('checkClassroom()');
  await teacher.run("action({dataset:{action:'teacher'}})");
  assert(teacher.box.innerHTML.includes('验证教师身份'));
  assert(teacher.box.innerHTML.includes('局域网联调时看启动终端'));
  assert(!teacher.box.innerHTML.includes('创建课程并生成课程码'));
  await teacher.run("teacherGateAction(password)");
  assert(teacher.box.innerHTML.includes('创建课程并生成课程码'));
  await teacher.run("teacherAction('create',{title:'v6.4 教学测试'})");
  const code=teacher.run('teacherData.code');
  assert.match(code,/^[A-F0-9]{8}$/);
  assert(teacher.box.innerHTML.includes('复制学生入课链接'));
  assert.equal(teacher.run('classroomInvite(teacherData.code)'),origin+'/?class='+code);
  const a=client('?class='+code);
  await a.run('checkClassroom()');
  assert(a.box.innerHTML.includes('领蛋并加入班级')&&a.box.innerHTML.includes('value="'+code+'"'));
  for(const [client,nick] of [[a,'同学甲'],[b,'同学乙']]){
    await client.run("localForm.nickname='"+nick+"';localForm.code='"+code+"';modeChoice='class';serverReady=true;join()");
    assert(client.box.innerHTML.includes('建立并加入小组'));
  }
  await teacher.run('sync(true)');
  assert(teacher.box.innerHTML.includes('待分组 2 人')&&teacher.box.innerHTML.includes('同学甲、同学乙'));
  await a.run("localForm.newTeam='山茶队';action({dataset:{action:'team-create'}})");
  await b.run('sync(true)');
  const team=a.run('studentData.me.team');
  await b.run("action({dataset:{action:'team-join',value:'"+team+"'}})");
  await a.run('sync(true)');
  assert(a.box.innerHTML.includes('同学乙'));
  await a.run("s.drafts['team-chat-"+team+"']='我们先一起比较收益吧';action({dataset:{action:'team-chat'}})");
  await b.run('sync(true)');
  assert(b.box.innerHTML.includes('我们先一起比较收益吧'));
  await teacher.run("teacherPanel='observe';sync(true)");
  assert(teacher.box.innerHTML.includes('山茶队 · 2 人'));
  assert(teacher.box.innerHTML.includes('完成分组'));
  assert(!teacher.box.innerHTML.includes('我们先一起比较收益吧'));
  assert(!teacher.box.innerHTML.includes('保存观察'));
  await b.run("action({dataset:{action:'teacher'}})");
  assert(b.box.innerHTML.includes('验证教师身份'));
  assert(!b.box.innerHTML.includes('教师控制台'));
});
