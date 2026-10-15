import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { readNewLines } from '../src/server/tail.ts';
import type { TailLine } from '../src/server/tail.ts';

let dir: string;
let counter = 0;

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenticos-tail-'));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function file(content: string | Buffer = ''): string {
  const target = path.join(dir, `t${counter++}.jsonl`);
  writeFileSync(target, content);
  return target;
}

/** Lit tout ce qui est disponible, appel après appel, comme le ferait le hub. */
function drain(target: string, offset = 0, maxBytes?: number): { lines: TailLine[]; offset: number; calls: number } {
  const lines: TailLine[] = [];
  let calls = 0;
  for (;;) {
    const result = readNewLines(target, offset, maxBytes);
    calls += 1;
    assert.equal(result.error, undefined);
    lines.push(...result.lines);
    offset = result.offset;
    if (!result.more) return { lines, offset, calls };
    assert.ok(calls < 10_000, 'la lecture doit avancer');
  }
}

/**
 * Ouvre le fichier en exclusif (FileShare.None) depuis PowerShell : réussit seulement si aucun autre descripteur n'est ouvert.
 * Rend `release` une fois le verrou pris, ou null si l'ouverture a échoué.
 */
async function lockExclusive(target: string): Promise<{ release: () => Promise<void> } | null> {
  const script = `$f = [System.IO.File]::Open('${target.replace(/'/g, "''")}', 'Open', 'ReadWrite', 'None'); Write-Output locked; [Console]::In.ReadLine() | Out-Null; $f.Close()`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['pipe', 'pipe', 'pipe'] });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const locked = await new Promise<boolean>((resolve) => {
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      if (out.includes('locked')) resolve(true);
    });
    child.once('exit', () => resolve(false));
  });
  if (!locked) return null;
  return {
    release: async () => {
      child.stdin.end('\n');
      await exited;
    },
  };
}

describe('readNewLines', () => {
  it('rend les lignes complètes avec leur offset de départ', () => {
    const target = file('{"a":1}\n{"b":2}\r\n\n{"c":3}\n');
    const result = readNewLines(target, 0);
    assert.deepEqual(result.lines, [
      { text: '{"a":1}', o: 0 },
      { text: '{"b":2}', o: 8 },
      { text: '', o: 17 },
      { text: '{"c":3}', o: 18 },
    ]);
    assert.equal(result.offset, 26);
    assert.equal(result.reset, false);
    assert.equal(result.more, false);
    assert.equal(result.skipped, 0);
  });

  it('ne consomme pas une ligne incomplète', () => {
    const target = file('{"a":1}\n{"b":');
    const first = readNewLines(target, 0);
    assert.deepEqual(first.lines.map((line) => line.text), ['{"a":1}']);
    assert.equal(first.offset, 8);
    assert.equal(first.more, false);

    const again = readNewLines(target, first.offset);
    assert.deepEqual(again.lines, []);
    assert.equal(again.offset, 8);
    assert.equal(again.reset, false);

    appendFileSync(target, '2}\n');
    const last = readNewLines(target, again.offset);
    assert.deepEqual(last.lines, [{ text: '{"b":2}', o: 8 }]);
    assert.equal(last.offset, 16);
  });

  for (const [label, char] of [['é (2 octets)', 'é'], ['😀 (4 octets)', '😀']] as const) {
    it(`ne coupe jamais un caractère ${label} écrit octet par octet`, () => {
      const line = JSON.stringify({ line: `avant ${char} après ${char}` }) + '\n';
      const bytes = Buffer.from(line + line, 'utf8');
      const target = file();
      const seen: TailLine[] = [];
      let offset = 0;
      for (const byte of bytes) {
        appendFileSync(target, Buffer.from([byte]));
        const result = readNewLines(target, offset);
        assert.equal(result.reset, false);
        for (const got of result.lines) assert.ok(!got.text.includes('�'), 'aucun caractère de remplacement');
        seen.push(...result.lines);
        offset = result.offset;
      }
      assert.deepEqual(seen.map((got) => got.text), [line.slice(0, -1), line.slice(0, -1)]);
      assert.equal(seen[1]!.o, Buffer.byteLength(line));
      assert.equal(offset, bytes.length);
    });
  }

  it('rend entière une ligne plus longue que la fenêtre', () => {
    const long = JSON.stringify({ blob: 'x'.repeat(300 * 1024) });
    const target = file(`{"a":1}\n${long}\n{"b":2}\n`);
    const first = readNewLines(target, 0);
    assert.deepEqual(first.lines.map((line) => line.text), ['{"a":1}']);
    assert.equal(first.more, true);

    const second = readNewLines(target, first.offset);
    assert.equal(second.lines.length, 1);
    assert.equal(second.lines[0]!.text, long);
    assert.equal(second.lines[0]!.o, 8);
    assert.equal(second.more, true);

    const third = readNewLines(target, second.offset);
    assert.deepEqual(third.lines.map((line) => line.text), ['{"b":2}']);
    assert.equal(third.more, false);
  });

  it('ne bloque pas sur une longue ligne encore incomplète', () => {
    const target = file(`{"a":1}\n${'y'.repeat(300 * 1024)}`);
    const first = readNewLines(target, 0);
    assert.equal(first.offset, 8);
    assert.equal(first.more, false);
    const second = readNewLines(target, first.offset);
    assert.deepEqual(second.lines, []);
    assert.equal(second.offset, 8);
    appendFileSync(target, '\n');
    const third = readNewLines(target, second.offset);
    assert.equal(third.lines.length, 1);
    assert.equal(third.offset, 8 + 300 * 1024 + 1);
  });

  it('lit un arriéré de 3 Mo par fenêtres bornées, sans perte ni doublon', () => {
    const parts: string[] = [];
    let size = 0;
    for (let n = 0; size < 3 * 1024 * 1024; n += 1) {
      const line = JSON.stringify({ n, text: `ligne ${n} — ${'é😀a'.repeat(n % 97)}` });
      parts.push(line);
      size += Buffer.byteLength(line) + 1;
    }
    const content = parts.join('\n') + '\n';
    const target = file(content);
    const maxBytes = 256 * 1024;
    let offset = 0;
    let calls = 0;
    const lines: TailLine[] = [];
    for (;;) {
      const result = readNewLines(target, offset, maxBytes);
      calls += 1;
      assert.ok(result.offset - offset <= maxBytes, 'une fenêtre ne dépasse pas maxBytes');
      lines.push(...result.lines);
      offset = result.offset;
      if (!result.more) break;
    }
    assert.ok(calls >= 12, `au moins 12 fenêtres (${calls})`);
    assert.equal(lines.map((line) => line.text + '\n').join(''), content);
    assert.equal(new Set(lines.map((line) => line.o)).size, lines.length);
    assert.equal(offset, Buffer.byteLength(content));
    const bytes = Buffer.from(content);
    for (const line of lines.slice(-50)) assert.equal(bytes.subarray(line.o, line.o + Buffer.byteLength(line.text)).toString(), line.text);
  });

  it('signale more tant qu’il reste une ligne complète, pas pour un reste incomplet', () => {
    const target = file('aaaa\nbbbb\ncccc\ndd');
    const first = readNewLines(target, 0, 6);
    assert.deepEqual(first.lines.map((line) => line.text), ['aaaa']);
    assert.equal(first.more, true);
    const { lines, offset } = drain(target, first.offset, 6);
    assert.deepEqual(lines.map((line) => line.text), ['bbbb', 'cccc']);
    assert.equal(offset, 15);
  });

  it('repart de 0 quand le fichier a été tronqué', () => {
    const target = file('{"a":1}\n{"b":2}\n');
    const first = readNewLines(target, 0);
    truncateSync(target, 0);
    writeFileSync(target, '{"c":3}\n');
    const result = readNewLines(target, first.offset);
    assert.equal(result.reset, true);
    assert.deepEqual(result.lines, [{ text: '{"c":3}', o: 0 }]);
    assert.equal(result.offset, 8);
  });

  it('repart de 0 quand l’offset ne suit pas un saut de ligne', () => {
    const target = file('{"a":1}\n{"b":2}\n');
    const result = readNewLines(target, 3);
    assert.equal(result.reset, true);
    assert.deepEqual(result.lines.map((line) => line.o), [0, 8]);
    assert.equal(result.offset, 16);
  });

  it('traite un offset négatif ou non entier comme un reset', () => {
    const target = file('{"a":1}\n');
    for (const offset of [-1, 1.5, Number.NaN]) {
      const result = readNewLines(target, offset);
      assert.equal(result.reset, true);
      assert.equal(result.offset, 8);
    }
  });

  it('rend missing pour un fichier absent, offset inchangé, sans lever', () => {
    const result = readNewLines(path.join(dir, 'absent.jsonl'), 42);
    assert.equal(result.missing, true);
    assert.equal(result.offset, 42);
    assert.equal(result.reset, false);
    assert.equal(result.more, false);
    assert.deepEqual(result.lines, []);
    assert.ok(result.error);
  });

  it('saute une ligne de plus de 16 Mo et avance au-delà', () => {
    const huge = Buffer.alloc(16 * 1024 * 1024 + 10, 0x61);
    const target = file(Buffer.concat([Buffer.from('{"a":1}\n'), huge, Buffer.from('\n{"b":2}\n')]));
    const { lines, offset } = drain(target);
    assert.deepEqual(lines.map((line) => line.text), ['{"a":1}', '{"b":2}']);
    assert.equal(offset, 8 + huge.length + 1 + 8);
    const second = readNewLines(target, 8);
    assert.equal(second.skipped, 1);
    assert.equal(second.offset, 8 + huge.length + 1);
  });

  it('ne garde aucun descripteur ouvert : verrou exclusif et suppression possibles juste après', { skip: process.platform !== 'win32' }, async () => {
    const sub = mkdtempSync(path.join(dir, 'run-'));
    const target = path.join(sub, 'transcript.jsonl');
    writeFileSync(target, '{"a":1}\n{"b":');
    readNewLines(target, 0);
    readNewLines(target, 3);
    readNewLines(path.join(sub, 'absent.jsonl'), 0);
    const lock = await lockExclusive(target);
    assert.ok(lock, 'aucun autre descripteur ne doit tenir le fichier');
    await lock.release();
    rmSync(sub, { recursive: true });
  });

  it('EBUSY à l’ouverture : offset inchangé, pas de reset, erreur rendue', { skip: process.platform !== 'win32' }, async () => {
    const target = file('{"a":1}\n{"b":2}\n');
    const lock = await lockExclusive(target);
    assert.ok(lock);
    try {
      const result = readNewLines(target, 8);
      assert.equal(result.error, 'EBUSY');
      assert.equal(result.offset, 8);
      assert.equal(result.reset, false);
      assert.equal(result.more, false);
      assert.deepEqual(result.lines, []);
    } finally {
      await lock.release();
    }
    const retry = readNewLines(target, 8);
    assert.deepEqual(retry.lines, [{ text: '{"b":2}', o: 8 }]);
  });

  it('lit la même chose qu’une lecture complète du fichier de fixture', () => {
    const fixture = path.join(import.meta.dirname, 'fixtures', 'transcripts', 'audit-60.jsonl');
    const content = readFileSync(fixture, 'utf8');
    const { lines, offset } = drain(fixture);
    assert.equal(lines.length, 60);
    assert.equal(lines.map((line) => line.text + '\n').join(''), content);
    assert.equal(offset, Buffer.byteLength(content));
  });
});
