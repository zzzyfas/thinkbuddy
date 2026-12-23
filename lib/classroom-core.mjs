export const Classroom = (() => {
  const version = '8.1.2';
  const choices = {joint:'加 6 分', solo:'加 2 分'};
  const outcomes = {
    win:{label:'生效 · 只有 1 个小组选加 6 分', points:6, xp:3},
    draw:{label:'固定加 2 分', points:2, xp:2},
    loss:{label:'未生效 · 至少 2 个小组选加 6 分', points:0, xp:1}
  };
  const questions = [{"name": "理解题", "title": "五个小组选了 6、6、2、2、2，原来的结果是纳什均衡吗？", "help": "其他小组不变。看第一组单独改选 2 分后实际得几分，用改选前后的得分解释你们的判断。"}, {"name": "思辨题", "title": "三个小组选加 6 分、两个小组选加 2 分，原来的结果是纳什均衡吗？", "help": "其他小组保持不变。先看：只有一个选加 6 分的小组改选加 2 分，大家能拿到加分吗？再看：有两个小组同时改选呢？比较改选前后每个小组各得几分，判断原来的结果是不是纳什均衡，并简要说明理由。分数规则保持一致。"}];
  const roleNames = {host:'主持人',scribe:'记录员',voice:'自由讨论者',challenge:'质疑者',time:'计时者'};
  const roleHints = {host:'邀请每个人说一条理由',scribe:'汇总、检验并提交两题共答',voice:'用数据或例子补充一个观点',challenge:'检查有没有遗漏反例',time:'提醒讨论用时和提交节点'};
  const quiz = {"title": "五个小组都选了“加 2 分”，每个小组都能加 2 分。下面哪一项正确检验了现在的结果？", "options": [["a", "每个小组都能加 2 分，没有小组吃亏，所以现在的结果就是均衡。"], ["b", "任意一个小组单独改选“加 6 分”，它就是唯一选“加 6 分”的小组，能加 6 分，比 2 分多；有小组单独改选能多得分，所以现在的结果不是均衡。"], ["c", "任意一个小组单独改选“加 6 分”，就变成两个小组选“加 6 分”，都只能加 0 分，所以现在的结果是均衡。"]], "correct": "b", "explain": "任意一组独自改选加 6 分后，只有这一组选择加 6 分。它的得分从 2 分升到 6 分。"};
  const steps = [
    ['功能导览和概念','约 3 分钟','说明几个入口，再用最佳回应讲清纳什均衡。'],
    ['加分策略回合','约 3 分钟','请学生各自投票，系统多数汇总、自动结算。'],
    ['判断演示与独立思考','约 3 分钟','每人保留两题的判断与理由，卡住时可看参考卡。'],
    ['小组互评与讨论','约 5 分钟','先评一位组员，再分角色。记录员提交全组共答。'],
    ['课堂交流','约 4 分钟','发布两题相关见解，邀请举手同学分享并做应用检验。'],
    ['收获和总结','约 2 分钟','每人记录一个收获，回看初答、小组答案和宠物成长。']
  ];

  class ClassroomError extends Error {
    constructor(message,status=400) {super(message);this.status=status;}
  }
  function ensure(ok,message,status){if(!ok)throw new ClassroomError(message,status);}
  function clean(value,max=450){return typeof value==='string'?value.normalize('NFC').trim().slice(0,max):'';}
  function inputError(value, kind='answer') {
    const text=clean(value).normalize('NFKC');
    const compact=text.replace(/[\s\p{P}\p{S}]/gu,'');
    const letters=(compact.match(/\p{L}/gu)||[]).length;
    if(!text||/^(?:idk|i don.t know|i don’t know|not sure|no idea|test|placeholder|yes|no)$/i.test(text)||/^(?:知道了|不知道|没想法|随便填|没有想法|不会|测试|待补充|占位|随便|还没想好|不知道怎么回答|同意|不错|很好|是|否)$/u.test(compact)) {
      return ({
        review:'请写一条能帮助同学修改的建议，例如「补上改选后的分数」。',
        reflection:'请写一个具体收获或疑问，例如「我现在会比较换策略前后的收益」。',
        reason:'请补一句你的依据。可以写你比较了什么、观察到了什么，或具体哪里还不确定。'
      })[kind]||'请补上一句自己的解释，再保存。';
    }
    if(letters<2||new Set(compact.toLowerCase()).size<3||/^(.{1,3})(?:\1){2,}$/iu.test(compact)) {
      return '请写几个有意义的词或一句短话，例如「另一方案的收益更低」。';
    }
    const quoted=questions.some(q=>[q.title,q.help].some(prompt=>
      clean(prompt).normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'')===compact));
    return quoted?'请用自己的话说明判断或疑问。':'';
  }

  function validateAnswer(q,value) {
    ensure(q===0||q===1,'请选择理解题或思辨题。');
    const answer=clean(value), error=inputError(answer,'reason');
    ensure(!error,questions[q].name+'：'+error);
    return answer;
  }
  function validatePair(args) {
    const answers=[validateAnswer(0,args.q1),validateAnswer(1,args.q2)];
    ensure(answers[0]!==answers[1],'请分别写两题的理由，或说明各自的疑问。');
    return answers;
  }
  function updatePair(previous,args) {
    if(args.q===undefined)return validatePair(args);
    const q=Number(args.q),parts=[previous?.[0]||'',previous?.[1]||''];
    parts[q]=validateAnswer(q,args.text);
    ensure(!parts[0]||parts[0]!==parts[1],'请分别写两题的理由，或说明各自的疑问。');
    return parts;
  }

  function petProfile(raw) {
    const source=raw&&typeof raw==='object'?raw:{};
    const species=['dragon','sheep','dog','cat'].includes(source.species)?source.species:'dragon';
    const growth=[0,1,2,3].includes(source.growth)?source.growth:0;
    return {species,name:clean(source.name,12)||'小伙伴',growth,hungry:growth>=2&&source.hungry===true};
  }
  function teamsOf(names){return names.map((name,i)=>({id:'t'+(i+1),name}));}
  function createRoom({code,title,names=[],teacherHash,now=Date.now()}) {
    const teams=names.map(n=>clean(n,18));
    ensure(teams.length<=48&&teams.every(Boolean),'请填写有效的队伍名称，最多 48 队。');
    ensure(new Set(teams.map(n=>n.toLowerCase())).size===teams.length,'队伍名称不能重复。');
    return {code,title:clean(title,30)||'小组加分游戏',teacherHash,createdAt:now,
      expiresAt:now+8*3600000, phase:'lobby',lessonStage:0,teams:teamsOf(teams),nextTeam:teams.length+1,members:{},result:null,group:{},groupParts:{},
      reviews:{},posts:{},likes:{},reflectionPosts:{},reflectionLikes:{},chat:{},selected:{},observations:{}};
  }
  function publicRoom(room,teacher=false,student=null) {
    const roster=Object.values(room.members);
    return {code:room.code,title:room.title,phase:room.phase,lessonStage:room.lessonStage??6,enrolled:roster.filter(m=>!m.bot).length,
      submitted:roster.filter(m=>!m.bot&&m.vote).length,teams:room.teams.map(team=>({
        id:team.id,name:team.name,confirmed:!!team.confirmed,count:roster.filter(m=>m.team===team.id).length,
        ...((teacher||student?.team===team.id)&&team.code?{code:team.code}:{})
      }))};
  }
  function addMember(room,{id,tokenHash,name,team=null,pet}) {
    ensure(room.phase==='lobby','本轮已开场，名单已锁定。请向老师索取下一场课程码。',409);
    ensure(Object.keys(room.members).length<48,'课程人数已满。',409);
    const label=clean(name,16);
    ensure(label&&/[\p{L}\p{N}]/u.test(label),'请填一个课堂昵称。');
    if(team!==null){
      ensure(room.teams.some(t=>t.id===team),'请选择这个班级里的队伍。');
      const peers=Object.values(room.members).filter(m=>m.team===team);
      ensure(peers.length<6,'这一队已有 6 人，请选其他队。',409);
      room.teams.find(t=>t.id===team).confirmed=false;
      ensure(!peers.some(m=>m.name.toLowerCase()===label.toLowerCase()),'同一队已有这个昵称，请加一个好辨认的后缀。');
    }
    room.members[id]={id,tokenHash,name:label,team,pet:petProfile(pet),vote:null,
      answers:null,answerParts:null,role:null,hand:false,quiz:null,reflection:null};
    return room.members[id];
  }
  function newTeam(room,name,attributes={}) {
    const next=room.nextTeam||Math.max(0,...room.teams.map(team=>Number(team.id.slice(1))||0))+1;
    const team={id:'t'+next,name,...attributes};
    room.nextTeam=next+1;
    room.teams.push(team);
    return team;
  }
  function teamLeader(room,team) {
    return Object.values(room.members).find(member=>member.team===team.id&&member.id===team.leader)
      ||Object.values(room.members).find(member=>member.team===team.id&&!member.bot);
  }
  function changeTeam(room,m,action,args){
    ensure(room.phase==='lobby','策略投票已开放，名单已锁定。',409);
    const prior=room.teams.find(team=>team.id===m.team);
    if(action==='team-confirm'){
      ensure(prior&&teamLeader(room,prior)?.id===m.id,'请由小组发起人确认成员到齐。',403);
      prior.confirmed=args.ready===true;
      return;
    }
    if(action==='team-leave'){
      if(!prior)return;
      m.team=null;
    }else{
      const code=typeof args.code==='string'?args.code.trim():'';
      ensure(/^[0-9]{4}$/.test(code),'请输入 4 位数字小组码。');
      let team=room.teams.find(team=>team.code===code);
      if(team?.id===m.team)return;
      if(!team){
        ensure(room.teams.length<48||prior?.studentCreated&&teamMembers(room,m).length===1,'课程最多设置 48 个小组。',409);
        team=newTeam(room,code+' 组',{code,studentCreated:true});
      }
      const peers=Object.values(room.members).filter(peer=>peer.team===team.id);
      ensure(peers.length<6,'这组已有 6 人，请使用其他小组码。',409);
      ensure(!peers.some(peer=>peer.name.toLowerCase()===m.name.toLowerCase()),'组内已有这个昵称，请联系老师。',409);
      team.confirmed=false;
      team.leader=teamLeader(room,team)?.id||m.id;
      m.team=team.id;
    }
    if(prior){
      prior.confirmed=false;
      prior.leader=teamLeader(room,prior)?.id||null;
      if(prior.studentCreated&&!Object.values(room.members).some(peer=>peer.team===prior.id)){
        room.teams=room.teams.filter(team=>team.id!==prior.id);
        if(room.chat)delete room.chat[prior.id];
      }
    }
  }
  function classReadiness(room) {
    const students=Object.values(room.members).filter(member=>!member.bot);
    const occupied=new Set(students.map(member=>member.team).filter(Boolean));
    return {
      ungrouped:students.filter(member=>!occupied.has(member.team)).length,
      pending:room.teams.filter(team=>occupied.has(team.id)&&!team.confirmed).length,
      students:students.length
    };
  }
  function prepareTeams(room,botChoice,useBots) {
    const roster=Object.values(room.members);
    const count=id=>roster.filter(member=>member.team===id).length;
    room.teams=room.teams.filter(team=>count(team.id)>0);
    if(!useBots)return;
    if(room.teams.length===1)newTeam(room,'陪练小队',{botOnly:true});
    room.botChoice=botChoice==='joint'?'joint':'solo';
    for(const team of room.teams){
      const people=count(team.id);
      for(let i=people;i<3;i++){
        const id='bot-'+team.id+'-'+i;
        room.members[id]={id,bot:true,name:'机器人陪练 '+(i-people+1),team:team.id,pet:petProfile(),vote:null,
          answers:null,answerParts:null,role:null,hand:false,quiz:null,reflection:null};
      }
    }
  }
  function castBotVotes(room){
    for(const team of room.teams){
      const members=Object.values(room.members).filter(m=>m.team===team.id);
      const people=members.filter(m=>!m.bot);
      const joint=people.filter(m=>m.vote==='joint').length;
      const solo=people.filter(m=>m.vote==='solo').length;
      const choice=people.length===0?room.botChoice:joint+solo===0?null:joint>solo?'joint':'solo';
      for(const bot of members.filter(m=>m.bot))bot.vote=choice;
    }
  }
  const botPair=[
    '有两组选加 6 分时，这两组得 0 分。第一组可以改拿 2 分。',
    '三个组选加 6 分时，只改一组会剩两组选加 6 分。改两组后，五组都有加分。'
  ];
  function tally(room) {
    return room.teams.map(team=>{
      const members=Object.values(room.members).filter(m=>m.team===team.id);
      const joint=members.filter(m=>m.vote==='joint').length;
      const solo=members.filter(m=>m.vote==='solo').length;
      return {id:team.id,name:team.name,members:members.length,joint,solo,votes:joint+solo,
        choice:joint+solo===0?null:joint>solo?'joint':'solo'};
    });
  }
  function pointsFor(choice,jointCount) {
    if(choice==='solo')return outcomes.draw.points;
    if(choice==='joint')return jointCount===1?outcomes.win.points:outcomes.loss.points;
    return 0;
  }
  function settle(room) {
    if(room.result)return room.result;
    ensure(room.phase==='voting','请先开放策略投票。',409);
    castBotVotes(room);
    const totals=tally(room);
    ensure(totals.some(t=>t.choice),'至少一队投票后才能结算。',409);
    const jointCount=totals.filter(t=>t.choice==='joint').length;
    const teams=totals.map(t=>{
      const points=pointsFor(t.choice,jointCount);
      const key=!t.choice?'absent':points===6?'win':points===2?'draw':'loss';
      return {...t,points,key,xp:outcomes[key]?.xp||0};
    });
    room.result={jointCount,teams,total:teams.reduce((sum,t)=>sum+t.points,0)};
    room.phase='settled';
    for(const member of Object.values(room.members))if(member.bot){member.answers=botPair.slice();member.pet.growth=2;}
    return room.result;
  }
  function teamMembers(room,student) {
    return student.team?Object.values(room.members).filter(m=>m.team===student.team):[];
  }
  function allowedRoles(size) {
    if(size===1)return ['scribe'];
    if(size===2)return ['host','scribe'];
    if(size===3)return ['host','scribe','voice'];
    return ['host','scribe','voice','challenge','time'];
  }
  function roleCapacity(size,role){return role==='voice'&&size===6?2:1;}
  function chooseRole(room,m,role) {
    const members=teamMembers(room,m);
    if(!role){m.role=null;return;}
    ensure(allowedRoles(members.length).includes(role),'这个角色不适用于当前队伍。');
    const others=members.filter(x=>x.id!==m.id);
    ensure(others.filter(x=>x.role===role).length<roleCapacity(members.length,role),'该角色刚被队友选走，请刷新后重新选择。',409);
    const allRoles=others.map(x=>x.role).concat(role);
    const missing=allowedRoles(Math.min(members.length,3)).filter(r=>!allRoles.includes(r)).length;
    ensure(allRoles.filter(r=>!r).length>=missing,'请为还未分配的主持人、记录员和自由讨论者保留席位。',409);
    m.role=role;
  }
  function reviewKey(student,target){return student+'_'+target;}
  function ownReviews(room,id){return Object.values(room.reviews).filter(r=>r.author===id);}
  function discussionReady(room,m){return Boolean(m.answers&&ownReviews(room,m.id).length&&m.role&&room.group[m.team]);}

  const authorOf=post=>post.author||post.id;
  function updateStudent(room,m,action,args) {
    if(action==='team-join'||action==='team-leave'||action==='team-confirm'){
      changeTeam(room,m,action,args);return;
    }
    if(action==='pet-profile'){m.pet=petProfile(args);return;}
    if(action==='team-chat'){
      ensure(m.team,'加入小组后就能给队友留言。',409);
      const text=clean(args.text,180);
      ensure(text.length>=1,'请先写一条留言。');
      const clientId=clean(args.id,36);
      ensure(/^[a-zA-Z0-9_-]{12,36}$/.test(clientId),'消息标识已失效，请重试。');
      room.chat||={};
      const messages=room.chat[m.team]||[];
      const id=m.id+'_'+clientId;
      if(!messages.some(msg=>msg.id===id))room.chat[m.team]=[...messages,{id,author:m.id,name:m.name,text}].slice(-50);
      return;
    }
    if(action==='vote') {
      ensure((room.lessonStage??6)>=1,'请等老师开放下一阶段。',409);
      if(room.phase==='settled'&&m.vote&&m.vote===args.choice)return;
      ensure(room.phase==='voting'&&m.team,'请先加入小组，等老师开放投票。',409);
      ensure(Object.hasOwn(choices,args.choice),'请选择一种加分方式。');
      m.vote=args.choice;
      const roster=Object.values(room.members);
      if(roster.every(x=>x.bot||x.vote))settle(room);
      return;
    }
    if(action==='catchup') {
      ensure(room.phase==='settled'&&!m.vote,'补学仅供错过投票的同学使用。',409);
      ensure(Number(args.points)===6,'请再看一遍规则。只有本组选加 6 分，实际能加几分？');
      m.catchup=true;
      return;
    }
    ensure(room.phase==='settled'&&(m.vote||m.catchup),'等本局结算，或完成补学后再继续。',409);
    const requiredStage={answer:2,review:3,role:3,group:3,post:4,'post-draft':4,like:4,hand:4,quiz:4,reflection:5,'reflection-post':5,'reflection-like':5}[action];
    ensure((room.lessonStage??6)>=requiredStage,'请等老师开放下一阶段。',409);
    if(action==='answer'){
      m.answerParts=updatePair(m.answerParts||m.answers,args);
      m.answers=m.answerParts.every(Boolean)?m.answerParts.slice():null;
      return;
    }
    ensure(m.answers,'请先提交两道个人初答。',409);
    if(action==='review'){
      const target=room.members[args.target];
      const solo=teamMembers(room,m).length===1;
      ensure(target?.team===m.team&&(solo?target.id===m.id:target.id!==m.id)&&target.answers,
        solo?'请先保存自己的两道初答。':'请选择已提交初答的其他组员。');
      const score=Number(args.score);
      ensure([1,2,3].includes(score),'请选一个符合答案表现的等级。');
      const note=clean(args.note,300),err=inputError(note,'review');
      ensure(!err,err);
      const q=Number(args.q);
      ensure(q===0||q===1,'请选择你正在点评的问题。');
      const key=reviewKey(m.id,target.id);
      room.reviews[key]={author:m.id,target:target.id,q,score,note};
      return;
    }
    if(action==='role'){
      const members=teamMembers(room,m);
      const bots=members.filter(p=>p.bot);
      for(const bot of bots)bot.role=null;
      chooseRole(room,m,clean(args.role,18));
      if(members.filter(p=>!p.bot).every(p=>p.role)){
        const missing=['host','scribe','voice'].filter(role=>!members.some(p=>p.role===role));
        bots.forEach((bot,i)=>{bot.role=missing[i]||'voice';});
        if(bots.some(bot=>bot.role==='scribe')&&!room.group[m.team]){
          room.group[m.team]={answers:botPair.slice(),by:'机器人陪练'};
        }
      }
      return;
    }
    if(action==='group'){
      ensure(m.role==='scribe','请由本队记录员提交小组共答。',403);
      ensure(ownReviews(room,m.id).length>0,'记录员请先完成一次有理由的互评。',409);
      ensure(teamMembers(room,m).every(peer=>peer.role),'还有队友没有选角色，请先分工。',409);
      room.groupParts||={};
      const parts=updatePair(room.groupParts[m.team]||room.group[m.team]?.answers,args);
      room.groupParts[m.team]=parts;
      if(parts.every(Boolean))room.group[m.team]={answers:parts.slice(),by:m.name};
      return;
    }
    ensure(discussionReady(room,m),'请先完成互评、选角色并阅读小组共答。',409);
    if(action==='post-draft'){
      const q=Number(args.q);
      ensure(q===0||q===1,'请选择对应的问题。');
      const text=clean(args.text,300);
      ensure(text,'请先写下想保存的观点。');
      m.privatePosts||=['',''];
      m.privatePosts[q]=text;
      return;
    }
    if(action==='post'){
      const q=Number(args.q),text=clean(args.text,300),err=inputError(text,'reason');
      ensure(q===0||q===1,'请选择对应的问题。');
      ensure(!err,err);
      const prior=Object.values(room.posts).find(p=>authorOf(p)===m.id&&p.q===q);
      const id=prior?.id||m.id+'-q'+q;
      room.posts[id]={id,author:m.id,name:m.name,team:m.team,q,text};
      return;
    }
    if(action==='like'||action==='reflection-like'){
      const isReflection=action==='reflection-like';
      if(isReflection)ensure(m.quiz===quiz.correct,'请完成应用检验后再交流感悟。',409);
      const posts=isReflection?(room.reflectionPosts||{}):room.posts;
      const post=posts[args.target];
      ensure(Object.hasOwn(posts,args.target)&&authorOf(post)!==m.id,'可以给其他同学的内容点赞。');
      const likes=isReflection?(room.reflectionLikes||={}):room.likes;
      likes[reviewKey(m.id,post.id)]={by:m.id,to:authorOf(post),post:post.id};
      return;
    }
    if(action==='hand'){
      ensure(!room.selected[m.id],'你已被选中发言。');
      m.hand=Boolean(args.up);
      return;
    }
    if(action==='quiz'){
      ensure(quiz.options.some(([id])=>id===args.choice),'请选择一个选项。');
      m.quiz=args.choice;
      return;
    }
    if(action==='reflection'||action==='reflection-post'){
      ensure(m.quiz===quiz.correct,'请先答对应用检验，再记录学习感悟。',409);
      const answer=clean(args.text),err=inputError(answer,'reflection');
      ensure(!err,err);
      m.reflection=answer;
      if(action==='reflection-post'){
        room.reflectionPosts||={};
        room.reflectionPosts[m.id]={id:m.id,author:m.id,name:m.name,team:m.team,text:answer};
      }
      return;
    }
    throw new ClassroomError('无法识别这个操作。');
  }

  function updateTeacher(room,action,args) {
    if(action==='open'){
      if(room.phase==='voting')return;
      ensure(room.phase==='lobby','本班第一轮已结算。新课请创建新班级。',409);
      const {students,ungrouped,pending}=classReadiness(room);
      ensure(students,'至少一位学生入课后可以开票。',409);
      ensure(!ungrouped,'还有学生未加入小组，请等所有学生完成分组。',409);
      ensure(!pending,'还有小组未确认到齐，请等各组发起人确认。',409);
      prepareTeams(room,args.botChoice,students===1||args.bots===true);
      room.phase='voting';
      return;
    }
    if(action==='advance'){
      const stage=room.lessonStage??6;
      ensure(room.phase!=='lobby'&&Number.isInteger(args.stage)&&args.stage===stage+1&&args.stage<=6,'课堂进度已更新，请刷新后再试。',409);
      ensure(args.stage<2||room.phase==='settled','请先完成当轮加分结算。',409);
      room.lessonStage=args.stage;
      return;
    }
    if(action==='settle'){ensure((room.lessonStage??6)>=1,'请先开放加分回合。',409);ensure(Object.values(room.members).some(m=>!m.bot&&m.vote),'等至少一位学生投票后再结算。',409);settle(room);return;}
    if(action==='select'){
      if(room.selected[args.target])return;
      const m=room.members[args.target];
      ensure(m?.hand,'这位同学已取消举手。',409);
      room.selected[m.id]=true;
      m.hand=false;
      return;
    }
    if(action==='observe'){
      ensure(room.teams.some(t=>t.id===args.team),'请选择真实队伍。');
      room.observations[args.team]=clean(args.note,400);
      return;
    }
    throw new ClassroomError('无法识别这个教师操作。');
  }

  function rewards(room,m) {
    const entries=[];
    const result=room.result?.teams.find(t=>t.id===m.team);
    if(result&&m.vote)entries.push({id:'round',coins:result.points,xp:result.xp,label:'加分结算'});
    if(m.catchup)entries.push({id:'catchup',coins:0,xp:1,label:'补学已完成'});
    if(m.answers)entries.push({id:'answer',coins:4,xp:1,label:'完成个人初答'});
    if(ownReviews(room,m.id).length)entries.push({id:'review',coins:4,xp:1,label:teamMembers(room,m).length===1?'完成个人自检':'完成同伴互评'});
    if(discussionReady(room,m))entries.push({id:'group',coins:1,xp:1,label:'完成小组共答'});
    if(Object.values(room.posts).some(p=>authorOf(p)===m.id))entries.push({id:'written',coins:1,xp:0,label:'发布班级观点'});
    if(m.reflection)entries.push({id:'reflect',coins:4,xp:1,label:'记录学习收获'});
    if(room.selected[m.id])entries.push({id:'speaker',coins:2,xp:0,label:'教师选中发言'});
    const received=Object.values(room.likes).filter(l=>l.to===m.id).length;
    for(let i=1;i<=Math.min(received,3);i++)entries.push({id:'like-'+i,coins:1,xp:0,label:'观点收到同伴点赞'});
    const reflectionLikes=Object.values(room.reflectionLikes||{}).filter(l=>l.to===m.id).length;
    for(let i=1;i<=Math.min(reflectionLikes,3);i++)entries.push({id:'reflection-like-'+i,coins:1,xp:0,label:'学习感悟收到点赞'});
    return entries;
  }

  function memberStatus(room,m) {
    return {id:m.id,name:m.name,bot:!!m.bot,team:m.team,pet:petProfile(m.pet),hasVoted:!!m.vote,answered:!!m.answers,
      reviewed:ownReviews(room,m.id).length>0,role:m.role,hand:m.hand,published:Object.values(room.posts).some(p=>authorOf(p)===m.id),
      selected:!!room.selected[m.id],quiz:m.quiz===null?'未作答':m.quiz===quiz.correct?'答对':'需复核',
      reflected:!!m.reflection};
  }
  function withLikes(posts,reactions,studentId) {
    return Object.values(posts).map(post=>{
      const likes=Object.values(reactions).filter(l=>(l.post||l.to)===post.id);
      return {...post,author:authorOf(post),count:likes.length,liked:likes.some(l=>l.by===studentId)};
    });
  }
  function metrics(roster){
    const count=predicate=>roster.filter(predicate).length;
    return {enrolled:roster.filter(m=>!m.bot).length,grouped:count(m=>m.team),voted:count(m=>m.hasVoted),answered:count(m=>m.answered),
      reviewed:count(m=>m.reviewed),published:count(m=>m.published),hands:count(m=>m.hand),selected:count(m=>m.selected),
      quizTried:count(m=>m.quiz!=='未作答'),quizPassed:count(m=>m.quiz==='答对'),reflected:count(m=>m.reflected)};
  }
  function snapshot(room,teacher,m) {
    const info={...publicRoom(room,teacher,m),result:room.result,teacher,expiresAt:room.expiresAt};
    const readiness=classReadiness(room);
    if(teacher){
      const roster=Object.values(room.members).map(player=>memberStatus(room,player));
      return {...info,readyToOpen:!!readiness.students&&!readiness.ungrouped&&!readiness.pending,readiness, roster:roster.map(p=>({...p,answers:room.members[p.id].answers})),metrics:metrics(roster.filter(p=>!p.bot)),
        teamMetrics:Object.fromEntries(room.teams.map(t=>[t.id,metrics(roster.filter(p=>!p.bot&&p.team===t.id))])),
        group:room.group,observations:room.observations};
    }
    const peers=teamMembers(room,m);
    const myTeam=room.teams.find(team=>team.id===m.team);
    const posts=discussionReady(room,m)?withLikes(room.posts,room.likes,m.id):[];
    const reflections=m.quiz===quiz.correct?withLikes(room.reflectionPosts||{},room.reflectionLikes||{},m.id):[];
    const reviews=ownReviews(room,m.id);
    return {...info,me:{...memberStatus(room,m),vote:m.vote,catchup:!!m.catchup,
      answers:m.answers,answerParts:m.answerParts||m.answers,reflection:m.reflection,quizChoice:m.quiz,
      teamLead:!!myTeam&&teamLeader(room,myTeam)?.id===m.id,privatePosts:m.privatePosts||[],canExchange:discussionReady(room,m)},
      peers:peers.map(p=>({id:p.id,name:p.name,bot:!!p.bot,pet:petProfile(p.pet),role:p.role,hasVoted:!!p.vote,answered:!!p.answers,answers:m.answers?p.answers:null})),
      teamMessages:room.chat?.[m.team]||[],ownReviews:reviews,receivedReviews:Object.values(room.reviews).filter(r=>r.target===m.id&&r.author!==m.id)
        .map(r=>({name:room.members[r.author]?.name,q:r.q,score:r.score,note:r.note})),
      group:room.group[m.team]||null,groupParts:m.role==='scribe'?room.groupParts?.[m.team]||null:null,
      posts,reflections,rewards:rewards(room,m),readiness};
  }

  return {version,choices,outcomes,questions,roleNames,roleHints,quiz,steps,ClassroomError,
    clean,inputError,validatePair,createRoom,publicRoom,addMember,allowedRoles,roleCapacity,
    pointsFor,settle,updateStudent,updateTeacher,snapshot};
})();
