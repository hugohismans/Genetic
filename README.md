# Cache-cache évolutif

Des bipèdes contrôlés par des réseaux de neurones apprennent à tenir debout, à marcher, puis à
jouer à cache-cache. Aucun comportement stratégique n'est scripté.

En ligne : https://hugohismans.github.io/Genetic/

**État : étape 1, simulation de base.** Un corps physique, sans cerveau. On peut l'attraper, le
déplacer et le bousculer, à la souris ou au doigt.

## Commandes

Node 22.18 ou plus récent.

```sh
npm install
npm run dev        # le plateau dans le navigateur
npm run headless   # la même simulation sans affichage (--seed 7 --reflex wiggle --steps 600)
npm run bench      # vitesse sur cette machine et durées d'entraînement estimées
npm test
npm run check      # types
```

Chaque envoi sur `main` lance les vérifications puis déploie sur GitHub Pages.

## Organisation

- `sim/` : simulation pure (corps, articulations, sol, main), sans rendu ni DOM.
- `trainer/` : ligne de commande Node.
- `web/` : rendu Three.js et interface Svelte.
- `evolution/` : à partir de l'étape 2.

## Choix physiques

- Pas fixe de 60 Hz, 4 sous-pas et 4 itérations internes. Avec la valeur par défaut (1 itération
  interne), les pieds glissaient d'environ 3 cm/s sous charge.
- Rapier 0.21, variante SIMD : environ 27 % plus rapide que la variante simple dans nos mesures.
- La version de Rapier est figée : les limites d'angle des hanches passent par sa couche interne
  (`sim/biped.ts`), car l'API publique ne les propose pas. Les tests le vérifient.
- Même graine et même machine donnent le même résultat au bit près. Entre machines différentes,
  Rapier ne le garantit pas pour cette variante : les replays stockeront donc des positions.
