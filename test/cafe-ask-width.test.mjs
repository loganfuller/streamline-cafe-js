// How wide Ask's icon is beside Settings, Shots and Sleep under the dial-in
// column (docs/cafe/DESIGN.md, "Ask").
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { askWidth, wordButtonWidth, ASK_NARROW_PX, ASK_WIDE_PX } from '../src/cafe/ask-width.js';

const ROW = 386;
const GAP = 6;

test('as wide as the dial-in\'s + and − buttons, where the words keep their size beside it', () => {
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [80, 62, 66] }), ASK_WIDE_PX);
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [103] }), ASK_WIDE_PX, 'just room for it');
});

test('narrower, by what the longest word needs, where the words need more of the row', () => {
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [104, 62, 66] }), 56);
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [104.5] }), 54, 'in whole pixels, rounded down');
});

test('never under its narrow width, where a language needs more than the row leaves', () => {
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [118, 70, 90] }), ASK_NARROW_PX);
    assert.equal(askWidth({ row: ROW, gap: GAP, needed: [400] }), ASK_NARROW_PX);
});

test('a word\'s button holds it where Streamline\'s fit, predicting from the word at its CSS size and rounding down, gives it 15 px', () => {
    assert.equal(wordButtonWidth({ atStart: 120, atFloor: 89, start: 20, chrome: 11 }), 101, 'the prediction needs 90 px, a px more than the word at 15');
    assert.equal(wordButtonWidth({ atStart: 116, atFloor: 89, start: 20, chrome: 11 }), 100, 'the word at 15 needs more than the prediction');
});
