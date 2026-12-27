# El-Imtiyaz sur Windows · Essai hors ligne

[Archive Windows 1.4.0-rc.7](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/52052154986/artifacts/17953416305) · Révision `cbdddb382e6db5d6e5f90dba4960c20184a319fa`

**Version d’évaluation x64. Utiliser des données d’essai.** L’application contient son moteur local. Aucun serveur local, compte Supabase, Node.js ou outil de développement n’est nécessaire pour ouvrir une copie déjà préparée. Le portail des parents reste en ligne. Cette version d’essai pointe par défaut vers l’ordinateur local et ne comporte aucun accès à un projet hébergé de l’école.

## Installer et vérifier une mise à jour

1. Récupérez l’archive Windows de la [vérification correspondante](https://github.com/Vtheonly/AgentGithubUplaod/actions/workflows/packaged-desktop-smoke.yml) avec un compte GitHub autorisé. Les archives expirent après 14 jours. Décompressez le dossier. Vérifiez que `COMMIT.txt` correspond à la révision attendue.
2. Dans PowerShell, ouvrez ce dossier et exécutez les deux commandes suivantes. Comparez les deux empreintes aux lignes du fichier. En cas d’écart, arrêtez l’installation. Une empreinte identique vérifie le contenu reçu. La version d’essai ne fournit pas de signature d’éditeur de production.

```powershell
Get-FileHash -Algorithm SHA256 -Path .\*.exe | Format-List Path,Hash
Get-Content .\SHA256SUMS.txt
```

3. Pour une installation suivie, choisissez le fichier qui se termine par `setup.exe`. Le fichier `portable.exe` démarre sans installation. **La base et la clé privée demeurent dans le profil Windows.** Copier le programme sur une clé USB ne transfère aucune donnée.
4. Avant une mise à jour, terminez les saisies, contrôlez les compteurs et faites vérifier une copie récente sur un autre poste autorisé. Fermez l’application, installez par-dessus la version existante sous le même compte Windows, puis rouvrez le même nom local. Comparez le code public, les compteurs, un solde confirmé et le journal. Conservez le profil et les copies précédentes jusqu’à la fin des contrôles. En cas d’échec, laissez l’ancien profil intact.

## Installer une première copie sans Internet

1. Sur le poste destinataire B, ouvrez **Base hors ligne** depuis la page de connexion. Relevez le **Code public de ce poste**. Sur le poste A, ouvrez la base à transmettre et relevez son code public.
2. Comparez les codes complets directement avec les personnes autorisées, par exemple en personne. Un code joint au fichier par le même expéditeur ne suffit pas à vérifier son identité. B aura accès à toute la copie.
3. Sur A, contrôlez la date de la copie et le nombre de familles. Saisissez le code de B dans **Code public de l’autre poste**, puis choisissez **Exporter pour ce poste**. Vérifiez que le fichier `.eibase` est effectivement enregistré avant de le transmettre à B. Conservez la base de A.
4. Sur B, dans **Base hors ligne**, choisissez un nouveau nom local et un mot de passe long et unique de 14 caractères au minimum. Entrez le code public de A. Sélectionnez le fichier reçu, puis **Installer la copie**. Attendez **Enregistrement local confirmé**.
5. Comparez la date, les effectifs, les opérations et un solde avec A. Verrouillez, quittez et relancez l’application sans réseau. Saisissez le même nom et mot de passe, puis **Ouvrir la base**. Un fichier destiné à B ne s’ouvre pas sur C. Demandez un export pour chaque poste.

L’application ne peut pas retrouver le mot de passe oublié ou la clé privée d’un profil effacé. Ne comptez pas sur un fichier destiné à un poste perdu. Gardez une deuxième copie ouverte et vérifiée sur un autre poste autorisé, puis verrouillez les deux postes. Le verrouillage automatique intervient après cinq minutes d’inactivité. Enregistrez les saisies avant de quitter le poste.

## Quand aucun poste ne possède encore la base

- **Copie depuis un serveur d’essai compatible.** Avec un compte super administrateur, ouvrez **Paramètres → Synchronisation → Base hors ligne**. Choisissez un nom inédit et un mot de passe local, puis **Créer une copie depuis le serveur**. La capture exige les migrations jusqu’à 0037 et un import terminé. Pour le premier poste de travail, utilisez ensuite la même procédure d’ouverture locale.
- **Création locale depuis les fichiers Excel d’origine.** Un responsable technique prépare la copie pour le code public du premier poste. Depuis `elimtiyaz-desktop`, après installation des dépendances verrouillées sur la machine de préparation, utilisez un répertoire privé neuf hors du dépôt. Le code public doit être dans un fichier texte UTF-8. Les fichiers de préparation restent privés.

```powershell
node --import=tsx scripts/build-excel-database.mjs "$HOME\Essai-Ecole-01" --recipient "$HOME\code-destinataire.txt"
```

Envoyez uniquement `ecole.eibase` au destinataire. Vérifiez le code public dans `expediteur.txt` par un canal indépendant. Gardez les classeurs, `database.tar.gz`, `manifest.json` et `chevauchements.csv` sous contrôle. Le second jeu de données sert à la comparaison. Ne cumulez pas les deux années. La copie Excel ne crée aucune classe sans liste officielle. Les préinscriptions demandent des classes et une année présentes dans la copie.

## Travailler et rapprocher les postes

- Recherchez la famille par nom, téléphone ou élève. Le solde à la date de la copie reste la référence. Le solde provisoire inclut les versements locaux compatibles avec l’échéancier. Les justificatifs téléchargés en texte sont confidentiels et **ne valent pas reçus officiels**. Aucun numéro officiel n’est émis hors ligne.
- Dans **Préinscription locale**, indiquez le parent, son téléphone, chaque élève, sa date de naissance, son année et sa classe. Le bouton **Conserver la préinscription sans facturation** sauvegarde un brouillon. Un même téléphone peut correspondre à plusieurs dossiers. Vérifiez les personnes avant de les rapprocher.
- Pour renvoyer les changements de B vers A, exportez depuis B pour le code de A. Sur A, ouvrez la base existante, entrez le code de B, sélectionnez le fichier reçu et choisissez **Rapprocher sans remplacer**. Vérifiez le compteur et les dossiers modifiés. La même opération transmise deux fois compte une seule fois.
- Deux versements indépendants sur une même situation peuvent être légitimes, même pour un montant identique. Ouvrez **Familles avec versements provisoires** et comparez les deux références, dates, opérateurs et pièces justificatives. Le calcul provisoire et les nouvelles saisies de la famille sont suspendus en cas de conflit. Conservez les deux versions pour le responsable. Ne réencaissez pas la somme.
- Seules les opérations issues de la même copie de départ peuvent être réunies. Si la base initiale, l’école ou le projet diffère, vérifiez l’origine du fichier. Pour comparer une nouvelle copie autorisée, verrouillez la première et utilisez un nouveau nom local. Conservez les deux historiques. Une copie Excel et une capture du serveur ont des origines distinctes.

**Au retour du réseau**, faites contrôler chaque versement et chaque préinscription par le responsable avant toute validation. Cette version ne publie pas automatiquement ces opérations sur Supabase. Les éléments de synchronisation conservés dans la copie restent en attente de vérification. Le nom de l’opérateur local est déclaratif. Les comptes individuels hors ligne, la révocation à distance et la mise en service en caisse restent à valider.
