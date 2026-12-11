/* Meu dinheiro — redesign: botão de voz e gestão de categorias.
   Reaproveita as funções reais da main (startVoiceEntry, decodeCategory,
   encodeCategory, sendRawSave, load). Backend continua sendo a URL externa
   do Google Apps Script configurada em Ajustes; nada aqui muda a sincronização. */
(function(){
  'use strict';
  var CUSTOM_KEY='meuDinheiro.customCategories.v1';
  function customCategories(){
    try{var v=JSON.parse(localStorage.getItem(CUSTOM_KEY)||'[]');
      return Array.isArray(v)?v.filter(function(x){return x&&x.key&&x.label;}):[];
    }catch(e){return [];}
  }
  function saveCustom(list){try{localStorage.setItem(CUSTOM_KEY,JSON.stringify(list));}catch(e){}}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function notify(msg,err){if(typeof toast==='function')toast(msg,!!err);}

  /* --- Voz: botão no formulário, usando o reconhecimento já existente --- */
  function addVoiceButton(){
    var form=document.getElementById('entryForm');
    if(!form||document.getElementById('voiceEntryBtn'))return;
    var btn=document.createElement('button');
    btn.type='button';btn.id='voiceEntryBtn';btn.className='voice-entry-btn';
    btn.textContent='🎙 Lançar por voz';
    btn.setAttribute('aria-label','Lançar por voz');
    btn.addEventListener('click',function(){
      if(typeof startVoiceEntry==='function')startVoiceEntry();
      else notify('Reconhecimento de voz indisponível neste navegador.',true);
    });
    var desc=document.getElementById('description');
    var anchor=desc?desc.closest('.cell, label, .group'):null;
    if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(btn,anchor.nextSibling);
    else form.insertBefore(btn,form.firstChild);
  }

  /* --- Categorias personalizadas entram no seletor do formulário --- */
  function syncCategorySelect(){
    var sel=document.getElementById('expenseCategory');
    if(!sel)return;
    customCategories().forEach(function(c){
      if(!sel.querySelector('option[value="'+c.key+'"]')){
        var o=document.createElement('option');o.value=c.key;o.textContent=c.label;sel.appendChild(o);
      }
    });
  }

  function allCategories(){
    var builtins=(typeof EXPENSE_CATEGORY_META==='object'&&EXPENSE_CATEGORY_META)
      ?Object.keys(EXPENSE_CATEGORY_META).map(function(k){
          return {key:k,label:EXPENSE_CATEGORY_META[k].label||k,custom:false};})
      :[];
    return builtins.concat(customCategories().map(function(c){
      return {key:c.key,label:c.label,custom:true};}));
  }
  function countInLoadedMonth(key){
    if(typeof entries==='undefined'||!Array.isArray(entries))return 0;
    return entries.filter(function(x){
      return x.tipo!=='Entrada'&&typeof decodeCategory==='function'&&
        (x.categoriaDespesa||decodeCategory(x.categoria).category)===key;
    }).length;
  }

  /* Reclassifica os lançamentos do mês carregado (sincroniza pela main). */
  async function reclassifyLoaded(fromKey,toKey){
    if(typeof entries==='undefined'||typeof decodeCategory!=='function'||
       typeof encodeCategory!=='function'||typeof sendRawSave!=='function')return 0;
    var targets=entries.filter(function(x){
      return x.tipo!=='Entrada'&&(x.categoriaDespesa||decodeCategory(x.categoria).category)===fromKey;});
    var done=0;
    for(var i=0;i<targets.length;i++){
      var item=targets[i],c=decodeCategory(item.categoria);
      var categoria=encodeCategory(c.description,c.nature||'Fixa',item.tipo,c.important,
        c.seriesId,c.seriesEnd,toKey,c.paymentCode,c.paymentKind,
        c.installmentStart,c.installmentCount);
      await sendRawSave(Object.assign({},item,{categoria:categoria,categoriaDespesa:toKey}),item);
      done++;
    }
    if(done&&typeof load==='function')await load();
    return done;
  }

  function renderCategories(card){
    var list=card.querySelector('.categories-list');
    list.innerHTML=allCategories().map(function(c){
      return '<div class="category-row" data-key="'+esc(c.key)+'">'+
        '<span class="cat-name">'+esc(c.label)+'</span>'+
        '<span class="cat-count">'+countInLoadedMonth(c.key)+' neste mês</span>'+
        '<button type="button" data-act="rename">Renomear</button>'+
        '<button type="button" data-act="delete">Excluir</button></div>';
    }).join('')||'<p>Nenhuma categoria.</p>';
  }

  function addCategoriesCard(){
    var home=document.getElementById('settingsHome');
    if(!home||document.getElementById('categoriesCard'))return;
    var card=document.createElement('section');
    card.id='categoriesCard';card.className='card categories-card';
    card.innerHTML='<h3>Categorias</h3>'+
      '<p>Adicione, renomeie ou exclua categorias. Renomear/excluir reclassifica '+
      'os lançamentos do mês carregado; excluir move para “Sem categoria”.</p>'+
      '<div class="categories-list"></div>'+
      '<div class="category-add"><input id="newCategoryName" type="text" '+
      'placeholder="Nova categoria" maxlength="40" aria-label="Nova categoria">'+
      '<button type="button" class="primary" id="addCategoryBtn">Adicionar</button></div>';
    home.appendChild(card);
    renderCategories(card);
    document.addEventListener('monthchange',function(){renderCategories(card);});

    card.querySelector('#addCategoryBtn').addEventListener('click',function(){
      var input=card.querySelector('#newCategoryName');
      var label=input.value.trim();if(!label)return;
      var key=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
        .replace(/[^A-Za-z]/g,'');
      if(!key){notify('Use letras no nome da categoria.',true);return;}
      key=key.charAt(0).toUpperCase()+key.slice(1);
      if(allCategories().some(function(c){return c.key===key;})){
        notify('Essa categoria já existe.',true);return;}
      var list=customCategories();list.push({key:key,label:label});saveCustom(list);
      input.value='';syncCategorySelect();renderCategories(card);
      notify('Categoria adicionada.');
    });

    card.querySelector('.categories-list').addEventListener('click',async function(ev){
      var btn=ev.target.closest('button[data-act]');if(!btn)return;
      var row=btn.closest('.category-row'),key=row&&row.dataset.key;if(!key)return;
      var cat=allCategories().find(function(c){return c.key===key;});
      if(btn.dataset.act==='rename'){
        var label=prompt('Novo nome da categoria:',cat?cat.label:key);
        if(!label||!label.trim())return;
        label=label.trim();
        if(cat&&cat.custom){
          var list=customCategories().map(function(c){
            return c.key===key?{key:key,label:label}:c;});
          saveCustom(list);syncCategorySelect();renderCategories(card);
          notify('Categoria renomeada.');return;
        }
        var newKey=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
          .replace(/[^A-Za-z]/g,'');
        if(!newKey){notify('Use letras no nome da categoria.',true);return;}
        newKey=newKey.charAt(0).toUpperCase()+newKey.slice(1);
        try{
          var n=await reclassifyLoaded(key,newKey);
          var customs=customCategories();
          if(!customs.some(function(c){return c.key===newKey;})){
            customs.push({key:newKey,label:label});saveCustom(customs);}
          syncCategorySelect();renderCategories(card);
          notify('Categoria renomeada. '+n+' lançamento(s) deste mês reclassificado(s).');
        }catch(e){notify('Não foi possível renomear: '+(e.message||e),true);}
      }else{
        if(!confirm('Excluir a categoria “'+(cat?cat.label:key)+
          '”? Os lançamentos deste mês vão para “Sem categoria”.'))return;
        try{
          var moved=await reclassifyLoaded(key,'');
          if(cat&&cat.custom)saveCustom(customCategories().filter(function(c){return c.key!==key;}));
          renderCategories(card);
          notify('Categoria excluída. '+moved+' lançamento(s) deste mês movido(s).');
        }catch(e){notify('Não foi possível excluir: '+(e.message||e),true);}
      }
    });
  }

  function init(){addVoiceButton();syncCategorySelect();addCategoriesCard();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
