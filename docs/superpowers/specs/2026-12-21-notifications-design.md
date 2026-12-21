# Système de notifications COCO : design

Date : 2026-12-21. Statut : design validé section par section, en attente de relecture.

## Objectif

Fiabiliser la cloche de notifications existante et ajouter le push sur téléphone (PWA), pour quatre familles d'événements :

- like sur mon plat ;
- commentaire sur mon plat ;
- demande d'ami et demande acceptée ;
- un ami publie un plat.

Hors périmètre : notifications de la saison (défi, série, objectif), refonte visuelle de la cloche.

## État des lieux

- `utils/notificationUtils.js` : gestionnaire de toasts locaux, stockés dans localStorage.
- `components/NotificationCenter.js` : cloche, lit la table Supabase `notifications` toutes les 30 s, fusionne avec les notifs locales.
- Seule `pages/api/recipe-likes.js` écrit dans `notifications`. Les commentaires et les amitiés n'y écrivent pas.
- Les amitiés sont écrites directement depuis le navigateur (`pages/amis.js`), sans route API.
- `sql/create_notifications_table.sql` : la policy d'insertion est `WITH CHECK (true)`, donc tout utilisateur connecté peut insérer une notif pour un autre.
- Aucun manifest, service worker ni dépendance de push.

## Décisions

- Création des notifications par triggers SQL (et non par des routes API), parce que les amitiés s'écrivent sans passer par l'API.
- Push en PWA : Android et ordinateur directement, iPhone après « Ajouter à l'écran d'accueil ».
- Clés VAPID gratuites, générées en local, stockées dans les variables d'environnement Netlify.
- Notification « plat d'un ami » désactivée par défaut, pour éviter le bruit.

## 1. Base de données

Script `sql/notifications_triggers.sql`, à lancer une fois dans Supabase.

1. Cinq triggers `SECURITY DEFINER` qui insèrent dans `notifications` :
   - insertion d'un like : `recipe_liked` ;
   - insertion d'un commentaire : `recipe_commented` ;
   - insertion d'une amitié en attente : `friend_request` ;
   - passage d'une amitié à acceptée : `friend_accepted` ;
   - insertion d'une recette : `friend_posted`, une ligne par ami accepté.
2. Aucune notification quand l'acteur est le destinataire.
3. Anti-doublon : index unique sur (destinataire, type, plat, acteur) pour les likes, afin qu'un like retiré puis remis ne recrée pas la notif.
4. Suppression de la policy `Service role inserts notifications` (`WITH CHECK (true)`). Seuls les triggers et le rôle service insèrent.
5. `pages/api/recipe-likes.js` n'écrit plus dans `notifications`.
6. Tâche planifiée Supabase : suppression des notifications lues depuis plus de 30 jours.

À confirmer en lisant les fichiers SQL avant d'écrire le script : noms exacts des tables de likes, de commentaires et d'amitiés, et colonne de statut des amitiés.

## 2. PWA et push

1. `public/manifest.webmanifest` (nom, couleurs de saison, icônes 192 et 512) lié dans `pages/_document.js`. Un logo carré est à fournir, sinon une icône simple est générée.
2. `public/sw.js` : affiche la notification reçue et, au clic, ouvre le bon écran. Aucun cache, donc pas de version périmée de l'app.
3. Table `push_subscriptions` (utilisateur, appareil, clés d'abonnement), protégée par RLS. L'abonnement se fait uniquement après un clic sur « Activer les notifications ».
4. Webhook Supabase sur l'insertion dans `notifications` vers la route `/api/push/send` : vérifie un secret partagé, lit les préférences, envoie via la bibliothèque `web-push` à tous les appareils de la personne, supprime les appareils expirés (erreur 410).
5. Variables d'environnement Netlify : clé publique VAPID, clé privée VAPID, secret du webhook. Génération : `npx web-push generate-vapid-keys`.
6. Sur iPhone non installé, le bouton Activer est remplacé par une invitation à ajouter COCO à l'écran d'accueil.

## 3. Cloche et réglages

1. Abonnement Supabase Realtime sur `notifications` dans `NotificationCenter.js`. Le polling reste en secours.
2. Les toasts locaux ne servent plus qu'aux retours immédiats. Les fonctions de `notificationUtils.js` qui fabriquaient des notifs de like, de commentaire et d'ami côté navigateur sont supprimées, avec leurs appels (`Comments.js`, `QuickCommentModal.js`, `likesUtils.js`, `AddictiveFeed.js`).
3. Filtres Tout, J'aime, Commentaires, Amis lus à partir du champ `type` de la base.
4. Clic : like et commentaire ouvrent le plat (commentaire : ancre `#comments`), demande d'ami ouvre `/amis`, plat d'un ami ouvre ce plat.
5. Bloc « Notifications » dans le profil : activation du push sur l'appareil et un interrupteur par type. Préférences dans une table `notification_prefs`, lues par `/api/push/send`. Défaut : tout activé sauf `friend_posted`.

## 4. Vérification et déploiement

Pas d'outil de test automatique dans le projet ; vérification manuelle par scénarios.

1. Sauvegarde préalable de `notifications` et de ses policies dans `backups/`, plus un script de retour arrière (suppression des triggers, ancienne policy).
2. Script SQL d'abord exécuté dans une transaction terminée par `ROLLBACK`, avec six cas : like, commentaire, demande d'ami, acceptation, plat d'ami, aucune notif sur son propre plat.
3. Sécurité : un compte normal ne peut ni insérer une notif pour un autre, ni lire celles d'un autre.
4. Push testé sur Android, puis sur iPhone installé : activation, réception d'un like depuis un second compte, clic vers le bon plat, appareil désabonné supprimé de `push_subscriptions`.
5. Cloche vérifiée dans le navigateur : badge en temps réel, filtres, clic, interrupteurs.
6. Ordre de déploiement : sauvegarde, script SQL, clés VAPID dans Netlify, code, webhook Supabase en dernier.
7. Livraison : branche `feat/notifications`, pull request, vérification de l'aperçu Netlify avant fusion.
