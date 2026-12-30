# Cache-cache évolutif

Des bipèdes contrôlés par des réseaux de neurones apprennent à tenir debout, à marcher, puis à
jouer à cache-cache. Aucun comportement stratégique n'est scripté.

En ligne : https://hugohismans.github.io/Genetic/

**État : étape 5 en cours, caisses, rampe et verrous, à 1 contre 1 ou 2 contre 2.** Le site simule de vraies parties en direct :
on peut attraper les joueurs, voir leurs regards et leurs cerveaux, et remonter leur histoire. L'onglet
« Marche » garde l'apprentissage des jambes.

Les deux réseaux figés sont dans `web/public/brains/legs.json` : la marche (`terrain`, génération
1750) et le relevé (`relevage`, génération 1000). Les deux espèces du cache-cache les partagent.
Limite mesurée : les rampes jusqu'à 20° passent, pas au-delà.

## Commandes

Node 22.18 ou plus récent.

```sh
npm install
npm run dev        # le plateau dans le navigateur
npm run headless   # la même simulation sans affichage (--seed 7 --reflex wiggle --steps 600)
npm run train      # entraîne la marche, voir plus bas
npm run bench      # vitesse sur cette machine et durées d'entraînement estimées
npm test
npm run check      # types
```

Chaque envoi sur `main` lance les vérifications puis déploie sur GitHub Pages.

## Entraîner

```sh
npm run train -- --name marche                             # démarre, ou reprend où on s'était arrêté
npm run train -- --name marche --generations 2000          # va plus loin
npm run train -- --name essai --from marche --at 200       # repart d'une ancienne génération
npm run train -- --name terrain --program terrain --from marche --generations 2000
npm run train -- --name relevage --program rise            # apprend à se relever
npm run train -- --list                                    # journal des entraînements
```

Trois programmes : `walk` (marche), `terrain` (pentes, caisses, poussées, à partir d'une marche
déjà apprise) et `rise` (se relever). Sur le site, le réseau de relevé prend la main quand la
créature est à terre, puis la rend. Cet aiguillage est la seule règle écrite à la main.

Ctrl+C arrête proprement après la génération en cours. À la fin, les champions sont copiés dans
`web/public/training/` (`legs.json` pour la marche et le terrain, `rise.json` pour le relevé).
Les sauvegardes complètes vont dans `runs/`, ignoré par Git sauf les entraînements retenus : `marche`, `terrain` et
`relevage`.

Les champions d'une même courbe passent tous le même examen, celui du programme, sur des essais
jamais vus à l'entraînement.

### Le cache-cache

```sh
npm run duel                                               # cacheurs et chercheurs, l'un contre l'autre
npm run duel -- --name essai --sketch 500 --generations 600
npm run duel -- --name caisses                             # reprend l'entraînement de l'étape 5
```

Une partie : 12 s où le chercheur compte, aveugle et immobile, puis 36 s de recherche. Le cacheur
marque quand il n'est pas vu, le chercheur quand il le voit : dans son champ de vision, à portée,
sans obstacle entre les deux. L'arène est tirée au sort à chaque partie. Le cacheur gagne s'il est
resté invisible au moins la moitié du temps.

L'arène contient une cabane, des caisses qui peuvent en boucher la porte et une rampe d'où l'on voit
par-dessus les murs. Chacun peut les pousser. Un verrou se ferme en tenant une seconde un outil
immobile, et seule l'équipe qui l'a fermé peut le rouvrir. `--team 2`, par défaut, alterne un contre
un et deux contre deux ; `--team 1` ne joue qu'à un contre un.

La barricade a été découverte par l'évolution. Personne ne la récompense : seul compte le temps passé
hors de vue. Un cerveau neuf s'enferme déjà par hasard dans environ 13 % des parties à un contre un :
c'est à ce chiffre qu'il faut comparer.

Le jeu s'équilibre tout seul : quand un camp gagne trop souvent, l'entraînement élargit ou resserre le
regard du chercheur, puis ouvre plus ou moins souvent une seconde porte sans caisse pour la boucher.
Les valeurs trouvées sont publiées et valent pour toutes les parties du site.

Chaque espèce affronte le champion actuel de l'autre et son panthéon, les anciens champions.
L'entraînement commence au brouillon (`evolution/sketch.ts`) : des pions remplacent les corps, avec
la vitesse, le balancement et les chutes mesurés sur les vraies jambes. C'est environ 60 fois plus
rapide. Il passe ensuite en vraie physique, à la génération `--sketch`. Les notes affichées sur le
site viennent toutes de la vraie physique.

## Organisation

- `sim/` : simulation pure (corps, arène, vision, arbitre, main), sans rendu ni DOM.
- `trainer/` : ligne de commande Node.
- `web/` : rendu Three.js et interface Svelte.
- `evolution/` : réseaux, optimiseurs, cerveaux des jambes et de la stratégie, épreuves et parties.

## Choix physiques

- Pas fixe de 60 Hz, 4 sous-pas et 4 itérations internes. Avec la valeur par défaut (1 itération
  interne), les pieds glissaient d'environ 3 cm/s sous charge.
- Rapier 0.21, variante SIMD : environ 27 % plus rapide que la variante simple dans nos mesures.
- La version de Rapier est figée : les limites d'angle des hanches passent par sa couche interne
  (`sim/biped.ts`), car l'API publique ne les propose pas. Les tests le vérifient.
- Même graine et même machine donnent le même résultat au bit près. Entre machines différentes,
  Rapier ne le garantit pas pour cette variante : les replays stockeront donc des positions.

## Choix d'apprentissage

- 37 capteurs, 32 neurones cachés, 10 muscles : 1 546 poids.
- Le cerveau apprend une moitié du corps ; l'autre utilise les mêmes poids, vus dans un miroir.
- Leçons successives : tenir debout, avancer, suivre une direction, encaisser des poussées.
- L'algorithme génétique plafonnait vers 30 % de réussite sur « suivre une direction » après
  90 générations. Une stratégie d'évolution (OpenAI-ES) atteignait 88 % en 70. Elle est donc
  utilisée par défaut ; `--optimizer ga` permet de comparer.
- Se relever sans bras n'est venu qu'avec des hanches assez souples pour s'accroupir et une aide
  temporaire : la tête est soulevée au début, puis de moins en moins. L'examen se passe sans aide.
- Le cerveau de la stratégie : 23 sens, 8 neurones de mémoire, 24 neurones cachés, 6 décisions par
  seconde. Il ne connaît ni sa position ni le plan de l'arène.
