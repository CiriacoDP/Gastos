const STORAGE_KEY='gastos2026_appweb_url_v1';
const MONTH_STORAGE_KEY='gastos2026_appweb_last_month_v1';
let entries=[],editingId=null,editingSnapshot=null,pendingDelete=false,filter='all',detailFilter='all',type='Gasto',nature='Fixa',monthExists=true;
let importantFilter=false;
const selectedCategoryFilters=new Set();
let privacyMode=false;
const PRIVACY_STORAGE_KEY='gastos2026_privacy_mode_v1';
let analyticsHistory=new Map();
let analyticsHistoryBase='';
let analyticsHistoryFetchedAt=0;
let analyticsHistoryLoading=false;
let monthlyBudgets=Object.create(null);

(function clearLegacyFinancialSnapshots(){try{const keys=[];for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key&&key.startsWith('gastos2026_month_snapshot_v1_'))keys.push(key);}keys.forEach(key=>localStorage.removeItem(key));}catch(error){}})();

const APP_UI_PROFILE='unified';
window.__appProfile='unified';
const isMobileOverview=()=>window.matchMedia('(max-width:959px)').matches;
const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
const now=new Date();
const monthNow=`${now.getFullYear()}-${pad(now.getMonth()+1)}`;

function getSavedMonth(){
 try{
  const saved=localStorage.getItem(MONTH_STORAGE_KEY)||'';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(saved)?saved:monthNow;
 }catch(e){
  return monthNow;
 }
}

function saveCurrentMonth(){
 try{
  localStorage.setItem(MONTH_STORAGE_KEY,month);
 }catch(e){}
}

let month=getSavedMonth();
let stored='';

try{stored=localStorage.getItem(STORAGE_KEY)||''}catch(e){}
$('apiUrl').value=stored;

const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
// Valor oculto: um pontinho por dígito do valor (1,50 -> R$ •••), sem contar sinal nem pontuação.
const maskedMoney=n=>'R$ '+'•'.repeat(Math.max(1,(money(Math.abs(Number(n||0))).match(/\d/g)||[]).length));
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum=a=>a.reduce((s,x)=>s+Number(x.valor||0),0);

function monthLabel(m){
 const [y,mo]=m.split('-').map(Number);
 const s=new Date(y,mo-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
 return s.charAt(0).toUpperCase()+s.slice(1);
}

let pendingDeferredCheckMonth='';
async function shiftMonth(d){
 const [y,mo]=month.split('-').map(Number);
 const dt=new Date(y,mo-1+d,1);
 month=`${dt.getFullYear()}-${pad(dt.getMonth()+1)}`;
 pendingDeferredCheckMonth=month;
 saveCurrentMonth();
 const targetMonth=month;
 entries=[];
 await load();
 if(month!==targetMonth)return;
 document.dispatchEvent(new CustomEvent('monthchange',{detail:{month}}));
}

/* Utilitários financeiros puros compartilhados pelos perfis. */
function parseAmountField(value){
 const raw=String(value??'').trim().replace(/\s/g,'');
 if(!raw)return NaN;
 const normalized=raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw;
 const number=Number(normalized);
 return Number.isFinite(number)?number:NaN;
}

function formatAmountField(value){
 const number=typeof value==='number'?value:parseAmountField(value);
 return Number.isFinite(number)&&number>=0
  ?new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(number)
  :'';
}

/* Vencimento opcional ('YYYY-MM-DD' ou null). Sem data, tudo igual a
   antes: nenhum selo, nenhuma coluna nova, conta antiga intacta. */
function normalizeVenceEm(value){
 if(value instanceof Date&&!isNaN(value.getTime())){
  return value.getFullYear()+'-'+pad(value.getMonth()+1)+'-'+pad(value.getDate());
 }
 const s=String(value??'').trim();
 let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
 if(!m){
  const br=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(br)m=[br[0],br[3],br[2],br[1]];
 }
 if(!m)return null;
 const y=+m[1],mo=+m[2],d=+m[3];
 if(y<2000||y>2100||mo<1||mo>12||d<1||d>31)return null;
 const dt=new Date(Date.UTC(y,mo-1,d));
 if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)return null;
 return y+'-'+pad(mo)+'-'+pad(d);
}
function venceEmLabel(value){
 const due=normalizeVenceEm(value);
 return due?due.slice(8,10)+'/'+due.slice(5,7):'';
}
/* Data do vencimento num mês a partir do dia (31 em mês curto cai no
   último dia: 28/29 em fevereiro). */
function dueDateForMonthDay(monthKey,day){
 const dia=Math.trunc(Number(day)||0);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthKey||''))||dia<1||dia>31)return null;
 const [y,mo]=monthKey.split('-').map(Number);
 const last=new Date(y,mo,0).getDate();
 return monthKey+'-'+pad(Math.min(dia,last));
}

/* O backend reconstrói `categoria` a partir das colunas: descrição com
   natureza + [!CAT:categoria!] (qualquer categoria, inclusive
   personalizada com espaço/acento) + [!IMPORTANTE!] + [!SERIE:...!].
   Código Pix/boleto e parcelas vivem só no aparelho e NÃO voltam na
   leitura. Fingerprint com a categoria local crua nunca batia com o do
   servidor em conta com código salvo/categoria personalizada: excluir
   (ou editar) caía em conflito falso e a sequência legada restaurava.
   Canonicaliza para a mesma forma que o backend monta. */
function canonicalCategoriaForFingerprint(item){
 let text=String(item.categoria||'')
  .replace(/\s*\[!PGTO:(?:PIX|BOLETO):[A-Za-z0-9_-]+!\]/g,'')
  .replace(/\s*\[!PARCELAS:[^!\]]+!\]/g,'')
  .replace(/\s*\[!CAT:[^!\]]+!\]/g,'')
  .trim();
 const category=String(item.categoriaDespesa||'').trim();
 if(category){
  const marker=' [!CAT:'+category+'!]';
  const tail=text.match(/\s+(\[!IMPORTANTE!\]|\[!SERIE:[^!\]]+!\])/);
  text=tail?text.slice(0,tail.index)+marker+text.slice(tail.index):text+marker;
 }
 return text;
}

function entryFingerprint(item){
 return JSON.stringify([String(item.id),item.mes,item.pessoa,item.tipo,canonicalCategoriaForFingerprint(item),item.categoriaDespesa||'',Number(item.valor),!!item.pago,normalizeVenceEm(item.venceEm)]);
}

function entryDeleteFingerprint(item){
 return JSON.stringify([item.mes,item.pessoa,item.tipo,canonicalCategoriaForFingerprint(item),item.categoriaDespesa||'',Number(item.valor),!!item.pago,normalizeVenceEm(item.venceEm)]);
}

/* Consolidação financeira mensal compartilhada pelos perfis. */
function calculateMonthlyTotals(items){
 const incomes=items.filter(item=>item.tipo==='Entrada');
 const expenses=items.filter(item=>item.tipo!=='Entrada');
 const paidExpenses=expenses.filter(item=>item.pago);
 const pendingExpenses=expenses.filter(item=>!item.pago);
 const receivedIncomes=incomes.filter(item=>item.pago);
 const pendingIncomes=incomes.filter(item=>!item.pago);
 const incomeTotal=sum(incomes);
 const expenseTotal=sum(expenses);
 const paidExpenseTotal=sum(paidExpenses);
 const pendingExpenseTotal=sum(pendingExpenses);
 const receivedIncomeTotal=sum(receivedIncomes);
 const pendingIncomeTotal=sum(pendingIncomes);
 return {
  incomes,expenses,paidExpenses,pendingExpenses,receivedIncomes,pendingIncomes,
  incomeTotal,expenseTotal,paidExpenseTotal,pendingExpenseTotal,
  receivedIncomeTotal,pendingIncomeTotal,
  balance:incomeTotal-expenseTotal,
  availableAfterPaid:receivedIncomeTotal-paidExpenseTotal
 };
}

/* Filtros financeiros sem dependência do DOM. Os adaptadores de perfil fornecem
   os valores dos controles e as funções de normalização/apresentação necessárias. */
function filterEntriesByCriteria(list,options={}){
 const {
  query='',filter='all',detailFilter='all',importantFilter=false,amountFilter=0,
  selectedCategoryFilters=new Set(),decodeCategory, inferExpenseCategory, money, searchText
 }=options;
 const normalizedQuery=searchText(query);
 return list.filter(item=>{
  if(filter==='pending'&&item.pago)return false;
  if(filter==='paid'&&!item.pago)return false;
  if(filter==='income'&&item.tipo!=='Entrada')return false;
  const category=decodeCategory(item.categoria);
  if(detailFilter==='fixed'&&(item.tipo==='Entrada'||category.nature!=='Fixa'))return false;
  if(detailFilter==='variable'&&(item.tipo==='Entrada'||category.nature!=='Variável'))return false;
  if(importantFilter&&!category.important)return false;
  if(amountFilter>0&&Number(item.valor)>amountFilter)return false;
  if(selectedCategoryFilters.size){
   const effectiveCategory=category.category||inferExpenseCategory(category.description)||'Sem categoria';
   if(!selectedCategoryFilters.has(effectiveCategory))return false;
  }
  if(normalizedQuery){
   const state=item.pago?'pago paga quitado quitada recebido recebida':'pendente em aberto nao pago nao paga';
   const typeText=item.tipo==='Entrada'?'entrada receita renda':(category.nature==='Fixa'?'despesa fixa gasto fixo':category.nature==='Variável'?'despesa variavel gasto variavel':'despesa gasto');
   const text=[category.description,item.pessoa,item.tipo,category.nature,typeText,state,money(item.valor)].map(searchText).join(' ');
   const digitsQuery=normalizedQuery.replace(/\D/g,'');
   const digitsText=text.replace(/\D/g,'')+' '+String(Number(item.valor)||0).replace(/\D/g,'');
   if(!text.includes(normalizedQuery)&&!(digitsQuery.length>0&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}
function filterIncomeEntriesByCriteria(list,options={}){
 const {query='',filter='all',decodeCategory,money,searchText}=options;
 const normalizedQuery=searchText(query);
 return list.filter(item=>{
  if(item.tipo!=='Entrada')return false;
  if(filter==='pending'&&item.pago)return false;
  if(filter==='received'&&!item.pago)return false;
  if(normalizedQuery){
   const category=decodeCategory(item.categoria);
   const state=item.pago?'recebida recebidas recebido recebidos pago paga':'a receber pendente pendentes em aberto';
   const searchable=[category.description,item.pessoa,'entrada receita renda',state,money(item.valor)].map(searchText).join(' ');
   const digitsQuery=normalizedQuery.replace(/\D/g,'');
   const digitsText=searchable.replace(/\D/g,'');
   if(!searchable.includes(normalizedQuery)&&!(digitsQuery&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}
