// ══════════════════════════════════════════════
// CONFIG FIREBASE — NE PAS PARTAGER CE FICHIER
// ══════════════════════════════════════════════
const FB = {
  apiKey:            "AIzaSyBDrwxVRNrUAiNkPsdgI6MCV7DGePRTNuE",
  authDomain:        "phoenix-sono.firebaseapp.com",
  databaseURL:       "https://phoenix-sono-default-rtdb.firebaseio.com",
  projectId:         "phoenix-sono",
  storageBucket:     "phoenix-sono.firebasestorage.app",
  messagingSenderId: "621387529635",
  appId:             "1:621387529635:web:f39bb82c2170b19daa2e16"
};

const GESTION_EMAIL = 'greatlion.exe@gmail.com'; // conservé pour compatibilité historique

// ── COMPTES & RÔLES ──
// technique  = Directeur Technique (accès complet)
// general    = Directeur Général (accès complet)
// marketing  = Directeur Marketing (espace dédié : Publicité, Demandes, Analyse IA, Locations en lecture seule)
// action     = Actionnaire / autre compte (lecture seule, comme avant)
const ROLE_EMAILS = {
  'greatlion.exe@gmail.com':     'technique',
  'kkouassijudicael@gmail.com':  'general',
  'anguiri24@gmail.com':         'marketing'
};
const ROLE_LABELS = {
  'technique': 'Directeur Technique',
  'general':   'Directeur Général',
  'marketing': 'Directeur Marketing',
  'action':    'Actionnaire — Lecture seule'
};
function hasFullAccess(){ return role==='technique' || role==='general'; }
function canManagePub(){ return hasFullAccess() || role==='marketing'; }
function canManageLeads(){ return hasFullAccess() || role==='marketing'; }

let role=null, db=null, configured=false, _showSoldesOnly=false;
let phxShowArchivedInvoices=false, phxShowArchivedLocations=false;
let phxMissing=new Set();
const phxAvailable=(...keys)=>keys.every(key=>!phxMissing.has(key));

// ── SÉCURITÉ : échappement HTML pour toute donnée saisie par le public ──
function escapeHTML(str){
  if(str===null||str===undefined) return '';
  return String(str).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
let _clients={}, _factures={}, _locations={}, _depenses={}, _demandes={}, _equipements={}, _devis={}, _autresEntrees={}, _pv={}, _recus={};
let _locFilterClient='', _locFilterFrom='', _locFilterTo='';

try {
  firebase.initializeApp(FB);
  db = firebase.database();
  firebase.auth(); // initialize auth
  configured = true;
} catch(e){ console.warn('Firebase:', e); }

document.getElementById('yr').textContent = new Date().getFullYear();
// Load gallery for public visitors (no login required)
setTimeout(function(){ if(typeof loadPubGallery==='function') loadPubGallery(); }, 800);
setTimeout(function(){ if(typeof loadPubCounter==='function') loadPubCounter(); }, 800);
setTimeout(function(){ if(typeof loadPubCalendar==='function') loadPubCalendar(); }, 800);
setTimeout(function(){ if(typeof initSplashScreen==='function') initSplashScreen(); }, 800);

let _splashTimer=null;
async function initSplashScreen(){
  try{
    const splash = await dbGet('splashAd');
    if(!splash || !splash.src) return; // pas d'affiche définie = pas d'écran d'accueil
    document.getElementById('splash-img').src = splash.src;
    const el = document.getElementById('splash-screen');
    el.style.display = 'flex';
    document.body.style.overflow='hidden';
    let n=5;
    const countEl=document.getElementById('splash-count');
    _splashTimer = setInterval(function(){
      n--;
      if(countEl) countEl.textContent = n;
      if(n<=0) closeSplash();
    }, 1000);
  }catch(e){ console.warn('splash:', e); }
}

function closeSplash(){
  if(_splashTimer) clearInterval(_splashTimer);
  const el = document.getElementById('splash-screen');
  if(el) el.style.display='none';
  document.body.style.overflow='';
}

function fmt(n){ return (Number(n)||0).toLocaleString('fr-FR')+' FCFA'; }

function toFrench(n){
  n=Math.round(Math.abs(n));
  if(!n) return 'Zéro franc CFA';
  const u=['','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'];
  function b100(n,fin){
    if(!n) return '';
    if(n<20) return u[n];
    const t=Math.floor(n/10),r=n%10,T={2:'vingt',3:'trente',4:'quarante',5:'cinquante',6:'soixante'};
    if(t<=6){if(!r)return T[t];if(r===1)return T[t]+' et un';return T[t]+'-'+u[r];}
    if(t===7){const x=n-60;if(x===11)return 'soixante et onze';return 'soixante-'+u[x];}
    const x=n-80;if(!x)return fin?'quatre-vingts':'quatre-vingt';return 'quatre-vingt-'+u[x];
  }
  function b1000(n,fin){
    if(!n)return '';if(n<100)return b100(n,fin);
    const h=Math.floor(n/100),r=n%100;
    if(!r)return h===1?'cent':u[h]+(fin?' cents':' cent');
    return(h===1?'cent':u[h]+' cent')+' '+b100(r,fin);
  }
  const mil=Math.floor(n/1000000),thou=Math.floor((n%1000000)/1000),uni=n%1000;
  const parts=[];
  if(mil) parts.push(mil===1?'un million':b1000(mil,false)+' millions');
  if(thou) parts.push(thou===1?'mille':b1000(thou,false)+' mille');
  if(uni) parts.push(b1000(uni,true));
  const s=parts.join(' '),de=(mil&&!thou&&!uni)?' de':'';
  return s.charAt(0).toUpperCase()+s.slice(1)+de+' '+(n>1?'francs CFA':'franc CFA');
}

function statusBadge(s){
  const m={'Payé':'badge-green','Terminée':'badge-green','Disponible':'badge-green','Solde en Attente':'badge-yellow','Acompte Payé':'badge-yellow','Réservée':'badge-yellow','En cours':'badge-yellow','nouvelle':'badge-orange','traitée':'badge-green','Impayé':'badge-red'};
  return s?`<span class="badge ${m[s]||'badge-blue'}">${s}</span>`:'';
}

function clientName(id){ const c=_clients[id]; return phxEsc(c?c.nom:id||'—'); }

// ── DATA LAYER ──
async function dbGet(p){ if(configured){const s=await db.ref(p).once('value');return s.val();}const [group,...keys]=p.split('/');return keys.reduce((v,key)=>v?.[key],JSON.parse(localStorage.getItem('phx:'+group)||'null'))??null; }
async function dbSet(path,value){
  if(configured){ await db.ref(path).set(value); return; }
  const [group,...keys]=path.split('/');
  if(!keys.length){ localStorage.setItem('phx:'+group,JSON.stringify(value)); return; }
  const data=JSON.parse(localStorage.getItem('phx:'+group)||'{}');
  const parent=keys.slice(0,-1).reduce((node,key)=>node[key]??=(Object.create(null)),data);
  parent[keys.at(-1)]=value;
  localStorage.setItem('phx:'+group,JSON.stringify(data));
}
async function dbPush(p,v){ if(configured){const r=db.ref(p).push();await r.set({...v,_id:r.key});return r.key;}const k='k'+Date.now();const e=JSON.parse(localStorage.getItem('phx:'+p)||'{}');e[k]={...v,_id:k};localStorage.setItem('phx:'+p,JSON.stringify(e));return k; }
async function dbUpdate(p,k,v){ if(configured){await db.ref(p+'/'+k).update(v);}else{const e=JSON.parse(localStorage.getItem('phx:'+p)||'{}');e[k]={...(e[k]||{}),...v};localStorage.setItem('phx:'+p,JSON.stringify(e));} }
async function dbDelete(p,k){ if(configured){await db.ref(p+'/'+k).remove();}else{const e=JSON.parse(localStorage.getItem('phx:'+p)||'{}');delete e[k];localStorage.setItem('phx:'+p,JSON.stringify(e));} }

// ── MOBILE NAV ──
function toggleMobileNav(){
  const m=document.getElementById('navMobile');
  const btn=document.getElementById('navToggleBtn');
  const open=m.classList.toggle('open');
  btn.textContent=open?'✕':'☰';
  btn.setAttribute('aria-label',open?'Fermer le menu':'Ouvrir le menu');
}
function closeMobileNav(){
  document.getElementById('navMobile').classList.remove('open');
  document.getElementById('navToggleBtn').textContent='☰';
  document.getElementById('navToggleBtn').setAttribute('aria-label','Ouvrir le menu');
}

// ── BOOKING PUBLIC ──
function clearFieldError(id){
  document.getElementById(id).classList.remove('field-error');
  const err=document.getElementById(id+'Err');
  if(err) err.classList.remove('show');
}
function setFieldError(id, msg){
  document.getElementById(id).classList.add('field-error');
  const err=document.getElementById(id+'Err');
  if(err){ if(msg) err.textContent=msg; err.classList.add('show'); }
}
async function submitBooking(){
  const nomEl=document.getElementById('bNom'), telEl=document.getElementById('bTel');
  const nom=nomEl.value.trim(), tel=telEl.value.trim().replace(/[\s.-]/g,'');
  ['bNom','bTel'].forEach(clearFieldError);

  let valid=true;
  if(nom.length<2){ setFieldError('bNom'); valid=false; }
  // Numéro ivoirien : +225/00225 optionnel suivi de 8 à 10 chiffres, ou 10 chiffres locaux
  const phoneOk=/^(\+225|00225)?[0-9]{8,10}$/.test(tel);
  if(!phoneOk){ setFieldError('bTel'); valid=false; }
  if(!valid) return;

  await dbPush('demandes',{nom,tel,date:document.getElementById('bDate').value,forfait:document.getElementById('bForfait').value,message:document.getElementById('bMsg').value,statut:'nouvelle',recu:new Date().toISOString()});
  document.getElementById('bOk').style.display='block';
  ['bNom','bTel','bDate','bMsg'].forEach(id=>document.getElementById(id).value='');
}


// ── LOGIN ──
function openLogin(){
  const ov = document.getElementById('loginOverlay');
  ov.style.display='flex';
  ov.classList.add('show');
  document.getElementById('loginEmail').value='';
  document.getElementById('loginPassword').value='';
  document.getElementById('loginErr').style.display='none';
  setTimeout(()=>document.getElementById('loginEmail').focus(),100);
}
function closeLogin(){
  const ov = document.getElementById('loginOverlay');
  ov.style.display='none';
  ov.classList.remove('show');
}

async function tryLogin(){
  const email=document.getElementById('loginEmail').value.trim();
  const pass=document.getElementById('loginPassword').value;
  const errEl=document.getElementById('loginErr');
  errEl.style.display='none';
  if(!email||!pass){ errEl.textContent='Veuillez remplir les deux champs.';errEl.style.display='block';return; }
  try{
    const cred = await firebase.auth().signInWithEmailAndPassword(email, pass);
    role = ROLE_EMAILS[cred.user.email] || 'action';
    closeLogin();
    document.getElementById('pub').style.display='none';
    const d=document.getElementById('dash');d.classList.add('show');d.style.display='block';
    document.getElementById('rolePill').textContent = ROLE_LABELS[role] || ROLE_LABELS['action'];
    applyRoleTabVisibility();
    try{
      await renderDash();
    } catch(dashErr){
      console.error('Erreur au chargement du tableau de bord:', dashErr);
      showToast('⚠ Certaines données n\'ont pas pu se charger — rechargez la page.', 'red');
    }
  } catch(e){
    const messages = {
      'auth/wrong-password': 'Email ou mot de passe incorrect.',
      'auth/user-not-found': 'Email ou mot de passe incorrect.',
      'auth/invalid-credential': 'Email ou mot de passe incorrect.',
      'auth/too-many-requests': 'Trop de tentatives de connexion rapprochées. Attendez 1 à 2 minutes avant de réessayer (protection Firebase, pas un problème avec vos identifiants).',
      'auth/network-request-failed': 'Problème de connexion internet. Vérifiez votre réseau et réessayez.',
      'auth/user-disabled': 'Ce compte a été désactivé.',
    };
    errEl.textContent = messages[e.code] || ('Erreur de connexion : ' + (e.code || e.message));
    errEl.style.display='block';
  }
}

// ── Affiche uniquement les onglets pertinents selon le rôle connecté ──
function applyRoleTabVisibility(){
  document.getElementById('gestion-solde').hidden=role==='marketing';
  const marketingTabs = ['marketing','locations','demandes','pub','ia'];
  document.querySelectorAll('.dash-tab[data-tab]').forEach(t=>{
    const tab = t.dataset.tab;
    if(role==='marketing'){
      t.style.display = marketingTabs.includes(tab) ? '' : 'none';
    } else {
      t.style.display = tab==='marketing' ? 'none' : '';
    }
  });
  // Onglet d'atterrissage par défaut selon le rôle
  document.querySelectorAll('.dash-tab').forEach(x=>x.classList.remove('on'));
  document.querySelectorAll('.dash-panel').forEach(x=>x.classList.remove('on'));
  const landingTab = role==='marketing' ? 'marketing' : 'apercu';
  const tEl = document.querySelector(`.dash-tab[data-tab="${landingTab}"]`);
  const pEl = document.getElementById('p-'+landingTab);
  if(tEl) tEl.classList.add('on');
  if(pEl) pEl.classList.add('on');
}

async function logout(){
  await firebase.auth().signOut();
  phxLedger=null; phxPendingImport=null;
  role=null;
  backToSite();
}

function backToSite(){
  document.getElementById('pub').style.display='';
  document.getElementById('dash').classList.remove('show');
  document.getElementById('dash').style.display='none';
}

async function resetPassword(){
  const email=document.getElementById('loginEmail').value.trim();
  if(!email){ alert("Entrez votre adresse email d'abord."); return; }
  try{
    await firebase.auth().sendPasswordResetEmail(email);
    alert('Email de réinitialisation envoyé à '+email+'. Vérifiez votre boîte mail.');
  } catch(e){
    alert('Erreur : '+e.message);
  }
}

// ── TABS ──
function toggleDashMenu(){
  document.getElementById('dashTabs').classList.toggle('open');
  document.getElementById('dashOverlay').classList.toggle('open');
}
document.getElementById('dashTabs').addEventListener('click',function(e){
  const t=e.target.closest('.dash-tab');if(!t)return;
  document.querySelectorAll('.dash-tab').forEach(x=>x.classList.remove('on'));
  document.querySelectorAll('.dash-panel').forEach(x=>x.classList.remove('on'));
  t.classList.add('on');
  const panel=document.getElementById('p-'+t.dataset.tab);
  panel.classList.add('on');
  panel.style.animation='none';
  panel.offsetHeight; // force reflow
  panel.style.animation='';
  document.getElementById('dashTabs').classList.remove('open');
  document.getElementById('dashOverlay').classList.remove('open');
});

// ══════════════════════════════════════════════
// ESPACE PRIVÉ
// ══════════════════════════════════════════════
const MOIS=['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];

async function renderDash(){
  const keys = ['demandes','equipements','devis','pv','recus','locations','clients','factures','depenses','autresEntrees','paiements','prets','remboursements'];
  const restricted = ['factures','depenses','autresEntrees','paiements','prets','remboursements','pv','recus','devis'];
  const results = await Promise.allSettled(keys.map(key => role==='marketing'&&restricted.includes(key) ?
    Promise.resolve(null) : dbGet(key)));
  const [dem,eq,dv,pv,recus,lo,cl,fa,de,ae,pay,loans,refunds] = results.map(result => result.status === 'fulfilled' ? result.value || {} : {});
  _demandes=dem; _equipements=eq; _devis=dv; _pv=pv; _recus=recus; _locations=lo; _clients=cl;
  _factures=fa; _depenses=Object.fromEntries(Object.entries(de).filter(([,d])=>!phxCancelled(d))); _autresEntrees=ae;
  phxMissing=new Set(keys.filter((_,index)=>results[index].status==='rejected'));
  phxLedger=role==='marketing'?null:{
    Locations:lo,Clients:cl,Factures:fa,Depenses:_depenses,AutresEntrees:ae,Paiements:pay,Prets:loans,Remboursements:refunds
  };
  const labels={demandes:'Demandes',equipements:'Inventaire',devis:'Devis',pv:'PV',recus:'Reçus',
    locations:'Locations',clients:'Clients',factures:'Factures',depenses:'Dépenses',autresEntrees:'Autres entrées',
    paiements:'Journal des paiements',prets:'Prêts',remboursements:'Journal des remboursements'};
  const warning=document.getElementById('gestion-chargement');
  warning.hidden=!phxMissing.size;
  warning.textContent=phxMissing.size?'Données non chargées — '+[...phxMissing].map(key=>labels[key]).join(', ')+'. Les autres rubriques restent disponibles.':'';
  for(const [i,result] of results.entries()) if(result.status==='rejected'){
    console.warn('Chargement Firebase',keys[i],result.reason?.code||result.reason?.message||'erreur inconnue');
  }
  const render=(key,table,handler,form)=>{
    if(phxAvailable(key)) handler();
    else {
      const node=document.getElementById(table);
      if(node) node.textContent=labels[key]+' : lecture indisponible.';
      const fields=form&&document.getElementById(form);
      if(fields) fields.innerHTML='';
    }
  };
  render('locations','l-tbl',renderLocations,'l-form');
  render('demandes','dem-tbl',renderDemandes);
  renderPub(); renderMarketing(); loadPubGallery();
  if(role==='marketing'){ renderIA(); return; }
  renderApercu();
  renderFactures();
  render('clients','c-tbl',renderClients,'c-form');
  render('depenses','d-tbl',renderDepenses,'d-form');
  render('equipements','inv-tbl',renderInventaire,'inv-form');
  render('devis','dv-tbl',renderDevis,'dv-form');
  renderIA();
  render('autresEntrees','ae-tbl',renderAutresEntrees,'ae-form');
  render('pv','pv-list',renderPV);
  render('recus','recus-list',renderRecus);
  phxMountExcel();
  if(phxAvailable('prets','remboursements')&&phxLedger) phxRender(phxLedger);
  else document.getElementById('phx-loans').textContent='Le suivi des prêts est incomplet. Vérifiez les droits sur les rubriques indiquées.';
  if(hasFullAccess()&&phxAvailable('locations')) publishPublicData(Object.values(lo)).catch(console.warn);
}

function renderApercu(){
  const exportArea = document.getElementById('export-btn-area');
  const paymentsReady=phxAvailable('factures','paiements');
  const loansReady=phxAvailable('prets','remboursements');
  const cashReady=paymentsReady&&loansReady&&phxAvailable('autresEntrees','depenses');
  exportArea.innerHTML = hasFullAccess() && phxLedger && cashReady && phxAvailable('clients','locations') ?
    '<button class="btn btn-ghost" onclick="exporterExcel(this)">Exporter le rapport Excel</button>' : '';
  const netChip = document.getElementById('netChipVal');
  if(!phxLedger){
    netChip.textContent='—';
    for(const id of ['kpis','month-point','solde-alert','source-breakdown','rank-section','apercu-charts'])
      document.getElementById(id).innerHTML='';
    return;
  }
  const d=phxLedger, totals=phxSummary(d);
  const card = (label,value) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-val">${value==null?'Indisponible':fmt(value)}</div></div>`;
  netChip.textContent=cashReady?fmt(totals.cash):'—';
  netChip.className=cashReady?'v '+(totals.cash>=0?'pos':'neg'):'v';
  document.getElementById('kpis').innerHTML=[
    ['Versements clients',paymentsReady?totals.received:null], ['Montant facturé',phxAvailable('factures')?totals.billed:null], ['Reste à encaisser',paymentsReady?totals.due:null],
    ['Autres entrées',phxAvailable('autresEntrees')?totals.other:null], ['Dépenses',phxAvailable('depenses')?totals.expenses:null],
    ['Prêts reçus',phxAvailable('prets')?totals.borrowed:null], ['Prêts remboursés',loansReady?totals.repaid:null],
    ['Dette restante',loansReady?totals.debt:null], ['Solde des mouvements saisis',cashReady?totals.cash:null]
  ].map(([label,value])=>card(label,value)).join('');
  document.getElementById('solde-alert').innerHTML =
    (paymentsReady&&totals.historicalReceived ? `<p>Le cumul inclut ${fmt(totals.historicalReceived)} repris des anciennes factures. Ces versements sans date connue ne sont pas affectés à un mois.</p>` : '') +
    (paymentsReady&&totals.pending ? `<p><button class="btn btn-ghost btn-sm" onclick="gotoTab('factures'); clearSoldesFilter();">${totals.pending} facture(s) avec encaissement à vérifier</button></p>` : '') +
    (paymentsReady&&totals.due ? '<button class="btn btn-ghost btn-sm" onclick="gotoSoldes()">Voir les soldes clients</button>' : '') +
    (cashReady&&totals.anomalies ? `<p>${totals.anomalies} mouvement(s) ou dossier(s) à contrôler (paiement orphelin, excédentaire ou sur facture annulée).</p>` : '');
  const month = phxToday().slice(0,7);
  const inMonth = rows => phxSum(rows.filter(row=>String(row.date||'').startsWith(month)));
  const received = inMonth(totals.payments), other = inMonth(Object.values(d.AutresEntrees)), expenses = inMonth(Object.values(d.Depenses));
  const loans = inMonth(Object.values(d.Prets)), refunds = inMonth(totals.refunds);
  document.getElementById('month-point').innerHTML = `<h3>Mouvements du mois · ${month}</h3><div class="stat-cards">${[
    ['Versements clients',paymentsReady?received:null], ['Autres entrées',phxAvailable('autresEntrees')?other:null],
    ['Dépenses',phxAvailable('depenses')?expenses:null], ['Prêts reçus',phxAvailable('prets')?loans:null],
    ['Remboursements',loansReady?refunds:null], ['Variation du mois',cashReady?received+other+loans-expenses-refunds:null]
  ].map(([label,value])=>card(label,value)).join('')}</div><p class="panel-sub">Le solde des mouvements part de zéro. Le solde bancaire ou la caisse réelle peuvent inclure un solde de départ et des opérations à saisir.</p>`;
}



function renderMarketing(){
  const kpisEl = document.getElementById('mk-kpis');
  if(!kpisEl) return; // rôles sans accès à ce panneau

  const dem = Object.values(_demandes);
  const lo = Object.values(_locations).filter(l=>!phxCancelled(l));
  const nvl = dem.filter(d=>d.statut==='nouvelle').length;

  // Formule la + / - demandée (sur les locations réelles)
  const byForfait={};
  lo.forEach(l=>{ if(l.forfait) byForfait[l.forfait]=(byForfait[l.forfait]||0)+1; });
  const forfaitEntries = Object.entries(byForfait).sort((a,b)=>b[1]-a[1]);
  const topForfait = forfaitEntries[0];
  const flopForfait = forfaitEntries[forfaitEntries.length-1];

  kpisEl.innerHTML = `<div class="kpis">
    <div class="kpi clickable" onclick="gotoTab('demandes')" title="Voir les demandes"><div class="kpi-label">Nouvelles demandes ↗</div><div class="kpi-val ${nvl>0?'neg':''}">${nvl}</div></div>
    <div class="kpi"><div class="kpi-label">Total demandes reçues</div><div class="kpi-val">${dem.length}</div></div>
    <div class="kpi"><div class="kpi-label">Offre la + demandée</div><div class="kpi-val pos" style="font-size:15px">${topForfait?topForfait[0]:'—'}</div></div>
    <div class="kpi"><div class="kpi-label">Offre à relancer</div><div class="kpi-val" style="font-size:15px">${flopForfait?flopForfait[0]:'—'}</div></div>
  </div>`;

  // Idée de publicité du jour (réutilise l'heuristique existante)
  const idee = document.getElementById('mk-idee');
  if(idee){
    idee.innerHTML = `<div class="rank-section">
      <div class="rank-title">💡 Idée de publicité du jour</div>
      <div style="margin-top:10px;font-size:14px;line-height:1.6">${genererIdeePub().replace('💡 **Idée de publicité du jour**\\n\\n','')}</div>
    </div>`;
  }

  // Meilleurs / pires mois PAR NOMBRE DE RÉSERVATIONS (pas de montant FCFA)
  const rankEl = document.getElementById('mk-rank');
  if(rankEl){
    const byMonthCount={};
    lo.forEach(l=>{ if(!l.debut) return; const m=l.debut.substring(0,7); byMonthCount[m]=(byMonthCount[m]||0)+1; });
    const months = Object.keys(byMonthCount).sort();
    if(months.length>=2){
      const sorted=[...months].sort((a,b)=>byMonthCount[b]-byMonthCount[a]);
      const top3=sorted.slice(0,3);
      const flop3=[...sorted].reverse().slice(0,3);
      const medals=['🥇','🥈','🥉'];
      const lbl=m=>{const[y,mo]=m.split('-');return MOIS[parseInt(mo)-1]+' '+y.slice(2);};
      rankEl.innerHTML=`<div class="rank-section">
        <div class="rank-title">Mois les + / - actifs (nombre de prestations)</div>
        <div class="rank-sub">Pour savoir quand lancer une campagne de relance</div>
        <div class="rank-cols">
          <div>
            <div class="rank-col-title" style="color:var(--dgreen)">▲ Top 3</div>
            ${top3.map((m,i)=>`<div class="rank-item"><span class="rank-medal">${medals[i]}</span><span class="rank-month">${lbl(m)}</span><span class="rank-amt">${byMonthCount[m]}</span></div>`).join('')}
          </div>
          <div>
            <div class="rank-col-title" style="color:var(--dred)">▼ À relancer</div>
            ${flop3.map((m,i)=>`<div class="rank-item"><span class="rank-medal">${i+1}</span><span class="rank-month">${lbl(m)}</span><span class="rank-amt">${byMonthCount[m]}</span></div>`).join('')}
          </div>
        </div>
      </div>`;
    } else rankEl.innerHTML='';
  }

  // Aperçu des dernières demandes (raccourci vers l'onglet complet)
  const prevEl = document.getElementById('mk-demandes-preview');
  if(prevEl){
    const recent = [...dem].sort((a,b)=>b.recu>a.recu?1:-1).slice(0,5);
    prevEl.innerHTML = `<div class="rank-section">
      <div class="rank-title" style="display:flex;justify-content:space-between;align-items:center">
        <span>Dernières demandes reçues</span>
        <button class="btn btn-ghost btn-sm" onclick="gotoTab('demandes')">Voir tout →</button>
      </div>
      ${recent.length ? recent.map(d=>`<div class="rank-item"><span class="rank-month">${escapeHTML(d.nom)} — ${escapeHTML(d.forfait||'')}</span><span class="rank-amt">${statusBadge(d.statut)}</span></div>`).join('') : '<div class="empty">Aucune demande reçue pour le moment.</div>'}
    </div>`;
  }
}

// ── Bascule vers un onglet donné par son data-tab (utilitaire réutilisable) ──
function gotoTab(tabName){
  document.querySelectorAll('.dash-tab').forEach(x=>x.classList.remove('on'));
  document.querySelectorAll('.dash-panel').forEach(x=>x.classList.remove('on'));
  const t = document.querySelector(`.dash-tab[data-tab="${tabName}"]`);
  const p = document.getElementById('p-'+tabName);
  if(t) t.classList.add('on');
  if(p) p.classList.add('on');
  document.getElementById('dashTabs').classList.remove('open');
  document.getElementById('dashOverlay').classList.remove('open');
}

// ══════════════════════════════════════════════
// LECTURE DE FICHIER PARTAGÉE (image compressée ou PDF)
// utilisée par PV de réunion et Reçus
// ══════════════════════════════════════════════
function readAttachmentFile(file){
  return new Promise((resolve, reject)=>{
    const isPdf = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    if(!isPdf && !isImage){ reject('Formats acceptés : image (JPG/PNG) ou PDF.'); return; }
    const reader = new FileReader();
    reader.onerror = ()=>reject('Erreur de lecture du fichier.');
    if(isImage){
      reader.onload = function(e){
        const img = new Image();
        img.onerror = ()=>reject('Impossible de lire cette image.');
        img.onload = function(){
          const canvas = document.createElement('canvas');
          const maxDim = 1400;
          let w=img.width, h=img.height;
          if(w>maxDim){ h=Math.round(h*maxDim/w); w=maxDim; }
          if(h>maxDim){ w=Math.round(w*maxDim/h); h=maxDim; }
          canvas.width=w; canvas.height=h;
          canvas.getContext('2d').drawImage(img,0,0,w,h);
          const src = canvas.toDataURL('image/jpeg',0.82);
          if(src.length>3500000){ reject('Image trop grande même compressée — essayez une photo plus petite.'); return; }
          resolve({type:'image', src, fileName:file.name});
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = function(e){
        const src = e.target.result;
        if(src.length>3500000){ reject('PDF trop volumineux (max ~2,5 Mo) — essayez de le compresser.'); return; }
        resolve({type:'pdf', src, fileName:file.name});
      };
      reader.readAsDataURL(file);
    }
  });
}

// ══════════════════════════════════════════════
// PV DE RÉUNION — photo ou PDF du compte-rendu
// ══════════════════════════════════════════════
function renderPV(){
  const formEl = document.getElementById('pv-form');
  if(!formEl) return;
  const today = new Date().toISOString().slice(0,10);
  if(hasFullAccess()){
    formEl.innerHTML = `<div class="mini-form">
      <div class="fg"><label>Date de la réunion</label><input id="pvDate" type="date" value="${today}"></div>
      <div class="fg form-full"><label>Titre</label><input id="pvTitre" placeholder="Ex : Réunion des directeurs — point trimestriel"></div>
      <div class="fg form-full"><label>Participants (facultatif)</label><input id="pvParticipants" placeholder="Ex : Lionel, Anguiri, Kouassi"></div>
      <div class="fg form-full">
        <label>Photo ou PDF du compte-rendu</label>
        <input type="file" id="pvFile" accept="image/*,application/pdf">
      </div>
      <div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addPV()">+ Enregistrer le PV</button></div>
      <div id="pvProgress" class="fg form-full" style="font-size:12px;color:var(--muted)"></div>
    </div>`;
  } else formEl.innerHTML = '<div class="empty">Accès réservé au Directeur Technique et au Directeur Général.</div>';

  const listEl = document.getElementById('pv-list');
  if(!listEl) return;
  const arr = Object.entries(_pv).sort((a,b)=>(b[1].date||'').localeCompare(a[1].date||''));
  listEl.innerHTML = arr.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-top:18px">
    ${arr.map(([k,p])=>`
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:14px">
        ${p.fileType==='image'
          ? `<a href="${p.src}" target="_blank"><img src="${p.src}" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;margin-bottom:10px;display:block"></a>`
          : `<a href="${p.src}" target="_blank" download="${escapeHTML(p.fileName||'pv.pdf')}" style="display:flex;align-items:center;justify-content:center;height:120px;background:var(--bg3);border-radius:8px;margin-bottom:10px;font-size:36px;text-decoration:none">📄</a>`}
        <div style="font-weight:700;font-size:14px;margin-bottom:2px">${escapeHTML(p.titre||'')}</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">${p.date||''}</div>
        ${p.participants?`<div style="font-size:12px;color:var(--muted)">👥 ${escapeHTML(p.participants)}</div>`:''}
        ${hasFullAccess()?`<button class="btn-danger" onclick="delPV('${k}')" style="margin-top:10px;font-size:12px">✕ Supprimer</button>`:''}
      </div>`).join('')}
    </div>` : '<div class="empty">Aucun PV enregistré pour l\u2019instant.</div>';
}

async function addPV(){
  if(!hasFullAccess()) return;
  const titre = document.getElementById('pvTitre').value.trim();
  const date = document.getElementById('pvDate').value || new Date().toISOString().slice(0,10);
  const participants = document.getElementById('pvParticipants').value.trim();
  const fileInput = document.getElementById('pvFile');
  const file = fileInput.files[0];
  const statusEl = document.getElementById('pvProgress');
  if(!titre){ showToast('⚠ Indiquez un titre pour ce PV', 'red'); return; }
  if(!file){ showToast('⚠ Joignez une photo ou un PDF du PV', 'red'); return; }
  statusEl.textContent = 'Traitement du fichier…';
  try{
    const att = await readAttachmentFile(file);
    await dbPush('pv', {titre, date, participants, fileType:att.type, src:att.src, fileName:att.fileName, ts:Date.now()});
    statusEl.textContent = '';
    showToast('✅ PV enregistré !', 'green');
    await renderDash();
  } catch(err){
    statusEl.textContent = '⚠ '+err;
  }
}

async function delPV(id){
  if(!hasFullAccess()||!confirm('Supprimer ce PV ?')) return;
  await dbDelete('pv', id);
  await renderDash();
}

// ══════════════════════════════════════════════
// REÇUS — bibliothèque indépendante des dépenses
// ══════════════════════════════════════════════
function renderRecus(){
  const formEl = document.getElementById('recus-form');
  if(!formEl) return;
  const today = new Date().toISOString().slice(0,10);
  if(hasFullAccess()){
    formEl.innerHTML = `<div class="mini-form">
      <div class="fg"><label>Date</label><input id="recuDate" type="date" value="${today}"></div>
      <div class="fg"><label>Montant (facultatif)</label><input id="recuMontant" type="number" placeholder="0"></div>
      <div class="fg form-full"><label>Titre / description</label><input id="recuTitre" placeholder="Ex : Reçu carburant, Achat câbles XLR…"></div>
      <div class="fg form-full">
        <label>Photo ou PDF du reçu</label>
        <input type="file" id="recuFile" accept="image/*,application/pdf">
      </div>
      <div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addRecu()">+ Enregistrer le reçu</button></div>
      <div id="recuProgress" class="fg form-full" style="font-size:12px;color:var(--muted)"></div>
    </div>`;
  } else formEl.innerHTML = '<div class="empty">Accès réservé au Directeur Technique et au Directeur Général.</div>';

  const listEl = document.getElementById('recus-list');
  if(!listEl) return;
  const arr = Object.entries(_recus).sort((a,b)=>(b[1].date||'').localeCompare(a[1].date||''));
  listEl.innerHTML = arr.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-top:18px">
    ${arr.map(([k,r])=>`
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:14px">
        ${r.fileType==='image'
          ? `<a href="${r.src}" target="_blank"><img src="${r.src}" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;margin-bottom:10px;display:block"></a>`
          : `<a href="${r.src}" target="_blank" download="${escapeHTML(r.fileName||'recu.pdf')}" style="display:flex;align-items:center;justify-content:center;height:120px;background:var(--bg3);border-radius:8px;margin-bottom:10px;font-size:36px;text-decoration:none">📄</a>`}
        <div style="font-weight:700;font-size:14px;margin-bottom:2px">${escapeHTML(r.titre||'')}</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">${r.date||''}${r.montant?' · '+fmt(r.montant):''}</div>
        ${hasFullAccess()?`<button class="btn-danger" onclick="delRecu('${k}')" style="margin-top:10px;font-size:12px">✕ Supprimer</button>`:''}
      </div>`).join('')}
    </div>` : '<div class="empty">Aucun reçu enregistré pour l\u2019instant.</div>';
}

async function addRecu(){
  if(!hasFullAccess()) return;
  const titre = document.getElementById('recuTitre').value.trim();
  const date = document.getElementById('recuDate').value || new Date().toISOString().slice(0,10);
  const montant = Number(document.getElementById('recuMontant').value)||0;
  const fileInput = document.getElementById('recuFile');
  const file = fileInput.files[0];
  const statusEl = document.getElementById('recuProgress');
  if(!titre){ showToast('⚠ Indiquez un titre pour ce reçu', 'red'); return; }
  if(!file){ showToast('⚠ Joignez une photo ou un PDF du reçu', 'red'); return; }
  statusEl.textContent = 'Traitement du fichier…';
  try{
    const att = await readAttachmentFile(file);
    await dbPush('recus', {titre, date, montant, fileType:att.type, src:att.src, fileName:att.fileName, ts:Date.now()});
    statusEl.textContent = '';
    showToast('✅ Reçu enregistré !', 'green');
    await renderDash();
  } catch(err){
    statusEl.textContent = '⚠ '+err;
  }
}

async function delRecu(id){
  if(!hasFullAccess()||!confirm('Supprimer ce reçu ?')) return;
  await dbDelete('recus', id);
  await renderDash();
}

function phxClientOptions(withId=false){
  return Object.entries(_clients).sort((a,b)=>a[1].nom.localeCompare(b[1].nom,'fr'))
    .map(([id,c])=>`<option value="${phxEsc(id)}">${withId?phxEsc(id)+' — ':''}${phxEsc(c.nom)}</option>`).join('');
}

function phxPrintable(key){
  const f=_factures[key];
  if(!phxLedger || !phxAvailable('factures','paiements','clients') || !f || !f.total || phxCancelled(f) || phxInvoice(phxLedger,key).pending)
    { alert('Complétez la facture ou vérifiez son paiement avant de générer le document.'); return null; }
  const invoice=phxInvoice(phxLedger,key);
  return {...f,acompte:invoice.paid,solde:invoice.balance,statut:invoice.status};
}

function renderFactures(){
  const el=document.getElementById('f-form');
  const billedLocations = new Set(Object.entries(_factures).map(([id,f])=>f.location||id));
  const unbilled = Object.entries(_locations).filter(([id,l])=>!phxCancelled(l)&&!billedLocations.has(id))
    .map(([id,l])=>`<option value="${phxEsc(id)}">${phxEsc(id)} · ${phxEsc(l.debut)} · ${clientName(l.client)}</option>`).join('');
  const paymentsReady=phxAvailable('paiements');
  el.innerHTML=hasFullAccess()&&phxLedger&&phxAvailable('factures','clients','locations')?`<details><summary class="btn btn-primary btn-sm">+ Ajouter une facture</summary><p class="panel-sub">Pour une prestation indépendante ou une ancienne location qui figure déjà dans le site.</p><div class="mini-form">
    <div class="fg"><label>Location existante (facultatif)</label><select id="fLocation" onchange="phxSelectLocation(this.value)"><option value="">Facture indépendante</option>${unbilled}</select></div>
    <div class="fg"><label>Client</label><select id="fC"><option value="">Choisir…</option>${phxClientOptions()}</select></div>
    <div class="fg"><label>Prestation</label><input id="fD"></div>
    <div class="fg"><label>Forfait</label><select id="fF"><option>OFFRE PERSONNALISÉE</option><option>OFFRE STANDARD</option><option>OFFRE PUISSANCE</option><option>OFFRE PREMIUM</option><option>FORFAIT NUIT</option></select></div>
    <div class="fg"><label>Date de la facture</label><input id="fDate" type="date" value="${phxToday()}"></div>
    <div class="fg"><label>Montant convenu (FCFA)</label><input id="fT" type="number" min="1" step="1"></div>
    ${phxPaymentFields('f')}
    <div class="fg"><button class="btn btn-primary btn-sm" onclick="addFacture(this)">Créer la facture</button></div>
    </div></details>`:'';
  const table = document.getElementById('f-tbl');
  if(!phxLedger||!phxAvailable('factures')){ table.textContent='Factures : lecture indisponible.'; return; }
  const entries=Object.entries(_factures).sort((a,b)=>String(b[1].date||'').localeCompare(String(a[1].date||'')) ||
    phxReference(b[0],b[1]).localeCompare(phxReference(a[0],a[1]),'fr',{numeric:true}));
  const rows=entries.flatMap(([id,f])=>{
    const v=phxInvoice(phxLedger,id);
    if(v.cancelled!==phxShowArchivedInvoices || (_showSoldesOnly&&!v.balance)) return [];
    const key=phxEsc(id);
    const action=hasFullAccess()&&!v.cancelled&&paymentsReady&&phxAvailable('clients')?`
      <button class="btn-edit" data-action="edit" data-id="${key}">Modifier</button>
      ${!v.cancelled && v.total && (v.pending || v.balance) ? `<button class="btn-edit" data-action="pay" data-id="${key}">${v.pending?'Vérifier paiement':'+ Paiement'}</button>`:''}
      <button class="btn-danger" data-action="cancel" data-id="${key}">Retirer</button>`:'';
    const documentButtons=v.total&&!v.pending&&!v.cancelled&&paymentsReady&&phxAvailable('clients')?`<button class="btn-edit" data-action="print" data-id="${key}">Imprimer</button> <button class="btn-edit" data-action="share" data-id="${key}">Partager</button>`:'';
    return [[phxEsc(phxReference(id,f)),phxEsc(f.date),clientName(f.client),phxEsc(f.description),fmt(v.total),
      !paymentsReady?'Indisponible':v.pending?'À vérifier':fmt(v.paid),
      !paymentsReady||v.pending?'—':fmt(v.balance), !paymentsReady&&!v.cancelled?'Paiements indisponibles':phxEsc(v.status),
      paymentsReady?phxMovementHistory(v.movements,v.historicalPaid):'—',action+' '+documentButtons]];
  });
  table.innerHTML=`<button class="btn btn-ghost btn-sm" style="margin-bottom:8px" onclick="phxShowArchivedInvoices=!phxShowArchivedInvoices;clearSoldesFilter()">${phxShowArchivedInvoices?'Factures actives':'Factures archivées'}</button>`+phxTable(['Référence','Date','Client','Prestation','Montant','Reçu','Reste dû','Statut','Versements','Actions'],rows);
  table.querySelectorAll('[data-action]').forEach(button=>{
    const id=button.dataset.id;
    const actions={edit:()=>openEntityEdit('facture',id),pay:()=>phxPaymentPrompt(id),cancel:()=>delFacture(id),print:()=>printFacture(id),share:()=>shareFacture(id)};
    button.onclick=actions[button.dataset.action];
  });
}


function renderLocations(){
  // filters
  const cs=phxClientOptions();
  document.getElementById('loc-filters').innerHTML=`
    <div class="fg"><label>Client</label><select id="lcF" onchange="applyLocFilter()"><option value="">Tous les clients</option>${cs}</select></div>
    <div class="fg"><label>Période du</label><input id="lcFrom" type="date" onchange="applyLocFilter()"></div>
    <div class="fg"><label>Au</label><input id="lcTo" type="date" onchange="applyLocFilter()"></div>
    <button class="btn btn-ghost btn-sm" onclick="resetLocFilter()">Effacer filtres</button>`;

  // stats
  const la=Object.values(_locations).filter(l=>!phxCancelled(l));
  const byForfait={};la.forEach(l=>{byForfait[l.forfait]=(byForfait[l.forfait]||0)+1;});
  const topF=Object.keys(byForfait).sort((a,b)=>byForfait[b]-byForfait[a])[0]||'—';
  const byClient={};la.forEach(l=>{if(l.client)byClient[l.client]=(byClient[l.client]||0)+1;});
  const topC=Object.keys(byClient).sort((a,b)=>byClient[b]-byClient[a])[0];
  const byMonth={};la.forEach(l=>{if(!l.debut)return;const m=l.debut.substring(0,7);byMonth[m]=(byMonth[m]||0)+1;});
  const topM=Object.keys(byMonth).sort((a,b)=>byMonth[b]-byMonth[a])[0];
  const topMLabel=topM?MOIS[parseInt(topM.split('-')[1])-1]+' '+topM.split('-')[0]:'—';
  document.getElementById('loc-stats').innerHTML=`<div class="stat-cards">
    <div class="stat-card"><div class="sl">Total locations</div><div class="sv">${la.length}</div></div>
    <div class="stat-card"><div class="sl">Mois le plus chargé</div><div class="sv">${topMLabel}</div><div class="sd">${topM?byMonth[topM]+' événements':''}</div></div>
    <div class="stat-card"><div class="sl">Forfait le plus demandé</div><div class="sv" style="font-size:14px">${topF}</div><div class="sd">${topF?byForfait[topF]+' fois':''}</div></div>
    <div class="stat-card"><div class="sl">Client fidèle n°1</div><div class="sv" style="font-size:14px">${topC?clientName(topC):'—'}</div><div class="sd">${topC?byClient[topC]+' locations':''}</div></div>
  </div>`;

  if(hasFullAccess()&&phxLedger){
    document.getElementById('l-form').innerHTML=`<div class="mini-form">
      <div class="fg"><label>Client</label><select id="lC"><option value="">Choisir…</option>${cs}</select></div>
      <div class="fg"><label>Début</label><input id="lDeb" type="date" value="${phxToday()}"></div>
      <div class="fg"><label>Fin</label><input id="lFin" type="date"></div>
      <div class="fg"><label>Forfait</label><select id="lF"><option>OFFRE PERSONNALISÉE</option><option>OFFRE STANDARD</option><option>OFFRE PUISSANCE</option><option>OFFRE PREMIUM</option><option>FORFAIT NUIT</option></select></div>
      <div class="fg"><label>Statut</label><select id="lS"><option>Terminée</option><option>Réservée</option><option>En cours</option></select></div>
      <div class="fg"><label>Prestation</label><input id="lDesc" placeholder="Mariage, concert…"></div>
      <div class="fg"><label>Montant convenu (FCFA)</label><input id="lT" type="number" min="1" step="1"></div>
      ${phxPaymentFields('l')}
      <div class="fg form-full" id="l-equip-picker"></div>
      <div class="fg form-full"><label>🔒 Matériel externe (prestataire partenaire) — usage interne uniquement, jamais visible du client</label><input id="lExt" placeholder="Ex : 2 enceintes supplémentaires louées chez XY Sono"></div>
      <div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addLocation(this)">Enregistrer la location</button> <button class="btn btn-ghost btn-sm" onclick="gotoTab('clients')">Ajouter un client</button></div>
    </div>`;
    renderEquipPicker('l-equip-picker', null, {});
  } else document.getElementById('l-form').innerHTML='';

  drawLocTable(_locFilterClient,_locFilterFrom,_locFilterTo);
}

// Génère le sélecteur de matériel sortant (réutilisé pour l'ajout ET l'édition d'une location)
function renderEquipPicker(containerId, excludeLocId, currentSelection){
  const el=document.getElementById(containerId);
  if(!el) return;
  const eqs=Object.values(_equipements).filter(e=>(Number(e.qteTotal)||0)>0 && e.etat!=='Vendu');
  if(!eqs.length){ el.innerHTML=''; return; }
  el.innerHTML = `<label style="margin-bottom:6px;display:block">🎛 Matériel sorti pour cette location</label>
    <div style="display:grid;grid-template-columns:1fr auto;gap:6px 12px;background:var(--dcard2,rgba(0,0,0,.03));border-radius:10px;padding:10px 12px;max-height:260px;overflow:auto">
    ${eqs.map(e=>{
      const already = (currentSelection && currentSelection[e.id]) || 0;
      const dispo = equipementDisponible(e.id, excludeLocId) + already;
      return `<div style="font-size:13px;align-self:center">${phxEsc(e.nom)} <span style="color:var(--dmuted,#888);font-size:11px">(${dispo} dispo)</span></div>
        <input type="number" min="0" max="${dispo}" value="${already}" id="eqsel-${e.id}" style="width:64px;padding:5px 6px;border:1px solid var(--dborder,#ddd);border-radius:6px;text-align:center">`;
    }).join('')}
    </div>`;
}

function collectEquipSelection(){
  const sel={};
  Object.values(_equipements).forEach(e=>{
    const inp=document.getElementById('eqsel-'+e.id);
    if(inp){ const v=Number(inp.value)||0; if(v>0) sel[e.id]=v; }
  });
  return sel;
}

function drawLocTable(fc,ff,ft){
  let la=Object.values(_locations).filter(l=>phxCancelled(l)===phxShowArchivedLocations).sort((a,b)=>String(b.debut||'').localeCompare(String(a.debut||'')) || String(b.id||'').localeCompare(String(a.id||'')));
  if(fc) la=la.filter(l=>l.client===fc);
  if(ff) la=la.filter(l=>l.debut&&l.debut>=ff);
  if(ft) la=la.filter(l=>l.debut&&l.debut<=ft);
  const invoiceByLocation = new Map(Object.entries(_factures).filter(([,f])=>!phxCancelled(f)).map(([id,f])=>[f.location||id,id]));
  const rows=la.map(l=>{
    const invoiceId=invoiceByLocation.get(l.id);
    const v=invoiceId&&phxLedger&&phxAvailable('factures','paiements')?phxInvoice(phxLedger,invoiceId):null;
    const eqCount=l.equipement?Object.keys(l.equipement).length:0;
    const needsReturn=eqCount>0 && !l.retourConfirme && !phxCancelled(l);
    const matCell = (eqCount
      ? (l.retourConfirme
          ? `<span style="color:#0E8F5C;font-size:12px">✅ Rentré</span>`
          : `<span style="color:#B8791A;font-size:12px">${eqCount} sorti${eqCount>1?'s':''}</span>`)
      : `<span style="color:var(--dmuted,#888);font-size:12px">—</span>`)
      + (l.materielExterne ? `<br><span title="${phxEsc(l.materielExterne)}" style="font-size:11px;color:#4C51C4">🔗 externe</span>` : '');
    return `<tr><td>${l.id||''}</td><td>${clientName(l.client)}</td><td>${l.debut||''}</td><td>${l.fin||''}</td><td>${phxEsc(l.forfait)}</td><td>${statusBadge(phxCancelled(l)?'Archivée':l.statut)}</td>${phxLedger?`<td>${v?fmt(v.total):"—"}</td><td>${v?(v.pending?"À vérifier":fmt(v.paid)):"—"}</td><td>${v&&!v.pending?fmt(v.balance):"—"}</td>`: ""}<td>${matCell}</td>${hasFullAccess()&&!phxCancelled(l)?`<td style="white-space:nowrap">
      ${needsReturn?`<button class="btn-edit" onclick="openEntityEdit('retour','${l.id||l._id}')" title="Confirmer le retour" aria-label="Confirmer le retour" style="background:#EEF0FF;border-color:#D7DBFA;color:#4C51C4">↩</button> `:''}
      <button class="btn-edit" onclick="openEntityEdit('location','${l.id||l._id}')" title="Modifier" aria-label="Modifier">✏</button> <button class="btn-danger" onclick="delLocation('${l.id||l._id}')" title="Retirer la location">Retirer</button></td>`:''} </tr>`;
  }).join('');
  document.getElementById('l-tbl').innerHTML=`<button class="btn btn-ghost btn-sm" style="margin-bottom:8px" onclick="phxShowArchivedLocations=!phxShowArchivedLocations;applyLocFilter()">${phxShowArchivedLocations?'Locations actives':'Locations archivées'}</button>`+(la.length?`<div class="tbl-wrap"><table><tr><th>N°</th><th>Client</th><th>Début</th><th>Fin</th><th>Forfait</th><th>Statut</th>${phxLedger?"<th>Montant</th><th>Reçu</th><th>Reste dû</th>":""}<th>Matériel</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`:`<div class="empty">Aucune location pour ce filtre.</div>`);
}

function applyLocFilter(){
  _locFilterClient=document.getElementById('lcF').value;
  _locFilterFrom=document.getElementById('lcFrom').value;
  _locFilterTo=document.getElementById('lcTo').value;
  drawLocTable(_locFilterClient,_locFilterFrom,_locFilterTo);
}
function resetLocFilter(){
  _locFilterClient='';_locFilterFrom='';_locFilterTo='';
  document.getElementById('lcF').value='';document.getElementById('lcFrom').value='';document.getElementById('lcTo').value='';
  drawLocTable('','','');
}

function renderClients(){
  if(hasFullAccess()) document.getElementById('c-form').innerHTML=`<div class="mini-form"><div class="fg"><label>Nom</label><input id="cN" placeholder="Nom du client"></div><div class="fg"><label>Contact</label><input id="cC" placeholder="07XXXXXXXX"></div><div class="fg"><label>Adresse</label><input id="cA" placeholder="Quartier…"></div><div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addClient(this)">+ Ajouter</button></div></div>`;
  else document.getElementById('c-form').innerHTML='';
  const rows=Object.values(_clients).sort((a,b)=>a.nom.localeCompare(b.nom,'fr')||a.id.localeCompare(b.id)).map(c=>`<tr><td>${phxEsc(c.id)}</td><td>${phxEsc(c.nom)}</td><td>${phxEsc(c.contact||"—")}</td><td>${phxEsc(c.adresse||"—")}</td>${hasFullAccess()?`<td style="white-space:nowrap"><button class="btn-edit" onclick="openEntityEdit('client','${c.id}')" title="Modifier" aria-label="Modifier">✏</button> <button class="btn-danger" onclick="delClient('${c.id}')" aria-label="Supprimer">✕</button></td>`:''} </tr>`).join('');
  document.getElementById('c-tbl').innerHTML=rows?`<div class="tbl-wrap"><table><tr><th>ID</th><th>Nom</th><th>Contact</th><th>Adresse</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`:'<div class="empty">Aucun client.</div>';
}

// ══════════════════════════════════════════════
// INVENTAIRE DU MATÉRIEL
// ══════════════════════════════════════════════

// Quantité actuellement sortie pour un équipement donné :
// somme sur les locations réservées/en cours dont le retour n'est pas encore confirmé.
// (locId optionnel : on exclut cette location du calcul, utile pour l'édition)
function equipementSortie(eqId, excludeLocId){
  let total=0;
  Object.entries(_locations).forEach(([k,l])=>{
    if(excludeLocId && k===excludeLocId) return;
    if(l.retourConfirme || phxCancelled(l)) return;
    if(l.statut!=='Réservée' && l.statut!=='En cours') return;
    if(l.equipement && l.equipement[eqId]) total += Number(l.equipement[eqId])||0;
  });
  return total;
}

function equipementDisponible(eqId, excludeLocId){
  const eq=_equipements[eqId]; if(!eq) return 0;
  const total=Number(eq.qteTotal)||0;
  return Math.max(0, total - equipementSortie(eqId, excludeLocId));
}

function etatBadge(etat){
  const map={'Bon':'#0E8F5C','Panne':'#C23B2E','Vendu':'#7A7268','Endommagé':'#C23B2E'};
  const bg={'Bon':'#E7F6EE','Panne':'#FDECEA','Vendu':'#F1EEE7','Endommagé':'#FDECEA'};
  const c=map[etat]||'#7A7268', b=bg[etat]||'#F1EEE7';
  return `<span style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:20px;color:${c};background:${b}">${etat||'—'}</span>`;
}

function renderInventaire(){
  const eqs=Object.values(_equipements).sort((a,b)=>(a.categorie||'').localeCompare(b.categorie||'')||(a.nom||'').localeCompare(b.nom||''));
  const totalItems=eqs.length;
  const enPanne=eqs.filter(e=>e.etat==='Panne'||e.etat==='Endommagé').length;
  const sortiActuellement=eqs.reduce((s,e)=>s+equipementSortie(e.id),0);
  const dispoTotal=eqs.reduce((s,e)=>s+equipementDisponible(e.id),0);

  const stats=document.getElementById('inv-stats');
  if(stats) stats.innerHTML=`<div class="stat-cards">
    <div class="stat-card"><div class="sl">Équipements référencés</div><div class="sv">${totalItems}</div></div>
    <div class="stat-card"><div class="sl">Actuellement sorti</div><div class="sv">${sortiActuellement}</div></div>
    <div class="stat-card"><div class="sl">Disponible maintenant</div><div class="sv">${dispoTotal}</div></div>
    <div class="stat-card"><div class="sl">En panne / endommagé</div><div class="sv" style="color:${enPanne>0?'#C23B2E':'inherit'}">${enPanne}</div></div>
  </div>`;

  const form=document.getElementById('inv-form');
  if(form){
    if(hasFullAccess()){
      form.innerHTML=`<div class="mini-form">
        <div class="fg form-full"><label>Nom de l'équipement</label><input id="eqNom" placeholder="Ex : Enceinte T.I. Pro-110"></div>
        <div class="fg"><label>Catégorie</label>
          <select id="eqCat">
            <option>Enceintes</option><option>Amplification</option><option>Consoles</option>
            <option>Micros & accessoires</option><option>Câblage</option><option>Éclairage & DJ Booth</option>
            <option>Alimentation électrique</option><option>Rangement & transport</option><option>Autre</option>
          </select>
        </div>
        <div class="fg"><label>Quantité totale</label><input id="eqQte" type="number" min="0" value="1"></div>
        <div class="fg"><label>État</label><select id="eqEtat"><option>Bon</option><option>Panne</option><option>Endommagé</option><option>Vendu</option></select></div>
        <div class="fg form-full"><label>Note (facultatif)</label><input id="eqNote" placeholder="Détails techniques, remarque…"></div>
        <div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addEquipement()">+ Ajouter</button></div>
      </div>`;
    } else form.innerHTML='';
  }

  const rows=eqs.map(e=>{
    const sortie=equipementSortie(e.id);
    const dispo=equipementDisponible(e.id);
    return `<tr>
      <td>${phxEsc(e.nom)}</td>
      <td style="color:var(--dmuted);font-size:12px">${e.categorie||'—'}</td>
      <td>${e.qteTotal||0}</td>
      <td style="color:${sortie>0?'#B8791A':'inherit'};font-weight:${sortie>0?'700':'400'}">${sortie}</td>
      <td style="color:${dispo>0?'#0E8F5C':'#C23B2E'};font-weight:700">${dispo}</td>
      <td>${etatBadge(e.etat)}</td>
      ${hasFullAccess()?`<td style="white-space:nowrap">
        <button class="btn-edit" onclick="openEntityEdit('equipement','${e.id}')" title="Modifier" aria-label="Modifier">✏</button>
        <button class="btn-danger" onclick="delEquipement('${e.id}')" aria-label="Supprimer">✕</button>
      </td>`:''}
    </tr>`;
  }).join('');
  document.getElementById('inv-tbl').innerHTML = eqs.length
    ? `<div class="tbl-wrap"><table><tr><th>Équipement</th><th>Catégorie</th><th>Total</th><th>Sorti</th><th>Disponible</th><th>État</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`
    : '<div class="empty">Aucun équipement enregistré.</div>';
}

async function addEquipement(){
  if(!hasFullAccess()) return;
  const nom=document.getElementById('eqNom').value.trim();
  if(!nom){ showToast('⚠ Indiquez un nom d\'équipement', 'red'); return; }
  const nextNum=Object.keys(_equipements).map(k=>parseInt(k.replace('EQ-',''))||0).reduce((a,b)=>Math.max(a,b),0)+1;
  const id='EQ-'+String(nextNum).padStart(2,'0');
  await dbSet('equipements', {..._equipements, [id]:{
    id, nom,
    categorie: document.getElementById('eqCat').value,
    qteTotal: Number(document.getElementById('eqQte').value)||0,
    etat: document.getElementById('eqEtat').value,
    note: document.getElementById('eqNote').value
  }});
  showToast('✅ Équipement ajouté', 'green');
  await renderDash();
}

async function delEquipement(id){
  if(!hasFullAccess()||!confirm('Supprimer cet équipement de l\'inventaire ?')) return;
  await dbDelete('equipements', id);
  await renderDash();
}

async function signalerEtat(id, etat){
  if(!hasFullAccess()) return;
  await dbUpdate('equipements', id, {etat});
  showToast('✅ État mis à jour : '+etat, 'green');
  await renderDash();
}

// ── DONNÉES PUBLIQUES ALLÉGÉES (compteur + calendrier), sans aucune info client ──
async function publishPublicData(lo){
  lo=lo.filter(l=>!phxCancelled(l));
  const clientsSet = new Set(lo.map(l=>l.client).filter(Boolean));
  const stats = { evenements: lo.length, clients: clientsSet.size };
  const cal = {};
  lo.forEach(l=>{ if(l.debut) cal[l.id||l._id] = { debut:l.debut, fin:l.fin||l.debut }; });
  try{
    await dbSet('publicStats', stats);
    await dbSet('publicCalendar', cal);
  }catch(e){ console.warn('publicData:', e); }
}

async function loadPubCounter(){
  const el = document.getElementById('pub-counter');
  if(!el) return;
  try{
    const stats = await dbGet('publicStats');
    if(!stats){ el.innerHTML=''; return; }
    el.innerHTML = `
      <div class="hc-item"><div class="hc-num">${stats.evenements||0}</div><div class="hc-lbl">Événements réalisés</div></div>
      <div class="hc-item"><div class="hc-num">${stats.clients||0}</div><div class="hc-lbl">Clients satisfaits</div></div>`;
  }catch(e){ console.warn('counter:', e); }
}

let _dispoCal = {};
let _dispoMonth = new Date();
async function loadPubCalendar(){
  const el = document.getElementById('dispo-cal');
  if(!el) return;
  try{
    _dispoCal = await dbGet('publicCalendar') || {};
    renderDispoCalendar();
  }catch(e){ console.warn('calendar:', e); }
}

function dispoChangeMonth(delta){
  _dispoMonth.setMonth(_dispoMonth.getMonth()+delta);
  renderDispoCalendar();
}

function renderDispoCalendar(){
  const el = document.getElementById('dispo-cal');
  if(!el) return;
  const y=_dispoMonth.getFullYear(), m=_dispoMonth.getMonth();
  const first=new Date(y,m,1);
  const startDow=(first.getDay()+6)%7; // lundi=0
  const daysInMonth=new Date(y,m+1,0).getDate();
  const todayStr=new Date().toISOString().slice(0,10);
  const ranges=Object.values(_dispoCal);
  const isTaken=(dateStr)=>ranges.some(r=>{
    const debut=r.debut||''; const fin=r.fin||r.debut||'';
    return dateStr>=debut && dateStr<=fin;
  });

  const monthLabel = MOIS_FR[m]+' '+y;
  let cells='';
  for(let i=0;i<startDow;i++) cells+='<div class="dd empty"></div>';
  for(let d=1;d<=daysInMonth;d++){
    const dateStr=y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    const past = dateStr < todayStr;
    const isToday = dateStr === todayStr;
    const taken = isTaken(dateStr);
    const cls = past ? 'past' : (taken ? 'taken' : 'free');
    const todayMark = isToday ? ' style="box-shadow:0 0 0 2px #f0b429;font-weight:900"' : '';
    cells += `<div class="dd ${cls}"${todayMark}>${d}</div>`;
  }
  el.innerHTML = `
    <div class="dispo-head">
      <button onclick="dispoChangeMonth(-1)" aria-label="Mois précédent">‹</button>
      <div class="dh-title">${monthLabel}</div>
      <button onclick="dispoChangeMonth(1)" aria-label="Mois suivant">›</button>
    </div>
    <div class="dispo-grid">
      <div class="dh">L</div><div class="dh">M</div><div class="dh">M</div><div class="dh">J</div><div class="dh">V</div><div class="dh">S</div><div class="dh">D</div>
      ${cells}
    </div>
    <div class="dispo-legend">
      <span><i style="background:rgba(34,197,94,.4)"></i> Disponible</span>
      <span><i style="background:rgba(239,68,68,.5)"></i> Réservé</span>
      <span><i style="outline:2px solid #f0b429;background:transparent;outline-offset:-2px"></i> Aujourd'hui</span>
    </div>`;
}

// ══════════════════════════════════════════════
// DEVIS
// ══════════════════════════════════════════════

function devisStatusBadge(s){
  const map={'Envoyé':['#B8791A','#FBF1DE'],'Validé':['#0E8F5C','#E7F6EE'],'Refusé':['#C23B2E','#FDECEA']};
  const [c,b]=map[s]||['#7A7268','#F1EEE7'];
  return `<span style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:20px;color:${c};background:${b}">${s||'—'}</span>`;
}

function renderDevis(){
  const cs=phxClientOptions();
  const dv=Object.values(_devis);
  const enAttente=dv.filter(d=>d.statut==='Envoyé').length;
  const valides=dv.filter(d=>d.statut==='Validé').length;
  const montantEnJeu=dv.filter(d=>d.statut==='Envoyé').reduce((s,d)=>s+(Number(d.montant)||0),0);

  const stats=document.getElementById('dv-stats');
  if(stats) stats.innerHTML=`<div class="stat-cards">
    <div class="stat-card"><div class="sl">En attente de réponse</div><div class="sv">${enAttente}</div></div>
    <div class="stat-card"><div class="sl">Validés (devenus factures)</div><div class="sv">${valides}</div></div>
    <div class="stat-card"><div class="sl">Montant en jeu</div><div class="sv" style="font-size:16px">${fmt(montantEnJeu)}</div></div>
  </div>`;

  const form=document.getElementById('dv-form');
  if(form){
    if(hasFullAccess()){
      const today=new Date().toISOString().slice(0,10);
      form.innerHTML=`<div class="mini-form">
        <div class="fg"><label>Client</label><select id="dvC"><option value="">Choisir…</option>${cs}</select></div>
        <div class="fg"><label>Date du devis</label><input id="dvDate" type="date" value="${today}"></div>
        <div class="fg"><label>Date de l'événement</label><input id="dvDateEv" type="date"></div>
        <div class="fg"><label>Lieu / Ville</label><input id="dvLieu" placeholder="Ex : Mairie de Yobouessou"></div>
        <div class="fg" style="grid-column:1/-1"><label>Description de la prestation</label><input id="dvDesc" placeholder="Ex : Festival 2 jours — Sonorisation + éclairage 2000 personnes"></div>
        <div class="fg" style="grid-column:1/-1"><label>Détail des prestations</label>
          <textarea id="dvDetail" rows="3" style="width:100%;background:var(--bg3);border:1px solid rgba(240,180,41,.15);border-radius:8px;padding:9px 12px;color:var(--text);font-size:13px;resize:vertical" placeholder="• Sonorisation ligne array\n• Éclairage LED\n• Équipe technique"></textarea>
        </div>
        <div class="fg"><label>Montant proposé (FCFA)</label><input id="dvMontant" type="number" min="0" placeholder="0"></div>
        <div class="fg"><label>Acompte demandé (FCFA)</label><input id="dvAcompte" type="number" min="0" placeholder="0"></div>
        <div class="fg"><label>Validité jusqu'au</label><input id="dvValid" type="date"></div>
        <div class="fg" style="align-self:flex-end"><button class="btn btn-primary btn-sm" onclick="addDevis()">+ Créer le devis</button></div>
      </div>`;
    } else form.innerHTML='';
  }

  const rows=dv.sort((a,b)=>(b.date||'').localeCompare(a.date||'')).map(d=>`<tr>
    <td>${d.id}</td><td>${clientName(d.client)}</td><td>${d.date||''}</td>
    <td style="max-width:200px;white-space:normal">${escapeHTML(d.description)}</td>
    <td>${fmt(Number(d.montant)||0)}</td><td>${devisStatusBadge(d.statut)}</td>
    ${hasFullAccess()?`<td style="white-space:nowrap">
      <button class="btn-edit" onclick="printDevis('${d.id}')" title="Imprimer / PDF" style="background:rgba(240,180,41,.15);border-color:rgba(240,180,41,.4);color:#f0b429">🖨</button>
      ${d.statut==='Envoyé'?`<button class="btn-edit" onclick="validerDevis('${d.id}')" title="Valider → créer la facture" style="background:#E7F6EE;border-color:#B7E4CC;color:#0E8F5C">✓</button>
      <button class="btn-edit" onclick="refuserDevis('${d.id}')" title="Refuser" style="background:#FDECEA;border-color:#F3C6C0;color:#C23B2E">✕</button>`:''}
      <button class="btn-edit" onclick="openEntityEdit('devis','${d.id}')" title="Modifier">✏</button>
      <button class="btn-danger" onclick="delDevis('${d.id}')" aria-label="Supprimer">🗑</button>
    </td>`:''}
  </tr>`).join('');
  document.getElementById('dv-tbl').innerHTML = dv.length
    ? `<div class="tbl-wrap"><table><tr><th>N°</th><th>Client</th><th>Date</th><th>Description</th><th>Montant</th><th>Statut</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`
    : '<div class="empty">Aucun devis pour le moment.</div>';
}

async function getNextDevisId(){
  const nums=Object.keys(_devis).filter(k=>k.match(/^DEV-\d+$/)).map(k=>parseInt(k.split('-')[1])).filter(n=>!isNaN(n));
  const max=nums.length?Math.max(...nums):0;
  return 'DEV-'+String(max+1).padStart(3,'0');
}

async function addDevis(){
  if(!hasFullAccess()) return;
  const client=document.getElementById('dvC').value;
  const date=document.getElementById('dvDate').value;
  const description=document.getElementById('dvDesc').value.trim();
  const montant=Number(document.getElementById('dvMontant').value)||0;
  const validite=document.getElementById('dvValid').value;
  if(!client||!description||!Number.isSafeInteger(montant)||montant<=0){ showToast('Choisissez un client, décrivez la prestation et indiquez un montant positif', 'red'); return; }
  const dateEv = (document.getElementById('dvDateEv')||{}).value || '';
  const lieu = (document.getElementById('dvLieu')||{}).value || '';
  const detail = (document.getElementById('dvDetail')||{}).value || '';
  const acompte = Number((document.getElementById('dvAcompte')||{}).value)||0;
  const id=await getNextDevisId();
  await dbSet('devis/'+id, {id, client, date, dateEv, lieu, description, detail, montant, acompte, validite, statut:'Envoyé'});
  showToast('✅ Devis '+id+' créé', 'green');
  await renderDash();
}

async function refuserDevis(id){
  if(!hasFullAccess()) return;
  await dbUpdate('devis', id, {statut:'Refusé'});
  await renderDash();
}

async function delDevis(id){
  if(!hasFullAccess()||!confirm('Supprimer ce devis ?')) return;
  await dbDelete('devis', id);
  await renderDash();
}

// Valider un devis : crée automatiquement la location + la facture correspondante
function printDevis(id){
  const d = _devis[id]; if(!d) return;
  const c = _clients[d.client] || {};
  const montant = Number(d.montant)||0;
  const acompte = d.acompte ? Number(d.acompte) : Math.round(montant*0.5);
  const reste = montant - acompte;
  const dateDevis = d.date ? new Date(d.date+'T00:00:00').toLocaleDateString('fr-FR') : new Date().toLocaleDateString('fr-FR');
  const dateEv = d.dateEv ? new Date(d.dateEv+'T00:00:00').toLocaleDateString('fr-FR') : '';
  const validite = d.validite ? new Date(d.validite+'T00:00:00').toLocaleDateString('fr-FR') : '';

  // Compute deadline 2 weeks before event
  let deadline2w = '';
  if(d.dateEv){
    const ev = new Date(d.dateEv+'T00:00:00');
    ev.setDate(ev.getDate()-14);
    deadline2w = ev.toLocaleDateString('fr-FR');
  }

  const pct = montant > 0 ? Math.round(acompte/montant*100) : 50;

  const detailLines = d.detail ? d.detail.split('\n').filter(l=>l.trim()).map(l=>`<tr><td style="padding:5px 0;border-bottom:1px solid #f0f0f0;font-size:12px">• ${l.replace(/^[•\-\*]\s*/,'')}</td></tr>`).join('') : '';

  const html = `<!DOCTYPE html><html lang="fr"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Devis ${id} — Phoenix Sono</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Arial,sans-serif;font-size:12px;color:#1a1a2e;background:#fff}
.page{width:210mm;min-height:297mm;margin:0 auto;padding:14mm 16mm;display:flex;flex-direction:column}
.header{display:flex;align-items:center;justify-content:space-between;padding-bottom:10px;border-bottom:3px solid #f0b429;margin-bottom:14px}
.logo-area{display:flex;align-items:center;gap:10px}
.logo-area img{width:52px;height:52px;border-radius:50%}
.brand h1{font-size:18px;font-weight:900;color:#f0b429;letter-spacing:1px}
.brand p{font-size:9px;color:#666;margin-top:1px;line-height:1.4}
.doc-ref{text-align:right}
.doc-ref .type{font-size:22px;font-weight:800;color:#c1121f;letter-spacing:2px}
.doc-ref .ref{font-size:10px;color:#888;margin-top:2px}
.meta-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}
.meta-box{background:#f9f9f9;border-radius:6px;padding:8px 10px;border-left:3px solid #f0b429}
.meta-box h4{font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:3px}
.meta-box p{font-size:11px;font-weight:700;color:#1a1a2e}
.meta-box small{font-size:9px;color:#555}
.section-lbl{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#c1121f;margin:10px 0 5px;border-bottom:1px solid #eee;padding-bottom:3px}
.desc-box{background:#fff8e1;border-left:4px solid #f0b429;padding:8px 12px;border-radius:0 6px 6px 0;font-size:13px;font-weight:700;margin-bottom:8px}
.detail-table{width:100%;margin-bottom:10px}
.amounts{margin-left:auto;width:260px;border:1px solid #e0e0e0;border-radius:6px;overflow:hidden;margin-bottom:10px}
.amt-row{display:flex;justify-content:space-between;padding:6px 12px;border-bottom:1px solid #f0f0f0;font-size:11px}
.amt-row.sub{color:#555}
.amt-row.acompte{background:#fff8e1}
.amt-total{display:flex;justify-content:space-between;padding:8px 12px;background:#0d1b2a;color:#fff;font-weight:700;font-size:13px}
.amt-total span:last-child{color:#f0b429}
.conditions{background:#fffbf0;border:1px solid #f0d060;border-radius:6px;padding:8px 12px;font-size:10px;line-height:1.7;margin-bottom:10px}
.conditions strong{color:#b8860b;font-size:9px;text-transform:uppercase;letter-spacing:.5px;display:block;margin-bottom:3px}
.sig-row{display:flex;gap:20px;margin-top:auto;padding-top:10px;border-top:1px solid #e0e0e0}
.sig-box{flex:1;text-align:center}
.sig-box .sig-name{font-size:11px;font-weight:700;margin-bottom:2px}
.sig-box .sig-role{font-size:9px;color:#888;margin-bottom:30px}
.sig-line{border-top:1px solid #ccc;padding-top:4px;font-size:9px;color:#aaa}
.footer{text-align:center;font-size:9px;color:#999;margin-top:8px;padding-top:8px;border-top:1px solid #eee}
@media print{
  html,body{margin:0;padding:0}
  .page{padding:10mm 12mm;min-height:auto}
  .no-print{display:none!important}
}
</style></head><body>
<div class="no-print" style="background:#080F1E;padding:12px;display:flex;gap:8px;justify-content:flex-end;position:sticky;top:0;z-index:99">
  <button onclick="window.print()" style="background:#f0b429;border:none;padding:9px 20px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;color:#1a0e00">🖨 Enregistrer en PDF</button>
  <button onclick="window.close()" style="background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);color:#fff;padding:9px 18px;border-radius:8px;font-size:13px;cursor:pointer">✕ Fermer</button>
</div>
<div class="page">
  <div class="header">
    <div class="logo-area">
      <img src="data:image/png;base64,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" alt="Phoenix Sono">
      <div class="brand">
        <h1>PHOENIX SONO</h1>
        <p>Sonorisation événementielle · Akoupé, Côte d'Ivoire<br>
        07 49 35 21 01 · 07 08 24 02 99 · 07 88 20 74 08</p>
      </div>
    </div>
    <div class="doc-ref">
      <div class="type">DEVIS</div>
      <div class="ref">Réf. ${id}</div>
      <div class="ref">Émis le ${dateDevis}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-box">
      <h4>Proposé à</h4>
      <p>${c.nom||d.client||'—'}</p>
      <small>${phxEsc(c.contact||'')}</small>
    </div>
    ${d.lieu?`<div class="meta-box"><h4>Lieu</h4><p>${d.lieu}</p></div>`:'<div></div>'}
    ${dateEv?`<div class="meta-box"><h4>Date de l'événement</h4><p>${dateEv}</p></div>`:'<div></div>'}
    ${validite?`<div class="meta-box"><h4>Offre valable jusqu'au</h4><p>${validite}</p></div>`:'<div></div>'}
  </div>

  <div class="section-lbl">Description de la prestation</div>
  <div class="desc-box">${d.description||'Prestation de sonorisation'}</div>

  ${detailLines?`<div class="section-lbl">Détail des prestations incluses</div>
  <table class="detail-table"><tbody>${detailLines}</tbody></table>`:''}

  <div class="section-lbl">Récapitulatif financier</div>
  <div style="display:flex;justify-content:flex-end">
    <div class="amounts">
      <div class="amt-row sub"><span>Montant total de la prestation</span><span>${montant.toLocaleString('fr-FR')} FCFA</span></div>
      ${acompte>0?`<div class="amt-row acompte"><span>Acompte à verser (${pct}%) — avant ${deadline2w||validite||'2 sem. avant'}</span><span style="font-weight:700;color:#c1121f">${acompte.toLocaleString('fr-FR')} FCFA</span></div>
      <div class="amt-total"><span>SOLDE LE JOUR DE L'ÉVÉNEMENT</span><span>${reste.toLocaleString('fr-FR')} FCFA</span></div>`:`<div class="amt-total"><span>MONTANT TOTAL</span><span>${montant.toLocaleString('fr-FR')} FCFA</span></div>`}
    </div>
  </div>

  <div class="conditions">
    <strong>⚠ Conditions de paiement</strong>
    ${acompte>0?`• Un acompte de <strong>${acompte.toLocaleString('fr-FR')} FCFA (${pct}%)</strong> est exigé au plus tard <strong>deux (2) semaines avant la date de l'événement</strong>${deadline2w?' (avant le '+deadline2w+')':', soit avant le '+validite}. Il confirme définitivement la réservation.<br>`:''}
    • Le solde de <strong>${reste.toLocaleString('fr-FR')} FCFA</strong> est réglé le jour de la prestation, avant le début de l'installation.<br>
    • Ce devis est valable ${validite?'jusqu\'au '+validite:'15 jours'} à compter de la date d'émission. Passé ce délai, le tarif pourra être révisé.<br>
    • Toute annulation moins de 48h avant l'événement entraîne la retenue de l'acompte.
  </div>

  <div class="sig-row">
    <div class="sig-box">
      <div class="sig-name">Lionel AMBEU</div>
      <div class="sig-role">Directeur Technique — Phoenix Sono</div>
      <div class="sig-line">Signature & cachet</div>
    </div>
    <div class="sig-box">
      <div class="sig-name">${c.nom||d.client||'Le Client'}</div>
      <div class="sig-role">Bon pour accord</div>
      <div class="sig-line">Signature</div>
    </div>
  </div>

  <div class="footer">
    Phoenix Sono · Akoupé, Côte d'Ivoire · 07 49 35 21 01 / 07 08 24 02 99 / 07 88 20 74 08 · Facebook : Phoenix Sono · "Le son qui élève vos événements"
  </div>
</div>
</body></html>`;

  const win = window.open('', '_blank', 'width=900,height=800');
  if(win){
    win.document.write(html);
    win.document.close();
    setTimeout(()=>{ win.focus(); }, 300);
  } else {
    // Fallback: show in modal
    const modal = document.getElementById('inv-modal');
    const content = document.getElementById('inv-modal-content');
    if(modal && content){
      content.innerHTML = html;
      modal.classList.add('show');
      modal.scrollTop = 0;
      document.querySelector('.inv-modal-bar').innerHTML = `
        <button onclick="window.print()" style="background:#f0b429;border:none;padding:10px 18px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;color:#1a0e00">🖨 PDF</button>
        <button onclick="closeInvModal()" style="background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;cursor:pointer">✕</button>`;
    }
  }
}


async function validerDevis(id){
  return phxAction(null,async()=>{
    const d=await dbGet('devis/'+id);
    if(!d || d.statut==='Validé' || await dbGet('factures/'+id))
      throw Error('Le devis possède déjà une facture ou a été supprimé.');
    if(!confirm('Valider le devis et créer sa facture ?')) return;
    const total=phxAmount(d.montant);
    if(!total || !_clients[d.client]) throw Error('Montant positif et client valide requis.');
    const [numero]=await phxReserveNumbers(1);
    const facture = await phxTransaction('factures/'+id,current=>current?undefined:phxInvoiceRecord(id,
      {client:d.client,date:phxToday(),description:d.description,forfait:'OFFRE PERSONNALISÉE',total,origineDevis:id,numero},null));
    await dbUpdate('devis',id,{statut:'Validé',factureId:facture.id});
    await renderDash();
    showToast('Facture '+numero+' créée depuis le devis','green');
  });
}

function renderDepenses(){
  const today = new Date().toISOString().slice(0,10);
  if(hasFullAccess()) document.getElementById('d-form').innerHTML=`
    <div class="mini-form">
      <div class="fg"><label>Date</label><input id="dDate" type="date" value="${today}"></div>
      <div class="fg"><label>Catégorie</label>
        <select id="dCat" onchange="toggleDepEquipFields()">
          <option>Salaires des employés</option>
          <option>Frais de déplacement</option>
          <option>Nouveaux équipements</option>
          <option>Réparation de matériel</option>
          <option>Achat de pièces de rechange</option>
          <option>Restauration</option>
          <option>Autres</option>
        </select>
      </div>
      <div class="fg"><label>Montant (FCFA)</label><input id="dMt" type="number" placeholder="0" oninput="updateDepSplitHint()"></div>
      <div class="fg"><label>Mode de paiement</label>
        <select id="dMode"><option>Physique</option><option>Mobile money</option><option>Virement</option></select>
      </div>
      <div class="fg"><label>Source de l'argent</label>
        <select id="dSourceMode" onchange="toggleDepSourceSplit()">
          <option value="Locations">🎪 100% Locations</option>
          <option value="Autres entrées">💰 100% Autres entrées</option>
          <option value="Prêts">Prêt reçu</option><option value="Répartition">Répartition locations / autres entrées</option>
        </select>
      </div>
      <div class="fg" style="grid-column:1/-1"><label>Observation (facultatif)</label>
        <input id="dObs" placeholder="Ex: Achat 6 micros, Salaire technicien Jean…">
      </div>

      <div id="dSourceSplitFields" class="fg form-full" style="display:none;border:1px dashed var(--dgold,#B8860B);border-radius:10px;padding:12px;margin-top:4px">
        <div style="font-size:12px;font-weight:700;color:var(--dgold,#B8860B);margin-bottom:8px">Répartition du montant entre les deux caisses</div>
        <div class="mini-form" style="grid-template-columns:1fr 1fr">
          <div class="fg"><label>🎪 Part Locations (FCFA)</label><input id="dSourceLocPart" type="number" placeholder="0" oninput="updateDepSplitHint()"></div>
          <div class="fg"><label>💰 Part Autres entrées (FCFA)</label><input id="dSourceAEPart" type="number" placeholder="0" oninput="updateDepSplitHint()"></div>
        </div>
        <div id="dSplitHint" style="font-size:12px;margin-top:6px"></div>
      </div>

      <div id="dEquipFields" class="fg form-full" style="display:none;border:1px dashed var(--dgold,#B8860B);border-radius:10px;padding:12px;margin-top:4px">
        <div style="font-size:12px;font-weight:700;color:var(--dgold,#B8860B);margin-bottom:8px">📦 Ce matériel sera ajouté automatiquement à l'inventaire</div>
        <div class="mini-form" style="grid-template-columns:2fr 1.4fr 0.8fr">
          <div class="fg"><label>Nom de l'équipement</label><input id="dEqNom" placeholder="Ex : Micro sans fil UHF"></div>
          <div class="fg"><label>Catégorie inventaire</label>
            <select id="dEqCat">
              <option>Enceintes</option><option>Amplification</option><option>Consoles</option>
              <option>Micros & accessoires</option><option>Câblage</option><option>Éclairage & DJ Booth</option>
              <option>Alimentation électrique</option><option>Rangement & transport</option><option>Autre</option>
            </select>
          </div>
          <div class="fg"><label>Nombre de pièces</label><input id="dEqQte" type="number" min="1" value="1"></div>
        </div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:6px">Si un équipement du même nom existe déjà, la quantité sera simplement ajoutée à l'existant.</div>
      </div>

      <div class="fg" style="align-self:flex-end">
        <button class="btn btn-primary btn-sm" onclick="addDepense(this)">+ Enregistrer</button>
      </div>
    </div>`;
  else document.getElementById('d-form').innerHTML='';
  toggleDepEquipFields();
  toggleDepSourceSplit();
  const rows=Object.entries(_depenses).sort((a,b)=>b[1].date>a[1].date?1:-1).map(([k,d])=>`<tr>
    <td>${d.date||''}</td>
    <td>${d.desc||d.description||''}${d.equipementAjoute?`<br><span style="font-size:11px;color:#0E8F5C">📦 +${d.equipementQte} ${escapeHTML(d.equipementNom)} → Inventaire</span>`:''}</td>
    <td>${fmt(d.montant)}</td>
    <td>${d.mode||''}</td>
    <td style="font-size:12px">${sourceLabelHtml(d)}</td>
    <td style="max-width:180px;white-space:normal;font-size:12px;color:var(--muted)">${phxEsc(d.obs)}</td>
    ${hasFullAccess()?`<td style="white-space:nowrap"><button class="btn-edit" onclick="openEntityEdit('depense','${k}')" title="Modifier" aria-label="Modifier">✏</button> <button class="btn-danger" onclick="delDepense('${k}')" aria-label="Supprimer">✕</button></td>`:''} 
  </tr>`).join('');
  document.getElementById('d-tbl').innerHTML=rows?`<div class="tbl-wrap"><table><tr><th>Date</th><th>Description</th><th>Montant</th><th>Mode</th><th>Source</th><th>Observation</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`:'<div class="empty">Aucune dépense.</div>';
}

// ── Calcule la répartition Locations / Autres entrées d'une dépense,
//    compatible avec les anciennes dépenses (champ "source" unique) ──
function getDepenseSplit(d){
  if(d.sourceLocations!=null || d.sourceAutresEntrees!=null){
    return { loc: Number(d.sourceLocations)||0, ae: Number(d.sourceAutresEntrees)||0 };
  }
  const montant = Number(d.montant)||0;
  if(d.source === 'Autres entrées') return { loc:0, ae:montant };
  return { loc:montant, ae:0 }; // comportement par défaut historique
}
function sourceLabelHtml(d){
  if(d.source==='Prêts') return 'Prêt reçu';
  const {loc,ae} = getDepenseSplit(d);
  if(loc>0 && ae>0) return `🎪 ${fmt(loc)}<br>💰 ${fmt(ae)}`;
  if(ae>0 && loc<=0) return '💰 Autres entrées';
  return '🎪 Locations';
}
function sourceLabelText(d){
  if(d.source==='Prêts') return 'Prêt reçu';
  const {loc,ae} = getDepenseSplit(d);
  if(loc>0 && ae>0) return `Locations : ${fmt(loc)} / Autres entrées : ${fmt(ae)}`;
  if(ae>0 && loc<=0) return 'Autres entrées';
  return 'Locations';
}

// ── Affiche/masque les champs de répartition selon le mode choisi ──
function toggleDepSourceSplit(){
  const modeEl = document.getElementById('dSourceMode');
  const fieldsEl = document.getElementById('dSourceSplitFields');
  if(!modeEl || !fieldsEl) return;
  fieldsEl.style.display = (modeEl.value === 'Répartition') ? 'block' : 'none';
  updateDepSplitHint();
}

// ── Indicateur en direct : reste-t-il un écart entre la répartition saisie et le montant total ? ──
function updateDepSplitHint(){
  const hintEl = document.getElementById('dSplitHint');
  if(!hintEl) return;
  const montant = Number((document.getElementById('dMt')||{}).value)||0;
  const loc = Number((document.getElementById('dSourceLocPart')||{}).value)||0;
  const ae = Number((document.getElementById('dSourceAEPart')||{}).value)||0;
  const sum = loc+ae;
  if(sum === montant && montant > 0){
    hintEl.innerHTML = `<span style="color:#0E8F5C">✓ Réparti intégralement (${fmt(montant)})</span>`;
  } else if(sum < montant){
    hintEl.innerHTML = `<span style="color:#B8860B">Reste à répartir : ${fmt(montant-sum)}</span>`;
  } else if(sum > montant){
    hintEl.innerHTML = `<span style="color:#C23B2E">⚠ Dépasse le montant total de ${fmt(sum-montant)}</span>`;
  } else {
    hintEl.innerHTML = '';
  }
}

function renderDemandes(){
  const rows=Object.entries(_demandes).sort((a,b)=>b[1].recu>a[1].recu?1:-1).map(([k,d])=>`<tr><td>${escapeHTML(d.nom)}</td><td>${escapeHTML(d.tel||d.contact)}</td><td>${escapeHTML(d.date)}</td><td>${escapeHTML(d.forfait)}</td><td style="max-width:200px;white-space:normal">${escapeHTML(d.message)}</td><td>${statusBadge(d.statut)}</td>${canManageLeads()?`<td><button class="btn-ghost btn-sm" onclick="traiterDemande('${k}')">✓ Traitée</button></td>`:''}</tr>`).join('');
  document.getElementById('dem-tbl').innerHTML=rows?`<div class="tbl-wrap"><table><tr><th>Nom</th><th>Contact</th><th>Date</th><th>Forfait</th><th>Détails</th><th>Statut</th>${canManageLeads()?'<th></th>':''}</tr>${rows}</table></div>`:'<div class="empty">Aucune demande reçue du site.</div>';
}

// ── ACTIONS ──
function phxSelectLocation(id){
  const location=_locations[id];
  phxGet('fC').disabled=Boolean(location);
  if(location){ phxGet('fC').value=location.client; phxGet('fF').value=location.forfait||'OFFRE PERSONNALISÉE'; }
}

async function addFacture(button){
  return phxAction(button,async()=>{
    const client=phxValue('fC'),description=phxValue('fD'),total=phxAmount(phxValue('fT'));
    if(!_clients[client]||!description||!total) throw Error('Client, prestation et montant positif obligatoires.');
    const location=phxValue('fLocation');
    const forfait=phxValue('fF'), date=phxDate(phxValue('fDate')), id=location||phxUID('F');
    if(location && (!_locations[location] || _locations[location].client!==client || phxCancelled(_locations[location])))
      throw Error('Vérifiez la location associée.');
    const payment=phxFirstPayment('f',total,id);
    const [numero]=await phxReserveNumbers(1);
    const facture=phxInvoiceRecord(id,{client,date,description,forfait,total,numero,...(location?{location}:{})},payment);
    if(location){
      const latest=(await dbGet('factures'))||{};
      if(Object.entries(latest).some(([key,f])=>(f.location||key)===location)) throw Error('Une facture existe déjà pour cette location.');
      await phxTransaction('factures/'+id,current=>current?undefined:facture);
    }else await dbSet('factures/'+id,facture);
    await renderDash();
    showToast('Facture '+numero+' créée','green');
  });
}

async function addLocation(button){
  return phxAction(button,async()=>{
    const client=phxValue('lC'), description=phxValue('lDesc'), total=phxAmount(phxValue('lT'));
    if(!_clients[client]||!description||!total) throw Error('Client, prestation et montant positif obligatoires.');
    const debut=phxDate(phxValue('lDeb')), fin=phxDate(phxValue('lFin')||debut);
    const statut=phxValue('lS'), forfait=phxValue('lF'), equipement=collectEquipSelection();
    if(fin<debut) throw Error('La fin précède le début de la location.');
    if(statut==='Terminée' && fin>phxToday()) throw Error('Une location future ne peut pas être terminée.');
    const id=phxUID('L');
    const location={id,client,debut,fin,forfait,statut,description,equipement,materielExterne:phxValue('lExt'),retourConfirme:statut==='Terminée'};
    if(statut!=='Terminée') phoCheckReservation(location);
    const payment=phxFirstPayment('l',total,id);
    const [numero]=await phxReserveNumbers(1);
    await phxMulti({['locations/'+id]:location,
      ['factures/'+id]:phxInvoiceRecord(id,{client,date:phxToday(),description,forfait,total,numero,location:id},payment)});
    await renderDash();
    showToast('Location et facture '+numero+' enregistrées','green');
  });
}

function phxArchiveNotice(d,id){
  const v=phxInvoice(d,id);
  if(v.pending) return 'Le versement historique reste à vérifier. Confirmez uniquement si vous abandonnez cette créance et souhaitez retirer la facture des listes actives.';
  if(v.paid) return 'Les '+fmt(v.paid)+' déjà encaissés resteront dans le calcul du solde. Le reste dû sera retiré des créances.';
  return 'La facture disparaîtra des listes actives, des relances et des totaux facturés.';
}

async function phxArchiveInvoice(data,id){
  const expected=phxInvoice(data,id);
  await phxTransaction('factures/'+id,current=>{
    if(!current||phxCancelled(current)) return undefined;
    const state=phxInvoice(data,id,current);
    if(state.paid!==expected.paid||state.pending!==expected.pending||state.total!==expected.total) return undefined;
    return {...current,archiveLe:phxToday(),statutAvantArchivage:current.statut||'',statut:'Annulée',
      encaissementAnterieur:state.historicalPaid,soldeAbandonne:state.pending?null:state.balance};
  });
}

async function delFacture(id){
  return phxAction(null,async()=>{
    const data=await phxRead(), f=data.Factures[id];
    if(!f||phxCancelled(f)) return;
    const linked=f.location||id;
    const l=data.Locations[linked];
    const archiveBoth=l&&!phxCancelled(l)&&confirm('Retirer aussi la location liée ? OK pour retirer les deux, Annuler pour retirer uniquement la facture.');
    if(!confirm((archiveBoth?'Retirer la facture et la location ? ':'Retirer la facture ? ')+phxArchiveNotice(data,id))) return;
    await phxArchiveInvoice(data,id);
    if(archiveBoth) await dbUpdate('locations',linked,{archiveLe:phxToday(),statutAvantArchivage:l.statut||'',statut:'Annulée'});
    await renderDash();
    showToast(archiveBoth?'Facture et location retirées':'Facture retirée','green');
  });
}

async function delLocation(id){
  return phxAction(null,async()=>{
    const data=await phxRead(), l=data.Locations[id];
    if(!l||phxCancelled(l)) return;
    const linked=Object.entries(data.Factures).filter(([key,f])=>!phxCancelled(f)&&(f.location||key)===id);
    const archiveBoth=linked.length&&confirm('Retirer aussi la ou les factures liées ? OK pour retirer les deux, Annuler pour retirer uniquement la location.');
    const details=archiveBoth?linked.map(([key])=>phxArchiveNotice(data,key)).join(' '):'';
    if(!confirm('Retirer la location des listes, du calendrier et des statistiques ? '+details)) return;
    if(archiveBoth) for(const [key] of linked) await phxArchiveInvoice(data,key);
    await dbUpdate('locations',id,{archiveLe:phxToday(),statutAvantArchivage:l.statut||'',statut:'Annulée'});
    await renderDash();
    showToast(archiveBoth?'Location et factures retirées':'Location retirée','green');
  });
}

async function addClient(button){
  return phxAction(button,async()=>{
    const nom=phxValue('cN'), contact=phxValue('cC'), adresse=phxValue('cA');
    if(!phxName(nom)) throw Error('Nom du client obligatoire.');
    const clients=(await dbGet('clients'))||{};
    if(phxClientMatch(clients,nom,phxPhone(contact))) throw Error('Ce client figure déjà dans la liste.');
    const [id]=await phxReserveClientCodes(1,clients);
    await dbSet('clients/'+id,{id,nom,contact,adresse});
    await renderDash();
  });
}

async function delClient(id){
  return phxAction(null,async()=>{
    const data=await phxRead();
    const devis=(await dbGet('devis'))||{};
    if([data.Locations,data.Factures,devis].some(group=>Object.values(group).some(item=>item.client===id)))
      throw Error('Ce client est lié à une location, une facture ou un devis. Sa fiche doit rester dans l’historique.');
    if(confirm('Supprimer cette fiche client ?')) { await dbDelete('clients',id); await renderDash(); }
  });
}


function toggleEdSourceSplit(){
  const modeEl = document.getElementById('ed-source-mode');
  const fieldsEl = document.getElementById('ed-source-split');
  if(!modeEl || !fieldsEl) return;
  fieldsEl.style.display = (modeEl.value === 'Répartition') ? 'flex' : 'none';
  updateEdSplitHint();
}
function updateEdSplitHint(){
  const hintEl = document.getElementById('edSplitHint');
  if(!hintEl) return;
  const modeEl = document.getElementById('ed-source-mode');
  if(!modeEl || modeEl.value !== 'Répartition'){ hintEl.innerHTML=''; return; }
  const montant = Number((document.getElementById('ed-montant')||{}).value)||0;
  const loc = Number((document.getElementById('ed-source-loc')||{}).value)||0;
  const ae = Number((document.getElementById('ed-source-ae')||{}).value)||0;
  const sum = loc+ae;
  if(sum === montant && montant > 0){
    hintEl.innerHTML = `<span style="color:#0E8F5C">✓ Réparti intégralement (${fmt(montant)})</span>`;
  } else if(sum < montant){
    hintEl.innerHTML = `<span style="color:#B8860B">Reste à répartir : ${fmt(montant-sum)}</span>`;
  } else if(sum > montant){
    hintEl.innerHTML = `<span style="color:#C23B2E">⚠ Dépasse le montant total de ${fmt(sum-montant)}</span>`;
  } else {
    hintEl.innerHTML = '';
  }
}

// Affiche/masque les champs équipement selon la catégorie de dépense choisie
function toggleDepEquipFields(){
  const catEl = document.getElementById('dCat');
  const fieldsEl = document.getElementById('dEquipFields');
  if(!catEl || !fieldsEl) return;
  fieldsEl.style.display = (catEl.value === 'Nouveaux équipements') ? 'block' : 'none';
}

async function addDepense(button){
  return phxAction(button,async()=>{
  const cat = document.getElementById('dCat').value;
  const obs = (document.getElementById('dObs')||{}).value||'';
  const montant = Number(document.getElementById('dMt').value);
  if(!Number.isSafeInteger(montant)||montant<=0){ showToast('⚠ Entrez un montant', 'red'); return; }

  const sourceMode = (document.getElementById('dSourceMode')||{}).value||'Locations';
  let sourceLocations=0, sourceAutresEntrees=0;
  if(sourceMode==='Locations'){
    sourceLocations = montant;
  } else if(sourceMode==='Autres entrées'){
    sourceAutresEntrees = montant;
  } else if(sourceMode==='Répartition'){
    sourceLocations = Number((document.getElementById('dSourceLocPart')||{}).value)||0;
    sourceAutresEntrees = Number((document.getElementById('dSourceAEPart')||{}).value)||0;
    if(sourceLocations < 0 || sourceAutresEntrees < 0 || !Number.isSafeInteger(sourceLocations) || !Number.isSafeInteger(sourceAutresEntrees) || sourceLocations + sourceAutresEntrees !== montant){
      showToast('⚠ La répartition ('+fmt(sourceLocations+sourceAutresEntrees)+') doit être égale au montant total ('+fmt(montant)+')', 'red');
      return;
    }
  }

  const depense = {
    date: phxDate(document.getElementById('dDate').value || phxToday()),
    desc: cat,
    montant,
    mode: document.getElementById('dMode').value,
    source:sourceMode==='Prêts'?'Prêts':null,
    sourceLocations,
    sourceAutresEntrees,
    obs
  };

  if(depense.date>phxToday()) throw Error('La dépense doit avoir déjà eu lieu.');

  // ── Lien automatique avec l'Inventaire quand la catégorie est "Nouveaux équipements" ──
  let invMessage = '';
  const expenseId=phxUID('D'), updates={};
  if(cat === 'Nouveaux équipements'){
    const eqNom = (document.getElementById('dEqNom')||{}).value?.trim();
    const eqQte = Number((document.getElementById('dEqQte')||{}).value)||0;
    const eqCat = (document.getElementById('dEqCat')||{}).value;
    if(eqNom && eqQte>0){
      const existing = Object.entries(_equipements).find(([k,e])=>(e.nom||'').trim().toLowerCase()===eqNom.toLowerCase());
      if(existing){
        const [exId, exEq] = existing;
        const newQte = (Number(exEq.qteTotal)||0) + eqQte;
        updates['equipements/'+exId]={...exEq,qteTotal:newQte};
        invMessage = ` — "${eqNom}" mis à jour dans l'inventaire (+${eqQte}, total : ${newQte})`;
      } else {
        const newId=phxUID('EQ');
        updates['equipements/'+newId]={
          id: newId, nom: eqNom, categorie: eqCat, qteTotal: eqQte, etat: 'Bon',
          note: `Ajouté automatiquement depuis Dépenses le ${depense.date}`
        };
        invMessage = ` — "${eqNom}" (×${eqQte}) créé dans l'inventaire`;
      }
      depense.equipementAjoute = true;
      depense.equipementNom = eqNom;
      depense.equipementQte = eqQte;
    }
  }

  updates['depenses/'+expenseId]={...depense,_id:expenseId};
  await phxMulti(updates);

  // Reset form
  document.getElementById('dMt').value='';
  document.getElementById('dObs').value='';
  if(document.getElementById('dEqNom')) document.getElementById('dEqNom').value='';
  if(document.getElementById('dEqQte')) document.getElementById('dEqQte').value='1';

  showToast('✅ Dépense enregistrée !'+invMessage, 'green');
  await renderDash();
  });
}
async function delDepense(id){if(!hasFullAccess()||!confirm(_depenses[id]?.equipementAjoute?'Annuler cette dépense ? Vérifiez aussi la fiche de matériel associée dans Inventaire.':'Annuler cette dépense ? Son historique sera conservé.'))return;await dbUpdate('depenses',id,{statut:'Annulée',annuleeLe:phxToday()});await renderDash();}

// ══════════════════════════════════════════════
// AUTRES ENTRÉES — ventes de produits, prestations
// ponctuelles et tout revenu hors location
// ══════════════════════════════════════════════
function renderAutresEntrees(){
  const today = new Date().toISOString().slice(0,10);
  const stats=document.getElementById('ae-stats');
  if(stats){
    const total=Object.values(_autresEntrees).reduce((s,a)=>s+(Number(a.montant)||0),0);
    const count=Object.keys(_autresEntrees).length;
    stats.innerHTML=`<div class="kpis" style="margin-bottom:16px">
      <div class="kpi"><div class="kpi-label">Total autres entrées</div><div class="kpi-val pos">${fmt(total)}</div></div>
      <div class="kpi"><div class="kpi-label">Nombre d'entrées</div><div class="kpi-val">${count}</div></div>
    </div>`;
  }
  const form=document.getElementById('ae-form');
  if(hasFullAccess()) form.innerHTML=`
    <div class="mini-form">
      <div class="fg"><label>Date</label><input id="aeDate" type="date" value="${today}"></div>
      <div class="fg"><label>Catégorie</label>
        <select id="aeCat">
          <option>Vente de matériel</option>
          <option>Vente d'accessoires</option>
          <option>Prestation ponctuelle</option>
          <option>Autre</option>
        </select>
      </div>
      <div class="fg" style="grid-column:1/-1"><label>Description</label>
        <input id="aeDesc" placeholder="Ex: Vente d'un ampli d'occasion, 2 micros filaires…">
      </div>
      <div class="fg"><label>Montant (FCFA)</label><input id="aeMt" type="number" placeholder="0"></div>
      <div class="fg"><label>Mode de paiement</label>
        <select id="aeMode"><option>Physique</option><option>Mobile money</option><option>Virement</option></select>
      </div>
      <div class="fg" style="align-self:flex-end">
        <button class="btn btn-primary btn-sm" onclick="addAutreEntree()">+ Enregistrer</button>
      </div>
    </div>`;
  else form.innerHTML='';
  const rows=Object.entries(_autresEntrees).sort((a,b)=>b[1].date>a[1].date?1:-1).map(([k,a])=>`<tr>
    <td>${a.date||''}</td>
    <td>${a.cat||''}</td>
    <td>${phxEsc(a.desc)}</td>
    <td>${fmt(a.montant)}</td>
    <td>${a.mode||''}</td>
    ${hasFullAccess()?`<td style="white-space:nowrap"><button class="btn-edit" onclick="openEntityEdit('autreentree','${k}')" title="Modifier" aria-label="Modifier">✏</button> <button class="btn-danger" onclick="delAutreEntree('${k}')" aria-label="Supprimer">✕</button></td>`:''}
  </tr>`).join('');
  document.getElementById('ae-tbl').innerHTML=rows?`<div class="tbl-wrap"><table><tr><th>Date</th><th>Catégorie</th><th>Description</th><th>Montant</th><th>Mode</th>${hasFullAccess()?'<th></th>':''}</tr>${rows}</table></div>`:'<div class="empty">Aucune autre entrée enregistrée.</div>';
}

async function addAutreEntree(){
  if(!hasFullAccess()) return;
  const cat = document.getElementById('aeCat').value;
  const desc = (document.getElementById('aeDesc')||{}).value||'';
  const montant = Number(document.getElementById('aeMt').value)||0;
  if(!montant){ showToast('⚠ Entrez un montant', 'red'); return; }
  await dbPush('autresEntrees',{
    date: document.getElementById('aeDate').value || new Date().toISOString().slice(0,10),
    cat,
    desc,
    montant,
    mode: document.getElementById('aeMode').value
  });
  document.getElementById('aeMt').value='';
  document.getElementById('aeDesc').value='';
  showToast('✅ Entrée enregistrée !', 'green');
  await renderDash();
}
async function delAutreEntree(id){if(!hasFullAccess()||!confirm('Supprimer cette entrée ?'))return;await dbDelete('autresEntrees',id);await renderDash();}

async function traiterDemande(id){if(!canManageLeads())return;await dbUpdate('demandes',id,{statut:'traitée'});await renderDash();}


function gotoSoldes(){
  // Switch to factures tab
  document.querySelectorAll('.dash-tab').forEach(x=>x.classList.remove('on'));
  document.querySelectorAll('.dash-panel').forEach(x=>x.classList.remove('on'));
  const tab = document.querySelector('.dash-tab[data-tab="factures"]');
  const panel = document.getElementById('p-factures');
  if(tab) tab.classList.add('on');
  if(panel){ panel.classList.add('on'); panel.style.animation='none'; panel.offsetHeight; panel.style.animation=''; }
  // Filter to show only unpaid
  _showSoldesOnly = true;
  phxShowArchivedInvoices=false;
  renderFactures();
  // Add filter banner
  const banner = document.createElement('div');
  banner.id = 'solde-banner';
  banner.style.cssText = 'background:rgba(240,180,41,.12);border:1px solid rgba(240,180,41,.3);border-radius:10px;padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;font-size:13px';
  banner.innerHTML = '<span>⚠ Affichage : <strong style="color:var(--gold)">Soldes en attente uniquement</strong></span><button onclick="clearSoldesFilter()" style="background:none;border:1px solid var(--border);color:var(--muted);padding:4px 10px;border-radius:6px;font-size:12px;cursor:pointer">Tout afficher</button>';
  const existing = document.getElementById('solde-banner');
  if(existing) existing.remove();
  panel.insertBefore(banner, panel.firstChild);
  panel.scrollIntoView({behavior:'smooth', block:'start'});
}
function clearSoldesFilter(){
  _showSoldesOnly = false;
  const b = document.getElementById('solde-banner');
  if(b) b.remove();
  renderFactures();
}


// ══════════════════════════════════════════════
// PARTAGE DIRECT — PDF/IMAGE via Web Share API
// ══════════════════════════════════════════════



// ══════════════════════════════════════════════
// ANALYSTE LOCAL — PHOENIX SONO (sans API externe)
// ══════════════════════════════════════════════
const IA_SUGGESTIONS = [
  'Quel est mon mois le plus rentable ?',
  'Qui sont mes 3 meilleurs clients ?',
  'Quelle formule je vends le plus ?',
  'Quel est mon résultat net ?',
  'Combien j\'ai encore à récupérer ?',
  'Analyse mes dépenses',
  'Comment augmenter mon CA ?',
  'Donne-moi un conseil pour ce mois-ci'
];

const MOIS_FR = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

function renderIA(){
  const chips = document.getElementById('ia-suggestions');
  if(!chips) return;
  chips.innerHTML = `<button class="ia-chip" style="background:linear-gradient(135deg,#f0b429,#e85d04);color:#1a0e00;font-weight:700" onclick="demanderIdeePub()">💡 Idée pub du jour</button>`
    + IA_SUGGESTIONS.map(s=>
    `<button class="ia-chip" onclick="askIA('${s.replace(/'/g,"&#39;")}')">${s}</button>`
  ).join('');
  const chat = document.getElementById('ia-chat');
  if(chat && !chat.children.length){
    const titre = ROLE_LABELS[role] ? ROLE_LABELS[role].replace(' — Lecture seule','') : 'Directeur';
    addIAMsg('bot','👋 Bonjour '+titre+' ! Je suis votre analyste Phoenix Sono. Je connais toutes vos données en temps réel et je peux répondre à vos questions en quelques secondes. Cliquez sur une suggestion ou posez votre propre question.');
  }
}


function analyseData(question){
  if(!phxLedger||!phxAvailable('factures','paiements','depenses','autresEntrees')) return 'Analyse indisponible : certaines données financières n’ont pas été chargées.';
  const fa = Object.values(_factures).filter(f=>!phxCancelled(f));
  const de = Object.values(_depenses);
  const cl = Object.values(_clients);
  const lo = Object.values(_locations).filter(l=>!phxCancelled(l));
  const aeList = Object.values(_autresEntrees);

  const q = question.toLowerCase();
  const totalF = fa.reduce((s,f)=>s+(Number(f.total)||0),0);
  const totalEnc = (phxLedger ? phxSummary(phxLedger).received : 0);
  const totalSolde = (phxLedger ? phxSummary(phxLedger).due : 0);
  const totalDep = de.reduce((s,d)=>s+(Number(d.montant)||0),0);
  const totalAE = aeList.reduce((s,a)=>s+(Number(a.montant)||0),0);
  const net = totalEnc + totalAE - totalDep;

  // Revenue by month
  const byMonth={};
  fa.forEach(f=>{if(f.date){const m=f.date.slice(0,7);byMonth[m]=(byMonth[m]||0)+(Number(f.total)||0);}});
  const months = Object.keys(byMonth).sort();
  const bestM = months.length ? months.reduce((a,b)=>byMonth[b]>byMonth[a]?b:a,months[0]) : null;
  const worstM = months.length ? months.reduce((a,b)=>byMonth[b]<byMonth[a]?b:a,months[0]) : null;

  // By client
  const byClient={};
  fa.forEach(f=>{if(f.client)byClient[f.client]=(byClient[f.client]||0)+(Number(f.total)||0);});
  const topClients = Object.entries(byClient).sort((a,b)=>b[1]-a[1]).slice(0,5);

  // By forfait
  const byForfait={};
  fa.forEach(f=>{if(f.forfait)byForfait[f.forfait]=(byForfait[f.forfait]||0)+1;});
  const topForfait = Object.entries(byForfait).sort((a,b)=>b[1]-a[1]);

  // By dep category
  const byCat={};
  de.forEach(d=>{const c=d.desc||d.description||'Autres';byCat[c]=(byCat[c]||0)+(Number(d.montant)||0);});
  const topCats = Object.entries(byCat).sort((a,b)=>b[1]-a[1]);

  // Impayées
  const impayees = fa.filter(f=>f.statut!=='Payé'&&(Number(f.solde)||0)>0);

  // Growth trend (last 3 months vs previous 3)
  const lastMonths = months.slice(-3);
  const prevMonths = months.slice(-6,-3);
  const lastRevenue = lastMonths.reduce((s,m)=>s+(byMonth[m]||0),0);
  const prevRevenue = prevMonths.reduce((s,m)=>s+(byMonth[m]||0),0);
  const growthPct = prevRevenue>0 ? Math.round((lastRevenue-prevRevenue)/prevRevenue*100) : 0;

  // ── RÉPONSES CIBLÉES ──
  if(q.includes('mois') && (q.includes('rentable')||q.includes('fort')||q.includes('meilleur'))){
    if(!bestM) return "Pas encore assez de données pour analyser les mois.";
    const [y,m] = bestM.split('-');
    const mName = MOIS_FR[parseInt(m)-1]+' '+y;
    const val = byMonth[bestM];
    const ranking = months.map(mo=>`**${MOIS_FR[parseInt(mo.split('-')[1])-1]} ${mo.split('-')[0].slice(2)}** : ${(byMonth[mo]/1000).toFixed(0)}k FCFA`).join('\n');
    return `📊 **Votre mois le plus rentable est ${mName}** avec **${val.toLocaleString('fr-FR')} FCFA** de chiffre d'affaires.\n\nClassement de tous vos mois :\n${ranking}\n\n💡 **Conseil :** Analysez ce qui s'est passé en ${mName} — quels types d'événements, quels clients — et cherchez à reproduire ça.`;
  }

  if(q.includes('client') && (q.includes('meilleur')||q.includes('top')||q.includes('fid'))){
    const list = topClients.map(([id,v],i)=>`**${i+1}. ${clientName(id)}** — ${v.toLocaleString('fr-FR')} FCFA`).join('\n');
    const nbFideles = topClients.filter(([id,v])=>v>30000).length;
    return `🏆 **Vos meilleurs clients par chiffre d'affaires :**\n\n${list}\n\n💡 **Conseil :** Vous avez ${nbFideles} client(s) qui vous ont apporté plus de 30 000 FCFA. Relancez-les en priorité pour les prochains événements — un client existant coûte 5x moins cher à convaincre qu'un nouveau.`;
  }

  if(q.includes('formule')||q.includes('forfait')||q.includes('offre')||q.includes('vend')){
    const list = topForfait.map(([k,v])=>`**${k}** : ${v} location(s) — ${((v/fa.length)*100).toFixed(0)}% du total`).join('\n');
    const top = topForfait[0];
    return `📋 **Classement de vos formules vendues :**\n\n${list}\n\n💡 **Conseil :** **${top?top[0]:''}** est votre formule phare. Assurez-vous qu'elle est parfaitement mise en avant sur votre site et dans vos discussions avec les clients.`;
  }

  if(q.includes('résultat')||q.includes('net')||q.includes('bénéfice')||q.includes('profit')){
    const status = net >= 0 ? '✅ positif' : '⚠ négatif (vous avez dépensé plus que ce que vous avez encaissé)';
    const totalEntrees = totalEnc + totalAE;
    const ratio = totalEntrees>0 ? Math.round((totalDep/totalEntrees)*100) : 0;
    return `💰 **Point financier complet depuis le début :**\n\n**Total facturé :** ${totalF.toLocaleString('fr-FR')} FCFA\n**Total encaissé (Locations) :** ${totalEnc.toLocaleString('fr-FR')} FCFA\n**Autres entrées :** ${totalAE.toLocaleString('fr-FR')} FCFA\n**Total dépenses :** ${totalDep.toLocaleString('fr-FR')} FCFA\n**Flux hors prêts :** ${net.toLocaleString('fr-FR')} FCFA — ${status}\n\nVos dépenses représentent **${ratio}%** de vos entrées totales (locations + autres entrées).\n\n💡 **Conseil :** ${net<0?'La priorité est de récupérer les soldes impayés ('+totalSolde.toLocaleString('fr-FR')+' FCFA). Chaque franc encaissé améliore votre résultat directement.':'Les mouvements d’activité saisis présentent un solde positif.'}`;
  }

  if(q.includes('récupérer')||q.includes('impay')||q.includes('solde')||q.includes('relancer')){
    if(!impayees.length) return 'Aucun solde vérifié à relancer. Dossiers à vérifier : '+phxSummary(phxLedger).pending+'.';
    const list = impayees.map(f=>`**${clientName(f.client)}** — ${(Number(f.solde)||0).toLocaleString('fr-FR')} FCFA (${f.description||''})`).join('\n');
    return `⚠ **Vous avez ${impayees.length} facture(s) avec solde en attente :**\n\n${list}\n\n**Total à récupérer : ${totalSolde.toLocaleString('fr-FR')} FCFA**\n\n💡 **Conseil :** Commencez par relancer **${impayees[0]?clientName(impayees[0].client):''}** qui vous doit le plus. Un message WhatsApp poli avec la facture en pièce jointe suffit souvent.`;
  }

  if(q.includes('dépens')||q.includes('charge')||q.includes('réduire')||q.includes('économi')){
    const list = topCats.slice(0,5).map(([k,v])=>`**${k}** : ${v.toLocaleString('fr-FR')} FCFA (${Math.round(v/totalDep*100)}%)`).join('\n');
    const equipPct = Math.round(((byCat['Nouveaux équipements']||0)/totalDep)*100);
    return `💸 **Vos dépenses par catégorie :**\n\n${list}\n\n**Total dépenses : ${totalDep.toLocaleString('fr-FR')} FCFA**\n\n💡 **Conseil :** ${equipPct>30?'Vos achats d\'équipements représentent '+equipPct+'% de vos dépenses. C\'est un investissement qui porte ses fruits — assurez-vous de bien les rentabiliser en diversifiant vos formules.':'Les frais de déplacement et salaires sont vos principales charges opérationnelles. Optimisez les trajets en regroupant les locations proches géographiquement.'}`;
  }

  if(q.includes('augment')||q.includes('chiffre')||q.includes('développ')||q.includes('croître')||q.includes('grandir')){
    const trend = growthPct >= 0 ? `📈 En hausse de **${growthPct}%**` : `📉 En baisse de **${Math.abs(growthPct)}%**`;
    const avgMonth = totalF / Math.max(months.length,1);
    return `🚀 **Stratégie pour augmenter votre CA :**\n\n**Tendance récente :** ${trend} sur les 3 derniers mois vs les 3 précédents.\n**Votre moyenne mensuelle :** ${avgMonth.toLocaleString('fr-FR')} FCFA\n\n**3 actions concrètes :**\n1. **Réactivez vos anciens clients** — vous avez ${cl.length} clients. Un message de relance sur WhatsApp à ceux qui n\'ont pas commandé depuis 2 mois peut générer 20-30% de CA supplémentaire.\n2. **Montez en gamme** — votre formule la plus vendue est ${topForfait[0]?topForfait[0][0]:'Standard'}. Proposez systématiquement la formule supérieure avec ses avantages.\n3. **Photos sur le site** — ajoutez des photos de vos prestations dans la galerie pour convaincre de nouveaux clients.`;
  }

  if(q.includes('conseil')||q.includes('astuce')||q.includes('mois')){
    const thisMonth = new Date().toISOString().slice(0,7);
    const thisMonthRev = byMonth[thisMonth]||0;
    const lastMonthKey = months[months.length-1];
    const lastMonthRev = lastMonthKey ? byMonth[lastMonthKey] : 0;
    return `💡 **Conseil du moment pour Phoenix Sono :**\n\nCe mois-ci : **${thisMonthRev.toLocaleString('fr-FR')} FCFA** facturés.\nDernier mois enregistré : **${lastMonthRev.toLocaleString('fr-FR')} FCFA**.\n\n**Priorités immédiates :**\n1. ${impayees.length>0?'Relancez les **'+impayees.length+' client(s) impayés** — '+totalSolde.toLocaleString('fr-FR')+' FCFA vous attendent.':'✅ Tous vos soldes sont encaissés — excellent !'}\n2. Vérifiez que votre **galerie photos** sur le site est à jour.\n3. Envoyez votre lien de site à **3 nouveaux contacts** cette semaine.`;
  }

  // Réponse générale si aucun mot-clé
  return `📊 **Résumé Phoenix Sono en temps réel :**\n\n**CA total :** ${totalF.toLocaleString('fr-FR')} FCFA\n**Encaissé (Locations) :** ${totalEnc.toLocaleString('fr-FR')} FCFA\n**Autres entrées :** ${totalAE.toLocaleString('fr-FR')} FCFA\n**À récupérer :** ${totalSolde.toLocaleString('fr-FR')} FCFA\n**Dépenses :** ${totalDep.toLocaleString('fr-FR')} FCFA\n**Flux hors prêts :** ${net.toLocaleString('fr-FR')} FCFA\n\nJe peux analyser : vos mois, vos clients, vos formules, vos dépenses, ou vous donner des conseils de croissance. Reformulez votre question ou cliquez une suggestion ci-dessus.`;
}

async function sendIA(){
  const input = document.getElementById('ia-input');
  if(!input) return;
  const q = input.value.trim();
  if(!q) return;
  input.value='';
  await askIA(q);
}

async function askIA(question){
  addIAMsg('user', question);
  setTimeout(function(){
    const reply = analyseData(question);
    addIAMsg('bot', reply);
  }, 300);
}

// ── Idée de publicité du jour (heuristique locale, gratuite — pas d'appel IA payant) ──
function demanderIdeePub(){
  addIAMsg('user', '💡 Idée de publicité du jour');
  setTimeout(function(){ addIAMsg('bot', genererIdeePub()); }, 300);
}

function genererIdeePub(){
  const fa = Object.values(_factures).filter(f=>!phxCancelled(f));
  const byMonth={}; fa.forEach(f=>{if(f.date){const m=f.date.slice(0,7);byMonth[m]=(byMonth[m]||0)+(Number(f.total)||0);}});
  const months=Object.keys(byMonth).sort();
  const now=new Date();
  const curKey=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  // mois le plus faible historiquement pour ce même mois calendaire (saisonnalité), sinon mois faible récent
  const sameMonthPast = months.filter(m=>m.slice(5,7)===curKey.slice(5,7) && m!==curKey);
  const worstOverall = months.length ? months.reduce((a,b)=>byMonth[b]<byMonth[a]?b:a,months[0]) : null;

  const byForfait={}; fa.forEach(f=>{if(f.forfait)byForfait[f.forfait]=(byForfait[f.forfait]||0)+1;});
  const forfaitEntries=Object.entries(byForfait).sort((a,b)=>a[1]-b[1]);
  const forfaitMoinsVendu = forfaitEntries.length ? forfaitEntries[0][0] : null;

  const idees = [
    forfaitMoinsVendu ? `Ta formule **${forfaitMoinsVendu}** est la moins demandée en ce moment. Idée : une publication WhatsApp/Facebook cette semaine mettant en avant cette offre avec une photo forte de galerie, en expliquant concrètement ce qu'elle inclut.` : null,
    `C'est ${MOIS_FR[now.getMonth()]} — historiquement ${sameMonthPast.length ? "un mois qu'il faut surveiller" : "peu de données encore sur ce mois précis"}. Idée : publie une offre "réservez tôt" pour les événements de fin d'année, avec une réduction sur acompte si réservé ce mois-ci.`,
    `Idée simple : demande à 2-3 anciens clients satisfaits un court témoignage vidéo (10-15 secondes avec leur téléphone) et publie-le en story — ça inspire plus confiance qu'un post classique.`,
    `Idée : publie une vidéo "avant/pendant/après montage" du dernier événement sonorisé — ça montre le professionnalisme du matériel et du travail sans avoir besoin de dire un mot.`,
    `Idée : propose un post "Le saviez-vous ?" expliquant la différence entre tes offres (STANDARD / PUISSANCE / PREMIUM / NUIT) pour aider les prospects hésitants à choisir plus vite.`
  ].filter(Boolean);

  const idx = now.getDate() % idees.length; // change chaque jour, sans serveur ni coût
  return '💡 **Idée de publicité du jour**\n\n' + idees[idx];
}







// ══════════════════════════════════════════════
// IMPRESSION FACTURE — MODAL IN-PAGE
// ══════════════════════════════════════════════


function content_print(){
  const content = document.getElementById('inv-modal-content');
  if(!content) return;
  // Mobile-friendly: use window.print() with CSS @media print
  window.print();
  return;
  const w = window.open('','_blank');
  if(w){ w.document.write(content.innerHTML); w.document.close(); setTimeout(()=>w.print(),500); }
  else{
    // Fallback: print page with only invoice visible
    window.print();
  }
}


// ══════════════════════════════════════════════
// PARTAGE DIRECT — PDF/IMAGE via Web Share API
// ══════════════════════════════════════════════



// ══════════════════════════════════════════════
// ANALYSTE LOCAL — PHOENIX SONO (sans API externe)
// ══════════════════════════════════════════════















// ══════════════════════════════════════════════
// IMPRESSION FACTURE — MODAL IN-PAGE
// ══════════════════════════════════════════════
function closeInvModal(){
  document.getElementById('inv-modal').classList.remove('show');
  document.getElementById('inv-modal-content').innerHTML='';
}



// ══════════════════════════════════════════════
// PARTAGE DIRECT — PDF/IMAGE via Web Share API
// ══════════════════════════════════════════════
async function shareFacture(key) {
  const f = phxPrintable(key); if(!f) return;
  const c = _clients[f.client] || {};
  const loc = _locations[key] || _locations[f.location] || null;
  const total = Number(f.total)||0;
  const acompte = Number(f.acompte)||0;
  const solde = Number(f.solde) != null ? Number(f.solde) : total-acompte;
  const date = f.date ? new Date(f.date).toLocaleDateString('fr-FR',{timeZone:'UTC'}) : '';
  const num = phxEsc(phxReference(key,f));

  // Show loading toast
  const toast = showToast('⏳ Génération en cours…', 'gold');

  // Build invoice HTML in hidden container
  const container = document.getElementById('inv-hidden');
  container.style.left = '0';
  container.style.zIndex = '9999';
  container.innerHTML = `
    <div id="inv-capture" style="padding:32px;background:#fff;color:#1a1a2e;font-family:Inter,Arial,sans-serif;width:700px">
      <div style="background:#0d1b2a;color:#fff;padding:24px 28px;display:flex;align-items:center;gap:16px;border-radius:8px 8px 0 0;margin-bottom:0">
        <img alt="Logo Phoenix Sono" src="data:image/png;base64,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" style="width:60px;height:60px;border-radius:50%">
        <div style="flex:1">
          <div style="font-size:22px;font-weight:900;color:#f0b429;letter-spacing:1px">PHOENIX SONO</div>
          <div style="font-size:11px;color:#aaa;margin-top:2px">Sonorisation · Akoupé · 07 49 35 21 01</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:20px;font-weight:800;color:#f0b429">FACTURE</div>
          <div style="color:#aaa;font-size:11px">N° ${num}</div>
          <div style="color:#aaa;font-size:11px">${date}</div>
        </div>
      </div>
      <div style="padding:24px;border:1px solid #e0e0e0;border-top:none;border-radius:0 0 8px 8px">
        <div style="display:flex;justify-content:space-between;margin-bottom:24px;gap:16px">
          <div><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#888;margin-bottom:6px">Facturé à</div>
            <div style="font-size:15px;font-weight:700">${c.nom||f.client||'—'}</div>
            <div style="font-size:12px;color:#666">${phxEsc(c.contact||'')}</div></div>
        </div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
          <tr style="background:#f8f8f8"><th style="padding:10px;text-align:left;font-size:11px;color:#888;border-bottom:2px solid #e0e0e0">Description</th><th style="padding:10px;text-align:left;font-size:11px;color:#888;border-bottom:2px solid #e0e0e0">Forfait</th><th style="padding:10px;text-align:right;font-size:11px;color:#888;border-bottom:2px solid #e0e0e0">Montant</th></tr>
          <tr><td style="padding:12px 10px;font-size:13px">${phxEsc(f.description||'—')}</td><td style="padding:12px 10px;font-size:13px">${f.forfait||'—'}</td><td style="padding:12px 10px;text-align:right;font-size:13px;font-weight:600">${total.toLocaleString('fr-FR')} FCFA</td></tr>
        </table>
        <div style="margin-left:auto;width:260px;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden">
          <div style="display:flex;justify-content:space-between;padding:9px 14px;border-bottom:1px solid #f0f0f0;font-size:13px"><span>Total dû</span><span>${total.toLocaleString('fr-FR')} FCFA</span></div>
          <div style="display:flex;justify-content:space-between;padding:9px 14px;border-bottom:1px solid #f0f0f0;font-size:13px"><span>Acompte reçu</span><span>— ${acompte.toLocaleString('fr-FR')} FCFA</span></div>
          <div style="display:flex;justify-content:space-between;padding:11px 14px;background:#0d1b2a;color:#fff;font-weight:700;font-size:15px"><span>SOLDE À PAYER</span><span style="color:#f0b429">${solde.toLocaleString('fr-FR')} FCFA</span></div>
        </div>
        <div style="margin-top:18px;background:#fffbf0;border:1px solid #f0d060;border-radius:8px;padding:12px 14px;font-size:12px">
          <strong style="color:#b8860b;font-size:10px;text-transform:uppercase;letter-spacing:.5px;display:block;margin-bottom:3px">En lettres</strong>
          ${toFrench(solde)}
        </div>
        <div style="margin-top:28px;text-align:right;border-top:1px solid #ccc;padding-top:12px">
          <div style="font-size:12px;font-weight:700">Le Directeur Technique</div>
          <div style="font-size:13px;font-weight:600;margin-top:2px">AMBEU Lionel</div>
          <div style="height:40px"></div>
          <div style="width:160px;border-top:1px solid #ccc;margin-left:auto;padding-top:6px;font-size:10px;color:#888">Signature</div>
        </div>
        <div style="margin-top:16px;text-align:center;font-size:10px;color:#aaa;border-top:1px solid #eee;padding-top:12px">
          Phoenix Sono · Akoupé, Côte d'Ivoire · 07 49 35 21 01 / 07 88 20 74 08 / 07 08 24 02 99
        </div>
      </div>
    </div>`;

  try {
    const captureEl = document.getElementById('inv-capture');
    const canvas = await html2canvas(captureEl, {
      scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false
    });
    container.style.left = '-9999px';
    container.style.zIndex = '-1';

    // Convert to blob
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92));
    const file = new File([blob], 'Facture_'+num+'.jpg', {type:'image/jpeg'});

    toast.remove();

    // Try Web Share API (works on Android Chrome)
    if(navigator.share && navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({
        files: [file],
        title: 'Facture Phoenix Sono N° '+num,
        text: 'Facture N° '+num+' — '+solde.toLocaleString('fr-FR')+' FCFA'
      });
      showToast('✅ Facture partagée !', 'green');
    } else {
      // Fallback: download image
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'Facture_'+num+'.jpg';
      a.click(); URL.revokeObjectURL(url);
      showToast('📥 Facture téléchargée — envoyez-la depuis votre galerie', 'gold');
    }
  } catch(err) {
    container.style.left = '-9999px';
    toast.remove();
    if(err.name !== 'AbortError') showToast('⚠ Erreur: '+err.message, 'red');
  }
}

function showToast(msg, color){
  const colors = {gold:'rgba(240,180,41,.9)',green:'rgba(34,197,94,.9)',red:'rgba(239,68,68,.9)'};
  const t = document.createElement('div');
  t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:'+colors[color]+';color:#fff;padding:12px 22px;border-radius:999px;font-size:14px;font-weight:600;z-index:9999;box-shadow:0 8px 30px rgba(0,0,0,.3);white-space:nowrap';
  t.textContent = msg;
  document.body.appendChild(t);
  if(color !== 'gold') setTimeout(()=>t.remove(), 3000);
  return t;
}



// ══════════════════════════════════════════════
// ÉDITION UNIVERSELLE
// ══════════════════════════════════════════════
let _editType = '', _editKey = '';

function closeEntityEdit(){
  document.getElementById('edit-modal').classList.remove('show');
  _editType=''; _editKey='';
}

function openEntityEdit(type, key){
  _editType=type; _editKey=key;
  const modal = document.getElementById('edit-modal');
  const fields = document.getElementById('edit-fields');
  const clientOptions = phxClientOptions(true);

  if(type==='facture'){
    const f = _factures[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier la facture';
    document.getElementById('edit-subtitle').textContent = 'Référence : '+key;
    const total = Number(f.total)||0, acompte = Number(f.acompte)||0;
    fields.innerHTML = `
      <div class="edit-row">
        <div class="edit-field"><label>Client</label><select id="ef-client"><option value="">—</option>${clientOptions}</select></div>
        <div class="edit-field"><label>Date</label><input id="ef-date" type="date" value="${f.date||''}"></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Description</label><input id="ef-desc" value="${phxEsc(f.description)}"></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Forfait</label><select id="ef-forfait"><option>OFFRE PERSONNALISÉE</option><option>OFFRE STANDARD</option><option>OFFRE PUISSANCE</option><option>OFFRE PREMIUM</option><option>FORFAIT NUIT</option></select></div>
        <div class="edit-field"><label>Statut</label><input id="ef-statut" readonly></div>
      </div>
      <div class="edit-row">
        <div class="edit-field"><label>Total dû (FCFA)</label><input id="ef-total" type="number" value="${total}"></div>
        <div class="edit-field"><label>Versements (FCFA)</label><input id="ef-acompte" readonly value="${phxInvoice(phxLedger,key).pending?'À vérifier':phxInvoice(phxLedger,key).paid}"></div>
      </div>`;
    document.getElementById('ef-client').value = f.client||'';
    document.getElementById('ef-forfait').value = f.forfait||'OFFRE STANDARD';
    document.getElementById('ef-statut').value = phxInvoice(phxLedger,key).status;

  } else if(type==='depense'){
    const d = _depenses[key]||{};
    const split = getDepenseSplit(d);
    document.getElementById('edit-title').textContent = '✏ Modifier la dépense';
    document.getElementById('edit-subtitle').textContent = (d.desc||d.description||'');
    fields.innerHTML = `
      <div class="edit-row">
        <div class="edit-field"><label>Date</label><input id="ed-date" type="date" value="${d.date||''}"></div>
        <div class="edit-field"><label>Montant (FCFA)</label><input id="ed-montant" type="number" value="${d.montant||0}" oninput="updateEdSplitHint()"></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Catégorie</label>
        <select id="ed-cat">
          <option>Salaires des employés</option><option>Frais de déplacement</option>
          <option>Nouveaux équipements</option><option>Réparation de matériel</option>
          <option>Achat de pièces de rechange</option><option>Restauration</option><option>Autres</option>
        </select></div>
      </div>
      <div class="edit-row">
        <div class="edit-field"><label>Mode</label><select id="ed-mode"><option>Physique</option><option>Mobile money</option><option>Virement</option></select></div>
        <div class="edit-field"><label>Source de l'argent</label>
          <select id="ed-source-mode" onchange="toggleEdSourceSplit()">
            <option value="Locations">🎪 100% Locations</option>
            <option value="Autres entrées">💰 100% Autres entrées</option>
            <option value="Prêts">Prêt reçu</option><option value="Répartition">Répartition locations / autres entrées</option>
          </select>
        </div>
      </div>
      <div id="ed-source-split" class="edit-row full" style="display:none">
        <div class="edit-field"><label>🎪 Part Locations (FCFA)</label><input id="ed-source-loc" type="number" value="${split.loc}" oninput="updateEdSplitHint()"></div>
        <div class="edit-field"><label>💰 Part Autres entrées (FCFA)</label><input id="ed-source-ae" type="number" value="${split.ae}" oninput="updateEdSplitHint()"></div>
      </div>
      <div id="edSplitHint" class="edit-row full" style="font-size:12px"></div>
      <div class="edit-row full"><div class="edit-field"><label>Observation</label><input id="ed-obs" value="${phxEsc(d.obs||d.observation)}"></div></div>`;
    document.getElementById('ed-cat').value = d.desc||d.description||'Salaires des employés';
    document.getElementById('ed-mode').value = d.mode||'Physique';
    document.getElementById('ed-source-mode').value = d.source==='Prêts' ? 'Prêts' : (split.loc>0 && split.ae>0) ? 'Répartition' : (split.ae>0 ? 'Autres entrées' : 'Locations');
    toggleEdSourceSplit();

  } else if(type==='autreentree'){
    const a = _autresEntrees[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier l\'entrée';
    document.getElementById('edit-subtitle').textContent = a.desc||'';
    fields.innerHTML = `
      <div class="edit-row">
        <div class="edit-field"><label>Date</label><input id="ea-date" type="date" value="${a.date||''}"></div>
        <div class="edit-field"><label>Montant (FCFA)</label><input id="ea-montant" type="number" value="${a.montant||0}"></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Catégorie</label>
        <select id="ea-cat">
          <option>Vente de matériel</option><option>Vente d'accessoires</option>
          <option>Prestation ponctuelle</option><option>Autre</option>
        </select></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Description</label><input id="ea-desc" value="${phxEsc(a.desc)}"></div></div>
      <div class="edit-row"><div class="edit-field"><label>Mode</label><select id="ea-mode"><option>Physique</option><option>Mobile money</option><option>Virement</option></select></div></div>`;
    document.getElementById('ea-cat').value = a.cat||'Vente de matériel';
    document.getElementById('ea-mode').value = a.mode||'Physique';

  } else if(type==='location'){
    const l = _locations[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier la location';
    document.getElementById('edit-subtitle').textContent = 'Référence : '+key;
    fields.innerHTML = `
      <div class="edit-row full"><div class="edit-field"><label>Client</label><select id="el-client"><option value="">—</option>${clientOptions}</select></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Date début</label><input id="el-debut" type="date" value="${l.debut||''}"></div>
        <div class="edit-field"><label>Date fin</label><input id="el-fin" type="date" value="${l.fin||''}"></div>
      </div>
      <div class="edit-row">
        <div class="edit-field"><label>Forfait</label><select id="el-forfait"><option>OFFRE PERSONNALISÉE</option><option>OFFRE STANDARD</option><option>OFFRE PUISSANCE</option><option>OFFRE PREMIUM</option><option>FORFAIT NUIT</option></select></div>
        <div class="edit-field"><label>Statut</label><select id="el-statut"><option>Réservée</option><option>En cours</option><option>Terminée</option></select></div>
      </div>
      <div class="edit-row full"><div class="edit-field" id="el-equip-picker"></div></div>
      <div class="edit-row full"><div class="edit-field"><label>🔒 Matériel externe (prestataire partenaire) — jamais visible du client</label><input id="el-ext" value="${(l.materielExterne||'').replace(/"/g,'&quot;')}"></div></div>`;
    document.getElementById('el-client').value = l.client||'';
    document.getElementById('el-forfait').value = l.forfait||'OFFRE STANDARD';
    document.getElementById('el-statut').value = l.statut||'Réservée';
    renderEquipPicker('el-equip-picker', key, l.equipement||{});

  } else if(type==='client'){
    const c = _clients[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier le client';
    document.getElementById('edit-subtitle').textContent = 'ID : '+key;
    fields.innerHTML = `
      <div class="edit-row full"><div class="edit-field"><label>Nom</label><input id="ec-nom" value="${phxEsc(c.nom||'')}"></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Contact</label><input id="ec-contact" value="${phxEsc(c.contact||'')}"></div>
        <div class="edit-field"><label>Adresse</label><input id="ec-adresse" value="${phxEsc(c.adresse||'')}"></div>
      </div>`;

  } else if(type==='devis'){
    const d = _devis[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier le devis';
    document.getElementById('edit-subtitle').textContent = key;
    fields.innerHTML = `
      <div class="edit-row full"><div class="edit-field"><label>Client</label><select id="edv-client"><option value="">—</option>${clientOptions}</select></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Date</label><input id="edv-date" type="date" value="${d.date||''}"></div>
        <div class="edit-field"><label>Validité jusqu'au</label><input id="edv-valid" type="date" value="${d.validite||''}"></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Description</label><input id="edv-desc" value="${(d.description||'').replace(/"/g,'&quot;')}"></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Montant (FCFA)</label><input id="edv-montant" type="number" value="${Number(d.montant)||0}"></div>
        <div class="edit-field"><label>Statut</label><select id="edv-statut"><option>Envoyé</option><option>Validé</option><option>Refusé</option></select></div>
      </div>`;
    document.getElementById('edv-client').value = d.client||'';
    document.getElementById('edv-statut').value = d.statut||'Envoyé';

  } else if(type==='equipement'){
    const e = _equipements[key]||{};
    document.getElementById('edit-title').textContent = '✏ Modifier l\'équipement';
    document.getElementById('edit-subtitle').textContent = key;
    fields.innerHTML = `
      <div class="edit-row full"><div class="edit-field"><label>Nom</label><input id="ee-nom" value="${phxEsc(e.nom||'')}"></div></div>
      <div class="edit-row">
        <div class="edit-field"><label>Catégorie</label><select id="ee-cat">
          <option>Enceintes</option><option>Amplification</option><option>Consoles</option>
          <option>Micros & accessoires</option><option>Câblage</option><option>Éclairage & DJ Booth</option>
          <option>Alimentation électrique</option><option>Rangement & transport</option><option>Autre</option>
        </select></div>
        <div class="edit-field"><label>Quantité totale</label><input id="ee-qte" type="number" min="0" value="${e.qteTotal||0}"></div>
      </div>
      <div class="edit-row">
        <div class="edit-field"><label>État</label><select id="ee-etat"><option>Bon</option><option>Panne</option><option>Endommagé</option><option>Vendu</option></select></div>
      </div>
      <div class="edit-row full"><div class="edit-field"><label>Note</label><input id="ee-note" value="${phxEsc(e.note)}"></div></div>`;
    document.getElementById('ee-cat').value = e.categorie||'Enceintes';
    document.getElementById('ee-etat').value = e.etat||'Bon';

  } else if(type==='retour'){
    const l = _locations[key]||{};
    const items = Object.entries(l.equipement||{});
    document.getElementById('edit-title').textContent = '↩ Confirmer le retour du matériel';
    document.getElementById('edit-subtitle').textContent = 'Location '+key+' — '+clientName(l.client);
    if(!items.length){
      fields.innerHTML = `<div class="edit-row full"><div class="edit-field">Aucun matériel n'était associé à cette location.</div></div>`;
    } else {
      fields.innerHTML = `<div class="edit-row full"><div class="edit-field">
        <label style="margin-bottom:8px;display:block">Confirmez l'état de chaque équipement rentré :</label>
        ${items.map(([eqId,qte])=>{
          const eq=_equipements[eqId]||{nom:eqId};
          return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--dcard2,#eee)">
            <span style="font-size:13px">${eq.nom} <span style="color:var(--dmuted,#888)">×${qte}</span></span>
            <select id="ret-${eqId}" style="padding:6px 8px;border:1px solid var(--dborder,#ddd);border-radius:6px">
              <option value="Bon">✅ Bon état</option>
              <option value="Endommagé">⚠ Endommagé</option>
              <option value="Perdu">✕ Perdu / non rentré</option>
            </select>
          </div>`;
        }).join('')}
      </div></div>`;
    }
  }
  modal.classList.add('show');
}

async function saveEntityEdit(){
  if(!hasFullAccess()) return;
  if(!_editType || !_editKey){ closeEntityEdit(); return; }
  try{
    if(_editType==='facture'){
      const id=_editKey, data=await phxRead();
      const total=phxAmount(phxValue('ef-total')), client=phxValue('ef-client');
      const date=phxDate(phxValue('ef-date')), description=phxValue('ef-desc'), forfait=phxValue('ef-forfait');
      if(!data.Clients[client]||!total||!description) throw Error('Client, prestation et montant positif obligatoires.');
      const previous=data.Factures[id];
      const numero=previous.total>0||previous.numero?previous.numero:(await phxReserveNumbers(1))[0];
      await phxTransaction('factures/'+id,current=>{
        if(!current||phxCancelled(current)) return undefined;
        const v=phxInvoice(data,id,current);
        if(total<v.paid || (v.pending && (total!==v.total || client!==current.client)) ||
           (v.paid && client!==current.client) || (current.location && client!==current.client)) return undefined;
        const fields={client,date,description,forfait,total,...(numero && !current.numero ? {numero} : {})};
        return v.pending?{...current,...fields}:{...current,...fields,encaissementAnterieur:v.historicalPaid,acompte:v.paid,solde:total-v.paid,
          statut:total===v.paid?'Payé':v.paid?'Acompte Payé':'Impayé'};
      });

    } else if(_editType==='depense'){
      const montant = phxAmount(phxValue('ed-montant'));
      if(!montant) throw Error('Indiquez un montant positif.');
      const expenseDate=phxDate(phxValue('ed-date'));
      if(expenseDate>phxToday()) throw Error('La dépense doit avoir déjà eu lieu.');
      const mode = document.getElementById('ed-source-mode').value;
      let sourceLocations=0, sourceAutresEntrees=0;
      if(mode==='Locations'){ sourceLocations=montant; }
      else if(mode==='Autres entrées'){ sourceAutresEntrees=montant; }
      else if(mode==='Répartition'){
        sourceLocations = Number(document.getElementById('ed-source-loc').value)||0;
        sourceAutresEntrees = Number(document.getElementById('ed-source-ae').value)||0;
        if(sourceLocations<0 || sourceAutresEntrees<0 || !Number.isSafeInteger(sourceLocations) || !Number.isSafeInteger(sourceAutresEntrees) || sourceLocations+sourceAutresEntrees !== montant){
          showToast('⚠ La répartition ('+fmt(sourceLocations+sourceAutresEntrees)+') doit être égale au montant total ('+fmt(montant)+')', 'red');
          return;
        }
      }
      await dbUpdate('depenses', _editKey, {
        date: expenseDate,
        desc: document.getElementById('ed-cat').value,
        description: document.getElementById('ed-cat').value,
        montant,
        mode: document.getElementById('ed-mode').value,
        source: mode==='Prêts'?'Prêts':null,
        sourceLocations,
        sourceAutresEntrees,
        obs: document.getElementById('ed-obs').value
      });
    } else if(_editType==='autreentree'){
      await dbUpdate('autresEntrees', _editKey, {
        date: document.getElementById('ea-date').value,
        cat: document.getElementById('ea-cat').value,
        desc: document.getElementById('ea-desc').value,
        montant: Number(document.getElementById('ea-montant').value)||0,
        mode: document.getElementById('ea-mode').value
      });
    } else if(_editType==='location'){
      const id=_editKey, client=phxValue('el-client'), debut=phxDate(phxValue('el-debut'));
      const fin=phxDate(phxValue('el-fin')||debut), statut=phxValue('el-statut');
      if(!_clients[client] || fin<debut) throw Error('Client ou dates invalides.');
      if(client!==_locations[id]?.client && Object.entries(_factures).some(([key,f])=>(f.location||key)===id))
        throw Error('Cette location est liée à une facture. Vérifiez le dossier avant de changer le client.');
      const update={client,debut,fin,statut,forfait:phxValue('el-forfait'),equipement:collectEquipSelection(),materielExterne:phxValue('el-ext')};
      if(statut!=='Terminée'&&!phxCancelled(update)) phoCheckReservation(update,id);
      await dbUpdate('locations',id,update);
    } else if(_editType==='client'){
      await dbUpdate('clients', _editKey, {
        nom: document.getElementById('ec-nom').value,
        contact: document.getElementById('ec-contact').value,
        adresse: document.getElementById('ec-adresse').value
      });
    } else if(_editType==='devis'){
      await dbUpdate('devis', _editKey, {
        client: document.getElementById('edv-client').value,
        date: document.getElementById('edv-date').value,
        validite: document.getElementById('edv-valid').value,
        description: document.getElementById('edv-desc').value,
        montant: Number(document.getElementById('edv-montant').value)||0,
        statut: document.getElementById('edv-statut').value
      });
    } else if(_editType==='equipement'){
      await dbUpdate('equipements', _editKey, {
        nom: document.getElementById('ee-nom').value,
        categorie: document.getElementById('ee-cat').value,
        qteTotal: Number(document.getElementById('ee-qte').value)||0,
        etat: document.getElementById('ee-etat').value,
        note: document.getElementById('ee-note').value
      });
    } else if(_editType==='retour'){
      const l = _locations[_editKey]||{};
      const items = Object.entries(l.equipement||{});
      const etatRetour={};
      for(const [eqId,qte] of items){
        const val = document.getElementById('ret-'+eqId)?.value || 'Bon';
        etatRetour[eqId]=val;
        if(val==='Endommagé'){
          await dbUpdate('equipements', eqId, {etat:'Endommagé'});
        } else if(val==='Perdu'){
          const eq=_equipements[eqId];
          if(eq){
            const newQte=Math.max(0,(Number(eq.qteTotal)||0)-Number(qte));
            await dbUpdate('equipements', eqId, {qteTotal:newQte, note:(eq.note||'')+' — '+qte+' unité(s) perdue(s) lors de la location '+_editKey});
          }
        }
      }
      await dbUpdate('locations', _editKey, {retourConfirme:true, etatRetour});
    }
    closeEntityEdit();
    showToast('✅ Modification enregistrée', 'green');
    await renderDash();
    // Sync public calendar after any edit
    if(_editType==='location') publishPublicData(Object.values(_locations));
  } catch(err){
    showToast('⚠ Erreur: '+err.message, 'red');
  }
}

// ══════════════════════════════════════════════
// ANALYSE IA — CLAUDE ANTHROPIC
// ══════════════════════════════════════════════


function addIAMsg(type, text){
  const chat = document.getElementById('ia-chat');
  if(!chat) return;
  const div = document.createElement('div');
  div.className = 'ia-msg ' + type;
  div.innerHTML = text.replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>');
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
  return div;
}

function buildContext(){
  const fa = Object.values(_factures).filter(f=>!phxCancelled(f));
  const de = Object.values(_depenses);
  const lo = Object.values(_locations).filter(l=>!phxCancelled(l));
  const cl = Object.values(_clients);
  
  const totalF = fa.reduce((s,f)=>s+(Number(f.total)||0),0);
  const totalEncaisse = (phxLedger ? phxSummary(phxLedger).received : 0);
  const totalSolde = (phxLedger ? phxSummary(phxLedger).due : 0);
  const totalDep = de.reduce((s,d)=>s+(Number(d.montant)||0),0);
  
  // Top clients
  const byClient = {};
  fa.forEach(f=>{ if(f.client) byClient[f.client]=(byClient[f.client]||0)+(Number(f.total)||0); });
  const topClients = Object.entries(byClient).sort((a,b)=>b[1]-a[1]).slice(0,5)
    .map(([id,v])=>`${clientName(id)}: ${v.toLocaleString('fr-FR')} FCFA`).join(', ');
  
  // Revenue by month
  const byMonth = {};
  fa.forEach(f=>{ if(f.date){ const m=f.date.slice(0,7); byMonth[m]=(byMonth[m]||0)+(Number(f.total)||0); } });
  const monthStr = Object.entries(byMonth).sort().map(([m,v])=>`${m}: ${v.toLocaleString('fr-FR')} FCFA`).join(' | ');
  
  // Top forfaits
  const byForfait = {};
  fa.forEach(f=>{ if(f.forfait) byForfait[f.forfait]=(byForfait[f.forfait]||0)+1; });
  const forfaitStr = Object.entries(byForfait).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}(${v}x)`).join(', ');
  
  // Dep categories
  const byCat = {};
  de.forEach(d=>{ const c=d.desc||d.description||'Autres'; byCat[c]=(byCat[c]||0)+(Number(d.montant)||0); });
  const catStr = Object.entries(byCat).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}: ${v.toLocaleString('fr-FR')} FCFA`).join(' | ');
  
  // Impayées
  const impayees=Object.entries(_factures).filter(([key])=>phxLedger&&phxInvoice(phxLedger,key).balance>0).map(([key,f])=>({...f,solde:phxInvoice(phxLedger,key).balance}));
  const impStr = impayees.map(f=>`${clientName(f.client)}: ${(Number(f.solde)||0).toLocaleString('fr-FR')} FCFA`).join(', ') || 'Aucune';
  
  return `Tu es l'analyste financier de Phoenix Sono, entreprise de sonorisation événementielle à Akoupé, Côte d'Ivoire. 
Tu parles français et tu donnes des conseils pratiques, directs et adaptés à une PME ivoirienne.
Tu t'adresses toujours au Directeur avec respect et neutralité. Les trois associés à parts égales sont : Lionel AMBEU (Directeur Technique & Finance), Anguiri Roméo (Directeur Marketing) et Kouman Judicaël (Directeur Général). Ne cite jamais de prénom, utilise les titres.

DONNÉES FINANCIÈRES EN TEMPS RÉEL :
- Total facturé depuis le début : ${totalF.toLocaleString('fr-FR')} FCFA
- Total encaissé : ${totalEncaisse.toLocaleString('fr-FR')} FCFA  
- Solde encore à percevoir : ${totalSolde.toLocaleString('fr-FR')} FCFA
- Total dépenses : ${totalDep.toLocaleString('fr-FR')} FCFA
- Solde des mouvements saisis : ${(phxLedger ? phxSummary(phxLedger).cash : 0).toLocaleString('fr-FR')} FCFA
- Nombre de factures : ${fa.length}
- Nombre de clients : ${cl.length}
- Nombre de locations : ${lo.length}

TOP CLIENTS (par CA) : ${topClients}
REVENUS PAR MOIS : ${monthStr}
FORFAITS LES PLUS VENDUS : ${forfaitStr}
DÉPENSES PAR CATÉGORIE : ${catStr}
FACTURES IMPAYÉES : ${impStr}

Réponds de façon concise, avec des chiffres précis quand pertinent. Utilise **gras** pour les points importants. Donne toujours un conseil actionnable à la fin.`;
}



// ══════════════════════════════════════════════
// GALERIE PUBLICITAIRE
// ══════════════════════════════════════════════
async function loadPubGallery(){
  try {
    const items = await dbGet('gallery') || {};
    const arr = Object.entries(items).sort((a,b)=>b[1].ts-a[1].ts);
    const imgs = arr.filter(([k,v])=>v.type==='image');
    const vids = arr.filter(([k,v])=>v.type==='video');

    const imgGrid = document.getElementById('pub-gallery');
    if(imgGrid) imgGrid.innerHTML = imgs.length ? imgs.map(([k,v])=>
      `<div style="break-inside:avoid;margin-bottom:12px;border-radius:10px;overflow:hidden">
        <img src="${v.src}" alt="${escapeHTML(v.caption)||'Photo Phoenix Sono — événement sonorisé'}" style="width:100%;display:block;border-radius:10px" loading="lazy">
        ${v.caption?`<div style="font-size:12px;color:var(--muted);padding:6px 8px">${escapeHTML(v.caption)}</div>`:''}
      </div>`
    ).join('') : '<div style="color:var(--muted);font-size:13px">Aucune photo pour le moment.</div>';

    const vidGrid = document.getElementById('pub-videos');
    if(vidGrid) vidGrid.innerHTML = vids.length ? vids.map(([k,v])=>{
      let embed = '';
      const yt = v.url && v.url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([a-zA-Z0-9_-]{11})/);
      const fb = v.url && v.url.includes('facebook.com');
      if(yt) embed = `<iframe style="width:100%;aspect-ratio:16/9;border:none;border-radius:10px" src="https://www.youtube.com/embed/${yt[1]}" allowfullscreen title="${escapeHTML(v.caption)||'Vidéo Phoenix Sono'}"></iframe>`;
      else if(fb) embed = `<iframe src="https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(v.url)}&width=500" style="width:100%;aspect-ratio:16/9;border:none;border-radius:10px" allowfullscreen title="${escapeHTML(v.caption)||'Vidéo Phoenix Sono'}"></iframe>`;
      else embed = `<a href="${v.url}" target="_blank" style="display:block;padding:20px;background:var(--bg2);border-radius:10px;color:var(--accent)">▶ Voir la vidéo</a>`;
      return `<div>${embed}${v.caption?`<div style="font-size:12px;color:var(--muted);margin-top:6px">${escapeHTML(v.caption)}</div>`:''}</div>`;
    }).join('') : '';
  } catch(e){ console.warn('gallery:', e); }
}

function renderPub(){
  const el = document.getElementById('pub-manage');
  if(!el) return;
  if(!canManagePub()){
    el.innerHTML = `<div class="empty">Cet espace de gestion de la publicité est réservé au Directeur Technique, au Directeur Général et au Directeur Marketing.</div>`;
    return;
  }
  el.innerHTML = `
    <div style="margin-bottom:24px">
      <h2 style="font-size:18px;font-weight:700;margin-bottom:6px">🖼️ Écran d'accueil (affiche 5 secondes)</h2>
      <p style="font-size:13px;color:var(--muted)">S'affiche à chaque visite du site public, avant la page d'accueil. Le visiteur peut passer immédiatement s'il le souhaite.</p>
    </div>
    <div style="background:var(--bg2);border:2px dashed var(--border);border-radius:12px;padding:24px;text-align:center;margin-bottom:24px">
      <div id="splash-preview" style="margin-bottom:14px"></div>
      <input type="file" id="splashFile" accept="image/*" style="display:none" onchange="handleSplashUpload(this)">
      <button class="btn btn-primary btn-sm" onclick="document.getElementById('splashFile').click()">Choisir une nouvelle affiche</button>
      <button class="btn btn-ghost btn-sm" onclick="removeSplash()" style="margin-left:8px">Retirer l'affiche (désactiver l'écran)</button>
      <div id="splashProgress" style="font-size:12px;color:var(--muted);margin-top:8px"></div>
      <div style="margin-top:18px;padding-top:18px;border-top:1px solid var(--border)">
        <div style="font-size:13px;font-weight:600;margin-bottom:10px">Ou choisir directement depuis votre catalogue d'images</div>
        <div id="splash-catalog"></div>
      </div>
    </div>
    <div style="margin-bottom:24px">
      <h2 style="font-size:18px;font-weight:700;margin-bottom:6px">Gérer la galerie publique</h2>
      <p style="font-size:13px;color:var(--muted)">Les images et vidéos que vous ajoutez ici s'affichent automatiquement dans la section "Galerie" du site public.</p>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:24px">
      <div style="background:var(--bg2);border:2px dashed var(--border);border-radius:12px;padding:24px;text-align:center">
        <div style="font-size:36px;margin-bottom:10px">📸</div>
        <div style="font-weight:600;margin-bottom:6px">Ajouter une photo</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:14px">JPG, PNG · Max 2 Mo recommandé</div>
        <input type="file" id="imgFile" accept="image/*" style="display:none" onchange="handleImageUpload(this)">
        <div class="fg" style="margin-bottom:10px"><label>Légende (optionnel)</label><input id="imgCaption" placeholder="Ex: Mariage à Akoupé"></div>
        <button class="btn btn-primary btn-sm" onclick="document.getElementById('imgFile').click()">Choisir une photo</button>
        <div id="imgProgress" style="font-size:12px;color:var(--muted);margin-top:8px"></div>
      </div>
      <div style="background:var(--bg2);border:2px dashed var(--border);border-radius:12px;padding:24px;text-align:center">
        <div style="font-size:36px;margin-bottom:10px">🎬</div>
        <div style="font-weight:600;margin-bottom:6px">Ajouter une vidéo</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:14px">Lien YouTube ou Facebook</div>
        <div class="fg" style="margin-bottom:10px"><label>URL de la vidéo</label><input id="vidUrl" placeholder="https://youtube.com/watch?v=..."></div>
        <div class="fg" style="margin-bottom:10px"><label>Légende (optionnel)</label><input id="vidCaption" placeholder="Ex: Soirée gala"></div>
        <button class="btn btn-primary btn-sm" onclick="addVideo()">Ajouter la vidéo</button>
      </div>
    </div>
    <div id="gallery-list"></div>`;
  loadGalleryList();
  loadSplashPreview();
  loadSplashCatalog();
}

async function loadSplashPreview(){
  const el = document.getElementById('splash-preview');
  if(!el) return;
  try{
    const splash = await dbGet('splashAd');
    el.innerHTML = (splash && splash.src)
      ? `<img src="${splash.src}" alt="Affiche actuelle de l'écran d'accueil" style="max-width:220px;max-height:220px;border-radius:10px;display:block;margin:0 auto">`
      : `<div style="font-size:13px;color:var(--muted)">Aucune affiche définie — l'écran d'accueil est désactivé.</div>`;
  }catch(e){ console.warn('splash preview:', e); }
}

async function loadSplashCatalog(){
  const el = document.getElementById('splash-catalog');
  if(!el) return;
  try{
    const items = await dbGet('gallery') || {};
    const images = Object.entries(items).filter(([k,v])=>v.type==='image').sort((a,b)=>b[1].ts-a[1].ts);
    el.innerHTML = images.length
      ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(90px,1fr));gap:8px;max-width:520px;margin:0 auto">
          ${images.map(([k,v])=>`<img src="${v.src}" onclick="chooseSplashFromGallery('${k}')" title="${escapeHTML(v.caption||'Utiliser comme affiche d\u2019accueil')}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;cursor:pointer;border:2px solid transparent;transition:border-color .15s" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='transparent'">`).join('')}
        </div>`
      : `<div style="font-size:12px;color:var(--muted)">Aucune image dans votre galerie pour l'instant — ajoutez-en une ci-dessous pour pouvoir la réutiliser ici.</div>`;
  } catch(e){ console.warn('splash catalog:', e); }
}

async function chooseSplashFromGallery(k){
  if(!canManagePub()) return;
  const items = await dbGet('gallery') || {};
  const item = items[k];
  if(!item || !item.src){ showToast('⚠ Image introuvable', 'red'); return; }
  await dbSet('splashAd', {src:item.src, updated: Date.now()});
  showToast('✅ Affiche d\'accueil mise à jour depuis la galerie !', 'green');
  loadSplashPreview();
}

async function handleSplashUpload(input){
  if(!canManagePub()) return;
  const file = input.files[0]; if(!file) return;
  document.getElementById('splashProgress').textContent = 'Compression en cours…';
  const reader = new FileReader();
  reader.onload = function(e){
    const img = new Image();
    img.onload = async function(){
      const canvas = document.createElement('canvas');
      const maxDim = 1000;
      let w = img.width, h = img.height;
      if(w > maxDim){ h = Math.round(h*maxDim/w); w = maxDim; }
      if(h > maxDim){ w = Math.round(w*maxDim/h); h = maxDim; }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const src = canvas.toDataURL('image/jpeg', 0.82);
      if(src.length > 2500000){ document.getElementById('splashProgress').textContent = '⚠ Image trop grande même compressée, essayez une photo plus petite.'; return; }
      await dbSet('splashAd', {src, updated: Date.now()});
      document.getElementById('splashProgress').textContent = '✓ Affiche mise à jour !';
      loadSplashPreview();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

async function removeSplash(){
  if(!canManagePub()) return;
  if(!confirm("Désactiver l'écran d'accueil ?")) return;
  await dbSet('splashAd', null);
  showToast('✅ Écran d\'accueil désactivé', 'green');
  loadSplashPreview();
}

async function handleImageUpload(input){
  if(!canManagePub()) return;
  const file = input.files[0]; if(!file) return;
  document.getElementById('imgProgress').textContent = 'Compression en cours…';
  const reader = new FileReader();
  reader.onload = function(e){
    const img = new Image();
    img.onload = async function(){
      const canvas = document.createElement('canvas');
      const maxDim = 1200;
      let w = img.width, h = img.height;
      if(w > maxDim){ h = Math.round(h*maxDim/w); w = maxDim; }
      if(h > maxDim){ w = Math.round(w*maxDim/h); h = maxDim; }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const src = canvas.toDataURL('image/jpeg', 0.8);
      if(src.length > 3000000){ document.getElementById('imgProgress').textContent = '⚠ Image trop grande même compressée, essayez une photo plus petite.'; return; }
      const caption = document.getElementById('imgCaption').value;
      await dbPush('gallery', {type:'image', src, caption, ts: Date.now()});
      document.getElementById('imgProgress').textContent = '✓ Photo ajoutée !';
      document.getElementById('imgCaption').value = '';
      input.value = '';
      setTimeout(()=>document.getElementById('imgProgress').textContent='', 3000);
      loadGalleryList(); loadPubGallery();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

async function addVideo(){
  if(!canManagePub()) return;
  const url = document.getElementById('vidUrl').value.trim();
  if(!url){ alert('Entrez une URL YouTube ou Facebook.'); return; }
  await dbPush('gallery', {type:'video', url, caption:document.getElementById('vidCaption').value, ts:Date.now()});
  document.getElementById('vidUrl').value='';document.getElementById('vidCaption').value='';
  loadGalleryList(); loadPubGallery();
}

async function loadGalleryList(){
  const el = document.getElementById('gallery-list'); if(!el) return;
  const items = await dbGet('gallery') || {};
  const arr = Object.entries(items).sort((a,b)=>b[1].ts-a[1].ts);
  el.innerHTML = arr.length ? `<div style="margin-bottom:10px;font-size:13px;font-weight:600;color:var(--muted)">Éléments publiés (${arr.length})</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px">
    ${arr.map(([k,v])=>v.type==='image'?
      `<div style="position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--border)">
        <img src="${v.src}" style="width:100%;aspect-ratio:1;object-fit:cover;display:block">
        ${v.caption?`<div style="font-size:11px;padding:4px 6px;background:rgba(0,0,0,.7);position:absolute;bottom:0;left:0;right:0">${v.caption}</div>`:''}
        ${canManagePub()?`<button onclick="delGallery('${k}')" style="position:absolute;top:4px;right:4px;background:rgba(0,0,0,.7);border:none;color:#ff9b9b;border-radius:50%;width:22px;height:22px;font-size:12px;cursor:pointer" aria-label="Supprimer">×</button>`:''}
      </div>`:
      `<div style="background:var(--bg3);border-radius:10px;padding:12px;border:1px solid var(--border);font-size:12px">
        🎬 ${v.caption||'Vidéo'}<br><span style="color:var(--muted);font-size:10px">${(v.url||'').substring(0,30)}…</span>
        <br>${canManagePub()?`<button class="btn-danger" onclick="delGallery('${k}')" style="margin-top:8px">Suppr.</button>`:''}
      </div>`
    ).join('')}
    </div>` : '<div class="empty">Aucun élément publié. Ajoutez votre première photo ou vidéo !</div>';
}

async function delGallery(k){
  if(!canManagePub()) return;
  if(!confirm('Supprimer cet élément ?')) return;
  await dbDelete('gallery', k);
  loadGalleryList(); loadPubGallery();
}


// ══════════════════════════════════════════════
// IMPRESSION FACTURE
// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// EXPORT PDF — FACTURES / INVENTAIRE / DÉPENSES
// (impression navigateur → "Enregistrer en PDF")
// ══════════════════════════════════════════════
function openPrintWindow(title, bodyHtml, extraNote){
  const genDate = new Date().toLocaleDateString('fr-FR', {day:'2-digit',month:'long',year:'numeric'});
  const html = `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8">
<title>${title} — Phoenix Sono</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',Arial,sans-serif;font-size:13px;color:#1a1a2e;background:#fff;padding:30px}
  .doc{max-width:900px;margin:0 auto}
  .doc-head{background:#0d1b2a;color:#fff;padding:24px 28px;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px}
  .doc-head h1{font-size:22px;font-weight:800;letter-spacing:.5px;color:#f0b429}
  .doc-head p{font-size:12px;color:#aaa;margin-top:4px}
  .doc-head .meta{text-align:right;font-size:12px;color:#ccc}
  .doc-body{border:1px solid #e0e0e0;border-top:none;border-radius:0 0 8px 8px;padding:24px 28px}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th{background:#f8f8f8;padding:9px 10px;text-align:left;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#888;border-bottom:2px solid #e0e0e0}
  td{padding:9px 10px;border-bottom:1px solid #f0f0f0;font-size:12.5px;vertical-align:top}
  tr:last-child td{border-bottom:none}
  tfoot td{font-weight:700;background:#fafafa;border-top:2px solid #e0e0e0}
  .doc-foot{margin-top:22px;font-size:11px;color:#888;text-align:center;border-top:1px solid #e0e0e0;padding-top:14px;line-height:1.7}
  .note{font-size:11px;color:#666;margin-top:6px}
  @media print{body{padding:0}.no-print{display:none!important}}
</style>
</head><body>
  <div class="no-print" style="text-align:right;margin-bottom:14px">
    <button onclick="window.print()" style="background:#f0b429;border:none;padding:10px 18px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;color:#1a0e00">🖨 Enregistrer en PDF</button>
  </div>
  <div class="doc">
    <div class="doc-head">
      <div>
        <h1>PHOENIX SONO</h1>
        <p>Sonorisation événementielle · Akoupé, Côte d'Ivoire</p>
      </div>
      <div class="meta">
        <div style="font-size:16px;font-weight:800;color:#f0b429">${title.toUpperCase()}</div>
        <div>Généré le ${genDate}</div>
      </div>
    </div>
    <div class="doc-body">
      ${bodyHtml}
      ${extraNote ? `<div class="note">${extraNote}</div>` : ''}
    </div>
    <div class="doc-foot">
      Phoenix Sono · Akoupé, Côte d'Ivoire · Tél : 07 49 35 21 01 / 07 88 20 74 08 / 07 08 24 02 99<br>
      Document interne — usage professionnel
    </div>
  </div>
</body></html>`;
  const win = window.open('', '_blank', 'width=900,height=1000');
  win.document.write(html);
  win.document.close();
}

function exportFacturesPDF(){
  if(!phxLedger||!phxAvailable('factures','paiements','clients')){alert('Le journal des paiements ou les fiches clients sont indisponibles.');return;}
  const entries=Object.entries(_factures).sort(phxOrder).filter(([id,f]) =>
    !phxCancelled(f) && (!_showSoldesOnly || phxInvoice(phxLedger,id).balance>0));
  const rows=entries.map(([id,f])=>{
    const v=phxInvoice(phxLedger,id);
    return [phxEsc(phxReference(id,f)),phxEsc(f.date),clientName(f.client),phxEsc(f.description),fmt(v.total),
      v.pending?'À vérifier':fmt(v.paid),v.pending?'—':fmt(v.balance),phxEsc(v.status)];
  });
  openPrintWindow(_showSoldesOnly?'Soldes clients vérifiés':'Récapitulatif des factures',
    phxTable(['Référence','Date','Client','Prestation','Montant','Reçu','Reste dû','Statut'],rows));
}

function exportInventairePDF(){
  const eqs=Object.values(_equipements).sort((a,b)=>(a.categorie||'').localeCompare(b.categorie||'')||(a.nom||'').localeCompare(b.nom||''));
  if(!eqs.length){ showToast('⚠ Aucun équipement à exporter', 'red'); return; }
  const totalItems=eqs.length;
  const enPanne=eqs.filter(e=>e.etat==='Panne'||e.etat==='Endommagé').length;
  const sortiActuellement=eqs.reduce((s,e)=>s+equipementSortie(e.id),0);
  const dispoTotal=eqs.reduce((s,e)=>s+equipementDisponible(e.id),0);
  const rows = eqs.map(e=>{
    const sortie=equipementSortie(e.id);
    const dispo=equipementDisponible(e.id);
    return `<tr>
      <td>${phxEsc(e.nom)}</td>
      <td>${e.categorie||'—'}</td>
      <td>${e.qteTotal||0}</td>
      <td>${sortie}</td>
      <td>${dispo}</td>
      <td>${e.etat||'—'}</td>
      <td>${phxEsc(e.note)}</td>
    </tr>`;
  }).join('');
  const body = `<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:18px">
      <div style="flex:1;min-width:140px;border:1px solid #e0e0e0;border-radius:8px;padding:12px"><div style="font-size:10px;color:#888;text-transform:uppercase">Équipements référencés</div><div style="font-size:20px;font-weight:800">${totalItems}</div></div>
      <div style="flex:1;min-width:140px;border:1px solid #e0e0e0;border-radius:8px;padding:12px"><div style="font-size:10px;color:#888;text-transform:uppercase">Actuellement sorti</div><div style="font-size:20px;font-weight:800">${sortiActuellement}</div></div>
      <div style="flex:1;min-width:140px;border:1px solid #e0e0e0;border-radius:8px;padding:12px"><div style="font-size:10px;color:#888;text-transform:uppercase">Disponible</div><div style="font-size:20px;font-weight:800">${dispoTotal}</div></div>
      <div style="flex:1;min-width:140px;border:1px solid #e0e0e0;border-radius:8px;padding:12px"><div style="font-size:10px;color:#888;text-transform:uppercase">En panne / endommagé</div><div style="font-size:20px;font-weight:800;color:${enPanne>0?'#C23B2E':'inherit'}">${enPanne}</div></div>
    </div>
    <table>
      <tr><th>Équipement</th><th>Catégorie</th><th>Total</th><th>Sorti</th><th>Disponible</th><th>État</th><th>Note</th></tr>
      ${rows}
    </table>`;
  openPrintWindow('Inventaire du matériel', body);
}

function exportDepensesPDF(){
  const entries = Object.entries(_depenses).sort((a,b)=>b[1].date>a[1].date?1:-1);
  if(!entries.length){ showToast('⚠ Aucune dépense à exporter', 'red'); return; }
  let totMontant=0, totLoc=0, totAE=0;
  const rows = entries.map(([k,d])=>{
    const montant=Number(d.montant)||0;
    const sp=getDepenseSplit(d);
    totMontant+=montant; totLoc+=sp.loc; totAE+=sp.ae;
    return `<tr>
      <td>${d.date||''}</td>
      <td>${d.desc||d.description||''}</td>
      <td>${fmt(montant)}</td>
      <td>${d.mode||''}</td>
      <td>${(sp.loc>0&&sp.ae>0)?`🎪 ${fmt(sp.loc)}<br>💰 ${fmt(sp.ae)}`:(sp.ae>0?'💰 Autres entrées':'🎪 Locations')}</td>
      <td>${phxEsc(d.obs)}</td>
    </tr>`;
  }).join('');
  const body = `<table>
    <tr><th>Date</th><th>Description</th><th>Montant</th><th>Mode</th><th>Source</th><th>Observation</th></tr>
    ${rows}
    <tfoot><tr><td colspan="2">TOTAL (${entries.length} dépense${entries.length>1?'s':''})</td><td>${fmt(totMontant)}</td><td colspan="3"></td></tr></tfoot>
  </table>`;
  openPrintWindow('Récapitulatif des dépenses', body, `Répartition par source — Locations : ${fmt(totLoc)} · Autres entrées : ${fmt(totAE)}`);
}

function exportAutresEntreesPDF(){
  const entries = Object.entries(_autresEntrees).sort((a,b)=>b[1].date>a[1].date?1:-1);
  if(!entries.length){ showToast('⚠ Aucune autre entrée à exporter', 'red'); return; }
  let totMontant=0;
  const rows = entries.map(([k,a])=>{
    const montant=Number(a.montant)||0;
    totMontant+=montant;
    return `<tr>
      <td>${a.date||''}</td>
      <td>${a.cat||''}</td>
      <td>${phxEsc(a.desc)}</td>
      <td>${fmt(montant)}</td>
      <td>${a.mode||''}</td>
    </tr>`;
  }).join('');
  const body = `<table>
    <tr><th>Date</th><th>Catégorie</th><th>Description</th><th>Montant</th><th>Mode</th></tr>
    ${rows}
    <tfoot><tr><td colspan="3">TOTAL (${entries.length} entrée${entries.length>1?'s':''})</td><td>${fmt(totMontant)}</td><td></td></tr></tfoot>
  </table>`;
  openPrintWindow('Récapitulatif des autres entrées', body);
}

function printFacture(key) {
  const f = phxPrintable(key); if(!f) return;
  const c = _clients[f.client] || {};
  const total = Number(f.total)||0;
  const acompte = Number(f.acompte)||0;
  const solde = Number(f.solde)!=null ? Number(f.solde) : total-acompte;
  const date = f.date ? new Date(f.date).toLocaleDateString('fr-FR',{timeZone:'UTC'}) : '';
  const num = phxEsc(phxReference(key,f));

  const html = `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8">
<title>Facture ${num} — Phoenix Sono</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',Arial,sans-serif;font-size:13px;color:#1a1a2e;background:#fff;padding:30px}
  .inv{max-width:700px;margin:0 auto;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden}
  .inv-head{background:#0d1b2a;color:#fff;padding:28px 32px;display:flex;align-items:center;gap:20px}
  .inv-head img{width:70px;height:70px;border-radius:50%;flex-shrink:0}
  .inv-head h1{font-size:28px;font-weight:800;letter-spacing:1px;color:#f0b429}
  .inv-head p{font-size:12px;color:#aaa;margin-top:4px}
  .inv-body{padding:28px 32px}
  .inv-meta{display:flex;justify-content:space-between;margin-bottom:28px;gap:20px;flex-wrap:wrap}
  .inv-from,.inv-to{flex:1;min-width:200px}
  .inv-from h3,.inv-to h3{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#888;margin-bottom:8px}
  .inv-from p,.inv-to p{font-size:14px;font-weight:600;color:#1a1a2e;margin-bottom:3px}
  .inv-from small,.inv-to small{font-size:12px;color:#666}
  .inv-num{text-align:right}
  .inv-num .nbig{font-size:22px;font-weight:800;color:#f0b429}
  .inv-num small{font-size:12px;color:#888}
  table{width:100%;border-collapse:collapse;margin-bottom:24px}
  th{background:#f8f8f8;padding:10px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#888;border-bottom:2px solid #e0e0e0}
  td{padding:10px 12px;border-bottom:1px solid #f0f0f0;font-size:13px}
  tr:last-child td{border-bottom:none}
  .totals{margin-left:auto;width:280px;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden}
  .tot-row{display:flex;justify-content:space-between;padding:10px 14px;border-bottom:1px solid #f0f0f0;font-size:13px}
  .tot-row:last-child{border-bottom:none}
  .tot-row.big{background:#0d1b2a;color:#fff;font-weight:700;font-size:15px}
  .tot-row.big span:last-child{color:#f0b429}
  .lettres{margin:20px 0;background:#fffbf0;border:1px solid #f0d060;border-radius:8px;padding:14px 16px;font-size:13px}
  .lettres strong{color:#b8860b;font-size:11px;text-transform:uppercase;letter-spacing:.5px;display:block;margin-bottom:4px}
  .statut{display:inline-block;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
  .statut.paye{background:#dcfce7;color:#166534}
  .statut.attente{background:#fef9c3;color:#854d0e}
  .sig-area{display:flex;justify-content:space-between;margin-top:32px;gap:20px}
  .sig-box{flex:1;border-top:1px solid #ccc;padding-top:10px;font-size:11px;color:#888;text-align:center}
  .inv-foot{background:#f8f8f8;border-top:1px solid #e0e0e0;padding:16px 32px;font-size:11px;color:#888;text-align:center;line-height:1.8}
  @media print{body{padding:0}button{display:none !important}}

/* ── ENTRANCE ANIMATIONS ── */
@keyframes fadeSlideUp{from{opacity:0;transform:translateY(35px)}to{opacity:1;transform:translateY(0)}}
@keyframes fadeSlideDown{from{opacity:0;transform:translateY(-20px)}to{opacity:1;transform:translateY(0)}}
@keyframes scaleIn{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes slideLeft{from{opacity:0;transform:translateX(-50px)}to{opacity:1;transform:translateX(0)}}
@keyframes slideRight{from{opacity:0;transform:translateX(50px)}to{opacity:1;transform:translateX(0)}}
@keyframes popIn{from{opacity:0;transform:scale(.8) translateY(20px)}to{opacity:1;transform:scale(1) translateY(0)}}
@keyframes glow{0%,100%{box-shadow:0 0 20px rgba(240,180,41,.3)}50%{box-shadow:0 0 40px rgba(240,180,41,.6)}}

/* Hero entrance sequence */
.ha-logo{animation:scaleIn .7s cubic-bezier(.34,1.56,.64,1) .1s both}
.ha-tag{animation:fadeSlideUp .6s ease .4s both}
.ha-h1{animation:fadeSlideUp .7s ease .6s both}
.ha-slogan{animation:fadeSlideUp .7s ease .85s both}
.ha-p{animation:fadeIn .8s ease 1.05s both}
.ha-ctas{animation:fadeSlideUp .7s ease 1.2s both}
.ha-scroll{animation:fadeIn 1s ease 1.8s both}

/* Typing cursor */
.typing-cursor{display:inline-block;width:2px;height:1em;background:var(--gold);margin-left:2px;animation:blink-cursor .7s step-end infinite;vertical-align:text-bottom}
@keyframes blink-cursor{0%,100%{opacity:1}50%{opacity:0}}

/* ── SCROLL ANIMATIONS ── */
.anim{opacity:0;transform:translateY(45px);transition:opacity .75s cubic-bezier(.25,.46,.45,.94),transform .75s cubic-bezier(.25,.46,.45,.94)}
.anim.from-left{transform:translateX(-50px)}
.anim.from-right{transform:translateX(50px)}
.anim.from-scale{transform:scale(.85);opacity:0}
.anim.visible{opacity:1 !important;transform:none !important}
.anim-delay-1{transition-delay:.1s}
.anim-delay-2{transition-delay:.2s}
.anim-delay-3{transition-delay:.3s}
.anim-delay-4{transition-delay:.4s}
.anim-delay-5{transition-delay:.5s}

/* ── NAV SCROLL STATE ── */
.nav.scrolled{background:rgba(6,13,24,.98);border-bottom-color:rgba(240,180,41,.3);box-shadow:0 4px 30px rgba(0,0,0,.5)}

/* ── ENHANCED HOVERS ── */
.svc-card:hover{transform:translateY(-6px) scale(1.02);box-shadow:0 20px 60px rgba(0,0,0,.4),0 0 30px rgba(240,180,41,.1)}
.mat-item:hover{transform:translateY(-4px);box-shadow:0 12px 40px rgba(0,0,0,.3),0 0 20px rgba(240,180,41,.08)}
.temo:hover{transform:translateY(-4px);box-shadow:0 16px 50px rgba(0,0,0,.35)}
.contact-item:hover{transform:translateX(4px);box-shadow:4px 0 20px rgba(240,180,41,.1)}
.btn-primary:active{transform:scale(.97)}

/* ── COUNTER ── */
.counter-val{transition:none}

/* ── SECTION TITLE UNDERLINE ANIMATION ── */
.section-title-wrap{position:relative;display:inline-block}
.section-title-line{height:3px;background:linear-gradient(90deg,var(--red),var(--gold));border-radius:2px;margin-top:8px;width:0;transition:width 1s ease}
.anim.visible .section-title-line{width:100%}

/* ── HERO PARALLAX ── */
.hero-bg{will-change:transform}

/* ── LOGO PULSE ── */
.nav .logo img{transition:transform .3s ease}
.nav .logo:hover img{transform:rotate(5deg) scale(1.1);animation:glow .8s ease}

@media(prefers-reduced-motion:reduce){
  .anim,.ha-logo,.ha-tag,.ha-h1,.ha-slogan,.ha-p,.ha-ctas,.ha-scroll{animation:none;opacity:1;transform:none}
}

</style>
</head><body>
<div style="text-align:right;margin-bottom:12px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
  <a href="${waLink}" target="_blank" style="background:#25D366;color:#fff;border:none;padding:10px 16px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px">💬 WhatsApp</a>
  <a href="${mailLink}" style="background:#4f86f7;color:#fff;border:none;padding:10px 16px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px">✉ Email</a>
  <button onclick="window.print()" style="background:#f0b429;border:none;padding:10px 16px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer">🖨 Imprimer / PDF</button>
</div>
<div class="inv">
  <div class="inv-head">
    <img alt="Logo Phoenix Sono" src="data:image/png;base64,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" alt="Phoenix Sono">
    <div>
      <h1>PHOENIX SONO</h1>
      <p>Sonorisation événementielle · Akoupé, Côte d'Ivoire</p>
      <p>📞 07 49 35 21 01 · 07 88 20 74 08 · 07 08 24 02 99</p>
    </div>
    <div class="inv-num" style="margin-left:auto;text-align:right">
      <div class="nbig">FACTURE</div>
      <div style="color:#aaa;font-size:13px;margin-top:4px">N° ${num}</div>
      <div style="color:#aaa;font-size:12px">Date : ${date}</div>
    </div>
  </div>
  <div class="inv-body">
    <div class="inv-meta">
      <div class="inv-from">
        <h3>De</h3>
        <p>Phoenix Sono</p>
        <small>Akoupé, Côte d'Ivoire<br>Sonorisation événementielle</small>
      </div>
      <div class="inv-to">
        <h3>Facturé à</h3>
        <p>${c.nom || f.client || '—'}</p>
        <small>${c.contact ? '📞 '+c.contact : ''}<br>${phxEsc(c.adresse || '')}</small>
      </div>
    </div>
    <table>
      <tr><th>Description de la prestation</th><th>Formule</th><th>Montant</th></tr>
      <tr>
        <td>
          <strong>${phxEsc(f.description || 'Prestation de sonorisation')}</strong>
          ${loc && loc.debut ? '<br><span style="font-size:11px;color:#666">📅 Début : '+new Date(loc.debut+'T00:00:00').toLocaleDateString('fr-FR')+'</span>' : ''}
          ${loc && loc.fin && loc.fin!==loc.debut ? '<br><span style="font-size:11px;color:#666">📅 Fin : '+new Date(loc.fin+'T00:00:00').toLocaleDateString('fr-FR')+'</span>' : ''}
          ${c.adresse ? '<br><span style="font-size:11px;color:#666">📍 '+c.adresse+'</span>' : ''}
        </td>
        <td>${f.forfait || (loc&&loc.forfait) || '—'}</td>
        <td style="font-weight:600">${total.toLocaleString('fr-FR')} FCFA</td>
      </tr>
    </table>
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <div class="totals">
        <div class="tot-row"><span>Total dû</span><span>${total.toLocaleString('fr-FR')} FCFA</span></div>
        <div class="tot-row"><span>Acompte reçu</span><span>— ${acompte.toLocaleString('fr-FR')} FCFA</span></div>
        <div class="tot-row big"><span>SOLDE À PAYER</span><span>${solde.toLocaleString('fr-FR')} FCFA</span></div>
      </div>
    </div>
    <div class="lettres">
      <strong>Montant en lettres</strong>
      ${toFrench(solde)}
    </div>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:24px">
      <span style="font-size:13px;color:#555;font-weight:600">Statut :</span>
      <span class="statut ${f.statut==='Payé'?'paye':'attente'}">${f.statut || '—'}</span>
    </div>
    <div style="margin-top:32px;text-align:right">
      <div style="display:inline-block;min-width:220px;border-top:1px solid #ccc;padding-top:10px;font-size:12px;color:#444;text-align:center">
        <strong>Le Directeur Technique</strong><br>
        AMBEU Lionel<br><br><br>
      </div>
    </div>
  </div>
  <div class="inv-foot">
    Phoenix Sono · Akoupé, Côte d'Ivoire · Tél : 07 49 35 21 01 / 07 88 20 74 08 / 07 08 24 02 99<br>
    Facebook : Phoenix Sono · "Le son qui élève vos événements"
  </div>
</div>
</body></html>`;

  const clientPhone = c.contact ? c.contact.replace(/[^0-9]/g,'') : '';
  const waMsg = encodeURIComponent('Bonjour, veuillez trouver ci-joint votre facture Phoenix Sono N° '+num+' d\'un montant de '+solde.toLocaleString('fr-FR')+' FCFA. Merci de votre confiance.');
  const waLink = clientPhone ? 'https://wa.me/225'+clientPhone+'?text='+waMsg : 'https://wa.me/?text='+waMsg;
  const mailSubject = encodeURIComponent('Facture Phoenix Sono N° '+num);
  const mailBody = encodeURIComponent('Bonjour,\n\nVeuillez trouver ci-joint votre facture N° '+num+'.\nMontant à régler : '+solde.toLocaleString('fr-FR')+' FCFA\n\nMerci de votre confiance.\nPhoenix Sono\nTél : 07 49 35 21 01');
  const mailLink = 'mailto:?subject='+mailSubject+'&body='+mailBody;
  const win = window.open('', '_blank', 'width=800,height=900');
  win.document.write(html);
  win.document.close();
}


// ══════════════════════════════════════════════
// EXPORT EXCEL COMPLET
// ══════════════════════════════════════════════
async function exporterExcel(btn){
  if(!hasFullAccess()){ alert('Accès réservé au gestionnaire.'); return; }
  
  if(!phxLedger) return;
  btn.textContent = '⏳ Génération en cours…';
  btn.disabled = true;

  try {
    const wb = XLSX.utils.book_new();
    const now = new Date();
    const dateStr = now.toLocaleDateString('fr-FR');

    // ── FEUILLE RÉSUMÉ ──
    const fa = Object.values(_factures).filter(f=>!phxCancelled(f));
    const de = Object.values(_depenses);
    const ae = Object.values(_autresEntrees);
    const totalF = fa.reduce((s,f)=>s+(Number(f.total)||0),0);
    const totalEncaisse = (phxLedger ? phxSummary(phxLedger).received : 0);
    const totalSolde = (phxLedger ? phxSummary(phxLedger).due : 0);
    const totalDep = de.reduce((s,d)=>s+(Number(d.montant)||0),0);
    const totalAE = ae.reduce((s,a)=>s+(Number(a.montant)||0),0);
    const depLoc = de.reduce((s,d)=>s+getDepenseSplit(d).loc,0);
    const depAE = de.reduce((s,d)=>s+getDepenseSplit(d).ae,0);
    const summary=phxSummary(phxLedger);
    const resultat = summary.cash;

    const resumeData = [
      ['PHOENIX SONO — RAPPORT FINANCIER', ''],
      ['Exporté le', dateStr],
      ['', ''],
      ['INDICATEURS', 'MONTANT (FCFA)'],
      ['Total facturé', totalF],
      ['Versements clients enregistrés', totalEncaisse],
      ['Factures à vérifier',summary.pending],
      ['Prêts reçus',summary.borrowed],
      ['Remboursements',summary.repaid],
      ['Dette restante',summary.debt],
      ['Total autres entrées', totalAE],
      ['Solde à percevoir', totalSolde],
      ['Total dépenses', totalDep],
      ['  dont financées par Locations', depLoc],
      ['  dont financées par Autres entrées', depAE],
      ['Solde des mouvements saisis', resultat],
      ['', ''],
      ['Nombre de factures', fa.length],
      ['Nombre de clients', Object.keys(_clients).length],
      ['Nombre de locations', Object.keys(_locations).length],
      ['Nombre de dépenses', de.length],
      ['Nombre d\'autres entrées', ae.length],
    ];
    const wsResume = XLSX.utils.aoa_to_sheet(resumeData);
    wsResume['!cols'] = [{wch:30},{wch:20}];
    XLSX.utils.book_append_sheet(wb, wsResume, 'Résumé');

    // ── FEUILLE FACTURES ──
    const factHeaders = ['N° REF','DATE','CLIENT (ID)','CLIENT (NOM)','DESCRIPTION','FORFAIT','TOTAL DÛ','ACOMPTE REÇU','SOLDE À PAYER','SOLDE EN LETTRES','STATUT'];
    const factRows = Object.entries(_factures).filter(([,f])=>!phxCancelled(f))
      .sort((a,b)=>b[1].date>a[1].date?1:-1)
      .map(([k,f])=>{
        const invoice = phxInvoice(phxLedger,k);
        const solde = invoice.pending?'':invoice.balance;
        const cl = _clients[f.client] || {};
        return [phxReference(k,f), f.date||'', f.client||'', cl.nom||'', f.description||'', f.forfait||'',
          invoice.total, invoice.pending?'':invoice.paid, solde, invoice.pending?'':toFrench(solde), invoice.status];
      });
    const wsFactures = XLSX.utils.aoa_to_sheet([factHeaders, ...factRows]);
    wsFactures['!cols'] = [{wch:14},{wch:12},{wch:8},{wch:22},{wch:30},{wch:16},{wch:14},{wch:14},{wch:14},{wch:35},{wch:16}];
    XLSX.utils.book_append_sheet(wb, wsFactures, 'Factures');

    // ── FEUILLE LOCATIONS ──
    const locHeaders = ['N° LOCATION','CLIENT (ID)','CLIENT (NOM)','DATE DÉBUT','DATE FIN','FORFAIT','STATUT'];
    const locRows = Object.entries(_locations).filter(([,l])=>!phxCancelled(l))
      .sort((a,b)=>b[1].debut>a[1].debut?1:-1)
      .map(([k,l])=>{
        const cl = _clients[l.client] || {};
        return [l.id||k, l.client||'', cl.nom||'', l.debut||'', l.fin||'', l.forfait||'', l.statut||''];
      });
    const wsLocations = XLSX.utils.aoa_to_sheet([locHeaders, ...locRows]);
    wsLocations['!cols'] = [{wch:14},{wch:8},{wch:22},{wch:12},{wch:12},{wch:16},{wch:12}];
    XLSX.utils.book_append_sheet(wb, wsLocations, 'Locations');

    // ── FEUILLE CLIENTS ──
    const cliHeaders = ['ID CLIENT','NOM / ÉVÉNEMENT','CONTACT','ADRESSE'];
    const cliRows = Object.values(_clients)
      .sort((a,b)=>a.id>b.id?1:-1)
      .map(c=>[c.id||'', c.nom||'', c.contact||'', c.adresse||'']);
    const wsClients = XLSX.utils.aoa_to_sheet([cliHeaders, ...cliRows]);
    wsClients['!cols'] = [{wch:10},{wch:28},{wch:16},{wch:28}];
    XLSX.utils.book_append_sheet(wb, wsClients, 'Clients');

    // ── FEUILLE DÉPENSES ──
    const depHeaders = ['DATE','DESCRIPTION','MONTANT (FCFA)','MODE DE PAIEMENT','PART LOCATIONS (FCFA)','PART AUTRES ENTRÉES (FCFA)'];
    const depRows = Object.entries(_depenses)
      .sort((a,b)=>b[1].date>a[1].date?1:-1)
      .map(([k,d])=>{ const sp=getDepenseSplit(d); return [d.date||'', d.desc||d.description||'', Number(d.montant)||0, d.mode||'', sp.loc, sp.ae]; });
    const wsDep = XLSX.utils.aoa_to_sheet([depHeaders, ...depRows]);
    wsDep['!cols'] = [{wch:12},{wch:32},{wch:16},{wch:16},{wch:18},{wch:20}];
    XLSX.utils.book_append_sheet(wb, wsDep, 'Dépenses');

    // ── FEUILLE AUTRES ENTRÉES ──
    const aeHeaders = ['DATE','CATÉGORIE','DESCRIPTION','MONTANT (FCFA)','MODE DE PAIEMENT'];
    const aeRows = Object.entries(_autresEntrees)
      .sort((a,b)=>b[1].date>a[1].date?1:-1)
      .map(([k,a])=>[a.date||'', a.cat||'', a.desc||'', Number(a.montant)||0, a.mode||'']);
    const wsAE = XLSX.utils.aoa_to_sheet([aeHeaders, ...aeRows]);
    wsAE['!cols'] = [{wch:12},{wch:20},{wch:32},{wch:16},{wch:16}];
    XLSX.utils.book_append_sheet(wb, wsAE, 'Autres entrées');

    // ── TÉLÉCHARGEMENT ──
    const ledgerTabs = [
      ['Versements', [['Date','Facture','Montant (FCFA)','Moyen'],...[...summary.payments,...summary.historicalPayments].map(row=>[
        row.date||'',_factures[row.facture]?phxReference(row.facture,_factures[row.facture]):row.facture||'',row.montant,row.mode||''])]],
      ['Prêts', [['ID','Date','Prêteur','Objet','Reçu (FCFA)','Remboursé (FCFA)','Reste dû (FCFA)'],
        ...Object.entries(phxLedger.Prets).sort(phxOrder).map(([id,row])=>{
          const paid=phxSum(phxMovements(phxLedger,id,row,true));
          return [id,row.date||'',row.preteur||'',row.objet||'',row.montant,paid,Math.max(0,Number(row.montant)-paid)];
        })]],
      ['Remboursements', [['Date','ID du prêt','Montant (FCFA)','Moyen'],...summary.refunds.map(row=>[
        row.date||'',row.pret||'',row.montant,row.mode||''])]]
    ];
    for(const [name,rows] of ledgerTabs){
      const sheet=XLSX.utils.aoa_to_sheet(rows);
      sheet['!cols']=rows[0].map(()=>({wch:24}));
      XLSX.utils.book_append_sheet(wb,sheet,name);
    }
    const fileName = `PhoenixSono_Export_${now.toISOString().slice(0,10)}.xlsx`;
    XLSX.writeFile(wb, fileName);

    btn.textContent = '✅ Export réussi !';
    setTimeout(()=>{ btn.textContent = '📥 Exporter toutes les données vers Excel'; btn.disabled=false; }, 3000);

  } catch(err) {
    console.error('Export error:', err);
    btn.textContent = '⚠ Erreur — réessayez';
    btn.disabled = false;
  }
}


// ══════════════════════════════════════════════
// ANIMATIONS DYNAMIQUES
// ══════════════════════════════════════════════

// ── 1. NAV SCROLL ──
window.addEventListener('scroll', function(){
  const nav = document.querySelector('.nav');
  if(!nav) return;
  if(window.scrollY > 80) nav.classList.add('scrolled');
  else nav.classList.remove('scrolled');
}, {passive:true});

// ── 2. PARALLAX HERO ──
(function(){
  const heroBg = document.querySelector('.hero-bg');
  if(!heroBg) return;
  window.addEventListener('scroll', function(){
    const s = window.scrollY;
    if(s < window.innerHeight * 1.2){
      heroBg.style.transform = 'translateY(' + (s * 0.25) + 'px)';
    }
  }, {passive:true});
})();

// ── 3. SCROLL REVEAL (Intersection Observer) ──
(function(){
  const items = document.querySelectorAll('.anim');
  if(!items.length) return;
  const obs = new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if(entry.isIntersecting){
        entry.target.classList.add('visible');
        obs.unobserve(entry.target);
        // Trigger counter if applicable
        const counter = entry.target.querySelector('.counter-val');
        if(counter) animateCounter(counter);
      }
    });
  }, {threshold:0.15, rootMargin:'0px 0px -40px 0px'});
  items.forEach(function(el){ obs.observe(el); });
})();

// ── 4. ANIMATED COUNTERS ──
function animateCounter(el){
  const target = parseInt(el.dataset.target || el.textContent.replace(/\D/g,'')) || 0;
  const suffix = el.dataset.suffix || '';
  const duration = 1600;
  const start = performance.now();
  function step(now){
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const current = Math.floor(eased * target);
    el.textContent = current.toLocaleString('fr-FR') + suffix;
    if(progress < 1) requestAnimationFrame(step);
    else el.textContent = target.toLocaleString('fr-FR') + suffix;
  }
  requestAnimationFrame(step);
}

// Animate KPI counters after render
function animateKpis(){
  setTimeout(function(){
    document.querySelectorAll('.kpi-val').forEach(function(el){
      const text = el.textContent;
      const num = parseInt(text.replace(/[^0-9]/g,''));
      if(!isNaN(num) && num > 0){
        el.dataset.target = num;
        animateCounter(el);
      }
    });
  }, 200);
}

// ── 5. TYPING EFFECT ON HERO ──
(function(){
  const target = document.getElementById('typing-target');
  if(!target) return;
  const fullText = target.textContent;
  target.textContent = '';
  const cursor = document.createElement('span');
  cursor.className = 'typing-cursor';
  target.parentNode.insertBefore(cursor, target.nextSibling);
  let i = 0;
  function type(){
    if(i <= fullText.length){
      target.textContent = fullText.slice(0, i);
      i++;
      setTimeout(type, i < fullText.length ? 55 : 120);
    } else {
      // Remove cursor after typing complete
      setTimeout(function(){ cursor.style.display='none'; }, 2000);
    }
  }
  // Start typing when hero animation reaches slogan (delay matches ha-slogan)
  setTimeout(type, 950);
})();

// ── 6. ENHANCED BUTTON RIPPLE EFFECT ──
document.addEventListener('click', function(e){
  const btn = e.target.closest('.btn');
  if(!btn) return;
  const ripple = document.createElement('span');
  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  ripple.style.cssText = [
    'position:absolute','border-radius:50%','background:rgba(255,255,255,.25)',
    'width:'+size+'px','height:'+size+'px',
    'left:'+(e.clientX-rect.left-size/2)+'px',
    'top:'+(e.clientY-rect.top-size/2)+'px',
    'transform:scale(0)','transition:transform .5s ease,opacity .5s ease',
    'pointer-events:none'
  ].join(';');
  btn.style.position='relative';
  btn.style.overflow='hidden';
  btn.appendChild(ripple);
  requestAnimationFrame(function(){
    ripple.style.transform='scale(2.5)';
    ripple.style.opacity='0';
  });
  setTimeout(function(){ ripple.remove(); }, 600);
});

// ── 7. SMOOTH SCROLL FOR ALL ANCHOR LINKS ──
document.querySelectorAll('a[href^="#"]').forEach(function(link){
  link.addEventListener('click', function(e){
    const id = this.getAttribute('href').slice(1);
    const el = document.getElementById(id);
    if(el){ e.preventDefault(); el.scrollIntoView({behavior:'smooth',block:'start'}); }
  });
});

// ── 8. STAGGER PUBLIC SECTIONS ONLY (not dashboard) ──
(function(){
  function setupPublicAnims(){
    const grids = ['.services', '.materiel-grid', '.temos'];
    grids.forEach(function(sel){
      const grid = document.querySelector(sel);
      if(!grid) return;
      Array.from(grid.children).forEach(function(child, i){
        if(!child.classList.contains('anim')){
          child.classList.add('anim');
          child.style.transitionDelay = (i * 0.1) + 's';
          obs2.observe(child);
        }
      });
    });
  }
  const obs2 = new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(e.isIntersecting){ e.target.classList.add('visible'); obs2.unobserve(e.target); }
    });
  }, {threshold:0.1, rootMargin:'0px 0px -30px 0px'});
  setupPublicAnims();
})();

