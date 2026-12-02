(function installUIBridge(){
 const bridge={
  profile:window.__appProfile||'desktop',
  handlers:Object.create(null),
  registered:false,
  initializing:false,
  pending:{render:false,view:null,feedback:[]},

  _call(name,...args){
   const handler=this.handlers[name];
   if(typeof handler!=='function')return undefined;
   try{return handler(...args);}
   catch(error){
    console.error('[uiBridge:'+name+']',error);
    return undefined;
   }
  },

  register(profile,handlers){
   this.profile=profile==='mobile'||profile==='desktop'?profile:(window.__appProfile||'desktop');
   this.handlers=Object.assign(Object.create(null),handlers||{});
   this.registered=true;
   this.initializing=true;
   try{
    this._call('applyPrivacy');
    if(this.pending.view!==null){
     const pendingView=this.pending.view;
     this.pending.view=null;
     this._call('switchView',pendingView,{silent:true});
    }
   }finally{
    this.initializing=false;
   }

   if(this.pending.render){
    this.pending.render=false;
    this.render();
   }

   const queuedFeedback=this.pending.feedback.splice(0);
   queuedFeedback.forEach(([kind,data])=>this.feedback(kind,data));
   return this;
  },

  notify(eventName,payload){
   if(!this.registered||this.initializing){
    this.pending.render=true;
    return;
   }
   if(typeof this.handlers.onStateChange==='function'){
    this._call('onStateChange',eventName,payload);
   }else{
    this.render(payload);
   }
  },

  render(payload){
   if(!this.registered||this.initializing||typeof this.handlers.render!=='function'){
    this.pending.render=true;
    return;
   }
   this._call('render',payload);
  },

  switchView(viewName,payload){
   if(!this.registered||this.initializing||typeof this.handlers.switchView!=='function'){
    this.pending.view=viewName;
    return;
   }
   this._call('switchView',viewName,payload);
  },

  feedback(kind,data){
   if(!this.registered||typeof this.handlers.feedback!=='function'){
    this.pending.feedback.push([kind,data]);
    if(this.pending.feedback.length>20)this.pending.feedback.shift();
    return;
   }
   this._call('feedback',kind,data||{});
  },

  confirm(options){
   const message=typeof options==='string'?options:String(options&&options.message||'');
   if(!this.registered||typeof this.handlers.confirm!=='function'){
    try{return Promise.resolve(window.confirm(message));}
    catch(error){console.error('[uiBridge:confirm]',error);return Promise.resolve(false);}
   }
   try{
    return Promise.resolve(this.handlers.confirm(message)).then(Boolean, error=>{
     console.error('[uiBridge:confirm]',error);
     return false;
    });
   }catch(error){
    console.error('[uiBridge:confirm]',error);
    return Promise.resolve(false);
   }
  }
 };

 window.__uiBridge=bridge;
})();

