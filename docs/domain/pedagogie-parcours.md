# Parcours scolaire et réinscription

## Où travailler

| Espace | Pages et responsabilité |
| --- | --- |
| Scolarité | Niveaux et classes, annuaire des élèves, enseignants et matières. Ouvrir une classe pour ses affectations et son registre. |
| Organisation | Emploi du temps, devoirs, examens et justificatifs. La classe et son année identifient le groupe concerné. |
| Passage et rentrée | Années scolaires et cycles de promotion. Examiner les notes et confirmer les décisions par classe. |
| Accompagnement | Clubs, psychologie et orthophonie. Les dossiers confidentiels conservent leurs accès distincts. |
| Élèves et parents | Inscription groupée pour un nouvel enfant, réinscription pour un dossier existant. L’annuaire pédagogique renvoie au même dossier. |

## D’une année à la suivante

1. Vérifier les notes dans la classe de départ. Le bulletin du dossier élève permet de choisir une année. Les résultats d’une autre année sont exclus.
2. Ouvrir le cycle de promotion depuis la classe ou depuis Passage et rentrée. Les deux accès utilisent le même examen des décisions. Le seuil initial est de **10/20**, inclus. Il est modifiable pour la revue. Le seuil sert à proposer une décision. Le conseil peut la modifier.
3. Relire les dossiers incomplets avant de confirmer. Sans moyenne calculable, la proposition initiale est le redoublement. Accepter l’avertissement sans modifier cette proposition confirme un redoublement. Une absence de moyenne reste distincte de la note zéro.
4. Dans Réinscription, choisir l’année de départ et une année ultérieure ouverte. Générer ou actualiser la liste. Vérifier les décisions, la classe cible et le devis. Un résultat non finalisé reste une proposition à vérifier selon INV-22. Une décision déjà confirmée ne se recalcule pas dans le dossier familial.
5. Contrôler le parcours de l’élève. Une affectation prévue reste indicative. La réinscription conserve le même élève et le même parent. L’affectation réelle remplace la prévision. Utiliser Modifier la classe et son effectif pour gérer le groupe.

## Vérifications et limites

- La migration 0038 s’applique après 0037. Elle conserve les zéros historiques, dont l’origine est indéterminable. Elle ne répare pas les dossiers déjà dupliqués.
- Les rapprochements à l’inscription vérifient le dossier familial sélectionné, les noms, prénoms et la date de naissance. Les variantes orthographiques et les doublons entre familles nécessitent une vérification humaine.
- La restitution d’un ancien effectif dépend de la classe enregistrée dans l’historique. Une information absente ne doit pas être déduite de la classe d’une autre année.
- Le contrôle local utilise la base PostgreSQL embarquée de test et des données fictives. Le scénario SQL vérifie un passage de 5AP à 1AM suivi d’une réinscription avec une moyenne absente. Il est annulé en fin de test.
- Revue visuelle dans Chromium des treize pages avec un compte de démonstration et des deux parcours d’inscription. Cette revue ne couvre pas toutes les combinaisons de rôles, les interactions simultanées entre postes ou les fenêtres du binaire Windows.
