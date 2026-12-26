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
    if (!result.committed) throw Error('Le dossier a changé entre-temps. Rouvrez-le et vérifiez les dernières données.');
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

function phxLocationCode(id, location) {
  return location.numero || location.id || id;
}

function phxLinkedReference(code, date) {
  const suffix = /^L-(\d+)$/.exec(code)?.[1];
  if (!suffix || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
  return 'PHX-' + date.replace(/-/g, '') + suffix.padStart(3, '0');
}

async function phxReserveLocationCodes(count, locations) {
  return phxReserveSequence('dernierNumeroLocation', count, locations, 'L', 3);
}

async function phxRepairLocationNumbers(button) {
  return phxAction(button, async () => {
    const [locations, invoices] = await Promise.all([dbGet('locations'), dbGet('factures')]);
    const candidates = Object.entries(locations || {})
      .filter(([id, location]) => !/^L-\d+$/.test(phxLocationCode(id, location)))
      .sort(([a, left], [b, right]) => String(left.debut || '').localeCompare(String(right.debut || '')) || a.localeCompare(b));
    if (!candidates.length) {
      showToast('Les locations ont déjà un numéro dans la série L.', 'green');
      return;
    }
    const byLocation = new Map();
    for (const [id, invoice] of Object.entries(invoices || {})) {
      const key = invoice.location || id;
      if (!byLocation.has(key)) byLocation.set(key, []);
      byLocation.get(key).push([id, invoice]);
    }
    const label = candidates.map(([id, row]) => (row.debut || '') + ' · ' + (row.description || phxLocationCode(id,row)));
    if (!confirm('Numéroter les locations suivantes dans leur ordre de date et harmoniser la référence de leurs factures actives ?\n\n' +
      label.join('\n') + '\n\nLes anciennes références des factures seront conservées dans leur historique.')) return;
    const codes = await phxReserveLocationCodes(candidates.length, locations);
    const used = new Set(Object.entries(invoices || {}).map(([id, invoice]) => phxReference(id, invoice)));
    const updates = {};
    candidates.forEach(([id], index) => {
      const numero = codes[index];
      updates['locations/' + id + '/numero'] = numero;
      const active = (byLocation.get(id) || []).filter(([, invoice]) => !phxCancelled(invoice));
      if (active.length !== 1) return;
      const [invoiceId, invoice] = active[0];
      const reference = phxLinkedReference(numero, invoice.date);
      if (!reference || used.has(reference)) return;
      used.add(reference);
      updates['factures/' + invoiceId + '/numero'] = reference;
      updates['factures/' + invoiceId + '/ancienneReference'] = invoice.ancienneReference || phxReference(invoiceId, invoice);
    });
    await phxMulti(updates);
    await renderDash();
    showToast(candidates.length + ' location(s) renumérotée(s).', 'green');
  });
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
  if (!hasFullAccess() || !phxLedger || phxGet('phx-payment-dialog')) return;
  if (!phxLedger.Factures[id]) return;
  const invoice = phxInvoice(phxLedger, id);
  if (!invoice.total || invoice.cancelled || (!invoice.pending && !invoice.balance)) return;
  const limit = invoice.pending ? invoice.total : invoice.balance;
  const dialog = document.createElement('dialog');
  dialog.id = 'phx-payment-dialog';
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'phx-payment-title');
  dialog.innerHTML = `<form>
    <h3 id="phx-payment-title">${invoice.pending ? 'Vérifier le paiement' : 'Ajouter un paiement'}</h3>
    <p class="sub">${invoice.pending ? 'Montant facturé' : 'Reste dû'} · ${fmt(limit)}</p>
    <div class="fg"><label for="phx-paid-amount">Montant reçu (FCFA)</label>
      <input id="phx-paid-amount" type="number" min="${invoice.pending ? 0 : 1}" max="${limit}" step="1" required autofocus></div>
    ${invoice.pending ? '<p class="sub">Saisissez 0 si vous avez vérifié qu’aucun paiement n’a été reçu.</p>' : ''}
    <fieldset style="border:0;padding:0">
      <div class="fg"><label for="phx-paid-date">Date réelle du versement</label>
        <input id="phx-paid-date" type="date" max="${phxToday()}" required></div>
      <div class="fg"><label for="phx-paid-mode">Moyen de paiement</label>
        <select id="phx-paid-mode">${phxModes.map(mode => `<option>${phxEsc(mode)}</option>`).join('')}</select></div>
    </fieldset>
    <p role="alert" style="color:var(--red)"></p>
    <div class="modal-btns"><button class="btn btn-primary" type="submit">Enregistrer</button>
      <button class="btn btn-ghost" type="button">Annuler</button></div>
  </form>`;
  document.body.append(dialog);
  const amount = phxGet('phx-paid-amount');
  const date = phxGet('phx-paid-date');
  const mode = phxGet('phx-paid-mode');
  const details = dialog.querySelector('fieldset');
  const submit = dialog.querySelector('[type="submit"]');
  const cancel = dialog.querySelector('[type="button"]');
  date.value = invoice.pending ? '' : phxToday();
  amount.addEventListener('input', () => {
    details.disabled = amount.value !== '' && amount.valueAsNumber === 0;
    details.hidden = details.disabled;
  });
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !hasFullAccess()) return;
    submit.disabled = cancel.disabled = true;
    const errorText = dialog.querySelector('[role="alert"]');
    errorText.textContent = '';
    try {
      await phxRecordMovement(id, false, {
        amount:amount.value, date:date.value, mode:mode.value, pending:invoice.pending
      });
      dialog.close();
    } catch (error) {
      errorText.textContent = /permission[_ -]?denied/i.test(error.code || error.message)
        ? 'Firebase a refusé l’enregistrement. Vérifiez les droits de lecture du journal des paiements et d’écriture des factures.'
        : error.message;
    } finally {
      submit.disabled = cancel.disabled = false;
    }
  };
  dialog.showModal();
}

async function phxRepayPrompt(id) {
  return phxAction(null, () => phxRecordMovement(id, true));
}

async function phxRecordMovement(id, loan, payment) {
  const collection = loan ? 'prets' : 'factures';
  const path = collection + '/' + id;
  const [record, journal] = await Promise.all([
    dbGet(path), dbGet(loan ? 'remboursements' : 'paiements')
  ]);
  const data = loan ? {Remboursements:journal || {}} : {Paiements:journal || {}};
  if (!record) throw Error('Dossier introuvable.');
  const inv = loan ? null : phxInvoice(data,id,record);
  if (inv?.cancelled) throw Error('Cette facture est annulée.');
  const reconcile = inv?.pending;
  const limit = loan ? Number(record.montant) - phxSum(phxMovements(data,id,record,true)) : reconcile ? inv.total : inv.balance;
  if (limit <= 0) throw Error('Aucun montant à verser.');
  if (payment && payment.pending !== reconcile) throw Error('Le statut a changé. Fermez et rouvrez la facture.');
  const raw = payment ? payment.amount : prompt(`Montant du remboursement (reste ${fmt(limit)})`, String(limit));
  if (raw === null) return;
  if (!raw.trim()) throw Error('Saisissez le montant vérifié.');
  const montant = phxAmount(raw);
  if (montant > limit || (!reconcile && !montant)) throw Error('Montant hors limite.');
  const dateInput = montant ? (payment ? payment.date : prompt('Date réelle du versement (AAAA-MM-JJ)', phxToday())) : '';
  if (dateInput === null) return;
  const date = montant ? phxDate(dateInput) : '';
  if (date > phxToday() || (loan && date < record.date)) throw Error('Date de versement incohérente.');
  const modeInput = montant ? (payment ? payment.mode : prompt('Moyen de paiement', 'Espèces')) : '';
  if (modeInput === null) return;
  const movementId = phxUID(loan?'REM':'ENC');
  const movement = {id:movementId, [loan?'pret':'facture']:id, montant, date, mode:modeInput.trim() || 'Inconnu'};
  const saved = await phxTransaction(path, current => {
    if (!current || phxCancelled(current)) return undefined;
    const state = loan ? null : phxInvoice(data,id,current);
    const remaining = loan ? Number(current.montant) - phxSum(phxMovements(data,id,current,true)) :
      reconcile && state.pending ? state.total : state.balance;
    if ((!loan && Boolean(reconcile) !== state.pending) || montant > remaining) return undefined;
    const update = montant ? {mouvements:{...current.mouvements, [movementId]:movement}} : {};
    if (loan) return {...current,...update};
    const paid = state.paid + montant;
    return {...current,...update,historiqueVerifie:true,historiqueInconnu:false,encaissementAnterieur:state.historicalPaid,acompte:paid,solde:state.total-paid,
      statut:paid === state.total ? 'Payé' : paid ? 'Acompte Payé' : 'Impayé'};
  });
  try {
    if (!loan && phxLedger) {
      _factures = {...phxLedger.Factures, [id]:saved};
      phxLedger.Factures = _factures;
      renderFactures(false);
      drawLocTable(_locFilterClient, _locFilterFrom, _locFilterTo);
      renderApercu();
    }
    await renderDash();
    const invoice = loan ? null : phxInvoice(data,id,saved);
    showToast(loan ? 'Remboursement enregistré' : `${invoice.status} · Reste dû : ${fmt(invoice.balance)}`,'green');
  } catch (error) {
    console.warn('Affichage après enregistrement', error);
    showToast('Versement enregistré. La synchronisation de l’affichage est en cours.', 'green');
  }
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
