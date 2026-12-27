# Vocabulaire de l’application

Décisions de la session 92 pour Desktop et le portail. Les calculs restent définis dans [la cartographie des sources](source-of-truth.md) et les [règles financières](../domain/financial-rules.md). Le même terme doit désigner la même opération et préciser son périmètre lorsque deux chiffres peuvent différer.

## Où aller dans Finances

| Besoin | Libellé retenu | Ce qu’il faut conserver |
| --- | --- | --- |
| Trouver un paiement récent ou ancien | Paiements | Une seule liste. Depuis le diagnostic, chaque bouton ouvre la ligne exacte. Un paiement ancien reste un paiement. |
| Saisir un versement | Enregistrer un paiement | Même formulaire depuis la famille, l’élève, les services, le diagnostic et les tranches. Une saisie ne confirme pas la compensation bancaire. |
| Enregistrer un montant sans tranche à couvrir | Enregistrer une avance | Le crédit prévu doit être visible avant validation. Vérifier la sélection si une tranche attendue manque. |
| Comprendre une somme impayée | Reste à payer → Vue d’ensemble | Solde net positif de chaque famille après paiements et ajustements, toutes années confondues. |
| Examiner les tranches ouvertes et leur ancienneté | Reste à payer → Suivi par famille | Reste à payer sur les tranches, avec les filtres de statut et d’année d’origine. Le détail par année reste dans le dossier. |
| Ajouter une charge antérieure absente | Ajouter un montant dû | Cette opération augmente les montants dus. Un paiement les réduit. Le motif, le service et l’année restent nécessaires. |
| Examiner les paiements imputés à des années précédentes | Paiement pour les années précédentes | Ne pas confondre le montant initial, ce qui a été payé depuis et le reste actuel. |
| Consulter les parts du montant convenu | Tranches | Une tranche est un montant. L’échéance est sa date. L’échéancier est l’ensemble des tranches et des dates. Les frais d’inscription restent séparés. |
| Justifier une opération | Reçu, facture ou relevé de compte | Le reçu atteste un paiement, la facture précise la charge et le relevé retrace les mouvements. |

Les expressions « Créances », « Suivi des dettes » et « Encours » n’ont plus besoin de trois entrées dans la navigation. Les routes historiques `tab=debt` et `tab=debt-aging&parentId=…` restent valides. Le portail conserve une vue en lecture des paiements et factures. Les droits de saisie restent ceux du personnel.

## Ce que mesurent les chiffres

| Libellé | Source réelle et point de modification |
| --- | --- |
| Reste à payer des familles | `src/infrastructure/supabase/financial-realtime.ts` et `src/infrastructure/mock/repositories/financial/debt-ops.ts` produisent les soldes positifs à partir de `computeParentSummary`. La référence SQL est `compute_parent_summary`. Le total de la vue d’ensemble inclut toutes les familles concernées, même si le tableau ne montre que les vingt premières. |
| Reste à payer sur les tranches | `src/domain/calc/ledger/debt-aging.ts` et `src/features/financials/debt-aging-tab.tsx` utilisent les tranches ouvertes. Chaque reste est borné à zéro après déduction des montants payés et en attente. Les filtres par statut et année changent ce sous-total. La recherche de nom filtre seulement le tableau. |
| Reste à payer annuel | Le tableau de bord suit l’année scolaire sélectionnée. Consulter `kpisForRange` dans les deux implémentations avant de comparer des années. Ne pas remplacer ce chiffre par le solde familial toutes années. |
| En retard | La date et le périmètre comptent. Le tableau Finances affiche le retard des tranches. Le dossier famille utilise le retard par compte. Une avance non affectée sur un autre compte peut rendre ce retard supérieur au solde net. |
| Payé à ce jour, paiements validés, en attente | `src/domain/calc/payment/sums.ts` distingue `sumPaidPaymentsAsOf` et `sumPaidPayments`. Le second porte sur toutes les dates, y compris les dates futures importées. Les chèques et virements en attente couvrent une partie des tranches sans être des recettes confirmées. |
| Reste après saisie | Dans `src/features/financials/unified-payment-modal.tsx`, la somme des `installmentRemaining` est transmise à `debt-meter.tsx`. Pour 50 000 DA dus, 20 000 payés et 12 000 en attente, il reste 18 000 avant saisie et 10 000 après une saisie de 8 000. Les raccourcis de `payment-slider.tsx` fixent le montant. Seule la cible de paiement choisie détermine la portée de l’affectation. |
| Crédit parent | Le solde signé du registre est conservé. Utiliser `displayParentCredit` et son équivalent portail `displayCredit`. Sur le portail, `displayBalanceDue` affiche zéro à payer si le solde est négatif. Le rapprochement garde le signe. |
| Solde reconstitué | Dans le relevé issu du classeur, la différence entre les tranches et les paiements peut être négative. Elle n’est pas un reste à payer positif. |

Les deux vues ne sont pas interchangeables. Une charge au registre sans tranche correspondante, une avance, une remise ou une différence de période peuvent produire des montants différents. Vérifier les écritures et l’échéancier avant de corriger les données. Aucun libellé ne doit masquer un écart en recopiant le total voisin.

## Contrats et recherche dans le code

Les chemins Desktop ci-dessus sont relatifs à `elimtiyaz-desktop`. Les libellés partagés figurent dans `src/i18n/fr.ts`, les explications dans `src/i18n/stats-tips.ts`, les droits dans `src/core/rbac` et les éditions dans `src/infrastructure/receipt-pdf`. Pour le portail, suivre `src/lib/i18n/dictionary.ts`, `src/lib/canonical/portal-derive.ts`, `src/features/dashboard/dashboard-view.tsx` et `src/features/financial/financial-view.tsx`.

- `payments`, `installments`, `ledger_entries` et `payment_allocations` désignent des objets différents. Conserver les appels `collect_and_allocate_payment`, `upsert_payment_from_import` et `revert_payment_allocation`. Une réécriture de texte ne justifie pas une migration.
- Les colonnes `DETTES` et `REGLEMENTS DETTES` ont des sens opposés. Les deux formats de classeur ont des représentations différentes. Voir `src/infrastructure/excel/import-config/configs/etat-*.ts`. Garder les noms d’onglets des exports, dont « Créances », et les synonymes compris par les recherches et les imports.
- Les noms internes `debt`, `debt-aging`, `fin.debt`, `pending_check_risk`, `consolidated_debt` et les clés de traduction peuvent être persistés ou partagés. Conserver leur compatibilité. Dans le diagnostic local, utiliser `outstandingAmount` pour le reste et `pendingNonCashAmount` pour les chèques et virements concernés.
- Les filtres financiers de `financial-query-engine.ts` incluent exactement 50 000 DA et 150 000 DA. Le délai de compensation dépasse strictement quinze jours. Le seuil de relance du tableau de bord est configurable et appartient à un autre filtre. Ne pas fusionner ces règles.
- Pour toute évolution du texte, exécuter `node scripts/i18n/check-parity.mjs` depuis Desktop et les tests de dictionnaire du portail. La présence des clés ne garantit ni la qualité de la traduction ni la couverture des chaînes en dur.

## Autres domaines examinés

| Concept | Convention | Distinction et emplacement |
| --- | --- | --- |
| Élève, enfant, étudiant | Élève pour le dossier scolaire | Enfant convient dans une phrase adressée au parent. Le rôle technique student reste inchangé. Vérifier CRM, permissions et dossier du portail. |
| Famille, foyer, parent, tuteur | Famille pour l’unité facturée, parent pour la personne | Le tableau de bord compte les dossiers parents distincts. Une fratrie n’est pas un seul élève. Une relation de tutelle ne se déduit pas du solde. |
| Personnel, employé, enseignant | Personnel pour la rubrique, employé pour une fiche, enseignant pour le rôle pédagogique | Ne pas attribuer les droits enseignants à tout le personnel. Voir Personnel, Pédagogie et la matrice des rôles. |
| Inscription, admission, réinscription | Inscription pour l’enregistrement, réinscription pour le passage d’année | Une candidature du portail peut encore attendre une décision. Préserver les états et la séparation des années dans CRM. |
| Classe, niveau, groupe | Classe pour l’affectation, niveau pour l’année d’études, groupe pour un sous-ensemble | Ne pas renommer automatiquement grade. Il peut désigner un niveau ou une note selon la source. |
| Note, moyenne, bulletin | Note pour une évaluation, moyenne pour l’agrégat, bulletin pour le document | Vérifier les écrans Pédagogie et les bulletins du portail. |
| Présence, assiduité, retard | Présence pour le pointage, assiduité pour le taux | Qualifier un retard scolaire et un retard de paiement. Ne pas leur appliquer le même filtre. |
| Devoir, tâche | Devoir pour l’élève, tâche pour le travail administratif | Distinguer les échéances des devoirs, du calendrier et des tranches. |
| Message, notification, rappel | Message pour le contenu, notification pour la diffusion, rappel pour la relance | Vérifier le canal et le destinataire. Préparer un message ne signifie pas qu’il a été envoyé. |
| Diagnostic, audit, approbation | Diagnostic pour examiner, journal d’audit pour retracer, approbation pour autoriser | Conserver les permissions et les étapes de validation. Une anomalie détectée ne corrige aucune opération. |

Ces conventions servent aux prochains écrans. Les modifications de cette session portent surtout sur les finances, les familles et les rôles. Les autres rapprochements sont des décisions de vocabulaire, pas une fusion des modèles.

Voir [l’index par fichier](https://github.com/Vtheonly/AgentGithubUplaod/tree/1160780ddbde00b8672928ed8594c1be74ffb7ef/docs/recovery/evidence/session-92/terminology.tsv) et le [rapport de vérification](https://github.com/Vtheonly/AgentGithubUplaod/tree/1160780ddbde00b8672928ed8594c1be74ffb7ef/Investigation%20Archive/Session%20Reports/session-92-report.md).
