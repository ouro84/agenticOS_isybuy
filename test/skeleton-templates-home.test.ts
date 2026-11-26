// Squelettes de l'accueil, de la boîte et de la to-do (#78, lot 4) : un gabarit n'invente aucune classe de mise en
// page, et les écrans passent bien par la zone de squelette.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { HOME_TEMPLATES, hasTodoProvider } from '../web/src/skeletons/homeTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (rel: string): string => readFileSync(join(WEB, rel), 'utf8');
const css = readdirSync(WEB)
  .filter((f) => f.endsWith('.css'))
  .map((f) => read(f).replace(/\/\*[\s\S]*?\*\//g, ''))
  .join('\n');
const hasSelector = (name: string): boolean => new RegExp(`\\.${name.replace(/[-_]/g, '\\$&')}(?![\\w-])`).test(css);

describe("gabarits de l'accueil : classes de mise en page", () => {
  for (const [id, template] of Object.entries(HOME_TEMPLATES)) {
    it(`${id} : chaque classe existe comme sélecteur d'une feuille de style`, () => {
      assert.ok(template.classes.length > 0);
      for (const name of template.classes) assert.ok(hasSelector(name), `.${name} absente de web/src/*.css`);
    });
  }

  it("le fichier de gabarits n'emploie que des classes déclarées", () => {
    const source = read('components/skeletons/HomeSkeletons.tsx');
    const declared = new Set<string>(Object.values(HOME_TEMPLATES).flatMap((t) => t.classes));
    const used = [...source.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/));
    assert.ok(used.length > 0);
    for (const name of used) assert.ok(declared.has(name) || name.startsWith('panel'), `classe « ${name} » non déclarée dans HOME_TEMPLATES`);
  });
});

describe('zone facultative : la to-do suit le registre (D173, D174)', () => {
  it('registre pas encore lu : pas de squelette', () => assert.equal(hasTodoProvider(undefined), false));
  it('aucune action ne fournit la to-do : pas de squelette', () => assert.equal(hasTodoProvider([{}, { providesTodo: false }]), false));
  it('une action la fournit : squelette', () => assert.equal(hasTodoProvider([{}, { providesTodo: true }]), true));
  it('un ancien serveur sans le champ : pas de squelette', () => assert.equal(hasTodoProvider([{}, { providesTodo: undefined }]), false));
});

describe('écrans du lot : le texte « Chargement » devient un squelette', () => {
  const screens: Array<[string, string]> = [
    ['components/HomeInbox.tsx', 'Chargement de la boîte'],
    ['components/HomeSubjects.tsx', ''],
    ['components/HomeTodo.tsx', ''],
    ['components/TodoSection.tsx', ''],
  ];
  for (const [file, oldText] of screens) {
    it(`${file} passe par SkeletonZone`, () => {
      const source = read(file);
      assert.match(source, /<SkeletonZone\b/);
      assert.match(source, /isWaiting\(/);
      if (oldText) assert.ok(!source.includes(oldText), `« ${oldText} » est encore là`);
    });
  }

  it('la to-do ne pose un squelette que si le registre a une action qui la fournit (D174)', () => {
    for (const file of ['components/HomeTodo.tsx', 'components/TodoSection.tsx']) {
      assert.ok(!/zoneWasPresent|rememberZone|sessionStorage/.test(read(file)), `${file} garde la mémoire de session`);
    }
  });

  it('aucune requête /api/actions de plus : l’accueil passe le registre en prop, /sujets ne le lit que pendant l’attente', () => {
    const home = read('components/HomeTodo.tsx');
    assert.ok(!home.includes('useActions'), 'HomeTodo relit les actions');
    assert.ok(home.includes('{ provided }: { provided: boolean }'));
    assert.ok(read('components/InboxView.tsx').includes('<HomeTodo provided={hasTodoProvider(actions.data?.items)} />'));
    const section = read('components/TodoSection.tsx');
    assert.ok(section.includes('useActions(firstLoad)'));
    assert.ok(section.includes('hasTodoProvider('));
  });

  it('sans attente ni to-do disponible, la zone ne rend rien (ni boîte vide, ni case de grille)', () => {
    for (const file of ['components/HomeTodo.tsx', 'components/TodoSection.tsx']) {
      assert.ok(read(file).includes('if (!waiting && !(data && data.available)) return null;'), file);
    }
  });
});

describe('polish #78 : échec de la boîte et libellé lecteur d’écran', () => {
  it('la boîte de l’accueil en échec n’affiche pas de squelette (D140)', () => {
    assert.match(read('components/HomeInbox.tsx'), /isWaiting\(items === null, items, failed \? true : null/);
    assert.match(read('components/InboxView.tsx'), /failed=\{error !== null\}/);
  });

  it('la zone dit « Chargement » + libellé : le libellé porte son « de » (pas de « de de »)', () => {
    assert.ok(read('components/Skeleton.tsx').includes('Chargement ${label}'));
    assert.ok(!read('components/Skeleton.tsx').includes('Chargement de ${label}'));
  });
});
