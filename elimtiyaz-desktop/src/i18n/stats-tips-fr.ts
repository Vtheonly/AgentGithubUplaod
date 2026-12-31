/**
 * stats-tips — T-447 (UI-325): the bilingual Statistics tooltip glossary.
 *
 * The owner's mandate: "Add explanations to every Statistics card, chart,
 * metric, header, slicer, and control. Tooltips must explain what the
 * element measures, how it is calculated, and what its status means. Do
 * not hardcode explanations directly inside JSX. Use the existing i18n
 * system or a strongly typed centralized glossary. Support French and
 * English."
 *
 * This file IS that centralized glossary, consumed through the EXISTING
 * i18n system (react-i18next — registered by i18n.ts via deepMerge, so
 * every key resolves through the standard `t()` lookup with fr fallback).
 * Keeping it in its own module (not inside fr/en/ar.ts) is deliberate:
 * the hand-maintained base dictionaries stay untouched (smaller merge
 * footprint), and the THREE locale trees are compile-time locked to the
 * SAME shape — `STAT_TIPS_EN`/`STAT_TIPS_AR` are typed as
 * `StatsTipDictionary` (the FR tree's shape), so a missing/renamed key in
 * ANY locale fails `npm run typecheck`, and the runtime parity check
 * (scripts/i18n/check-parity.mjs) covers the merged dictionaries.
 *
 * Entry shape (every field required except `status`):
 *   title    — the element's name (the tooltip's heading)
 *   measures — WHAT the element measures (the mandate's first ask)
 *   calc     — HOW it is calculated (the formula, the source rows)
 *   status?  — WHAT the state/colors mean (where the element renders a
 *              verdict — the §15.66b audit-in-place principle)
 *
 * The texts describe the CANONICAL derivations (the §15.53a rule): the
 * percentages are the PARITY-001 convention; the remaining is INV-4;
 * the waves are the canonical (category × tranche 1..3) grouping with the
 * ALL-categories pooled main analysis; the status colors follow the
 * documented phase semantics.
 *
 * NOTE: the FR texts are the reference; EN/AR translate them. When a
 * derivation's semantics change, update the FR text FIRST (it is the
 * documentation of record), then its translations.
 */

/** One glossary entry — title + measures + calculation (+ the T-546 optional
 *  formula block: `formula` is raw LaTeX rendered by KaTeX; `vars`
 *  documents the symbols; `status` when the element renders a verdict). */
export interface StatsTipEntry {
  readonly title: string;
  readonly measures: string;
  readonly calc: string;
  /** T-546 (UI-354): raw LaTeX source (no delimiters) — rendered by the
   *  shared <Latex display> primitive in InfoTip. Derived from the ACTUAL
   *  canonical derivation (never invented); keep in sync with the code. */
  readonly formula?: string;
  /** T-546 (UI-354): what the formula's symbols represent (prose, may
   *  carry inline $...$ LaTeX for the symbols themselves). */
  readonly vars?: string;
  readonly status?: string;
  /** Plain reading first; technical definitions stay available on request. */
  readonly reading?: string;
}

const FR = {
  // The tooltip section labels (rendered by InfoTip — dictionary strings,
  // never hardcoded JSX).
  _meta: {
    measures: "Mesure :",
    reading: "À retenir",
    details: "Comprendre ce chiffre",
    calculation: "Voir le calcul et la formule",
    calc: "Calcul :",
    formula: "Formule :",
    vars: "Variables :",
    status: "Statut :",
  },
  viewMode: {
    pilotage: {
      title: "Vue Pilotage Exécutif",
      measures: "Les déclencheurs opérationnels de la direction : vagues de tranches, priorités de relance, concentration du risque familial.",
      calc: "Chaque carte dérive les mêmes flux de données de référence que Finances (installments, payments, ledger) via les moteurs canoniques du domaine.",
      status: "L'onglet actif est surligné ; les autres vues restent accessibles sans rechargement.",
    },
    diagnostic: {
      title: "Vue Diagnostic Actif",
      measures: "L'exploration par élève : profils de risque croisés (pédagogique, assiduité, financier) et matrices d'analyse.",
      calc: "Les profils proviennent d'une seule évaluation (evaluateStudentRiskProfiles) partagée par toutes les cartes — jamais recalculée par carte.",
      status: "Une seule évaluation alimente toutes les vues : les compteurs ne peuvent pas diverger entre cartes.",
    },
    charts: {
      title: "Vue Flux Financiers",
      measures: "Les statistiques descriptives des encaissements : méthodes, catégories, comparaison annuelle, vieillissement, Pareto.",
      calc: "Tous les agrégats partent de la tranche filtrée (paiements réglés, dans la période, conformes aux slicers) — la même définition que les KPI.",
      status: "Les filtres actifs (mode/pôle) recalculent instantanément chaque carte de cette vue.",
    },
  },
  header: {
    academicYear: {
      title: "Année active",
      measures: "L'année scolaire de référence de toutes les statistiques de cette page.",
      calc: "Les tranches sont filtrées par fenêtre de facturation (1er sept → 1er sept suivant) — le même périmètre que l'onglet Finances → Tranches.",
      status: "Changer d'année dans le sélecteur recalcule chaque métrique dérivée des tranches.",
    },
  },
  slicers: {
    header: {
      title: "Filtres Dynamiques (Slicers)",
      measures: "Le filtrage croisé de toutes les cartes de paiements de la vue Flux Financiers (sémantique Power BI).",
      calc: "Un slicer actif restreint la tranche aux paiements réglés correspondants ; ensemble vide = aucun filtre (tout inclus).",
      status: "Le badge affiché compte les opérations retenues / total et le montant encaissé filtré.",
    },
    methods: {
      title: "Slicers Mode de paiement",
      measures: "Les méthodes d'encaissement : espèces, chèque, virement.",
      calc: "Le filtrage s'applique au champ payments.method de la tranche déjà restreinte aux paiements réglés dans la période.",
      status: "Un chip surligné = méthode incluse ; plusieurs chips actives s'additionnent (OU logique).",
    },
    categories: {
      title: "Slicers Pôle / Catégorie",
      measures: "Les catégories de facturation (scolarité, transport, cantine, uniforme, livres, psychologie, orthophonie, activités…).",
      calc: "Le filtrage s'applique au champ payments.category ; « Multi-services » est un chip distinct pour les encaissements globaux.", // (ADR-023 — the multi-services chip rule)
      status: "Ensemble vide = toutes catégories ; le chip actif filtre, le chip inactif exclut.",
    },
    badge: {
      title: "Badge d'effectif filtré",
      measures: "Le compte d'opérations retenues sur le total, et le total encaissé de la tranche filtrée.",
      calc: "N paiements retenus / N total (hors filtres) · Σ des montants de la tranche filtrée.",
      status: "Si le compte filtré est inférieur au total, des slicers actifs excluent des opérations.",
    },
    reset: {
      title: "Réinitialiser les filtres",
      measures: "La remise à zéro de tous les slicers (méthodes et catégories).",
      calc: "Remet l'état des filtres à l'ensemble vide — toutes les opérations réglées de la période re-deviennent incluses.",
      status: "Le bouton n'apparaît que lorsqu'au moins un slicer est actif.",
    },
  },
  statStrip: {
    total: {
      title: "Total Encaissé",
      reading: "Argent réellement encaissé dans la sélection. Les paiements encore en attente ne sont pas compris.",
      measures: "La somme des encaissements de la tranche filtrée (paiements réglés).",
      calc: "Σ payment.amount sur la tranche — la même définition que la KPI « Encaissé » du tableau de bord.",
      formula: "T=\\sum_{i=1}^{N} a_i",
      vars: "$a_i$ = montant du $i$-ème versement (DZD, arithmétique entière) · $N$ = nombre de versements de la tranche filtrée $S$.",
    },
    count: {
      title: "Volume Transactions",
      reading: "Nombre de versements, pas de familles. Une famille qui paie trois fois compte pour trois versements.",
      measures: "Le nombre d'opérations (versements) de la tranche filtrée.",
      calc: "Compte des paiements de la tranche ; les chèques/virements non compensés sont exclus (statut ≠ réglé).",
      formula: "N=\\left|S\\right|",
      vars: "$S$ = tranche filtrée : les paiements réglés dans la période, conformes aux slicers actifs (mode/pôle).",
    },
    mean: {
      title: "Panier Moyen",
      reading: "Montant moyen d’un versement. Un très gros paiement peut le faire monter : comparez-le au paiement central.",
      measures: "Le montant moyen par opération encaissée.",
      calc: "Σ montants ÷ nombre d'opérations, arrondi au dinar (moyenne arithmétique).",
      formula: "\\bar{a}=\\operatorname{round}\\!\\left(\\frac{1}{N}\\sum_{i=1}^{N} a_i\\right)",
      vars: "$a_i$ = montant du $i$-ème versement · $N$ = volume de la tranche · l'arrondi est au dinar entier (montants DZD entiers).",
    },
    median: {
      title: "Médiane",
      reading: "Le paiement du milieu : la moitié des versements sont plus petits, l’autre moitié plus grands. Utile pour repérer un montant habituel sans être trompé par un gros paiement.",
      measures: "Le montant central de la distribution des encaissements (50 % au-dessus, 50 % en-dessous).",
      calc: "Tri des montants ; valeur centrale, ou moyenne des deux centraux si le compte est pair.",
      formula: "\\tilde{a}=\\begin{cases}a_{\\left(\\frac{N+1}{2}\\right)} & N\\ \\text{impair}\\\\[2pt] \\tfrac{1}{2}\\left(a_{\\left(\\frac{N}{2}\\right)}+a_{\\left(\\frac{N}{2}+1\\right)}\\right) & N\\ \\text{pair}\\end{cases}",
      vars: "$a_{(k)}$ = le $k$-ième montant après tri croissant (ordre statistique).",
    },
    bestMonth: {
      title: "Mois Record",
      reading: "Mois où le plus d’argent a été encaissé. Comparez des mois complets : un mois encore en cours n’est pas comparable.",
      measures: "Le mois calendaire avec le plus fort encaissement de la tranche.",
      calc: "Agrégation par mois calendaire de collectedAt ; le mois au Σ le plus élevé (étiquette + montant).",
      formula: "m^{*}=\\arg\\max_{m\\in\\mathcal{M}}\\ \\sum_{i\\in m} a_i",
      vars: "$\\mathcal{M}$ = les mois calendaires couverts par collectedAt · $\\sum_{i\\in m} a_i$ = le total encaissé du mois $m$.",
    },
    stdDev: {
      title: "Volatilité (σ)",
      reading: "Petit chiffre : les versements se ressemblent. Grand chiffre : petits et gros versements se mélangent. Cela ne prouve ni erreur ni irrégularité.",
      measures: "La dispersion des montants autour du panier moyen.",
      calc: "Écart-type d'échantillon : √( Σ(x − moyenne)² ÷ (n − 1) ), arrondi au dinar. σ faible = montants homogènes (tranches fixes).",
      formula: "\\sigma=\\operatorname{round}\\!\\left(\\sqrt{\\frac{1}{N-1}\\sum_{i=1}^{N}(a_i-\\bar{a})^{2}}\\right)",
      vars: "$\\bar{a}$ = panier moyen · $N-1$ = correctif de Bessel (écart-type D'ÉCHANTILLON, non biaisé) · $N\\ge 2$ requis, sinon $\\sigma=0$.",
    },
  },
  waveVelocity: {
    card: {
      title: "Vélocité de Recouvrement par Vague",
      reading: "Chaque tranche distingue l’argent encaissé, les paiements en attente et ce qui reste à payer. Regardez la date avant de relancer.",
      measures: "L'analyse T1/T2/T3 TOUTES CATÉGORIES : ce qui a été facturé, encaissé, en cours et reste à payer par vague saisonnière.",
      calc: "Chaque carte est le POOL canonique (domain/calc/payment/tranche-waves) de toutes les catégories de la vague — l'EXACT objet que l'onglet Finances → Tranches consomme : parité au dinar près par construction.",
      status: "Clôturée = reste à payer nul · En retard = au moins une échéance non soldée dépassée · En cours = le reste.",
    },
    collectedPct: {
      title: "Taux de recouvrement",
      reading: "Sur 100 DZD facturés, quelle part est déjà encaissée ? 60 % signifie 60 DZD encaissés sur 100. Les paiements en attente sont séparés.",
      measures: "Le pourcentage du montant facturé déjà encaissé (fonds compensés) sur la vague.",
      calc: "round(Σ amountPaid ÷ Σ amountDue × 100) — jamais plafonné (une vague sur-couverte peut dépasser 100 %).", // (PARITY-001 — the percentage convention)
      formula: "\\%_{\\text{recouvré}}=\\operatorname{round}\\!\\left(\\frac{\\sum_{i\\in W}\\operatorname{round}(p_i)}{\\sum_{i\\in W}\\operatorname{round}(d_i)}\\times 100\\right)",
      vars: "$d_i$ = amountDue de la ligne $i$ · $p_i$ = amountPaid compensé · $W$ = lignes de la vague, TOUTES catégories (le pool canonique) · jamais plafonné : une vague sur-couverte dépasse 100 %.",
      status: "Le code couleur suit le statut de la vague, pas le pourcentage.",
    },
    dossiers: {
      title: "Dossiers (X/Y)",
      measures: "Les engagements soldés sur le total d'engagements de la vague, toutes catégories.",
      calc: "Comptage du prédicat canonique isInstallmentSettled : statut « payé » OU reste à payer nul (les fonds en instance couvrent aussi).", // (INV-4 — the settled predicate)
      formula: "X=\\left|\\left\\{i\\in W:\\\ s_i=\\text{payé}\\ \\lor\\ R_i=0\\right\\}\\right|",
      vars: "$s_i$ = statut de la ligne · $R_i=\\max(0,\\ d_i-p_i-\\pi_i)$ = reste à payer de la ligne.", // (INV-4 — the zero-floored per-row remainder)
    },
    due: {
      title: "Facturé",
      measures: "Le total facturé de la vague, toutes catégories confondues.",
      calc: "Σ amountDue des lignes de la vague (arrondi par ligne, domaine DZD entier).",
      formula: "D=\\sum_{i\\in W}\\operatorname{round}(d_i)",
      vars: "Identité de contrôle de la carte : $D=P+\\Pi+R$ (facturé = encaissé + en cours + reste à payer).",
    },
    paid: {
      title: "Encaissé",
      measures: "Les fonds compensés (espèces, chèques/virements débloqués) appliqués à la vague.",
      calc: "Σ amountPaid des lignes de la vague — les fonds en instance (non compensés) sont comptés dans « En cours ».",
      formula: "P=\\sum_{i\\in W}\\operatorname{round}(p_i)",
      vars: "$p_i$ = amountPaid de la ligne (uniquement les fonds compensés — statut réglé).",
    },
    pending: {
      title: "En cours",
      reading: "Paiements reçus mais pas encore validés par la banque. Vérifiez leur encaissement avant de demander à nouveau cet argent.",
      measures: "Les fonds NON compensés posés sur les tranches de la vague (chèques/virements en attente de validation bancaire).",
      calc: "Σ amountPending des lignes de la vague ; la ligne de contrôle de la carte prouve : Facturé = Encaissé + En cours + Reste à payer.",
      formula: "\\Pi=\\sum_{i\\in W}\\operatorname{round}(\\pi_i)",
      vars: "$\\pi_i$ = amountPending de la ligne (chèques/virements non encore compensés).",
      status: "Ces fonds deviennent « Encaissé » quand le paiement passe réglé, ou sont annulés si le chèque est rejeté.",
    },
    remaining: {
      title: "Reste à payer",
      reading: "Somme que les familles doivent encore verser. Les chèques déjà déposés mais non encaissés sont comptés à part, pas demandés une seconde fois.",
      measures: "Le solde encore à recouvrer sur la vague.",
      calc: "Σ du reste à payer par ligne : max(0, amountDue − amountPaid − amountPending).", // (INV-4 — the zero-floored per-row remainder)
      formula: "R=\\sum_{i\\in W}\\max\\!\\left(0,\\ d_i-p_i-\\pi_i\\right)",
      vars: "Le reste à payer par ligne est plancher à zéro : un surpaiement local ne compense JAMAIS le déficit d'une autre ligne.", // (INV-4 — the zero-floored per-row remainder)
      status: "Rouge quand > 0 ; une vague à reste à payer nul est « Clôturée ».",
    },
    families: {
      title: "Familles (débitrices / totales)",
      measures: "Les familles qui doivent encore sur la vague, sur le total des familles facturées (union des catégories — jamais de double-compte).",
      calc: "Ensemble-union des familles par vague ; le sous-libellé suit la phase : « en retard » (échéance dépassée), « à échoir » (futur), « non soldées ».",
      status: "Rouge = familles en retard réelles ; orange = familles devant mais pas encore échues.",
    },
    categories: {
      title: "Catégories (compteur + chips)",
      measures: "Le nombre de catégories de facturation présentes dans la vague, et leur détail (taux + reste à payer par catégorie).",
      calc: "Chips = les lignes canoniques par (catégorie × vague) ; chaque chip : round(encaissé ÷ facturé × 100) et le reste à payer compact.",
      status: "La chip rouge signale un reste à payer ; les chips prouvent qu'AUCUNE catégorie n'est silencieusement exclue.",
    },
    identity: {
      title: "Ligne de contrôle (réconciliation)",
      reading: "Les montants expliquent-ils bien la totalité de la facture ? Le détail sépare les fonds reçus, en attente et encore dus.",
      measures: "La preuve arithmétique de la carte : Total dû = Encaissé + En cours + Reste à payer.",
      calc: "Identité exacte par ligne : due + max(0, payé + en instance − dû) = payé + en instance + reste à payer. Le terme « couverts au-delà » n'apparaît que si des fonds excèdent le dû (crédit posé sur la ligne).",
    },
    echeance: {
      title: "Échéance (plage)",
      measures: "La plage de dates d'échéance réelle des lignes de la vague (min → max).",
      calc: "Dérivée des dates des lignes elles-mêmes — jamais du calendrier officiel codé en dur ; « N j de retard » compte les jours depuis l'échéance la plus ancienne non soldée.",
      status: "Rouge = au moins une échéance dépassée ; « dans N j » = vague pas encore due.",
    },
    phase: {
      title: "Statut de la vague",
      measures: "Le verdict de la vague : Clôturée, En retard, ou En cours.",
      calc: "Clôturée = reste à payer nul · En retard = au moins une ligne non soldée à échéance dépassée · En cours = le reste.", // (INV-4 — the zero-floored per-row remainder)
      status: "Vert (clôturée) · Rouge (en retard) · Bleu (en cours). Un verdict sans sa cause visible serait indiscernable d'un bug (UI-316).",
    },
    breakdown: {
      title: "Détail par Catégorie de Facturation",
      measures: "La lecture catégorie par catégorie des vagues (scolarité T1, transport T1, etc.).",
      calc: "Les lignes canoniques par (catégorie × tranche 1..3) — le même regroupement dont le pool principal est la somme.",
      status: "« en retard » = cette catégorie précise porte une échéance dépassée non soldée.",
    },
    nonWave: {
      title: "Hors Tranches — FI & engagements non-tranches",
      measures: "Les frais d'inscription (FI) et les engagements hors modèle 3-tranches : « Année complète », échéanciers personnalisés, lignes héritées hors bornes.",
      calc: "Les lignes à tranche 0 (FI), sans numéro ou hors 1..3, regroupées par (type × catégorie) — exclues des vagues PAR CONCEPTION, jamais silencieusement.",
      status: "« soldé » = reste à payer nul sur le groupe ; rouge = reste à payer ouvert.",
    },
    globalBadges: {
      title: "Badges globaux",
      measures: "Le taux de recouvrement global, les fonds en instance et le reste à payer total des trois vagues.",
      calc: "Σ sur les trois vagues du pool canonique : round(encaissé ÷ facturé × 100), Σ en instance (badge info), Σ reste à payer (badge rouge).",
    },
  },
  triage: {
    card: {
      title: "Priorités de relance",
      measures: "Reste à payer classé par durée du retard pour organiser les relances.",
      calc: "Les tranches avec un reste à payer sont classées par jours de retard selon les seuils du suivi par famille.",
      status: "Les bornes des libellés suivent la configuration (Paramètres) — jamais un seuil codé en dur local.",
    },
    notDue: {
      title: "Non échue",
      measures: "Montants à payer dont la date d’échéance n’est pas dépassée.",
      calc: "Reste à payer des lignes à échéance ≥ aujourd'hui.", // (INV-4 — the zero-floored per-row remainder)
      status: "Le reste à payer annuel inclut aussi les tranches à venir.",
    },
    current: {
      title: "Retard ≤ seuil jaune (à surveiller)",
      measures: "Le retard transitoire (cycle de salaire) sous le seuil jaune configuré.",
      calc: "Reste à payer des lignes avec 0 < jours de retard ≤ yellowDays (défaut 15 j).",
      status: "Couche jaune du statut canonique 4 niveaux.",
    },
    reminder: {
      title: "Retard jaune→rouge (relance)",
      measures: "Le retard soutenu qui justifie une relance active (WhatsApp).",
      calc: "Reste à payer des lignes avec yellowDays < jours de retard ≤ redDays (défaut 60 j).",
      status: "Couche orange du statut canonique.",
    },
    chronic: {
      title: "Retard > seuil rouge (intervention)",
      measures: "Montants en retard au-delà du seuil critique.",
      calc: "Reste à payer des lignes à jours de retard > redDays.",
      status: "Couche rouge du statut canonique ; alimente la liste d'appel.",
    },
    callList: {
      title: "Liste d'appel",
      measures: "Les familles au-delà du rouge, classées par exposition décroissante.",
      calc: "Les dix familles avec le plus à payer parmi celles dont le retard dépasse le seuil critique.",
      status: "Le total de la famille inclut également les tranches qui ne sont pas en retard.",
    },
  },
  erosion: {
    card: {
      title: "Taux d'Érosion des Remises",
      reading: "Montant des remises accordées et part qu’elles représentent dans le prix avant remise. Une hausse invite à revoir les dossiers concernés.",
      measures: "L'impact des concessions tarifaires négociées sur le potentiel de revenu.",
      calc: "Depuis le grand livre : les ajustements de crédit négatifs (remises) sur la base brute facturée ; l'érosion = round(remises ÷ (charges brutes + remises) × 100).",
    },
    count: {
      title: "Remises (nombre)",
      measures: "Le nombre d'ajustements de remise négociés et les familles concernées.",
      calc: "Comptage des écritures type « ajustement » à montant négatif (identifiés par metadata.field = REMISE).", // (T-389 — the adjustment-identification contract)
    },
    total: {
      title: "Σ Remises",
      measures: "Le montant total des remises accordées.",
      calc: "Σ |montant| des écritures de remise ; le « net » soustrait les annulations de double-remise (réconciliation 0063).",
    },
    net: {
      title: "Remises nettes",
      measures: "Les remises après annulations (netting des devis importés).",
      calc: "Σ remises − Σ annulations (écritures de débit positives appariées).",
    },
    pct: {
      title: "Taux d'érosion",
      measures: "La part du potentiel brut concédée en remises.",
      calc: "round(remises ÷ sticker total × 100) où sticker = charges brutes + remises (les devis importés sont déjà nets).",
    },
    avg: {
      title: "Remise moyenne / max",
      measures: "La remise typique et la plus forte concession.",
      calc: "Moyenne = Σ remises ÷ nombre ; min/max sur les mêmes écritures.",
    },
  },
  concentration: {
    card: {
      title: "Concentration du risque familial",
      reading: "Quelle part du reste à payer concerne les dix premières familles ?",
      measures: "Part du reste à payer des dix premières familles.",
      calc: "Reste à payer par famille = Σ du reste à payer sur ses lignes non soldées ; concentration = round(top 10 ÷ total × 100).", // (INV-4 — the zero-floored per-row remainder)
      status: "Une concentration élevée = le non-recouvrement de quelques familles suffirait à creuser le trou.",
    },
    top: {
      title: "Top 10 des familles débitrices",
      measures: "Familles classées par reste à payer décroissant, avec les élèves actifs et le retard le plus long.",
      calc: "Reste à payer par famille ; « pire retard » = max des jours de retard de leurs lignes.", // (INV-4 — the zero-floored per-row remainder)
    },
    pct: {
      title: "Concentration (%)",
      measures: "La part du reste à payer total détenue par le top N.",
      calc: "Part des premières familles dans le reste à payer total. À 100 %, elles représentent tout le montant.",
    },
    worst: {
      title: "Pire retard (jours)",
      measures: "L'ancienneté du retard le plus ancien de la famille.",
      calc: "max(floor((maintenant − échéance) ÷ jour)) sur les lignes non soldées de la famille.",
    },
    referenceMode: {
      title: "Population de référence (colonne « Part »)",
      measures: "La part est calculée sur toutes les familles ou sur les dix premières.",
      calc: "Divisez le reste à payer de la famille par celui du groupe choisi.",
      status: "Le classement et la sélection du Top 10 restent fixes ; seul le dénominateur de la colonne change.",
    },
  },
  dynamics: {
    card: {
      title: "Dynamique des effectifs et fratries",
      measures: "La structure de la population scolaire : indice de fratries, tailles de familles, équilibre des sections.",
      calc: "Depuis les élèves ACTIFS : familles = parents distincts d'élèves actifs ; aucune plafond de capacité n'intervient (directive propriétaire).",
    },
    sibling: {
      title: "Indice de fratries",
      measures: "Le multiplicateur familial : combien d'élèves scolarisés par famille en moyenne.",
      calc: "élèves actifs ÷ familles (2 décimales) ; > 1 = les familles inscrivent plusieurs enfants (fidélité).",
    },
    sizes: {
      title: "Tailles de familles",
      measures: "La distribution des familles par nombre d'enfains actifs.",
      calc: "Comptage par taille (1, 2, 3, 4, 5+) sur les élèves actifs.",
    },
    multiChild: {
      title: "Familles multi-enfants",
      measures: "Les familles avec ≥ 2 enfants actifs — le cœur de la fidélité (et du risque de concentration).",
      calc: "Comptage + part de l'ensemble des familles avec enfant actif.",
    },
    imbalance: {
      title: "Déséquilibre des sections",
      measures: "Les niveaux dont les sections parallèles dérivent en effectif.",
      calc: "Par niveau à ≥ 2 sections : écart max−min ; signalé si écart ≥ 10 ou max ≥ 1,5 × min (aucun plafond artificiel).",
      status: "Signalé = candidat à une redistribution (pas une erreur de données).",
    },
  },
  transport: {
    card: {
      title: "Rendement transport",
      measures: "Le recouvrement par ligne de transport (destination normalisée) et le taux de remplissage.",
      calc: "Les lignes transport sont attribuées aux lignes de transport par le parent de l'élève inscrit ; les villes sont normalisées (TOWN_ALIASES).",
    },
    riders: {
      title: "Élèves transportés",
      measures: "Les élèves actifs avec une affectation de transport (et ceux sans).",
      calc: "Comptage des transportTier non nuls normalisés ; « non résolues » = les orthographes de villes inconnues, listées telles quelles.",
    },
    routes: {
      title: "Lignes par destination",
      measures: "Les effectifs et la santé financière par ligne (facturé, encaissé, reste à payer).",
      calc: "Σ sur les lignes de transport des familles conductrices de la ligne ; taux = round(encaissé ÷ facturé × 100).",
    },
    unresolved: {
      title: "Valeurs non résolues",
      measures: "Les orthographes de villes non reconnues par le tableau d'alias (données sources à corriger).",
      calc: "Comptage verbatim des transportTier non vides normalisés en « autres » — honnête, jamais silencieux.",
    },
  },
  services: {
    card: {
      title: "Revenus services spécialisés",
      measures: "Les encaissements des services hors scolarité/transport : psychologie, orthophonie, activités, cantine, uniforme, livres, tablier, autres.",
      calc: "Depuis les PAIEMENTS réglés de la période (catégorie du paiement) — la même base que la KPI « Encaissé services » ; les catégories sans activité sont omises (état vide honnête).",
    },
    revenue: {
      title: "Revenu par service",
      measures: "Le total encaissé par catégorie de service sur la période filtrée.",
      calc: "Σ payment.amount des paiements réglés de la catégorie (statut « réglé » uniquement).",
    },
    volume: {
      title: "Volume par service",
      measures: "Le nombre d'opérations et d'élèves distincts servis par catégorie.",
      calc: "Comptage des paiements + ensemble des studentId portés (quand le paiement est attribué à un élève).",
    },
  },
  risk: {
    card: {
      title: "Radar de vigilance multi-critères",
      reading: "Repère les élèves qui cumulent difficultés scolaires, absences et reste à payer familial. C’est une invitation à examiner le dossier, jamais une décision automatique.",
      measures: "La synthèse du triple risque : pédagogique, assiduité, financier — et les élèves en tension sur les trois axes.",
      calc: "Une seule évaluation des profils (evaluateStudentRiskProfiles) : moyenne < 10, absences ≥ 3, reste à payer positif ; le compteur triple = les trois à la fois.",
      status: "Chaque compteur est cliquable vers la console pour la liste nominative.",
    },
    academic: {
      title: "Moyenne < 10",
      measures: "Les élèves sous la moyenne de passage (10/20).",
      calc: "Comptage des profils à GPA < 10 (GPA null = pas de notes : exclu, pas compté à zéro).",
    },
    attendance: {
      title: "Absences ≥ 3",
      measures: "Les élèves avec au moins 3 absences enregistrées (justifiées ou non).",
      calc: "Comptage des profils à absences ≥ 3 sur la période du filtre.",
    },
    financial: {
      title: "Reste à payer",
      measures: "Élèves dont la famille a encore un montant à payer.",
      calc: "Nombre d’élèves concernés, toutes années confondues.", // (INV-4 — the zero-floored per-row remainder)
    },
  },
  methodMix: {
    card: {
      title: "Mix des méthodes de paiement",
      measures: "La répartition des encaissements par méthode (espèces, chèque, virement).",
      calc: "Σ des montants de la tranche filtrée groupée par payments.method ; parts = round(montant ÷ total × 100).",
      formula: "t_k=\\operatorname{round}\\!\\left(\\frac{m_k}{\\sum_{j} m_j}\\times 100\\right)",
      vars: "$m_k$ = Σ des montants de la méthode $k$ (espèces/chèque/virement) · le dénominateur porte sur TOUTES les méthodes de la tranche filtrée.",
    },
    donut: {
      title: "Anneau des méthodes",
      measures: "La part visuelle de chaque méthode ; le centre porte le total.",
      calc: "Les parts sont les mêmes que la liste classée ci-contre (même dérivation).",
    },
  },
  categoryMix: {
    card: {
      title: "Mix des catégories de paiement",
      measures: "Encaissements validés, par prestation ou département, après filtrage.",
      calc: "Scolarité regroupe frais scolaires, livres et tenues. Vie scolaire regroupe transport et cantine. Les thérapies et clubs sont séparés. Les autres paiements et les règlements mixtes restent inclus. Par prestation, les catégories après la sixième sont regroupées.",
    },
    toggle: {
      title: "Bascule Montant / Opérations",
      measures: "Le classement par montant total ou par nombre d'opérations.",
      calc: "La longueur des barres représente le montant ou le nombre de paiements.",
    },
  },
  yoy: {
    card: {
      title: "Comparaison annuelle des revenus",
      reading: "Comparez les mêmes mois entre années. Une baisse peut venir de dates de paiement différentes : ouvrez les versements avant de conclure.",
      measures: "L'évolution encaissements de cette année scolaire vs la précédente, mois par mois.",
      calc: "Séries du référentiel (revenueForRange) alignées par étiquette de mois ; l'année précédente est chargée pour la même fenêtre décalée d'un an.",
      status: "Δ% = round((actuel − précédent) ÷ précédent × 100) ; nul quand le précédent vaut 0 (pas de tendance sans base).",
    },
    mock: {
      title: "Démo N−1 (simulé)",
      reading: "La série simulée sert seulement de repère visuel. Ce ne sont pas des encaissements historiques et elle ne prouve aucune croissance.",
      measures: "Un aperçu de la comparaison quand aucune donnée réelle N−1 n'existe : la série précédente est SIMULÉE, clairement identifiée.",
      calc: "Chaque mois simulé = le montant réel du mois × un multiplicateur déterministe ∈ [0,80 ; 1,20] (hachage stable de l'étiquette), arrondi à 500 DZD ; un mois réel à 0 reste 0.",
      status: "Mode démonstration uniquement — n'écrit jamais aucune donnée, jamais proposé quand la vraie année précédente existe.",
    },
    delta: {
      title: "Δ% mensuel",
      measures: "L'écart relatif du mois entre les deux années.",
      calc: "Par mois : round((actuel − précédent) ÷ précédent × 100) — affiché seulement si le précédent > 0.",
      formula: "\\Delta_m=\\operatorname{round}\\!\\left(\\frac{c_m-\\ell_m}{\\ell_m}\\times 100\\right)",
      vars: "$c_m$ = encaissé du mois $m$ cette année · $\\ell_m$ = le même mois l'année précédente · affiché seulement si $\\ell_m>0$ (jamais de $-100\\%$ fallacieux sur base nulle).",
    },
    totals: {
      title: "Totaux comparés",
      measures: "Les cumuls des deux années et l'écart global.",
      calc: "Σ des mois affichés par année ; Δ global = round((Σ actuel − Σ précédent) ÷ Σ précédent × 100).",
    },
  },
  aging: {
    card: {
      title: "Ancienneté du reste à payer",
      reading: "Lisez de gauche à droite : plus le retard est ancien, plus la relance mérite votre attention. Les montants regroupent les échéances en retard.",
      measures: "Reste à payer selon le retard (0–30, 31–60, 61–90, 91–180 ou plus de 180 jours).",
      calc: "Chaque tranche non soldée est classée selon le nombre de jours de retard.",
      formula: "V_{[a,b]}=\\sum_{i:\\ a\\le\\ell_i\\le b} R_i \\quad\\text{et}\\quad \\sum_{b} V_b = V_{\\text{OUTSTetING}}",
      vars: "$\\ell_i$ = jours de retard de la ligne $i$ · $R_i=\\max(0,\\ d_i-p_i-\\pi_i)$ = reste à payer · les 5 bandes : $[1{,}30]$, $[31{,}60]$, $[61{,}90]$, $[91{,}180]$, $>180$.", // (INV-4 — the zero-floored per-row remainder)
      status: "Les retards les plus anciens apparaissent à droite.",
    },
    b0_30: {
      title: "0–30 jours",
      measures: "Le montant en retard de moins d'un mois.",
      calc: "Reste à payer des lignes à 1–30 jours de retard — la couche la plus récupérable.", // (INV-4 — the zero-floored per-row remainder)
    },
    b31_60: {
      title: "31–60 jours",
      measures: "Le montant en retard d'un à deux mois.",
      calc: "Reste à payer des lignes à 31–60 jours de retard — relance active.",
    },
    b61_90: {
      title: "61–90 jours",
      measures: "Le montant en retard de deux à trois mois.",
      calc: "Reste à payer des lignes à 61–90 jours de retard.",
    },
    b91_180: {
      title: "91–180 jours",
      measures: "Le montant en retard de trois à six mois.",
      calc: "Reste à payer des lignes à 91–180 jours de retard — pression forte requise.",
    },
    b180plus: {
      title: "> 180 jours",
      measures: "Le montant au-delà de six mois de retard.",
      calc: "Reste à payer sur les tranches en retard de plus de 180 jours.",
    },
  },
  funnel: {
    card: {
      title: "Suivi du reste à payer",
      measures: "Familles avec un reste à payer, puis en retard, au-delà du seuil jaune et au seuil critique.",
      calc: "Pour chaque famille, le retard le plus long détermine le niveau de suivi selon les seuils configurés.", // (INV-4 — the zero-floored per-row remainder)
      formula: "F_k=\\left|\\left\\{f:\\ \\operatorname{triage}(f)\\ge k\\right\\}\\right|",
      vars: "$\\operatorname{triage}(f)$ = le pire niveau de la famille $f$ (reste à payer $>$ 0 $\\to$ en retard $\\to$ seuil jaune $\\to$ critique, bornes CONFIGURÉES) · les étages sont emboîtés : $F_{k+1}\\subseteq F_k$.",
      status: "Les libellés des étapes portent les seuils configurés (ex. « Retard 15-60 j ») : changer la configuration change l'entonnoir — la carte suit la même source que le Suivi par famille.",
    },
  },
  overview: {
    debt: {
      title: "Reste à payer annuel",
      measures: "Ce que les familles doivent encore sur l'année scolaire sélectionnée.",
      calc: "Σ du reste à payer (max(0, dû − payé − en attente)) sur les tranches non soldées de la fenêtre de facturation de l'année.", // (INV-4 — the zero-floored per-row remainder)
      formula: "E=\\sum_{i\\in A} \\max\\!\\left(0,\\ d_i-p_i-\\pi_i\\right)",
      vars: "$A$ = tranches non soldées de la fenêtre de facturation de l'année sélectionnée (1er sept → 1er sept suivant) · plancher zéro par ligne.", // (INV-4 — the zero-floored per-row remainder)
      status: "Le solde inclut les échéances futures. Relancez uniquement les montants en retard.",
    },
    students: {
      title: "Élèves",
      measures: "Dossiers de l’établissement, toutes années confondues.",
      calc: "Élèves et familles sont comptés séparément, hors dossiers supprimés.",
      status: "Une hausse peut refléter un import. Vérifiez les inscriptions avant de prévoir des places.",
    },
    revenue: {
      title: "Encaissements",
      measures: "Paiements validés sur la période choisie.",
      calc: "Somme des règlements de toutes catégories, hors remboursements et sommes en attente.",
      status: "La variation compare les deux derniers mois complets si le premier est positif. Vérifiez les dates de rentrée avant de conclure à une baisse.",
    },
    attendance: {
      title: "Présence du jour",
      measures: "Part des pointages du jour indiquant une présence.",
      formula: "100 \\times \\frac{P}{N}",
      vars: "P = présences et retards, N = pointages du jour.",
      calc: "Présences et retards divisés par tous les pointages du jour. Les élèves non pointés sont exclus.",
      status: "Un tiret signale une absence de relevés. Si le taux baisse, vérifiez les appels manquants puis les absences.",
    },
    coverage: {
      title: "Recouvrement annuel",
      measures: "Part des échéances de l’année scolaire déjà réglée, même si la période affichée est plus courte.",
      formula: "100 \\times \\frac{R}{F}",
      vars: "R = règlements plafonnés par échéance, F = total facturé.",
      calc: "Montants réglés plafonnés à chaque échéance, divisés par le total facturé. Les paiements en attente sont exclus.",
      status: "Une baisse peut venir de nouvelles factures. Vérifiez les retards avant toute relance.",
    },
    followUp: {
      title: "Relances prioritaires",
      measures: "Familles avec au moins une échéance passée et un solde positif sur l’année.",
      calc: "Chaque famille compte une fois. Les trois retards les plus anciens sont affichés avec leur montant échu, déduction faite des paiements en attente.",
      status: "Le seuil critique dépend des réglages. Ouvrez le dossier pour vérifier les derniers règlements avant de contacter la famille.",
    },
    alerts: {
      title: "Notifications",
      measures: "Toutes les alertes accessibles à votre compte, avant filtrage.",
      calc: "Chaque alerte compte une fois dans le total. Une alerte urgente peut aussi être non lue.",
      status: "Traitez les urgences en premier. Une alerte lue peut encore nécessiter une intervention.",
    },
    medianAge: {
      title: "Tranche d’âge médiane",
      measures: "Groupe qui contient le milieu de l’effectif d’âge connu.",
      calc: "On cumule les effectifs par âge croissant jusqu’à atteindre la moitié. Les âges inconnus sont exclus.",
      status: "La tranche inférieure est retenue en cas d’égalité. Vérifiez les dates manquantes avant de comparer.",
    },
  },
  rhythm: {
    card: {
      title: "Rythme opérationnel hebdomadaire",
      measures: "Le volume d'encaissements par jour de la semaine scolaire algérienne (Dimanche → Jeudi), empilé par méthode.",
      calc: "Σ des paiements (statut payé) groupés par jour de collectedAt et par méthode — le flux canonique, jamais de données synthétiques. Le jour est résolu dans le fuseau de l'école (Africa/Algiers), jamais en UTC brut.", // (T-502 — the timezone/attribution rule)
      status: "La semaine scolaire exclut Vendredi/Samedi ; un jour vide = aucun encaissement ce jour-là (état vide honnête). Les paiements importés du classeur Excel sont attribués à la période enregistrée de leur tranche (l'ETAT ne consigne pas de dates exactes par paiement) : les encaissements au guichet, eux, portent leur horodatage réel.", // (T-502 — the timezone/attribution rule)
    },
  },
  debtMeter: {
    card: {
      title: "Reste à payer après saisie",
      measures: "Le vert indique les paiements déjà effectués, l’orange les montants en attente, le bleu la saisie et le gris le reste à payer.",
      calc: "Le reste tient compte des chèques et virements en attente sur chaque tranche. Le crédit parent est affiché séparément.", // (ADR-010 — the canonical allocation derivation)
      status: "La couverture prévue ne confirme pas l’encaissement. Vérifiez tout excédent avant de valider.",
    },
  },
  pareto: {
    card: {
      title: "Pareto des familles débitrices",
      reading: "Les barres montrent les familles qui doivent le plus. La courbe additionne leurs parts de gauche à droite. Cliquez sur une famille pour ouvrir son dossier.",
      measures: "Part du reste à payer des premières familles, toutes années confondues.",
      calc: "Familles classées par reste à payer décroissant. La part cumulée divise le cumul par le total affiché.",
      status: "Si quelques familles concentrent les montants à payer, examinez leurs dossiers en priorité.",
    },
    cum: {
      title: "Courbe cumulée (%)",
      reading: "La courbe monte à chaque famille ajoutée. Si elle atteint vite 70 %, quelques familles portent déjà 70 % du montant de référence.",
      measures: "Part du reste à payer cumulée en descendant le classement.",
      calc: "Somme des montants jusqu’à cette ligne, divisée par le total affiché et multipliée par 100.",
      formula: "C_k=\\operatorname{round}\\!\\left(\\frac{\\sum_{j\\le k} r_j}{\\sum_{j} r_j}\\times 100\\right)",
      vars: "$r_j$ = reste à payer de la $j$-ième famille du classement décroissant · $C_k$ = part cumulée après $k$ familles · si $C_{20\\%}\\approx 80\\%$, le 80/20 s'applique.",
    },
    referenceMode: {
      title: "Population de référence des pourcentages",
      measures: "La base de calcul des pourcentages du Top 10 : l'ensemble du dataset complet, ou les 10 premiers seuls.",
      calc: "Mode « Tout le dataset » : valeur individuelle ÷ valeur TOTALE du dataset (le Top 10 n'est PAS normalisé à 100%). Mode « Top 10 » : valeur individuelle ÷ total des 10 seuls (les dix somment à 100% — la répartition interne).",
      status: "La sélection du Top 10 ne change JAMAIS quand on bascule le mode — seul le dénominateur change : d'abord les 10 premiers sont identifiés selon la métrique, puis on choisit ce à quoi leurs valeurs sont comparées.",
    },
  },
  payroll: {
    card: {
      title: "Coûts du Personnel — Réalisé vs Projeté",
      reading: "Distingue les salaires déjà versés des montants encore à financer. Une prévision n’est pas une dépense déjà payée.",
      measures: "La trajectoire des coûts salariaux (réalisé vs projection) et le besoin de financement mensuel.",
      calc: "La projection canonique (computePayrollForecast) — la MÊME que les pages Personnel et Finances : salaires actifs + charges, au fil des mois.", // (ADR-024 — the canonical payroll-forecast derivation)
      status: "Besoin de financement = l'écart entre la projection et l'encaissement attendu du mois.",
    },
    realized: {
      title: "Réalisé",
      measures: "Les coûts salariaux effectivement payés (historique).",
      calc: "Σ des paiements de salaires enregistrés (salaryPayments) par période.",
      formula: "C^{réel}_m=\\sum_{s\\in m} \\operatorname{montant}(s)",
      vars: "$s$ = paiements de salaires enregistrés de la période $m$ (historique réalisé).",
    },
    funding: {
      title: "Besoin de financement",
      measures: "Le trou de trésorerie projeté du mois (coûts projetés vs recettes attendues).",
      calc: "Projection du mois − encaissements attendus (la même convention que Finances).",
      formula: "B_m=C^{proj}_m-\\hat{E}_m",
      vars: "$C^{proj}_m$ = coûts salariaux projetés du mois (computePayrollForecast) · $\\hat{E}_m$ = encaissements attendus du mois · $B_m>0$ = besoin de financement.", // (ADR-024 — the canonical payroll-forecast derivation)
    },
  },
  console: {
    card: {
      title: "Console de requêtes opérationnelles",
      measures: "L'exploration nominative des profils de risque : recherche, filtres, tri, et la fiche 360° par élève.",
      calc: "Les profils sont l'objet partagé unique évalué une fois (jamais recalculé) ; la console filtre/trie ce même objet.",
      status: "Les compteurs de la barre de stats reflètent le filtre courant (dossiers, reste à payer cumulé, moyenne).",
    },
    stats: {
      title: "Barre de statistiques de la console",
      measures: "Dossiers filtrés, reste à payer cumulé de la sélection, moyenne de cohorte.",
      calc: "La moyenne exclut les élèves sans note. Le solde couvre toutes les années et compte chaque famille une seule fois, même pour plusieurs enfants. Vérifiez les échéances avant de relancer.",
    },
  },
  crossRisk: {
    card: {
      title: "Matrice croisée de risque",
      reading: "Chaque élève est classé selon son motif principal : difficultés cumulées, puis notes, puis absences, puis reste à payer. Ouvrez son dossier pour voir les autres difficultés.",
      measures: "Le croisement des axes de risque (pédagogie × assiduité, pédagogie × finances, etc.).",
      calc: "Croisement des indicateurs binaires du profil partagé (mêmes seuils que le radar).",
    },
  },
  pivot: {
    card: {
      title: "Matrice pivot pédagogique",
      reading: "Comparez les groupes à effectif comparable. Une grande case peut simplement correspondre à une classe plus nombreuse.",
      measures: "La distribution des moyennes par classe/niveau (le pivot pédagogique).",
      calc: "Agrégation des GPA des profils partagés par classe ; les classes vides sont omises (état vide honnête).",
    },
  },
  inspector: {
    referenceMode: {
      title: "Population de référence de l'inspection",
      measures: "Le dénominateur des pourcentages des contributeurs : le dataset complet ou les 10 premiers seuls.",
      calc: "Les deux bases sont pré-calculées par la résolution (shareOfTotalPct = montant ÷ valeur résolue ; shareOfTop10Pct = montant ÷ total des 10). Le contexte affiche le dénominateur, le Top 10 cumulé et le reste de la population.",
      status: "Basculer le mode ne relance JAMAIS la résolution — la sélection, les montants et le classement sont fixes ; seuls les pourcentages, le diagramme et les libellés suivent le mode choisi.",
    },
    card: {
      title: "Inspection directe / provenance des données",
      reading: "Ouvre les personnes et les enregistrements qui composent le chiffre. Un écart demande une vérification du périmètre avant toute correction.",
      measures: "Le lien vers l'inspecteur de données : la traçabilité de chaque chiffre jusqu'aux lignes sources.",
      calc: "Chaque déclencheur porte le domaine, la métrique et la valeur source ; l'inspecteur résout la lignée — lignes, définition, écarts.", // (T-389 — the data-lineage inspector)
      status: "« Écart » dans l'inspecteur = un écart de données réel, jamais définitionnel (les deux côtés partagent la dérivation).",
    },
  },
} as const;

/** The FR glossary tree (the reference — see the file header). */
export const STAT_TIPS_FR = FR;

/** The section-label metadata shape (the _meta entries). */
export interface StatsTipMeta {
  readonly reading: string;
  readonly details: string;
  readonly calculation: string;
  readonly measures: string;
  readonly calc: string;
  /** T-546 (UI-354): the formula-block section label. */
  readonly formula: string;
  /** T-546 (UI-354): the variables legend section label. */
  readonly vars: string;
  readonly status: string;
}

/** The glossary tree's shape — the compile-time lock for every locale. */
export type StatsTipDictionary = {
  readonly [K in keyof typeof FR]: K extends "_meta"
    ? StatsTipMeta
    : {
        readonly [E in keyof (typeof FR)[K]]: StatsTipEntry;
      };
};

/** The English glossary tree (the mandate's second language). */
