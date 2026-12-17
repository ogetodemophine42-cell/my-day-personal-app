const app=document.querySelector('#app');
const drawer=document.querySelector('#drawer');
const scrim=document.querySelector('#scrim');

function openDrawer(open){drawer.classList.toggle('open',open);scrim.classList.toggle('open',open)}
document.querySelector('#menuButton').addEventListener('click',()=>openDrawer(true));
document.querySelector('#drawerClose').addEventListener('click',()=>openDrawer(false));
scrim.addEventListener('click',()=>openDrawer(false));

function render(page){
  const template=document.querySelector(`#${page}Template`)||document.querySelector('#homeTemplate');
  app.replaceChildren(template.content.cloneNode(true));
  openDrawer(false);
  window.scrollTo({top:0,behavior:'instant'});
  if(page==='give')setupGive();
  if(page==='prayer')setupPrayer();
  if(page==='directory')setupDirectory();
  if(page==='admin')setupAdmin();
  if(page==='login')setupLogin();
  if(page==='sermons'||page==='events')setupContent(page);
  document.title=page==='home'?'Voi Central SDA Church':`${page[0].toUpperCase()+page.slice(1)} · Voi Central SDA Church`;
}
function setupLogin(){
  const form=document.querySelector('#loginForm');
  const password=document.querySelector('#loginPassword');
  const toggle=document.querySelector('#togglePassword');
  toggle.addEventListener('click',()=>{
    const show=password.type==='password';
    password.type=show?'text':'password';
    toggle.textContent=show?'Hide':'Show';
    toggle.setAttribute('aria-label',show?'Hide password':'Show password');
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    document.querySelector('#loginStatus').textContent='Demo login submitted. Connect authentication to sign in securely.';
  });
}
function setupGive(){
  document.querySelector('#copyNumber').addEventListener('click',async event=>{
    try{await navigator.clipboard.writeText('0793294417');event.currentTarget.lastElementChild.textContent='Copied'}catch{event.currentTarget.lastElementChild.textContent='Number: 0793 294 417'}
  });
  document.querySelector('#bankInfo').addEventListener('click',()=>alert('The church office must provide confirmed bank account details before these instructions can be published.'));
}
function setupPrayer(){
  document.querySelector('#prayerForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const status=document.querySelector('#prayerStatus');
    const request={name:data.get('name'),contact:data.get('contact'),request:data.get('request'),share:data.get('share')==='on',createdAt:new Date().toISOString()};
    try{
      const response=await fetch('/api/prayerRequests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
      if(!response.ok)throw new Error('MongoDB unavailable');
      status.textContent='Thank you. Your prayer request was submitted.';
      event.currentTarget.reset();
    }catch{
      const requests=readLocal('prayerRequests',[]);
      requests.unshift(request);
      writeLocal('prayerRequests',requests);
      status.textContent='Thank you. Your prayer request was saved on this device.';
      event.currentTarget.reset();
    }
  });
}
function setupDirectory(){
  const defaults=[['Church Office','General enquiries'],['Pastoral Team','Pastoral care'],['Prayer Ministry','Prayer requests'],['Music Department','Choir and worship'],['Youth Ministry','Youth and young adults']];
  const list=document.querySelector('#directoryList');
  const draw=query=>{
    list.innerHTML=people.filter(person=>`${person.name} ${person.role}`.toLowerCase().includes(query.toLowerCase())).map(person=>`<article class="directory-card"><div class="avatar">${person.name[0]}</div><div><strong>${escapeHtml(person.name)}</strong><br><small>${escapeHtml(person.role)}</small></div></article>`).join('');
  };
  let people=defaults.map(([name,role])=>({name,role}));
  draw('');
  document.querySelector('#directorySearch').addEventListener('input',event=>draw(event.target.value));
  fetch('/api/directory').then(response=>response.ok?response.json():[]).then(items=>{
    if(items.length){people=items;draw(document.querySelector('#directorySearch').value)}
  }).catch(()=>{});
}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char])}
function readLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key))||fallback}catch{return fallback}}
function writeLocal(key,value){localStorage.setItem(key,JSON.stringify(value))}
function setupAdmin(){
  const form=document.querySelector('#adminForm'),list=document.querySelector('#adminAnnouncements');
  const draw=items=>{list.innerHTML=items.map(item=>`<article class="news-card"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.message)}</p></article>`).join('')}
  const defaults=[{title:'Sabbath Worship',message:'Sabbath School 8:30 AM · Divine Service 11:00 AM'}];
  const load=async()=>{
    try{
      const response=await fetch('/api/announcements');
      if(response.ok){draw(await response.json());return}
    }catch{}
    draw(readLocal('adminAnnouncements',defaults));
  };
  load();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const announcement={title:data.get('title'),message:data.get('message'),createdAt:new Date().toISOString()};
    try{
      const response=await fetch('/api/announcements',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(announcement)});
      if(!response.ok)throw new Error('MongoDB unavailable');
    }catch{
      const items=readLocal('adminAnnouncements',[...defaults]);
      items.unshift(announcement);
      writeLocal('adminAnnouncements',items);
    }
    event.currentTarget.reset();
    load();
  });
  setupMediaPreview();
}
function setupMediaPreview(){
  const pictureInput=document.querySelector('#picturePreviewInput');
  const videoInput=document.querySelector('#videoPreviewInput');
  const picturePreview=document.querySelector('#picturePreview');
  const videoPreview=document.querySelector('#videoPreview');
  if(!pictureInput||!videoInput||!picturePreview||!videoPreview)return;
  pictureInput.addEventListener('change',()=>{
    picturePreview.replaceChildren();
    const file=pictureInput.files?.[0];
    if(!file)return;
    const image=document.createElement('img');
    image.src=URL.createObjectURL(file);
    image.alt=file.name;
    picturePreview.append(image);
  });
  videoInput.addEventListener('change',()=>{
    videoPreview.replaceChildren();
    const file=videoInput.files?.[0];
    if(!file)return;
    const video=document.createElement('video');
    video.src=URL.createObjectURL(file);
    video.controls=true;
    videoPreview.append(video);
  });
}
function setupContent(page){
  const sermons=[
    {date:'▶',label:'Sermon',title:'Latest Sabbath Message',description:'Sample sermon entry. Approved video or audio links can be added by church administrators.'},
    {date:'♫',label:'Study',title:'Sabbath School Study',description:'Sample lesson discussion and resource entry.'}
  ];
  const events=[
    {date:'SAT',label:'Sabbath',title:'Sabbath Worship',description:'Sabbath School 8:30 AM · Divine Service 11:00 AM'},
    {date:'TBD',label:'Community',title:'Community Outreach',description:'Upcoming activity details will be announced by the church.'}
  ];
  const items=page==='sermons'?sermons:events;
  document.querySelector(page==='sermons'?'#sermonsList':'#eventsList').innerHTML=items.map(item=>`
    <article class="list-card">
      <div class="date-box">${escapeHtml(item.date)}<small>${escapeHtml(item.label)}</small></div>
      <div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></div>
    </article>`).join('');
}
function route(){const page=location.hash.slice(1)||'home';render(document.querySelector(`#${page}Template`)?page:'home')}
window.addEventListener('hashchange',route);route();
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
