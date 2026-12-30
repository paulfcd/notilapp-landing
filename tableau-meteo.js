/* =====================================================================
   NotilForecast : le tableau de prévisions unique de Notil.
   Source de vérité : ce fichier. Il est recopié tel quel dans la maquette B2C,
   l'espace pro et le banc d'essai (script build-notil.py).

   Utilisation :
     NotilForecast.mount(element, {
       spot:    {name, lat, lon},          // point de prévision
       days:    1 | 3 | 7,
       profile: 'b2c' | 'free' | 'pro',    // voir PROFILES
       sports:  [{id, name}],              // B2C : sports proposés dans la ligne Sport
       sport:   'kite',                    // sport affiché par défaut
       cond:    (sportId, col) => ({lvl:'go'|'warn'|'stop', why:[...]}) | null,
       dayDot:  (isoDate) => 'go' | 'stop' | null,   // pro : pastille à côté de la date
       onDay:   (isoDate) => {},           // pro : clic sur une date
       source:  async (spot) => data,      // facultatif : sinon Open-Meteo en direct
       fallback:(spot) => data,            // facultatif : relevé figé si le direct échoue
       resizable: false,                   // poignée de redimensionnement (banc d'essai)
       today, nowH: '2026-10-23', 10.25    // facultatif : « aujourd'hui » imposé (démo sur semaine fictive)
       date: '2026-10-24'                  // facultatif : premier jour affiché (sinon aujourd'hui)
       title: true                         // nom du spot en tête
       foot:    (station) => 'texte',      // facultatif : texte du pied (station = celle du live affiché, sinon null)
       liveOpen: true                      // facultatif : s'ouvre sur le vent en direct
       live:    async (spot) => ({stations})  // pro : vent mesuré en direct, deux stations (lireVentDuSpot du serveur)
       liveNow: '2026-12-09T13:00:00Z'     // facultatif : « maintenant » imposé pour le live (démo)
     })
   Format live : {stations:[{id, nom, type, altitudeM, distanceKm, latitude, longitude, mesures:[{heure:ISO, ventKn, rafaleKn, directionDeg}]}]}
   (mesures des 48 dernières heures, toutes les 6 minutes, de la plus ancienne à la plus récente)
   Format data : {live, t0:'AAAA-MM-JJ', n, models:{k:{w,g,d}}, temp, rain, code, wave, per, sea}
   tides (facultatif) : pleines et basses mers exactes, [{i: heures depuis t0, high, h: mètres}] ; sinon déduites de sea.
   models : arome_hd, arome, ecmwf, gfs (voir MODELS) ; 'best' sert aux relevés figés à un seul modèle.
   (tableaux horaires depuis t0 00h, heure de Paris)
   ===================================================================== */
const NotilForecast = (() => {

  /* ---------- 1. Réglages communs (à modifier ici, ça change partout) ---------- */
  const HOURS = [6, 21];                       // plage affichée chaque jour
  const BASE_SIZE = {w: 720, h: null};          // rectangle de base du banc d'essai
  const DEFAULT_STEP = {1: 1, 3: 3, 7: 3};

  const LAYERS = {                             // lignes optionnelles, dans l'ordre d'affichage
    houle: {label: 'Houle'},
    maree: {label: 'Marée'},
    pluie: {label: 'Pluie'},
    ciel:  {label: 'Ciel'},
    air:   {label: 'T°'},
    sport: {label: 'Sport'},
  };

  const PROFILES = {
    b2c:  {label: 'Élève (B2C)', layers: ['houle','maree','pluie','ciel','air','sport'],
           on: ['houle','maree','ciel','sport'], modelTag: false, steps: [1,3], live: false},
    free: {label: 'Pro gratuit', layers: ['houle','maree','pluie','ciel','air'],
           on: ['houle','maree','ciel'], modelTag: true, steps: [1,3], live: true},
    site: {label: 'Articles et fiches de marindemain.com', layers: ['houle','maree','pluie','ciel','air'],
           on: ['houle','maree','ciel'], modelTag: false, steps: [1,3], live: true},
    pro:  {label: 'Pro payant', layers: ['houle','maree','pluie','ciel','air'],
           on: ['houle','maree','ciel'], modelTag: true, steps: [1,3], live: true},
  };

  // Terres de la Manche et de la mer du Nord (Natural Earth 1:10m, domaine public), simplifiées à environ 150 m :
  // [[lat, lon], …] par morceau de terre. Sert seulement à situer une station sur la petite carte du live.
  const LAND = [[[49.225,-2.022],[49.212,-2.008],[49.207,-2.017],[49.201,-2.021],[49.171,-2.025],[49.171,-2.031],[49.178,-2.049],[49.179,-2.08],[49.184,-2.097],[49.199,-2.12],[49.206,-2.138],[49.206,-2.145],[49.2,-2.153],[49.178,-2.169],[49.18,-2.177],[49.189,-2.19],[49.192,-2.2],[49.185,-2.223],[49.185,-2.234],[49.206,-2.226],[49.248,-2.242],[49.26,-2.241],[49.263,-2.229],[49.253,-2.196],[49.256,-2.172],[49.267,-2.152],[49.262,-2.144],[49.258,-2.122],[49.253,-2.111],[49.258,-2.104],[49.26,-2.083],[49.251,-2.068],[49.235,-2.021],[49.225,-2.022]],[[49.413,-2.378],[49.424,-2.373],[49.435,-2.375],[49.447,-2.364],[49.44,-2.356],[49.428,-2.354],[49.412,-2.374],[49.413,-2.378]],[[49.507,-2.502],[49.498,-2.506],[49.48,-2.522],[49.436,-2.534],[49.427,-2.552],[49.431,-2.573],[49.431,-2.6],[49.481,-2.6],[49.494,-2.58],[49.516,-2.518],[49.507,-2.502]],[[49.703,-2.217],[49.708,-2.226],[49.719,-2.218],[49.731,-2.179],[49.731,-2.174],[49.729,-2.17],[49.723,-2.17],[49.711,-2.188],[49.703,-2.217]],[[51.7,-2.6],[51.7,-2.538],[51.682,-2.582],[51.666,-2.6],[51.7,-2.6]],[[48.626,-2.474],[48.636,-2.46],[48.643,-2.46],[48.65,-2.487],[48.659,-2.443],[48.657,-2.421],[48.643,-2.412],[48.65,-2.386],[48.663,-2.356],[48.68,-2.33],[48.699,-2.316],[48.687,-2.312],[48.68,-2.305],[48.677,-2.295],[48.678,-2.282],[48.671,-2.282],[48.667,-2.289],[48.65,-2.302],[48.63,-2.33],[48.62,-2.313],[48.629,-2.294],[48.643,-2.274],[48.65,-2.251],[48.645,-2.246],[48.621,-2.241],[48.616,-2.237],[48.612,-2.226],[48.604,-2.219],[48.582,-2.214],[48.586,-2.203],[48.593,-2.196],[48.604,-2.192],[48.616,-2.193],[48.589,-2.183],[48.583,-2.174],[48.589,-2.159],[48.595,-2.159],[48.602,-2.172],[48.613,-2.161],[48.619,-2.149],[48.618,-2.137],[48.609,-2.124],[48.622,-2.137],[48.636,-2.145],[48.647,-2.1],[48.65,-2.052],[48.62,-2.029],[48.609,-2.027],[48.599,-2.022],[48.592,-2.013],[48.589,-2.001],[48.575,-2.008],[48.549,-1.982],[48.536,-1.976],[48.514,-1.98],[48.521,-1.97],[48.534,-1.939],[48.547,-1.967],[48.555,-1.962],[48.573,-1.977],[48.589,-1.98],[48.589,-1.974],[48.581,-1.965],[48.575,-1.953],[48.587,-1.96],[48.593,-1.969],[48.595,-1.991],[48.601,-2.0],[48.643,-2.029],[48.651,-2.026],[48.66,-2.018],[48.668,-2.007],[48.671,-1.991],[48.674,-1.988],[48.688,-1.986],[48.691,-1.977],[48.691,-1.939],[48.699,-1.946],[48.712,-1.844],[48.703,-1.847],[48.691,-1.836],[48.664,-1.861],[48.641,-1.861],[48.624,-1.838],[48.616,-1.796],[48.615,-1.723],[48.623,-1.644],[48.641,-1.596],[48.643,-1.58],[48.636,-1.501],[48.652,-1.393],[48.643,-1.357],[48.661,-1.372],[48.668,-1.395],[48.671,-1.433],[48.664,-1.438],[48.663,-1.443],[48.674,-1.447],[48.683,-1.456],[48.69,-1.49],[48.696,-1.503],[48.702,-1.508],[48.725,-1.516],[48.747,-1.554],[48.771,-1.562],[48.798,-1.563],[48.822,-1.567],[48.838,-1.579],[48.842,-1.603],[48.849,-1.603],[48.854,-1.589],[48.863,-1.579],[48.874,-1.572],[48.922,-1.564],[48.932,-1.557],[48.924,-1.548],[48.935,-1.543],[48.944,-1.542],[48.95,-1.547],[48.952,-1.559],[48.958,-1.563],[49.015,-1.552],[49.03,-1.546],[49.035,-1.532],[49.028,-1.508],[49.034,-1.508],[49.04,-1.527],[49.04,-1.55],[49.033,-1.568],[49.013,-1.579],[49.029,-1.594],[49.037,-1.597],[49.061,-1.596],[49.082,-1.589],[49.084,-1.603],[49.091,-1.609],[49.103,-1.608],[49.128,-1.596],[49.135,-1.589],[49.144,-1.569],[49.15,-1.582],[49.144,-1.589],[49.178,-1.604],[49.216,-1.61],[49.225,-1.603],[49.226,-1.584],[49.219,-1.548],[49.225,-1.548],[49.238,-1.595],[49.238,-1.617],[49.219,-1.625],[49.232,-1.641],[49.268,-1.657],[49.28,-1.672],[49.288,-1.658],[49.302,-1.687],[49.314,-1.699],[49.329,-1.707],[49.329,-1.686],[49.335,-1.686],[49.356,-1.699],[49.356,-1.707],[49.339,-1.715],[49.346,-1.733],[49.362,-1.756],[49.37,-1.776],[49.384,-1.768],[49.377,-1.807],[49.384,-1.816],[49.397,-1.82],[49.431,-1.816],[49.445,-1.816],[49.452,-1.819],[49.476,-1.838],[49.494,-1.844],[49.531,-1.885],[49.545,-1.878],[49.562,-1.85],[49.572,-1.844],[49.603,-1.839],[49.62,-1.84],[49.655,-1.861],[49.662,-1.869],[49.666,-1.902],[49.678,-1.946],[49.702,-1.938],[49.716,-1.94],[49.724,-1.935],[49.726,-1.908],[49.715,-1.879],[49.713,-1.867],[49.715,-1.839],[49.713,-1.829],[49.708,-1.825],[49.696,-1.821],[49.692,-1.816],[49.692,-1.796],[49.687,-1.774],[49.68,-1.708],[49.664,-1.633],[49.664,-1.617],[49.652,-1.614],[49.65,-1.607],[49.652,-1.597],[49.662,-1.584],[49.664,-1.573],[49.658,-1.54],[49.657,-1.528],[49.663,-1.511],[49.672,-1.496],[49.695,-1.47],[49.702,-1.456],[49.712,-1.409],[49.713,-1.391],[49.698,-1.271],[49.696,-1.263],[49.672,-1.254],[49.641,-1.232],[49.624,-1.228],[49.612,-1.253],[49.593,-1.26],[49.589,-1.264],[49.589,-1.286],[49.587,-1.295],[49.582,-1.301],[49.558,-1.306],[49.538,-1.294],[49.521,-1.277],[49.493,-1.262],[49.43,-1.185],[49.415,-1.176],[49.393,-1.172],[49.382,-1.174],[49.366,-1.185],[49.356,-1.182],[49.363,-1.152],[49.35,-1.133],[49.345,-1.123],[49.349,-1.103],[49.356,-1.103],[49.366,-1.114],[49.379,-1.106],[49.392,-1.09],[49.397,-1.072],[49.392,-0.94],[49.363,-0.822],[49.356,-0.651],[49.347,-0.608],[49.346,-0.583],[49.359,-0.547],[49.355,-0.523],[49.343,-0.479],[49.343,-0.411],[49.338,-0.394],[49.325,-0.363],[49.317,-0.313],[49.28,-0.219],[49.295,-0.194],[49.32,-0.034],[49.335,0.013],[49.35,0.04],[49.354,0.063],[49.359,0.072],[49.384,0.096],[49.415,0.162],[49.452,0.411],[49.467,0.457],[49.479,0.477],[49.494,0.493],[49.464,0.422],[49.457,0.34],[49.464,0.257],[49.48,0.185],[49.481,0.147],[49.486,0.124],[49.494,0.104],[49.509,0.093],[49.516,0.079],[49.524,0.075],[49.535,0.077],[49.542,0.08],[49.604,0.131],[49.692,0.171],[49.703,0.186],[49.729,0.236],[49.729,0.247],[49.736,0.257],[49.775,0.387],[49.784,0.398],[49.833,0.523],[49.84,0.557],[49.857,0.597],[49.876,0.675],[49.875,0.761],[49.961,1.173],[49.974,1.197],[49.979,1.221],[50.008,1.261],[50.075,1.391],[50.117,1.444],[50.124,1.456],[50.132,1.465],[50.185,1.487],[50.215,1.521],[50.218,1.555],[50.187,1.654],[50.187,1.664],[50.193,1.673],[50.199,1.673],[50.201,1.655],[50.212,1.645],[50.212,1.665],[50.22,1.665],[50.22,1.646],[50.224,1.625],[50.232,1.61],[50.256,1.594],[50.27,1.551],[50.278,1.542],[50.31,1.543],[50.349,1.552],[50.376,1.572],[50.371,1.61],[50.377,1.61],[50.405,1.555],[50.412,1.555],[50.445,1.573],[50.492,1.574],[50.533,1.579],[50.548,1.61],[50.575,1.583],[50.589,1.578],[50.636,1.574],[50.678,1.563],[50.699,1.563],[50.717,1.568],[50.756,1.589],[50.771,1.6],[50.79,1.606],[50.813,1.599],[50.85,1.583],[50.869,1.581],[50.881,1.605],[50.889,1.653],[50.9,1.67],[50.926,1.699],[50.944,1.73],[50.997,1.921],[50.994,1.939],[51.007,1.973],[51.02,2.134],[51.059,2.316],[51.055,2.384],[51.069,2.466],[51.081,2.507],[51.097,2.542],[51.105,2.58],[51.17,2.716],[51.246,2.924],[51.33,3.125],[51.408,3.511],[51.416,3.526],[51.417,3.541],[51.393,3.6],[48.3,3.6],[48.3,-2.6],[48.558,-2.6],[48.589,-2.569],[48.594,-2.559],[48.598,-2.541],[48.626,-2.474]],[[50.685,-1.067],[50.679,-1.075],[50.666,-1.129],[50.651,-1.156],[50.641,-1.165],[50.608,-1.165],[50.603,-1.168],[50.583,-1.279],[50.589,-1.316],[50.648,-1.446],[50.654,-1.453],[50.669,-1.486],[50.672,-1.497],[50.669,-1.535],[50.658,-1.569],[50.686,-1.545],[50.708,-1.506],[50.734,-1.419],[50.72,-1.425],[50.722,-1.401],[50.734,-1.378],[50.761,-1.343],[50.772,-1.319],[50.773,-1.296],[50.734,-1.144],[50.733,-1.109],[50.727,-1.097],[50.713,-1.097],[50.713,-1.083],[50.693,-1.062],[50.685,-1.062],[50.685,-1.067]],[[50.781,-0.939],[50.788,-1.021],[50.795,-1.021],[50.801,-0.999],[50.83,-0.973],[50.829,-0.96],[50.824,-0.95],[50.818,-0.948],[50.812,-0.951],[50.808,-0.96],[50.802,-0.96],[50.788,-0.939],[50.781,-0.939]],[[51.7,0.94],[51.678,0.952],[51.673,0.942],[51.664,0.938],[51.641,0.938],[51.636,0.935],[51.624,0.911],[51.625,0.938],[51.622,0.948],[51.617,0.952],[51.588,0.924],[51.559,0.873],[51.537,0.816],[51.528,0.771],[51.536,0.692],[51.536,0.651],[51.535,0.644],[51.522,0.623],[51.517,0.582],[51.508,0.569],[51.518,0.553],[51.517,0.525],[51.506,0.456],[51.477,0.442],[51.467,0.428],[51.453,0.385],[51.46,0.448],[51.463,0.457],[51.477,0.465],[51.48,0.47],[51.492,0.535],[51.477,0.695],[51.471,0.709],[51.456,0.722],[51.447,0.723],[51.441,0.713],[51.44,0.692],[51.445,0.657],[51.444,0.641],[51.425,0.609],[51.42,0.573],[51.412,0.555],[51.394,0.577],[51.391,0.586],[51.391,0.672],[51.384,0.713],[51.396,0.705],[51.41,0.7],[51.42,0.705],[51.419,0.726],[51.406,0.728],[51.388,0.739],[51.372,0.753],[51.364,0.764],[51.349,0.977],[51.373,1.101],[51.392,1.424],[51.383,1.448],[51.35,1.439],[51.333,1.425],[51.33,1.419],[51.33,1.383],[51.326,1.378],[51.305,1.381],[51.288,1.388],[51.261,1.404],[51.222,1.413],[51.184,1.405],[51.152,1.384],[51.131,1.357],[51.117,1.29],[51.103,1.263],[51.104,1.23],[51.101,1.218],[51.083,1.192],[51.077,1.172],[51.076,1.107],[51.073,1.087],[51.064,1.067],[51.042,1.028],[50.994,0.976],[50.983,0.966],[50.957,0.969],[50.918,0.98],[50.909,0.945],[50.939,0.802],[50.931,0.762],[50.87,0.664],[50.859,0.624],[50.829,0.407],[50.819,0.365],[50.795,0.342],[50.781,0.308],[50.747,0.271],[50.747,0.234],[50.749,0.214],[50.76,0.168],[50.761,0.122],[50.775,0.096],[50.779,0.077],[50.781,0.035],[50.829,-0.173],[50.831,-0.206],[50.822,-0.233],[50.831,-0.27],[50.802,-0.398],[50.802,-0.569],[50.767,-0.733],[50.777,-0.758],[50.775,-0.768],[50.766,-0.773],[50.747,-0.766],[50.737,-0.771],[50.73,-0.79],[50.735,-0.813],[50.772,-0.904],[50.778,-0.911],[50.788,-0.906],[50.795,-0.892],[50.802,-0.864],[50.808,-0.864],[50.825,-0.893],[50.829,-0.905],[50.822,-0.922],[50.823,-0.929],[50.836,-0.919],[50.843,-0.939],[50.847,-0.971],[50.847,-1.002],[50.844,-1.021],[50.826,-1.034],[50.802,-1.043],[50.783,-1.056],[50.781,-1.083],[50.795,-1.103],[50.813,-1.094],[50.83,-1.075],[50.844,-1.069],[50.85,-1.087],[50.847,-1.15],[50.844,-1.165],[50.825,-1.13],[50.819,-1.124],[50.799,-1.121],[50.789,-1.125],[50.781,-1.138],[50.781,-1.151],[50.792,-1.186],[50.808,-1.199],[50.819,-1.232],[50.832,-1.255],[50.844,-1.301],[50.873,-1.339],[50.918,-1.466],[50.912,-1.466],[50.901,-1.438],[50.9,-1.426],[50.826,-1.323],[50.812,-1.314],[50.8,-1.317],[50.795,-1.34],[50.792,-1.404],[50.788,-1.419],[50.781,-1.405],[50.775,-1.405],[50.769,-1.451],[50.763,-1.476],[50.758,-1.488],[50.761,-1.525],[50.719,-1.561],[50.723,-1.581],[50.732,-1.602],[50.74,-1.671],[50.74,-1.693],[50.736,-1.715],[50.723,-1.754],[50.72,-1.772],[50.728,-1.835],[50.727,-1.857],[50.716,-1.896],[50.691,-1.94],[50.713,-1.949],[50.72,-1.988],[50.72,-2.022],[50.737,-2.034],[50.74,-2.039],[50.735,-2.048],[50.699,-2.083],[50.703,-2.058],[50.713,-2.036],[50.689,-2.014],[50.681,-2.003],[50.677,-1.953],[50.669,-1.946],[50.652,-1.953],[50.644,-1.932],[50.617,-1.967],[50.602,-1.965],[50.597,-1.984],[50.596,-2.065],[50.598,-2.082],[50.621,-2.157],[50.634,-2.343],[50.648,-2.377],[50.646,-2.398],[50.638,-2.436],[50.628,-2.448],[50.607,-2.46],[50.585,-2.466],[50.576,-2.456],[50.57,-2.431],[50.558,-2.429],[50.542,-2.439],[50.528,-2.453],[50.528,-2.46],[50.565,-2.46],[50.59,-2.484],[50.647,-2.6],[51.611,-2.6],[51.619,-2.58],[51.636,-2.574],[51.659,-2.556],[51.7,-2.495],[51.7,0.755],[51.693,0.761],[51.7,0.773],[51.7,0.94]],[[51.371,0.795],[51.375,0.775],[51.386,0.758],[51.412,0.734],[51.44,0.747],[51.446,0.754],[51.448,0.767],[51.421,0.891],[51.412,0.911],[51.398,0.932],[51.383,0.942],[51.371,0.936],[51.364,0.911],[51.371,0.795]],[[51.501,3.495],[51.519,3.462],[51.53,3.451],[51.546,3.447],[51.555,3.458],[51.595,3.56],[51.597,3.6],[51.446,3.6],[51.453,3.553],[51.459,3.535],[51.501,3.495]]];
  /* Vent en direct (décision de Paul du 09/12/2026) : deux stations par spot, mesuré seulement, jamais le prévu.
     Graphique à la Windguru : zoom sur 3 h par défaut, jusqu'à 48 h pour voir la tendance. */
  const LIVE = {
    zooms: [3, 6, 12, 24, 48], zoom: 6,
    dot: 3,                                      // heures : la pastille du bouton « Live » suit la plus forte rafale sur cette durée
    fresh: 30,                                   // minutes : au-delà, « pas de mesure récente »
    gap: 60,                                     // minutes : au-delà, la courbe s'interrompt (station vraiment muette)
    types: {plage:'plage', port:'port', ville:'en ville', semaphore:'sémaphore', falaise:'sur falaise', pointe:'pointe',
            aerodrome:'aérodrome', campagne:'campagne', plan_eau:"plan d'eau"},
  };

  // Deux modèles de vent (décision du 07/12/2026), chacun avec un secours qui prend le relais sans rien changer à l'écran.
  // Fin : Arome HD (Météo-France), secours Arome. Large : ECMWF HRES (Centre européen), secours GFS. h = portée en heures.
  const MODELS = [
    {k:'arome_hd', om:'meteofrance_arome_france_hd', name:'Arome HD', res:'1,5 km', h:48,  short:'AROME HD', tier:'fin'},
    {k:'arome',    om:'meteofrance_arome_france',    name:'Arome',    res:'2,5 km', h:48,  short:'AROME',    tier:'fin', backup:true},
    {k:'ecmwf',    om:'ecmwf_ifs',                   name:'ECMWF',    res:'9 km',   h:360, short:'ECMWF',    tier:'large'},
    {k:'gfs',      om:'gfs_global',                  name:'GFS',      res:'13 km',  h:384, short:'GFS',      tier:'large', backup:true},
  ];
  const CHAIN = ['arome_hd','arome','ecmwf','gfs','best'];   // pour chaque heure, le premier modèle qui a une valeur
  const FORECAST_DAYS = 8;                                    // aujourd'hui + 7 jours

  /* ---------- 2. Couleurs (une seule échelle pour toute la plateforme) ---------- */
  const WIND = [[8,'#E6F1FB'],[12,'#C4EFD0'],[16,'#86DE8F'],[20,'#E9E35A'],[25,'#F7B24B'],[30,'#EE6A4D'],[999,'#C34FC7']];
  const windCol = k => WIND.find(([m]) => k < m)[1];
  const windInk = k => k >= 25 ? '#fff' : '#0F1E2C';
  const SWELL = [[.5,'#EAF3FA'],[1,'#C9E3F5'],[1.5,'#8FC6EC'],[2,'#5AA6DF'],[3,'#2E7CC4'],[999,'#1D4F8C']];
  const swellCol = m => SWELL.find(([x]) => m < x)[1];
  const swellInk = m => m >= 2 ? '#fff' : '#0F1E2C';
  const rainCol = mm => mm < .5 ? '#E3EEF8' : mm < 2 ? '#B9D6F0' : '#7DB2E3';

  /* ---------- 3. Styles (injectés une fois, tout est préfixé nf-) ---------- */
  const CSS = `
.nf{--z:.85;--cw:calc(36px*var(--z));--lab:calc(88px*var(--z));
  --nf-surface:#fff;--nf-surface-2:#EEF3F1;--nf-ink:#0F1E2C;--nf-muted:#5A6B77;--nf-line:#DFE7E4;--nf-lime:#D7F55A;--nf-lime-soft:#F1FBCB;
  --nf-go:#178C57;--nf-warn:#D99A1E;--nf-stop:#C93A31;--nf-tide:#2B6E8E;--nf-tide-soft:#D7E7EE;
  --nf-f-data:"DM Mono",ui-monospace,"SFMono-Regular",Menlo,monospace;
  background:var(--nf-surface);color:var(--nf-ink);border:1px solid var(--nf-line);border-radius:calc(16px*var(--z));min-width:0;max-width:100%;position:relative;display:flex;flex-direction:column;font-size:14px;line-height:1.45;text-align:left}
.nf *{box-sizing:border-box}
.nf button{font-family:inherit;line-height:inherit;letter-spacing:inherit;color:inherit;cursor:pointer;margin:0;text-transform:none}
.nf-load{padding:20px 16px;color:var(--nf-muted);font-size:13px}
.nf-top{display:flex;align-items:center;gap:calc(10px*var(--z)) calc(16px*var(--z));flex-wrap:wrap;padding:calc(12px*var(--z)) calc(16px*var(--z)) calc(10px*var(--z))}
.nf-title{flex:none;display:flex;align-items:center;gap:calc(8px*var(--z));font-weight:800;font-size:calc(16px*var(--z));letter-spacing:-.01em}
.nf-sun{margin-left:auto;flex:none;display:flex;align-items:center;gap:calc(12px*var(--z));font-family:var(--nf-f-data);font-size:calc(12px*var(--z));color:var(--nf-muted)}
.nf-sun span{display:inline-flex;align-items:center;gap:calc(4px*var(--z))}
.nf-bar{display:flex;align-items:center;gap:calc(5px*var(--z));flex:1 1 0;min-width:0;padding:2px 0;overflow-x:auto;scrollbar-width:none}
.nf-bar::-webkit-scrollbar{display:none}
.nf-chip{flex:none;display:inline-flex;align-items:center;gap:calc(5px*var(--z));border:1px solid var(--nf-line);background:var(--nf-surface);border-radius:99px;padding:calc(4px*var(--z)) calc(9px*var(--z));font-size:calc(11.5px*var(--z));font-weight:600;color:var(--nf-muted);white-space:nowrap;transition:background .15s,border-color .15s,color .15s}
.nf-chip:hover{border-color:var(--nf-muted);color:var(--nf-ink)}
.nf-chip[aria-pressed="true"]{background:var(--nf-tide-soft);border-color:var(--nf-tide);color:var(--nf-ink)}
.nf-chip.nf-step{background:var(--nf-surface-2);color:var(--nf-ink)}
.nf-cnt{font-family:var(--nf-f-data);font-size:calc(10px*var(--z));background:var(--nf-ink);color:#fff;border-radius:99px;padding:0 5px;margin-left:1px}
.nf-sep{flex:none;width:1px;height:calc(20px*var(--z));background:var(--nf-line);margin:0 calc(2px*var(--z))}
.nf-scroll{flex:1 1 auto;min-height:0;overflow:auto;border-top:1px solid var(--nf-line);overscroll-behavior-x:contain}
.nf-grid{display:grid;grid-template-columns:var(--lab) repeat(var(--n),minmax(var(--cw),1fr));width:max-content;min-width:100%}
.nf-grid>div{min-width:0}
.nf-lab{position:sticky;left:0;z-index:3;background:var(--nf-surface);display:flex;align-items:center;gap:calc(4px*var(--z));padding:0 calc(10px*var(--z)) 0 calc(14px*var(--z));font-size:calc(12px*var(--z));font-weight:600;color:var(--nf-ink);border-right:1px solid var(--nf-line);white-space:nowrap;height:calc(28px*var(--z))}
.nf-lab small{font-weight:500;color:var(--nf-muted);font-size:calc(10.5px*var(--z))}
.nf-cell{display:grid;place-items:center;font-family:var(--nf-f-data);font-variant-numeric:tabular-nums;font-size:calc(12.5px*var(--z));height:calc(28px*var(--z));position:relative}
.nf-cell.nf-dstart{box-shadow:inset 1px 0 0 var(--nf-line)}
.nf-cell.nf-night:not(.nf-hr)>*{opacity:.32}
.nf-hr.nf-night{color:#A9B6BF}
.nf-cell.nf-past{opacity:.45}
.nf-dayh{grid-column:span var(--span);display:flex;align-items:center;gap:calc(7px*var(--z));padding:calc(8px*var(--z)) calc(8px*var(--z)) calc(4px*var(--z));font-size:calc(11.5px*var(--z));font-weight:800;letter-spacing:.06em;text-transform:uppercase;box-shadow:inset 1px 0 0 var(--nf-line);white-space:nowrap;overflow:hidden}
.nf-dayh button{border:0;background:transparent;padding:0;display:inline-flex;align-items:center;gap:calc(6px*var(--z));font-weight:800;letter-spacing:.06em;text-transform:uppercase;border-radius:6px}
.nf-dayh button:hover{color:var(--nf-tide)}
.nf-mt{font-family:var(--nf-f-data);font-size:calc(10px*var(--z));font-weight:500;letter-spacing:.03em;color:var(--nf-muted);border:1px solid var(--nf-line);border-radius:calc(5px*var(--z));padding:0 calc(5px*var(--z))}
.nf-hr{font-size:calc(11.5px*var(--z));color:var(--nf-muted);height:calc(21px*var(--z))}
.nf-hr.nf-now{color:var(--nf-ink);font-weight:500}
.nf-hr.nf-now::after{content:"";position:absolute;left:calc(8px*var(--z));right:calc(8px*var(--z));bottom:1px;height:calc(3px*var(--z));border-radius:3px;background:var(--nf-lime)}
.nf-v{width:calc(100% - 2px);height:calc(25px*var(--z));display:grid;place-items:center;border-radius:calc(6px*var(--z));font-weight:500}
.nf-sw{line-height:1.15;height:calc(28px*var(--z))}
.nf-sw small{display:block;font-size:calc(9.5px*var(--z));color:inherit;opacity:.7;text-align:center;line-height:1}
.nf-tide{grid-column:span var(--span);position:relative;height:calc(40px*var(--z));box-shadow:inset 1px 0 0 var(--nf-line)}
.nf-tide svg{position:absolute;inset:calc(4px*var(--z)) 0 0;width:100%;height:calc(100% - calc(4px*var(--z)));display:block}
.nf-tlab{position:absolute;top:calc(3px*var(--z));transform:translateX(-50%);font-family:var(--nf-f-data);font-size:calc(10px*var(--z));font-weight:500;color:var(--nf-tide);background:color-mix(in srgb,var(--nf-surface) 82%,transparent);padding:0 calc(3px*var(--z));border-radius:4px;white-space:nowrap}
.nf-tlab.nf-low{top:auto;bottom:calc(2px*var(--z));color:var(--nf-muted)}
.nf-dot{width:calc(13px*var(--z));height:calc(13px*var(--z));border-radius:50%;display:block;border:0;padding:0;flex:none}
.nf-dot.nf-go{background:var(--nf-go)}.nf-dot.nf-warn{background:var(--nf-warn)}.nf-dot.nf-stop{background:var(--nf-stop)}
button.nf-dot:hover{box-shadow:0 0 0 3px color-mix(in srgb,var(--nf-ink) 15%,transparent)}
.nf-dayh .nf-dot{width:calc(10px*var(--z));height:calc(10px*var(--z))}
.nf-dash{color:var(--nf-muted);font-size:calc(12px*var(--z))}
.nf-sportbtn{border:0;background:transparent;padding:calc(3px*var(--z)) calc(6px*var(--z)) calc(3px*var(--z)) 0;display:inline-flex;align-items:center;gap:calc(3px*var(--z));font-weight:700;font-size:calc(12px*var(--z));border-radius:6px}
.nf-sportbtn:hover{color:var(--nf-tide)}
.nf-rowsep{grid-column:1/-1;height:1px;background:var(--nf-line)}
.nf-tall{height:calc(31px*var(--z))}
.nf-foot{padding:calc(7px*var(--z)) calc(16px*var(--z));border-top:1px solid var(--nf-line);font-size:calc(10.5px*var(--z));color:var(--nf-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nf-foot a{color:var(--nf-muted);text-decoration:underline}
.nf.nf-resizable .nf-foot{padding-right:calc(30px*var(--z))}
.nf-grip{position:absolute;right:0;bottom:0;width:26px;height:26px;border:0;background:transparent;cursor:nwse-resize;touch-action:none;z-index:6;display:grid;place-items:end;padding:5px;color:var(--nf-muted)}
.nf-grip:hover,.nf.nf-sizing .nf-grip{color:var(--nf-ink)}
.nf.nf-sizing{user-select:none;-webkit-user-select:none}
.nf-size{position:absolute;right:0;top:-26px;z-index:6;font-family:var(--nf-f-data);font-size:11px;color:var(--nf-ink);background:var(--nf-lime);border-radius:6px;padding:1px 6px;pointer-events:none}
.nf-pop{position:absolute;z-index:30;background:var(--nf-surface);border:1px solid var(--nf-line);border-radius:calc(14px*var(--z));box-shadow:0 18px 50px rgba(15,36,54,.18);padding:calc(6px*var(--z));max-width:calc(100% - 16px)}
.nf-pop h3{margin:0;font-size:calc(13px*var(--z));font-weight:800;padding:calc(8px*var(--z)) calc(10px*var(--z)) calc(6px*var(--z))}
.nf-opt{display:flex;align-items:center;gap:calc(10px*var(--z));width:100%;border:0;background:transparent;border-radius:calc(9px*var(--z));padding:calc(9px*var(--z)) calc(10px*var(--z));text-align:left;font-size:calc(13.5px*var(--z));font-weight:600;white-space:nowrap}
.nf-opt:hover{background:var(--nf-surface-2)}
.nf-opt[aria-checked="true"]{background:var(--nf-lime-soft)}
.nf-opt small{margin-left:auto;font-family:var(--nf-f-data);font-size:calc(11px*var(--z));color:var(--nf-muted);font-weight:400}
.nf-ft{font-size:calc(11.5px*var(--z));color:var(--nf-muted);padding:calc(8px*var(--z)) calc(10px*var(--z)) calc(6px*var(--z));max-width:calc(300px*var(--z))}
.nf-tip{position:absolute;z-index:31;background:var(--nf-ink);color:#fff;border-radius:calc(10px*var(--z));padding:calc(9px*var(--z)) calc(11px*var(--z));font-size:calc(12.5px*var(--z));line-height:1.4;max-width:calc(250px*var(--z));box-shadow:0 10px 30px rgba(15,36,54,.25)}
.nf-tip b{display:block;margin-bottom:2px}
.nf .nf-cell>svg{width:calc(22px*var(--z));height:calc(22px*var(--z))}
.nf .nf-arrow{width:calc(16px*var(--z));height:calc(16px*var(--z));display:block}
.nf-chip svg,.nf-sportbtn svg{width:calc(12px*var(--z));height:calc(12px*var(--z))}
.nf-title svg{width:calc(20px*var(--z));height:calc(20px*var(--z))}
.nf-sun svg{width:calc(14px*var(--z));height:calc(14px*var(--z))}
.nf-opt svg{width:calc(16px*var(--z));height:calc(16px*var(--z));flex:none}
.nf :focus-visible{outline:2px solid var(--nf-ink);outline-offset:2px}
@media (max-width:560px){.nf{--cw:calc(34px*var(--z));--lab:calc(76px*var(--z))}.nf-bar{order:3;flex-basis:100%}}
.nf-livebtns{flex:none;display:flex;align-items:center;gap:calc(5px*var(--z))}
.nf-lbtn{flex:none;display:inline-flex;align-items:center;gap:calc(6px*var(--z));border:1px solid var(--nf-line);background:var(--nf-surface);border-radius:99px;padding:calc(4px*var(--z)) calc(10px*var(--z));font-size:calc(11.5px*var(--z));font-weight:600;color:var(--nf-ink);white-space:nowrap;max-width:calc(190px*var(--z))}
.nf-lbtn:hover{border-color:var(--nf-muted)}
.nf-lbtn span{overflow:hidden;text-overflow:ellipsis}
.nf-lbtn b{font-family:var(--nf-f-data);font-weight:500}
.nf-lbtn[aria-pressed="true"]{background:var(--nf-ink);border-color:var(--nf-ink);color:#fff}
.nf-ldot{--c:var(--nf-go);position:relative;flex:none;width:calc(10px*var(--z));height:calc(10px*var(--z));border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(15,30,44,.25)}
.nf-ldot::after{content:"";position:absolute;inset:0;border-radius:50%;background:var(--c);animation:nf-pulse 1.8s ease-out infinite}
.nf-ldot.nf-old{--c:#A39C91}.nf-ldot.nf-old::after{display:none}
.nf-lbtn[aria-pressed="true"] .nf-ldot{box-shadow:0 0 0 1.5px #fff}
@keyframes nf-pulse{from{transform:scale(1);opacity:.75}to{transform:scale(2.7);opacity:0}}
.nf-lst{flex:none;display:inline-flex;border:1px solid var(--nf-line);border-radius:99px;padding:2px;gap:1px}
.nf-lst button{border:0;background:transparent;border-radius:99px;padding:calc(3px*var(--z)) calc(10px*var(--z));font-size:calc(12.5px*var(--z));font-weight:700;color:var(--nf-muted);white-space:nowrap}
.nf-lst button[aria-pressed="true"]{background:var(--nf-ink);color:#fff;display:inline-flex;align-items:center;gap:calc(5px*var(--z))}
.nf-lst button:focus:not(:focus-visible){outline:none}
.nf-lst button svg{width:calc(13px*var(--z));height:calc(13px*var(--z))}
.nf-lmap{width:calc(320px*var(--z));max-width:calc(100vw - 48px)}
.nf-lmap svg{display:block;width:100%;height:auto;border-radius:calc(9px*var(--z))}
.nf-lmap p{margin:0;padding:calc(8px*var(--z)) calc(6px*var(--z)) calc(4px*var(--z));font-size:calc(12.5px*var(--z));color:var(--nf-ink)}
.nf-lmaph{display:flex;align-items:center;gap:8px;padding:calc(2px*var(--z)) calc(2px*var(--z)) calc(6px*var(--z)) calc(6px*var(--z));font-size:calc(13.5px*var(--z))}
.nf .nf-lmapx{position:absolute;right:8px;top:8px;border:1px solid var(--nf-line);background:var(--nf-surface);width:calc(28px*var(--z));height:calc(28px*var(--z));border-radius:50%;display:grid;place-items:center;color:var(--nf-ink)}
.nf-lmapn{position:relative;padding-right:40px}
.nf .nf-lmapx:hover{background:var(--nf-ink);color:#fff}
.nf-lmapx svg{width:calc(14px*var(--z));height:calc(14px*var(--z))}
.nf-lmapw{position:relative}
.nf-lmapz{position:absolute;right:8px;bottom:8px;display:flex;flex-direction:column;border:1px solid var(--nf-line);border-radius:8px;overflow:hidden;background:var(--nf-surface)}
.nf-lmapz button{border:0;background:var(--nf-surface);width:calc(30px*var(--z));height:calc(28px*var(--z));font-size:calc(17px*var(--z));font-weight:700;line-height:1;color:var(--nf-ink)}
.nf-lmapz button+button{border-top:1px solid var(--nf-line)}
.nf-lmapz button:hover:not(:disabled){background:var(--nf-surface-2)}
.nf-lmapz button:disabled{color:#B9C7CF;cursor:default}
.nf-lmap p small{display:block;color:var(--nf-muted);font-size:calc(11px*var(--z))}
.nf-linfo{position:absolute;top:calc(4px*var(--z));left:52px;z-index:3;font-size:calc(11px*var(--z));color:var(--nf-muted);background:color-mix(in srgb,var(--nf-surface) 85%,transparent);border-radius:4px;padding:0 4px;pointer-events:auto}
.nf-livep{position:relative;flex:1 1 auto;min-height:calc(180px*var(--z));border-top:1px solid var(--nf-line);padding:calc(4px*var(--z)) calc(12px*var(--z)) calc(2px*var(--z)) calc(6px*var(--z));display:flex;flex-direction:column}
.nf .nf-lclose{flex:none;display:inline-flex;align-items:center;gap:calc(5px*var(--z));border:1.5px solid var(--nf-ink);background:var(--nf-surface);color:var(--nf-ink);border-radius:99px;padding:calc(4px*var(--z)) calc(12px*var(--z)) calc(4px*var(--z)) calc(9px*var(--z));font-size:calc(12.5px*var(--z));font-weight:700}
.nf-lclose:hover{background:var(--nf-ink);color:#fff}
.nf-lclose svg{width:calc(13px*var(--z));height:calc(13px*var(--z))}
.nf-lold{color:var(--nf-stop);font-weight:600}
.nf-lchart{position:relative;flex:1 1 auto;min-height:0}
.nf-ly{position:absolute;left:0;top:0;bottom:0;width:44px;pointer-events:none;z-index:2;background:var(--nf-surface)}
.nf-lscroll{position:absolute;top:0;bottom:0;left:44px;right:0;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;touch-action:pan-x}
.nf-lscroll svg{display:block}
.nf-ltip{position:absolute;z-index:4;pointer-events:none;background:var(--nf-ink);color:#fff;border-radius:calc(8px*var(--z));padding:calc(5px*var(--z)) calc(8px*var(--z));font-size:calc(12px*var(--z));font-variant-numeric:tabular-nums;white-space:nowrap;top:4px}
.nf-lempty{color:var(--nf-muted);font-size:calc(12.5px*var(--z));padding:calc(24px*var(--z)) 0;text-align:center}
@media (prefers-reduced-motion:reduce){.nf *{transition:none!important}.nf-ldot::after{animation:none!important;display:none}}
`;
  function injectCSS(){
    if (document.getElementById('nf-css')) return;
    const s = document.createElement('style'); s.id = 'nf-css'; s.textContent = CSS; document.head.appendChild(s);
    if (!document.querySelector('link[href*="DM+Mono"]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&display=swap'; document.head.appendChild(l);
    }
  }

  /* ---------- 4. Données : Open-Meteo en direct, sinon relevé figé ---------- */
  const cache = {};
  function liveSource(spot){
    const key = spot.lat + ',' + spot.lon;
    if (!cache[key]) cache[key] = (async () => {
      const base = `latitude=${spot.lat}&longitude=${spot.lon}&timezone=Europe%2FParis&forecast_days=${FORECAST_DAYS}`;
      const oms = MODELS.filter(m => m.om).map(m => m.om).join(',');
      const [wind, wx, sea] = await Promise.all([
        getJSON(`https://api.open-meteo.com/v1/forecast?${base}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn&models=best_match,${oms}`),
        getJSON(`https://api.open-meteo.com/v1/forecast?${base}&hourly=temperature_2m,precipitation,weather_code`),
        getJSON(`https://marine-api.open-meteo.com/v1/marine?${base}&hourly=wave_height,wave_period,sea_level_height_msl`).catch(() => null),
      ]);
      const h = wind.hourly, models = {};
      MODELS.filter(m => m.om).concat([{k:'best', om:'best_match'}]).forEach(m => {
        if (h['wind_speed_10m_' + m.om]) models[m.k] = {w: rnd(h['wind_speed_10m_' + m.om]), g: rnd(h['wind_gusts_10m_' + m.om]), d: rnd(h['wind_direction_10m_' + m.om])};
      });
      return {live: true, t0: h.time[0].slice(0,10), n: h.time.length, models,
        temp: wx.hourly.temperature_2m, rain: wx.hourly.precipitation, code: wx.hourly.weather_code,
        wave: sea && sea.hourly.wave_height, per: sea && sea.hourly.wave_period, sea: sea && sea.hourly.sea_level_height_msl};
    })();
    return cache[key];
  }
  async function getJSON(u){ const r = await fetch(u); if (!r.ok) throw new Error(r.status); const j = await r.json(); if (j.error) throw new Error(j.reason); return j; }
  const rnd = a => (a || []).map(x => x == null ? null : Math.round(x));
  /* Transforme une réponse Open-Meteo brute (vent + marine, un seul modèle) au format du tableau.
     Sert aux maquettes qui ont déjà leur propre relevé figé. */
  function fromOpenMeteo(a, b){
    const h = a.hourly;
    return {live: false, t0: h.time[0].slice(0,10), n: h.time.length,
      models: {best: {w: rnd(h.wind_speed_10m), g: rnd(h.wind_gusts_10m), d: rnd(h.wind_direction_10m)}},
      temp: h.temperature_2m || null, rain: h.precipitation || null, code: h.weather_code || null,
      wave: b && b.hourly ? b.hourly.wave_height : null, per: b && b.hourly ? (b.hourly.wave_period || null) : null,
      sea: b && b.hourly ? b.hourly.sea_level_height_msl : null};
  }

  /* ---------- 5. Outils : temps, soleil, marée ---------- */
  const pad = n => String(n).padStart(2, '0');
  const DAYN = ['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
  function dateAt(t0, i){ const d = new Date(t0 + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d; }
  const iso = d => d.toISOString().slice(0,10);
  function nowParis(){
    const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date()).map(x => [x.type, x.value]));
    return {date: `${p.year}-${p.month}-${p.day}`, h: +p.hour + +p.minute / 60};
  }
  function parisOffset(date){
    const s = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Paris', timeZoneName:'shortOffset'}).format(date);
    const m = s.match(/GMT([+-]\d+)?/); return m && m[1] ? +m[1] : 0;
  }
  function sunTimes(date, lat, lon){ // lever et coucher, heure de Paris en heures décimales
    const rad = Math.PI / 180, N = Math.floor((date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5);
    const g = 2 * Math.PI / 365 * (N - 1);
    const eqt = 229.18 * (0.000075 + 0.001868*Math.cos(g) - 0.032077*Math.sin(g) - 0.014615*Math.cos(2*g) - 0.040849*Math.sin(2*g));
    const dec = 0.006918 - 0.399912*Math.cos(g) + 0.070257*Math.sin(g) - 0.006758*Math.cos(2*g) + 0.000907*Math.sin(2*g) - 0.002697*Math.cos(3*g) + 0.00148*Math.sin(3*g);
    const ha = Math.acos(Math.cos(90.833*rad) / (Math.cos(lat*rad) * Math.cos(dec)) - Math.tan(lat*rad) * Math.tan(dec)) / rad;
    const off = parisOffset(date);
    return {rise: (720 - 4*(lon + ha) - eqt) / 60 + off, set: (720 - 4*(lon - ha) - eqt) / 60 + off};
  }
  const hm = x => { const m = Math.round(x * 60); return `${Math.floor(m / 60)}h${pad(m % 60)}`; };
  function tideExtrema(sea){ // pleines et basses mers, interpolées à la minute près
    const out = [];
    for (let i = 1; i < sea.length - 1; i++) {
      const a = sea[i-1], b = sea[i], c = sea[i+1];
      if (a == null || b == null || c == null) continue;
      const hi = b > a && b >= c, lo = b < a && b <= c;
      if (!hi && !lo) continue;
      const den = a - 2*b + c, dx = den ? (a - c) / (2 * den) : 0;
      out.push({i: i + dx, high: hi, h: b});
    }
    return out;
  }
  /* Hauteur d'eau entre deux extrêmes exacts (cosinus, comme le serveur) ; null hors des marées connues. */
  function tideAt(tides, i){
    for (let k = 0; k + 1 < tides.length; k++) {
      const a = tides[k], b = tides[k + 1];
      if (i >= a.i && i <= b.i && b.i > a.i) return a.h + (b.h - a.h) * (1 - Math.cos(Math.PI * (i - a.i) / (b.i - a.i))) / 2;
    }
    return null;
  }
  function valueAt(data, i, chain){
    for (const k of chain) {
      const m = data.models[k];
      if (m && m.w[i] != null) return {w: m.w[i], g: m.g[i], d: m.d[i], k};
    }
    return {w: null, g: null, d: null, k: null};
  }
  const at = (arr, i) => arr && arr[i] != null ? arr[i] : null;

  /* ---------- 6. Pictos ---------- */
  const ICON = {
    wind: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/></svg>',
    rise: '<svg viewBox="0 0 24 24" fill="none" stroke="#D99A1E" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M9 6l3-3 3 3"/></svg>',
    set:  '<svg viewBox="0 0 24 24" fill="none" stroke="#D99A1E" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 3v5M9 5l3 3 3-3"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    check:'<svg viewBox="0 0 24 24" fill="none" stroke="#178C57" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    pin:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10.5a6 6 0 0 1 12 0C18 15.7 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/></svg>',
    close:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };
  const arrow = deg => `<svg class="nf-arrow" viewBox="0 0 24 24" style="transform:rotate(${(deg + 180) % 360}deg)" aria-hidden="true"><path d="M12 3 7 13h4v8h2v-8h4z" fill="#0F1E2C"/></svg>`;
  function sky(code, night){
    if (code == null) return '<span class="nf-dash">–</span>';
    const sun = '<circle cx="12" cy="12" r="4.5" fill="#F2B82E"/><g stroke="#F2B82E" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g>';
    const moon = '<path d="M15.5 4.5a7.5 7.5 0 1 0 4 12.7A6.5 6.5 0 0 1 15.5 4.5z" fill="#9FB3C2"/>';
    const cloud = (x=0,y=0,c='#C7D3DB') => `<path transform="translate(${x} ${y})" d="M7 18h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 7 18z" fill="${c}"/>`;
    const drops = '<g stroke="#4C93D6" stroke-width="1.8" stroke-linecap="round"><path d="M9 20.5l-1 2M13 20.5l-1 2M17 20.5l-1 2"/></g>';
    let g;
    if (code <= 1) g = night ? moon : sun;
    else if (code === 2) g = `<g transform="translate(-3 -3) scale(.75)">${night ? moon : sun}</g>${cloud(2,2)}`;
    else if (code === 3 || code === 45 || code === 48) g = cloud(0,0);
    else if (code >= 95) g = cloud(0,-2,'#8C9AA5') + '<path d="M12 17l-2 4h3l-1.5 3" stroke="#F2B82E" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    else g = cloud(0,-3,'#AFBDC7') + drops;
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${g}</svg>`;
  }
  /* ---------- 6 bis. Vent en direct : outils ---------- */
  const CARD = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'];
  const cardinal = d => CARD[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
  const parisHM = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {timeZone:'Europe/Paris', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date(t)).map(x => [x.type, x.value])); return {h: +p.hour, m: +p.minute}; };
  const hmOf = t => { const {h, m} = parisHM(t); return `${h}h${pad(m)}`; };
  const dayOf = t => new Intl.DateTimeFormat('fr-FR', {timeZone:'Europe/Paris', weekday:'short', day:'numeric'}).format(new Date(t));
  const livePoints = s => s.mesures.map(m => ({t: Date.parse(m.heure), w: m.ventKn, g: m.rafaleKn, d: m.directionDeg})).filter(p => p.w != null).sort((a, b) => a.t - b.t);
  const f1 = x => x == null ? '–' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ',');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

  /* ---------- 7. Le tableau ---------- */
  function mount(el, opt){
    injectCSS();
    const st = {
      days: opt.days || 3, profile: opt.profile || 'b2c', sport: opt.sport || (opt.sports && opt.sports[0] && opt.sports[0].id) || null,
      size: {w: BASE_SIZE.w, h: BASE_SIZE.h}, step: DEFAULT_STEP[opt.days || 3] || 3, on: null, compact: false, needW: 0,
      live: {open: !!opt.liveOpen, idx: 0, zoom: LIVE.zoom, h: 240, mapZoom: 0},
    };
    const spot = opt.spot;
    el.classList.add('nf'); if (opt.resizable) el.classList.add('nf-resizable');
    el.innerHTML = `${opt.title === false ? '' : `<div class="nf-top"><div class="nf-title">${ICON.wind}${esc(spot.name)}</div></div>`}<div class="nf-load">Chargement des prévisions…</div>`;
    let data = null, popEl = null;
    const src = opt.source ? opt.source(spot) : liveSource(spot);
    Promise.resolve(src).catch(() => null).then(d => {
      if (!d && opt.fallback) d = opt.fallback(spot);
      if (!d) { el.querySelector('.nf-load').textContent = 'Prévisions indisponibles pour le moment.'; return; }
      data = d; draw();
      if (opt.onData) opt.onData(d);
    });
    let liveData = null, liveSeq = 0;
    if (opt.live) Promise.resolve(opt.live(spot)).then(d => { if (d && d.stations) { liveData = d; if (data) draw(); } }).catch(() => {});
    const liveNow = () => opt.liveNow ? Date.parse(opt.liveNow) : Date.now();
    const liveOn = () => P().live && liveData && liveData.stations.length;

    const P = () => PROFILES[st.profile];
    const hasSport = () => P().layers.includes('sport') && opt.cond && opt.sports && opt.sports.length;
    const HAS = {houle: 'wave', maree: 'sea', pluie: 'rain', ciel: 'code', air: 'temp'};
    const layers = () => P().layers.filter(k => k === 'sport' ? hasSport() : !data || !HAS[k] || (data[HAS[k]] && data[HAS[k]].some(x => x != null)));
    function onSet(){ if (!st.on) st.on = new Set(P().on); return st.on; }

    function draw(){
      if (!data) return;
      const prof = P(), now = opt.today ? {date: opt.today, h: opt.nowH != null ? opt.nowH : 10} : nowParis(), on = onSet();
      const nDays = Math.floor(data.n / 24);
      const todayIdx = Math.round((Date.parse(now.date) - Date.parse(data.t0)) / 864e5);
      const ref = opt.date ? Math.round((Date.parse(opt.date) - Date.parse(data.t0)) / 864e5) : todayIdx;
      const start = Math.max(0, Math.min(ref, nDays - st.days));
      const cols = [];
      for (let d = start; d < start + st.days && d < nDays; d++)
        for (let h = HOURS[0]; h <= HOURS[1]; h += st.step) cols.push({day: d, h, i: d*24 + h});
      const chain = CHAIN;
      const dayList = [...new Set(cols.map(c => c.day))];
      const sun = {}; dayList.forEach(d => sun[d] = sunTimes(dateAt(data.t0, d), spot.lat, spot.lon));
      const ext = data.tides || tideExtrema(data.sea || []);
      const isToday = d => iso(dateAt(data.t0, d)) === now.date;
      const sportOn = hasSport() && on.has('sport');
      const vals = cols.map(c => {
        const v = valueAt(data, c.i, chain), day = sun[c.day];
        const night = c.h + st.step/2 <= day.rise || c.h - st.step/2 >= day.set;
        const past = isToday(c.day) && c.h + st.step <= now.h;
        const col = Object.assign({}, c, v, {date: iso(dateAt(data.t0, c.day)), night, past,
          wave: at(data.wave, c.i), per: at(data.per, c.i), rain: at(data.rain, c.i), code: at(data.code, c.i), temp: at(data.temp, c.i)});
        col.cond = sportOn && !night && v.w != null ? opt.cond(st.sport, col) : null;
        return col;
      });
      const dayModel = d => [...new Set(vals.filter(v => v.day === d && v.k).map(v => v.k))]
        .map(k => (MODELS.find(m => m.k === k) || {short: 'OPEN-METEO'}).short).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2).join(' / ');

      const L = layers().filter(k => on.has(k) && k !== 'sport');
      let h = '';
      const s0 = sun[dayList[0]];
      const liveView = liveOn() && st.live.open;
      h += `<div class="nf-top">${opt.title === false ? '' : `<div class="nf-title">${ICON.wind}${esc(spot.name)}</div>`}<div class="nf-bar" role="toolbar" aria-label="Affichage">`;
      if (liveView) {
        const cur = Math.min(st.live.idx, liveData.stations.length - 1);
        h += `<div class="nf-lst" role="group" aria-label="Station">${liveData.stations.map((x, k) => k === cur
          ? `<button data-nfa="lmap" data-k="${k}" aria-pressed="true" aria-haspopup="dialog" title="Voir où est la station">${esc(x.nom)}${ICON.pin}</button>`
          : `<button data-nfa="lstation" data-k="${k}" aria-pressed="false">${esc(x.nom)}</button>`).join('')}</div>`;
        h += `<span class="nf-sep"></span><button class="nf-chip nf-step" data-nfa="lzoommenu" aria-haspopup="true">${st.live.zoom} h${ICON.chev}</button></div>`;
      } else {
      if (st.compact) {
        const nOn = layers().filter(k => on.has(k)).length;
        h += `<button class="nf-chip" data-nfa="filters" aria-haspopup="true" aria-pressed="${nOn > 0}">Filtres${nOn ? ` <span class="nf-cnt">${nOn}</span>` : ''}${ICON.chev}</button>`;
      } else layers().forEach(k => { h += `<button class="nf-chip" data-nfa="layer" data-k="${k}" aria-pressed="${on.has(k)}">${LAYERS[k].label}</button>`; });
      h += `<span class="nf-sep"></span><button class="nf-chip nf-step" data-nfa="step" aria-haspopup="true">${st.step} h${ICON.chev}</button></div>`;
      }
      if (liveOn()) {
        // la pastille prend la couleur de la plus forte rafale mesurée ces 3 dernières heures, toutes stations confondues
        const since = liveNow() - LIVE.dot * 36e5;
        let top = null;
        liveData.stations.forEach(s => livePoints(s).forEach(x => { const v = x.g != null ? x.g : x.w; if (x.t >= since && (!top || v > top.v)) top = {v, nom: s.nom}; }));
        const title = top ? `Rafale la plus forte des ${LIVE.dot} dernières heures : ${Math.round(top.v)} nds (${top.nom})` : 'Pas de mesure récente';
        h += `<div class="nf-livebtns"><button class="nf-lbtn" data-nfa="live" aria-pressed="${st.live.open}" aria-expanded="${st.live.open}" title="${esc(title)}"><i class="nf-ldot${top ? '' : ' nf-old'}"${top ? ` style="--c:${windCol(top.v)}"` : ''} aria-hidden="true"></i>Live</button></div>`;
      }
      h += liveView ? `<button class="nf-lclose" data-nfa="lclose">${ICON.close}Fermer</button></div>`
        : `<div class="nf-sun"><span>${ICON.rise}${hm(s0.rise)}</span><span>${ICON.set}${hm(s0.set)}</span></div></div>`;

      if (liveView) h += livePanel();
      else {
      h += `<div class="nf-scroll"><div class="nf-grid" style="--n:${cols.length}"><div class="nf-lab" style="height:auto"></div>`;
      dayList.forEach(d => {
        const span = cols.filter(c => c.day === d).length, dt = dateAt(data.t0, d), dIso = iso(dt);
        const lbl = `${DAYN[dt.getUTCDay()]} ${dt.getUTCDate()}`;
        const dot = opt.dayDot ? opt.dayDot(dIso) : null;
        const inner = `${dot ? `<span class="nf-dot nf-${dot}" role="img" aria-label="${dot === 'go' ? 'Conditions réunies' : 'Conditions non réunies'}"></span>` : ''}<span>${lbl}</span>`;
        h += `<div class="nf-dayh" style="--span:${span}">${opt.onDay ? `<button data-nfa="day" data-k="${dIso}">${inner}</button>` : inner}${prof.modelTag ? `<span class="nf-mt">${dayModel(d)}</span>` : ''}</div>`;
      });
      const cls = (v, extra = '') => `nf-cell${v.h === HOURS[0] ? ' nf-dstart' : ''}${v.night ? ' nf-night' : ''}${v.past ? ' nf-past' : ''}${extra}`;
      const row = (label, fn, tall) => `<div class="nf-lab${tall ? ' nf-tall' : ''}">${label}</div>` + vals.map((v, j) => `<div class="${cls(v, tall ? ' nf-tall' : '')}">${fn(v, j)}</div>`).join('');
      const dash = '<span class="nf-dash">–</span>';
      h += `<div class="nf-lab nf-hr">Heure</div>` + vals.map(v => `<div class="${cls(v, ' nf-hr' + (isToday(v.day) && now.h >= v.h && now.h < v.h + st.step ? ' nf-now' : ''))}">${pad(v.h)}</div>`).join('');
      h += row('Vent <small>nds</small>', v => v.w == null ? dash : `<span class="nf-v" style="background:${windCol(v.w)};color:${windInk(v.w)}">${v.w}</span>`);
      h += row('Rafales <small>nds</small>', v => v.g == null ? dash : `<span class="nf-v" style="background:${windCol(v.g)};color:${windInk(v.g)}">${v.g}</span>`);
      h += row('Direction', v => v.d == null ? dash : arrow(v.d));
      L.forEach(k => {
        if (k === 'houle') h += row(`Houle <small>m${data.per ? ', s' : ''}</small>`, v => v.wave == null ? dash : `<span class="nf-v nf-sw" style="background:${swellCol(v.wave)};color:${swellInk(v.wave)}">${f1(v.wave)}${v.per != null ? `<small>${Math.round(v.per)} s</small>` : ''}</span>`, true);
        if (k === 'maree') h += `<div class="nf-lab" style="height:calc(40px*var(--z))">Marée</div>` + dayList.map(tideRow).join('');
        if (k === 'pluie') h += row('Pluie <small>mm</small>', v => v.rain == null ? dash : v.rain > 0 ? `<span class="nf-v" style="background:${rainCol(v.rain)}">${f1(v.rain)}</span>` : '<span class="nf-dash">·</span>');
        if (k === 'ciel') h += row('Ciel', v => sky(v.code, v.night));
        if (k === 'air') h += row('T°', v => v.temp == null ? dash : Math.round(v.temp) + '°');
      });
      if (sportOn) {
        const s = opt.sports.find(x => x.id === st.sport) || opt.sports[0];
        h += `<div class="nf-rowsep"></div>` + row(`<button class="nf-sportbtn" data-nfa="sport" aria-haspopup="true">${esc(s.name)}${ICON.chev}</button>`,
          (v, j) => v.cond ? `<button class="nf-dot nf-${v.cond.lvl}" data-nfa="why" data-j="${j}" aria-label="Voir le détail"></button>` : dash, true);
      }
      h += '</div></div>';
      }
      h += `<div class="nf-foot">${opt.foot ? esc(opt.foot(liveView ? liveData.stations[Math.min(st.live.idx, liveData.stations.length - 1)] : null)) : 'Météo : Open-Meteo, Météo-France'}</div>`;
      if (opt.resizable) h += `<span class="nf-size"></span><button class="nf-grip" data-grip aria-label="Redimensionner le tableau"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M11 3 3 11M11 7l-4 4M11 10.5l-.5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>`;
      el.innerHTML = h;
      el._vals = vals;
      applySize();
      // même hauteur totale qu'avec le tableau : la barre du haut peut changer un peu de hauteur en vue live
      const lp = el.querySelector('.nf-livep');
      if (lp && st.live.total && el.offsetHeight !== st.live.total) lp.style.height = Math.max(160, lp.offsetHeight - (el.offsetHeight - st.live.total)) + 'px';
      renderLive();

      function tideRow(d){
        const dc = cols.filter(c => c.day === d), span = dc.length;
        const a = dc[0].i - st.step / 2, b = dc[dc.length - 1].i + st.step / 2;
        const seg = (data.sea || []).slice(Math.max(0, d*24 - 6), d*24 + 30).filter(x => x != null);
        if (!seg.length) return `<div class="nf-tide" style="--span:${span}"></div>`;
        const W = 100, H = 40, lo = Math.min(...seg) - .3, hi = Math.max(...seg) + .3;
        const X = i => (i - a) / (b - a) * W, Y = v => H - (v - lo) / (hi - lo) * (H - 6);
        const pts = [];
        for (let i = Math.floor(a); i <= Math.ceil(b); i += data.tides ? .25 : 1) {
          const v = data.tides ? tideAt(data.tides, i) : data.sea[i];
          if (v != null) pts.push(`${X(i).toFixed(2)},${Y(v).toFixed(2)}`);
        }
        if (pts.length < 2) return `<div class="nf-tide" style="--span:${span}"></div>`;
        const labs = ext.filter(e => e.i >= a + .3 && e.i <= b - .3).map(e =>
          `<span class="nf-tlab${e.high ? '' : ' nf-low'}" style="left:${Math.max(7, Math.min(93, X(e.i)))}%">${hm(e.i - d*24)}</span>`).join('');
        const x0 = pts[0].split(',')[0], x1 = pts[pts.length - 1].split(',')[0];
        return `<div class="nf-tide" style="--span:${span}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="M${x0},${H} L${pts.join(' L')} L${x1},${H} Z" fill="#2B6E8E" fill-opacity=".16"/><polyline points="${pts.join(' ')}" fill="none" stroke="#2B6E8E" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>${labs}</div>`;
      }
    }

    /* ---------- Vent en direct : le panneau et son graphique ---------- */
    function livePanel(){
      const s = liveData.stations[Math.min(st.live.idx, liveData.stations.length - 1)];
      const p = livePoints(s), last = p[p.length - 1], now = liveNow();
      const fresh = last && (now - last.t) / 6e4 <= LIVE.fresh;
      let h = `<div class="nf-livep" role="region" aria-label="Vent mesuré à ${esc(s.nom)}" style="height:${st.live.h}px">`;
      h += `<div class="nf-lchart" data-lchart></div>`;
      if (last && !fresh) h += `<span class="nf-linfo"><span class="nf-lold">Pas de mesure récente</span></span>`;
      h += `</div>`;
      return h;
    }
    function stationMap(s){
      const type = LIVE.types[s.type] || s.type, km = String(s.distanceKm).replace('.', ',');
      const head = `<button class="nf-lmapx" data-nfa="lmapclose" aria-label="Fermer la carte">${ICON.close}</button>`;
      const txt = `<p>${esc(type)}, ${s.altitudeM} m<small>à ${km} km de ${esc(spot.name)}</small></p>`;
      if (s.latitude == null || s.longitude == null) return `<div class="nf-lmap nf-lmapn">${head}${txt}</div>`;
      const W = 320, H = 210, lat0 = (spot.lat + s.latitude) / 2, k = Math.cos(lat0 * Math.PI / 180);
      const px = [spot.lon * k, s.longitude * k], py = [spot.lat, s.latitude];
      const cx = (px[0] + px[1]) / 2, cy = (py[0] + py[1]) / 2;
      // de base, les deux points tiennent juste dans la carte ; « + » et « − » zooment autour du milieu
      const base = Math.max(Math.abs(px[0] - px[1]) / W, Math.abs(py[0] - py[1]) / H, 0.06 / W) * 1.5;
      const span = base / Math.pow(1.7, st.live.mapZoom);
      const X = lon => (lon * k - cx) / span + W / 2, Y = lat => H / 2 - (lat - cy) / span;
      const land = LAND.map(r => `<polygon points="${r.map(([la, lo]) => `${X(lo).toFixed(1)},${Y(la).toFixed(1)}`).join(' ')}"/>`).join('');
      const kmW = W * span / k * 111, bar = [1, 2, 5, 10, 20, 50, 100].find(v => v >= kmW / 5) || 100, barPx = bar / (kmW / W);
      const pt = (lat, lon, lab, station) => {
        const x = X(lon), y = Y(lat), right = x < W - 165;
        return `${station ? `<rect x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" rx="2" fill="#0F1E2C" transform="rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})"/>` : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="#fff" stroke="#0F1E2C" stroke-width="2.5"/>`}`
          + `<text x="${(x + (right ? 10 : -10)).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" font-size="12" font-weight="700" fill="#0F1E2C" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(lab)}</text>`;
      };
      const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(s.nom)} et ${esc(spot.name)} sur la carte"><rect width="${W}" height="${H}" fill="#D7E7EE"/>`
        + `<g fill="#F4F1EA" stroke="#9FB3C2" stroke-width="1" stroke-linejoin="round">${land}</g>`
        + pt(spot.lat, spot.lon, spot.name, false) + pt(s.latitude, s.longitude, s.nom, true)
        + `<g transform="translate(10 ${H - 12})"><line x1="0" x2="${barPx.toFixed(1)}" y1="0" y2="0" stroke="#0F1E2C" stroke-width="2"/><text x="${(barPx + 5).toFixed(1)}" y="4" font-size="10.5" fill="#0F1E2C" paint-order="stroke" stroke="#fff" stroke-width="3">${bar} km</text></g></svg>`;
      const zoom = `<div class="nf-lmapz"><button data-nfa="lmapzoom" data-k="1" aria-label="Zoomer"${st.live.mapZoom >= 4 ? ' disabled' : ''}>+</button><button data-nfa="lmapzoom" data-k="-1" aria-label="Dézoomer"${st.live.mapZoom <= -4 ? ' disabled' : ''}>−</button></div>`;
      return `<div class="nf-lmap"><div class="nf-lmapw">${svg}${head}${zoom}</div>${txt}</div>`;
    }
    function renderLive(){
      const box = el.querySelector('[data-lchart]'); if (!box || !liveData) return;
      const s = liveData.stations[Math.min(st.live.idx, liveData.stations.length - 1)];
      const p = livePoints(s);
      if (!p.length) { box.innerHTML = '<div class="nf-lempty">Pas encore de mesure pour cette station.</div>'; return; }
      const H = box.clientHeight, W = Math.max(120, box.clientWidth - 44), zoom = st.live.zoom, HR = 36e5;
      const end = Math.max(liveNow(), p[p.length - 1].t), first = Math.max(end - 48 * HR, p[0].t);
      const total = Math.max(zoom, (end - first) / HR), pxh = W / zoom, SW = Math.round(total * pxh) + 8, t0 = end - total * HR;
      const X = t => (t - t0) / HR * pxh + 4;
      const top = 22, bot = H - 18;
      const vis = p.filter(x => x.t >= end - zoom * HR);
      const vmax = Math.max(6, ...(vis.length ? vis : p).map(x => x.g != null ? x.g : x.w));
      const ymax = Math.ceil(vmax + 5), Y = v => bot - v / ymax * (bot - top);
      const gstep = ymax > 45 ? 10 : 5;
      let g = '', yl = '';
      const vtop = Math.floor((ymax - 1) / gstep) * gstep;
      for (let v = 0; v <= vtop; v += gstep) {
        g += `<line x1="0" x2="${SW}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#DFE7E4" stroke-width="1"/>`;
        yl += `<text x="40" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#5A6B77" font-family="DM Mono,monospace">${v === vtop ? '<tspan font-family="inherit" font-size="9">nds </tspan>' : ''}${v}</text>`;
      }
      // heures : pas selon le zoom, calé sur l'heure de Paris ; la date au passage de minuit
      const tick = zoom <= 3 ? .5 : zoom <= 6 ? 1 : zoom <= 12 ? 2 : zoom <= 24 ? 3 : 6;
      const off = parisOffset(new Date(end)) * HR;
      for (let t = Math.ceil((t0 + off) / (tick * HR)) * tick * HR - off; t <= end; t += tick * HR) {
        const x = X(t).toFixed(1), {h: hh, m: mm} = parisHM(t), midnight = hh === 0 && mm === 0;
        g += `<line x1="${x}" x2="${x}" y1="${top - 6}" y2="${bot}" stroke="${midnight ? '#B9C7CF' : '#EEF3F1'}" stroke-width="1"/>`;
        if (+x >= 16 && +x <= X(p[p.length - 1].t) - 58) g += `<text x="${x}" y="${H - 4}" text-anchor="middle" font-size="10.5" fill="${midnight ? '#0F1E2C' : '#5A6B77'}" font-weight="${midnight ? 700 : 400}" font-family="DM Mono,monospace">${midnight ? dayOf(t) : mm ? `${hh}h${pad(mm)}` : `${hh}h`}</text>`;
      }
      // morceaux de courbe : une passe manquée interrompt la courbe
      // Sur 12 h et plus, la courbe regroupe les mesures (moyenne du vent, rafale la plus forte) pour garder la tendance lisible ;
      // le survol lit toujours la mesure brute.
      const bucket = zoom <= 6 ? 0 : zoom <= 12 ? 12 : zoom <= 24 ? 30 : 60;
      const q = bucket ? Object.values(p.reduce((acc, x) => { const k = Math.floor(x.t / (bucket * 6e4)); (acc[k] = acc[k] || []).push(x); return acc; }, {}))
        .map(a => ({t: a.reduce((m, x) => m + x.t, 0) / a.length, w: a.reduce((m, x) => m + x.w, 0) / a.length,
          g: a.some(x => x.g != null) ? Math.max(...a.filter(x => x.g != null).map(x => x.g)) : null, d: a[a.length - 1].d})) : p;
      const gapMs = Math.max(LIVE.gap, bucket * 2.2) * 6e4;
      const segs = [[]];
      q.filter(x => x.t >= t0 - 6e5).forEach((x, i, a) => { if (i && x.t - a[i - 1].t > gapMs) segs.push([]); segs[segs.length - 1].push(x); });
      // dégradé vertical à l'échelle du vent : la couleur dit la force, comme Windguru
      const gid = `nfl${++liveSeq}`, frac = v => Math.max(0, Math.min(1, v / ymax)).toFixed(4);
      // fondu continu : chaque couleur de l'échelle est posée au milieu de son palier, le navigateur fond entre elles
      let lo = 0, stops = '';
      WIND.forEach(([hi, c]) => { if (lo < ymax) stops += `<stop offset="${frac(lo === 0 ? 0 : (lo + Math.min(hi, lo + 5)) / 2)}" stop-color="${c}"/>`; lo = hi; });
      let area = `<defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${bot}" y2="${Y(ymax).toFixed(1)}">${stops}</linearGradient></defs>`, lines = '';
      const pts = (a, k) => a.map(x => `${X(x.t).toFixed(1)},${Y(x[k]).toFixed(1)}`).join(' ');
      // courbe lissée sans dépasser les mesures (Hermite monotone) : elle passe par chaque point, sans bosse inventée
      const smooth = (a, k, cont) => {
        const P = a.map(x => [X(x.t), Y(x[k])]), n = P.length;
        if (n < 3) return (cont ? 'L' : 'M') + P.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L');
        const d = [], m = [];
        for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / ((P[i + 1][0] - P[i][0]) || 1));
        m[0] = d[0]; m[n - 1] = d[n - 2];
        for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
        for (let i = 0; i < n - 1; i++) {
          if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
          const A = m[i] / d[i], B = m[i + 1] / d[i], S = A * A + B * B;
          if (S > 9) { const T = 3 / Math.sqrt(S); m[i] = T * A * d[i]; m[i + 1] = T * B * d[i]; }
        }
        let path = `${cont ? 'L' : 'M'}${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
        for (let i = 0; i < n - 1; i++) {
          const h = (P[i + 1][0] - P[i][0]) / 3;
          path += `C${(P[i][0] + h).toFixed(1)},${(P[i][1] + m[i] * h).toFixed(1)} ${(P[i + 1][0] - h).toFixed(1)},${(P[i + 1][1] - m[i + 1] * h).toFixed(1)} ${P[i + 1][0].toFixed(1)},${P[i + 1][1].toFixed(1)}`;
        }
        return path;
      };
      segs.forEach(sg => {
        if (!sg.length) return;
        if (sg.length === 1) { const x = sg[0]; lines += `<circle cx="${X(x.t).toFixed(1)}" cy="${Y(x.w).toFixed(1)}" r="2.5" fill="#0F1E2C"/>`; return; }
        const gs = sg.filter(x => x.g != null);
        if (gs.length > 1) area += `<path d="${smooth(gs, 'g')}${smooth([...gs].reverse(), 'w', true)}Z" fill="url(#${gid})" fill-opacity=".62"/>`;
        area += `<path d="M${X(sg[0].t).toFixed(1)},${bot}${smooth(sg, 'w', true)}L${X(sg[sg.length - 1].t).toFixed(1)},${bot}Z" fill="url(#${gid})"/>`;
        lines += `<path d="${smooth(sg, 'w')}" fill="none" stroke="#0F1E2C" stroke-width="1.8" stroke-linejoin="round"/>`;
        if (gs.length > 1) lines += `<path d="${smooth(gs, 'g')}" fill="none" stroke="#5A6B77" stroke-width="1.2" stroke-dasharray="3 3"/>`;
      });
      // valeurs et flèches, espacées d'au moins 34 px
      let marks = '', lastX = -99;
      // un chiffre se pose au-dessus de la plus haute des trois mesures voisines : il ne tombe jamais dans un creux
      const near = (i, k) => Math.max(...[q[i - 1], q[i], q[i + 1]].filter(x => x && x[k] != null).map(x => x[k]));
      q.forEach((x, i) => {
        if (x.t < t0) return;
        const xx = X(x.t); if (xx < 14 || xx - lastX < 34) return; lastX = xx;
        const wTop = near(i, 'w'), gTop = x.g != null ? near(i, 'g') : null;
        if (gTop != null && Y(gTop) < Y(wTop) - 12) marks += `<text x="${xx.toFixed(1)}" y="${(Y(gTop) - 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#5A6B77" font-family="DM Mono,monospace">${Math.round(x.g)}</text>`;
        marks += `<text x="${xx.toFixed(1)}" y="${(Y(wTop) - 5).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="500" fill="#0F1E2C" font-family="DM Mono,monospace" paint-order="stroke" stroke="#fff" stroke-width="3">${Math.round(x.w)}</text>`;
        if (x.d != null) marks += `<g transform="translate(${xx.toFixed(1)} ${Math.min(Y(x.w) + 19, bot - 8).toFixed(1)}) rotate(${(x.d + 180) % 360})"><path d="M0-6.5 3.6 2H1v4.5h-2V2h-2.6z" fill="#0F1E2C"/></g>`;
      });
      const last = p[p.length - 1];
      marks += `<circle cx="${X(last.t).toFixed(1)}" cy="${Y(last.w).toFixed(1)}" r="3.5" fill="#0F1E2C" stroke="#fff" stroke-width="1.5"/>`;
      // la dernière mesure, en gras sur l'axe des heures : c'est la dernière mise à jour
      marks += `<text x="${(X(last.t) + 3).toFixed(1)}" y="${H - 4}" text-anchor="end" font-size="11" font-weight="700" fill="#0F1E2C" font-family="DM Mono,monospace">${hmOf(last.t)}</text>`;
      box.innerHTML = `<svg class="nf-ly" width="44" height="${H}" aria-hidden="true">${yl}</svg>`
        + `<div class="nf-lscroll"><svg width="${SW}" height="${H}" role="img" aria-label="Vent moyen et rafales mesurés sur ${zoom} h">${g}${area}${lines}${marks}<line class="nf-lcur" x1="0" x2="0" y1="${top - 6}" y2="${bot}" stroke="#0F1E2C" stroke-width="1" visibility="hidden"/></svg></div>`
        + `<div class="nf-ltip" hidden></div>`;
      const sc = box.querySelector('.nf-lscroll'), cur = box.querySelector('.nf-lcur'), tip = box.querySelector('.nf-ltip');
      sc.scrollLeft = sc.scrollWidth;
      const pick = e => {
        const r = sc.firstElementChild.getBoundingClientRect(), t = t0 + (e.clientX - r.left - 4) / pxh * HR;
        let best = null; p.forEach(x => { if (!best || Math.abs(x.t - t) < Math.abs(best.t - t)) best = x; });
        if (!best || Math.abs(best.t - t) > 15 * 6e4) { cur.setAttribute('visibility', 'hidden'); tip.hidden = true; return; }
        const xx = X(best.t); cur.setAttribute('x1', xx); cur.setAttribute('x2', xx); cur.setAttribute('visibility', 'visible');
        tip.textContent = `${hmOf(best.t)}, ${Math.round(best.w)} nds${best.g != null ? `, raf. ${Math.round(best.g)}` : ''}${best.d != null ? `, ${cardinal(best.d)}` : ''}`;
        tip.hidden = false;
        const B = box.getBoundingClientRect(), xr = r.left + xx - B.left;
        tip.style.left = Math.max(46, Math.min(B.width - tip.offsetWidth - 2, xr + 8)) + 'px';
      };
      sc.addEventListener('pointermove', pick);
      sc.addEventListener('pointerdown', pick);
      sc.addEventListener('pointerleave', () => { cur.setAttribute('visibility', 'hidden'); tip.hidden = true; });
    }
    /* taille et mode filtre : dès que toutes les puces ne tiennent plus sur la ligne, elles passent dans « Filtres » */
    function applySize(){
      if (opt.resizable) {
        el.style.width = st.size.w ? st.size.w + 'px' : '';
        el.style.height = st.size.h ? st.size.h + 'px' : '';
        const lab = el.querySelector('.nf-size'); if (lab) { const r = el.getBoundingClientRect(); lab.textContent = `${Math.round(r.width)} × ${Math.round(r.height)} px`; }
      }
      fitBar();
    }
    function fitBar(){
      const bar = el.querySelector('.nf-bar'); if (!bar || !bar.clientWidth || (st.live.open && liveOn())) return;
      if (!st.compact && bar.scrollWidth > bar.clientWidth + 1) { st.needW = bar.scrollWidth; st.compact = true; redraw(); }
      else if (st.compact && st.needW && bar.clientWidth >= st.needW) { st.compact = false; redraw(); }
    }
    function redraw(){ const reopen = popEl && popEl.dataset.kind === 'filters'; closePop(); draw(); if (reopen) openFilters(); }
    function openFilters(){
      const b = el.querySelector('[data-nfa="filters"]'); if (!b) return;
      const on = onSet();
      openPop(b, layers().map(k => `<button class="nf-opt" data-nfa="ftoggle" data-k="${k}" role="menuitemcheckbox" aria-checked="${on.has(k)}">${LAYERS[k].label}${on.has(k) ? ICON.check : ''}</button>`).join(''));
      popEl.dataset.kind = 'filters';
    }
    if (opt.resizable) {
      el.addEventListener('pointerdown', e => {
        const g = e.target.closest('[data-grip]'); if (!g) return;
        e.preventDefault(); document.getSelection().removeAllRanges(); g.setPointerCapture(e.pointerId); el.classList.add('nf-sizing');
        const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
        const move = ev => { st.size.w = Math.max(300, Math.round(r.width + ev.clientX - x0)); st.size.h = Math.max(160, Math.round(r.height + ev.clientY - y0)); applySize(); };
        const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); el.classList.remove('nf-sizing'); };
        g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
      });
      el.addEventListener('dblclick', e => { if (e.target.closest('[data-grip]')) { st.size = {w: BASE_SIZE.w, h: BASE_SIZE.h}; applySize(); } });
    }
    let liveW = 0;
    const onResize = () => { fitBar(); const b = el.querySelector('[data-lchart]'); if (b && b.clientWidth !== liveW) { liveW = b.clientWidth; renderLive(); } };
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(el); else window.addEventListener('resize', onResize);

    function closePop(){ if (popEl) { popEl.remove(); popEl = null; } }
    function openPop(anchor, html, tip){
      closePop();
      popEl = document.createElement('div'); popEl.className = tip ? 'nf-tip' : 'nf-pop'; popEl.innerHTML = html;
      el.appendChild(popEl);
      const r = anchor.getBoundingClientRect(), R = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left - R.left, R.width - popEl.offsetWidth - 8));
      popEl.style.left = left + 'px'; popEl.style.top = (r.bottom - R.top + 6) + 'px';
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-nfa]');
      if (!b || !el.contains(b)) { if (!e.target.closest('.nf-pop,.nf-tip')) closePop(); return; }
      const a = b.dataset.nfa, on = onSet();
      if (a === 'filters') openFilters();
      else if (a === 'ftoggle') { const k = b.dataset.k; on.has(k) ? on.delete(k) : on.add(k); closePop(); draw(); openFilters(); }
      else if (a === 'layer') { const k = b.dataset.k; on.has(k) ? on.delete(k) : on.add(k); closePop(); draw(); }
      else if (a === 'step') openPop(b, P().steps.map(s => `<button class="nf-opt" data-nfa="setstep" data-k="${s}" aria-checked="${s === st.step}">${s} h${s === st.step ? ICON.check : ''}</button>`).join(''));
      else if (a === 'setstep') { st.step = +b.dataset.k; closePop(); draw(); }
      else if (a === 'sport') openPop(b, '<h3>Conditions pour</h3>' + opt.sports.map(s => `<button class="nf-opt" data-nfa="setsport" data-k="${s.id}" aria-checked="${s.id === st.sport}">${esc(s.name)}${s.id === st.sport ? ICON.check : ''}</button>`).join(''));
      else if (a === 'setsport') { st.sport = b.dataset.k; closePop(); draw(); }
      else if (a === 'day') { closePop(); opt.onDay(b.dataset.k); }
      else if (a === 'live') {
        // la vue live prend la place du tableau sans changer sa hauteur
        if (!st.live.open) { const g = el.querySelector('.nf-scroll'); st.live.h = Math.max(200, g ? g.offsetHeight : 240); st.live.total = el.offsetHeight; }
        st.live.open = !st.live.open; closePop(); draw();
      }
      else if (a === 'lstation') { st.live.idx = +b.dataset.k; closePop(); draw(); }
      else if (a === 'lmap') { st.live.mapZoom = 0; openPop(b, stationMap(liveData.stations[+b.dataset.k])); popEl.setAttribute('role', 'dialog'); popEl.dataset.k = b.dataset.k; }
      else if (a === 'lmapzoom') { st.live.mapZoom = Math.max(-4, Math.min(4, st.live.mapZoom + +b.dataset.k)); popEl.innerHTML = stationMap(liveData.stations[+popEl.dataset.k]); }
      else if (a === 'lmapclose') closePop();
      else if (a === 'lzoommenu') openPop(b, LIVE.zooms.map(z => `<button class="nf-opt" data-nfa="lzoom" data-k="${z}" aria-checked="${z === st.live.zoom}">${z} h${z === st.live.zoom ? ICON.check : ''}</button>`).join(''));
      else if (a === 'lzoom') { st.live.zoom = +b.dataset.k; closePop(); draw(); }
      else if (a === 'lclose') { st.live.open = false; closePop(); draw(); }
      else if (a === 'why') {
        const v = el._vals[+b.dataset.j], c = v.cond;
        const head = c.lvl === 'go' ? 'Ça peut passer' : c.lvl === 'warn' ? 'À confirmer avec l’école' : 'Conditions difficiles';
        openPop(b, `<b>${head} à ${v.h}h</b>${c.why && c.why.length ? c.why.map(esc).join(' · ') : 'Rien ne bloque pour un débutant sur ce créneau.'}<br><span style="opacity:.7">La décision finale revient toujours au moniteur.</span>`, true);
      }
    });
    document.addEventListener('click', e => { if (e.target.isConnected && !el.contains(e.target)) closePop(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });

    return {
      set(o){ if (o.profile && o.profile !== st.profile) { st.profile = o.profile; st.on = null; st.compact = false; } Object.assign(st, o); closePop(); draw(); },
      refresh(){ closePop(); draw(); },
    };
  }

  return {mount, fromOpenMeteo, PROFILES, LAYERS, MODELS, LIVE, windCol, windInk, swellCol, swellInk, arrow};
})();
