/* Scanner de pagamentos — layout único (câmera em aparelhos móveis). */
window.initPaymentScanner=function(){
// Scanner de QR Pix e código de barras de boleto.
let paymentScannerControls=null,paymentScannerReader=null,paymentScannerOpening=false,zxingLoadPromise=null;
function loadZXingLibrary(){
 if(window.ZXing?.BrowserMultiFormatReader)return Promise.resolve(window.ZXing);
 if(zxingLoadPromise)return zxingLoadPromise;
 zxingLoadPromise=new Promise((resolve,reject)=>{
  const sources=[
   'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js',
   'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js'
  ];
  let index=0;
  const loadNext=()=>{
   if(window.ZXing?.BrowserMultiFormatReader){resolve(window.ZXing);return;}
   if(index>=sources.length){reject(new Error('Não consegui carregar o leitor. Confira sua conexão com a internet.'));return;}
   const script=document.createElement('script');
   script.id='zxingPaymentLibrary';
   script.src=sources[index++];
   script.async=true;
   script.onload=()=>window.ZXing?.BrowserMultiFormatReader?resolve(window.ZXing):loadNext();
   script.onerror=loadNext;
   document.head.appendChild(script);
  };
  loadNext();
 });
 return zxingLoadPromise;
}
function boletoMod10(field){
 let sum=0,weight=2;
 for(let i=field.length-1;i>=0;i--){
  const product=Number(field[i])*weight;
  sum+=Math.floor(product/10)+(product%10);
  weight=weight===2?1:2;
 }
 return String((10-(sum%10))%10);
}
function boletoBarcodeToLine(value){
 const digits=String(value||'').replace(/\D/g,'');
 if(digits.length!==44)return String(value||'').trim();
 const field1=digits.slice(0,4)+digits.slice(19,24);
 const field2=digits.slice(24,34);
 const field3=digits.slice(34,44);
 return field1+boletoMod10(field1)+field2+boletoMod10(field2)+field3+boletoMod10(field3)+digits.slice(4,5)+digits.slice(5,19);
}
function parsePixPayload(payload){
 const source=String(payload||'').trim();
 const readFields=value=>{
  const fields={};
  let offset=0;
  while(offset<value.length){
   if(offset+4>value.length)return null;
   const tag=value.slice(offset,offset+2);
   const sizeText=value.slice(offset+2,offset+4);
   if(!/^\d{2}$/.test(tag)||!/^\d{2}$/.test(sizeText))return null;
   const size=Number(sizeText);
   offset+=4;
   if(offset+size>value.length)return null;
   fields[tag]=value.slice(offset,offset+size);
   offset+=size;
  }
  return fields;
 };
 const fields=readFields(source);
 if(!fields||fields['00']!=='01'||fields['53']!=='986'||fields['58']!=='BR')return null;
 let pixAccount=false;
 for(let id=26;id<=51;id++){
  const account=readFields(fields[String(id).padStart(2,'0')]||'');
  if(account&&String(account['00']||'').toLowerCase()==='br.gov.bcb.pix'){pixAccount=true;break;}
 }
 if(!pixAccount)return null;
 const amountText=fields['54']||'';
 const amount=/^\d+(?:\.\d{1,2})?$/.test(amountText)?Number(amountText):0;
 const merchant=String(fields['59']||'').trim();
 return {amount:Number.isFinite(amount)&&amount>0?amount:null,merchant:merchant||''};
}

function boletoMod11Digit(digits,skipIndex){
 let sum=0,weight=2;
 for(let i=digits.length-1;i>=0;i--){
  if(i===skipIndex)continue;
  sum+=Number(digits[i])*weight;
  weight=weight===9?2:weight+1;
 }
 const dv=11-(sum%11);
 return dv===0||dv===10||dv===11?1:dv;
}
function boletoDueDate(factor){
 if(!factor||factor<1000)return null;
 const day=86400000;
 const oldCycle=Date.UTC(1997,9,7)+factor*day;
 const newCycle=Date.UTC(2025,1,22)+(factor-1000)*day;
 const chosen=Math.abs(oldCycle-Date.now())<=Math.abs(newCycle-Date.now())?oldCycle:newCycle;
 const d=new Date(chosen);
 const iso=d.toISOString().slice(0,10);
 return {iso:iso,month:iso.slice(0,7),label:iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)};
}
function parseBoletoCode(value){
 const digits=String(value||'').replace(/\D/g,'');
 // Boleto bancário: código de barras (44) ou linha digitável (47).
 if((digits.length===44||digits.length===47)&&digits[0]!=='8'){
  let barcode=digits;
  if(digits.length===47){
   const fields=[digits.slice(0,9),digits.slice(10,20),digits.slice(21,31)];
   const dvs=[digits[9],digits[20],digits[31]];
   if(fields.some((f,i)=>boletoMod10(f)!==dvs[i]))return null;
   barcode=digits.slice(0,4)+digits[32]+digits.slice(33,47)+digits.slice(4,9)+digits.slice(10,20)+digits.slice(21,31);
  }
  if(boletoMod11Digit(barcode,4)!==Number(barcode[4]))return null;
  const amountCents=Number(barcode.slice(9,19));
  return {kind:'BOLETO',amount:amountCents>0?amountCents/100:null,merchant:'',due:boletoDueDate(Number(barcode.slice(5,9)))};
 }
 // Arrecadação/concessionária: código de barras (44, começa com 8) ou linha digitável (48).
 if(digits[0]==='8'&&(digits.length===44||digits.length===48)){
  let barcode=digits;
  const valueType=Number(digits[2]);
  const mod10=valueType===6||valueType===7;
  if(digits.length===48){
   const segments=[digits.slice(0,11),digits.slice(12,23),digits.slice(24,35),digits.slice(36,47)];
   const dvs=[digits[11],digits[23],digits[35],digits[47]];
   const valid=segments.every((seg,i)=>mod10?boletoMod10(seg)===dvs[i]:boletoMod11Digit(seg,-1)===Number(dvs[i]));
   if(!valid)return null;
   barcode=segments.join('');
  }else{
   const dv=mod10?boletoMod10(barcode.slice(0,3)+barcode.slice(4)):null;
   if(mod10&&dv!==barcode[3])return null;
   if(!mod10&&boletoMod11Digit(barcode,3)!==Number(barcode[3]))return null;
  }
  const amountCents=Number(barcode.slice(4,15));
  // Vencimento de arrecadação varia por concessionária: não inventar.
  return {kind:'BOLETO',amount:(valueType===6||valueType===7)&&amountCents>0?amountCents/100:null,merchant:'',due:null};
 }
 return null;
}
function parsePaymentCode(value){
 const raw=String(value||'').trim();
 if(!raw)return null;
 // Espaços fazem parte dos campos do Pix (nome/cidade): tentar como veio antes de compactar.
 const pix=parsePixPayload(raw)||parsePixPayload(raw.replace(/[\r\n\t]+/g,''))||parsePixPayload(raw.replace(/\s+/g,''));
 if(pix)return {kind:'PIX',amount:pix.amount,merchant:pix.merchant||'',due:null};
 return parseBoletoCode(raw);
}
function canAutofill(field){
 return !!field&&(!String(field.value||'').trim()||field.value===field.dataset.quickAutofill);
}
function setAutofill(field,value){
 if(!field||value==null||value==='')return false;
 field.value=value;
 field.dataset.quickAutofill=String(value);
 return true;
}
function applyPaymentCode(code,fromScan){
 const input=$('paymentCodeInput');
 const raw=String(code==null?(input?input.value:''):code).trim();
 const hint=$('payParsedHint'),status=$('paymentCodeStatus'),kindBadge=$('paymentCodeKind');
 if(!raw){
  if(kindBadge)kindBadge.textContent='Sem código';
  if(status)status.textContent='Nenhum código salvo nesta conta.';
  if(hint)hint.hidden=true;
  return null;
 }
 const parsed=parsePaymentCode(raw);
 if(!parsed){
  if(kindBadge)kindBadge.textContent='Código';
  if(status)status.textContent='Código salvo nesta conta.';
  if(hint){hint.hidden=false;hint.textContent='Não consegui identificar valor ou vencimento nesse código. Confira os campos e salve.';}
  return null;
 }
 if(kindBadge)kindBadge.textContent=parsed.kind==='BOLETO'?'Boleto':'Pix';
 const parts=[];
 if(parsed.amount!==null){
  parts.push(money(parsed.amount));
  if(canAutofill($('amount')))setAutofill($('amount'),formatAmountField(parsed.amount));
 }
 if(parsed.merchant){
  parts.push(parsed.merchant);
  if(canAutofill($('description'))){
   setAutofill($('description'),parsed.merchant.slice(0,90));
   $('description').dispatchEvent(new Event('input',{bubbles:true}));
  }
 }
 if(parsed.due){
  parts.push('vence '+parsed.due.label);
  const monthField=$('fMonth');
  // O mês aberto é só o padrão: o vencimento do boleto manda, salvo edição manual para outro mês.
  if(monthField&&(canAutofill(monthField)||monthField.value===month))setAutofill(monthField,parsed.due.month);
 }
 if(status)status.textContent=(fromScan?'Código lido. ':'Código identificado. ')+'Confira nome e categoria e salve.';
 if(hint){
  hint.hidden=!parts.length;
  hint.textContent=parts.length?((parsed.kind==='BOLETO'?'Boleto: ':'Pix: ')+parts.join(' · ')):'';
 }
 return parsed;
}
window.__paymentCodeParser={parsePaymentCode:parsePaymentCode,parsePixPayload:parsePixPayload,parseBoletoCode:parseBoletoCode};
window.applyPaymentCode=applyPaymentCode;

function closePaymentScanner(){
 const video=$('paymentScannerVideo');
 const torchTrack=video.srcObject?.getVideoTracks?.()[0];
 if(paymentScannerTorchOn&&torchTrack?.applyConstraints)torchTrack.applyConstraints({advanced:[{torch:false}]}).catch(()=>{});
 paymentScannerTorchOn=false;
 updatePaymentScannerTorchAvailability();
 try{paymentScannerControls?.stop();}catch(error){}
 paymentScannerControls=null;
 try{paymentScannerReader?.reset();}catch(error){}
 paymentScannerReader=null;
 const stream=video.srcObject;
 if(stream?.getTracks)stream.getTracks().forEach(track=>{try{track.stop();}catch(error){}});
 try{video.pause();}catch(error){}
 video.srcObject=null;
 $('paymentScanner').classList.remove('open');
 $('paymentScanner').hidden=true;
 paymentScannerOpening=false;
 paymentScannerResultHandled=false;
}
function isMobileScannerDevice(){
 if(typeof navigator.userAgentData?.mobile==='boolean')return navigator.userAgentData.mobile;
 const ua=navigator.userAgent||'';
 return /Android|iPhone|iPad|iPod|Mobile/i.test(ua)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}
const paymentScannerAvailable=!!$('paymentScanner')&&isMobileScannerDevice();
if(!paymentScannerAvailable){
 const scanButton=$('scanPaymentBtn');
 if(scanButton)scanButton.hidden=true;
 const paymentHelp=$('paymentCodeHelp');
 if(paymentHelp)paymentHelp.textContent='Digite ou cole o código Pix ou do boleto no campo abaixo. A leitura pela câmera está disponível em celulares.';
}
let paymentScannerTorchOn=false;
function updatePaymentScannerTorchAvailability(){
 paymentScannerTorchOn=false;
 const button=$('paymentScannerTorch');
 button.disabled=false;
 button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.2 2.8 5.5 13h5.7l-.5 8.2L18.5 10h-5.7l.4-7.2Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" stroke-width="1.2"/></svg><span>Flash</span>';
 button.setAttribute('aria-label','Ligar flash');
 button.setAttribute('title','Ligar flash');
 button.setAttribute('aria-pressed','false');
}
if(paymentScannerAvailable){
$('paymentScannerTorch').addEventListener('click',async()=>{
 const track=$('paymentScannerVideo').srcObject?.getVideoTracks?.()[0];
 if(!track||!track.applyConstraints){toast('O flash não está disponível nesta câmera.',true);return;}
 const nextState=!paymentScannerTorchOn;
 try{
  await track.applyConstraints({advanced:[{torch:nextState}]});
  paymentScannerTorchOn=nextState;
  $('paymentScannerTorch').innerHTML=(nextState?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.2 2.8 5.5 13h5.7l-.5 8.2L18.5 10h-5.7l.4-7.2Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" stroke-width="1.2"/></svg><span>Desligar</span>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.2 2.8 5.5 13h5.7l-.5 8.2L18.5 10h-5.7l.4-7.2Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" stroke-width="1.2"/></svg><span>Flash</span>');
  $('paymentScannerTorch').setAttribute('aria-label',nextState?'Desligar flash':'Ligar flash');
  $('paymentScannerTorch').setAttribute('title',nextState?'Desligar flash':'Ligar flash');
  $('paymentScannerTorch').setAttribute('aria-pressed',String(nextState));
 }catch(error){toast('O flash não está disponível nesta câmera.',true);}
});
}

let paymentScannerResultHandled=false;
async function handlePaymentScannerResult(result,ZXing){
 if(!result||paymentScannerResultHandled||$('paymentScanner').hidden)return;
 const raw=String(result.getText()||'').trim();
 if(!raw)return;
 paymentScannerResultHandled=true;
 const isQr=result.getBarcodeFormat()===ZXing.BarcodeFormat.QR_CODE;
 const savedCode=isQr?raw:boletoBarcodeToLine(raw);
 $('paymentCodeInput').value=savedCode;
 closePaymentScanner();
 applyPaymentCode(savedCode,true);
 toast('Código lido. Confira e salve.');
}
async function startPaymentScanner(){
 if(!paymentScannerAvailable){
  toast('A leitura pela câmera está disponível em celulares. No computador, digite ou cole o código de pagamento.');
  return;
 }
 if(paymentScannerOpening)return;
 paymentScannerOpening=true;
 paymentScannerResultHandled=false;
 const video=$('paymentScannerVideo');
 const scannerOverlay=$('paymentScanner');
 scannerOverlay.hidden=false;
 scannerOverlay.classList.add('open');
 $('paymentScannerStatus').textContent='Preparando a câmera traseira…';
 video.muted=true;
 video.autoplay=true;
 video.playsInline=true;
 video.setAttribute('playsinline','');
 try{
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
   throw new Error('O iPhone só libera a câmera em uma conexão HTTPS. Abra o Meu Dinheiro pelo endereço seguro no Safari.');
  }
  const ZXing=await loadZXingLibrary();
  // Sem limitar formatos: tenta QR Code e todos os padrões de código de barras suportados.
  paymentScannerReader=new ZXing.BrowserMultiFormatReader();
  $('paymentScannerStatus').textContent='Solicitando permissão para usar a câmera traseira…';

  // Usa apenas uma inicialização. O Safari não deve abrir uma segunda captura se a primeira falhar.
  // Restrições mínimas deixam o iOS escolher a melhor resolução e o foco disponíveis.
  const controls=await paymentScannerReader.decodeFromConstraints(
   {audio:false,video:{facingMode:{ideal:'environment'}}},
   video,
   (result,error,activeControls)=>{
    if(activeControls&&!paymentScannerControls)paymentScannerControls=activeControls;
    if(result){
     handlePaymentScannerResult(result,ZXing);
     return;
    }
    // Ausência de código em um quadro é normal; erros reais ficam visíveis sem reiniciar a câmera.
    if(error&&!['NotFoundException','ChecksumException','FormatException'].includes(error.name)&&!$('paymentScanner').hidden){
     $('paymentScannerStatus').textContent='Câmera ativa. Mantenha o código bem enquadrado e ajuste a distância.';
    }
   }
  );
  if(paymentScannerResultHandled){
   try{controls.stop();}catch(error){}
   return;
  }
  if(!paymentScannerControls)paymentScannerControls=controls;
  try{await video.play();}catch(e){}
  updatePaymentScannerTorchAvailability();
  paymentScannerOpening=false;
  $('paymentScannerStatus').textContent='Aponte a câmera traseira para o QR Code Pix ou código de barras do boleto.';
 }catch(error){
  paymentScannerOpening=false;
  zxingLoadPromise=null;
  try{paymentScannerControls?.stop();}catch(e){}
  paymentScannerControls=null;
  try{paymentScannerReader?.reset();}catch(e){}
  paymentScannerReader=null;
  const failedStream=video.srcObject;
  if(failedStream?.getTracks)failedStream.getTracks().forEach(track=>{try{track.stop();}catch(e){}});
  try{video.pause();}catch(e){}
  video.srcObject=null;
  const message=error?.name==='NotAllowedError'
   ?'O iPhone bloqueou o acesso à câmera. Permita a câmera para o Safari nos Ajustes do iPhone e tente novamente.'
   :error?.name==='NotFoundError'
    ?'Não encontrei uma câmera disponível neste aparelho.'
    :error?.name==='NotReadableError'
     ?'A câmera está sendo usada por outro aplicativo. Feche-o e tente novamente.'
     :(error.message||'Não foi possível iniciar a leitura da câmera.');
  // Mantém a tela do scanner visível com o aviso e a opção de colar o código.
  $('paymentScannerStatus').textContent=message+' Você pode colar o código manualmente.';
  toast(message,true);
 }
}
$('paymentScannerPaste')?.addEventListener('click',()=>{
 closePaymentScanner();
 setTimeout(()=>{
  $('paymentPanel')?.scrollIntoView({block:'center',behavior:'smooth'});
  $('paymentCodeInput')?.focus();
 },80);
});
if(paymentScannerAvailable){
$('scanPaymentBtn').addEventListener('click',startPaymentScanner);
$('closePaymentScanner').addEventListener('click',closePaymentScanner);
$('paymentScanner').addEventListener('click',event=>{if(event.target===$('paymentScanner'))closePaymentScanner();});
}
/* Colar o código preenche do mesmo jeito que escanear (valor, nome do Pix, vencimento do boleto). */
$('paymentCodeInput')?.addEventListener('input',()=>applyPaymentCode());
['amount','description','fMonth'].forEach(id=>{
 const field=$(id);
 field?.addEventListener('input',()=>{if(field.value!==field.dataset.quickAutofill)delete field.dataset.quickAutofill;});
});
window.startQuickExpense=function(){
 const monthField=$('fMonth');
 if(monthField)monthField.dataset.quickAutofill=monthField.value;
 if(paymentScannerAvailable){startPaymentScanner();return;}
 toast('Sem câmera aqui: cole o código Pix ou do boleto que eu preencho o resto.');
 setTimeout(()=>{
  $('paymentPanel')?.scrollIntoView({block:'center',behavior:'smooth'});
  $('paymentCodeInput')?.focus();
 },80);
};
 document.addEventListener('keydown',event=>{const overlay=$('paymentScanner');if(event.key==='Escape'&&overlay&&!overlay.hidden)closePaymentScanner();});
};
