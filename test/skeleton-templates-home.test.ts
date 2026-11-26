// Squelettes de l'accueil, de la boîte et de la to-do (#78, lot 4) : un gabarit n'invente aucune classe de mise en
// page, et les écrans passent bien par la zone de squelette.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { HOME_TEMPLATES, rememberZone, zoneWasPresent } from '../web/src/skeletons/homeTemplates.ts';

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

describe('zone facultative : mémoire de session (D173)', () => {
  const memory = (): Pick<Storage, 'getItem' | 'setItem'> => {
    const map = new Map<string, string>();
    return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
  };

  it('inconnue : pas de squelette', () => assert.equal(zoneWasPresent('todo', memory()), false));
  it('présente à la lecture précédente : squelette', () => {
    const store = memory();
    rememberZone('todo', true, store);
    assert.equal(zoneWasPresent('todo', store), true);
  });
  it('absente à la dernière lecture : plus de squelette', () => {
    const store = memory();
    rememberZone('todo', true, store);
    rememberZone('todo', false, store);
    assert.equal(zoneWasPresent('todo', store), false);
  });
  it('un stockage qui lève ne casse rien', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('bloqué');
      },
      setItem: (): void => {
        throw new Error('bloqué');
      },
    };
    assert.doesNotThrow(() => rememberZone('todo', true, broken));
    assert.equal(zoneWasPresent('todo', broken), false);
  });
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

  it('les zones facultatives (to-do) ne posent un squelette que si la zone est connue', () => {
    for (const file of ['components/HomeTodo.tsx', 'components/TodoSection.tsx']) {
      const source = read(file);
      assert.match(source, /zoneWasPresent\('todo'\)/);
      assert.match(source, /rememberZone\('todo'/);
    }
  });
});
