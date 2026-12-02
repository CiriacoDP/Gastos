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

const APP_UI_PROFILE=(()=>{
 const declared=window.__appProfile;
 const profile=declared==='mobile'||declared==='desktop'
  ?declared
  :(window.matchMedia('(max-width:979px), (hover:none) and (pointer:coarse)').matches?'mobile':'desktop');
 window.__appProfile=profile;
 return profile;
})();
const isMobileOverview=()=>APP_UI_PROFILE==='mobile';
const $=id=>{
 const mobile=APP_UI_PROFILE==='mobile'?document.getElementById('mobile-'+id):null;
 return mobile||document.getElementById(id);
};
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
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum=a=>a.reduce((s,x)=>s+Number(x.valor||0),0);

function monthLabel(m){
 const [y,mo]=m.split('-').map(Number);
 const s=new Date(y,mo-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
 return s.charAt(0).toUpperCase()+s.slice(1);
}

let pendingDeferredCheckMonth='';
function shiftMonth(d){
 const [y,mo]=month.split('-').map(Number);
 const dt=new Date(y,mo-1+d,1);
 month=`${dt.getFullYear()}-${pad(dt.getMonth()+1)}`;
 pendingDeferredCheckMonth=month;
 saveCurrentMonth();
 entries=[];
  load();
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

function entryFingerprint(item){
 return JSON.stringify([String(item.id),item.mes,item.pessoa,item.tipo,item.categoria,item.categoriaDespesa||'',Number(item.valor),!!item.pago]);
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
