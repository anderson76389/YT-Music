import { expect, test } from '@playwright/test';
import { parse } from 'node-html-parser';

test('HTML parser preserves grouped and scoped selectors after dependency upgrades', () => {
  const page = parse(
    '<main><a href="/watch?v=1">Track</a><a href="/help">Help</a></main><footer><a href="/watch?v=2">Other</a></footer>',
  );
  const matches = page.querySelectorAll('main > a[href^="/watch"], main > button');
  expect(matches.map((item) => item.text)).toEqual(['Track']);
});
