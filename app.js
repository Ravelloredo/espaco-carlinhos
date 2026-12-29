'use strict';
const $=id=>document.getElementById(id), config=window.CARLINHOS_CONFIG||{};
const online=Boolean(config.url&&config.publishableKey), demoKey='carlinhos-demo-v1', sessionKey='carlinhos-admin-v1';
const labels={pending:'Em análise',approved:'Confirmada',blocked:'Bloqueada',rejected:'Recusada',cancelled:'Cancelada'};
const activeStatuses=new Set(['pending','approved','blocked']);
const fmtDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'full',timeZone:'UTC'}), fmtMonth=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}), fmtMoney=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const brToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateObj=s=>new Date(s+'T12:00:00Z');
const dateKey=(y,m,d=1)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
const monthStart=s=>s.slice(0,7)+'-01';
const monthOffset=(s,n)=>{const d=dateObj(s);return dateKey(d.getUTCFullYear(),d.getUTCMonth()+n);};
const range=s=>new URLSearchParams([['event_date','gte.'+s],['event_date','lt.'+monthOffset(s,1)]]);
const digits=s=>String(s||'').replace(/\D/g,'');
const active=r=>activeStatuses.has(r.status), money=n=>fmtMoney.format(Number(n||0));
const create=(tag,classes,text)=>{const e=document.createElement(tag);if(classes)e.className=classes;if(text!=null)e.textContent=String(text);return e;};
const notice=(el,msg,kind='')=>{el.hidden=!msg;el.textContent=msg||'';el.className='notice'+(kind?' '+kind:'');};
let recoveryToken=null,recoveryReady=false;
let month=monthStart(brToday()), selected='', slots=[], ready=false, loadVersion=0, adminRows=[], adminUser=false, session=null, adminLoading=false, adminLoadVersion=0, editId=null, editVersion=null;
function demoRows(){try{return JSON.parse(localStorage.getItem(demoKey)||'[]');}catch{return [];}}
function saveDemo(rows){localStorage.setItem(demoKey,JSON.stringify(rows));}
function sorted(rows){return rows.sort((a,b)=>a.event_date.localeCompare(b.event_date));}
function duplicate(){let e=new Error('Esta data não está mais disponível. Escolha outra data.');e.code='23505';return e;}
function message(e){if(e.code==='23505')return 'Esta data já foi reservada ou está em análise. Escolha outra data.';if(e.code==='42501')return 'Acesso não permitido. Entre com uma conta administrativa autorizada.';if(e.code==='23514'||e.code==='22001')return 'Verifique os dados preenchidos e tente novamente.';if(e.status===401||e.status===403)return 'A sessão pode ter expirado ou o acesso foi negado.';if(e.status===429)return 'Muitas tentativas. Aguarde e tente novamente.';return e.friendly||'Não foi possível concluir. Confira sua conexão e tente novamente.';}
async function request(path,{method='GET',body,token,prefer}={}){
  const headers={apikey:config.publishableKey,Accept:'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  if(prefer)headers.Prefer=prefer;
  const res=await fetch(config.url.replace(/\/$/,'')+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  const text=await res.text();let val=null;try{val=JSON.parse(text);}catch{}
  if(!res.ok){const e=new Error('Falha HTTP '+res.status);e.status=res.status;e.code=val?.code;throw e;}
  return val;
}
function storeSession(data){session=data?{access_token:data.access_token,refresh_token:data.refresh_token,expires_at:data.expires_at||Math.floor(Date.now()/1000)+(data.expires_in||3600)}:null;try{if(session)sessionStorage.setItem(sessionKey,JSON.stringify(session));else sessionStorage.removeItem(sessionKey);}catch{}}
async function token(){if(!session)throw Object.assign(new Error('Sessão encerrada'),{status:401});if(session.expires_at<Math.floor(Date.now()/1000)+60){try{storeSession(await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}}));}catch(e){storeSession(null);showLogin();throw e;}}return session.access_token;}
const api={
  async availability(m){if(!online)return demoRows().filter(r=>active(r)&&r.event_date>=m&&r.event_date<monthOffset(m,1)).map(({event_date,status})=>({event_date,status}));let q=range(m);q.set('select','event_date,status');return await request('/rest/v1/reservations?'+q);},
  async submit(row){if(!online){let rows=demoRows();if(rows.some(r=>r.event_date===row.event_date&&active(r)))throw duplicate();rows.push({...row,id:crypto.randomUUID(),status:'pending',total:0,deposit:0,created_at:new Date().toISOString(),updated_at:new Date().toISOString()});saveDemo(rows);return;}await request('/rest/v1/reservations',{method:'POST',body:row,prefer:'return=minimal'});},
  async list(m){if(!online)return sorted(demoRows().filter(r=>r.event_date>=m&&r.event_date<monthOffset(m,1)));let q=range(m);q.set('select','*');q.set('order','event_date.asc,created_at.desc');return await request('/rest/v1/reservations?'+q,{token:await token()});},
  async validateAdmin(){if(!online)return adminUser;const r=await request('/rest/v1/admin_users?select=user_id',{token:await token()});return Array.isArray(r)&&r.length===1;},
  async upsert(row,id,version){if(!online){const rows=demoRows();if(active(row)&&rows.some(r=>r.id!==id&&active(r)&&r.event_date===row.event_date))throw duplicate();if(id){const i=rows.findIndex(r=>r.id===id);if(i<0||rows[i].updated_at!==version)throw Object.assign(new Error(),{friendly:'A reserva mudou. Atualize o painel.'});rows[i]={...rows[i],...row,updated_at:new Date().toISOString()};}else rows.push({...row,id:crypto.randomUUID(),created_at:new Date().toISOString(),updated_at:new Date().toISOString()});saveDemo(rows);return;}
    const jwt=await token();let result;if(id){const q=new URLSearchParams({id:'eq.'+id,updated_at:'eq.'+version});result=await request('/rest/v1/reservations?'+q,{method:'PATCH',body:row,token:jwt,prefer:'return=representation'});if(!result?.length)throw Object.assign(new Error(),{friendly:'Esta reserva foi alterada. Atualize o painel.'});}else await request('/rest/v1/reservations',{method:'POST',body:row,token:jwt,prefer:'return=minimal'});
  }
};
function renderCalendar(){
  const d=dateObj(month), y=d.getUTCFullYear(),m=d.getUTCMonth(),first=d.getUTCDay(),days=new Date(Date.UTC(y,m+1,0)).getUTCDate(),today=brToday();
  $('month-title').textContent=fmtMonth.format(d);$('prev').disabled=month<=monthStart(today);$('next').disabled=month>=monthOffset(monthStart(today),24);
  const grid=$('calendar');grid.replaceChildren();let available=0;
  for(let i=0;i<first;i++)grid.append(create('div','day-empty'));
  for(let day=1;day<=days;day++){const key=dateKey(y,m,day);const s=slots.find(r=>r.event_date===key)?.status;const past=key<today;const state=!ready?'loading':past?'past':s||'available';const b=create('button','day '+state+(selected===key?' selected':''),day);b.type='button';b.disabled=!ready||past||Boolean(s);b.dataset.date=key;b.setAttribute('aria-label',fmtDate.format(dateObj(key))+': '+(!ready?'Carregando':past?'Data passada':s?labels[s]:'Disponível'));b.setAttribute('aria-pressed',String(selected===key));if(state==='pending'||state==='approved'||state==='blocked')b.append(create('span','status-mark',state==='pending'?'●':'×'));if(!b.disabled){available++;b.addEventListener('click',()=>choose(key));}grid.append(b);}
  $('calendar-summary').textContent=ready?`${available} ${available===1?'dia disponível':'dias disponíveis'} neste mês`:'Consultando disponibilidade…';
}
function choose(key){selected=key;renderCalendar();const hint=$('selection-hint');const icon=create('div','date-icon',String(dateObj(key).getUTCDate()));const info=create('div');info.append(create('strong','',fmtDate.format(dateObj(key))),create('p','','Data selecionada. Preencha os dados abaixo.'));hint.replaceChildren(icon,info);$('reserve-fields').disabled=false;notice($('reserve-response'),'');if(window.innerWidth<700)$('reservation-panel')?.scrollIntoView({behavior:'smooth'});}
function clearSelection(){selected='';$('reserve-fields').disabled=true;$('selection-hint').replaceChildren(create('div','date-icon','▣'));const info=create('div');info.append(create('strong','','Escolha sua data'),create('p','','Selecione um dia disponível na agenda.'));$('selection-hint').append(info);}
async function loadCalendar({keep=false}={}){const version=++loadVersion,m=month;if(!keep){ready=false;slots=[];clearSelection();renderCalendar();}notice($('calendar-error'),'');try{const result=await api.availability(m);if(version!==loadVersion)return;if(!Array.isArray(result))throw Error('Resposta inválida');slots=result;ready=true;if(selected&&slots.some(r=>r.event_date===selected&&active(r)))clearSelection();renderCalendar();}catch(e){if(version!==loadVersion)return;ready=false;clearSelection();renderCalendar();notice($('calendar-error'),'Não foi possível consultar a agenda. Tente atualizar antes de solicitar uma data.','error');}}
$('prev').addEventListener('click',()=>{month=monthOffset(month,-1);loadCalendar();});$('next').addEventListener('click',()=>{month=monthOffset(month,1);loadCalendar();});$('refresh').addEventListener('click',()=>loadCalendar({keep:true}));
$('reserve-form').addEventListener('submit',async e=>{e.preventDefault();if(!selected||!ready)return;const form=e.currentTarget,f=new FormData(form),phone=digits(f.get('phone'));if(phone.length!==10&&phone.length!==11){notice($('reserve-response'),'Informe o WhatsApp com DDD (10 ou 11 números).','error');return;}const row={event_date:selected,customer_name:String(f.get('customer_name')).trim(),phone,event_type:f.get('event_type'),notes:String(f.get('notes')).trim()};if(row.customer_name.length<2){notice($('reserve-response'),'Informe seu nome completo.','error');return;}const b=$('reserve-submit');b.disabled=true;b.textContent='Enviando…';try{await api.submit(row);form.reset();clearSelection();await loadCalendar({keep:true});notice($('reserve-response'),online?'Solicitação enviada! A data está em análise. Aguarde o contato do salão para confirmação.':'Solicitação simulada. Confira o pedido no painel de demonstração.','success');}catch(err){notice($('reserve-response'),message(err),'error');if(err.code==='23505')loadCalendar({keep:true});}finally{b.disabled=false;b.textContent='Solicitar reserva →';}});
function displayView(admin){$('public-view').hidden=admin;$('admin-view').hidden=!admin;$('public-nav').classList.toggle('nav-active',!admin);$('admin-nav').classList.toggle('nav-active',admin);if(!admin){loadCalendar({keep:true});}else if(adminUser){showAdmin();}else showLogin();}
$('public-nav').onclick=()=>{location.hash='agenda';};$('admin-nav').onclick=()=>{location.hash='admin';};window.addEventListener('hashchange',()=>displayView(location.hash==='#admin'));
function loginMode(mode='login'){
  $('login-form').hidden=mode!=='login'||!online;
  $('recover-open').hidden=mode!=='login'||!online;
  $('recovery-form').hidden=mode!=='request';
  $('password-form').hidden=mode!=='password';
  $('demo-login').hidden=online;
  const title=$('login-panel').querySelector('h1'), desc=$('login-panel').querySelector('p');
  title.textContent=mode==='password'?'Defina sua nova senha.':mode==='request'?'Recupere seu acesso.':'Bem-vindo de volta.';
  desc.textContent=mode==='password'?'Escolha uma senha para acessar a área administrativa.':mode==='request'?'Enviaremos um link de recuperação para o e-mail cadastrado.':'Entre para administrar as datas e solicitações do espaço.';
}
function showLogin(){adminUser=false;adminRows=[];$('admin-panel').hidden=true;$('reservation-list').replaceChildren();$('login-panel').hidden=false;loginMode(recoveryReady&&recoveryToken?'password':'login');}
$('recover-open').onclick=()=>{notice($('login-response'),'');const previous=$('login-form').elements.email.value;$('recovery-form').elements.email.value=previous;loginMode('request');};
$('recovery-back').onclick=()=>{loginMode('login');notice($('login-response'),'');};
$('recovery-form').addEventListener('submit',async e=>{
  e.preventDefault();if(!online)return;
  const f=e.currentTarget, email=f.elements.email.value.trim(), b=$('recovery-submit');
  b.disabled=true;notice($('login-response'),'');
  try{
    await request('/auth/v1/recover?redirect_to='+encodeURIComponent(location.origin+'/'),{method:'POST',body:{email}});
    notice($('login-response'),'Se o e-mail estiver cadastrado, você receberá um link para definir sua senha. Confira a caixa de entrada e o spam.','success');
  }catch(err){notice($('login-response'),err.status===429?'Aguarde um minuto antes de pedir outro link.':'Não foi possível enviar o link. Confira o endereço e a configuração de e-mail do Supabase.','error');}
  finally{b.disabled=false;}
});
$('password-cancel').onclick=()=>{recoveryToken=null;recoveryReady=false;$('password-form').reset();showLogin();notice($('login-response'),'');};
$('password-form').addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,b=$('password-submit');
  if(!recoveryReady||!recoveryToken){notice($('login-response'),'O link não é mais válido. Solicite outro.','error');return;}
  const password=form.elements.password.value,confirmation=form.elements.confirm_password.value;
  if(password!==confirmation||password.length<10){notice($('login-response'),'As senhas devem coincidir e ter pelo menos 10 caracteres.','error');return;}
  b.disabled=true;notice($('login-response'),'');
  try{
    await request('/auth/v1/user',{method:'PUT',token:recoveryToken,body:{password}});
    try{await request('/auth/v1/logout',{method:'POST',token:recoveryToken});}catch{}
    recoveryToken=null;recoveryReady=false;storeSession(null);form.reset();showLogin();
    notice($('login-response'),'Senha definida! Entre agora com seu e-mail e a nova senha.','success');
  }catch(err){
    notice($('login-response'),err.status===401?'O link expirou. Solicite um novo link.':'Não foi possível salvar a senha. Escolha uma senha diferente e tente novamente.','error');
  }finally{b.disabled=false;}
});
async function handlePasswordRedirect(){
  const params=new URLSearchParams(location.hash.slice(1));
  if(!params.has('access_token')&&!params.has('error')&&!params.has('error_code'))return false;
  const type=params.get('type'), candidate=params.get('access_token');
  // Remove os tokens da URL antes de qualquer requisição. Nunca os armazene no navegador.
  history.replaceState(null,'',location.pathname+'#admin');
  storeSession(null);adminUser=false;displayView(true);
  if(!online||!candidate||!['recovery','invite'].includes(type)){
    notice($('login-response'),'Link inválido ou expirado. Solicite um novo link para criar sua senha.','error');return true;
  }
  notice($('login-response'),'Validando o link seguro…');
  try{
    const user=await request('/auth/v1/user',{token:candidate});
    const admins=await request('/rest/v1/admin_users?select=user_id',{token:candidate});
    if(!user?.id||!Array.isArray(admins)||!admins.some(a=>a.user_id===user.id))throw Error('Acesso não autorizado');
    recoveryToken=candidate;recoveryReady=true;loginMode('password');notice($('login-response'),'');
  }catch{recoveryToken=null;recoveryReady=false;loginMode('login');notice($('login-response'),'Este link expirou ou a conta não possui autorização administrativa. Solicite outro link.','error');}
  return true;
}
function showAdmin(){adminUser=true;$('login-panel').hidden=true;$('admin-panel').hidden=false;if(!$('admin-month').value)$('admin-month').value=month.slice(0,7);loadAdmin();}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();if(!online){notice($('login-response'),'O banco não está configurado. Use o painel de demonstração.','error');return;}const form=e.currentTarget,f=new FormData(form),b=$('login-button');b.disabled=true;notice($('login-response'),'');try{const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:String(f.get('email')).trim(),password:String(f.get('password'))}});storeSession(data);if(!await api.validateAdmin()){storeSession(null);notice($('login-response'),'Conta autenticada, mas sem acesso à administração.','error');return;}form.reset();showAdmin();}catch{storeSession(null);notice($('login-response'),'Não foi possível entrar. Confira o e-mail, senha e autorização da conta.','error');}finally{b.disabled=false;}});
$('demo-login').onclick=()=>{if(!online)showAdmin();};
$('sign-out').onclick=async()=>{if(online&&session){try{await request('/auth/v1/logout',{method:'POST',token:await token()});}catch{}}storeSession(null);showLogin();};
function renderAdmin(){const rows=adminRows;for(const [id,status]of [['pending-count','pending'],['approved-count','approved'],['blocked-count','blocked']])$(id).textContent=String(rows.filter(r=>r.status===status).length);$('deposit-count').textContent=money(rows.filter(r=>r.status==='approved').reduce((s,r)=>s+Number(r.deposit||0),0));const filter=$('filter-status').value,visible=rows.filter(r=>filter==='all'||r.status===filter);$('list-count').textContent=visible.length+' '+(visible.length===1?'registro':'registros');const list=$('reservation-list');list.replaceChildren();if(!visible.length){list.append(create('p','empty-state','Nenhum agendamento para este período.'));return;}
  for(const r of visible){const row=create('article','reservation-row'),d=dateObj(r.event_date),date=create('div','booking-date');date.append(create('strong','',String(d.getUTCDate()).padStart(2,'0')),create('span','',new Intl.DateTimeFormat('pt-BR',{month:'short',year:'numeric',timeZone:'UTC'}).format(d)));const info=create('div','booking-info');info.append(create('h3','',r.status==='blocked'?'Data bloqueada':r.customer_name||'Data bloqueada'),create('p','',r.event_type));if(r.phone){const a=create('a','','WhatsApp: '+r.phone);a.href='https://wa.me/55'+digits(r.phone);a.target='_blank';a.rel='noopener noreferrer';info.append(a);}if(r.notes)info.append(create('p','',r.notes));if(r.total>0)info.append(create('p','',`Total: ${money(r.total)} · Sinal: ${money(r.deposit)} · Saldo: ${money(Number(r.total)-Number(r.deposit))}`));const act=create('div','row-actions');act.append(create('span','status-badge '+r.status,labels[r.status]||r.status));const btns=create('div','actions');const add=(caption,fn,kind='secondary')=>{const b=create('button',kind,caption);b.onclick=fn;btns.append(b);};if(r.status==='pending'){add('Aprovar',()=>changeStatus(r,'approved'),'primary');add('Recusar',()=>changeStatus(r,'rejected'));}if(r.status==='approved'||r.status==='blocked')add(r.status==='blocked'?'Liberar':'Cancelar',()=>changeStatus(r,'cancelled'));add('Editar',()=>openEdit(r));act.append(btns);row.append(date,info,act);list.append(row);}}
async function loadAdmin(){const m=$('admin-month').value;if(!m||!adminUser)return;const version=++adminLoadVersion;adminLoading=true;notice($('admin-response'),'');try{const result=await api.list(m+'-01');if(version!==adminLoadVersion||!adminUser)return;adminRows=result;renderAdmin();}catch(e){if(version!==adminLoadVersion)return;adminRows=[];renderAdmin();notice($('admin-response'),message(e),'error');}finally{if(version===adminLoadVersion)adminLoading=false;}}
$('admin-month').onchange=loadAdmin;$('filter-status').onchange=renderAdmin;$('admin-refresh').onclick=loadAdmin;
async function changeStatus(row,status){if(adminLoading||!adminUser)return;const action={approved:'aprovar',rejected:'recusar',cancelled:'cancelar / liberar'}[status];if(!window.confirm(`Deseja ${action} a data ${row.event_date.split('-').reverse().join('/')}?`))return;try{await api.upsert({...row,status},row.id,row.updated_at);await loadAdmin();notice($('admin-response'),'Status atualizado com sucesso.','success');}catch(e){notice($('admin-response'),message(e),'error');}}
function editBlock(){const f=$('edit-form'),blocked=f.elements.status.value==='blocked'||(f.elements.event_type.value==='Bloqueio'&&f.elements.status.value==='cancelled');$('edit-client').hidden=blocked;for(const input of $('edit-client').querySelectorAll('input,select'))input.disabled=blocked;}
function openEdit(row){const f=$('edit-form');f.reset();editId=row?.id||null;editVersion=row?.updated_at||null;$('edit-title').textContent=row?'Editar reserva':'Nova reserva / bloqueio';f.elements.event_date.value=row?.event_date||brToday();f.elements.status.value=row?.status||'approved';f.elements.customer_name.value=row?.customer_name||'';f.elements.phone.value=row?.phone||'';f.elements.event_type.value=row?.event_type==='Bloqueio'?'Outro':row?.event_type||'Outro';f.elements.notes.value=row?.notes||'';f.elements.total.value=row?.total||0;f.elements.deposit.value=row?.deposit||0;notice($('edit-response'),'');editBlock();$('edit-dialog').showModal();}
$('manual-new').onclick=()=>openEdit(null);$('close-edit').onclick=()=>$('edit-dialog').close();$('edit-form').elements.status.onchange=editBlock;
$('edit-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget.elements,blocked=f.status.value==='blocked';const row={event_date:f.event_date.value,status:f.status.value,customer_name:blocked?'':f.customer_name.value.trim(),phone:blocked?'':digits(f.phone.value),event_type:blocked?'Bloqueio':f.event_type.value,notes:f.notes.value.trim(),total:blocked?0:Number(f.total.value),deposit:blocked?0:Number(f.deposit.value)};if(!blocked&&(row.customer_name.length<2||![10,11].includes(row.phone.length)||row.deposit>row.total)){notice($('edit-response'),'Verifique nome, telefone com DDD e valores. O sinal não pode exceder o total.','error');return;}const b=$('edit-submit');b.disabled=true;try{await api.upsert(row,editId,editVersion);$('edit-dialog').close();$('admin-month').value=row.event_date.slice(0,7);await loadAdmin();notice($('admin-response'),'Registro salvo.','success');}catch(err){notice($('edit-response'),message(err),'error');}finally{b.disabled=false;}});
$('print').onclick=async()=>{month=$('admin-month').value+'-01';history.replaceState(null,'','#agenda');displayView(false);await loadCalendar();if(ready)window.print();};
async function init(){if(await handlePasswordRedirect())return;if(!online){$('demo-banner').hidden=false;$('demo-login').hidden=false;$('login-form').hidden=true;}else{try{session=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(session)adminUser=await api.validateAdmin();if(!adminUser)storeSession(null);}catch{storeSession(null);}}displayView(location.hash==='#admin');}
setInterval(()=>{if(!document.hidden&&!$('public-view').hidden)loadCalendar({keep:true});},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('public-view').hidden)loadCalendar({keep:true});});init();
