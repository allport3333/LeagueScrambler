'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../../portfolio');
const files = [];
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
}
walk(root);
const pages = files.filter(file => file.endsWith('.html'));
for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, ids.length, `Duplicate ID in ${page}`);
  assert.match(html, /<html lang="en">/, `Missing language in ${page}`);
  assert.match(html, /name="viewport"/, `Missing viewport in ${page}`);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, `Expected one heading in ${page}`);
  for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const url = new URL(match[1], 'https://example.test/' + path.relative(root, page).split(path.sep).join('/'));
    if (url.origin !== 'https://example.test') continue;
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    assert.ok(target.startsWith(root + path.sep), `Link escapes site in ${page}`);
    assert.ok(fs.existsSync(target), `Missing local target ${match[1]} in ${page}`);
    if (url.hash && target.endsWith('.html')) {
      const destination = fs.readFileSync(target, 'utf8');
      assert.ok(destination.includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"'), `Missing fragment ${match[1]} in ${page}`);
    }
  }
}
for (const file of files.filter(file => file.endsWith('.js'))) {
  new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
}
console.log(`Portfolio checks passed: ${pages.length} HTML pages, local links, anchors, unique IDs, and script syntax.`);
