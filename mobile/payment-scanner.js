/* Scanner e leitura de pagamentos: exclusivo do perfil mobile. */
window.initMobilePaymentScanner=function(){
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
  if(account&&account['00']==='br.gov.bcb.pix'){pixAccount=true;break;}
 }
 if(!pixAccount)return null;
 const amountText=fields['54']||'';
 const amount=/^\d+(?:\.\d{1,2})?$/.test(amountText)?Number(amountText):0;
 const merchant=String(fields['59']||'').trim();
 return {amount:Number.isFinite(amount)&&amount>0?amount:null,merchant:merchant||''};
}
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
 if(paymentHelp)paymentHelp.textContent='Digite ou cole o código Pix ou do boleto no campo abaixo. A leitura pela câmera está disponível no aplicativo mobile.';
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
function showPixInsertDialog(details){
 const overlay=$('appDialogOverlay');
 const title=$('appDialogTitle');
 const content=$('appDialogMessage');
 const actions=$('appDialogActions');
 if(appDialogResolver&&typeof window.finishMobileAppDialog==='function')window.finishMobileAppDialog(false);
 if(typeof window.prepareMobileAppDialog==='function')window.prepareMobileAppDialog();
 title.textContent='Dados encontrados';
 overlay.classList.add('pix-confirmation');
 content.replaceChildren();
 const intro=document.createElement('span');
 intro.className='pix-confirmation-intro';
 intro.textContent='Confira as informações identificadas no código Pix.';
 content.appendChild(intro);
 const detailsBox=document.createElement('div');
 detailsBox.className='pix-confirmation-details';
 if(details.amount!==null){
  const item=document.createElement('div');item.className='pix-confirmation-item';
  const label=document.createElement('span');label.textContent='Valor';
  const value=document.createElement('strong');value.textContent=money(details.amount);
  item.append(label,value);detailsBox.appendChild(item);
 }
 if(details.merchant){
  const item=document.createElement('div');item.className='pix-confirmation-item';
  const label=document.createElement('span');label.textContent='Recebedor';
  const value=document.createElement('strong');value.textContent=details.merchant;
  item.append(label,value);detailsBox.appendChild(item);
 }
 content.appendChild(detailsBox);
 const question=document.createElement('span');
 question.className='pix-confirmation-question';
 question.textContent='Deseja inserir esses dados no lançamento?';
 content.appendChild(question);
 const note=document.createElement('span');
 note.className='pix-confirmation-note';
 note.textContent='Os campos já preenchidos serão preservados.';
 content.appendChild(note);
 actions.replaceChildren();
 return new Promise(resolve=>{
  appDialogResolver=resolve;
  const finish=value=>{
   if(typeof window.finishMobileAppDialog==='function')window.finishMobileAppDialog(value);
  };
  const decline=document.createElement('button');
  decline.type='button';decline.className='app-dialog-cancel';decline.textContent='Não inserir';
  decline.addEventListener('click',()=>finish(false));
  actions.appendChild(decline);
  const accept=document.createElement('button');
  accept.type='button';accept.className='app-dialog-accept';accept.textContent='Inserir dados';
  accept.addEventListener('click',()=>finish(true));
  actions.appendChild(accept);
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('open'));
  accept.focus();
 });
}
async function handlePaymentScannerResult(result,ZXing){
 if(!result||paymentScannerResultHandled||$('paymentScanner').hidden)return;
 const raw=String(result.getText()||'').trim();
 if(!raw)return;
 paymentScannerResultHandled=true;
 const isQr=result.getBarcodeFormat()===ZXing.BarcodeFormat.QR_CODE;
 const savedCode=isQr?raw:boletoBarcodeToLine(raw);
 $('paymentCodeInput').value=savedCode;
 $('paymentCodeKind').textContent=isQr?'Pix':'Boleto';
 let pixDetails=null;
 if(isQr)pixDetails=parsePixPayload(raw);
 $('paymentCodeStatus').textContent='Código lido. Salve a conta para guardar.';
 closePaymentScanner();
 if(pixDetails&&(pixDetails.amount!==null||pixDetails.merchant)){
  const insert=await showPixInsertDialog(pixDetails);
  if(insert){
   if(pixDetails.amount!==null&&!String($('amount').value||'').trim())$('amount').value=formatAmountField(pixDetails.amount);
   if(pixDetails.merchant&&!String($('description').value||'').trim()){
    $('description').value=pixDetails.merchant.slice(0,90);
    $('description').dispatchEvent(new Event('input',{bubbles:true}));
   }
  }
 }
 toast('Código lido.');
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
 $('paymentScanner').hidden=false;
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
  updatePaymentScannerTorchAvailability();
  paymentScannerOpening=false;
  $('paymentScannerStatus').textContent='Aponte a câmera traseira para o QR Code Pix ou código de barras do boleto.';
 }catch(error){
  paymentScannerOpening=false;
  zxingLoadPromise=null;
  closePaymentScanner();
  const message=error?.name==='NotAllowedError'
   ?'O iPhone bloqueou o acesso à câmera. Permita a câmera para o Safari nos Ajustes do iPhone e tente novamente.'
   :error?.name==='NotFoundError'
    ?'Não encontrei uma câmera disponível neste aparelho.'
    :error?.name==='NotReadableError'
     ?'A câmera está sendo usada por outro aplicativo. Feche-o e tente novamente.'
     :(error.message||'Não foi possível iniciar a leitura da câmera.');
  toast(message,true);
 }
}
if(paymentScannerAvailable){
$('scanPaymentBtn').addEventListener('click',startPaymentScanner);
$('closePaymentScanner').addEventListener('click',closePaymentScanner);
$('paymentScanner').addEventListener('click',event=>{if(event.target===$('paymentScanner'))closePaymentScanner();});
}
 document.addEventListener('keydown',event=>{const overlay=$('paymentScanner');if(event.key==='Escape'&&overlay&&!overlay.hidden)closePaymentScanner();});
};
