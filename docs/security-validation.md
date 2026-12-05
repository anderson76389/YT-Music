# Remediation de securite — 5 decembre 2026

Audit initial sur la version 3.12.157 : 10 avis faibles, 40 moderes, 40 eleves et 2 critiques. Ces avis du registre ne prouvent pas qu'une faille est atteignable dans l'application. Le rapport pnpm inclut notamment Electron via les dependances peer, ainsi que des composants utilises pour les tests et la compilation.

Mise a jour ciblee des versions directes (Electron reste dans la branche 42), et des versions transitives dans leur branche majeure actuelle. Deepmerge TS et Happy DOM exigent une version majeure corrigee : tester la compatibilite avant fusion. Le controle des imports a confirme que Happy DOM est charge par le telechargeur : il reste en dependencies, dans la version corrigee. Seul serve (outil d'inspection de Vite) est deplace en devDependencies, apres controle des imports. Aucun plugin, reglage ou service de lecture n'est supprime.

- Les versions sont derivees des seuils indiques dans le rapport d'audit GitHub Actions 47468714945.
- Le verrou doit etre genere par le gestionnaire de paquets a partir du registre, jamais modifie avec des empreintes inventees.
- Le workflow temporaire de regeneration a produit le verrou c40807a90e693d5cba45d2632577fea7d136ec86 et a ete retire. Les validations suivantes n'ont aucun droit de publication.
- Un nouvel audit, TypeScript, les tests, la compilation Electron, et une verification du portable Windows sont necessaires avant publication.
- Ne pas interpreter une erreur reseau ou un audit non lisible comme une absence de vulnerabilite.
- L'audit ne remplace ni une revue des permissions Electron ni les tests avec un vrai compte et le materiel de l'utilisateur.

Les resultats finaux sont a consigner apres execution, pas avant.
