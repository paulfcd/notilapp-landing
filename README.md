# notilapp-landing
Landing Marin Demain (marindemain.com). Le nom du dépôt reste notilapp-landing.


## Tableau météo (articles et fiches spots)

`<div data-meteo="berck"></div>` là où il doit apparaître, et `<script src="/meteo.js" defer></script>` avant `</body>`. Sur une fiche spot, ajouter `data-live="oui"` pour le bouton « Live » ; jamais dans un article. Réglages et noms des spots : en tête de `meteo.js`. Page d'essai, hors de Google : `/essai-meteo.html`.

`tableau-meteo.js` est la copie du tableau commun (doc projet `claude/notil-forecast.js`) : le modifier là-bas d'abord, puis le recopier ici.
