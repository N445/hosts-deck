# Hosts Deck

Gestionnaire du fichier hosts (Linux, Windows, macOS) : groupes activables d'un clic,
brouillon puis un seul « Appliquer » (un mot de passe par lot), annulation illimitée.

Le fichier hosts reste la seule source de vérité : groupes = `# GROUPE nom` / `# FIN GROUPE nom`,
entrée désactivée = `#` en tête. Spec UX : [DESIGN.md](DESIGN.md).

```sh
npm install
npm run dev       # app de développement
npm run build     # paquets .deb / AppImage (Linux), NSIS (Windows), .dmg (macOS)
npm test          # tests du modèle
npm run preview   # UI dans un navigateur sur http://127.0.0.1:8765/src/ avec un faux backend
```

`HOSTS_DECK_TARGET=/chemin/fichier npm run dev` travaille sur un autre fichier que le hosts système.
Sauvegardes avant chaque écriture : `~/.local/share/hosts-deck/backups` (30 conservées), restaurables depuis le bouton « Sauvegardes ».

Mot de passe : le paquet `.deb` installe l'action polkit `fr.robin.hostsdeck.apply` (`src-tauri/packaging/`), qui garde
l'autorisation 5 minutes. L'AppImage, dont le chemin varie, redemande le mot de passe à chaque Appliquer.
