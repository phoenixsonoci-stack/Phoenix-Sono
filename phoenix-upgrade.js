/* Gestion privée de Phoenix Sono. */
'use strict';

const phxEsc = escapeHTML;
const phxToday = () => new Date().toISOString().slice(0, 10);
const phxUID = prefix => prefix + '-' + (configured ? db.ref('phoenixIDs').push().key : crypto.randomUUID());
const phxSum = (rows, field = 'montant') => rows.reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
const phxCancelled = row => Boolean(row.archiveLe) || /^Annulé/.test(row.statut || '');
const phxOrder = (a, b) => String(b[1].date || '').localeCompare(String(a[1].date || '')) || b[0].localeCompare(a[0]);
const phxGet = id => document.getElementById(id);
const phxValue = id => phxGet(id).value.trim();

function phxAmount(value) {
  const n = Number(String(value ?? '').replace(/[\s\u202f]/g, ''));
  if (!Number.isSafeInteger(n) || n < 0) throw Error('Saisissez un montant entier positif ou nul en FCFA.');
  return n;
}

function phxDate(value) {
  const date = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw Error('Date invalide. Utilisez AAAA-MM-JJ.');
  return date;
}

async function phxMulti(updates) {
  if (configured) return db.ref().update(updates);
  const groups = new Map();
  for (const [path, value] of Object.entries(updates)) {
    const [group,key,...rest] = path.split('/');
    if (!groups.has(group)) groups.set(group,(await dbGet(group))||{});
    const data=groups.get(group);
    if(rest.length) data[key]={...data[key],[rest[0]]:value};
    else data[key]=value;
  }
  for (const [group, values] of groups) await dbSet(group, values);
}

async function phxTransaction(path, update) {
  if (configured) {
    // Prime the local cache so a transaction on an older record can inspect it.
    await db.ref(path).once('value');
    const result = await db.ref(path).transaction(update, undefined, false);
    if (!result.committed) throw Error('Cette opération ne correspond plus aux données. Actualisez puis vérifiez le dossier.');
    return result.snapshot.val();
  }
  const [group, key] = path.split('/');
  const values = (await dbGet(group)) || {};
  const value = update(values[key] ?? null);
  if (value === undefined) throw Error('Cette opération ne correspond plus aux données.');
  values[key] = value;
  await dbSet(group, values);
  return value;
}

let phxLedger = null;
const phxCollections = {
  Clients:'clients', Locations:'locations', Factures:'factures', Paiements:'paiements',
  Depenses:'depenses', AutresEntrees:'autresEntrees', Prets:'prets', Remboursements:'remboursements'
};

async function phxRead() {
  const entries = await Promise.all(Object.entries(phxCollections).map(async ([name, path]) => [name, (await dbGet(path)) || {}]));
  return Object.fromEntries(entries);
}

function phxMovements(d, id, record, loan = false) {
  const group = loan ? d.Remboursements : d.Paiements;
  const link = loan ? 'pret' : 'facture';
  return [...Object.values(group).filter(row => row[link] === id), ...Object.values(record.mouvements || {})];
}

function phxInvoice(d, id, record = d.Factures[id]) {
  const total = Number(record.total) || 0;
  const movements = phxMovements(d, id, record);
  const cancelled = phxCancelled(record);
  const pending = !cancelled && !movements.length && !record.historiqueVerifie && record.historiqueInconnu === true;
  let historicalPaid = Math.max(0, Number(record.encaissementAnterieur) || 0);
  if(record.encaissementAnterieur == null && !movements.length && !record.historiqueVerifie && !record.historiqueInconnu){
    const originalStatus = phxName(record.statutAvantArchivage || record.statut);
    const storedAdvance = record.acompte == null || record.acompte === '' ? null : Number(record.acompte);
    const storedBalance = record.solde == null || record.solde === '' ? total : Number(record.solde);
    const entered = Number.isFinite(storedAdvance) ? storedAdvance : total - storedBalance;
    // A legacy "Payé" marks the full invoice as settled. Its advance can be an earlier instalment.
    historicalPaid = ['paye','payee','regle','reglee'].includes(originalStatus) ? total :
      Math.min(total,Math.max(0,entered || 0));
  }
  const paid = historicalPaid + phxSum(movements);
  const balance = cancelled || pending ? 0 : Math.max(0, total - paid);
  const status = cancelled ? 'Archivée' : pending ? 'À vérifier' : !total ? 'Brouillon' :
    !balance ? 'Payé' : paid ? 'Acompte Payé' : 'Impayé';
  return {total, movements, historicalPaid, paid, cancelled, pending, balance, status};
}

function phxSummary(d) {
  const invoices = Object.entries(d.Factures).map(([id]) => ({id,...phxInvoice(d,id)}));
  // The flat journal may contain movements whose related invoice is missing.
  // They still represent recorded cash and are surfaced for reconciliation.
  const orphanPayments = Object.values(d.Paiements).filter(row => !Object.hasOwn(d.Factures, row.facture));
  const payments = [...invoices.flatMap(invoice => invoice.movements), ...orphanPayments];
  const loans = Object.entries(d.Prets);
  const orphanRefunds = Object.values(d.Remboursements).filter(row => !Object.hasOwn(d.Prets, row.pret));
  const refunds = [...loans.flatMap(([id, record]) => phxMovements(d,id,record,true)), ...orphanRefunds];
  const borrowed = phxSum(loans.map(([, row]) => row));
  const repaid = phxSum(refunds);
  const historicalPayments = invoices.filter(row=>row.historicalPaid>0).map(row=>({
    facture:row.id,montant:row.historicalPaid,mode:'Historique repris de la facture'
  }));
  const historicalReceived = phxSum(historicalPayments);
  const received = phxSum(payments) + historicalReceived;
  const other = phxSum(Object.values(d.AutresEntrees));
  const expenses = phxSum(Object.values(d.Depenses).filter(row=>!phxCancelled(row)));
  return {
    payments, historicalPayments, historicalReceived, refunds, borrowed, repaid, received, other, expenses,
    billed: invoices.reduce((sum, inv) => sum + (inv.cancelled ? 0 : inv.total), 0),
    due: invoices.reduce((sum, inv) => sum + inv.balance, 0),
    pending: invoices.filter(inv => inv.pending).length,
    anomalies: orphanPayments.length + orphanRefunds.length + invoices.filter(inv => inv.paid > inv.total).length,
    debt: loans.reduce((sum, [id, loan]) => sum + Math.max(0, Number(loan.montant) - phxSum(phxMovements(d,id,loan,true))), 0),
    cash: received + other + borrowed - expenses - repaid
  };
}

function phxReference(id, f) {
  if (f.numero) return f.numero;
  return /^(L|DEV)-\d+$/.test(id) ? 'PHX-' + (f.date || '').replace(/-/g,'') + id.split('-')[1] : id;
}

async function phxReserveSequence(path,count,existing,prefix,digits) {
  const pattern=new RegExp('^'+prefix+'-(\\d+)$');
  const highest=Object.entries(existing||{}).reduce((max,[id,row])=>{
    for(const value of [id,row.id,row.numero,row.code]){
      const match=pattern.exec(value||'');
      const number=Number(match?.[1]);
      if(Number.isSafeInteger(number)) max=Math.max(max,number);
    }
    return max;
  },0);
  const end=await phxTransaction('meta/'+path,current=>Math.max(Number(current)||0,highest)+count);
  return Array.from({length:count},(_,i)=>prefix+'-'+String(end-count+i+1).padStart(digits,'0'));
}

async function phxReserveNumbers(count,existing) {
  return phxReserveSequence('dernierNumeroFacture',count,existing||(await dbGet('factures')),'FAC',5);
}

async function phxReserveClientCodes(count,existing) {
  return phxReserveSequence('dernierNumeroClient',count,existing,'C',3);
}

const phxName = value => String(value || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLocaleLowerCase('fr').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const phxPhone = value => String(value || '').replace(/\D/g,'').replace(/^225(?=\d{10}$)/,'');
const phxModes = ['Espèces', 'Mobile Money', 'Virement', 'Autre / inconnu'];

function phxClientMatch(clients, name, phone) {
  if (Object.hasOwn(clients, name)) return name;
  const sameName = Object.entries(clients).filter(([, row]) => phxName(row.nom) === phxName(name));
  if (phone) {
    const matches = sameName.filter(([, row]) => phxPhone(row.contact) === phone);
    if (matches.length === 1) return matches[0][0];
    if (sameName.length === 1 && !phxPhone(sameName[0][1].contact)) return sameName[0][0];
    if (sameName.length) throw Error('Client homonyme ou téléphone différent. Indiquez son identifiant depuis l’onglet Clients.');
    if (Object.values(clients).some(row => phxPhone(row.contact) === phone))
      throw Error('Ce téléphone figure sur une fiche existante. Vérifiez le nom ou utilisez l’identifiant client.');
  }
  if (sameName.length > 1) throw Error('Plusieurs fiches portent ce nom. Indiquez l’identifiant client.');
  return sameName[0]?.[0];
}

function phxInvoiceRecord(id, data, payment) {
  const paid = payment?.montant || 0;
  return { ...data, id, historiqueVerifie:true, acompte:paid, solde:data.total-paid,
    statut:paid === data.total ? 'Payé' : paid ? 'Acompte Payé' : 'Impayé',
    ...(payment ? {mouvements:{[payment.id]:payment}} : {}) };
}

async function phxAction(button, work) {
  if (!hasFullAccess() || (button && button.disabled)) return;
  if (button) button.disabled = true;
  try { await work(); }
  catch (error) { alert(error.message); }
  finally { if (button) button.disabled = false; }
}

function phxPaymentFields(prefix) {
  return `<div class="fg"><label for="${prefix}A">Montant reçu (FCFA)</label><input id="${prefix}A" type="number" min="0" step="1" value="0"></div>
    <div class="fg"><label for="${prefix}PayDate">Date du versement</label><input id="${prefix}PayDate" type="date"></div>
    <div class="fg"><label for="${prefix}Mode">Moyen de paiement</label><select id="${prefix}Mode">${phxModes.map(mode=>`<option>${mode}</option>`).join('')}</select></div>`;
}

function phxFirstPayment(prefix, total, facture) {
  const montant = phxAmount(phxValue(prefix+'A'));
  if (montant > total) throw Error('Le montant reçu dépasse le montant convenu.');
  if (!montant) return null;
  const date = phxDate(phxValue(prefix+'PayDate'));
  if (date > phxToday()) throw Error('Le versement doit avoir déjà eu lieu.');
  return {id:phxUID('ENC'), facture, date, montant, mode:phxValue(prefix+'Mode')};
}

async function phxPaymentPrompt(id) {
  return phxRecordMovement(id, false);
}

async function phxRepayPrompt(id) {
  return phxRecordMovement(id, true);
}

async function phxRecordMovement(id, loan) {
  return phxAction(null, async () => {
    const data = await phxRead();
    const record = (loan ? data.Prets : data.Factures)[id];
    if (!record) throw Error('Dossier introuvable.');
    const inv = loan ? null : phxInvoice(data,id);
    if (inv?.cancelled) throw Error('Cette facture est annulée.');
    const reconcile = inv?.pending;
    const limit = loan ? Number(record.montant) - phxSum(phxMovements(data,id,record,true)) : reconcile ? inv.total : inv.balance;
    if (limit <= 0) throw Error('Aucun montant à verser.');
    const raw = prompt(reconcile ? 'Montant historique réellement reçu. Saisissez 0 si vous avez vérifié qu’aucun règlement n’a eu lieu.' : `Montant du ${loan?'remboursement':'paiement'} (reste ${fmt(limit)})`, reconcile ? '' : String(limit));
    if (raw === null) return;
    if (!raw.trim()) throw Error('Saisissez le montant vérifié.');
    const montant = phxAmount(raw);
    if (montant > limit || (!reconcile && !montant)) throw Error('Montant hors limite.');
    const dateInput = montant ? prompt('Date réelle du versement (AAAA-MM-JJ)', reconcile ? '' : phxToday()) : '';
    if (dateInput === null) return;
    const date = montant ? phxDate(dateInput) : '';
    if (date > phxToday() || (loan && date < record.date)) throw Error('Date de versement incohérente.');
    const modeInput = montant ? prompt('Moyen de paiement', 'Espèces') : '';
    if (modeInput === null) return;
    if (reconcile && !confirm(`Confirmer le montant historique vérifié de ${fmt(montant)} ?`)) return;
    const movementId = phxUID(loan?'REM':'ENC');
    const movement = {id:movementId, [loan?'pret':'facture']:id, montant, date, mode:modeInput.trim() || 'Inconnu'};
    await phxTransaction((loan?'prets/':'factures/') + id, current => {
      if (!current || phxCancelled(current)) return undefined;
      const state = loan ? null : phxInvoice(data,id,current);
      const remaining = loan ? Number(current.montant) - phxSum(phxMovements(data,id,current,true)) :
        reconcile && state.pending ? state.total : state.balance;
      if ((!loan && Boolean(reconcile) !== state.pending) || montant > remaining) return undefined;
      const update = montant ? {mouvements:{...current.mouvements, [movementId]:movement}} : {};
      if (loan) return {...current,...update};
      const paid = state.paid + montant;
      return {...current,...update,historiqueVerifie:true,encaissementAnterieur:state.historicalPaid,acompte:paid,solde:state.total-paid,
        statut:paid === state.total ? 'Payé' : paid ? 'Acompte Payé' : 'Impayé'};
    });
    await renderDash();
    showToast(loan ? 'Remboursement enregistré' : reconcile ? 'Historique vérifié' : 'Paiement enregistré','green');
  });
}

async function phxNewLoan(button) {
  return phxAction(button, async () => {
    const preteur = phxValue('phx-preteur'), montant = phxAmount(phxValue('phx-loanamount'));
    const date = phxDate(phxValue('phx-loandate'));
    if (!preteur || !montant || date > phxToday()) throw Error('Indiquez le prêteur, le montant reçu et la date réelle du prêt.');
    const id = phxUID('PRE');
    await dbSet('prets/'+id,{id,preteur,montant,date,mode:phxValue('phx-loanmode'),objet:phxValue('phx-loanpurpose')});
    for (const field of ['phx-preteur','phx-loanamount','phx-loanpurpose']) phxGet(field).value = '';
    await renderDash();
    showToast('Prêt enregistré','green');
  });
}

function phxTable(headers, rows) {
  return rows.length ? `<div class="tbl-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aucun enregistrement.</div>';
}

function phxMovementHistory(movements, historicalPaid=0) {
  const history = historicalPaid ? `<div>Historique sans date de versement · ${fmt(historicalPaid)}</div>` : '';
  const rows = [...movements].sort((a,b)=>String(b.date).localeCompare(String(a.date)))
    .map(row=>`<div>${phxEsc(row.date)} · ${fmt(row.montant)} · ${phxEsc(row.mode)}</div>`).join('');
  return rows ? `<details><summary>${movements.length} versement(s)${history?' + historique':''}</summary>${history}${rows}</details>` : history || '—';
}

function phxRender(d) {
  if (!hasFullAccess()) return;
  phxGet('phx-loans').innerHTML = phxTable(['Prêteur','Date','Objet','Reçu','Remboursé','Reste dû','Statut','Historique','Action'],
    Object.entries(d.Prets).sort(phxOrder).map(([id, row]) => {
      const movements = phxMovements(d,id,row,true), paid = phxSum(movements), remaining = Number(row.montant) - paid;
      return [phxEsc(row.preteur),phxEsc(row.date),phxEsc(row.objet),fmt(row.montant),fmt(paid),fmt(Math.max(0,remaining)),
        remaining < 0 ? 'Trop remboursé · à vérifier' : !remaining ? 'Remboursé' : paid ? 'Partiellement remboursé' : 'À rembourser',
        phxMovementHistory(movements), remaining > 0 ? `<button class="btn btn-ghost btn-sm" data-repay="${phxEsc(id)}">Rembourser</button>` : '—'];
    }));
  phxGet('phx-loans').querySelectorAll('[data-repay]').forEach(button => button.onclick = () => phxRepayPrompt(button.dataset.repay));
}

function phxInit() {
  const tabs = phxGet('dashTabs');
  const tab = document.createElement('div');
  tab.className = 'dash-tab';
  tab.dataset.tab = 'phx-gestion';
  tab.textContent = 'Prêts & Excel';
  tabs.insertBefore(tab,tabs.querySelector('[data-tab="recus"]'));
  const panel = document.createElement('div');
  panel.className = 'dash-panel';
  panel.id = 'p-phx-gestion';
  panel.innerHTML = `<div class="panel-title">Prêts à Phoenix Sono</div>
    <div class="mini-form">
      <div class="fg"><label for="phx-preteur">Prêteur</label><input id="phx-preteur"></div>
      <div class="fg"><label for="phx-loanamount">Montant reçu (FCFA)</label><input id="phx-loanamount" type="number" min="1" step="1"></div>
      <div class="fg"><label for="phx-loandate">Date de réception</label><input id="phx-loandate" type="date" value="${phxToday()}"></div>
      <div class="fg"><label for="phx-loanmode">Moyen</label><select id="phx-loanmode">${phxModes.map(mode=>`<option>${mode}</option>`).join('')}</select></div>
      <div class="fg"><label for="phx-loanpurpose">Objet</label><input id="phx-loanpurpose"></div>
      <div class="fg"><button class="btn btn-primary" onclick="phxNewLoan(this)">Enregistrer le prêt</button></div>
    </div><div id="phx-loans"></div>
    <div id="phx-loans-excel"></div>`;
  phxGet('p-apercu').parentNode.appendChild(panel);
}

phxInit();
