# Shorts Hub

Une plateforme de vidéos courtes au format vertical, avec inscription soumise à validation et panneau d’administration.

## Lancer l’application

Prérequis : Node.js 20 ou plus récent.

```bash
npm install
npm start
```

Ouvre ensuite [http://localhost:3000](http://localhost:3000).

## Comptes et validation

Le compte administrateur initial est `admin` / `admin123`. Modifie ces identifiants avant de déployer en définissant `ADMIN_USERNAME` et `ADMIN_PASSWORD` dans l’environnement. Ces variables sont utilisées uniquement lors de la création du premier compte administrateur ; modifier les variables ne réinitialise pas un compte existant.

Les nouveaux membres choisissent un pseudo et un mot de passe d’au moins 8 caractères. Leur compte reste en attente jusqu’à ce qu’un administrateur le valide. Seuls les comptes validés peuvent consulter le feed.

## Administration des vidéos

Connecte-toi avec le compte administrateur pour valider ou supprimer les membres et ajouter ou retirer des vidéos. Les liens YouTube Shorts, watch, embed, live et youtu.be sont acceptés. Chaque vidéo comporte un nom de chaîne et un titre.

## Configuration

- `PORT` : port HTTP (3000 par défaut).
- `DATA_DIRECTORY` : emplacement des données SQLite (par défaut `./data`).
- `ADMIN_USERNAME` et `ADMIN_PASSWORD` : identifiants du compte administrateur initial.
- `NODE_ENV=production` : active l’attribut `Secure` des cookies de session ; utilise HTTPS en production.

La base SQLite est créée automatiquement dans `data/` et n’est pas incluse dans Git.
Les mots de passe sont dérivés avec scrypt et les sessions utilisent des cookies HTTP-only SameSite.

## Tests

```bash
npm test
```
