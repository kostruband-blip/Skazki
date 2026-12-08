const test = require('node:test');
const assert = require('node:assert/strict');
const {formatChildName, capitalizeSentences} = require('../text-utils');
test('capitalizes names on all supported alphabets without lowercasing the rest', () => {
  assert.equal(formatChildName(' маша '), 'Маша');
  assert.equal(formatChildName('марія-анна'), 'Марія-Анна');
  assert.equal(formatChildName('mia McDonald'), 'Mia McDonald');
  assert.equal(formatChildName(''), '');
});
test('capitalizes sentence and paragraph starts without changing names inside sentences', () => {
  assert.equal(capitalizeSentences('малыш и лисёнок. зайчонок помог. «маша пришла!»\nїжачок улыбнулся.'), 'Малыш и лисёнок. Зайчонок помог. «Маша пришла!»\nЇжачок улыбнулся.');
  assert.equal(capitalizeSentences('Mia met a fox. the fox waved.'), 'Mia met a fox. The fox waved.');
});
