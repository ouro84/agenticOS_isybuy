/// <reference lib="dom" />
// Avatars d'iZy au choix (#83, ADR-0049) : préférence `avatar` (lecture défensive), rendu de chaque avatar dans les six
// états par la coquille commune (`figureView`, rendue par `react-dom/server`), onde et confettis, bonnet et sa table
// d'ancres par avatar, commandes de palette, câblage du menu d'iZy (lecture de la source : les .tsx ne se chargent pas
// sous `node --test`).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildCommands, matchCommands } from '../web/src/palette.ts';
import type { PaletteCommand } from '../web/src/palette.ts';
import { AVATAR_IDS, AVATAR_NAMES, DEFAULT_AVATAR, isAvatarId } from '../web/src/izy/avatar.ts';
import type { AvatarId } from '../web/src/izy/avatar.ts';
import { AVATAR_DRAWINGS } from '../web/src/izy/avatars/index.ts';
import { figureView } from '../web/src/izy/figureView.ts';
import type { FigureViewProps } from '../web/src/izy/figureView.ts';
import { HAT_ANCHORS } from '../web/src/izy/hat.ts';
import type { HatState } from '../web/src/izy/hat.ts';
import { createPrefsStore, DEFAULT_PREFS, parsePrefs, PREFS_KEY } from '../web/src/prefs.ts';
import type { BubbleLevel, Prefs, StorageEventTarget, StorageLike } from '../web/src/prefs.ts';

const STATES: readonly HatState[] = ['calme', 'travail', 'a_valider', 'inquiet', 'content', 'hors_ligne'];
const WEB = join(import.meta.dirname, '..', 'web', 'src');

class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failReads = false;
  getItem(key: string): string | null {
    if (this.failReads) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

class FakeWindow implements StorageEventTarget {
  readonly listeners = new Set<(event: { key: string | null }) => void>();
  addEventListener(_type: 'storage', listener: (event: { key: string | null }) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'storage', listener: (event: { key: string | null }) => void): void {
    this.listeners.delete(listener);
  }
  fire(key: string | null): void {
    for (const listener of this.listeners) listener({ key });
  }
}

describe('avatar.ts : les cinq avatars (D265, D269)', () => {
  it('cinq clés dans l’ordre d’affichage, le robot en premier et par défaut', () => {
    assert.deepEqual([...AVATAR_IDS], ['robot', 'renard', 'ours', 'claude', 'axolotl']);
    assert.equal(DEFAULT_AVATAR, 'robot');
  });
  it('noms affichés : Robot, Renard, Ours, Claude, Axolotl', () => {
    assert.deepEqual(AVATAR_IDS.map((id) => AVATAR_NAMES[id]), ['Robot', 'Renard', 'Ours', 'Claude', 'Axolotl']);
  });
  it('isAvatarId : vrai pour une clé connue, faux pour tout le reste', () => {
    for (const id of AVATAR_IDS) assert.equal(isAvatarId(id), true, id);
    for (const bad of ['', 'Robot', 'pieuvre', 'constructor', 'toString', null, undefined, 3, {}, ['robot']]) {
      assert.equal(isAvatarId(bad), false, String(bad));
    }
  });
});

describe('préférence `avatar` (lecture défensive)', () => {
  it('défaut : robot', () => {
    assert.equal(DEFAULT_PREFS.avatar, 'robot');
  });
  it('stockage absent (null, vide) ou JSON corrompu : robot', () => {
    assert.equal(parsePrefs(null).avatar, 'robot');
    assert.equal(parsePrefs(undefined).avatar, 'robot');
    assert.equal(parsePrefs('').avatar, 'robot');
    assert.equal(parsePrefs('{pas du json').avatar, 'robot');
  });
  it('JSON d’avant #83 (sans avatar) : robot, sans perdre les autres champs', () => {
    assert.deepEqual(parsePrefs('{"son":{"actif":true,"volume":0.6},"bulles":"importantes","saison":false}'), {
      son: { actif: true, volume: 0.6 },
      bulles: 'importantes',
      saison: false,
      avatar: 'robot',
    });
  });
  it('valeur inconnue ou au mauvais type : robot, les autres champs gardés', () => {
    for (const bad of ['"pieuvre"', '"Renard"', '""', '"__proto__"', '"toString"', '3', 'true', 'null', '["ours"]', '{"id":"ours"}']) {
      assert.deepEqual(parsePrefs(`{"bulles":"aucune","avatar":${bad}}`), { ...DEFAULT_PREFS, bulles: 'aucune', avatar: 'robot' }, bad);
    }
  });
  it('valeur connue gardée', () => {
    for (const id of AVATAR_IDS) assert.equal(parsePrefs(JSON.stringify({ avatar: id })).avatar, id);
  });
  it('localStorage qui lève à la lecture : robot', () => {
    const storage = new FakeStorage();
    storage.data.set(PREFS_KEY, '{"avatar":"ours"}');
    storage.failReads = true;
    assert.equal(createPrefsStore({ storage, target: null }).get().avatar, 'robot');
  });
  it('pas de stockage du tout : robot, et le choix tient en mémoire', () => {
    const store = createPrefsStore({ storage: null, target: null });
    assert.equal(store.get().avatar, 'robot');
    store.set({ avatar: 'axolotl' });
    assert.equal(store.get().avatar, 'axolotl');
  });
  it('set({ avatar }) écrit le champ et prévient une fois ; valeur identique ou inconnue sans effet', () => {
    const storage = new FakeStorage();
    const store = createPrefsStore({ storage, target: null });
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.set({ avatar: 'renard' });
    assert.equal(calls, 1);
    assert.equal(JSON.parse(storage.data.get(PREFS_KEY)!).avatar, 'renard');
    store.set({ avatar: 'renard' });
    store.set({ avatar: 'pieuvre' as AvatarId });
    assert.equal(calls, 1);
    assert.equal(store.get().avatar, 'renard');
  });
  it('un autre onglet qui ne change que l’avatar prévient les abonnés', () => {
    const storage = new FakeStorage();
    const target = new FakeWindow();
    const store = createPrefsStore({ storage, target });
    let calls = 0;
    store.subscribe(() => (calls += 1));
    storage.data.set(PREFS_KEY, JSON.stringify({ ...DEFAULT_PREFS, avatar: 'claude' }));
    target.fire(PREFS_KEY);
    assert.equal(calls, 1);
    assert.equal(store.get().avatar, 'claude');
  });
});

const render = (props: Partial<FigureViewProps> & { avatar: AvatarId; state: HatState }): string =>
  renderToStaticMarkup(figureView({ hat: false, blinking: false, size: '88px', ...props }));

describe('figureView : chaque avatar dans les six états', () => {
  for (const avatar of AVATAR_IDS) {
    for (const state of STATES) {
      it(`${avatar} · ${state} : racine, yeux et membres de l’état, onde et douze confettis`, () => {
        const html = render({ avatar, state });
        assert.match(html, new RegExp(`data-avatar="${avatar}"`));
        assert.match(html, new RegExp(`data-izy="${state}"`));
        assert.match(html, new RegExp(`class="iz-eyes iz-eyes--${state}"`), 'yeux de l’état');
        assert.match(html, new RegExp(`class="iz-arms iz-arms--${state}"`), 'membres de l’état');
        assert.match(html, /class="iz-body"/);
        assert.match(html, /class="izy-figure__ring"/, 'onde');
        assert.equal(html.match(/<i /g)?.length, 12, 'douze confettis');
      });
    }
  }

  it('pastilles communes dans chaque avatar : goutte, « ! », bulle, prise, « z », étincelles', () => {
    for (const avatar of AVATAR_IDS) {
      const html = render({ avatar, state: 'calme' });
      for (const cls of ['iz-sweat', 'iz-alert', 'iz-ask', 'iz-plug', 'iz-zzz', 'iz-spark']) assert.match(html, new RegExp(`class="${cls}"`), `${avatar} : ${cls}`);
    }
  });

  it('tablette de l’outil dans chaque avatar, avec le nom de l’outil', () => {
    for (const avatar of AVATAR_IDS) {
      const html = render({ avatar, state: 'travail', tool: 'jira' });
      assert.match(html, /class="iz-tablet"/, avatar);
      assert.match(html, />jira</, avatar);
    }
  });

  it('bonnet : présent avec `hat`, dernier enfant du corps, posé à l’ancre de l’avatar ; absent sinon', () => {
    for (const avatar of AVATAR_IDS) {
      for (const state of STATES) {
        const anchor = AVATAR_DRAWINGS[avatar].hat[state];
        const html = render({ avatar, state, hat: true });
        assert.match(html, /data-hat=""/, `${avatar} ${state}`);
        assert.match(html, /<g class="iz-hat"[^>]*>/, `${avatar} ${state}`);
        for (const part of [`--hat-x:${anchor.x}px`, `--hat-y:${anchor.y}px`, `--hat-a:${anchor.angle}deg`, `--hat-s:${anchor.scale ?? 1}`]) {
          assert.ok(html.includes(part), `${avatar} ${state} : ${part}`);
        }
        const body = html.slice(html.indexOf('class="iz-body"'));
        assert.ok(body.indexOf('class="iz-hat"') < body.indexOf('class="iz-sweat"'), `${avatar} : bonnet sous les pastilles`);
        assert.doesNotMatch(render({ avatar, state, hat: false }), /iz-hat/, `${avatar} ${state} sans bonnet`);
      }
    }
  });

  it('libellé : role="img" et aria-label ; sans libellé, décoratif', () => {
    assert.match(render({ avatar: 'ours', state: 'calme', label: 'iZy, calme' }), /role="img" aria-label="iZy, calme"/);
    assert.match(render({ avatar: 'ours', state: 'calme' }), /aria-hidden="true"/);
  });

  it('pastille de statut : posée avec son statut, absente sans `mark`', () => {
    assert.match(render({ avatar: 'claude', state: 'a_valider', mark: 'A_VALIDER' }), /class="iz-mark" data-status="A_VALIDER"/);
    assert.doesNotMatch(render({ avatar: 'claude', state: 'a_valider' }), /iz-mark/);
  });

  it('clignement : data-blink posé seulement quand `blinking`', () => {
    assert.match(render({ avatar: 'axolotl', state: 'calme', blinking: true }), /data-blink=""/);
    assert.doesNotMatch(render({ avatar: 'axolotl', state: 'calme' }), /data-blink/);
  });

  it('le robot garde son dessin : balisage d’avant #83 dans les six états, avec et sans bonnet ni outil', () => {
    // Fixture tirée de l'ancien `IzyFigure.tsx` ; seuls ajouts attendus : `data-avatar` et le groupe des « z » (masqué).
    const before = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'izy', 'robot-avant-83.json'), 'utf8')) as Record<string, string>;
    assert.equal(Object.keys(before).length, 24);
    for (const [key, html] of Object.entries(before)) {
      const [state, hat, tool] = key.split('|') as [HatState, string, string];
      const now = renderToStaticMarkup(
        figureView({ avatar: 'robot', state, hat: hat === 'bonnet', tool: tool === 'jira' ? 'jira' : undefined, label: 'iZy', size: '88px', blinking: false }),
      )
        .replace(' data-avatar="robot"', '')
        .replace(/<g class="iz-zzz">.*?<\/g>/, '');
      assert.equal(now, html, key);
    }
  });
});

describe('bonnet : une table d’ancres complète par avatar (ADR-0035 § 9)', () => {
  it('le robot garde HAT_ANCHORS', () => {
    assert.equal(AVATAR_DRAWINGS.robot.hat, HAT_ANCHORS);
  });
  for (const avatar of AVATAR_IDS) {
    it(`${avatar} : six états, nombres finis, échelle positive, inquiet pas plus haut que calme, hors ligne droit`, () => {
      const table = AVATAR_DRAWINGS[avatar].hat;
      assert.deepEqual(Object.keys(table).sort(), [...STATES].sort());
      for (const state of STATES) {
        const a = table[state];
        for (const value of [a.x, a.y, a.angle, a.scale ?? 1]) assert.ok(Number.isFinite(value), `${state} : ${value}`);
        assert.ok((a.scale ?? 1) > 0, state);
      }
      assert.ok(table.inquiet.y >= table.calme.y);
      assert.equal(table.hors_ligne.angle, 0);
    });
  }
});

describe('dessins des avatars : aucune couleur en dur (jetons seulement)', () => {
  const dir = join(WEB, 'izy', 'avatars');
  const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
  it('un module par avatar, plus l’index', () => {
    assert.deepEqual(files.sort(), [...AVATAR_IDS.map((id) => `${id}.ts`), 'index.ts'].sort());
  });
  for (const name of files) {
    it(`${name} : ni hexadécimal, ni oklch, ni rgb, ni hsl`, () => {
      const source = readFileSync(join(dir, name), 'utf8').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b|oklch\(|rgba?\(|hsla?\(/);
    });
  }
});

describe('avatars.css', () => {
  const css = readFileSync(join(WEB, 'izy', 'avatars.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('Claude ne penche jamais (D268) : aucune rotation dans ses règles', () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].includes("data-avatar='claude'"));
    assert.ok(rules.length > 0);
    for (const rule of rules) assert.doesNotMatch(rule[2], /rotate/, rule[1].trim());
  });
  it('les « z » ne se montrent que hors ligne, la prise est masquée hors ligne pour les animaux (D267)', () => {
    assert.match(css, /\.izy-figure \.iz-zzz\s*\{\s*display:\s*none;?\s*\}/);
    assert.match(css, /\.izy-figure:not\(\[data-avatar='robot'\]\)\[data-izy='hors_ligne'\] \.iz-zzz\s*\{\s*display:\s*inline;?\s*\}/);
    assert.match(css, /\.izy-figure:not\(\[data-avatar='robot'\]\)\[data-izy='hors_ligne'\] \.iz-plug\s*\{\s*display:\s*none;?\s*\}/);
  });
  it('mouvement réduit : le corps des animaux change de pose sans transition', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    assert.match(block, /\.iz-body\s*\{\s*transition:\s*none;?\s*\}/);
  });
});

describe('palette : une commande par avatar (D264, D269)', () => {
  function recorder() {
    const calls: Array<[string, unknown]> = [];
    return {
      calls,
      actions: {
        setSound: (actif: boolean) => calls.push(['sound', actif]),
        setBubbles: (level: BubbleLevel) => calls.push(['bubbles', level]),
        setSeason: (saison: boolean) => calls.push(['season', saison]),
        setAvatar: (avatar: AvatarId) => calls.push(['avatar', avatar]),
      },
    };
  }
  const prefs = (avatar: AvatarId): Prefs => ({ ...DEFAULT_PREFS, avatar });
  const avatars = (list: PaletteCommand[]): PaletteCommand[] => list.filter((c) => c.id.startsWith('cmd:avatar:'));

  it('cinq commandes, dans l’ordre d’AVATAR_IDS, libellé « Avatar d’iZy : <nom> »', () => {
    const list = avatars(buildCommands(prefs('robot'), recorder().actions));
    assert.deepEqual(list.map((c) => c.id), AVATAR_IDS.map((id) => `cmd:avatar:${id}`));
    assert.deepEqual(list.map((c) => c.label), ['Avatar d’iZy : Robot', 'Avatar d’iZy : Renard', 'Avatar d’iZy : Ours', 'Avatar d’iZy : Claude', 'Avatar d’iZy : Axolotl']);
  });
  it('l’avatar choisi est marqué « actuel », les autres disent les traits qu’iZy prendra', () => {
    const list = avatars(buildCommands(prefs('ours'), recorder().actions));
    assert.deepEqual(list.map((c) => c.current), [false, false, true, false, false]);
    assert.deepEqual(list.map((c) => c.meta), [
      'iZy prend les traits du robot',
      'iZy prend les traits du renard',
      'iZy a les traits de l’ours',
      'iZy prend les traits de Claude',
      'iZy prend les traits de l’axolotl',
    ]);
  });
  it('`run` appelle setAvatar avec la clé de la commande, et rien d’autre', () => {
    const { actions, calls } = recorder();
    avatars(buildCommands(prefs('robot'), actions)).find((c) => c.id === 'cmd:avatar:axolotl')!.run();
    assert.deepEqual(calls, [['avatar', 'axolotl']]);
  });
  it('après les bulles, avant le thème', () => {
    const ids = buildCommands(prefs('robot'), recorder().actions, { choice: null, scheme: 'light', setTheme: () => undefined }).map((c) => c.id);
    assert.ok(ids.indexOf('cmd:avatar:robot') > ids.indexOf('cmd:bulles:aucune'));
    assert.ok(ids.indexOf('cmd:avatar:axolotl') < ids.indexOf('cmd:theme'));
  });
  it('la recherche les retrouve par « avatar », « apparence » ou le nom, sans accent ni casse', () => {
    const list = buildCommands(prefs('robot'), recorder().actions);
    assert.equal(avatars(matchCommands(list, 'avatar')).length, 5);
    assert.equal(avatars(matchCommands(list, 'apparence')).length, 5);
    assert.equal(avatars(matchCommands(list, 'préférences')).length, 5);
    assert.deepEqual(matchCommands(list, 'avatar ours').map((c) => c.id), ['cmd:avatar:ours']);
    assert.deepEqual(matchCommands(list, 'CLAUDE').map((c) => c.id), ['cmd:avatar:claude']);
  });
});

describe('menu d’iZy : groupe « Avatar » (lecture de la source, D263, D269)', () => {
  const tsx = readFileSync(join(WEB, 'izy', 'IzyMenu.tsx'), 'utf8');
  it('le groupe « Avatar » vient avant « Bulles »', () => {
    const avatar = tsx.indexOf('>Avatar</legend>');
    const bulles = tsx.indexOf('>Bulles</legend>');
    assert.ok(avatar > 0 && bulles > 0 && avatar < bulles);
  });
  it('parcourt AVATAR_IDS, radios natifs nommés, appelle setAvatar, nom en libellé accessible et infobulle', () => {
    assert.match(tsx, /AVATAR_IDS\.map\(/);
    assert.match(tsx, /name=\{`\$\{name\}-avatar`\}/);
    assert.match(tsx, /onChange=\{\(\) => setAvatar\(/);
    assert.match(tsx, /aria-label=\{AVATAR_NAMES\[/);
    assert.match(tsx, /title=\{AVATAR_NAMES\[/);
  });
  it('vignette : l’avatar dessiné, état calme, forcé, sans texte visible', () => {
    assert.match(tsx, /<IzyFigure[^>]*avatar=\{id\}[^>]*state="calme"|<IzyFigure[^>]*state="calme"[^>]*avatar=\{id\}/);
  });
  it('le focus d’ouverture reste sur « Bulles »', () => {
    const avatarGroup = tsx.slice(tsx.indexOf('>Avatar</legend>'), tsx.indexOf('>Bulles</legend>'));
    assert.doesNotMatch(avatarGroup, /ref=\{/);
  });
});
