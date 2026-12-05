# Validation finale YT Music (Windows)

## Vérifications automatisées
- Analyse statique, TypeScript, tests Playwright, audit des 31 plugins et compilation.
- Tests synthétiques : 43 200 insertions dans le cache, limites de mémoire estimées, annulation de requêtes, validation des URLs de couvertures.
- Au build Windows, test du vrai portable sur une page locale : menus, paramètres, ouverture et fermeture du mini-lecteur et présence du curseur. Pas de connexion Google dans ce test.
- Audit des dépendances de production à chaque contrôle hebdomadaire existant ou déclenchement manuel. Consulter le rapport et distinguer les vulnérabilités confirmées des erreurs réseau ; l'absence de résultat n'est pas une preuve d'absence de vulnérabilité.

## Mesures locales (sans collecte de données personnelles)
Ouvrir PowerShell dans la racine du dépôt, avec YT Music installé :
```powershell
.\tools\measure-windows-performance.ps1 -Minutes 10 -IntervalSeconds 5
.\tools\measure-windows-performance.ps1 -Minutes 720 -IntervalSeconds 30
```
Le CSV agrège les processus portant le nom de YT Music. Le premier échantillon CPU et les nouveaux PID ne sont pas entièrement mesurés. Le working set peut compter plusieurs fois des pages partagées ; comparer aussi la mémoire privée. Aucune mesure GPU/VRAM ou des images perdues de Firefox n'est faite par ce script.

## Matrice à réaliser sur le PC
1. Fermer YT Music, ouvrir une vidéo YouTube dans Firefox, démarrer Setup et noter le temps avant que l'interface réponde ; vérifier les images perdues dans les statistiques de la vidéo. Répéter cinq fois à chaud et après redémarrage.
2. Refaire avec Portable ; distinguer le temps d'extraction de la charge du lecteur. Comparer CPU, disque et GPU dans le Gestionnaire des tâches.
3. Mesurer 10 minutes d'écoute audio, puis 12 heures avec changements de morceaux, mises en pause, mini-lecteur ouvert/fermé. Comparer la mémoire privée après échauffement et à la fin, pas uniquement le pic du démarrage.
4. Avec le même compte Google et l'historique activé, écouter un morceau différent sur chaque appareil, consulter Historique dans YT Music et dans l'application officielle, actualiser si nécessaire. Vérifier les deux sens et les filtres DNS/VPN éventuels.
5. Tester individuellement les 31 extensions activées/désactivées, notamment celles qui touchent au lecteur ou au réseau. L'audit de présence ne garantit pas leur bon fonctionnement en direct.
6. Installer deux versions Setup successives au même emplacement ; vérifier le maintien des préférences, des raccourcis et la taille des dossiers d'installation/cache. Ne pas supprimer les données utilisateur.
7. Contrôler que la source de mise à jour reste le dépôt YT-Music ; YouTube/Google demeurent nécessaires au streaming et à la synchronisation.

Ne pas désactiver l'antivirus ni l'accélération matérielle par défaut. Les chiffres cibles de CPU, RAM et démarrage ne sont pas des résultats mesurés.

## Historique, clips et barre des tâches
- Paramètres → Qualité des clips vidéo : meilleur flux visuel natif par défaut, plafonds 144p–2160p ou automatique ; le service peut proposer moins, l'audio seul n'est pas modifié.
- Historique : seuls les libellés de jours déterminables deviennent des dates. Les groupes semaine/mois sans date individuelle restent ceux du compte Google.
- Tester le survol et l'accès clavier des commandes en vidéo agrandie, puis vérifier leur retour normal en audio et dans les listes.
- Sur Windows avec masquage automatique activé, maximiser la fenêtre, amener la souris au bord inférieur, tester la restauration, un autre écran et le plein écran explicite. Le correctif ne change pas les réglages système.

## Notifications, en-tête transparent et menus
- Ajouter/retirer un titre : la notification doit disparaître au bout de 3 secondes ; une nouvelle action dispose de son propre délai, « Afficher » et la fermeture restent utilisables.
- Activer Lecteur transparent (avec et sans thème de couleur d'album) : vérifier le raccord titre/navigation/guide, sans trait opaque ni rognage d'Accueil.
- Ouvrir puis fermer Plugins et parcourir ses sous-menus rapidement ; contrôler les coches, les clics et le déplacement vers les sous-menus. Les observateurs de positionnement et infobulles ne sont montés que si nécessaires.
- Vérifier le temps de rendu et les images perdues avec DevTools Performance sur une longue liste. Objectif 60 images/s (16,7 ms par image), à mesurer sur le PC réel, pas une garantie du build.

## Raccord playlists / lecteur
Vérifier le dernier élément visible du guide déroulant, avec et sans lecture, en mode maximisé puis restauré. La zone doit rejoindre le haut réel de la barre de lecture sans masquer la progression, et le mini-guide replié doit conserver sa géométrie native. La miniature de Windows reste limitée aux boutons natifs ; le véritable curseur est dans Fenêtre → Mini-lecteur.

## Commandes de miniature et fluidité
Les trois commandes natives passent par la résolution du lecteur courant (boutons modernes ou API native de secours), sans double saut. La quatrième icône Windows ouvre le mini-lecteur avec un vrai curseur de volume près du pointeur ; Windows ne permet pas d'insérer ce curseur dans sa propre miniature. Les mises à jour de progression IPC sont bornées à 4 Hz, hors seek explicite. Le mini-lecteur ne renvoie plus une couverture base64 inchangée à chaque mouvement du curseur. Tester les deux flèches et la barre dans la vraie session Google, en fenêtre normale puis minimisée, et contrôler le temps de rendu sur le PC réel.
