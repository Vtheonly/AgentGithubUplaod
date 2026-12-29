# Historique familial PDF

Dans Finances → Reçus, choisir le parent, puis « Télécharger l’historique PDF ». Le relevé classique ignore les filtres. Les reçus unitaires conservent leur numérotation et leur politique de confidentialité.

- Une liste vide inclut tout. Plusieurs choix dans une liste s’additionnent. Les listes se croisent sur la même affectation. Les dates inclusives concernent l’encaissement, selon le fuseau du poste. L’année concerne la ventilation figée, puis l’échéance, puis le paiement si aucune échéance n’est connue.
- Synthèse donne les sous-totaux et le total. Paiements et échéances ajoute les versements et les obligations associées. Détail comptable peut révéler des notes internes et les réductions négociées. Réserver cette option à un destinataire autorisé. Le catalogue et le grand livre complet ne figurent jamais sur un extrait.
- Les états du paiement déterminent les sommes encaissées, en attente et remboursées. Un versement partagé peut apparaître sur plusieurs lignes. Le total de la pièce ne doit pas être ajouté aux parts. Une ventilation incomplète est signalée et le reçu entier est classé sans attribution pour la synthèse non ventilée.
- Les échéances liées incluent leur état actuel, même si des versements antérieurs sont hors sélection. Le solde familial provient du profil du compte. Il peut différer du reste des échéances en présence d’avoirs, d’ajustements ou de données manquantes.
- Les règles du catalogue actuel sont indicatives. Le grand livre retrace les montants enregistrés. Aucune reconstitution rétroactive d’un tarif absent. Les données disponibles dépendent du chargement et de la synchronisation des dépôts Desktop. Une absence de ventilation ne prouve pas l’absence de dette.
- Les lignes hors WinAnsi utilisent les polices du poste via Canvas et ne sont pas recherchables comme texte. La génération est en mémoire. Les très grands historiques restent limités par les ressources du poste.

## Reproduction

Depuis elimtiyaz-desktop, avec les dépendances installées, exécuter les commandes suivantes.

```sh
TZ=Africa/Algiers node --import tsx scripts/history-samples.ts /tmp/recus
TZ=Africa/Algiers node_modules/.bin/vitest run history-export.test family-history.test t-368-pdf t-660-discount-receipt t-579-payment-coverage service-pricing-profile.test --maxWorkers=2 --minWorkers=1
for f in /tmp/recus/*.pdf; do pdftoppm -png -scale-to 940 "$f" "${f%.pdf}"; done
```

Les cinq exemples fictifs couvrent 26 pages, dont 240 références distinctes dans Volume. Contrôles effectués sur les rendus, les marges, la pagination et les collisions de mots. Le scénario local PostgreSQL de wire-smoke a enregistré 30 000 DZD sur 50 000 DZD. Les lignes relues via les adaptateurs Desktop donnent 20 000 DZD sur l’échéance. Le scénario crée l’échéance sans facturation au grand livre, d’où le solde comptable distinct de −30 000 DZD. Aucune base de production utilisée. Vérifier l’application Electron empaquetée et les dossiers réels synchronisés avant mise en service.
