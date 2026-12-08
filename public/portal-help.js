/* Paint Masters Customer Portal: Backorders, Report a problem, Ask my salesman. Server side is src/help.js. */
var BO={data:null,busy:false},HP={data:null,busy:false,kind:'ask',topic:'',ref:'',text:'',photo:'',msg:'',sending:false};

/* ---------- Backorders ---------- */
function boLoad(){if(BO.busy)return;BO.busy=true;fetch('/api/backorders',{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();}).then(function(j){BO.busy=false;if(j){BO.data=j;if(TAB==='bo')draw();}}).catch(function(){BO.busy=false;});}
function boDate(iso){if(!iso)return '';var d=new Date(iso);return isNaN(d)?'':d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
function vBO(){if(!BO.data){boLoad();return '<div class="card mut">Loading your backorders...</div>';}
  var L=BO.data.lines||[],h='<div class="row" style="margin:4px 0 12px"><h2 style="margin:0;font-weight:900">Backorders</h2><span class="sp"></span><span class="mut">'+(BO.data.as_of?'From the Paint Masters list of '+boDate(BO.data.as_of):'')+'</span><button class="btn sm line" onclick="BO.data=null;draw()">Refresh</button></div>';
  if(BO.data.note)return h+'<div class="msg warn">The backorder list is not available right now. Call your Paint Masters store if you need to check on an item.</div>';
  if(!L.length)return h+'<div class="card"><b>Nothing on backorder.</b><div class="mut" style="margin-top:4px">Paint Masters does not show any open backorders for you. The list is updated each weekday morning.</div></div>';
  h+='<div class="card" style="padding:0;overflow:auto"><table><tr><th>Item</th><th class="r">Qty</th><th>On backorder since</th><th>Work order</th><th></th></tr>'+L.map(function(l){return '<tr><td class="code">'+e(l.code)+'</td><td class="r"><b>'+(l.qty==null?'':l.qty)+'</b></td><td>'+e(l.flagged||'')+(l.days!=null?' <span class="mut">('+l.days+' day'+(l.days===1?'':'s')+')</span>':'')+'</td><td>'+(l.wo?'WO '+e(l.wo):'')+'</td><td class="mut">'+(l.transfer?'Coming from another Paint Masters store':'')+'</td></tr>';}).join('')+'</table></div>';
  h+='<p class="mut">The list is updated each weekday morning. Question about one of these? <a href="#" onclick="HP.kind=\'ask\';HP.topic=\'Other\';HP.text=\'About my backorder: \';TAB=\'help\';draw();return false">Ask your salesman</a>.</p>';
  return h;}

/* ---------- Help: report a problem, ask my salesman, my requests ---------- */
function hpLoad(){if(HP.busy)return;HP.busy=true;fetch('/api/requests',{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();}).then(function(j){HP.busy=false;if(j){HP.data=j;if(TAB==='help')draw();}}).catch(function(){HP.busy=false;});}
function hpProblem(ref){HP.kind='problem';HP.topic='';HP.ref=ref||'';HP.text='';HP.photo='';HP.msg='';TAB='help';draw();window.scrollTo(0,0);return false;}
function hpKeep(){var t=document.getElementById('hpt');if(t)HP.text=t.value;var r=document.getElementById('hpr');if(r)HP.ref=r.value;}
function hpKind(k){hpKeep();HP.kind=k;HP.topic='';HP.msg='';draw();}
function hpTopic(t){hpKeep();HP.topic=t;draw();var x=document.getElementById('hpt');if(x)x.focus();}
function hpPhoto(inp){var f=inp.files&&inp.files[0];if(!f)return;hpKeep();var rd=new FileReader();rd.onload=function(){var im=new Image();im.onload=function(){var m=1280,w=im.width,h=im.height,k=Math.min(1,m/Math.max(w,h));var c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);HP.photo=c.toDataURL('image/jpeg',0.72);draw();};im.onerror=function(){HP.msg='<div class="msg err">That photo could not be read. Try another one.</div>';draw();};im.src=rd.result;};rd.readAsDataURL(f);}
function hpSend(){hpKeep();if(HP.sending)return;var by=(document.getElementById('hpb').value||'').trim();
  if(!HP.topic){HP.msg='<div class="msg err">Pick one of the buttons first.</div>';draw();return;}
  HP.sending=true;draw();
  post('/api/request',{kind:HP.kind,topic:HP.topic,text:HP.text,order_ref:HP.kind==='problem'?HP.ref:'',by:by,photo:HP.photo}).then(function(j){HP.sending=false;
    if(j.error){HP.msg='<div class="msg err">'+e(j.error)+'</div>';draw();return;}
    HP.msg='<div class="msg '+(j.warn?'warn':'ok')+'">'+(j.warn?e(j.warn):'Sent to '+e(j.to)+'. You can follow it below.')+'</div>';HP.text='';HP.photo='';HP.ref='';HP.topic='';HP.data=null;draw();
  }).catch(function(){HP.sending=false;HP.msg='<div class="msg err">Not sent. Check your connection and try again.</div>';draw();});}
function vHelp(){if(!HP.data){hpLoad();return '<div class="card mut">Loading...</div>';}
  var Dd=HP.data,prob=HP.kind==='problem',topics=prob?Dd.problem_topics:Dd.ask_topics;
  var h='<div class="hseg" style="margin-top:4px"><button class="'+(prob?'':'on')+'" onclick="hpKind(\'ask\')">Ask my salesman</button><button class="'+(prob?'on':'')+'" onclick="hpKind(\'problem\')">Report a delivery problem</button></div>';
  h+='<div class="card"><h2 style="margin:0 0 4px;font-weight:900">'+(prob?'Report a delivery problem':'Ask my salesman')+'</h2><div class="mut">'+(prob?'This goes to Paint Masters '+e(Dd.store)+'. They will get back to you, and you can follow it below.':(Dd.salesman?'This goes to '+e(Dd.salesman)+', your Paint Masters salesman.':'This goes to Paint Masters '+e(Dd.store)+'.'))+'</div>'+(HP.msg||'');
  h+='<div class="lbl" style="margin-top:14px">'+(prob?'What is wrong?':'What do you need?')+'</div><div class="hseg">'+topics.map(function(t){return '<button class="'+(HP.topic===t?'on':'')+'" onclick="hpTopic(\''+t+'\')">'+e(t)+'</button>';}).join('')+'</div>';
  if(prob)h+='<div class="lbl">Which order?</div><input id="hpr" value="'+e(HP.ref)+'" placeholder="Order, invoice or PO number, if you know it" style="width:100%;margin:6px 0 12px">';
  h+='<div class="lbl">'+(prob?'Tell us what happened':'Your question or request')+'</div><textarea id="hpt" class="big" maxlength="1500" style="margin:6px 0 12px" placeholder="'+(prob?'Which item, how many, and what is wrong with it':'Type it here')+'">'+e(HP.text)+'</textarea>';
  h+='<div class="row"><div><span class="lbl">Your name</span><br><input id="hpb" value="'+e(ls('cpname'))+'" placeholder="Your name" oninput="ls(\'cpname\',this.value)"></div>';
  if(prob)h+='<div><span class="lbl">Photo (optional)</span><br><input type="file" accept="image/*" onchange="hpPhoto(this)" style="max-width:230px">'+(HP.photo?' <img src="'+HP.photo+'" alt="" style="height:44px;border-radius:6px;vertical-align:middle"> <a href="#" onclick="hpKeep();HP.photo=\'\';draw();return false">remove</a>':'')+'</div>';
  h+='<span class="sp"></span><button class="btn" onclick="hpSend()" '+(HP.sending?'disabled':'')+'>'+(HP.sending?'Sending...':'Send')+'</button></div></div>';HP.msg='';
  var R=Dd.requests||[];
  h+='<h2 style="margin:22px 0 12px;font-weight:900">My requests</h2>';
  if(!R.length)return h+'<div class="card mut">Nothing sent yet.</div>';
  h+='<div class="card">'+R.map(function(r){var c=r.status==='Done'?' d':r.status==='Being handled'?' h':'';
    return '<div class="rq"><div class="row"><div style="flex:1;min-width:0"><b>'+(r.kind==='problem'?'Delivery problem':'Request')+': '+e(r.topic)+'</b>'+(r.order_ref?' <span class="mut">'+e(r.order_ref)+'</span>':'')+'<div style="white-space:pre-wrap">'+e(r.text)+'</div><div class="mut">'+when(r.at)+' &middot; '+e(r.by_name)+' &middot; sent to '+e(r.sent_to||'Paint Masters')+(r.has_photo?' &middot; photo attached':'')+'</div></div><span class="rqs'+c+'">'+e(r.status)+'</span></div>'+(r.note?'<div class="rqn"><b>Paint Masters:</b> '+e(r.note)+'</div>':'')+'</div>';}).join('')+'</div>';
  return h;}
setInterval(function(){if(TAB==='help'&&!document.hidden&&!HP.sending){var a=document.activeElement;if(a&&(a.id==='hpt'||a.id==='hpr'||a.id==='hpb'))return;hpKeep();HP.busy=false;fetch('/api/requests',{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(j&&TAB==='help'){var b=document.activeElement;if(b&&(b.id==='hpt'||b.id==='hpr'||b.id==='hpb'))return;hpKeep();HP.data=j;draw();}}).catch(function(){});}},90000);
