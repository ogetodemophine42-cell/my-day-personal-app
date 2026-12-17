const dataKey='myDayData';
const defaults={tasks:[],habits:[],events:[],journal:[],expenses:[],health:[],goals:[]};
let data=loadData();
const today=new Date().toISOString().slice(0,10);

if('serviceWorker' in navigator){
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  });
}

function loadData(){try{return {...defaults,...JSON.parse(localStorage.getItem(dataKey)||'{}')}}catch{return {...defaults}}}
function save(){localStorage.setItem(dataKey,JSON.stringify(data))}
function uid(){return `${Date.now()}-${Math.random().toString(16).slice(2)}`}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char])}
function money(value){return Number(value).toLocaleString(undefined,{style:'currency',currency:'USD'})}

document.querySelector('#todayLabel').textContent=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric'}).format(new Date());

document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>openView(button.dataset.view)));
document.querySelectorAll('[data-open]').forEach(button=>button.addEventListener('click',()=>openView(button.dataset.open)));
function openView(name){
  document.querySelectorAll('.view').forEach(view=>view.classList.toggle('active',view.id===name));
  document.querySelectorAll('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.view===name));
  document.querySelector('#pageTitle').textContent=name==='dashboard'?'Good day':name[0].toUpperCase()+name.slice(1);
  renderAll();
  window.scrollTo({top:0,behavior:'smooth'});
}

document.querySelector('#themeButton').addEventListener('click',event=>{
  document.body.classList.toggle('dark');
  event.currentTarget.textContent=document.body.classList.contains('dark')?'Light mode':'Dark mode';
});

const storageStatus=document.querySelector('#storageStatus');

document.querySelector('#exportButton').addEventListener('click',()=>{
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=`my-day-${today}.json`;
  link.click();
  URL.revokeObjectURL(url);
  storageStatus.textContent='Backup exported';
});

document.querySelector('#importButton').addEventListener('click',()=>document.querySelector('#importFile').click());
document.querySelector('#importFile').addEventListener('change',async event=>{
  const file=event.target.files?.[0];
  if(!file)return;
  try{
    const imported=JSON.parse(await file.text());
    if(!imported || typeof imported !== 'object')throw new Error('Invalid backup');
    data={...defaults,...imported};
    save();
    renderAll();
    storageStatus.textContent='Backup imported locally';
  }catch{
    storageStatus.textContent='Could not import that backup';
  }
  event.target.value='';
});

document.querySelector('#syncButton').addEventListener('click',syncData);
let authMode='login';
let currentAccount=null;

const authPanel=document.querySelector('#authPanel');
const accountButton=document.querySelector('#accountButton');
const authForm=document.querySelector('#authForm');
const authStatus=document.querySelector('#authStatus');
const authLogout=document.querySelector('#authLogout');

function setAuthPanel(open){authPanel.classList.toggle('open',open)}
accountButton.addEventListener('click',()=>{
  if(currentAccount){authStatus.textContent=`Signed in as ${currentAccount.email}`;authLogout.hidden=false;setAuthPanel(true);return}
  setAuthPanel(true);
});
authLogout.addEventListener('click',async()=>{await logout();authLogout.hidden=true;authStatus.textContent='Signed out';setAuthPanel(false)});
document.querySelector('#authClose').addEventListener('click',()=>setAuthPanel(false));
document.querySelector('#authMode').addEventListener('click',event=>{
  authMode=authMode==='login'?'register':'login';
  document.querySelector('#authTitle').textContent=authMode==='login'?'Sign in':'Create account';
  authForm.querySelector('[type="submit"]').textContent=authMode==='login'?'Sign in':'Create account';
  event.currentTarget.textContent=authMode==='login'?'Create an account':'Already have an account? Sign in';
});

authForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const values=new FormData(authForm);
  authStatus.textContent='Please wait…';
  try{
    const response=await fetch(`/api/auth/${authMode}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:values.get('email'),password:values.get('password')})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Authentication failed');
    currentAccount=result;
    accountButton.textContent=result.email;
    storageStatus.textContent='Signed in';
    authStatus.textContent='Signed in successfully';
    await syncData();
  }catch(error){authStatus.textContent=error.message}
});

async function refreshAuth(){
  try{
    const response=await fetch('/api/auth/me');
    if(!response.ok)throw new Error();
    currentAccount=await response.json();
  }catch{currentAccount=null}
  if(currentAccount){
    accountButton.textContent=currentAccount.email;
    authLogout.hidden=false;
    storageStatus.textContent='Signed in';
  }else{
    accountButton.textContent='Sign in';
    authLogout.hidden=true;
  }
  return Boolean(currentAccount);
}

async function logout(){
  await fetch('/api/auth/logout',{method:'POST'});
  currentAccount=null;
  accountButton.textContent='Sign in';
  authLogout.hidden=true;
  storageStatus.textContent='Signed out';
}

function mergeSnapshot(local,remote){
  const merged={...defaults,...local};
  Object.keys(defaults).forEach(key=>{
    const remoteItems=Array.isArray(remote[key])?remote[key]:[];
    const localItems=Array.isArray(local[key])?local[key]:[];
    const remoteById=new Map(remoteItems.filter(item=>item&&item.id).map(item=>[item.id,item]));
    const localById=new Map(localItems.filter(item=>item&&item.id).map(item=>[item.id,item]));
    const ids=[...remoteById.keys(),...localById.keys()];
    merged[key]=[...new Set(ids)].map(id=>localById.get(id)||remoteById.get(id)).filter(Boolean);
  });
  return merged;
}

async function syncData(){
  if(!await refreshAuth()){setAuthPanel(true);storageStatus.textContent='Sign in to enable account sync';return}
  storageStatus.textContent='Syncing…';
  try{
    const getResponse=await fetch('/api/personalApp');
    if(!getResponse.ok)throw new Error('Sync unavailable');
    const remote=await getResponse.json();
    data=mergeSnapshot(data,remote);
    save();
    const postResponse=await fetch('/api/personalApp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(!postResponse.ok)throw new Error('Sync unavailable');
    renderAll();
    storageStatus.textContent='Synced with backend storage';
  }catch{
    storageStatus.textContent='Local data is available; backend sync is unavailable';
  }
}

bindForm('taskForm',form=>{
  const value=new FormData(form);data.tasks.unshift({id:uid(),title:value.get('title'),date:value.get('date')||today,done:false});save();renderAll();form.reset();
});
bindForm('habitForm',form=>{
  const value=new FormData(form);data.habits.unshift({id:uid(),title:value.get('title'),completions:[]});save();renderAll();form.reset();
});
bindForm('eventForm',form=>{
  const value=new FormData(form);data.events.unshift({id:uid(),title:value.get('title'),date:value.get('date')});save();renderAll();form.reset();
});
bindForm('journalForm',form=>{
  const value=new FormData(form);data.journal.unshift({id:uid(),title:value.get('title'),entry:value.get('entry'),date:new Date().toISOString()});save();renderAll();form.reset();
});
bindForm('expenseForm',form=>{
  const value=new FormData(form);data.expenses.unshift({id:uid(),title:value.get('title'),amount:Number(value.get('amount')),type:value.get('type'),date:today});save();renderAll();form.reset();
});
bindForm('healthForm',form=>{
  const value=new FormData(form);data.health.unshift({id:uid(),metric:value.get('metric'),value:value.get('value'),date:today});save();renderAll();form.reset();
});
bindForm('goalForm',form=>{
  const value=new FormData(form);data.goals.unshift({id:uid(),title:value.get('title'),target:Number(value.get('target'))||100,progress:0});save();renderAll();form.reset();
});
function bindForm(id,handler){document.querySelector(`#${id}`).addEventListener('submit',event=>{event.preventDefault();handler(event.currentTarget)})}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if(!button)return;
  const {action,collection,id}=button.dataset;
  if(action==='delete'){data[collection]=data[collection].filter(item=>item.id!==id);save();renderAll();return}
  if(action==='toggleTask'){const item=data.tasks.find(item=>item.id===id);if(item)item.done=!item.done;save();renderAll();return}
  if(action==='toggleHabit'){const item=data.habits.find(item=>item.id===id);if(item){item.completions=item.completions||[];item.completions.includes(today)?item.completions=item.completions.filter(date=>date!==today):item.completions.push(today)}save();renderAll();return}
  if(action==='goalAdd'){const item=data.goals.find(item=>item.id===id);if(item)item.progress=Math.min(item.target,item.progress+10);save();renderAll()}
});

function renderAll(){renderDashboard();renderTasks();renderHabits();renderEvents();renderJournal();renderBudget();renderHealth();renderGoals()}
function renderDashboard(){
  const openTasks=data.tasks.filter(task=>!task.done).length;
  const habitsDone=data.habits.filter(habit=>(habit.completions||[]).includes(today)).length;
  const income=data.expenses.filter(item=>item.type==='income').reduce((sum,item)=>sum+Number(item.amount),0);
  const expenses=data.expenses.filter(item=>item.type==='expense').reduce((sum,item)=>sum+Number(item.amount),0);
  document.querySelector('#stats').innerHTML=`<div class="stat"><strong>${openTasks}</strong><span>Open tasks</span></div><div class="stat"><strong>${habitsDone}/${data.habits.length}</strong><span>Habits done today</span></div><div class="stat"><strong>${money(income-expenses)}</strong><span>Net balance</span></div><div class="stat"><strong>${data.goals.filter(goal=>goal.progress>=goal.target).length}</strong><span>Goals completed</span></div>`;
  document.querySelector('#todayTasks').innerHTML=data.tasks.slice(0,5).map(task=>`<div class="item ${task.done?'done':''}"><input class="check" type="checkbox" ${task.done?'checked':''} data-action="toggleTask" data-collection="tasks" data-id="${task.id}" aria-label="Toggle ${escapeHtml(task.title)}"><div class="item-main"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.date||today)}</small></div></div>`).join('')||'<div class="item"><small>No tasks yet</small></div>';
  document.querySelector('#todayHabits').innerHTML=data.habits.slice(0,5).map(habit=>`<div class="item ${habitDone(habit)?'done':''}"><input class="check" type="checkbox" ${habitDone(habit)?'checked':''} data-action="toggleHabit" data-collection="habits" data-id="${habit.id}" aria-label="Toggle ${escapeHtml(habit.title)}"><div class="item-main"><strong>${escapeHtml(habit.title)}</strong></div></div>`).join('')||'<div class="item"><small>No habits yet</small></div>';
  const upcoming=[...data.events].sort((a,b)=>a.date.localeCompare(b.date)).slice(0,5);
  document.querySelector('#upcoming').innerHTML=upcoming.map(event=>`<div class="item"><div class="item-main"><strong>${escapeHtml(event.title)}</strong><small>${escapeHtml(new Date(event.date).toLocaleString())}</small></div></div>`).join('')||'<div class="item"><small>No upcoming events</small></div>';
}
function habitDone(habit){return (habit.completions||[]).includes(today)}
function renderTasks(){document.querySelector('#taskList').innerHTML=data.tasks.map(task=>`<div class="item ${task.done?'done':''}"><input class="check" type="checkbox" ${task.done?'checked':''} data-action="toggleTask" data-collection="tasks" data-id="${task.id}"><div class="item-main"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.date||today)}</small></div><button class="delete-button" data-action="delete" data-collection="tasks" data-id="${task.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No tasks yet</small></div>'}
function renderHabits(){document.querySelector('#habitList').innerHTML=data.habits.map(habit=>`<div class="item ${habitDone(habit)?'done':''}"><input class="check" type="checkbox" ${habitDone(habit)?'checked':''} data-action="toggleHabit" data-collection="habits" data-id="${habit.id}"><div class="item-main"><strong>${escapeHtml(habit.title)}</strong><small>${habitDone(habit)?'Done today':`${(habit.completions||[]).length} total check-ins`}</small></div><button class="delete-button" data-action="delete" data-collection="habits" data-id="${habit.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No habits yet</small></div>'}
function renderEvents(){document.querySelector('#eventList').innerHTML=[...data.events].sort((a,b)=>a.date.localeCompare(b.date)).map(event=>`<div class="item"><div class="item-main"><strong>${escapeHtml(event.title)}</strong><small>${escapeHtml(new Date(event.date).toLocaleString())}</small></div><button class="delete-button" data-action="delete" data-collection="events" data-id="${event.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No events yet</small></div>'}
function renderJournal(){document.querySelector('#journalList').innerHTML=data.journal.map(entry=>`<div class="item"><div class="item-main"><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(new Date(entry.date).toLocaleDateString())}</small><p>${escapeHtml(entry.entry)}</p></div><button class="delete-button" data-action="delete" data-collection="journal" data-id="${entry.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No journal entries yet</small></div>'}
function renderBudget(){
  const income=data.expenses.filter(item=>item.type==='income').reduce((sum,item)=>sum+Number(item.amount),0);
  const expense=data.expenses.filter(item=>item.type==='expense').reduce((sum,item)=>sum+Number(item.amount),0);
  document.querySelector('#budgetSummary').innerHTML=`<div><strong class="income">${money(income)}</strong><span>Income</span></div><div><strong class="expense">${money(expense)}</strong><span>Expenses</span></div><div><strong>${money(income-expense)}</strong><span>Balance</span></div>`;
  document.querySelector('#expenseList').innerHTML=data.expenses.map(item=>`<div class="item"><div class="item-main"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.date)}</small></div><strong class="${item.type==='income'?'income':'expense'}">${item.type==='income'?'+':'-'}${money(item.amount)}</strong><button class="delete-button" data-action="delete" data-collection="expenses" data-id="${item.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No budget entries yet</small></div>';
}
function renderHealth(){document.querySelector('#healthList').innerHTML=data.health.map(item=>`<div class="item"><div class="item-main"><strong>${escapeHtml(item.metric)}</strong><small>${escapeHtml(item.value)} · ${escapeHtml(item.date)}</small></div><button class="delete-button" data-action="delete" data-collection="health" data-id="${item.id}" aria-label="Delete">×</button></div>`).join('')||'<div class="item"><small>No health logs yet</small></div>'}
function renderGoals(){document.querySelector('#goalList').innerHTML=data.goals.map(goal=>{const percent=Math.min(100,Math.round(goal.progress/goal.target*100));return `<div class="item"><div class="item-main"><strong>${escapeHtml(goal.title)}</strong><small>${goal.progress} / ${goal.target}</small><div class="progress"><span style="width:${percent}%"></span></div></div><button class="secondary-button" data-action="goalAdd" data-collection="goals" data-id="${goal.id}">+10</button><button class="delete-button" data-action="delete" data-collection="goals" data-id="${goal.id}" aria-label="Delete">×</button></div>`}).join('')||'<div class="item"><small>No goals yet</small></div>'}

renderAll();
syncData();
