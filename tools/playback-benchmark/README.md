# Validation de la lecture Windows

Le workflow `verify-transport-windows.yml` compile le candidat de la demande de fusion, contrôle le portable, l’installateur et le manifeste de mise à jour, puis lance le scénario rapide. Dans GitHub Actions, choisir **Run workflow** et **endurance** pour une mesure plus longue.

Le banc utilise un profil isolé, des pistes locales et une page qui simule les commandes YouTube Music. Il teste le moteur Electron, le décodage, les commandes du mini-lecteur et le retour après réduction. L’analyse audio précède la sortie matérielle. Une session Google et une écoute sur le PC restent nécessaires pour vérifier le service réel.

Le défilement doit atteindre 60 images par seconde avec un 95e centile du temps entre images inférieur ou égal à 20 ms, y compris après trois restaurations. Le banc vérifie aussi le retour de la barre des tâches au survol.

Les rapports de `benchmark-results/` sont conservés 14 jours dans GitHub Actions. Comparer les mesures de mémoire privée entre phases stables. La somme des jeux de travail peut compter plusieurs fois les pages partagées. Une mesure sur machine virtuelle ne garantit ni les performances du PC ni l’absence de fuite sur une longue session.
