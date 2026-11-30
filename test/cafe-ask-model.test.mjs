// Ask: the Conversation the dialog shows, folded from the answer to `ask`, the
// pieces pushed on `answers` and the Conversation read through the plugin; and
// the line each refusal and each failure is said with (docs/cafe/DESIGN.md,
// "Ask").
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    MAX_QUESTION_LENGTH, MAX_CONVERSATION_QUESTIONS, ASK_PHRASES, initialAsk, resume, asking, asked, refused, piece, read, askView,
    askBody, languageTag, questionToSend, againQuestion, isRunning, isFull, runningId, failureLine, countLine,
} from '../src/cafe/ask-model.js';

const Q = 'question-1';
const Q2 = 'question-2';
const C = 'conversation-1';
const push = (number, fields, questionId = Q) => ({ questionId, number, ...fields });
const text = (number, words, questionId) => push(number, { piece: 'text', text: words }, questionId);
const step = (number, code, questionId) => push(number, { piece: 'step', step: code }, questionId);
const end = (number, ended = 'finished', reason, questionId) => push(number, { piece: 'end', ended, ...(reason ? { reason } : {}) }, questionId);
const fold = (state, ...pushes) => pushes.reduce((now, pushed) => piece(now, pushed).state, state);
const begun = (question = 'Why are my shots fast?') => asked(asking(initialAsk(), question), { questionId: Q, conversationId: C });
const answered = () => fold(begun(), text(1, 'Grind **finer**.'), end(2));
const last = state => askView(state).turns.at(-1);

test('a Question is shown as it is sent, thinking, before the plugin has answered', () => {
    const state = asking(initialAsk(), 'Why are my shots fast?');
    const view = askView(state);
    assert.equal(view.fresh, false);
    assert.equal(view.running, true);
    assert.equal(view.runningId, null, 'nothing to stop until its id is known');
    assert.deepEqual(view.turns.map(({ key, ...turn }) => turn), [{ question: 'Why are my shots fast?', answer: '', line: ASK_PHRASES.thinking, mark: null, failure: null, again: false }]);
    assert.equal(state.conversationId, null);
});

test('the answer to ask names the Question and its Conversation', () => {
    const state = begun();
    assert.equal(state.conversationId, C);
    assert.equal(runningId(state), Q);
    assert.equal(last(state).line, ASK_PHRASES.thinking);
});

test('a step says what is being looked at, and text takes its place as it arrives', () => {
    let state = fold(begun(), step(1, 'shots'));
    assert.equal(last(state).line, 'Looking at the shots…');
    state = fold(state, text(2, 'Both ran '), text(3, '**fast**.'));
    assert.deepEqual([last(state).answer, last(state).line], ['Both ran **fast**.', null]);
    state = fold(state, step(4, 'batches'));
    assert.deepEqual([last(state).answer, last(state).line], ['Both ran **fast**.', 'Looking at the bean batches…'], 'a step under the text written so far');
    state = fold(state, text(5, ' Grind finer.'), end(6));
    assert.deepEqual(last(state), { key: last(state).key, question: 'Why are my shots fast?', answer: 'Both ran **fast**. Grind finer.', line: null, mark: null, failure: null, again: false });
    assert.equal(isRunning(state), false);
});

test('every step code has its line, and one this skin does not know leaves the line as it was', () => {
    for (const code of ['locations', 'library', 'batches', 'machines', 'activity', 'settings', 'shots', 'steam', 'simulation']) {
        const line = last(fold(begun(), step(1, code))).line;
        assert.equal(line, ASK_PHRASES[`step-${code}`], code);
        assert.match(line, /…$/);
    }
    const state = fold(begun(), step(1, 'shots'), step(2, 'a later release\'s'));
    assert.equal(last(state).line, 'Looking at the shots…');
    assert.equal(state.turns[0].lastPiece, 2, 'and it is still counted');
});

test('a piece this skin does not know is counted and shows nothing', () => {
    const state = fold(begun(), push(1, { piece: 'chart' }), text(2, 'Hello'));
    assert.equal(last(state).answer, 'Hello');
});

test('an answer stopped is marked, with what was written kept', () => {
    const state = fold(begun(), text(1, 'Both ran'), end(2, 'stopped'));
    assert.deepEqual([last(state).answer, last(state).mark, last(state).failure, last(state).again], ['Both ran', ASK_PHRASES.stopped, null, false]);
});

test('an answer that failed says why, keeps what was written, and offers to ask again', () => {
    const lines = {
        providerError: 'The answer couldn\'t be written. Try again in a moment.',
        providerDeclined: 'The assistant declined to answer this. Try asking it another way.',
        timeLimit: 'The question took too long to answer.',
        incomplete: 'The question couldn\'t be answered.',
        interrupted: 'The question couldn\'t be answered.',
        serverError: 'The question couldn\'t be answered.',
        'a later release\'s': 'The question couldn\'t be answered.',
    };
    for (const [reason, line] of Object.entries(lines)) {
        const state = fold(begun(), text(1, 'Both ran'), end(2, 'failed', reason));
        assert.deepEqual([last(state).answer, last(state).failure, last(state).again, last(state).mark], ['Both ran', line, true, null], reason);
        assert.equal(againQuestion(state), 'Why are my shots fast?');
    }
    const unknown = fold(begun(), end(1, 'a later release\'s ending'));
    assert.equal(last(unknown).failure, 'The question couldn\'t be answered.', 'an ending this skin does not know is not finished');
});

test('each refusal of ask has its line, and Ask again re-sends the same Question', () => {
    const lines = {
        unreachable: 'Decent Sync can\'t be reached',
        questionsNotOffered: 'Questions aren\'t offered on this machine.',
        captureOnly: 'Questions aren\'t offered on this machine.',
        hardwareMismatch: 'Questions aren\'t offered on this machine.',
        serverTooOld: 'Questions aren\'t offered on this machine.',
        tooManyQuestions: 'This machine has asked too many questions this hour. Try again later.',
        questionInFlight: 'Another question from this machine is still being answered.',
        questionTooLong: 'The question couldn\'t be answered.',
        invalidRequest: 'The question couldn\'t be answered.',
    };
    for (const [code, line] of Object.entries(lines)) {
        const state = refused(asking(initialAsk(), 'Why?'), code);
        assert.deepEqual([last(state).failure, last(state).again, isRunning(state)], [line, true, false], code);
        assert.equal(failureLine(code), line);
        assert.equal(againQuestion(state), 'Why?');
        const again = asking(state, againQuestion(state));
        assert.deepEqual(askView(again).turns.map(turn => [turn.question, turn.failure]), [['Why?', null]], `${code}: the refused one gives way to the one asked again`);
    }
});

test('the line for every failure is a phrase the translations test knows', () => {
    const phrases = new Set(Object.values(ASK_PHRASES));
    for (const code of ['unreachable', 'questionsNotOffered', 'tooManyQuestions', 'questionInFlight', 'providerError', 'providerDeclined', 'timeLimit', 'conversationFull', 'anything else']) {
        assert.ok(phrases.has(failureLine(code)), code);
    }
});

test('a follow-up is asked in the same Conversation, and the dialog shows all of it', () => {
    let state = asking(answered(), 'That was better but still sour.');
    assert.equal(state.conversationId, C);
    state = fold(asked(state, { questionId: Q2, conversationId: C }), text(1, 'One more step.', Q2), end(2, 'finished', undefined, Q2));
    assert.deepEqual(askView(state).turns.map(turn => [turn.question, turn.answer]), [['Why are my shots fast?', 'Grind **finer**.'], ['That was better but still sour.', 'One more step.']]);
    assert.equal(askView(state).running, false);
});

test('a refused follow-up keeps the Conversation, and a Question typed in its place takes its place', () => {
    const state = refused(asking(answered(), 'And the yield?'), 'tooManyQuestions');
    assert.equal(state.conversationId, C);
    assert.deepEqual(askView(state).turns.map(turn => [turn.question, turn.again]), [['Why are my shots fast?', false], ['And the yield?', true]]);
    assert.deepEqual(askView(asking(state, 'Something else')).turns.map(turn => turn.question), ['Why are my shots fast?', 'Something else']);
});

test('pieces that arrive before the answer to ask are kept for it, and another Question\'s are dropped', () => {
    let state = asking(initialAsk(), 'Why?');
    state = fold(state, step(1, 'shots'), text(2, 'Both'), text(3, ' someone else\'s', 'another-question'));
    assert.equal(last(state).answer, '', 'not shown until ask has named the Question');
    state = asked(state, { questionId: Q, conversationId: C });
    assert.deepEqual([last(state).answer, state.turns[0].lastPiece, state.early], ['Both', 2, []]);
    assert.equal(piece(answered(), text(1, 'Someone else\'s', 'another-question')).state.turns.length, 1, 'a piece of a Question the page did not ask is dropped');
});

test('pieces of a Question refused as unreachable, which the server may still answer, are dropped', () => {
    let state = fold(asking(initialAsk(), 'Why?'), text(1, 'Both'));
    state = refused(state, 'unreachable');
    assert.deepEqual(state.early, []);
    const after = piece(state, text(2, ' ran'));
    assert.equal(after.state, state);
    assert.equal(after.gap, false);
});

test('a piece heard twice, or out of its turn, is folded once', () => {
    const state = fold(begun(), text(1, 'Both'), text(1, 'Both'), text(2, ' ran'));
    assert.equal(last(state).answer, 'Both ran');
    assert.equal(piece(state, text(2, ' ran')).gap, false);
});

test('a gap in piece numbers says to read the Conversation again, and the piece past it waits', () => {
    const heard = fold(begun(), text(1, 'Both'));
    const { state, gap } = piece(heard, text(3, ' fast.'));
    assert.equal(gap, true);
    assert.equal(last(state).answer, 'Both', 'nothing is added out of place');
    // The server had written down as far as piece 2.
    const caught = read(state, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both ran', ended: null, lastPiece: 2, askedAt: '2026-11-29T15:04:05.123Z' }] });
    assert.deepEqual([last(caught).answer, caught.turns[0].lastPiece, caught.turns[0].held], ['Both ran fast.', 3, []], 'the text piece numbered after it is added to the answer read');
    assert.equal(piece(caught, end(4)).gap, false);
});

test('a read that holds less than was heard changes nothing, and one that holds more is taken', () => {
    const heard = fold(begun(), text(1, 'Both'), text(2, ' ran'), text(3, ' fast.'));
    const behind = read(heard, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both', ended: null, lastPiece: 1 }] });
    assert.equal(last(behind).answer, 'Both ran fast.');
    const ahead = read(heard, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both ran fast. Grind', ended: null, lastPiece: 4 }] });
    assert.deepEqual([last(ahead).answer, ahead.turns[0].lastPiece], ['Both ran fast. Grind', 4]);
    assert.equal(piece(ahead, text(4, ' Grind')).state.turns[0].answer, 'Both ran fast. Grind', 'a piece the answer read already holds is dropped');
    assert.equal(piece(ahead, text(5, ' finer.')).state.turns[0].answer, 'Both ran fast. Grind finer.');
});

test('a read shows an answer that ended while the page was not listening, whole', () => {
    const heard = fold(begun(), text(1, 'Both'));
    const done = read(heard, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both ran fast. Grind finer.', ended: 'finished', lastPiece: 9 }] });
    assert.deepEqual([last(done).answer, last(done).line, isRunning(done)], ['Both ran fast. Grind finer.', null, false]);
    const failed = read(heard, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both', ended: 'failed', reason: 'timeLimit', lastPiece: 2 }] });
    assert.deepEqual([last(failed).answer, last(failed).failure, last(failed).again], ['Both', 'The question took too long to answer.', true]);
    const stopped = read(heard, { conversationId: C, questions: [{ questionId: Q, question: 'Why are my shots fast?', answer: 'Both', ended: 'stopped', lastPiece: 2 }] });
    assert.equal(last(stopped).mark, ASK_PHRASES.stopped);
});

test('a Conversation kept from before the page loaded is shown from its id alone', () => {
    const kept = resume(C);
    assert.deepEqual([kept.conversationId, askView(kept).fresh], [C, true]);
    const shown = read(kept, { conversationId: C, questions: [
        { questionId: Q, question: 'Why are my shots fast?', answer: 'Grind **finer**.', ended: 'finished', lastPiece: 3 },
        { questionId: Q2, question: 'Still sour.', answer: 'One more', ended: null, lastPiece: 2 },
    ] });
    assert.deepEqual(askView(shown).turns.map(turn => [turn.question, turn.answer]), [['Why are my shots fast?', 'Grind **finer**.'], ['Still sour.', 'One more']]);
    assert.equal(runningId(shown), Q2, 'one still being written goes on arriving');
    assert.equal(piece(shown, text(3, ' step.', Q2)).state.turns[1].answer, 'One more step.');
    assert.deepEqual(new Set(shown.turns.map(turn => turn.key)).size, 2, 'each with a key of its own');
});

test('a read of another Conversation than the one shown is dropped', () => {
    const state = answered();
    assert.equal(read(state, { conversationId: 'another', questions: [] }), state);
    assert.equal(read(state, null), state);
    assert.equal(read(initialAsk(), { conversationId: C, questions: [{ questionId: Q, question: 'Old', answer: 'Old', ended: 'finished', lastPiece: 1 }] }).turns.length, 0, 'as after New question');
});

test('a read while ask has not answered leaves the Question being asked to that answer', () => {
    const waiting = asking(answered(), 'Still sour.');
    const mid = read(waiting, { conversationId: C, questions: [
        { questionId: Q, question: 'Why are my shots fast?', answer: 'Grind **finer**.', ended: 'finished', lastPiece: 2 },
        { questionId: Q2, question: 'Still sour.', answer: '', ended: null, lastPiece: 0 },
    ] });
    assert.deepEqual(mid.turns.map(turn => [turn.id, turn.asking]), [[Q, false], [null, true]]);
    assert.deepEqual(asked(mid, { questionId: Q2, conversationId: C }).turns.map(turn => turn.id), [Q, Q2]);
});

test('a read begun before a follow-up was taken keeps the follow-up as it was heard', () => {
    const following = fold(asked(asking(answered(), 'Still sour.'), { questionId: Q2, conversationId: C }), text(1, 'One more', Q2));
    const stale = read(following, { conversationId: C, questions: [
        { questionId: Q, question: 'Why are my shots fast?', answer: 'Grind **finer**.', ended: 'finished', lastPiece: 2 },
    ] });
    assert.deepEqual(askView(stale).turns.map(turn => [turn.question, turn.answer]), [['Why are my shots fast?', 'Grind **finer**.'], ['Still sour.', 'One more']]);
    assert.equal(runningId(stale), Q2, 'and it goes on arriving');
    assert.equal(piece(stale, text(2, ' step.', Q2)).state.turns[1].answer, 'One more step.');
});

test('a Question refused as unreachable that the server kept after all is shown once', () => {
    const state = refused(asking(answered(), 'Still sour.'), 'unreachable');
    const shown = read(state, { conversationId: C, questions: [
        { questionId: Q, question: 'Why are my shots fast?', answer: 'Grind **finer**.', ended: 'finished', lastPiece: 2 },
        { questionId: Q2, question: 'Still sour.', answer: 'One more step.', ended: 'finished', lastPiece: 2 },
    ] });
    assert.deepEqual(askView(shown).turns.map(turn => [turn.question, turn.answer, turn.failure]), [['Why are my shots fast?', 'Grind **finer**.', null], ['Still sour.', 'One more step.', null]]);
});

test('a Question refused for a reason that says it was not kept stays, though an earlier one read has its words', () => {
    const state = refused(asking(resume(C), 'Why are my shots fast?'), 'tooManyQuestions');
    const shown = read(state, { conversationId: C, questions: [
        { questionId: Q, question: 'Why are my shots fast?', answer: 'Grind **finer**.', ended: 'finished', lastPiece: 2 },
    ] });
    assert.deepEqual(askView(shown).turns.map(turn => [turn.question, turn.answer, turn.failure, turn.again]), [
        ['Why are my shots fast?', 'Grind **finer**.', null, false],
        ['Why are my shots fast?', '', 'This machine has asked too many questions this hour. Try again later.', true],
    ]);
});

test('a Conversation is full at ten Questions, or when the server says so', () => {
    const questions = Array.from({ length: MAX_CONVERSATION_QUESTIONS }, (unused, index) => ({ questionId: `q-${index}`, question: `Question ${index}`, answer: 'Answer', ended: 'finished', lastPiece: 2 }));
    const nine = read(resume(C), { conversationId: C, questions: questions.slice(0, 9) });
    assert.deepEqual([isFull(nine), askView(nine).full], [false, false]);
    const ten = read(resume(C), { conversationId: C, questions });
    assert.deepEqual([isFull(ten), askView(ten).full], [true, true]);
    const tenth = asked(asking(read(resume(C), { conversationId: C, questions: questions.slice(0, 9) }), 'Question 9'), { questionId: 'q-9', conversationId: C });
    assert.deepEqual([isFull(tenth), askView(tenth).full, askView(tenth).runningId], [true, false, 'q-9'], 'the tenth answer can be stopped while it is written');
    assert.equal(askView(fold(tenth, end(1, 'finished', undefined, 'q-9'))).full, true);
    const told = refused(asking(answered(), 'One more?'), 'conversationFull');
    assert.equal(askView(told).full, true);
    assert.deepEqual([last(told).failure, last(told).again], ['This conversation is full.', false], 'Ask again would be refused again: New question is offered');
    const failedLast = read(resume(C), { conversationId: C, questions: [...questions.slice(0, 9), { questionId: 'q-9', question: 'Question 9', answer: '', ended: 'failed', reason: 'providerError', lastPiece: 1 }] });
    assert.equal(last(failedLast).again, false, 'nor is a failed tenth asked again into a full Conversation');
});

test('a Conversation the server no longer holds is not asked into again', () => {
    const state = refused(asking(answered(), 'Still sour.'), 'noSuchConversation');
    assert.equal(state.conversationId, null);
    assert.deepEqual(askView(state).turns.map(turn => [turn.question, turn.failure, turn.again]), [['Still sour.', 'The question couldn\'t be answered.', true]], 'its Questions go with it');
    const full = refused(asking(read(resume(C), { conversationId: C, questions: Array.from({ length: 9 }, (unused, index) => ({ questionId: `q-${index}`, question: `Question ${index}`, answer: 'Answer', ended: 'finished', lastPiece: 2 })) }), 'Question 9'), 'noSuchConversation');
    const again = fold(asked(asking(full, 'Question 9'), { questionId: Q, conversationId: 'conversation-2' }), text(1, 'Answer'), end(2));
    assert.deepEqual([again.turns.length, isFull(again)], [1, false], 'nor are they counted in the one that starts after it');
});

test('only the last Question is asked again, and only when nothing runs', () => {
    const failed = fold(begun(), end(1, 'failed', 'providerError'));
    const next = asking(failed, 'Another');
    assert.deepEqual(askView(next).turns.map(turn => turn.again), [false, false]);
    assert.equal(againQuestion(next), null);
    assert.equal(againQuestion(answered()), null, 'a finished answer is not asked again');
    assert.equal(againQuestion(initialAsk()), null);
});

test('what ask is sent: the Question, the language, and the barista, Shot and Conversation where there is one', () => {
    assert.deepEqual(askBody({ question: '  Why?  ', language: 'en', barista: '', shotId: null, conversationId: null }), { question: 'Why?', language: 'en' });
    assert.deepEqual(askBody({ question: 'Why?', language: 'zh-hans', barista: ' Sam ', shotId: 'shot-9', conversationId: C }), { question: 'Why?', language: 'zh-Hans', barista: 'Sam', shot: 'shot-9', conversation: C });
    assert.deepEqual(askBody({ question: 'Why?', language: 'de', barista: undefined, shotId: 12, conversationId: undefined }), { question: 'Why?', language: 'de', shot: '12' });
});

test('the tablet\'s language is sent as a tag the plugin takes', () => {
    const tags = { en: 'en', fr: 'fr', 'de-ch': 'de-CH', 'zh-hans': 'zh-Hans', 'zh-hant': 'zh-Hant', kr: 'ko', arb: 'ar', heb: 'he', no: 'nb', 'jp-unfinished': 'ja', 'de-oe unfinished': 'de-AT', 'pl-unfinished': 'pl' };
    for (const [code, tag] of Object.entries(tags)) assert.equal(languageTag(code), tag, code);
    assert.equal(languageTag(undefined), 'en');
    assert.equal(languageTag('not a tag!'), 'en');
});

test('a Question is at most 1,000 characters, and the field\'s count says so', () => {
    assert.equal(MAX_QUESTION_LENGTH, 1000);
    assert.equal(questionToSend('   '), null);
    assert.equal(questionToSend('  Why?\n'), 'Why?');
    assert.equal(questionToSend('a'.repeat(1000)).length, 1000);
    assert.equal(questionToSend('a'.repeat(1001)), null);
    assert.deepEqual(countLine(''), { text: '0 / 1000', atLimit: false });
    assert.deepEqual(countLine('a'.repeat(999), count => count.toLocaleString('en-US')), { text: '999 / 1,000', atLimit: false });
    assert.deepEqual(countLine('a'.repeat(1000), count => count.toLocaleString('en-US')), { text: '1,000 / 1,000', atLimit: true });
});

test('what is pushed that is no piece is dropped', () => {
    const state = begun();
    for (const pushed of [null, 'text', {}, { questionId: Q }, { questionId: Q, number: 0, piece: 'text', text: 'x' }, { questionId: Q, number: 1.5, piece: 'text', text: 'x' }, { questionId: Q, number: 1 }]) {
        assert.equal(piece(state, pushed).state, state);
    }
});
