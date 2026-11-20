# v2, passe C : plus de bordure d'accent sur un élément arrondi (contrôle impeccable « border-accent-on-rounded »).
import pathlib, re
p = pathlib.Path(__file__).parent / "v2.template.html"
s = p.read_text(encoding="utf-8")

def sub1(a, b):
    global s
    n = s.count(a)
    if n != 1:
        raise SystemExit(f"MISS {n}: {a[:90]!r}")
    s = s.replace(a, b)

# Prochain passage (accueil) : pastille pleine au lieu d'un anneau d'accent
sub1('.wp.next .dot{ border-color: var(--acc); }', '.wp.next .dot{ background: var(--acc); border-color: transparent; }')
sub1('.wp.next .dot::after{ content:""; width: 8px; height: 8px; border-radius: 50%; background: var(--acc); }',
     '.wp.next .dot::after{ content:""; width: 8px; height: 8px; border-radius: 50%; background: var(--panel); }')
# Carte des passages : repère plein
sub1('.track .lnext i{ width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--acc); background: var(--panel); }',
     '.track .lnext i{ width: 18px; height: 18px; border-radius: 50%; background: radial-gradient(circle, var(--panel) 0 3px, var(--acc) 3.5px); }')
sub1('.lg-next{ width: 12px; height: 12px; border-radius: 50%; border: 3px solid var(--acc); display:inline-block; }',
     '.lg-next{ width: 12px; height: 12px; border-radius: 50%; background: radial-gradient(circle, var(--panel) 0 2px, var(--acc) 2.5px); display:inline-block; }')
# Règles v1 devenues inutiles, qui posaient une bordure d'accent sur des coins arrondis
s = re.sub(r'\n\.act\[aria-pressed="true"\]\{[^}]*\}', "", s)
s = re.sub(r'\n\.fchip\[aria-pressed="true"\]\{[^}]*\}', "", s)
# Onglet courant : trait d'accent sur un bas d'onglet droit
sub1('.tab[aria-current="page"]{ color: var(--ink); background: var(--panel-2); box-shadow: inset 0 -2px 0 var(--acc); border-radius: 8px 8px 4px 4px; }',
     '.tab[aria-current="page"]{ color: var(--ink); background: var(--panel-2); box-shadow: inset 0 -2px 0 var(--acc); border-radius: 8px 8px 0 0; }')
# Sélection dans le panneau de commandes : fond seul, pas de cadre d'accent
sub1('.sw[aria-pressed="true"]{ background: var(--acc-soft); box-shadow: inset 0 0 0 2px var(--acc); }',
     '.sw[aria-pressed="true"]{ background: var(--acc-soft); }\n.sw[aria-pressed="true"] .sw-t{ color: var(--ink); font-weight: 720; }')
# Relevé : jour courant marqué par la couleur, filet neutre
sub1('.rcol.today .rday{ color: var(--acc); border-top: 2px solid var(--acc); }', '.rcol.today .rday{ color: var(--acc); background: var(--acc-soft); border-radius: 4px; }')

p.write_text(s, encoding="utf-8")
print("passe C ok")
