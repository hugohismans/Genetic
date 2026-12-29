# Cache-cache évolutif

Des bipèdes contrôlés par des réseaux de neurones apprennent à tenir debout, à marcher, puis à
jouer à cache-cache. Aucun comportement stratégique n'est scripté.

En ligne : https://hugohismans.github.io/Genetic/

**État : étape 2, la marche.** Le site rejoue en direct le champion de chaque époque. On peut lui
donner un but en touchant le sol, l'attraper, le bousculer et regarder son cerveau fonctionner.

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
npm run train -- --list                                    # journal des entraînements
```

Ctrl+C arrête proprement après la génération en cours. À la fin, les champions sont copiés dans
`web/public/training/marche.json` : c'est ce fichier qu'il faut envoyer sur GitHub. Les
sauvegardes complètes restent dans `runs/`, hors du dépôt.

Tous les champions passent le même examen, sur des essais jamais vus à l'entraînement : suivre
12 s une direction qui change. C'est la courbe affichée sur le site.

## Organisation

- `sim/` : simulation pure (corps, articulations, sol, main), sans rendu ni DOM.
- `trainer/` : ligne de commande Node.
- `web/` : rendu Three.js et interface Svelte.
- `evolution/` : réseaux, optimiseurs, cerveau des jambes et épreuves.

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
