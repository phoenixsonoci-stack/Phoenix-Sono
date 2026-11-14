/* Phoenix Sono — compléments opérationnels ; données conservées dans des collections dédiées. */
'use strict';
const PHO_PACKS=['Standard','Puissance','Premium','Nuit complète'];
async function phoRead(path){return (await dbGet(path))||{};}
const phoN=n=>Number(n)||0;
const phoMoney=n=>fmt(n);
const phoSafe=s=>phxEsc(s);
const phoDate=x=>phxDate(x);
const phoActive=l=>l&&l.statut!=='Annulée'&&l.statut!=='Annulé'&&l.statut!=='Terminée'&&!l.retourConfirme;
function phoDemand(date,id,except){let n=0;Object.entries(_locations||{}).forEach(([key,l])=>{if(key===except||!phoActive(l))return;if(!l.debut)return;const end=l.fin||l.debut;if(date>=l.debut&&date<=end)n+=phoN((l.equipement||{})[id]);});return n;}
function phoAvailable(date,id,except){const e=_equipements[id];return Math.max(0,phoN(e?.qteTotal)-phoDemand(date,id,except));}
async function phoDraw(){if(!hasFullAccess())return;const [costs,packs,assets]=await Promise.all(['coutsPrestations','forfaitsGestion','immobilisationsGestion'].map(phoRead));const loc=Object.entries(_locations||{});const inv=Object.entries(_equipements||{});
 const rows=loc.map(([id,l])=>{const invoices=Object.values(_factures||{}).filter(f=>f.location===id||f.id===id);const billed=invoices.reduce((s,f)=>s+phoN(f.total),0);const direct=Object.values(costs).filter(c=>c.location===id).reduce((s,c)=>s+phoN(c.montant),0);return {id,l,billed,direct,margin:billed-direct};});
 const costnode=document.getElementById('pho-costs');if(costnode)costnode.innerHTML='<div class="tbl-wrap"><table><tr><th>Location</th><th>Client</th><th>Facturé</th><th>Coûts directs</th><th>Marge indicative</th><th></th></tr>'+rows.map(r=>`<tr><td>${phoSafe(r.id)}</td><td>${phoSafe((_clients[r.l.client]||{}).nom||r.l.client)}</td><td>${phoMoney(r.billed)}</td><td>${phoMoney(r.direct)}</td><td>${phoMoney(r.margin)}</td><td><button class="btn btn-ghost btn-sm" onclick='phoAddCost(${JSON.stringify(r.id)})'>+ Coût</button></td></tr>`).join('')+'</table></div><p style="font-size:12px">Marge = factures associées moins coûts directs saisis ici. Ne constitue pas un résultat comptable (charges indirectes, investissements et amortissements exclus). Les dépenses du module général ne sont pas automatiquement reprises ici : évitez leur double saisie.</p>';
 const packnode=document.getElementById('pho-packs');if(packnode)packnode.innerHTML='<div class="tbl-wrap"><table><tr><th>Forfait</th><th>Prix indicatif</th><th>Équipements conseillés</th><th></th></tr>'+PHO_PACKS.map(name=>{const p=packs[name]||{};return `<tr><td>${phoSafe(name)}</td><td>${p.prix===undefined?'Non défini':phoMoney(p.prix)}</td><td>${phoSafe(p.details||'À renseigner')}</td><td><button class="btn btn-ghost btn-sm" onclick='phoEditPack(${JSON.stringify(name)})'>Configurer</button></td></tr>`}).join('')+'</table></div><p style="font-size:12px">Ces forfaits sont des modèles indicatifs de gestion : ils ne modifient pas automatiquement le prix d’une facture ni la composition de l’inventaire.</p>';
 const assetnode=document.getElementById('pho-assets');if(assetnode)assetnode.innerHTML='<div class="tbl-wrap"><table><tr><th>Équipement</th><th>Quantité</th><th>Coût d’acquisition unitaire</th><th>Mis en service</th><th></th></tr>'+inv.map(([id,e])=>{const a=assets[id]||{};return `<tr><td>${phoSafe(e.nom||id)}</td><td>${phoN(e.qteTotal)}</td><td>${a.cout===undefined?'—':phoMoney(a.cout)}</td><td>${phoSafe(a.date||'—')}</td><td><button class="btn btn-ghost btn-sm" onclick='phoEditAsset(${JSON.stringify(id)})'>Compléter</button></td></tr>`}).join('')+'</table></div><p style="font-size:12px">Informations patrimoniales indicatives, sans calcul d’amortissement comptable automatique.</p>';
 phoShowAvailability();
}
async function phoAddCost(id){if(!hasFullAccess())return;const label=prompt('Nature du coût direct (transport, personnel, carburant…)');if(label===null)return;if(!label.trim())return alert('Nature obligatoire');const value=prompt('Montant du coût direct en FCFA');if(value===null)return;try{const montant=phxAmount(value);if(!montant)throw Error('Montant positif requis');const date=phoDate(prompt('Date AAAA-MM-JJ',phxToday()));const key=phxUID('COUT');await phxMulti({['coutsPrestations/'+key]:{id:key,location:id,description:label.trim(),montant,date,createdAt:Date.now()}});await phoDraw();showToast('Coût direct ajouté','green')}catch(e){alert(e.message)}}
async function phoEditPack(name){if(!hasFullAccess())return;const all=await phoRead('forfaitsGestion');const old=all[name]||{};const p=prompt('Prix indicatif en FCFA ('+name+')',old.prix??'');if(p===null)return;try{const prix=phxAmount(p);const details=prompt('Composition / matériel du forfait (description)',old.details||'');if(details===null)return;const equipements=prompt('Quantités par identifiant d’équipement en JSON (ex. {"EQ-1":2}). Laisser {} si aucun.',typeof old.equipements==='string'?old.equipements:JSON.stringify(old.equipements||{}));if(equipements===null)return;const parsed=JSON.parse(equipements);if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')throw Error('Format équipements invalide');for(const n of Object.values(parsed))if(!Number.isSafeInteger(Number(n))||Number(n)<0)throw Error('Quantité invalide');await phxMulti({['forfaitsGestion/'+name]:{id:name,prix,details:details.trim(),equipements,updatedAt:Date.now()}});await phoDraw();showToast('Forfait enregistré','green')}catch(e){alert(e.message)}}
async function phoEditAsset(id){if(!hasFullAccess())return;const d=await phoRead('immobilisationsGestion'),old=d[id]||{};const v=prompt('Coût d’acquisition unitaire en FCFA',old.cout??'');if(v===null)return;try{const cout=phxAmount(v);const date=phoDate(prompt('Date de mise en service AAAA-MM-JJ',old.date||phxToday()));await phxMulti({['immobilisationsGestion/'+id]:{cout,date,updatedAt:Date.now()}});await phoDraw();showToast('Fiche d’équipement mise à jour','green')}catch(e){alert(e.message)}}
function phoShowAvailability(){const el=document.getElementById('pho-av-result');if(!el)return;const date=document.getElementById('pho-av-date')?.value;if(!date){el.textContent='Choisissez une date.';return;}const rows=Object.entries(_equipements||{}).map(([id,e])=>{const reserved=phoDemand(date,id);return `<tr><td>${phoSafe(e.nom||id)}</td><td>${phoN(e.qteTotal)}</td><td>${reserved}</td><td>${Math.max(0,phoN(e.qteTotal)-reserved)}</td><td>${reserved>phoN(e.qteTotal)?'⚠ Surréservation':''}</td></tr>`});el.innerHTML='<div class="tbl-wrap"><table><tr><th>Matériel</th><th>Stock</th><th>Réservé à cette date</th><th>Disponible</th><th>Observation</th></tr>'+rows.join('')+'</table></div>'}
function phoInit(){const tabs=document.getElementById('dashTabs');if(!tabs||document.getElementById('p-pho-operations'))return;const tab=document.createElement('div');tab.className='dash-tab';tab.dataset.tab='pho-operations';tab.textContent='📊 Opérations & rentabilité';tabs.appendChild(tab);const panel=document.createElement('div');panel.className='dash-panel';panel.id='p-pho-operations';panel.innerHTML='<div class="panel-title">📊 Gestion des prestations et des équipements</div><p class="panel-sub">Compléments de gestion : marges indicatives, catalogue de forfaits, disponibilités par date, données d’investissement.</p><h3>Rentabilité indicative par location</h3><div id="pho-costs"></div><h3>Modèles de forfaits</h3><div id="pho-packs"></div><h3>Disponibilités du matériel à la date</h3><input id="pho-av-date" type="date" onchange="phoShowAvailability()"><div id="pho-av-result"></div><h3>Suivi patrimonial des équipements</h3><div id="pho-assets"></div>';document.getElementById('p-apercu').parentNode.appendChild(panel);document.getElementById('pho-av-date').value=phxToday();tab.addEventListener('click',()=>{if(hasFullAccess())phoDraw()});const old=window.renderDash;window.renderDash=async function(){await old();if(hasFullAccess())await phoDraw();};const prev=window.applyRoleTabVisibility;window.applyRoleTabVisibility=function(){prev();if(!hasFullAccess())tab.style.display='none';};}
phoInit();

/* Contrôle bloquant des disponibilités et synchronisation du catalogue. */
function phoDateRange(start,end){const a=phoDate(start),b=phoDate(end||start);if(b<a)throw Error('Date de fin antérieure au début');return [a,b]}
function phoOverlap(a,b,c,d){return a<=d&&c<=b}
function phoCheckReservation(candidate,except=''){
 const [start,end]=phoDateRange(candidate.debut,candidate.fin);
 const requested=candidate.equipement||{};
 for(const [eq,quantityRaw] of Object.entries(requested)){
  const quantity=Number(quantityRaw)||0;if(quantity<=0)continue;
  const stock=Number(_equipements[eq]?.qteTotal)||0;
  const marks=new Set([start,end]);
  for(const [key,l] of Object.entries(_locations||{})){
   if(key===except||!phoActive(l)||!l.debut||!(Number(l.equipement?.[eq])>0))continue;
   const [s,e]=phoDateRange(l.debut,l.fin);if(phoOverlap(start,end,s,e)){marks.add(s>start?s:start);marks.add(e<end?e:end)}
  }
  for(const date of marks){let busy=0;for(const [key,l] of Object.entries(_locations||{})){
   if(key!==except&&phoActive(l)&&l.debut&&date>=l.debut&&date<=(l.fin||l.debut))busy+=Number(l.equipement?.[eq])||0;
  }
  if(busy+quantity>stock)throw Error(`Réservation bloquée : ${_equipements[eq]?.nom||eq}, ${quantity} demandés et ${busy} déjà réservés le ${date}, stock ${stock}.`);
  }
 }
 return true;
}
const phoOriginalAddLocation=window.addLocation;
window.addLocation=async function(){
 try{
  const equipement=collectEquipSelection();
  const candidate={debut:document.getElementById('lDeb').value,fin:document.getElementById('lFin').value||document.getElementById('lDeb').value,equipement};
  phoCheckReservation(candidate);
  return await phoOriginalAddLocation();
 }catch(e){alert(e.message);return false}
};
async function phoApplyPackToForm(prefix){
 const select=document.getElementById(prefix+'F');if(!select)return;
 const p=(await phoRead('forfaitsGestion'))[select.value];if(!p)return;
 if(prefix==='f'&&p.prix!==undefined){const price=document.getElementById('fT');if(price&&(!price.value||confirm('Appliquer le tarif du forfait ('+fmt(p.prix)+') ?')))price.value=p.prix;}
 if(prefix==='l'&&p.equipements){let selected={};try{selected=typeof p.equipements==='string'?JSON.parse(p.equipements):p.equipements}catch(e){return alert('Configuration des quantités du forfait invalide')}
  for(const [id,qty] of Object.entries(selected)){const input=document.querySelector(`[data-eq-id="${CSS.escape(id)}"]`);if(input)input.value=qty;}
 }
}
function phoSetupPackForms(){for(const prefix of ['f','l']){const e=document.getElementById(prefix+'F');if(e&&!e.dataset.phoConnected){e.dataset.phoConnected='true';e.addEventListener('change',()=>phoApplyPackToForm(prefix));}}}
const phoOldRender=window.renderDash;
window.renderDash=async function(...args){const x=await phoOldRender.apply(this,args);phoSetupPackForms();return x;};

/* Rapprochement contrôlé : un journal historique de référence par facture.
   Ne crée pas d'encaissement supplémentaire fictif dans le total. */
async function phoReconcileLegacy(factureId){
 if(!hasFullAccess())return;try{
  const d=await phxRead(),f=d.Factures[factureId];if(!f)throw Error('Facture absente');
  if(Object.values(d.Paiements).some(p=>p.facture===factureId))throw Error('Paiements déjà rapprochés ou enregistrés');
  const expected=f.statut==='Payé'?Number(f.total)||0:Number(f.acompte)||0;
  if(expected<=0)throw Error('Aucun acompte historique à rapprocher');
  const value=prompt('Montant historique à justifier (max '+fmt(expected)+'). Annuler si le montant n’est pas vérifié.',expected);
  if(value===null)return;const amount=phxAmount(value);if(amount!==expected)throw Error('Le rapprochement doit correspondre au montant historique ; corrigez d’abord la facture par procédure comptable');
  const date=phxDate(prompt('Date réelle du versement (AAAA-MM-JJ)',f.date||phxToday()));
  const mode=prompt('Moyen de paiement historique (ou « Inconnu »)','Inconnu');if(mode===null)return;
  if(!confirm('Confirmer que ce versement de '+fmt(amount)+' a réellement eu lieu ? Cette validation remplace l’estimation historique par une écriture documentée.'))return;
  const key=phxUID('ENC');await phxMulti({['paiements/'+key]:{id:key,facture:factureId,date,montant:amount,mode,origine:'rapprochement_historique',createdAt:Date.now()}});
  await renderDash();showToast('Encaissement historique rapproché','green');
 }catch(e){alert(e.message)}
}
const phoOldPhxRender=window.phxRender;
window.phxRender=function(d){phoOldPhxRender(d);const el=document.getElementById('phx-payments');if(!el)return;
  for(const btn of el.querySelectorAll('button')){
    const value=btn.getAttribute('onclick')||'';const m=/phxPaymentPrompt\('([^']+)'\)/.exec(value);if(!m)continue;
    const id=m[1],f=d.Factures[id];if(!f)continue;
    if(!Object.values(d.Paiements).some(p=>p.facture===id)&&(Number(f.acompte)>0||f.statut==='Payé')){
     btn.textContent='Rapprocher ancien paiement';btn.setAttribute('onclick',`phoReconcileLegacy(${JSON.stringify(id)})`);
    }
  }
};
