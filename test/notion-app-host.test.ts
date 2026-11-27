// URL rendue par Notion à la création d'une page (preuve réelle de #38, 27 novembre 2026) : hôte app.notion.com.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { notionUrlProblem } from '../src/subjects/link-notion.ts';
import { notionCandidates } from '../src/subjects/notion-link.ts';

const CREATED = 'https://app.notion.com/p/425dd216ce3781f299f0cf04b77903a2?pvs=204';

describe('hôte app.notion.com', () => {
  it('sujet lier accepte l’URL rendue par Notion à la création', () => {
    assert.equal(notionUrlProblem(CREATED), null);
  });

  it('la candidate est retenue depuis un CR, même en mode strict', () => {
    const report = `Page créée. URL : ${CREATED}`;
    assert.deepEqual(notionCandidates(report, { strict: true }).length, 1);
  });

  it('un hôte voisin reste refusé', () => {
    assert.notEqual(notionUrlProblem('https://app.notion.com.evil.example/p/425dd216ce3781f299f0cf04b77903a2'), null);
    assert.notEqual(notionUrlProblem('https://notion.com/p/425dd216ce3781f299f0cf04b77903a2'), null);
  });
});
