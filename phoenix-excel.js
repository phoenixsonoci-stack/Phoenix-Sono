/* Import des formulaires de gestion depuis un classeur Phoenix Sono. */
'use strict';

const phxSheets = {
  Clients: ['Nom','Contact','Adresse'],
  Inventaire: ['Nom de l’équipement','Catégorie','Quantité totale','État','Note'],
  Locations: ['Client','Contact','Date de début','Date de fin','Forfait','Statut','Prestation','Montant convenu (FCFA)','Montant reçu (FCFA)','Date du versement','Moyen de paiement','Matériel réservé','Matériel externe'],
  Factures: ['Client','Contact','Location existante','Prestation','Forfait','Date de facture','Montant convenu (FCFA)','Montant reçu (FCFA)','Date du versement','Moyen de paiement'],
  'Dépenses': ['Date','Catégorie','Montant (FCFA)','Mode de paiement','Source de l’argent','Part Locations (FCFA)','Part Autres entrées (FCFA)','Observation','Nom de l’équipement','Catégorie inventaire','Nombre de pièces'],
  Devis: ['Client','Contact','Date du devis','Date de l’événement','Lieu','Prestation','Détail des prestations','Montant proposé (FCFA)','Acompte demandé (FCFA)','Validité jusqu’au'],
  'Autres entrées': ['Date','Catégorie','Description','Montant (FCFA)','Mode de paiement'],
  'Prêts': ['Prêteur','Date de réception','Montant reçu (FCFA)','Moyen','Objet']
};
const phxSheetTabs = {
  Clients:'clients', Inventaire:'inventaire', Locations:'locations', Factures:'factures',
  'Dépenses':'depenses', Devis:'devis', 'Autres entrées':'autresentrees', 'Prêts':'phx-gestion'
};
const phxForfaits = ['OFFRE PERSONNALISÉE','OFFRE STANDARD','OFFRE PUISSANCE','OFFRE PREMIUM','FORFAIT NUIT'];
const phxDepenseCats = ['Salaires des employés','Frais de déplacement','Nouveaux équipements','Réparation de matériel','Achat de pièces de rechange','Restauration','Autres'];
const phxEquipCats = ['Enceintes','Amplification','Consoles','Micros & accessoires','Câblage','Éclairage & DJ Booth','Alimentation électrique','Rangement & transport','Autre'];
const phxCashModes = ['Physique','Mobile money','Virement'];
const phxSources = ['Locations','Autres entrées','Prêts','Répartition'];
const phxText = value => String(value ?? '').trim();
const phxOldHeaders = ['Date location','Client','Téléphone','Prestation','Montant convenu (FCFA)','Montant reçu (FCFA)','Date du versement','Moyen de paiement'];

let phxPendingImport = null;

function phxExcelDate(value, date1904) {
  if (typeof value==='number') {
    const parsed=XLSX.SSF.parse_date_code(value+(date1904?1462:0));
    if (parsed) return phxDate([parsed.y,parsed.m,parsed.d].map(n=>String(n).padStart(2,'0')).join('-'));
  }
  const text=phxText(value), parts=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  return phxDate(parts?[parts[3],parts[2].padStart(2,'0'),parts[1].padStart(2,'0')].join('-'):text);
}

async function phxExcelKey(kind, row) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([kind,row])));
  return 'XL-'+Array.from(new Uint8Array(bytes).slice(0,16),byte=>byte.toString(16).padStart(2,'0')).join('');
}

function phxReadWorkbook(workbook) {
  const sheets={};
  for (const [name,expected] of Object.entries(phxSheets)) {
    const sheet=workbook.Sheets[name];
    if(!sheet) continue;
    const [headers,...data]=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',blankrows:true,raw:true});
    const legacy=name==='Locations' && phxOldHeaders.every((label,i)=>headers?.[i]===label);
    if(!legacy && !expected.every((label,i)=>phxName(headers?.[i])===phxName(label))) throw Error('En-têtes incorrects dans '+name+'. Téléchargez le modèle de cette rubrique.');
    sheets[name]=data.flatMap((row,i)=>{
      if(!row.some(value=>phxText(value))) return [];
      if(row.slice(legacy?phxOldHeaders.length:expected.length).some(value=>phxText(value)))
        throw Error(name+' ligne '+(i+2)+' contient une valeur en dehors des colonnes du modèle.');
      const [day,client,contact,service,total,paid,date,mode]=row;
      const values=legacy?[client,contact,day,'','OFFRE PERSONNALISÉE','Terminée',service,total,paid,date,mode,'','']:row;
      return [{line:i+2,values:values.map(value=>typeof value==='number'?value:phxText(value))}];
    });
  }
  if(!Object.keys(sheets).length) throw Error('Aucun onglet du modèle Phoenix Sono.');
  return {sheets,date1904:Boolean(workbook.Workbook?.WBProps?.date1904)};
}

function phxExcelRequired(value,label) {
  const text=phxText(value);
  if(!text) throw Error(label+' obligatoire.');
  return text;
}

function phxExcelChoice(value, allowed, label, defaultValue='') {
  if(!phxText(value) && defaultValue) return defaultValue;
  const normalized=allowed.find(option=>phxName(option)===phxName(value));
  if(!normalized) throw Error(label+' invalide. Valeurs possibles : '+allowed.join(', ')+'.');
  return normalized;
}

function phxExcelPositive(value,label) {
  const amount=phxAmount(value);
  if(!amount) throw Error(label+' doit être supérieur à zéro.');
  return amount;
}

async function phxExcelData(sheets) {
  const paths={clients:'clients'};
  const needed={
    Inventaire:{equipements:'equipements'},
    Locations:{locations:'locations',factures:'factures',equipements:'equipements'},
    Factures:{locations:'locations',factures:'factures'},
    'Dépenses':{depenses:'depenses',equipements:'equipements'},
    Devis:{devis:'devis'},
    'Autres entrées':{autresEntrees:'autresEntrees'},
    'Prêts':{prets:'prets'}
  };
  for (const [name, entries] of Object.entries(sheets)) if(entries.length) Object.assign(paths,needed[name]);
  return Object.fromEntries(await Promise.all(Object.keys(paths).map(async key=>[key,(await dbGet(key))||{}])));
}

async function phxPlanWorkbook({sheets,date1904},data) {
  const known=Object.fromEntries(Object.entries(data).map(([key,rows])=>[key,{...rows}]));
  const updates={}, clients=[], numbered=[], preview=[], errors=[], seen=new Set(), equipmentDelta={};
  let skipped=0;
  const date=value=>phxExcelDate(value,date1904);
  const optionalDate=value=>phxText(value)?date(value):'';
  const past=value=>{
    const day=date(value);
    if(day>phxToday()) throw Error('La date du mouvement est future.');
    return day;
  };
  const put=(path,id,record)=>{
    (known[path]??={})[id]=record;
    updates[path+'/'+id]=record;
  };
  const getClient=async (value,contact,address='')=>{
    const nom=phxExcelRequired(value,'Nom du client'), phone=phxPhone(contact);
    const existing=phxClientMatch(known.clients,nom,phone);
    if(existing) return {id:existing,created:false};
    const id='CLIENT-'+(await phxExcelKey('client',[phxName(nom),phone]));
    const record={id,nom,contact:phone,adresse:phxText(address)};
    put('clients',id,record);
    clients.push(id);
    return {id,created:true};
  };
  const makeInvoice=(id,base,received,paidOn,method,signature)=>{
    const amount=phxAmount(received), unknown=!phxText(received);
    if(amount>base.total) throw Error('Le montant reçu dépasse le montant convenu.');
    if(!amount && (phxText(paidOn)||phxText(method))) throw Error('La date et le moyen du versement exigent un montant reçu positif.');
    const payment=amount?{id:'ENC-'+id,facture:id,date:past(paidOn),mode:phxExcelChoice(method,phxModes,'Moyen de paiement','Autre / inconnu'),montant:amount}:null;
    const record=phxInvoiceRecord(id,base,payment);
    return {...record,signatureImport:signature,...(unknown?{historiqueVerifie:false,historiqueInconnu:true}:{})};
  };
  const stock=()=>{
    const items={...known.equipements};
    for(const [id,delta] of Object.entries(equipmentDelta)) items[id]={...items[id],qteTotal:delta.before+delta.amount};
    return items;
  };
  for(const [sheet,entries] of Object.entries(sheets)) for(const {line,values:r} of entries){
    try{
      const key=await phxExcelKey(sheet,r);
      const group={Clients:'clients',Inventaire:'equipements',Locations:'locations',Factures:'factures','Dépenses':'depenses',Devis:'devis','Autres entrées':'autresEntrees','Prêts':'prets'}[sheet];
      const existing=Object.values(data[group]||{}).find(row=>row.signatureImport===key);
      if(seen.has(key)) throw Error('Ligne identique déjà présente dans le classeur.');
      seen.add(key);
      if(existing){skipped++;continue;}
      const id=({Inventaire:'EQ',Locations:'L',Factures:'F','Dépenses':'D',Devis:'DEV','Autres entrées':'AE','Prêts':'PRE'}[sheet]||'C')+'-'+key;
      let label='', amount=0;
      switch(sheet) {
      case 'Clients': {
        const client=await getClient(r[0],r[1],r[2]);
        if(!client.created){skipped++;continue;}
        label=known.clients[client.id].nom;
        break;
      }
      case 'Inventaire': {
        const nom=phxExcelRequired(r[0],'Nom de l’équipement');
        if(Object.values(known.equipements).some(item=>phxName(item.nom)===phxName(nom))) throw Error('Équipement déjà présent. Modifiez sa fiche pour corriger le stock.');
        put(group,id,{id,nom,categorie:phxExcelChoice(r[1],phxEquipCats,'Catégorie','Autre'),qteTotal:phxAmount(r[2] ?? 1),etat:phxExcelChoice(r[3],['Bon','Panne','Endommagé','Vendu'],'État','Bon'),note:phxText(r[4]),signatureImport:key});
        label=nom;
        break;
      }
      case 'Locations': {
        const [name,tel,start,end,plan,state,service,price,received,paidOn,method,material,external]=r;
        const debut=date(start), fin=optionalDate(end)||debut, forfait=phxExcelChoice(plan,phxForfaits,'Forfait',phxForfaits[0]);
        const statut=phxExcelChoice(state,['Terminée','Réservée','En cours'],'Statut',fin<=phxToday()?'Terminée':'Réservée');
        if(fin<debut || (statut==='Terminée' && fin>phxToday())) throw Error('Dates et statut de location incohérents.');
        const description=phxExcelRequired(service,'Prestation'), total=phxExcelPositive(price,'Montant convenu');
        const equipement={};
        for(const field of phxText(material).split(';').map(phxText).filter(Boolean)){
          const pair=field.split('=').map(phxText);
          if(pair.length!==2||!Object.hasOwn(known.equipements,pair[0])||Object.hasOwn(equipement,pair[0])) throw Error('Matériel invalide. Utilisez les codes Inventaire avec leurs quantités, par exemple EQ-01=2 ; EQ-02=1.');
          equipement[pair[0]]=phxExcelPositive(pair[1],'Quantité réservée');
        }
        const client=(await getClient(name,tel)).id;
        const record={id,client,debut,fin,statut,forfait,equipement,materielExterne:phxText(external),retourConfirme:statut==='Terminée',signatureImport:key};
        if(statut!=='Terminée') phoCheckReservation(record,'',known.locations,stock());
        const duplicate=Object.values(known.locations).some(l=>!phxCancelled(l)&&l.client===client&&l.debut===debut&&
          (!l.description||phxName(l.description)===phxName(description)));
        if(duplicate) throw Error('Une location correspond déjà à ce client, à cette date et à cette prestation. Vérifiez la ligne avant import.');
        const invoice=makeInvoice(id,{client,date:debut,description,total,forfait,location:id},received,paidOn,method,key);
        put(group,id,{...record,description});
        put('factures',id,invoice); numbered.push(id);
        label=description+' — '+known.clients[client].nom;
        amount=total;
        break;
      }
      case 'Factures': {
        const [name,tel,linked,service,plan,issued,price,received,paidOn,method]=r;
        const inputCode=phxText(linked);
        const location=inputCode && (Object.hasOwn(known.locations,inputCode) ? inputCode :
          Object.entries(known.locations).find(([id,row])=>phxLocationCode(id,row)===inputCode)?.[0] || inputCode);
        if(location && (!Object.hasOwn(known.locations,location)||phxCancelled(known.locations[location]))) throw Error('Location existante introuvable. Utilisez le code affiché dans Locations.');
        if(location && Object.entries(known.factures).some(([id,f])=>(f.location||id)===location)) throw Error('Cette location possède déjà une facture.');
        const client=location&&!phxText(name)?known.locations[location].client:(await getClient(name,tel)).id;
        if(location && known.locations[location].client!==client) throw Error('Le client diffère de celui de la location.');
        const description=phxExcelRequired(service,'Prestation'), total=phxExcelPositive(price,'Montant convenu'), day=date(issued);
        const forfait=phxExcelChoice(plan,phxForfaits,'Forfait',known.locations[location]?.forfait||phxForfaits[0]);
        if(Object.values(known.factures).some(f=>!phxCancelled(f)&&f.client===client&&f.date===day&&f.total===total&&phxName(f.description)===phxName(description))) throw Error('Une facture correspond déjà à cette ligne.');
        put(group,id,makeInvoice(id,{client,date:day,description,total,forfait,...(location?{location}:{})},received,paidOn,method,key));
        numbered.push(id);
        label=description+' — '+known.clients[client].nom;
        amount=total;
        break;
      }
      case 'Dépenses': {
        const [day,cat,value,pay,source,fromLoc,fromOther,obs,equipName,equipCat,qty]=r;
        const date=past(day), desc=phxExcelChoice(cat,phxDepenseCats,'Catégorie');
        amount=phxExcelPositive(value,'Montant');
        const mode=phxExcelChoice(pay,phxCashModes,'Mode de paiement','Physique');
        const funding=phxExcelChoice(source,phxSources,'Source de l’argent','Locations');
        const sourceLocations=funding==='Locations'?amount:funding==='Répartition'?phxAmount(fromLoc):0;
        const sourceAutresEntrees=funding==='Autres entrées'?amount:funding==='Répartition'?phxAmount(fromOther):0;
        if(funding==='Répartition'&&sourceLocations+sourceAutresEntrees!==amount) throw Error('La somme des deux parts doit être égale au montant.');
        if(funding!=='Répartition'&&(phxAmount(fromLoc)||phxAmount(fromOther))) throw Error('Les deux parts ne se renseignent qu’avec la source Répartition.');
        let purchase={};
        if(phxText(equipName)){
          if(desc!=='Nouveaux équipements') throw Error('Le matériel acheté exige la catégorie Nouveaux équipements.');
          const nom=phxText(equipName), qte=phxExcelPositive(qty,'Nombre de pièces');
          const categorie=phxExcelChoice(equipCat,phxEquipCats,'Catégorie inventaire','Autre');
          const matches=Object.entries(known.equipements).filter(([,e])=>phxName(e.nom)===phxName(nom));
          if(matches.length>1) throw Error('Plusieurs équipements portent ce nom.');
          const equipmentId=matches[0]?.[0]||'EQ-'+key;
          if(matches.length){
            const delta=equipmentDelta[equipmentId]??{before:Number(matches[0][1].qteTotal)||0,amount:0};
            delta.amount+=qte;
            equipmentDelta[equipmentId]=delta;
          } else put('equipements',equipmentId,{id:equipmentId,nom,categorie,qteTotal:qte,etat:'Bon',note:'Achat du '+date});
          purchase={equipementAjoute:true,equipementNom:nom,equipementQte:qte};
        } else if(phxText(equipCat)||phxText(qty)) throw Error('Indiquez le nom de l’équipement acheté.');
        put(group,id,{_id:id,date,desc,montant:amount,mode,source:funding==='Prêts'?'Prêts':null,sourceLocations,sourceAutresEntrees,obs:phxText(obs),...purchase,signatureImport:key});
        label=desc;
        break;
      }
      case 'Devis': {
        const [name,tel,day,event,place,service,detail,price,deposit,until]=r;
        const client=(await getClient(name,tel)).id, date=past(day), validite=optionalDate(until);
        const montant=phxExcelPositive(price,'Montant proposé'), acompte=phxAmount(deposit), description=phxExcelRequired(service,'Prestation');
        if(acompte>montant || (validite && validite<date)) throw Error('Acompte ou date de validité incohérents.');
        put(group,id,{id,client,date,dateEv:optionalDate(event),lieu:phxText(place),description,detail:phxText(detail),montant,acompte,validite,statut:'Envoyé',signatureImport:key});
        label=description; amount=montant;
        break;
      }
      case 'Autres entrées': {
        const [day,category,description,value,method]=r;
        amount=phxExcelPositive(value,'Montant');
        const cat=phxExcelChoice(category,['Vente de matériel',"Vente d'accessoires",'Prestation ponctuelle','Autre'],'Catégorie','Autre');
        put(group,id,{_id:id,date:past(day),cat,desc:phxText(description),montant:amount,mode:phxExcelChoice(method,phxCashModes,'Moyen','Physique'),signatureImport:key});
        label=phxText(description)||cat;
        break;
      }
      case 'Prêts': {
        const [name,day,value,method,purpose]=r;
        amount=phxExcelPositive(value,'Montant reçu');
        const preteur=phxExcelRequired(name,'Prêteur');
        put(group,id,{id,preteur,date:past(day),montant:amount,mode:phxExcelChoice(method,phxModes,'Moyen','Autre / inconnu'),objet:phxText(purpose),signatureImport:key});
        label=preteur;
        break;
      }
      }
      preview.push({sheet,line,label,amount});
    }catch(error){errors.push(sheet+' — ligne '+line+' : '+error.message);}
  }
  return {updates,clients,numbered,preview,errors,skipped,equipmentDelta};
}

function phxExcelBar(sheet='') {
  if(!hasFullAccess()) return '';
  const target=sheet?phxEsc(sheet):'';
  return `<div style="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 16px">
    <a class="btn btn-ghost btn-sm" href="Phoenix_Sono_Modele_Import.xlsx" download>Télécharger le modèle Excel</a>
    <button class="btn btn-primary btn-sm" data-sheet="${target}" onclick="phxExcelOpen(this.dataset.sheet)">Importer le classeur Excel</button>
  </div><div data-import-preview="${target}" aria-live="polite"></div>`;
}

function phxExcelOpen(sheet) {
  if(!hasFullAccess()) return;
  const input=phxGet('phx-file');
  input.dataset.sheet=sheet;
  input.click();
}

function phxExcelTarget(sheet) {
  return [...document.querySelectorAll('[data-import-preview]')].find(node=>node.dataset.importPreview===sheet);
}

async function phxPreviewFile(input) {
  if(!hasFullAccess()||!input.files[0]) return;
  const sheet=input.dataset.sheet||'', preview=phxExcelTarget(sheet);
  const file=input.files[0];
  if(!preview) return;
  phxPendingImport=null;
  input.disabled=true;
  preview.textContent='Lecture du classeur…';
  try{
    const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});
    const parsed=phxReadWorkbook(workbook);
    if(Object.values(parsed.sheets).flat().length>500) throw Error('Importez au maximum 500 lignes à la fois.');
    const plan=await phxPlanWorkbook(parsed,await phxExcelData(parsed.sheets));
    const destinations = Object.entries(phxSheetTabs).flatMap(([name, tab]) => {
      const group = {Inventaire:'equipements','Autres entrées':'autresEntrees','Prêts':'prets'}[name] || tab;
      const count = Object.keys(plan.updates).filter(path => path.startsWith(group+'/')).length;
      return count ? [phxEsc(name)+' : '+count] : [];
    });
    preview.innerHTML=`<p>${plan.preview.length} ligne(s) à enregistrer · ${plan.skipped} déjà présentes · ${plan.errors.length} erreur(s)</p>
      <p>${destinations.join(' · ')}</p>
      ${plan.errors.length?`<ul>${plan.errors.map(error=>`<li>${phxEsc(error)}</li>`).join('')}</ul>`:''}
      ${plan.preview.length?phxTable(['Onglet','Ligne','Libellé','Montant'],plan.preview.map(row=>[phxEsc(row.sheet),row.line,phxEsc(row.label),row.amount?fmt(row.amount):'—'])):''}
      ${plan.preview.length&&!plan.errors.length?'<button class="btn btn-primary btn-sm" onclick="phxCommitImport(this)">Confirmer l’import</button>':''}`;
    if(plan.preview.length&&!plan.errors.length) phxPendingImport={parsed,plan,preview};
  }catch(error){preview.textContent=error.message;}
  finally{input.value='';input.disabled=false;}
}

async function phxCommitImport(button) {
  return phxAction(button,async()=>{
    const pending=phxPendingImport;
    if(!pending||!pending.preview.contains(button)) return;
    const owner=phxUID('IMPORT');
    await phxTransaction('meta/importExcel',current=>current?.until>Date.now()?undefined:{owner,until:Date.now()+120000});
    try{
      const data=await phxExcelData(pending.parsed.sheets);
      const plan=await phxPlanWorkbook(pending.parsed,data);
      if(plan.errors.length||JSON.stringify(plan)!==JSON.stringify(pending.plan)) throw Error('Les données ont changé depuis l’aperçu. Rechargez le classeur.');
      const ids=plan.clients.length?await phxReserveClientCodes(plan.clients.length,data.clients):[];
      const codes=new Map(plan.clients.map((id,i)=>[id,ids[i]]));
      const locationsToNumber = Object.keys(plan.updates).filter(path => path.startsWith('locations/'));
      const locationNumbers = locationsToNumber.length ? await phxReserveLocationCodes(locationsToNumber.length,data.locations) : [];
      const locationCodes = new Map(locationsToNumber.map((path,i) => [path.split('/')[1],locationNumbers[i]]));
      const invoices = new Map();
      const standalone = [];
      for (const id of plan.numbered) {
        const invoice = plan.updates['factures/'+id];
        const linked = data.locations?.[invoice.location];
        const code = locationCodes.get(invoice.location) || (linked && phxLocationCode(invoice.location,linked));
        const reference = phxLinkedReference(code,invoice.date);
        if (reference) invoices.set(id,reference);
        else standalone.push(id);
      }
      if (standalone.length) {
        const numbers = await phxReserveNumbers(standalone.length,data.factures);
        standalone.forEach((id,i) => invoices.set(id,numbers[i]));
      }
      const updates={};
      for(const [path,record] of Object.entries(plan.updates)){
        const [group,id]=path.split('/');
        const code=group==='clients'?codes.get(id):null;
        updates[group+'/'+(code||id)]={...record,...(code?{id:code}:{}),
          ...(codes.has(record.client)?{client:codes.get(record.client)}:{}),
          ...(group==='factures'?{numero:invoices.get(id)}:{}),
          ...(group==='locations'?{numero:locationCodes.get(id)}:{})};
      }
      for(const [id,delta] of Object.entries(plan.equipmentDelta)){
        const path='equipements/'+id;
        if(updates[path]) updates[path].qteTotal=delta.before+delta.amount;
        else updates[path+'/qteTotal']=delta.before+delta.amount;
      }
      await phxMulti(updates);
      phxPendingImport=null;
      const message = plan.preview.length+' ligne(s) importée(s).';
      try {
        await renderDash();
      } catch (error) {
        console.warn('Affichage après import Excel', error);
      }
      const preview = phxExcelTarget(pending.preview.dataset.importPreview);
      if (preview) preview.textContent=message;
      showToast(message,'green');
    }finally{
      await phxTransaction('meta/importExcel',current=>current?.owner===owner?{until:0}:undefined).catch(console.warn);
    }
  });
}

function phxMountExcel(){
  for(const [sheet,tab] of Object.entries(phxSheetTabs)){
    const panel=phxGet('p-'+tab);
    if(!panel) continue;
    let host=panel.querySelector('[data-excel-tools]');
    if(!host){
      host=document.createElement('div');
      host.dataset.excelTools='';
      const intro=panel.querySelector('.panel-sub')||panel.querySelector('.panel-title');
      if(intro) intro.after(host);
      else panel.prepend(host);
    }
    host.innerHTML=phxExcelBar(sheet);
  }
  let input=phxGet('phx-file');
  if(!input){
    input=document.createElement('input');
    input.id='phx-file';
    input.type='file';
    input.accept='.xlsx';
    input.hidden=true;
    input.onchange=()=>phxPreviewFile(input);
    document.body.append(input);
  }
}
