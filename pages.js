/* Pages blog et spots. */
/* Deux formulaires dans la même fenêtre : la liste d'attente (élèves) et les partenaires (pros).
   Chacun a son webhook n8n, qui crée la ligne dans Airtable.
   Hors marindemain.com et notilapp.com (aperçu, maquette), rien n'est envoyé. */
var EN_LIGNE = /(^|\.)(marindemain|notilapp)\.com$/.test(location.hostname);
var N8N = 'https://n8n.eta-ventures.com/webhook/';
var FORMS = {
  liste:{ url:N8N+'notil-liste-attente', source:'Landing page - Liste d’attente', titre:'Liste d’attente',
    accord:'Tiens-moi au courant du lancement de Marin Demain', bouton:'Je m’inscris',
    note:'Pour te désinscrire : contact@marindemain.com',
    merci:function(p){ return 'Merci '+p+', on te prévient dès le lancement.'; } },
  pro:{ url:N8N+'marin-demain-partenaires', source:'Landing page - Devenir partenaire', titre:'Devenir partenaire',
    accord:'J’accepte d’être recontacté par Marin Demain', bouton:'Envoyer',
    note:'Une question : contact@marindemain.com',
    merci:function(p){ return 'Merci '+p+', on te recontacte très vite.'; } }
};
(function(){
  function $(i){ return document.getElementById(i); }
  var d=$('wl'), f=$('wl-f'), err=$('err'), done=$('done'), send=$('send'), mode='liste';
  function ouvre(m){
    if(m!==mode) f.consent.checked=false;
    mode=m; var t=FORMS[m];
    f.hidden=false; done.hidden=true; err.hidden=true; send.disabled=false;
    $('wl-t').textContent=t.titre; $('ck-t').textContent=t.accord; send.textContent=t.bouton; $('note').textContent=t.note;
    $('f-ec').hidden = m!=='pro';
    if(d.showModal){d.showModal();}else{d.setAttribute('open','');}
    $('fn').focus();
  }
  document.querySelectorAll('[data-form]').forEach(function(b){ b.addEventListener('click',function(){ ouvre(b.dataset.form); }); });
  function close(){ if(d.close){d.close();}else{d.removeAttribute('open');} }
  $('close').addEventListener('click',close);
  d.addEventListener('click',function(e){ if(e.target===d) close(); });
  function fail(m){ err.textContent=m; err.hidden=false; }
  f.addEventListener('submit',function(e){
    e.preventDefault(); err.hidden=true;
    var m=mode, t=FORMS[m], data={prenom:f.prenom.value.trim(),nom:f.nom.value.trim(),email:f.email.value.trim(),consent:'oui',source:t.source};
    if(m==='pro') data.ecole=f.ecole.value.trim();
    if(!data.prenom||!data.nom) return fail('Indique ton prénom et ton nom.');
    if(m==='pro'&&!data.ecole) return fail('Indique le nom de ton école.');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return fail('Vérifie ton adresse email.');
    if(!f.consent.checked) return fail(m==='pro'?'Coche la case pour qu’on puisse te recontacter.':'Coche la case pour qu’on puisse te prévenir.');
    function success(){
      f.hidden=true; f.reset(); send.disabled=false;
      $('wl-t').textContent='C’est noté.'; $('done-t').textContent=t.merci(data.prenom); done.hidden=false;
    }
    if(f.site.value||!EN_LIGNE) return success();
    send.disabled=true;
    fetch(t.url,{method:'POST',body:new URLSearchParams(data)})
      .then(function(x){ if(!x.ok) throw 0; success(); })
      .catch(function(){ send.disabled=false; fail('L’envoi a échoué. Réessaie dans un instant.'); });
  });
})();

/* Le blog : recherche, filtres et pages. Toutes les fiches sont dans le HTML, ce script ne fait que trier. */
(function(){
  var g=document.getElementById('grille'); if(!g) return;
  function $(i){ return document.getElementById(i); }
  var P=12, pg=1, f={y:'',s:'',z:''}, X=[].slice.call(g.children), boutons=[].slice.call(document.querySelectorAll('[data-f]'));
  function plat(t){ return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\u2019/g,"'"); }
  X=X.map(function(e){ var d=e.dataset; return {e:e,y:d.y,s:d.s.split('|'),z:d.z,une:'une' in d,t:plat(e.textContent+' '+d.s+' '+d.z)}; });
  function ok(x,c){
    return (!c.y||x.y===c.y)&&(!c.s||x.s.indexOf(c.s)>=0)&&(!c.z||x.z===c.z)&&plat($('q').value).split(/\s+/).every(function(m){ return x.t.indexOf(m)>=0; });
  }
  function liste(haut){
    var tot=X.filter(function(x){ return ok(x,f); }), libre=!(f.y||f.s||f.z||$('q').value.trim());
    var r=libre?tot.filter(function(x){ return !x.une; }):tot, n=Math.max(1,Math.ceil(r.length/P)); pg=Math.min(pg,n);
    var vus=r.slice((pg-1)*P,pg*P); X.forEach(function(x){ x.e.hidden=vus.indexOf(x)<0; });
    $('nb').textContent=tot.length?tot.length+(tot.length>1?' résultats':' résultat'):'Aucun résultat'; $('efface').hidden=libre; document.querySelector('.etat').classList.toggle('libre',libre);
    var choix=['z','s'].filter(function(k){ return f[k]; }); $('combien').hidden=!choix.length; $('combien').textContent=choix.length;
    $('voir').textContent=tot.length?'Voir '+$('nb').textContent:'Aucun résultat';
    $('actifs').replaceChildren.apply($('actifs'),choix.map(function(k){
      var b=document.createElement('button'); b.type='button'; b.setAttribute('aria-label','Retirer '+f[k]); b.innerHTML='<span></span><span aria-hidden="true">×</span>'; b.firstChild.textContent=f[k];
      b.addEventListener('click',function(){ f[k]=''; pg=1; liste(); }); return b;
    }));
    boutons.forEach(function(b){
      var k=b.dataset.f, v=b.dataset.v, c=Object.assign({},f), q; c[k]=v; q=X.filter(function(x){ return ok(x,c); }).length;
      b.setAttribute('aria-pressed',f[k]===v); b.lastElementChild.textContent=q; b.disabled=!q&&f[k]!==v;
    });
    var h='',avant=0;
    if(n>1){ for(var i=1;i<=n;i++) if(i===1||i===n||Math.abs(i-pg)<2){ h+=(i-avant>1?'<span>…</span>':'')+'<button type="button" data-p="'+i+'"'+(i===pg?' aria-current="page"':'')+'>'+i+'</button>'; avant=i; }
      if(pg<n) h+='<button type="button" class="suiv" data-p="'+(pg+1)+'">Suivant</button>'; }
    $('pages').innerHTML=h; if(haut) document.querySelector('.etat').scrollIntoView({block:'start'});
  }
  boutons.forEach(function(b){ b.addEventListener('click',function(){ var k=b.dataset.f, v=b.dataset.v; f[k]=f[k]===v&&k!=='y'?'':v; pg=1; liste(); }); });
  $('q').addEventListener('input',function(){ pg=1; liste(); });
  $('efface').addEventListener('click',function(){ f={y:'',s:'',z:''}; $('q').value=''; pg=1; liste(); });
  $('pages').addEventListener('click',function(e){ var b=e.target.closest('[data-p]'); if(b){ pg=+b.dataset.p; liste(true); } });
  /* Au téléphone, côte et sport s'ouvrent dans un panneau en bas de l'écran. */
  var d=$('filtres');
  $('ouvre').addEventListener('click',function(){ d.showModal(); });
  [$('voir'),$('ferme-filtres')].forEach(function(b){ b.addEventListener('click',function(){ d.close(); }); });
  d.addEventListener('click',function(e){ if(e.target===d) d.close(); });
  $('efface-filtres').addEventListener('click',function(){ f.z=f.s=''; pg=1; liste(); });
  matchMedia('(min-width:761px)').addEventListener('change',function(m){ if(m.matches&&d.open) d.close(); });
  liste();
})();
