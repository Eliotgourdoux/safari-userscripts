# Safari Userscripts

Trois scripts qui corrigent ce qui m'agaçait au quotidien sur YouTube et Instagram, dans Safari.

## Les scripts

**YouTube Speed** (`youtube-speed.user.js`)
YouTube remet la vitesse à 1× à chaque changement de vidéo. Le script réimpose la vitesse choisie pendant les secondes qui suivent le chargement, sans recharger la page.
Raccourcis : `D` plus vite, `S` moins vite, `R` retour à 1×, `A` bascule entre 1× et la vitesse favorite.

**YouTube Row Fixer** (`youtube-row-fixer.user.js`)
Fixe le nombre de vidéos, de posts et de Shorts affichés par ligne, quelle que soit la largeur de la fenêtre.

**Instagram Non-Mutual Finder** (`instagram-non-mutual-finder.user.js`)
Liste les comptes qui ne vous suivent pas en retour, détecte les désabonnements et les nouveaux abonnés en comparant des instantanés successifs. Un garde-fou rejette les scans incomplets : une session expirée renvoie une liste tronquée, qui faisait croire à des centaines de faux départs.

## Installation

1. Installer l'extension [Userscripts](https://github.com/quoid/userscripts) pour Safari (ou Tampermonkey sur un autre navigateur).
2. Ouvrir le fichier `.user.js` voulu et l'ajouter à l'extension.

## Stack

JavaScript, sans dépendance. Les scripts s'exécutent au chargement de la page (`document-start`) et suivent la navigation interne de YouTube et d'Instagram.
