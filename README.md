# CHICANO-MD

Bot WhatsApp de base avec une page web de pairing Baileys.

## Déploiement sur Render

1. Téléverse ce dépôt sur GitHub (visibilité **Private** recommandée).
2. Sur Render, choisis **New → Web Service** puis connecte le dépôt.
3. Build command : `npm install`
4. Start command : `npm start`
5. Ajoute les variables d'environnement :
   - `BOT_NAME` = `CHICANO-MD`
   - `PREFIX` = `.`
   - `PAIRING_SECRET` = une longue valeur aléatoire (facultatif mais recommandé).
6. Déploie et ouvre l'URL Render. Entre ton numéro au format international, chiffres seulement.

## Important concernant le code 60 secondes

La page masque le code après 60 secondes. Cette durée contrôle l'affichage sur le site; elle ne modifie pas le délai d'expiration décidé par WhatsApp.

## Stockage de session

Baileys enregistre les identifiants dans `sessions/auth`. Le disque du service Render gratuit est éphémère : les fichiers peuvent disparaître lors d'un redémarrage ou d'un redéploiement. Pour une session persistante, configure un disque persistant Render si ton offre le permet, ou prévois un stockage persistant sécurisé. Ne publie jamais `sessions/` ni les identifiants WhatsApp.

## Commandes incluses

- `.menu`
- `.ping`
- `.alive`

Ce projet est un point de départ fonctionnel, pas une garantie de disponibilité permanente. Baileys est une bibliothèque non officielle et peut être affectée par les changements de WhatsApp. Utilise seulement ton propre compte et respecte les conditions de WhatsApp.
