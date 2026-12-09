# hosts-deck — spec UX

Gestionnaire du fichier hosts système, pensé pour un dev web qui bascule des projets
(domaines `*.local` vers 127.0.0.1, serveurs dev/preprod) **groupe par groupe**.
Stack : Tauri 2 + HTML/CSS/TS vanilla. Écriture élevée (pkexec / UAC / osascript).

## 1. Principes

1. **Le groupe est l'unité de travail.** On bascule un projet, pas une ligne. La sidebar
   d'interrupteurs est l'écran principal ; la liste d'entrées est le détail.
2. **Brouillon + un seul Appliquer.** Tout geste modifie un brouillon en mémoire ; un seul
   `Ctrl+S` écrit le fichier (un mot de passe par lot, jamais par clic).
3. **Le fichier est la seule source de vérité.** Aucun fichier de métadonnées : groupes =
   marqueurs `# GROUPE <nom>` / `# FIN GROUPE <nom>`, désactivé = `#` en tête. Tout le reste
   (commentaires, lignes vides, tabulations) est préservé à l'octet.
4. **Signaler, ne jamais bloquer.** IP fausse, doublon, conflit : badge + explication, la
   saisie est toujours acceptée et Appliquer reste possible.
5. **Tout s'annule.** Undo illimité sur le brouillon, y compris après Appliquer.

### Modèle d'application (tranché)

- **Brouillon explicite** : pas d'auto-apply. Basculer 3 groupes = 1 mot de passe, pas 3.
- **Linux** : l'app installe une action polkit dédiée au helper d'écriture en
  `auth_admin_keep` → le mot de passe n'est redemandé qu'après ~5 min d'inactivité.
  macOS/Windows : une demande par Appliquer.
- Annuler la demande de mot de passe ne perd rien : le brouillon reste, la barre d'état le dit.
- Chaque écriture : atomique, sauvegarde horodatée préalable (20 conservées), vidage du
  cache DNS système, refus d'écrire un contenu vide.

## 2. Fenêtre principale

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [🔍 Rechercher partout…            Ctrl+F]                      [</> Brut]    │
├──────────────────────────┬────────────────────────────────────────────────────┤
│ GROUPES          [+]     │ local                         34 entrées · 34 actives│
│ ● local        ⬤━━ 34/34 │ ┌────────────────────────────────────────────────┐ │
│   PhpMyAdmin   ⬤━━ 24/24 │ │ + 127.0.0.1 foo.local bar.local   (Entrée)     │ │
│   Ededoc       ━━◯  0/16 │ └────────────────────────────────────────────────┘ │
│   Perso        ⬤━━ 41/41 │  [⬤] 127.0.0.1      traefik.local                  │
│   oyat         ⬤━━  1/1  │  [⬤] 127.0.0.1      mqtt.local                     │
│   nvl          ━━◯  0/15 │  [⬤] 127.0.0.1      symfony-6.local     ⚠ doublon │
│ ▲ ededoc       ━◐━  1/18 │  [◯] 10.16.100.85   mvueapp-ftp.local   ● modifié  │
│   mvue         ⬤━━  4/4  │  [⬤] 127.0.0.1      portail-nvl.local   ▲ conflit  │
│ ───────────────────────  │  …                                                 │
│   Hors groupe      12    │                                                    │
│   Système 🔒        7    │                                                    │
├──────────────────────────┴────────────────────────────────────────────────────┤
│ ● 3 modifications non appliquées   [Voir le diff]  [Annuler tout]  [Appliquer ⌃S]│
└───────────────────────────────────────────────────────────────────────────────┘
```

- **Sidebar (260 px)** : groupes dans l'ordre du fichier. Interrupteur tri-état
  (on / off / mixte ◐), compteur `actives/total`, pastille ▲ si le groupe contient un
  conflit, point ● si modifié dans le brouillon. Deux pseudo-groupes en bas :
  **Hors groupe** (entrées hors marqueurs, sans interrupteur de bloc) et **Système**
  (`localhost`, `127.0.1.1`, `ip6-*` : lecture seule, éditable uniquement en vue brute).
- **Liste** : une ligne du fichier = une rangée. Case-interrupteur, IP (colonne mono
  alignée), hostnames en puces, badges d'état à droite. Champ d'ajout rapide épinglé en haut.
- **Barre d'état** : invisible quand le brouillon est propre ; apparaît (slide 150 ms)
  dès la première modif. C'est le seul endroit où vit « Appliquer ».

## 3. Flux clés

**Activer/désactiver un groupe** — clic sur l'interrupteur (ou `Espace` sur le groupe
focalisé). État mixte → tout activer. Si l'activation rend actif un host déjà actif
ailleurs avec une autre IP, les entrées concurrentes **sont désactivées automatiquement**
et un toast le dit : « 2 entrées désactivées dans *local* — Annuler ». C'est le cas
d'usage central (basculer local ↔ preprod) en un clic.

**Ajouter une entrée** — `Ctrl+N` focalise le champ d'ajout du groupe courant.
1. Taper ou coller `ip host1 host2` ; plusieurs lignes acceptées (collage d'un bout de hosts).
2. Aperçu en direct sous le champ : une puce par ligne parsée, avec ses badges.
3. `Entrée` ajoute tout au groupe courant, actif.
Règles : sans IP → `127.0.0.1` (affiché en placeholder) ; ligne préfixée `#` → ajoutée
désactivée ; commentaires et lignes vides du collage ignorés.

**Éditer en ligne** — double-clic ou `Entrée` sur une rangée : IP et hostnames deviennent
un seul champ texte `ip host1 host2`. `Entrée` valide, `Échap` annule, `Tab` passe à la
rangée suivante en édition. Champ vidé + `Entrée` = suppression (annulable).

**Déplacer entre groupes** — glisser la/les rangée(s) sélectionnée(s) sur un groupe de la
sidebar, ou `Ctrl+M` → palette filtrable des groupes → `Entrée`. Les lignes sont
physiquement déplacées dans le bloc cible (en fin de bloc). Réordonner dans un groupe :
glisser, ou `Alt+↑/↓`.

**Créer un groupe** — `[+]` ou `Ctrl+Shift+N` : champ nom inline dans la sidebar, `Entrée`.
Le bloc est créé en fin de fichier, vide, actif. Si des rangées étaient sélectionnées, elles
y sont déplacées. Nom unique **insensible à la casse** (refus inline : « *ededoc* existe
déjà ») ; les doublons de casse déjà présents (`Ededoc` / `ededoc`) sont signalés ▲
avec action « Fusionner dans… ».
**Renommer** — `F2` ou double-clic sur le nom : réécrit les deux marqueurs.
**Supprimer** — `Suppr` sur le groupe : boîte à 2 boutons, « Supprimer le groupe et ses
N entrées » / « Garder les entrées (hors groupe) ». Pas de 3e choix.

**Rechercher** — `Ctrl+F` ou `/`. Filtre instantané sur IP, hostname et nom de groupe,
**tous groupes confondus** : la liste passe en vue « résultats » groupée par groupe avec
en-têtes ; la sidebar grise les groupes sans résultat. `Échap` vide et revient au groupe
courant. Toutes les actions (toggle, édition, déplacement) marchent dans les résultats.

**Appliquer** — `Ctrl+S` ou bouton. Sans diff préalable obligatoire. Pendant l'écriture :
bouton en spinner, UI non bloquée. Succès : barre d'état disparaît + toast « Appliqué ·
cache DNS vidé (le navigateur peut garder son propre cache) » 4 s. Échec / refus du mot
de passe : la barre passe en rouge avec la raison et « Réessayer ».
**Voir le diff** (optionnel) : panneau latéral, lignes `+`/`−` colorées, déplacements
signalés comme tels.

**Annuler** — `Ctrl+Z` / `Ctrl+Shift+Z`, illimité, survit à Appliquer (annuler puis
réappliquer = revenir en arrière). « Annuler tout » = retour à l'état disque.
**Changement externe** : surveillance du fichier. Brouillon propre → rechargement
silencieux + toast. Brouillon sale → bandeau « Le fichier a été modifié hors de
l'app » : [Recharger (perd le brouillon)] [Garder mon brouillon].

**Vue fichier brut** — `Ctrl+E` ou bouton `</>` : le fichier complet tel qu'il sera écrit
(brouillon compris), dans un éditeur texte mono avec numéros de ligne et coloration
(marqueurs, commentaires, IP invalides soulignées). **Éditable** : en revenant à la vue
visuelle, le texte est re-parsé dans le brouillon (une étape d'undo). Un marqueur ouvert
sans fermeture reste un commentaire ordinaire, signalé en marge.

## 4. Raccourcis (`Ctrl` = `Cmd` sur macOS)

| Touche | Action |
|---|---|
| `Ctrl+S` | Appliquer |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Annuler / rétablir |
| `Ctrl+F`, `/` | Recherche globale |
| `Ctrl+N` | Ajout rapide dans le groupe courant |
| `Ctrl+Shift+N` | Nouveau groupe |
| `Ctrl+1…9` | Aller au groupe n |
| `Alt+1…9` | Basculer le groupe n |
| `↑ ↓` / `Shift+↑ ↓` | Naviguer / étendre la sélection |
| `Ctrl+A` | Tout sélectionner (groupe ou résultats) |
| `Espace` | Basculer entrée(s) ou groupe focalisé |
| `Entrée` | Éditer la rangée |
| `F2` | Renommer le groupe |
| `Suppr` | Supprimer la sélection (annulable) |
| `Ctrl+M` | Déplacer vers un groupe |
| `Alt+↑ ↓` | Réordonner |
| `Ctrl+D` | Dupliquer la rangée (pour varier l'IP) |
| `Tab` / `Shift+Tab` | Sidebar ↔ ajout rapide ↔ liste |
| `Ctrl+E` | Vue brute ↔ vue visuelle |
| `Ctrl+Shift+D` | Voir le diff |
| `Échap` | Annuler l'édition / vider la recherche / fermer |
| `?` | Aide-mémoire des raccourcis |

## 5. Design visuel

| Token | Clair | Sombre | Usage |
|---|---|---|---|
| `--bg` | `#FFFFFF` | `#0F1216` | fond liste |
| `--surface` | `#F6F7F9` | `#171B21` | sidebar, barres |
| `--border` | `#D0D7DE` | `#2D333B` | séparateurs |
| `--text` | `#1F2328` | `#E6EDF3` | texte |
| `--muted` | `#59636E` | `#9198A1` | inactif, compteurs |
| `--accent` | `#0969DA` | `#4493F8` | focus, sélection, Appliquer |
| `--on` | `#1A7F37` | `#3FB950` | interrupteur actif |
| `--conflict` | `#CF222E` | `#F85149` | conflit, erreur |
| `--warn` | `#9A6700` | `#D29922` | doublon, IP/host invalide |
| `--modified` | `#8250DF` | `#AB7DF8` | modifié non appliqué |
| `--selected-bg` | `#DDF4FF` | `#1C2D41` | rangée sélectionnée |

Toutes les paires texte/fond ci-dessus ≥ 4.5:1 (AA) ; vérifier au build avec un test de
contraste sur les tokens. Thème suit le système (`prefers-color-scheme`).

- **Typo** : UI `system-ui` 14 px / 20 px ; IP et hosts `ui-monospace, "JetBrains Mono",
  Menlo, Consolas` 13 px ; titres de groupe 13 px 600 ; compteurs 12 px `--muted`.
- **Espacements** : échelle 4 px (4/8/12/16/24). Rangée 32 px, sidebar 260 px, rayon 6 px,
  focus = anneau 2 px `--accent` toujours visible au clavier.
- **États** (jamais la couleur seule : toujours icône + mot) :
  - *Actif* : interrupteur `--on`, texte `--text`.
  - *Inactif* : interrupteur gris, texte `--muted`, pas de barré (illisible).
  - *Modifié* : liseré gauche 3 px `--modified` + point ● sur le groupe.
  - *Doublon* : badge `⚠ doublon` `--warn`.
  - *Conflit* : badge `▲ conflit` `--conflict` + pastille sur le groupe concerné.
  - *Invalide* : texte souligné ondulé `--warn` + badge `⚠ IP invalide` / `⚠ host invalide`.
- Animations ≤ 150 ms, désactivées si `prefers-reduced-motion`.

## 6. Validation & erreurs

Validation à la frappe (debounce 150 ms), jamais bloquante ; survol/focus du badge =
infobulle avec la cause et l'action proposée.

| Cas | Détection | Signalement | Action proposée |
|---|---|---|---|
| IP invalide | IPv4/IPv6 stricte | `⚠ IP invalide` | aucune auto-correction |
| Host invalide | RFC 1123 (labels ≤ 63, total ≤ 253, pas d'espace/`_` en tête) | `⚠ host invalide` | — |
| Doublon | même IP + même host sur 2 lignes (actives ou non) | `⚠ doublon` sur la 2ᵉ occurrence | « Supprimer ce doublon » |
| Conflit | même host **actif** sur ≥ 2 lignes avec IP différentes | `▲ conflit` sur chaque ligne + pastille groupe | « Garder celle-ci » (désactive les autres) |
| Host déjà ailleurs (inactif) | même host dans un autre groupe | mention discrète « aussi dans *ededoc* » | — |

- Le compteur de la barre d'état cumule : « 3 modifications · 1 conflit ». Appliquer avec
  des conflits reste permis (le système prend la première ligne ; l'infobulle le dit).
- Données réelles déjà concernées : `preprod-on-demand.ededoc.fr` (2 IP dans *ededoc*),
  `symfony-6.local`, `poupelin.local`, `portail-nvl.local`… → doivent remonter dès
  l'ouverture, sans rien modifier.
- Erreurs d'écriture : message en clair (« Mot de passe refusé », « Fichier verrouillé par
  un antivirus »), jamais de code brut seul ; détail technique repliable.

## 7. Hors périmètre

- Pas de sync cloud, pas de profils distants, pas de comptes.
- Pas de tags ni de fichier de métadonnées (l'ancienne app les avait : source de
  désynchronisation, peu utilisés).
- Pas de fusion/scission de lignes multi-hosts (l'édition en ligne suffit).
- Pas de groupes imbriqués, pas de couleurs/icônes de groupe personnalisées.
- Pas de planification ni de bascule automatique (réseau, heure).
- Pas d'import d'URL/blocklists publiques (pas un bloqueur de pub).
- Pas d'édition d'autres fichiers que le hosts système.
- Pas de multi-fenêtre ni d'onglets ; pas de tray en v1.
- Pas de vidage des caches DNS navigateur (impossible proprement : on l'indique).
