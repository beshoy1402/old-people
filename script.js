const completed = new Set();
const toast = document.getElementById('toast');
let toastTimer;
function showToast(message){toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),3200)}
const dateNode=document.getElementById('todayDate');
dateNode.textContent=new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'}).format(new Date());
const progressTitle=document.getElementById('progressTitle');
const progressText=document.getElementById('progressText');
const progressFill=document.getElementById('progressFill');
const progressCount=document.getElementById('progressCount');
const activities={walk:'A gentle walk',create:'Creative moment',connect:'Reach out'};
document.querySelectorAll('[data-activity]').forEach(button=>button.addEventListener('click',()=>{
  const key=button.dataset.activity;
  if(completed.has(key)){showToast('You’ve already celebrated this little win today.');return}
  completed.add(key);
  button.innerHTML='✓ Added to my day';
  button.classList.add('done');
  button.setAttribute('aria-pressed','true');
  const count=completed.size;
  progressFill.style.width=(count/3*100)+'%';
  progressCount.textContent=count+' / 3';
  progressTitle.textContent=count===3?'You made today count!':'A little win to feel good about';
  progressText.textContent=count===3?'Wonderful! You explored all three ideas.':activities[key]+' — well done for choosing yourself.';
  showToast('Lovely choice! “'+activities[key]+'” added to your day.');
}));
document.getElementById('textSize').addEventListener('click',function(){
  const enabled=document.body.classList.toggle('large-text');
  this.setAttribute('aria-pressed',String(enabled));
  this.textContent=enabled?'A−':'A+';
  showToast(enabled?'Larger text is on.':'Standard text size restored.');
});
document.getElementById('communityButton').addEventListener('click',()=>showToast('Community activities are coming soon. We’re building this space with care.'));
document.querySelectorAll('.interest-card').forEach(card=>card.addEventListener('click',event=>{
  event.preventDefault();
  showToast('We’ll add activity ideas for this interest soon.');
}));