"""Index exact words and identifier parts, never the underlying record or sentence."""
from collections import Counter
import csv
from pathlib import Path
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
groups = {
    'payment': 'payment paiement encaissement encaisser régler règlement versement collect collection clearance paid encaissé',
    'balance': 'debt dette créance encours impayé outstanding balance solde overdue retard dû receivable',
    'schedule': 'installment instalment tranche échéance échéancier schedule deadline mensualité',
    'billing': 'facture reçu receipt invoice frais fee charge remise discount réduction',
    'people': 'étudiant élève apprenant student pupil enfant parent responsable tuteur guardian foyer famille family household',
    'staff': 'staff employee personnel employé salarié teacher enseignant professeur instituteur',
    'school': 'class classe groupe group niveau level grade note résultat bulletin report évaluation examen',
    'registration': 'enrollment enrolment inscription admission réinscription registration candidature application',
    'attendance': 'attendance assiduité présence absence retard late pointage',
    'work': 'homework assignment devoir exercice tâche task',
    'comms': 'message notification alerte rappel reminder alert annonce announcement',
    'review': 'audit diagnostic validation approbation approval review contrôle vérification',
}
# Arabic forms are listed explicitly rather than applying French/English plurals.
arabic = 'دفعة دفع دفعات مدفوعات تسديد تحصيل قسط أقساط رصيد مستحق باقي متبقي متبقية دين ديون متأخر متأخرات تلميذ تلاميذ طالب طلاب ولي أسرة عائلة قسم فوج تسجيل غياب تأخر أستاذ معلم واجب واجبات إشعار'.split()
words = set(arabic) | {'ال' + word for word in arabic}
for terms in groups.values():
    for term in terms.split():
        for variant in (term, term+'s'):
            words.add(variant)
token = re.compile(r'[^\W\d_]+')
camel = re.compile(r'(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])')
writer = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
writer.writerow(['app','layer','file','terms (word=count@first_line)'])
coverage = Counter()
# Pass two optional Git revisions to compare a baseline with the current worktrees.
if len(sys.argv) not in (2, 4):
    sys.exit('usage: terminology-scan.py WEBSITE_PATH [DESKTOP_REF WEBSITE_REF]')
extensions = {
    '.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.mts', '.cts', '.vue', '.html',
    '.sql', '.py', '.css', '.json', '.yaml', '.yml', '.sh', '.kt', '.toml', '.cmd',
    '.webmanifest', '.svg', '.xml', '.graphql', '.plpgsql',
}
for name, repo in [('desktop',root), ('portal',Path(sys.argv[1]).resolve())]:
    ref = sys.argv[2 if name == 'desktop' else 3] if len(sys.argv)==4 else None
    command = ['git','ls-tree','-rz','--name-only',ref] if ref else ['git','ls-files','-z']
    files = subprocess.check_output(command,cwd=repo).decode().split('\0')
    changed = set(subprocess.check_output(['git','diff','--name-only','-z',ref],cwd=repo).decode().split('\0')) if ref else set()
    for path in files:
        f = repo / path
        if f.suffix.lower() not in extensions or f.name.endswith('lock.json'):
            continue
        layer = ('test' if re.search(r'(^|/)(tests?|__tests__|e2e)/|\.(test|spec)\.',path)
                 else 'sql' if f.suffix=='.sql'
                 else 'reference' if '/scripts/i18n/' in path or '/i18n/gen/' in path
                 else 'ui' if '/i18n/' in path or f.suffix in ('.jsx','.tsx','.vue','.html','.css') or '/ui/' in path
                 else 'logic' if '/src/' in '/'+path or '/functions/' in path or '/electron/' in '/'+path
                 else 'other')
        counts, first = Counter(), {}
        if ref and path in changed:
            content = subprocess.check_output(['git','show',ref+':'+path],cwd=repo).decode(errors='replace')
        else:
            content = f.read_text(errors='replace')
        for n,line in enumerate(content.splitlines(),1):
            for word in token.findall(camel.sub(' ',line).lower()):
                if word in words:
                    counts[word]+=1
                    first.setdefault(word,n)
        coverage[name, layer] += 1
        if counts:
            writer.writerow([name,layer,path,' '.join(f'{word}={counts[word]}@{first[word]}' for word in sorted(counts))])
print('Files examined by app and layer', sorted(coverage.items()), file=sys.stderr)
