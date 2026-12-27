# Es-makker whist

Danska es-makker whist i 3D för fyra. Spela mot bottar eller med polarna via en inbjudningslänk. Man kan hoppa in i ett parti som redan är igång och tar då över en bot.

## Köra på Render
Web Service, Language Node, Build Command `npm install`, Start Command `npm start`. Inga miljövariabler behövs.

## Köra på egen dator
`npm install` och `npm start`, öppna sedan http://localhost:3000

## Ändra i spelet
Klientkoden ligger i `src/`, reglerna i `server/rules.js`. Efter en ändring: `npm install --include=dev` och `npm run bundle`. Tester: `npm test`.

## Tack till
- Figurer och rörelser: Microsoft Rocketbox (MIT), se `LICENS-Rocketbox.txt`
- Kortmotiv: Byron Knoll, Vector Playing Cards (public domain)
- 3D-motor: three.js (MIT)
- Möbler, växter och ytmaterial: Poly Haven (CC0)
- Typsnitt: Bricolage Grotesque (SIL Open Font License)
