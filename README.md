# notilapp-landing
Landing Marin Demain (marindemain.com). Le nom du dépôt reste notilapp-landing.


## Blog et spots

Une page = un fichier dans `contenu/` (réglages en JSON en haut, puis le contenu). Après une modification :

    python3 outils/pages.py

Le script réécrit `blog/`, `spots/`, `sitemap.xml` et `robots.txt` : ne pas les modifier à la main. Style : `pages.css`. Recherche, filtres et formulaire : `pages.js` (le formulaire est la copie de celui de `index.html`). Photos : `img/`. Le pied de page et la fenêtre du formulaire viennent de `index.html`.

On ne met en ligne que des fiches validées. Aucun lien vers le site d'une école, d'un club ou d'une source.

## Tableau météo (articles et fiches spots)

`<div data-meteo="berck"></div>` là où il doit apparaître, et `<script src="/meteo.js" defer></script>` avant `</body>`. Sur une fiche spot, ajouter `data-live="oui"` pour le bouton « Live » ; jamais dans un article. Réglages et noms des spots : en tête de `meteo.js`.

`tableau-meteo.js` est la copie du tableau commun (doc projet `claude/notil-forecast.js`) : le modifier là-bas d'abord, puis le recopier ici.
