# Suivi pédagogique du lycée

Le classeur « متابعة تمدرس التلاميذ.xlsx » sert de fiche annuelle de suivi.
Six feuilles contiennent 19 groupes. Les deux dernières sont vides. Les
numéros de lignes préimprimés ne constituent ni des effectifs ni des plafonds.
Aucune identité incomplète ne sert à créer un dossier.

## Utilisation

1. Dans la création de classe, choisir le niveau lycée puis le modèle facultatif.
   Vérifier la section, la filière et la spécialité. Les deux génies portent
   le même libellé de classe dans la source. Le choix distingue civil et mécanique.
2. Dans le répertoire des matières, utiliser « Créer depuis le suivi du lycée »
   si nécessaire. Vérifier le code, le coefficient et le seuil avant de valider.
   Affecter les matières, les enseignants et les horaires à la classe.
3. Ouvrir la classe puis **Notes et suivi** avec le droit de saisie des notes.
   Le volet « Comparer au programme de référence » compare les noms français et arabes aux intitulés
   du modèle. Il ne crée aucune affectation. Les matières locales restent disponibles.
4. Choisir une matière et un trimestre. Cliquer sur le nom pour ouvrir la fiche
   individuelle ou choisir un indicateur dans Affichage pour toute la classe. Les observations générales
   suivent l’élève dans la classe, indépendamment de la matière.
5. Exporter la classe entière, même après une recherche. Le fichier contient
   la grille annuelle dans la langue du carnet et la liste des matières avec
   enseignants, heures hebdomadaires et coefficients disponibles. Conserver
   ce fichier nominatif dans un emplacement autorisé par l’établissement.

Le sélecteur de langue du carnet bascule entre le français et l’arabe.
Les libellés et le sens de lecture du fichier Excel suivent ce choix. Les noms
et observations restent tels que saisis. La police arabe Noto Kufi Arabic
est disponible hors ligne.

Les liens existants vers les onglets notes, grades et suivi ouvrent le même
carnet. Le bouton « Plus de détails » de la fiche pédagogique ouvre le carnet
sur l’élève et le trimestre choisis. « Saisir les notes » ouvre la grille officielle.
Les comptes sans droit de saisie voient les résultats sans les annotations privées.

## Lecture de la source

| Filière | Groupes |
| --- | --- |
| Tronc commun sciences | 1ع1 à 1ع5 |
| Tronc commun lettres | 1آ1 |
| Mathématiques | 2 رياضي1, 2 رياضي2, 3 رياضي |
| Technique mathématique | 2 ت رياضي et 3 ت رياضي, chacun en génie civil et en génie mécanique |
| Sciences expérimentales | 2 علوم1, 3 علوم1 |
| Gestion et économie | 2 ت إ, 3 ت إ |
| Langues étrangères | 2 لغات, 3 لغات |

Les intitulés « تا / ج » et « ت اسلا » sont interprétés comme histoire-géographie
et éducation islamique. Vérifier « اسباية » (espagnol probable) et « الوجبات »
(devoirs probables). Le bloc de 3e gestion reprend la grille technique,
alors que celui de 2e gestion contient comptabilité, management et droit.
La grille suspecte reste visible pour contrôle.

## Conservation et limites

Les huit champs sont libres. Le document source ne précise aucune échelle
ni pondération. Les absences par matière sont des observations manuelles.
L’appel porte sur des séances de classe et ne permet pas à lui seul
d’attribuer une absence à une matière. Les résultats des trois trimestres
proviennent de la saisie des notes. La moyenne utilise le calcul de
l’application sur les évaluations disponibles. Un tiret indique une valeur
absente. Aucun indicateur ne modifie les bulletins.

Les saisies sont conservées sur le poste dans IndexedDB par établissement,
compte, année et classe. Elles ne sont ni synchronisées avec les autres postes
ni incluses dans la sauvegarde de la base scolaire. En cas de conflit entre
fenêtres, exporter avant de rouvrir la fiche. L’export est une copie de lecture,
sans réimport automatique. Une réinitialisation du profil peut effacer les saisies.
Le catalogue est livré avec l’application. Le test school-followup compare
ses en-têtes au classeur source quand celui-ci est disponible.
