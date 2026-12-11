/* Paint Masters Customer Portal: Cabinets, Painter's Ally, Classes. The product list (TKD and the pick rules) comes from /pa-catalog.js, which the portal reads from the employee app. */

/* ---------- shared ---------- */
var PA={data:null,busy:false,sub:'pick',prod:'8820',t:'',rh:'',job:'panel',wx:'',wxBusy:false,err:''},CB={data:null,busy:false,f:'',view:'pic'},CLS={data:null,busy:false};
try{var _s=JSON.parse(localStorage.getItem('pa_set')||'{}');if(_s.prod)PA.prod=_s.prod;if(_s.job)PA.job=_s.job;if(_s.sub)PA.sub=_s.sub;if(_s.by)PA.by=_s.by;}catch(x){}
function paSave(){try{localStorage.setItem('pa_set',JSON.stringify({prod:PA.prod,job:PA.job,sub:PA.sub,by:PA.by||''}));}catch(x){}}
function getJ(u){return fetch(u,{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();});}
function dShort(ms){if(!ms)return '';return new Date(ms).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}
function nq(n){return n==null||n===''?'':String(Math.round(n*100)/100);}

/* ---------- Cabinets ---------- */
function cbLoad(){if(CB.busy)return;CB.busy=true;getJ('/api/cabinets').then(function(j){CB.busy=false;if(j){CB.data=j;if(TAB==='cab')draw();}}).catch(function(){CB.busy=false;});}
function cbLow(b){return b.oh!=null&&b.par!=null&&b.oh<b.par;}
function vCabs(){if(!CB.data){cbLoad();return '<div class="card mut">Loading your cabinets...</div>';}
  var C=CB.data.cabs||[];if(!C.length)return '<div class="card mut">No Paint Masters cabinets are linked to this login yet. Call your Paint Masters store.</div>';
  var all=[];C.forEach(function(c){c.bins.forEach(function(b){all.push(b);});});
  var low=all.filter(cbLow).length,on=all.filter(function(b){return b.on>0;}).length;
  var h='<div class="kpis"><div class="kpi"><span class="lbl">Cabinets</span><b>'+C.length+'</b></div><div class="kpi"><span class="lbl">Items stocked</span><b>'+all.length+'</b></div><div class="kpi'+(low?' low':'')+'"><span class="lbl">Below par at last count</span><b>'+low+'</b></div><div class="kpi"><span class="lbl">On order now</span><b>'+on+'</b></div></div>';
  h+='<div class="card"><div class="row"><div><b style="font-size:19px">Your Paint Masters cabinets</b><div class="mut">Paint Masters counts and refills these for you. Par is the full amount each spot should hold.'+(CB.data.lastOrder?' Last refill order: '+dShort(CB.data.lastOrder)+'.':'')+' Need something sooner? Call your store.</div></div><span class="sp"></span><input id="cbf" placeholder="Find a part or item" value="'+e(CB.f)+'" oninput="CB.f=this.value;cbRows()" style="min-width:220px"><button class="btn sm line" onclick="CB.data=null;draw()">Refresh</button></div></div><div id="cbrows"></div>';
  return h;}
function cbPicTap(id,i){var b=window.cabPicBin&&cabPicBin(id,i),el=document.getElementById('cbd_'+id);if(!b||!el)return;
  el.innerHTML='<b>'+e(b.bin)+'</b> &middot; <b class="code">'+e(b.code)+'</b> '+e(b.item)+(b.unit?' ('+e(b.unit)+')':'')+'<br>Par <b>'+nq(b.par)+'</b> &middot; Last count <b>'+nq(b.oh)+'</b>'+(b.on?' &middot; On order <b>'+nq(b.on)+'</b>':'')+(cbLow(b)?' &middot; <span class="chip low">Below par</span>':'');}
function cbRows(){var el=document.getElementById('cbrows');if(!el||!CB.data)return;var f=(CB.f||'').toLowerCase(),h='';
  (CB.data.cabs||[]).forEach(function(c){var B=c.bins.filter(function(b){return !f||(b.code+' '+b.item+' '+b.bin).toLowerCase().indexOf(f)>=0;});if(f&&!B.length)return;
    var lo=c.bins.filter(cbLow).length;
    h+='<div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:16px 20px"><div><b style="font-size:19px">'+e(c.name||c.code)+'</b><div class="mut">'+e(c.code)+(c.type?' &middot; '+e(c.type):'')+' &middot; '+c.bins.length+' item'+(c.bins.length===1?'':'s')+' &middot; '+(c.counted?'last counted '+dShort(c.counted):'not counted yet')+'</div></div><span class="sp"></span>'+(lo?'<span class="chip low">'+lo+' below par</span>':(c.counted?'<span class="chip ok">Stocked</span>':''))+'</div>';
    /* Dec 11, 2026: picture of the cabinet (doors, center, shelves) from the bin codes; tap a spot for its numbers. A search shows the list. */
    var ci=(CB.data.cabs||[]).indexOf(c);
    h+='<div class="row" style="padding:0 20px 12px"><div class="seg" role="group" aria-label="How to show '+e(c.name||c.code)+'"><button class="'+(CB.view!=='list'&&!f?'on':'')+'" onclick="CB.view=\'pic\';CB.f=\'\';draw()">Picture</button><button class="'+(CB.view==='list'||f?'on':'')+'" onclick="CB.view=\'list\';cbRows()">List</button></div></div>';
    if(CB.view!=='list'&&!f&&window.cabPicture){h+='<div style="padding:0 20px 18px">'+cabPicture(c.bins,{id:'pcab'+ci,tap:'cbPicTap'})+'<div id="cbd_pcab'+ci+'" class="mut" aria-live="polite" style="margin-top:10px;font-size:15px">Tap a spot to see its item, par and last count.</div></div></div>';return;}
    h+='<div style="overflow-x:auto"><table><tr><th>Spot</th><th>Part #</th><th>Item</th><th>Unit</th><th class="r">Par</th><th class="r">Last count</th><th class="r">On order</th><th></th></tr>'+B.map(function(b){return '<tr><td class="mut" style="white-space:nowrap">'+e(b.bin)+'</td><td class="code">'+e(b.code)+'</td><td>'+e(b.item)+'</td><td class="mut">'+e(b.unit)+'</td><td class="r">'+nq(b.par)+'</td><td class="r"><b>'+nq(b.oh)+'</b></td><td class="r">'+(b.on?'<b>'+nq(b.on)+'</b>':'')+'</td><td>'+(b.on?'<span class="chip">On order</span>':cbLow(b)?'<span class="chip low">Below par</span>':b.oh==null?'<span class="chip unk">Not counted</span>':'<span class="chip ok">OK</span>')+'</td></tr>';}).join('')+'</table></div></div>';});
  el.innerHTML=h||'<div class="card mut">Nothing matches.</div>';}

/* ---------- Classes ---------- */
function vClasses(){if(!CLS.data){if(!CLS.busy){CLS.busy=true;getJ('/api/classes').then(function(j){CLS.busy=false;if(j){CLS.data=j;if(TAB==='cls')draw();}}).catch(function(){CLS.busy=false;});}return '<div class="card mut">Loading...</div>';}
  var L=CLS.data.links||[];
  return '<div class="card"><b style="font-size:19px">Training and classes</b><div class="mut">Classes from the brands on your shelf. Each link opens the maker\'s own training page. Want help picking a class or getting signed up? Ask your Paint Masters rep.</div></div>'+
    '<div class="clsgrid">'+L.map(function(l){return '<a class="card cls" href="'+e(l.url)+'" target="_blank" rel="noopener"><b>'+e(l.title)+'</b><span class="mut">'+e(l.note||'')+'</span><span class="go">Open &rsaquo;</span></a>';}).join('')+'</div>';}

/* ---------- Painter's Ally ---------- */
function tkAll(){var out={};Object.keys(TKD).forEach(function(k){out[k]=Object.assign({},TKD[k],{id:k});});
  var O=(PA.data&&PA.data.over)||{};Object.keys(O).forEach(function(k){var v=O[k];if(out[k]){var m=Object.assign({},out[k],v,{id:k,edited:true});if(v.lines||v.bands)delete m.extra;if(v.bands&&out[k].mode==='grid'&&!v.mode)m.mode='temp';out[k]=m;}else out[k]=Object.assign({},v,{id:k});});
  Object.keys(out).forEach(function(k){if(out[k].hide||!out[k].name)delete out[k];});return out;}
function tkP(id){var A=tkAll();return A[id]||A['8820']||A[Object.keys(A)[0]];}
function paLoad(){if(PA.busy)return;PA.busy=true;getJ('/api/pa').then(function(j){PA.busy=false;if(j){PA.data=j;if(TAB==='pa')draw();}}).catch(function(){PA.busy=false;});}
function paSub(s){PA.sub=s;paSave();draw();}
function vPA(){if(!PA.data){paLoad();return '<div class="card mut">Loading Painter\'s Ally...</div>';}
  var subs=[['pick','Hardener pick'],['timers','Timers'],['jobs','Jobs']];
  var h='<div class="row" style="margin:0 0 14px"><h2 style="margin:0;font-weight:900">Painter\'s Ally</h2><span class="sp"></span><div class="seg">'+subs.map(function(s){return '<button class="'+(PA.sub===s[0]?'on':'')+'" onclick="paSub(\''+s[0]+'\')">'+s[1]+'</button>';}).join('')+'</div></div>'+(MSG||'');MSG='';
  return h+(PA.sub==='timers'?paTimers():PA.sub==='jobs'?paJobs():paPick());}
function paProdSel(){var A=tkAll(),by={};Object.keys(A).forEach(function(k){var P=A[k];(by[P.brand||'Other']=by[P.brand||'Other']||[]).push(P);});
  var order=TK_BRANDS.filter(function(b){return by[b];}).concat(Object.keys(by).filter(function(b){return TK_BRANDS.indexOf(b)<0;}));
  return '<select id="pap" onchange="PA.prod=this.value;paSave();draw()" style="min-width:240px;max-width:100%;font-weight:900">'+order.map(function(b){return '<optgroup label="'+e(b)+'">'+by[b].sort(function(a,c){return a.name.localeCompare(c.name);}).map(function(P){return '<option value="'+e(P.id)+'"'+(P.id===tkP(PA.prod).id?' selected':'')+'>'+e(P.name)+'</option>';}).join('')+'</optgroup>';}).join('')+'</select>';}
function paPick(){var P=tkP(PA.prod),needR=P.mode==='grid',jobOn=P.job||P.mode==='speed';
  var h='<div class="card"><div class="row"><div><span class="lbl">Product</span><br>'+paProdSel()+'</div>'+
    '<div><span class="lbl">Booth temp &deg;F</span><br><input class="q" id="pat" inputmode="decimal" value="'+e(PA.t)+'" oninput="PA.t=this.value;paRes()" placeholder="72"></div>'+
    '<div><span class="lbl">Humidity %'+(needR?'':' (optional)')+'</span><br><input class="q" id="par" inputmode="decimal" value="'+e(PA.rh)+'" oninput="PA.rh=this.value;paRes()" placeholder="50"></div>'+
    (jobOn?'<div><span class="lbl">Job size</span><br><select id="paj" onchange="PA.job=this.value;paSave();paRes()">'+[['spot','Spot repair'],['panel','A panel or two'],['overall','Large job / overall']].map(function(j){return '<option value="'+j[0]+'"'+(PA.job===j[0]?' selected':'')+'>'+j[1]+'</option>';}).join('')+'</select></div>':'')+
    '<span class="sp"></span><button class="btn line" id="pawx" onclick="paWx()">'+(PA.wxBusy?'Checking...':'Use today\'s weather')+'</button></div>'+
    (PA.wx?'<div class="mut" style="margin-top:8px">'+e(PA.wx)+'</div>':'')+(PA.err?'<div class="msg warn">'+e(PA.err)+'</div>':'')+'</div><div id="pares"></div>'+
    '<p class="mut">A guide only. The product\'s data sheet always wins, and so does what the paint is doing in your booth. Questions? Call your Paint Masters tech.</p>';
  return h;}
function paRes(){var el=document.getElementById('pares');if(!el)return;var P=tkP(PA.prod),T=PA.t===''?null:parseFloat(PA.t),R=PA.rh===''?null:parseFloat(PA.rh);
  var tds=P.tds?'<a class="btn sm line" href="'+e(P.tds)+'" target="_blank" rel="noopener">Open the data sheet (TDS)</a>':'';
  if(T==null||isNaN(T)||(P.mode==='grid'&&(R==null||isNaN(R)))){el.innerHTML='<div class="card"><div class="row"><div><b style="font-size:19px">'+e(P.name)+'</b><div class="mut">Type the booth temperature'+(P.mode==='grid'?' and humidity':'')+' to get the pick.</div></div><span class="sp"></span>'+tds+'</div></div>';return;}
  var o=tkPick(P,T,R,PA.job);if(!o){el.innerHTML='<div class="card mut">No rule on file for this product yet. '+tds+'</div>';return;}
  var lines=[];try{lines=tkLines(P,T,R==null?50:R)||[];}catch(x){}
  var h='<div class="card pacard"><span class="lbl">'+e(P.name)+' at '+Math.round(T)+'&deg;F'+(R!=null&&!isNaN(R)?' &middot; '+Math.round(R)+'% humidity':'')+'</span><div class="row" style="margin-top:6px"><div><div class="big">'+e(o.n||o.h)+'</div>'+(o.r?'<div style="font-weight:900;margin-top:4px">Reducer: '+e(o.r)+'</div>':'')+'</div><span class="sp"></span>'+tds+'</div>'+
    (o.warn?'<div class="msg warn">'+e(o.warn)+'</div>':'')+(P.ok?'':'<div class="msg warn">This pick uses the common speed rule (fast under 70&deg;F, medium 70 to 85&deg;F, slow over 85&deg;F). Confirm it on the data sheet before you mix.</div>')+
    (lines.length?'<ul class="palines">'+lines.map(function(l){return '<li>'+e(l)+'</li>';}).join('')+'</ul>':'')+(P.ok&&P.note?'<div class="mut">'+e(P.note)+'</div>':'')+'</div>';
  el.innerHTML=h;}
function paWx(){var c=PA.data.loc;if(!c||PA.wxBusy)return;PA.wxBusy=true;PA.err='';var b=document.getElementById('pawx');if(b)b.textContent='Checking...';
  fetch('https://api.open-meteo.com/v1/forecast?latitude='+c[0]+'&longitude='+c[1]+'&current=temperature_2m,relative_humidity_2m&temperature_unit=fahrenheit&timezone=America%2FNew_York').then(function(r){if(!r.ok)throw new Error('x');return r.json();}).then(function(j){PA.wxBusy=false;var t=Math.round(j.current.temperature_2m),r=Math.round(j.current.relative_humidity_2m);PA.t=String(t);PA.rh=String(r);PA.wx='Outside air near '+PA.data.store+' right now: '+t+'°F, '+r+'% humidity. If your booth is heated, type the booth temperature instead.';draw();}).catch(function(){PA.wxBusy=false;PA.err='Weather is not reachable right now. Type the temperature and humidity.';draw();});}

/* timers: kept on this computer, so they survive a page reload */
var TM=[];try{TM=JSON.parse(localStorage.getItem('pa_timers')||'[]').filter(function(t){return t&&t.end>Date.now()-3600e3;});}catch(x){TM=[];}
function tmSave(){try{localStorage.setItem('pa_timers',JSON.stringify(TM));}catch(x){}}
function tmAdd(min,label){min=parseFloat(min);if(!(min>0)||min>1440){MSG='<div class="msg err">Type the minutes (1 to 1440).</div>';draw();return;}TM.push({id:Date.now()+''+Math.floor(Math.random()*1000),label:(label||'').trim().slice(0,40)||(min+' min timer'),end:Date.now()+min*60000,min:min});tmSave();paBeepUnlock();draw();}
function tmDel(id){TM=TM.filter(function(t){return t.id!==id;});tmSave();draw();}
function tmFmt(ms){if(ms<=0)return 'Done';var s=Math.ceil(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':':'')+(h&&m<10?'0':'')+m+':'+(x<10?'0':'')+x;}
var _ac=null;function paBeepUnlock(){try{_ac=_ac||new (window.AudioContext||window.webkitAudioContext)();if(_ac.state==='suspended')_ac.resume();}catch(x){}}
function paBeep(){try{paBeepUnlock();[0,0.35,0.7].forEach(function(d){var o=_ac.createOscillator(),g=_ac.createGain();o.frequency.value=880;o.connect(g);g.connect(_ac.destination);g.gain.setValueAtTime(0.25,_ac.currentTime+d);g.gain.exponentialRampToValueAtTime(0.001,_ac.currentTime+d+0.3);o.start(_ac.currentTime+d);o.stop(_ac.currentTime+d+0.3);});}catch(x){}}
var _title=document.title;
setInterval(function(){var nowT=Date.now(),ring=false,anyDone=false;TM.forEach(function(t){var left=t.end-nowT;if(left<=0){anyDone=true;if(!t.rang){t.rang=1;ring=true;}}var el=document.querySelector('[data-tm="'+t.id+'"]');if(el){el.textContent=tmFmt(left);var c=el.closest('.tmr');if(c)c.className='tmr'+(left<=0?' done':'');}});
  if(ring){tmSave();paBeep();}document.title=anyDone?'TIMER DONE - '+_title:_title;
  if(TAB==='pa'&&PA.sub==='jobs')document.querySelectorAll('[data-run]').forEach(function(el){el.textContent=hrs(+el.getAttribute('data-base')+(Date.now()-+el.getAttribute('data-run')));});},1000);
function paTimers(){var pre=[['Flash',5],['Flash',10],['Flash',15],['Bake',20],['Bake',30],['Pot life',60]];
  var h='<div class="card"><span class="lbl">Start a timer</span><div class="row" style="margin-top:10px">'+pre.map(function(p){return '<button class="btn line" onclick="tmAdd('+p[1]+',\''+p[0]+' '+p[1]+' min\')">'+p[0]+' '+p[1]+'</button>';}).join('')+'</div>'+
    '<div class="row" style="margin-top:12px"><input id="tml" placeholder="What for? e.g. RO 4412 clear" style="min-width:240px"><input class="q" id="tmm" inputmode="decimal" placeholder="min"><button class="btn" onclick="tmAdd(document.getElementById(\'tmm\').value,document.getElementById(\'tml\').value)">Start</button></div>'+
    '<div class="mut" style="margin-top:8px">Timers beep when they finish and stay on this computer even if the page reloads. Keep this tab open to hear them.</div></div>';
  if(!TM.length)return h+'<div class="card mut">No timers running.</div>';
  return h+'<div class="tmgrid">'+TM.slice().sort(function(a,b){return a.end-b.end;}).map(function(t){var left=t.end-Date.now();return '<div class="tmr'+(left<=0?' done':'')+'"><span class="lbl">'+e(t.label)+'</span><b data-tm="'+t.id+'">'+tmFmt(left)+'</b><button class="btn sm line" onclick="tmDel(\''+t.id+'\')">'+(left<=0?'Clear':'Stop')+'</button></div>';}).join('')+'</div>';}

/* jobs by RO: saved for the whole shop */
function hrs(ms){var h=ms/3600000;return (Math.round(h*10)/10).toFixed(1)+' h';}
function jobPost(u,b){post(u,b).then(function(j){if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';}else if(j.jobs)PA.data.jobs=j.jobs;draw();});}
function jobAdd(){var g=function(x){var el=document.getElementById(x);return el?el.value.trim():'';};PA.by=g('jp');paSave();jobPost('/api/pa/job',{ro:g('jr'),vehicle:g('jv'),color:g('jc'),painter:g('jp'),hours:g('jh'),note:g('jn')});}
function jobClock(id,on){jobPost('/api/pa/clock',{id:id,on:on,by:PA.by||''});}
function jobDone(id){jobPost('/api/pa/job',{id:id,status:'done',by:PA.by||''});}
function jobOpen(id){jobPost('/api/pa/job',{id:id,status:'open'});}
function jobDel(id){if(window.confirm&&!confirm('Delete this job and its hours?'))return;jobPost('/api/pa/job/delete',{id:id});}
function paJobs(){var J=PA.data.jobs||[],open=J.filter(function(j){return j.status==='open';}),done=J.filter(function(j){return j.status!=='open';});
  var h='<div class="card"><span class="lbl">Add a job</span><div class="row" style="margin-top:10px"><div><span class="lbl">RO #</span><br><input id="jr" size="10" style="font-weight:900"></div><div><span class="lbl">Vehicle</span><br><input id="jv" size="24" placeholder="2022 Camry, white"></div><div><span class="lbl">Color code</span><br><input id="jc" size="10" placeholder="040"></div><div><span class="lbl">Painter</span><br><input id="jp" size="14" value="'+e(PA.by||'')+'"></div><div><span class="lbl">Paint hours</span><br><input class="q" id="jh" inputmode="decimal" placeholder="4.5"></div><div><span class="lbl">Note</span><br><input id="jn" size="24" placeholder="Blend the left door"></div><span class="sp"></span><button class="btn" onclick="jobAdd()">Add job</button></div></div>';
  h+='<h2 style="margin:20px 0 12px;font-weight:900">Open jobs</h2>';
  if(!open.length)h+='<div class="card mut">No open jobs. Add one above when a car comes to paint.</div>';
  open.forEach(function(j){var run=j.run_since?new Date(j.run_since).getTime():0,w=j.worked+(run?Date.now()-run:0),over=j.hours!=null&&w/3600000>j.hours;
    h+='<div class="card job'+(run?' run':'')+'"><div class="row"><div style="min-width:0"><b style="font-size:20px">RO '+e(j.ro)+'</b> <span class="mut">'+e([j.vehicle,j.color?'color '+j.color:'',j.painter].filter(Boolean).join(' · '))+'</span>'+(j.note?'<div class="mut">'+e(j.note)+'</div>':'')+'</div><span class="sp"></span>'+
      '<div style="text-align:right"><div class="big'+(over?' over':'')+'"'+(run?' data-run="'+run+'" data-base="'+j.worked+'"':'')+'>'+hrs(w)+'</div><div class="mut">'+(j.hours!=null?'of '+j.hours+' paint hours':'worked')+(run?' &middot; clock running'+(j.run_by?' ('+e(j.run_by)+')':''):'')+'</div></div></div>'+
      '<div class="row" style="margin-top:12px">'+(run?'<button class="btn dark" onclick="jobClock('+j.id+',false)">Stop the clock</button>':'<button class="btn" onclick="jobClock('+j.id+',true)">Start the clock</button>')+'<button class="btn line" onclick="jobDone('+j.id+')">Finished</button><span class="sp"></span><button class="btn sm line" onclick="jobDel('+j.id+')">Delete</button></div></div>';});
  h+='<h2 style="margin:22px 0 12px;font-weight:900">Finished, last 30 days</h2>';
  if(!done.length)h+='<div class="card mut">Nothing finished yet.</div>';
  else h+='<div class="card" style="padding:0;overflow-x:auto"><table><tr><th>RO #</th><th>Vehicle</th><th>Color</th><th>Painter</th><th class="r">Worked</th><th class="r">Paint hours</th><th>Finished</th><th></th></tr>'+done.map(function(j){return '<tr><td class="code">'+e(j.ro)+'</td><td>'+e(j.vehicle)+'</td><td>'+e(j.color)+'</td><td>'+e(j.painter)+'</td><td class="r"><b>'+hrs(j.worked)+'</b></td><td class="r">'+(j.hours!=null?j.hours:'')+'</td><td class="mut">'+dShort(new Date(j.done_at).getTime())+'</td><td class="r"><button class="btn sm line" onclick="jobOpen('+j.id+')">Reopen</button></td></tr>';}).join('')+'</table></div>';
  return h;}
function moreAfter(t){if(t==='cab')cbRows();if(t==='pa'&&PA.sub==='pick')paRes();}
