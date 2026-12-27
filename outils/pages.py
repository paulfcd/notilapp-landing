#!/usr/bin/env python3
"""Fabrique les pages blog et spots, sitemap.xml et robots.txt.

    python3 outils/pages.py

Une page = un fichier dans contenu/ : ses réglages en JSON dans le commentaire du haut, puis son contenu.
Réglages : type (article, spot, sport), titre, desc, chemin, cote, sport, photo, ordre ; seo (titre pour Google) ;
picto (page sport) ; date et minutes (article) ; une (article affiché en tête du blog).
Ne pas modifier à la main les fichiers de blog/ et spots/ : ils sont réécrits à chaque passage.
"""
import hashlib,html,json,re,shutil
from pathlib import Path
R=Path(__file__).resolve().parent.parent; SITE='https://marindemain.com'
e=lambda t:html.escape(t,quote=True)
nb=lambda t:re.sub(r' (?=[:;?!»])','\u00a0',t)
pages=[]
for f in sorted((R/'contenu').glob('*.html')):
    m=re.match(r'<!--\n(.*?)\n-->\n(.*)',f.read_text(),re.S); d=json.loads(m[1]); d['corps']=m[2].strip(); pages.append(d)
pages.sort(key=lambda d:d['ordre'])
accueil=(R/'index.html').read_text()
bloc=lambda a,b:accueil[accueil.index(a):accueil.index(b)+len(b)]
pied=bloc('<footer class="pied"','</footer>').replace('src="logo.png"','src="/logo.png"')
fenetre=bloc('<dialog id="wl"','</dialog>')

# Le numéro change avec le fichier : le navigateur ne garde pas un ancien style.
ver=lambda f:f'/{f}?v='+hashlib.md5((R/f).read_bytes()).hexdigest()[:8]

def page(chemin,titre,desc,corps,photo,ld,meteo=False,genre='website'):
    assert '—' not in corps+titre+desc, chemin
    u=SITE+chemin; dest=R/chemin.strip('/')/'index.html'; dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_text(f'''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(titre)}{' | Marin Demain' if len(titre)<50 else ''}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{u}">
<meta property="og:type" content="{genre}">
<meta property="og:site_name" content="Marin Demain">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="{e(titre)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{u}">
<meta property="og:image" content="{SITE}/img/{photo}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1F5E6B">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/favicon-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Instrument+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap">
<link rel="stylesheet" href="{ver('pages.css')}">
<script type="application/ld+json">{json.dumps({'@context':'https://schema.org','@graph':ld},ensure_ascii=False)}</script>
</head>
<body>
<div class="site">
<header class="haut"><a href="/"><img src="/logo.png" alt="Marin Demain, accueil" width="56" height="56"></a><nav aria-label="Menu"><a href="/blog/"{' aria-current="page"' if chemin=='/blog/' else ' aria-current="true"'}>Blog</a></nav><button class="btn petit" type="button" data-form="liste">Liste d’attente</button></header>
{corps}
<div class="barre"><button type="button" data-form="liste">Liste d’attente</button><button type="button" data-form="pro">Devenir partenaire</button></div>
{pied}
</div>
{fenetre}
<script src="{ver('pages.js')}" defer></script>
{'<script src="/meteo.js" defer></script>' if meteo else ''}
</body>
</html>
''')

org={'@type':'Organization','@id':SITE+'/#org','name':'Marin Demain','url':SITE+'/','logo':SITE+'/logo.png'}
def fil(d):
    l=[('Blog','/blog/')]+[(p['titre'],p['chemin']) for p in pages if d['chemin'].startswith(p['chemin'])]
    return {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':i+1,'name':n,'item':SITE+c} for i,(n,c) in enumerate(l)]}
for x in ('blog','spots'): shutil.rmtree(R/x,ignore_errors=True)
for d in pages:
    ld=[org,fil(d)]
    if d['type']=='article':
        ld.append({'@type':'Article','headline':d['titre'],'description':d['desc'],'image':f"{SITE}/img/{d['photo']}",'datePublished':d['date'],'dateModified':d.get('maj',d['date']),'inLanguage':'fr','mainEntityOfPage':SITE+d['chemin'],'author':{'@type':'Person','name':'Paul Fourcard'},'publisher':{'@id':org['@id']}})
    page(d['chemin'],d.get('seo') or d['titre'],d['desc'],d['corps'],d['photo'],ld,'data-meteo' in d['corps'],'article' if d['type']=='article' else 'website')

une=next(d for d in pages if d.get('une')); une_premiere=[une]+[d for d in pages if d is not une]
NOM={'article':'Article','spot':'Spot','sport':'Sport'}
sports_de=lambda d:[d['sport']] if d['type']!='spot' else [p['sport'] for p in pages if p['type']=='sport' and p['chemin'].startswith(d['chemin'])]
def fiche(d):
    pic=f'<img class="pic" src="/img/{d["picto"]}" alt="">' if d.get('picto') else ''
    return f'<a class="fic" href="{d["chemin"]}" data-y="{d["type"]}" data-s="{e("|".join(sports_de(d)))}" data-z="{e(d["cote"])}"{" data-une" if d is une else ""}><span class="ph"><img src="/img/{d["photo"]}" alt="" loading="lazy">{pic}</span><small>{NOM[d["type"]]}</small><strong>{nb(d["titre"])}</strong></a>'
bouton=lambda k,v,l,c='':f'<button type="button"{c} data-f="{k}" data-v="{e(v)}"><span>{l}</span><i></i></button>'
cotes=[c for c in ('Côte d’Opale','Baie de Somme','Normandie') if any(d['cote']==c for d in pages)]
sports=sorted({s for d in pages for s in sports_de(d)})
ico=lambda d,w=20:f'<svg width="{w}" height="{w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
LOUPE=ico('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>')
REGLAGES=ico('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>')
VAGUES=ico('<path d="M3 9c3-3 6-3 9 0s6 3 9 0M3 16c3-3 6-3 9 0s6 3 9 0"/>',24)
PICTO={d['sport']:f'<img src="/img/{d["picto"]}" alt="" width="38" height="38">' for d in pages if d.get('picto')}
desc='Les spots, les sports nautiques et nos articles, de la Côte d’Opale à la Normandie.'
page('/blog/','Le blog : spots, sports nautiques et articles',desc,f'''<div class="large"><div class="entete"><header class="tete"><h1>Le blog</h1><p class="sous">Les spots, les sports et nos articles, de la Côte d’Opale à la Normandie.</p></header><a class="vedette" href="{une['chemin']}"><img src="/img/{une['photo']}" alt=""><strong>{nb(une['titre'])}</strong></a></div>
<main class="hub"><div class="tri" role="search"><div class="cherche"><label for="q">Rechercher</label><div class="champ">{LOUPE}<input id="q" type="search" enterkeyhint="search" placeholder="Une plage, un sport…"><button type="button" class="ouvre" id="ouvre" aria-haspopup="dialog" aria-label="Filtrer par côte et par sport">{REGLAGES}<b id="combien" hidden></b></button></div></div>
<div class="rub">{bouton('y','','Tout')}{bouton('y','article','Articles')}{bouton('y','spot','Spots')}{bouton('y','sport','Sports<span class="long"> par spot</span>')}</div>
<div class="actifs" id="actifs"></div>
<dialog class="plus-tri" id="filtres" aria-labelledby="filtres-t"><div class="ft"><h2 id="filtres-t">Filtrer</h2><button type="button" id="ferme-filtres" aria-label="Fermer">×</button></div>
<div class="fc"><b>Côte</b><div class="puces">{bouton('z','','Toutes',' class="tel"')}{''.join(bouton('z',c,c) for c in cotes)}</div><b>Sport</b><div class="puces sp">{bouton('s','',VAGUES+'Tous les sports',' class="tel"')}{''.join(bouton('s',x,PICTO.get(x,'')+x) for x in sports)}</div></div>
<div class="fb"><button type="button" class="ef" id="efface-filtres">Effacer</button><button type="button" class="btn" id="voir"></button></div></dialog></div>
<section><div class="etat" aria-live="polite"><strong id="nb"></strong><button type="button" id="efface" hidden>Tout effacer</button></div><div class="grille" id="grille">
{chr(10).join(map(fiche,une_premiere))}
</div><nav class="pages" id="pages" aria-label="Pages"></nav></section></main></div>''',une['photo'],[org,{'@type':'CollectionPage','name':'Le blog','url':SITE+'/blog/','description':desc,'inLanguage':'fr'}])
# /spots/ n'a pas de page à lui : il mène au blog.
(R/'spots/index.html').write_text(f'<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Marin Demain</title><meta name="robots" content="noindex"><link rel="canonical" href="{SITE}/blog/"><meta http-equiv="refresh" content="0;url=/blog/"></head><body><a href="/blog/">Voir les spots</a></body></html>\n')
liens=['/','/blog/']+[d['chemin'] for d in pages]
(R/'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'<url><loc>{SITE}{c}</loc></url>\n' for c in liens)+'</urlset>\n')
(R/'robots.txt').write_text(f'User-agent: *\nDisallow: /contenu/\nDisallow: /outils/\n\nSitemap: {SITE}/sitemap.xml\n')
print(len(liens),'pages'); [print(SITE+c) for c in liens]
