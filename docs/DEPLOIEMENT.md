# Déployer CASINO sur glsc.fr

Guide pas à pas, depuis Windows (Git Bash) jusqu'à https://casino.glsc.fr en ligne. Compter 15 minutes la première
fois, dont 5 à 10 minutes de construction des images.

Pour une mise à jour, une seule commande suffit : voir [Mettre à jour](#mettre-à-jour).

## 0. Avant tout : le DNS

Chez le registraire de `glsc.fr`, crée un enregistrement **A** :

| Nom      | Type | Valeur                   | TTL           |
| -------- | ---- | ------------------------ | ------------- |
| `casino` | A    | la même IP que `glsc.fr` | 3600 (défaut) |

Si `glsc.fr` a aussi un enregistrement **AAAA** (IPv6), crée de même `casino` en AAAA vers la même adresse.

Vérifie depuis Git Bash. Les deux commandes doivent donner **la même adresse** :

```bash
nslookup glsc.fr
nslookup casino.glsc.fr
```

Tant que `casino.glsc.fr` ne répond pas, **ne lance pas le déploiement**. Let's Encrypt refuserait le certificat.
Le script annulerait proprement ses changements, mais il faudrait recommencer. La propagation prend en général
quelques minutes, parfois jusqu'à une heure.

## 1. Se connecter au serveur

Ouvre **Git Bash** :

```bash
ssh root@glsc.fr
```

Tout ce qui suit se tape **sur le serveur**, à l'invite `root@…#`.

Premier état des lieux, pour rien casser :

```bash
docker ps --format '{{.Names}}'          # les autres jeux tournent
docker network ls | grep glsc-games      # le réseau des jeux de glsc.fr existe : glsc-games_default
ss -ltnp '( sport = :80 or sport = :443 )' | head -3   # nginx occupe 80/443
df -h / | tail -1                        # au moins 5 Go libres pour les images
```

Si `glsc-games_default` n'apparaît pas, le casino marchera quand même. Il n'aura simplement pas les profils communs
ni les classements de games.glsc.fr. Préviens-moi dans ce cas.

## 2. Déployer

Une seule commande. Remplace l'e-mail par le tien : Let's Encrypt s'en sert seulement pour prévenir avant
l'expiration du certificat.

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh \
  | DOMAIN=casino.glsc.fr ACME_EMAIL=ton.email@exemple.fr bash
```

Ce que fait le script, dans l'ordre :

1. Il vérifie Docker, git, curl et openssl, et installe ce qui manque.
2. Il voit que **nginx** occupe 80/443 et passe en mode « nginx de l'hôte ». **Il ne coupe aucun autre site.**
3. Il choisit deux ports locaux libres pour le site et l'API, 3200 et 3201 si possible. Ils ne sont ouverts que sur
   `127.0.0.1`, et un port déjà pris par un autre jeu est sauté.
4. Il détecte les jeux de glsc.fr :
   - il crée `/var/lib/glsc-games/casino`, possédé par l'utilisateur 1000 (`node` dans le conteneur), droits 0750 ;
   - le serveur rejoint le réseau `glsc-games_default` pour appeler `http://profiles:3301/identify`.
5. Il clone le dépôt dans `/opt/casino` et génère `/opt/casino/.env`, avec des secrets aléatoires et les droits 600.
6. Il construit les images, démarre Postgres, Redis, le serveur et le site, puis attend la santé du serveur
   (2 minutes au plus).
7. Il ajoute **un seul fichier** nginx pour `casino.glsc.fr` et obtient le certificat avec certbot, renouvelé
   automatiquement. Il teste `nginx -t` avant de recharger et **annule tout en cas d'erreur**.
8. Il installe la sauvegarde de la base, chaque nuit à 3 h 37.

À la fin, la ligne attendue est :

```
[casino] Terminé → https://casino.glsc.fr
```

## 3. Vérifier

Toujours sur le serveur :

```bash
cd /opt/casino
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- status   # 4 conteneurs « Up », serveur « healthy »
curl -s https://casino.glsc.fr/api/health; echo                     # {"status":"ok",…}
curl -s -o /dev/null -w '%{http_code}\n' https://casino.glsc.fr/metrics   # 404 : métriques bien cachées
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- audit    # « Grand livre cohérent »
ls -ld /var/lib/glsc-games/casino                                     # drwxr-x--- 1000 1000
```

Puis, dans ton navigateur, sur ordinateur **et** sur téléphone :

1. Ouvre https://casino.glsc.fr : le cadenas s'affiche et l'accueil dit bien « jetons 100 % virtuels ».
2. **Connecté à ton profil glsc.fr** (sur games.glsc.fr), recharge le casino : il te reconnaît et demande de
   confirmer ta majorité une fois.
3. Joue une partie de dés, puis regarde **Mon portefeuille** : la mise et le gain y sont.
4. Ouvre **Classements** : tu y apparais.
5. Après 10 minutes sans jouer, la séance se clôt. Une ligne apparaît alors dans
   `/var/lib/glsc-games/casino/results.jsonl` :

   ```bash
   tail -1 /var/lib/glsc-games/casino/results.jsonl
   ```

**Si quelque chose cloche**, regarde les journaux :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- logs     # Ctrl+C pour sortir
```

## 4. Après la mise en ligne

1. **Portfolio** : fusionner la PR `feature/casino` du dépôt portfolio. Elle ajoute :
   - la carte du casino ;
   - la sonde d'état sur `https://casino.glsc.fr/api/health` ;
   - le casino dans le collecteur de classements.

   **Pas avant** que le casino réponde, sinon la sonde passe au rouge.

2. **Copie des sauvegardes hors du serveur** (recommandé). Il faut une machine joignable en SSH avec une clé sans
   mot de passe :

   ```bash
   curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh \
     | bash -s -- env BACKUP_REMOTE=utilisateur@machine:/chemin/casino
   ```

3. Le lendemain, vérifie que la sauvegarde de la nuit existe :

   ```bash
   curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- backups
   ```

## Mettre à jour

Relance **exactement** la commande de déploiement. Elle est idempotente :

- elle récupère `main` et reconstruit les images ;
- elle applique les migrations sous verrou ;
- elle garde les secrets, les ports et le mode nginx.

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | DOMAIN=casino.glsc.fr bash
```

Pendant le redémarrage du serveur, quelques secondes, rien n'est perdu :

- une manche ouverte est terminée ou remboursée au démarrage ;
- une manche de crash ou de mines reste reprenable ;
- un Sit & Go interrompu est remboursé.

## Revenir en arrière

Pour redéployer une version précise, prends le nom d'un commit de `main` (ou d'une branche) :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | BRANCH=<branche> DOMAIN=casino.glsc.fr bash
```

Les migrations ne reviennent jamais en arrière : elles ajoutent seulement. Une version antérieure tourne donc sur
une base plus récente.

Si la base elle-même est en cause, restaure une sauvegarde. Le script sauvegarde d'abord l'état actuel :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- backups
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh \
  | bash -s -- restore /var/backups/casino/casino-AAAAMMJJ-HHMMSS.dump
```

## Offrir des jetons (cadeau de la maison)

Pour ajouter des jetons à un profil glsc.fr, indique son nom affiché exact, majuscules comprises :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- grant "Gabin" 10000
```

- Les jetons viennent du compte bonus, avec une vraie écriture au grand livre : l'audit reste cohérent.
- Le joueur voit « Cadeau de la maison » dans son historique.
- Le profil doit avoir ouvert le casino au moins une fois. Le maximum est de 10 000 000 jetons par commande.
- Comme tout solde, ces jetons comptent au classement Fortune et repartent à 5 000 au changement de saison.

## Tout arrêter

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh | bash -s -- down
```

Ces éléments restent en place :

- les données, dans les volumes Docker ;
- `/opt/casino/.env`.

Le fichier nginx du casino reste aussi. Pour le retirer :

```bash
rm /etc/nginx/sites-enabled/casino-casino.glsc.fr.conf /etc/nginx/sites-available/casino-casino.glsc.fr.conf
nginx -t && systemctl reload nginx
```
