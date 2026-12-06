/* Everwell platform layer: guest-first, Supabase-backed when configured. */
(() => {
  const cfg = window.EVERWELL_CONFIG || {};
  const backendReady = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase?.createClient);
  const db = backendReady ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const store = {
    read(k, fallback=[]) { try { return JSON.parse(localStorage.getItem('everwell_'+k)) ?? fallback; } catch { return fallback; } },
    write(k,v) { try { localStorage.setItem('everwell_'+k, JSON.stringify(v)); } catch {} }
  };
  let user=null, profile=null, activeView='dashboard', activities=[], events=[], posts=[], logs=[], registrations=[], groups=[], memberships=[], caregivers=[], notifications=[], reminders=[], comments=[], sharedLogs=[];
  const safe = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = msg => { const node=$('#toast'); if(node){node.textContent=msg;node.classList.add('show');setTimeout(()=>node.classList.remove('show'),3000);} };
  const today = () => new Date().toISOString().slice(0,10);
  const localName = () => profile?.display_name || user?.email?.split('@')[0] || 'Friend';
  const localItems = {
    activities: [
      {id:'walk',title:'A gentle walk',category:'movement',description:'Enjoy fresh air and notice three lovely things around you.',duration_minutes:15,difficulty:'gentle',is_active:true},
      {id:'create',title:'Creative moment',category:'creativity',description:'Draw, write a few lines, or try a simple craft.',duration_minutes:20,difficulty:'gentle',is_active:true},
      {id:'connect',title:'Reach out',category:'connection',description:'Call someone you care about and share a little moment.',duration_minutes:10,difficulty:'gentle',is_active:true},
      {id:'garden',title:'Care for a plant',category:'nature',description:'Water a plant or spend a few minutes observing nature.',duration_minutes:10,difficulty:'gentle',is_active:true},
      {id:'learn',title:'Learn one new thing',category:'learning',description:'Explore a topic, language, or skill that interests you.',duration_minutes:15,difficulty:'gentle',is_active:true},
      {id:'volunteer',title:'Offer a helping hand',category:'volunteering',description:'Find a small, safe way to help someone or your community.',duration_minutes:20,difficulty:'gentle',is_active:true}
    ],
    events: [
      {id:'local-welcome',title:'Friendly introductions',description:'A relaxed opportunity to say hello and meet people.',category:'social',venue:'Community lounge',starts_at:new Date(Date.now()+86400000).toISOString(),status:'published'},
      {id:'local-garden',title:'Garden conversation',description:'Share plant tips and enjoy a gentle nature activity.',category:'nature',venue:'Community garden',starts_at:new Date(Date.now()+3*86400000).toISOString(),status:'published'}
    ]
  };
  const root=document.createElement('div');
  root.id='everwell-platform-root';
  root.innerHTML=`
    <div class="ew-modal" id="ewModal" hidden role="dialog" aria-modal="true" aria-labelledby="ewTitle">
      <div class="ew-modal-card"><button class="ew-close" data-ew-close aria-label="Close dialog">×</button><div id="ewModalContent"></div></div>
    </div>
    <section class="ew-dashboard" id="ewDashboard" hidden aria-live="polite">
      <div class="ew-dash-head"><div><p class="eyebrow">YOUR EVERWELL SPACE</p><h2 id="ewTitle">Your space</h2><p class="section-sub" id="ewWelcome">A place for your activities and connections.</p></div><button class="secondary-button" data-ew-close>Back to home</button></div>
      <div class="ew-dash-tabs" role="tablist">
        <button data-ew-view="dashboard" class="active">Overview</button><button data-ew-view="profile">My profile</button><button data-ew-view="history">My activities</button><button data-ew-view="events">Events</button><button data-ew-view="community">Community</button><button data-ew-view="groups">Groups</button><button data-ew-view="caregiver">Caregiver</button><button data-ew-view="notifications">Notifications</button><button data-ew-view="reminders">Reminders</button><button data-ew-view="admin" id="ewAdminTab" hidden>Manage</button>
      </div><div id="ewViewContent" class="ew-view-content"></div>
    </section>
    <div class="ew-notice" id="ewBackendNotice" hidden>Guest mode is active. Connect Supabase to securely sync your profile and activities across devices.</div>`;
  document.body.append(root);

  function openModal(html){ $('#ewModalContent').innerHTML=html; $('#ewModal').hidden=false; document.body.classList.add('ew-no-scroll'); }
  function closeModal(){ $('#ewModal').hidden=true; document.body.classList.remove('ew-no-scroll'); }
  function authForm(mode='signin'){
    const signup=mode==='signup',reset=mode==='reset';
    const passwordField=reset?'':'<label>Password<input type="password" name="password" minlength="8" autocomplete="'+(signup?'new-password':'current-password')+'" required></label>';
    openModal(`<p class="eyebrow">EVERWELL ACCOUNT</p><h2 id="ewTitle">${signup?'Create your account':reset?'Reset your password':'Welcome back'}</h2><p class="section-sub">${signup?'Start saving your interests and meaningful moments.':reset?'We will email you a secure password reset link.':'Sign in to continue to your space.'}</p>
    <form id="ewAuthForm" class="ew-form"><label>Email address<input type="email" name="email" autocomplete="email" required></label>${signup?'<label>Your name<input name="display_name" autocomplete="name" required maxlength="70"></label>':''}${passwordField}<button class="primary-button" type="submit">${signup?'Create account':reset?'Send reset link':'Sign in'}</button><p class="ew-form-note" id="ewAuthNote"></p></form>
    <div class="ew-auth-links"><button data-ew-auth="signup">${signup?'Already have an account? Sign in':'Create an account'}</button><button data-ew-auth="reset">Forgot password?</button></div>`);
    $('#ewAuthForm').dataset.mode=mode;
  }
  async function loadData(){
    if(!db){
      activities=store.read('activities',localItems.activities);
      events=store.read('events',localItems.events); posts=store.read('posts',[]); comments=[];
      logs=store.read('logs',[]); registrations=store.read('registrations',[]);
      groups=[]; memberships=[]; caregivers=[]; notifications=[]; reminders=store.read('reminders',[]); comments=[]; sharedLogs=[];
      return;
    }
    const [a,e,p]=await Promise.all([
      db.from('activities').select('*').eq('is_active',true).order('created_at',{ascending:false}),
      db.from('community_events').select('*').eq('status','published').order('starts_at'),
      db.from('community_posts').select('id,author_id,body,category,created_at,group_id').eq('is_hidden',false).order('created_at',{ascending:false}).limit(40)
    ]);
    activities=a.data||localItems.activities; events=e.data||[]; posts=p.data||[];
    if(posts.length){
      const names=await db.from('community_member_names').select('id,display_name').in('id',[...new Set(posts.map(x=>x.author_id))]);
      const map=new Map((names.data||[]).map(x=>[x.id,x.display_name]));
      posts=posts.map(x=>({...x,author_name:map.get(x.author_id)||'Everwell member'}));
      const cm=await db.from('post_comments').select('id,post_id,author_id,body,created_at').in('post_id',posts.map(x=>x.id)).order('created_at');
      comments=cm.data||[];
      if(comments.length){const cn=await db.from('community_member_names').select('id,display_name').in('id',[...new Set(comments.map(x=>x.author_id))]);const cMap=new Map((cn.data||[]).map(x=>[x.id,x.display_name]));comments=comments.map(x=>({...x,author_name:cMap.get(x.author_id)||'Everwell member'}));}
    }
    if(user){
      const [l,r,g,m,c,n,rr]=await Promise.all([
        db.from('activity_logs').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100),
        db.from('event_registrations').select('*').eq('user_id',user.id),
        db.from('community_groups').select('*').eq('is_active',true).order('name'),
        db.from('group_memberships').select('*').eq('user_id',user.id),
        db.from('caregiver_connections').select('*'),
        db.from('notifications').select('*').order('created_at',{ascending:false}).limit(50),
        db.from('reminders').select('*').eq('user_id',user.id).eq('enabled',true).order('remind_at')
      ]);
      logs=l.data||[]; registrations=r.data||[]; groups=g.data||[]; memberships=m.data||[];
      caregivers=c.data||[]; notifications=n.data||[]; reminders=rr.data||[]; sharedLogs=[];
      if(caregivers.length){const owners=[...new Set(caregivers.map(x=>x.owner_id))];const names=await db.from('community_member_names').select('id,display_name').in('id',owners);const ownerMap=new Map((names.data||[]).map(x=>[x.id,x.display_name]));caregivers=caregivers.map(x=>({...x,owner_name:ownerMap.get(x.owner_id)||'Everwell member'}));const sharedIds=caregivers.filter(x=>x.caregiver_id===user.id&&x.status==='accepted').map(x=>x.owner_id);if(sharedIds.length){const sl=await db.from('activity_logs').select('*').in('user_id',sharedIds).order('created_at',{ascending:false}).limit(100);sharedLogs=sl.data||[];}}
    } else {logs=[];registrations=[];groups=[];memberships=[];caregivers=[];notifications=[];reminders=[];comments=[];}
  }
  async function refreshSession(){
    if(!db){profile=store.read('profile',null);$('#ewBackendNotice').hidden=false; return; }
    const {data}=await db.auth.getSession(); user=data.session?.user||null;
    if(user){const p=await db.from('profiles').select('*').eq('id',user.id).maybeSingle();profile=p.data||null;}
    updateAccountButton();
    if(profile?.role==='admin'||profile?.role==='moderator') $('#ewAdminTab').hidden=false;
    $('#ewBackendNotice').hidden=true;
  }
  function updateAccountButton(){
    const btn=$('.profile-button'); if(!btn)return;
    const name=user?localName():(profile?.display_name||'My space');
    const label=$('.profile-name',btn); if(label)label.textContent=name;
    const avatar=$('.avatar',btn); if(avatar)avatar.textContent=user?(name[0]||'E').toUpperCase():'J';
  }
  function showDashboard(view='dashboard'){
    activeView=view; $('#ewDashboard').hidden=false;
    $('#ewDashboard').scrollIntoView({behavior:'smooth',block:'start'});
    $$('#ewDashboard [data-ew-view]').forEach(b=>b.classList.toggle('active',b.dataset.ewView===view));
    renderView();
  }
  function syncDailyProgress(){
    const daily=logs.filter(x=>x.scheduled_for===today()&&x.status!=='skipped');
    const count=Math.min(3,daily.length);
    const fill=$('#progressFill'),counter=$('#progressCount'),title=$('#progressTitle'),detail=$('#progressText');
    if(fill)fill.style.width=(count/3*100)+'%';
    if(counter)counter.textContent=count+' / 3';
    if(title)title.textContent=count===3?'You made today count!':count?'A little win to feel good about':'Your day is just beginning';
    if(detail)detail.textContent=count===3?'Wonderful! You chose all three daily ideas.':count?'You have '+count+' activity '+(count===1?'saved':'activities saved')+' for today.':'Try one activity to celebrate a little win.';
    $('#dailyGrid [data-activity]').forEach(button=>{const item=localItems.activities.find(a=>a.id===button.dataset.activity)||activities.find(a=>a.id===button.dataset.activity);const added=daily.some(x=>x.activity_title===(item?.title||button.dataset.activity));if(added){button.innerHTML='✓ Added to my day';button.classList.add('done');button.setAttribute('aria-pressed','true');}});
  }
  function renderRecommendations(){
    const interests=profile?.interests||store.read('interests',[]);
    const categoryMap={'Nature & gardening':'nature','Learning':'learning','Movement':'movement','Creativity':'creativity','Social connection':'connection','Volunteering':'volunteering'};
    const wanted=interests.map(x=>categoryMap[x]).filter(Boolean);
    let picks=activities.filter(a=>a.is_active!==false&&(!wanted.length||wanted.includes(a.category)));
    if(!picks.length)picks=localItems.activities.slice(0,3);
    return '<article class="ew-panel"><h3>Suggested for your interests</h3><p class="section-sub">Ideas selected from the interests you chose. Pick only what feels right for you.</p><div class="ew-recommendations">'+picks.slice(0,4).map(a=>'<div class="ew-recommendation"><div><strong>'+safe(a.title)+'</strong><small>'+safe(a.duration_minutes||15)+' min · '+safe(a.difficulty||'gentle')+'</small></div><button data-activity="'+safe(a.id)+'">Add to my day</button></div>').join('')+'</div></article>';
  }
  function renderView(){
    const host=$('#ewViewContent'); if(!host)return;
    if(activeView==='dashboard') host.innerHTML=`
      <div class="ew-stat-grid"><article><span>Activities saved</span><strong>${logs.filter(x=>x.status!=='skipped').length}</strong></article><article><span>Events joined</span><strong>${registrations.filter(x=>x.status==='registered').length}</strong></article><article><span>Your interests</span><strong>${profile?.interests?.length||store.read('interests',[]).length}</strong></article></div>
      <div class="ew-content-grid"><article class="ew-panel"><h3>Today's plan</h3>${renderLogList(logs.filter(x=>x.scheduled_for===today()).slice(0,5))}<button class="secondary-button" data-ew-view="history">View my activities</button></article><article class="ew-panel"><h3>Next community events</h3>${renderEventList(events.slice(0,3))}<button class="secondary-button" data-ew-view="events">Explore events</button></article></div>
      <article class="ew-panel"><h3>Explore your interests</h3><div class="ew-interest-picker">${['Nature & gardening','Learning','Movement','Creativity','Social connection','Volunteering'].map(x=>`<button data-ew-interest="${safe(x)}" class="${(profile?.interests||store.read('interests',[])).includes(x)?'selected':''}">${safe(x)}</button>`).join('')}</div><p class="ew-form-note">Choose interests to help shape your activity suggestions.</p></article>${renderRecommendations()}`;
    else if(activeView==='profile') renderProfile(host);
    else if(activeView==='history') host.innerHTML=`<article class="ew-panel"><div class="ew-panel-heading"><h3>My activity history</h3><button class="secondary-button" id="ewExport">Export my activity data</button></div>${renderLogList(logs)}<p class="ew-form-note">Your activity history is private to you and authorized staff.</p></article>`;
    else if(activeView==='events') host.innerHTML=`<article class="ew-panel"><h3>Community events</h3><p class="section-sub">Choose events that feel comfortable and accessible for you.</p>${renderEventList(events,true)}</article>`;
    else if(activeView==='community') renderCommunity(host);
    else if(activeView==='reminders') renderReminders(host);
    else if(activeView==='admin') renderAdmin(host);
  }
  function renderLogList(items){
    if(!items.length)return '<p class="ew-empty">No activities saved yet. Choose an idea from My day to get started.</p>';
    return '<ul class="ew-list">'+items.map(x=>`<li><div><strong>${safe(x.activity_title||x.title)}</strong><small>${safe(x.scheduled_for||'Today')} · ${safe(x.status||'planned')}</small></div><div class="ew-list-actions">${x.status==='completed'?'✓ Completed':`<button data-ew-complete="${safe(x.id)}">Mark completed</button>`}<button data-ew-delete-log="${safe(x.id)}" aria-label="Remove activity">Remove</button></div></li>`).join('')+'</ul>';
  }
  function renderEventList(items,buttons=false){
    if(!items.length)return '<p class="ew-empty">No events are listed right now. Please check again soon.</p>';
    return '<div class="ew-event-list">'+items.map(e=>{
      const date=new Date(e.starts_at); const joined=registrations.some(r=>r.event_id===e.id&&r.status==='registered')||store.read('registrations',[]).some(r=>r.event_id===e.id&&r.status!=='cancelled');
      return `<article class="ew-event"><div class="ew-event-date"><strong>${isNaN(date)?'—':date.getDate()}</strong><span>${isNaN(date)?'':date.toLocaleDateString(undefined,{month:'short'})}</span></div><div class="ew-event-main"><h4>${safe(e.title)}</h4><p>${safe(e.description||'A friendly community activity.')}</p><small>${isNaN(date)?'Date to be announced':date.toLocaleString()} · ${safe(e.venue||'Location to be announced')}</small></div>${buttons?`<button class="secondary-button" data-ew-${joined?'unregister':'register'}="${safe(e.id)}">${joined?'Leave event':'Join event'}</button>`:''}</article>`;
    }).join('')+'</div>';
  }
  function renderProfile(host){
    const p=profile||{display_name:localName(),bio:'',city:'',interests:store.read('interests',[]),preferred_activity_level:'gentle'};
    host.innerHTML=`<article class="ew-panel"><h3>My profile</h3><form id="ewProfileForm" class="ew-form ew-profile-form"><label>Display name<input name="display_name" required maxlength="70" value="${safe(p.display_name)}"></label><label>About me<textarea name="bio" maxlength="500">${safe(p.bio)}</textarea></label><label>City or community (optional)<input name="city" maxlength="100" value="${safe(p.city)}"></label><label>Activity preference<select name="preferred_activity_level"><option value="gentle" ${p.preferred_activity_level==='gentle'?'selected':''}>Gentle</option><option value="moderate" ${p.preferred_activity_level==='moderate'?'selected':''}>Moderate</option><option value="varied" ${p.preferred_activity_level==='varied'?'selected':''}>Varied</option></select></label><button class="primary-button">Save profile</button></form><div class="ew-panel-heading"><h3>My interests</h3></div><div class="ew-interest-picker">${['Nature & gardening','Learning','Movement','Creativity','Social connection','Volunteering'].map(x=>`<button data-ew-interest="${safe(x)}" class="${(p.interests||[]).includes(x)?'selected':''}">${safe(x)}</button>`).join('')}</div><div class="ew-panel-heading"><h3>Account</h3></div><button class="secondary-button" id="ewSignOut">Sign out</button></article>`;
  }
  function renderCommunity(host){
    const joinedGroups=groups.filter(g=>memberships.some(m=>m.group_id===g.id));
    host.innerHTML=`<article class="ew-panel"><h3>Community corner</h3><p class="section-sub">Share a kind thought, an interest, or something you enjoyed. Do not post private contact or medical details.</p><form id="ewPostForm" class="ew-form"><label>Share with the community<textarea name="body" maxlength="1200" required placeholder="What would you like to share?"></textarea></label><label>Topic<select name="category"><option value="general">General</option><option value="hobby">Hobbies</option><option value="encouragement">Encouragement</option><option value="local">Local activities</option></select></label><label>Share in<select name="group_id"><option value="">Everyone (public community)</option>${joinedGroups.map(g=>`<option value="${safe(g.id)}">${safe(g.name)}</option>`).join('')}</select></label><button class="primary-button">${user?'Share post':'Sign in to post'}</button></form></article><div class="ew-posts">${posts.length?posts.map(p=>{const pc=comments.filter(c=>c.post_id===p.id);const group=groups.find(g=>g.id===p.group_id);return `<article class="ew-panel ew-post"><div class="ew-post-meta"><strong>${safe(p.author_name||'Everwell member')}</strong><small>${new Date(p.created_at).toLocaleDateString()}</small></div>${group?'<p class="ew-form-note">Group: '+safe(group.name)+'</p>':''}<p>${safe(p.body)}</p><div class="ew-post-actions"><button data-ew-react="${safe(p.id)}">♡ Support</button><button data-ew-comments="${safe(p.id)}">Comments (${pc.length})</button>${p.author_id===user?.id||profile?.role==='admin'?'<button data-ew-delete-post="'+safe(p.id)+'">Delete</button>':''}</div><div class="ew-comments" id="ewComments-${safe(p.id)}" hidden>${pc.map(c=>'<p><strong>'+safe(c.author_name||'Member')+'</strong> '+safe(c.body)+'</p>').join('')||'<p class="ew-form-note">No comments yet.</p>'}${user?`<form class="ewCommentForm ew-form" data-post-id="${safe(p.id)}"><label>Add a comment<textarea name="body" maxlength="600" required></textarea></label><button class="secondary-button">Comment</button></form>`:''}</div></article>`;}).join(''):'<article class="ew-panel ew-empty">Be the first to share a friendly thought.</article>'}</div>`;
  }
  function renderGroups(host){
    if(!user){host.innerHTML='<article class="ew-panel"><h3>Community groups</h3><p>Sign in to join interest groups and meet people with similar interests.</p><button class="primary-button" data-ew-auth="signin">Sign in</button></article>';return;}
    host.innerHTML='<article class="ew-panel"><h3>Find your community</h3><p class="section-sub">Join a group that matches your interests. You can leave any group at any time.</p><div class="ew-event-list">'+(groups.map(g=>{const joined=memberships.some(m=>m.group_id===g.id);return '<article class="ew-event"><div class="ew-event-main"><h4>'+safe(g.name)+'</h4><p>'+safe(g.description)+'</p><small>'+safe(g.topic)+'</small></div><button class="secondary-button" data-ew-group="'+safe(g.id)+'">'+(joined?'Leave group':'Join group')+'</button></article>';}).join('')||'<p class="ew-empty">Groups are being prepared. Check back soon.</p>')+'</div></article>';
  }
  function renderCaregiver(host){
    if(!user){host.innerHTML='<article class="ew-panel"><h3>Family & caregiver sharing</h3><p>Sign in to invite a trusted person to view your activity progress.</p></article>';return;}
    host.innerHTML='<article class="ew-panel"><h3>Share progress with someone you trust</h3><p class="section-sub">You control access. A caregiver can see your activity log only after you accept their connection. Never share passwords.</p><form id="ewCaregiverForm" class="ew-form"><label>Caregiver email<input type="email" name="email" required autocomplete="email"></label><button class="primary-button">Create invitation</button></form><h3>Connections</h3><ul class="ew-list">'+(caregivers.map(c=>{const incoming=c.caregiver_id===user.id;const email=incoming?(c.owner_name||'Everwell member'):c.caregiver_email;return '<li><div><strong>'+safe(email)+'</strong><small>'+safe(c.status)+' · '+(incoming?'They invited you':'You invited them')+'</small></div>'+(incoming&&c.status==='pending'?'<button data-ew-caregiver-accept="'+safe(c.id)+'">Accept</button>':c.owner_id===user.id&&c.status!=='revoked'?'<button data-ew-caregiver-revoke="'+safe(c.id)+'">Revoke access</button>':'')+'</li>';}).join('')||'<li class="ew-empty">No caregiver connections yet.</li>')+'</ul><h3>Progress shared with me</h3>'+renderLogList(sharedLogs)+'</article>';
  }
  function renderNotifications(host){
    host.innerHTML='<article class="ew-panel"><h3>Notifications</h3><p class="section-sub">Your account and community updates.</p><ul class="ew-list">'+(notifications.map(n=>'<li><div><strong>'+safe(n.title)+'</strong><small>'+safe(n.message)+' · '+new Date(n.created_at).toLocaleString()+'</small></div>'+(n.read_at?'':'<button data-ew-read="'+safe(n.id)+'">Mark read</button>')+'</li>').join('')||'<li class="ew-empty">You have no notifications.</li>')+'</ul></article>';
  }
  async function loadAdminUsers(){
    if(profile?.role!=='admin')return;
    const host=$('#ewAdminUsers');if(!host)return;
    const {data,error}=await db.from('profiles').select('id,display_name,role').order('display_name');
    if(error){host.innerHTML='<p class="ew-form-note">Unable to load member list: '+safe(error.message)+'</p>';return;}
    host.innerHTML='<ul class="ew-list">'+(data||[]).map(p=>'<li><div><strong>'+safe(p.display_name)+'</strong><small>'+safe(p.id)+'</small></div><select aria-label="Role for '+safe(p.display_name)+'" data-ew-role="'+safe(p.id)+'"><option value="member" '+(p.role==='member'?'selected':'')+'>Member</option><option value="moderator" '+(p.role==='moderator'?'selected':'')+'>Moderator</option><option value="admin" '+(p.role==='admin'?'selected':'')+'>Administrator</option></select></li>').join('')+'</ul>';
  }
  function renderAdmin(host){
    if(!['admin','moderator'].includes(profile?.role)){host.innerHTML='<article class="ew-panel"><h3>Staff access only</h3></article>';return;}
    host.innerHTML=`<div class="ew-content-grid"><article class="ew-panel"><h3>Publish a community event</h3><form id="ewEventForm" class="ew-form"><label>Event title<input name="title" required maxlength="120"></label><label>Description<textarea name="description" maxlength="1000"></textarea></label><label>Category<input name="category" value="social"></label><label>Venue<input name="venue" maxlength="160"></label><label>Start date/time<input name="starts_at" type="datetime-local" required></label><label>Capacity (optional)<input name="capacity" type="number" min="1"></label><button class="primary-button">Publish event</button></form></article><article class="ew-panel"><h3>Add an activity</h3><form id="ewActivityForm" class="ew-form"><label>Activity title<input name="title" required maxlength="120"></label><label>Description<textarea name="description" required maxlength="1000"></textarea></label><label>Category<select name="category"><option value="movement">Movement</option><option value="creativity">Creativity</option><option value="connection">Connection</option><option value="learning">Learning</option><option value="nature">Nature</option><option value="volunteering">Volunteering</option><option value="wellbeing">Wellbeing</option></select></label><label>Duration in minutes<input name="duration_minutes" type="number" min="1" max="480" value="15" required></label><label>Safety note<textarea name="safety_note" maxlength="500"></textarea></label><button class="primary-button">Add activity</button></form></article></div><article class="ew-panel"><h3>Create an interest group</h3><form id="ewGroupForm" class="ew-form"><label>Group name<input name="name" maxlength="90" required></label><label>Description<textarea name="description" maxlength="500"></textarea></label><label>Topic<input name="topic" maxlength="60" value="general"></label><button class="primary-button">Create group</button></form></article><article class="ew-panel"><h3>Moderate community</h3><p class="section-sub">Review posts and remove content that violates community guidelines.</p><ul class="ew-list">${posts.map(p=>`<li><div><strong>${safe(p.author_name||'Member')}</strong><small>${safe(p.body)}</small></div><button data-ew-hide-post="${safe(p.id)}">Hide post</button></li>`).join('')||'<li>No posts to review.</li>'}</ul></article>`;
    host.insertAdjacentHTML('beforeend',`<article class="ew-panel"><h3>Manage published content</h3><div class="ew-content-grid"><div><h4>Events</h4><ul class="ew-list">${events.map(ev=>'<li><div><strong>'+safe(ev.title)+'</strong><small>'+safe(ev.starts_at)+'</small></div><button data-ew-cancel-event="'+safe(ev.id)+'">Cancel</button></li>').join('')||'<li>No published events.</li>'}</ul></div><div><h4>Activities</h4><ul class="ew-list">${activities.map(a=>'<li><div><strong>'+safe(a.title)+'</strong><small>'+safe(a.category)+'</small></div><button data-ew-disable-activity="'+safe(a.id)+'">Archive</button></li>').join('')||'<li>No active activities.</li>'}</ul></div></div></article>`);
    if(profile?.role==='admin'){host.insertAdjacentHTML('beforeend','<article class=\"ew-panel\"><h3>Member accounts & roles</h3><p class=\"section-sub\">Only administrators can assign staff roles.</p><div id=\"ewAdminUsers\"></div></article>');loadAdminUsers();}
  }
  async function saveActivity(key){
    const item=activities.find(a=>a.id===key)||localItems.activities.find(a=>a.id===key);
    if(!item)return;
    const existing=logs.find(x=>(x.activity_id===item.id||x.activity_title===item.title)&&x.scheduled_for===today()&&x.status!=='skipped');
    if(existing){toast('This activity is already saved for today.');return;}
    const record={id:crypto.randomUUID(),activity_id:(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(item.id)?item.id:null),activity_title:item.title,status:'planned',scheduled_for:today(),created_at:new Date().toISOString()};
    if(db&&user){const {data,error}=await db.from('activity_logs').insert({user_id:user.id,activity_id:(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(item.id)?item.id:null),activity_title:item.title,status:'planned',scheduled_for:today()}).select().single();if(error){toast(error.message);return;}Object.assign(record,data);}
    logs.unshift(record);store.write('logs',logs);if(db&&user)await db.from('notifications').insert({user_id:user.id,title:'Activity added to your day',message:item.title+' is saved in your activity plan.',kind:'activity'});syncDailyProgress();toast('Added to your day: '+item.title);
  }
  async function markComplete(id){
    const item=logs.find(x=>x.id===id);if(!item)return;
    if(db&&user){const {error}=await db.from('activity_logs').update({status:'completed',completed_at:new Date().toISOString()}).eq('id',id);if(error){toast(error.message);return;}}
    item.status='completed';item.completed_at=new Date().toISOString();store.write('logs',logs);if(db&&user)await db.from('notifications').insert({user_id:user.id,title:'Activity completed',message:'You marked '+item.activity_title+' as completed. Well done!',kind:'activity'});syncDailyProgress();renderView();toast('Well done for marking this moment complete.');
  }
  async function saveInterests(name){
    let interests=profile?.interests||store.read('interests',[]);interests=interests.includes(name)?interests.filter(x=>x!==name):[...interests,name];
    store.write('interests',interests);
    if(db&&user){const {error}=await db.from('profiles').update({interests}).eq('id',user.id);if(error){toast(error.message);return;}profile.interests=interests;}
    renderView();toast('Your interests have been updated.');
  }
  function requireAccount(){if(!user){authForm('signin');toast('Please sign in to sync this action.');return false;}return true;}
  async function onSubmit(e){
    const form=e.target;if(!(form instanceof HTMLFormElement))return;
    if(form.id==='ewAuthForm'){
      e.preventDefault();const fd=new FormData(form),mode=form.dataset.mode,email=fd.get('email'),password=fd.get('password'),note=$('#ewAuthNote');
      if(!db){note.textContent='Account service is not configured. Guest activity tracking remains available on this device.';return;}
      note.textContent='Please wait…';
      if(mode==='reset'){const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin});note.textContent=error?error.message:'Password reset instructions sent if this email has an account.';return;}
      const result=mode==='signup'?await db.auth.signUp({email,password,options:{data:{display_name:fd.get('display_name')},emailRedirectTo:location.origin}}):await db.auth.signInWithPassword({email,password});
      if(result.error){note.textContent=result.error.message;return;}
      if(mode==='signup'&&!result.data.session){note.textContent='Check your email to confirm your account, then sign in.';return;}
      await refreshSession();await loadData();syncDailyProgress();closeModal();showDashboard('dashboard');toast(mode==='signup'?'Account created.':'Welcome back.');
    } else if(form.id==='ewProfileForm'){
      e.preventDefault();const fd=new FormData(form),updates={display_name:fd.get('display_name'),bio:fd.get('bio'),city:fd.get('city'),preferred_activity_level:fd.get('preferred_activity_level')};
      if(!db){profile={...(profile||{}),...updates};store.write('profile',profile);toast('Profile saved on this device.');renderView();return;}
      if(!requireAccount())return;
      const {error}=await db.from('profiles').update(updates).eq('id',user.id);if(error){toast(error.message);return;}
      profile={...profile,...updates};updateAccountButton();toast('Profile saved.');renderView();
    } else if(form.id==='ewPostForm'){
      e.preventDefault();if(!requireAccount())return;const fd=new FormData(form),body=String(fd.get('body')).trim();if(!body)return;
      if(db){const {error}=await db.from('community_posts').insert({author_id:user.id,body,category:fd.get('category'),group_id:fd.get('group_id')||null});if(error){toast(error.message);return;}}
      else {posts.unshift({id:crypto.randomUUID(),author_id:user?.id,body,category:fd.get('category'),created_at:new Date().toISOString()});store.write('posts',posts);}
      await loadData();renderView();toast('Your post has been shared.');
    } else if(form.classList.contains('ewCommentForm')){
      e.preventDefault();if(!requireAccount())return;const fd=new FormData(form),body=String(fd.get('body')).trim(),post_id=form.dataset.postId;if(!body)return;const {error}=await db.from('post_comments').insert({post_id,author_id:user.id,body});if(error){toast(error.message);return;}await loadData();renderView();toast('Comment added.');
    } else if(form.id==='ewReminderForm'){
      e.preventDefault();const fd=new FormData(form),when=new Date(fd.get('remind_at'));if(!Number.isFinite(when.getTime())||when.getTime()<=Date.now()){toast('Choose a future date and time.');return;}
      const item={title:fd.get('title'),remind_at:when.toISOString(),repeat_rule:fd.get('repeat_rule')||'none',enabled:true};
      if(db&&user){const {data,error}=await db.from('reminders').insert({...item,user_id:user.id}).select().single();if(error){toast(error.message);return;}reminders.push(data);}
      else {const list=store.read('reminders',[]);list.push({...item,id:crypto.randomUUID()});reminders=list;store.write('reminders',list);}
      renderView();toast('Reminder saved.');
    } else if(form.id==='ewCaregiverForm'){
      e.preventDefault();if(!requireAccount())return;const fd=new FormData(form),email=String(fd.get('email')).trim().toLowerCase();if(email===user.email.toLowerCase()){toast('Choose a different email address.');return;}
      const {error}=await db.from('caregiver_connections').insert({owner_id:user.id,caregiver_email:email});if(error){toast(error.message);return;}
      const invitation='Everwell invitation: Please create/sign in using '+email+' and open the Caregiver tab to accept my activity-sharing invitation. You can revoke access at any time.';
      try{await navigator.clipboard.writeText(invitation);toast('Invitation created. Instructions copied; send them to your trusted person.');}catch{toast('Invitation created. Ask your trusted person to sign in using '+email+' and open Caregiver.');}
      await loadData();renderView();
    } else if(form.id==='ewGroupForm'){
      e.preventDefault();if(!['admin','moderator'].includes(profile?.role))return;const fd=new FormData(form);
      const {error}=await db.from('community_groups').insert({name:fd.get('name'),description:fd.get('description'),topic:fd.get('topic'),created_by:user.id});if(error){toast(error.message);return;}
      await loadData();renderView();toast('Group created.');
    } else if(form.id==='ewEventForm'){
      e.preventDefault();const fd=new FormData(form),event={title:fd.get('title'),description:fd.get('description'),category:fd.get('category'),venue:fd.get('venue'),starts_at:new Date(fd.get('starts_at')).toISOString(),capacity:fd.get('capacity')?Number(fd.get('capacity')):null,status:'published'};
      const {error}=await db.from('community_events').insert({...event,created_by:user.id});if(error){toast(error.message);return;}await loadData();renderView();toast('Event published.');
    } else if(form.id==='ewActivityForm'){
      e.preventDefault();const fd=new FormData(form),activity={title:fd.get('title'),description:fd.get('description'),category:fd.get('category'),duration_minutes:Number(fd.get('duration_minutes')),safety_note:fd.get('safety_note'),difficulty:'gentle',is_active:true,created_by:user.id};
      const {error}=await db.from('activities').insert(activity);if(error){toast(error.message);return;}await loadData();renderView();toast('Activity added.');
    }
  }
  document.addEventListener('click',async e=>{
    const t=e.target.closest('button,a');if(!t)return;
    if(t.matches('.profile-button')){e.preventDefault();if(!db)showDashboard();else if(user)showDashboard();else authForm('signin');return;}
    if(t.dataset.ewClose!==undefined){if(!$('#ewModal').hidden)closeModal();else{$('#ewDashboard').hidden=true;window.scrollTo({top:0,behavior:'smooth'});}return;}
    if(t.dataset.ewAuth){if(t.dataset.ewAuth==='reset'){authForm('reset');}else if(t.dataset.ewAuth==='signup'){authForm($('#ewAuthForm')?.dataset.mode==='signup'?'signin':'signup');}else authForm(t.dataset.ewAuth);return;}
    if(t.dataset.ewView){showDashboard(t.dataset.ewView);return;}
    if(t.dataset.activity){await saveActivity(t.dataset.activity);return;}
    if(t.dataset.ewInterest){await saveInterests(t.dataset.ewInterest);return;}
    if(t.dataset.ewComplete){await markComplete(t.dataset.ewComplete);return;}
    if(t.dataset.ewDeleteLog){if(!confirm('Remove this activity from your history?'))return;const id=t.dataset.ewDeleteLog;if(db&&user){const {error}=await db.from('activity_logs').delete().eq('id',id);if(error){toast(error.message);return;}}logs=logs.filter(x=>x.id!==id);store.write('logs',logs);renderView();return;}
    if(t.dataset.ewGroup){if(!requireAccount())return;const id=t.dataset.ewGroup,joined=memberships.some(m=>m.group_id===id);const result=joined?await db.from('group_memberships').delete().eq('group_id',id).eq('user_id',user.id):await db.from('group_memberships').insert({group_id:id,user_id:user.id});if(result.error){toast(result.error.message);return;}await loadData();renderView();toast(joined?'You left the group.':'You joined the group.');return;}
    if(t.dataset.ewCaregiverAccept){if(!requireAccount())return;const {error}=await db.from('caregiver_connections').update({caregiver_id:user.id,status:'accepted'}).eq('id',t.dataset.ewCaregiverAccept);if(error){toast(error.message);return;}await loadData();renderView();toast('Caregiver connection accepted.');return;}
    if(t.dataset.ewCaregiverRevoke){if(!confirm('Revoke this person’s access to your activity progress?'))return;const {error}=await db.from('caregiver_connections').update({status:'revoked'}).eq('id',t.dataset.ewCaregiverRevoke).eq('owner_id',user.id);if(error){toast(error.message);return;}await loadData();renderView();toast('Access revoked.');return;}
    if(t.dataset.ewComments){const panel=$('#ewComments-'+t.dataset.ewComments);if(panel)panel.hidden=!panel.hidden;return;}
    if(t.dataset.ewRead){const {error}=await db.from('notifications').update({read_at:new Date().toISOString()}).eq('id',t.dataset.ewRead).eq('user_id',user.id);if(error){toast(error.message);return;}await loadData();renderView();return;}
    if(t.dataset.ewUnregister){if(!requireAccount())return;const id=t.dataset.ewUnregister;if(db){const {error}=await db.from('event_registrations').update({status:'cancelled'}).eq('event_id',id).eq('user_id',user.id);if(error){toast(error.message);return;}}else{const rs=store.read('registrations',[]).map(r=>r.event_id===id?{...r,status:'cancelled'}:r);store.write('registrations',rs);}await loadData();renderView();toast('You left the event.');return;}
    if(t.dataset.ewRegister){if(!requireAccount())return;const id=t.dataset.ewRegister;if(db){const {error}=await db.from('event_registrations').insert({event_id:id,user_id:user.id});if(error){toast(error.message);return;}}else{const r=store.read('registrations',[]);r.push({event_id:id,status:'registered'});store.write('registrations',r);}await db.from('notifications').insert({user_id:user.id,title:'Event registration confirmed',message:'You registered for '+(events.find(e=>e.id===id)?.title||'a community event')+'.',kind:'event'});await loadData();renderView();toast('You are registered for this event.');return;}
    if(t.dataset.ewReact){if(!requireAccount())return;const id=t.dataset.ewReact;if(db){const {error}=await db.from('post_reactions').upsert({post_id:id,user_id:user.id,reaction:'support'});if(error){toast(error.message);return;}}toast('Thanks for supporting this post.');return;}
    if(t.dataset.ewDeletePost){if(!confirm('Delete this post?'))return;const id=t.dataset.ewDeletePost;if(db&&user){const {error}=await db.from('community_posts').delete().eq('id',id);if(error){toast(error.message);return;}}else{posts=posts.filter(p=>p.id!==id);store.write('posts',posts);}await loadData();renderView();return;}
    if(t.dataset.ewCancelEvent){if(!confirm('Cancel this event?'))return;const {error}=await db.from('community_events').update({status:'cancelled'}).eq('id',t.dataset.ewCancelEvent);if(error){toast(error.message);return;}await loadData();renderView();toast('Event cancelled.');return;}
    if(t.dataset.ewDisableActivity){const {error}=await db.from('activities').update({is_active:false}).eq('id',t.dataset.ewDisableActivity);if(error){toast(error.message);return;}await loadData();renderView();toast('Activity archived.');return;}
    if(t.dataset.ewHidePost){if(!['admin','moderator'].includes(profile?.role))return;const {error}=await db.from('community_posts').update({is_hidden:true}).eq('id',t.dataset.ewHidePost);if(error){toast(error.message);return;}await loadData();renderView();toast('Post hidden from the community.');return;}
    if(t.id==='ewSignOut'){if(db)await db.auth.signOut();user=null;profile=null;updateAccountButton();showDashboard('dashboard');toast('You have signed out.');return;}
    if(t.id==='ewExport'){const blob=new Blob([JSON.stringify(logs,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='everwell-activity-history.json';a.click();URL.revokeObjectURL(url);return;}
    if(t.id==='ewEnableNotifications'){if(!('Notification'in window)){toast('This browser does not support notifications.');return;}const permission=await Notification.requestPermission();toast(permission==='granted'?'Notifications enabled.':'Notifications were not enabled.');return;}
    if(t.dataset.ewDeleteReminder){const id=t.dataset.ewDeleteReminder;if(db&&user){const {error}=await db.from('reminders').delete().eq('id',id).eq('user_id',user.id);if(error){toast(error.message);return;}reminders=reminders.filter(x=>x.id!==id);}else{reminders=reminders.filter(x=>x.id!==id);store.write('reminders',reminders);}renderView();return;}
    if(t.id==='communityButton'){showDashboard('community');return;}
    if(t.matches('.interest-card')){e.preventDefault();const title=$('h3',t)?.textContent||'';showDashboard('dashboard');setTimeout(()=>{const b=$$('[data-ew-interest]').find(x=>x.textContent.toLowerCase().includes(title.split(' ')[0].toLowerCase()));b?.click();},50);return;}
  });
  document.addEventListener('submit',onSubmit);
  document.addEventListener('change',async e=>{const select=e.target.closest('[data-ew-role]');if(!select)return;if(profile?.role!=='admin')return;const id=select.dataset.ewRole;const {error}=await db.from('profiles').update({role:select.value}).eq('id',id);if(error){toast(error.message);await loadAdminUsers();return;}toast('Member role updated.');});
  $('#ewModal').addEventListener('click',e=>{if(e.target.id==='ewModal')closeModal();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#ewModal').hidden)closeModal();});
  if(db){db.auth.onAuthStateChange(()=>{setTimeout(async()=>{await refreshSession();await loadData();updateAccountButton();},0);});}
  (async()=>{await refreshSession();await loadData();syncDailyProgress();updateAccountButton();if(user)$('#ewAdminTab').hidden=!['admin','moderator'].includes(profile?.role);})();
  const notified=new Set(store.read('notifiedReminderIds',[]));
  setInterval(async()=>{
    const now=Date.now();
    for(const reminder of [...reminders]){
      if(!reminder.enabled||new Date(reminder.remind_at).getTime()>now||notified.has(reminder.id))continue;
      notified.add(reminder.id);store.write('notifiedReminderIds',[...notified]);
      if('Notification'in window&&Notification.permission==='granted')new Notification('Everwell reminder',{body:reminder.title});
      else toast('Reminder: '+reminder.title);
      const repeat=reminder.repeat_rule;
      if(repeat==='daily'||repeat==='weekly'){
        const next=new Date(reminder.remind_at);next.setDate(next.getDate()+(repeat==='daily'?1:7));reminder.remind_at=next.toISOString();notified.delete(reminder.id);
        if(db&&user)await db.from('reminders').update({remind_at:reminder.remind_at}).eq('id',reminder.id).eq('user_id',user.id);
      }else{
        reminder.enabled=false;
        if(db&&user)await db.from('reminders').update({enabled:false}).eq('id',reminder.id).eq('user_id',user.id);
      }
      store.write('reminders',reminders);
    }
  },30000);

})();
