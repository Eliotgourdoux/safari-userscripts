# Safari Userscripts

YouTube décide seul du nombre de vidéos par ligne, et Safari n'a pas les extensions de Chrome pour le corriger. Ces scripts le font : YouTube Row Fixer impose une grille de 4 vidéos par ligne en pleine largeur.

Pour caster YouTube sur un Chromecast depuis Safari, voir [youtube-cast-safari](https://github.com/Eliotgourdoux/youtube-cast-safari).

## Les scripts

**YouTube Row Fixer** (`youtube-row-fixer.user.js`)
Impose 4 vidéos et 4 posts par ligne (8 pour les Shorts), en pleine largeur. YouTube précalcule ses lignes : le script les aplatit en CSS pour que la grille se recompose avec le bon nombre de colonnes, puis tient malgré la navigation interne du site. Les valeurs se règlent en tête de fichier.

**YouTube Speed** (`youtube-speed.user.js`)
YouTube remet la vitesse à 1× à chaque changement de vidéo. Le script réimpose la vitesse choisie pendant les secondes qui suivent le chargement, sans recharger la page.
Raccourcis : `D` plus vite, `S` moins vite, `R` retour à 1×, `A` bascule entre 1× et la vitesse favorite.

**Instagram Non-Mutual Finder** (`instagram-non-mutual-finder.user.js`)
Liste les comptes qui ne vous suivent pas en retour, détecte les désabonnements et les nouveaux abonnés en comparant des instantanés successifs. Un garde-fou rejette les scans incomplets : une session expirée renvoie une liste tronquée, qui faisait croire à des centaines de faux départs.

## Installation

1. Installer l'extension [Userscripts](https://github.com/quoid/userscripts) pour Safari (ou Tampermonkey sur un autre navigateur).
2. Ouvrir le fichier `.user.js` voulu et l'ajouter à l'extension.

## Stack

JavaScript, sans dépendance. Les scripts s'exécutent au chargement de la page (`document-start`) et suivent la navigation interne de YouTube et d'Instagram.
