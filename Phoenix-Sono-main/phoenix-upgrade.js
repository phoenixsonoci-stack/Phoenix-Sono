/* Gestion privée de Phoenix Sono. */
'use strict';

const phxEsc = escapeHTML;
const phxToday = () => new Date().toISOString().slice(0, 10);
const phxUID = prefix => prefix + '-' + (configured ? db.ref('phoenixIDs').push().key : crypto.randomUUID());
const phxSum = (rows, field = 'montant') => rows.reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
const phxCancelled = row => /^Annulé/.test(row.statut || '');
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
    const [group, key] = path.split('/');
    if (!groups.has(group)) groups.set(group, (await dbGet(group)) || {});
    groups.get(group)[key] = value;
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
  const paid = phxSum(movements);
  const cancelled = phxCancelled(record);
  const pending = !movements.length && !record.historiqueVerifie &&
    (Number(record.acompte) > 0 || record.statut === 'Payé' || record.historiqueInconnu);
  const balance = cancelled || pending ? 0 : Math.max(0, total - paid);
  const status = cancelled ? 'Annulée' : pending ? 'À vérifier' : !total ? 'Brouillon' :
    !balance ? 'Payé' : paid ? 'Acompte Payé' : 'Impayé';
  return {total, movements, paid, cancelled, pending, balance, status};
}

function phxSummary(d) {
  const invoices = Object.entries(d.Factures).map(([id]) => phxInvoice(d,id));
  // The flat journal may contain movements whose related invoice is missing.
  // They still represent recorded cash and are surfaced for reconciliation.
  const orphanPayments = Object.values(d.Paiements).filter(row => !Object.hasOwn(d.Factures, row.facture));
  const payments = [...invoices.flatMap(invoice => invoice.movements), ...orphanPayments];
  const loans = Object.entries(d.Prets);
  const orphanRefunds = Object.values(d.Remboursements).filter(row => !Object.hasOwn(d.Prets, row.pret));
  const refunds = [...loans.flatMap(([id, record]) => phxMovements(d,id,record,true)), ...orphanRefunds];
  const borrowed = phxSum(loans.map(([, row]) => row));
  const repaid = phxSum(refunds);
  const received = phxSum(payments);
  const other = phxSum(Object.values(d.AutresEntrees));
  const expenses = phxSum(Object.values(d.Depenses));
  return {
    payments, refunds, borrowed, repaid, received, other, expenses,
    billed: invoices.reduce((sum, inv) => sum + (inv.cancelled ? 0 : inv.total), 0),
    due: invoices.reduce((sum, inv) => sum + inv.balance, 0),
    pending: invoices.filter(inv => inv.pending).length,
    anomalies: orphanPayments.length + orphanRefunds.length + invoices.filter(inv => inv.paid > inv.total || (inv.cancelled && inv.paid)).length,
    debt: loans.reduce((sum, [id, loan]) => sum + Math.max(0, Number(loan.montant) - phxSum(phxMovements(d,id,loan,true))), 0),
    cash: received + other + borrowed - expenses - repaid
  };
}

function phxReference(id, f) {
  if (f.numero) return f.numero;
  return /^(L|DEV)-\d+$/.test(id) ? 'PHX-' + (f.date || '').replace(/-/g,'') + id.split('-')[1] : id;
}

async function phxReserveNumbers(count) {
  const end = await phxTransaction('meta/dernierNumeroFacture', current => (Number(current) || 0) + count);
  return Array.from({length:count}, (_, i) => 'FAC-' + String(end - count + i + 1).padStart(5, '0'));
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
      return {...current,...update,historiqueVerifie:true,acompte:paid,solde:state.total-paid,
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

function phxMovementHistory(movements) {
  return movements.length ? `<details><summary>${movements.length} versement(s)</summary>${[...movements]
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(row=>`<div>${phxEsc(row.date)} · ${fmt(row.montant)} · ${phxEsc(row.mode)}</div>`).join('')}</details>` : '—';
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
    <h3>Reprendre les anciennes locations</h3>
    <p class="panel-sub">Une location par ligne. Vérifiez l’aperçu avant d’enregistrer.</p>
    <a class="btn btn-ghost" href="Phoenix_Sono_Modele_Locations.xlsx" download>Télécharger le modèle Excel</a>
    <button class="btn btn-primary" onclick="phxGet('phx-file').click()">Choisir un fichier Excel</button>
    <input id="phx-file" type="file" accept=".xlsx" hidden onchange="phxPreviewFile(this)">
    <div id="phx-preview"></div>`;
  phxGet('p-apercu').parentNode.appendChild(panel);
}

const phxImportHeaders = ['Date location','Client','Téléphone','Prestation','Montant convenu (FCFA)','Montant reçu (FCFA)','Date du versement','Moyen de paiement'];
let phxPendingImport = null;

async function phxImportKey(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('').slice(0,32);
}

function phxExcelDate(value) {
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) return phxDate([date.y,date.m,date.d].map(n=>String(n).padStart(2,'0')).join('-'));
  }
  const text = String(value ?? '').trim();
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  return phxDate(parts ? [parts[3],parts[2].padStart(2,'0'),parts[1].padStart(2,'0')].join('-') : text);
}

async function phxPlanImport(rows, data, date1904 = false) {
  const readDate = value => phxExcelDate(date1904 && typeof value === 'number' ? value+1462 : value);
  const clients = {...data.Clients}, items = [], errors = [];
  const seen = new Set();
  let skipped = 0;
  for (const [index,row] of rows.entries()) {
    if (!row.some(value => String(value ?? '').trim())) continue;
    try {
      const [day, clientCell, contactCell, service, price, received, paymentDay, method] = row;
      const date = readDate(day);
      if (date > phxToday()) throw Error('Ce modèle sert aux locations déjà effectuées.');
      const name = String(clientCell ?? '').trim(), contact = phxPhone(contactCell);
      const description = String(service ?? '').trim();
      if (!phxName(name) || !phxName(description)) throw Error('Client et prestation obligatoires.');
      const total = phxAmount(price), paid = phxAmount(received);
      const unknown = !String(received ?? '').trim();
      if (!total || paid > total) throw Error('Montant convenu positif et montant reçu inférieur ou égal requis.');
      const datePaid = paid ? readDate(paymentDay) : '';
      if (datePaid > phxToday()) throw Error('Date de versement future.');
      if (!paid && (paymentDay || method)) throw Error('Renseignez un montant reçu positif avec la date et le moyen.');
      const clientId = phxClientMatch(clients,name,contact);
      const client = clientId || 'C-XL-' + await phxImportKey([phxName(name),contact]);
      const id = 'L-XL-' + await phxImportKey([date,client,phxName(description)]);
      const mode = String(method ?? '').trim() || 'Inconnu';
      const signature = JSON.stringify([date,client,description,total,unknown ? null : paid,datePaid,mode]);
      if (seen.has(id)) throw Error('Location répétée dans ce classeur.');
      seen.add(id);
      if (data.Locations[id]?.signatureImport === signature && data.Factures[id]) { skipped++; continue; }
      if (data.Locations[id] || data.Factures[id]) throw Error('Cette location a déjà été importée avec d’autres valeurs.');
      const sameDay = Object.entries(data.Locations).some(([, l])=>l.client===client && l.debut===date);
      const sameInvoiceDay = Object.values(data.Factures).some(f=>f.client===client && f.date===date);
      if (sameDay || sameInvoiceDay) throw Error('Une location ou facture existe déjà pour ce client à cette date. Vérifiez le dossier dans le site.');
      const newClient = !clientId ? {id:client,nom:name,contact,adresse:''} : null;
      if (newClient) clients[client] = newClient;
      items.push({id,client,date,description,total,paid,unknown,datePaid,mode,newClient,signature,name:clients[client].nom});
    } catch (error) { errors.push(`Ligne ${index+2} · ${error.message}`); }
  }
  return {items, errors, skipped};
}

async function phxPreviewFile(input) {
  if (!hasFullAccess() || !input.files[0]) return;
  const file = input.files[0];
  input.disabled = true;
  phxPendingImport = null;
  const preview = phxGet('phx-preview');
  preview.textContent = 'Lecture du fichier…';
  try {
    const wb = XLSX.read(await file.arrayBuffer(),{type:'array'});
    const sheet = wb.Sheets.Locations;
    if (!sheet) throw Error('Utilisez l’onglet Locations du modèle.');
    const [headers,...rows] = XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',blankrows:true,raw:true});
    if (!phxImportHeaders.every((name,index) => headers?.[index] === name)) throw Error('Les en-têtes du modèle doivent rester identiques.');
    const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
    const plan = await phxPlanImport(rows,await phxRead(),date1904);
    const {items,errors,skipped} = plan;
    preview.innerHTML = `<p>${items.length} location(s) à créer · ${skipped} déjà importée(s) · ${errors.length} erreur(s)</p>
      <p>Montant convenu ${fmt(phxSum(items,'total'))} · Versements à enregistrer ${fmt(phxSum(items,'paid'))}</p>
      ${errors.length ? '<ul>'+errors.map(message=>`<li>${phxEsc(message)}</li>`).join('')+'</ul>' : ''}
      ${phxTable(['Date','Client','Prestation','Montant convenu','Reçu'],items.map(item=>[
        item.date,phxEsc(item.name)+(item.newClient?' (nouveau)':''),phxEsc(item.description),fmt(item.total),item.unknown?'À vérifier':fmt(item.paid)]))}
      ${items.length && !errors.length ? '<button class="btn btn-primary" onclick="phxCommitImport(this)">Importer les locations</button>' : ''}`;
    if (items.length && !errors.length) phxPendingImport = {rows,items,date1904};
  } catch (error) { preview.textContent = error.message; }
  finally { input.value = ''; input.disabled = false; }
}

async function phxCommitImport(button) {
  return phxAction(button, async () => {
    if (!phxPendingImport) return;
    const pending = phxPendingImport;
    const plan = await phxPlanImport(pending.rows,await phxRead(),pending.date1904);
    if (plan.errors.length || JSON.stringify(plan.items) !== JSON.stringify(pending.items))
      throw Error('Les données ont changé depuis l’aperçu. Rechargez le classeur pour vérifier les lignes.');
    const sorted = [...plan.items].sort((a,b)=>a.date.localeCompare(b.date));
    const numbers = await phxReserveNumbers(sorted.length);
    const updates = {};
    for (const [i,item] of sorted.entries()) {
      const {id,client,date,description,total,paid,unknown,datePaid,mode,newClient,signature} = item;
      if (newClient) updates['clients/'+client] = newClient;
      updates['locations/'+id] = {id,client,debut:date,fin:date,forfait:'OFFRE PERSONNALISÉE',statut:'Terminée',signatureImport:signature};
      const payment = paid ? {id:'ENC-'+id,facture:id,date:datePaid,montant:paid,mode} : null;
      updates['factures/'+id] = phxInvoiceRecord(id,{client,date,description,total,location:id,numero:numbers[i],forfait:'OFFRE PERSONNALISÉE'},payment);
      if (unknown) {
        updates['factures/'+id].historiqueVerifie = false;
        updates['factures/'+id].historiqueInconnu = true;
      }
    }
    await phxMulti(updates);
    phxPendingImport = null;
    phxGet('phx-preview').textContent = `${sorted.length} location(s) importée(s).`;
    await renderDash();
  });
}
phxInit();
