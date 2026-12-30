/* Tableau météo de marindemain.com, à poser dans un article ou une fiche spot.

   Là où le tableau doit apparaître :
     <div data-meteo="berck"></div>
   Une seule fois par page, avant </body> :
     <script src="/meteo.js" defer></script>

   Réglages facultatifs sur le <div> :
     data-jours="1", "3" ou "7" (par défaut)
     data-live="oui"      ajoute le bouton « Live » : fiches spots, sports et articles du blog, jamais sur une fiche école
     data-vue="live"      avec data-live="oui", s'ouvre sur le vent en direct

   Les noms de spots sont ceux de donnees/spots-publics.csv (dépôt notil-pro). Les données viennent de petits fichiers
   écrits par notre serveur (meteo.marindemain.com). S'il ne répond pas, ou si le relevé a plus de 24 heures, le bloc
   disparaît et l'article reste tel quel. Le tableau lui-même est dans tableau-meteo.js, chargé seulement quand le
   lecteur approche du bloc. */
(function(){
  var ici = document.currentScript, SERVEUR = ici.dataset.serveur || 'https://meteo.marindemain.com/v1/';
  var TABLEAU = new URL('tableau-meteo.js', ici.src).href, charge = null;

  function lire(chemin){
    var c = new AbortController(), t = setTimeout(function(){ c.abort(); }, 8000);
    return fetch(SERVEUR + chemin, {signal: c.signal, credentials: 'omit'})
      .then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(d){ if(d.v !== 1) throw new Error('version'); return d; })
      .finally(function(){ clearTimeout(t); });
  }
  function script(){
    if(!charge) charge = new Promise(function(ok, non){
      var s = document.createElement('script'); s.src = TABLEAU; s.onload = ok; s.onerror = non; document.head.appendChild(s);
    });
    return charge;
  }

  /* Du fichier public au format du tableau. */
  function donnees(p){
    var m = p.marees.map(function(x){ return {i: x[0], high: x[1] === 1, h: x[2]}; }), mer = null;
    if(m.length > 1){
      mer = Array.from({length: p.n}, function(_, i){
        for(var k = 0; k + 1 < m.length; k++) if(i >= m[k].i && i <= m[k+1].i)
          return m[k].h + (m[k+1].h - m[k].h) * (1 - Math.cos(Math.PI * (i - m[k].i) / (m[k+1].i - m[k].i))) / 2;
        return null;
      });
    }
    return {live: true, t0: p.t0, n: p.n, models: {best: {w: p.vent, g: p.rafales, d: p.direction}},
      temp: p.temperature, rain: p.pluie, code: p.ciel, wave: p.houle, per: p.periode, sea: mer, tides: mer ? m : null};
  }
  function direct(v){
    return {stations: v.stations.filter(function(s){ return s.mesures.length; }).map(function(s){
      return Object.assign({}, s, {mesures: s.mesures.map(function(x){ return {heure: new Date(x[0] * 1000).toISOString(), ventKn: x[1], rafaleKn: x[2], directionDeg: x[3]}; })});
    })};
  }

  function pose(el){
    var nom = el.dataset.meteo, avecLive = el.dataset.live === 'oui';
    if(!/^[a-z0-9-]+$/.test(nom)) return el.remove();
    Promise.all([lire('previsions/' + nom + '.json'), avecLive ? lire('vent/' + nom + '.json').catch(function(){ return null; }) : null, script()]).then(function(r){
      var p = r[0], v = r[1];
      if(Date.now() - Date.parse(p.releve) > 864e5) throw new Error('relevé ancien');
      var vent = v && direct(v), maree = p.marees.length > 1, jours = +el.dataset.jours, bloc = document.createElement('div');
      el.replaceChildren(bloc);
      NotilForecast.mount(bloc, {
        spot: {name: p.spot.nom, lat: p.spot.latitude, lon: p.spot.longitude},
        days: [1, 3, 7].indexOf(jours) >= 0 ? jours : 7, profile: 'site',
        source: function(){ return Promise.resolve(donnees(p)); },
        live: vent && vent.stations.length ? function(){ return Promise.resolve(vent); } : null,
        liveOpen: avecLive && el.dataset.vue === 'live',
        /* Une mesure à terre n'est pas le vent sur l'eau : la station et sa distance sont toujours écrites. */
        foot: function(s){
          return s ? s.nom + ' (' + (NotilForecast.LIVE.types[s.type] || s.type) + '), à ' + String(s.distanceKm).replace('.', ',') + ' km. Météo-France.'
            : 'Open-Meteo, Météo-France' + (maree ? ', REFMAR' : '') + '. Horaires indicatifs.';
        }
      });
    }).catch(function(){ el.remove(); });
  }

  var blocs = document.querySelectorAll('[data-meteo]');
  if(!('IntersectionObserver' in window)) return blocs.forEach(pose);
  var o = new IntersectionObserver(function(e){
    e.forEach(function(x){ if(x.isIntersecting){ o.unobserve(x.target); pose(x.target); } });
  }, {rootMargin: '600px 0px'});
  blocs.forEach(function(b){ o.observe(b); });
})();
