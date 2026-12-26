import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ENGINES } from '../src/search';

const html = readFileSync('index.html', 'utf8');
const engines = ENGINES.map(({ id, name }) => [id, name]);

it('offers every search engine under the search box', () => {
  const found = [...html.matchAll(/name="engine" value="(\w+)" \/><span>(\w+)</g)].map(([, id, name]) => [id, name]);
  expect(found).toEqual(engines);
});

it('offers every search engine in settings', () => {
  const found = [...html.matchAll(/<option value="(\w+)">(\w+)</g)].map(([, id, name]) => [id, name]);
  expect(found).toEqual(engines);
});

it('has every element the page looks up', () => {
  const ids = new Set([...html.matchAll(/ id="([\w-]+)"/g)].map(([, id]) => id));
  const source = readFileSync('src/ui/page.ts', 'utf8') + readFileSync('src/ui/settings.ts', 'utf8');
  const used = [...source.matchAll(/(?:byId|cloneTemplate|onClick|onSubmit)(?:<\w+>)?\('([\w-]+)'/g)].map(([, id]) => id);
  expect(used.length).toBeGreaterThan(40);
  expect(used.filter((id) => !ids.has(id))).toEqual([]);
});
