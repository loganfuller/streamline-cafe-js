// Ask: a barista's Questions to Decent Sync's built-in assistant, and what the
// dialog shows of them (docs/cafe/DESIGN.md, "Ask"). No browser global is
// touched.
//
// A Conversation is a Question and its follow-ups. The page keeps its id and
// nothing else: what is shown is folded here from the answer to `ask`, the
// pieces pushed on the plugin's `answers` socket, and the Conversation as the
// server holds it, read again whenever a piece may have been missed. The
// contract is "Asking a Question" in Decent Sync's page for a Skin's author.

/** The most characters a Question holds, as the plugin counts them. */
export const MAX_QUESTION_LENGTH = 1000;
/** The most Questions a Conversation holds. */
export const MAX_CONVERSATION_QUESTIONS = 10;
/** How long a running Question may send no piece before its Conversation is read again. */
export const REREAD_MS = 5000;
/** How often a gap in the pieces may have the Conversation read again, as the server writes an answer down about once a second. */
export const CATCH_UP_MS = 1000;

const STEPS = {
    locations: 'Looking at the locations…',
    library: 'Looking at the library…',
    batches: 'Looking at the bean batches…',
    machines: 'Looking at the machine…',
    activity: 'Looking at how the machine was used…',
    settings: 'Looking at the machine\'s settings…',
    shots: 'Looking at the shots…',
    steam: 'Looking at the steam records…',
    simulation: 'Simulating a profile…',
};

const UNREACHABLE = 'Decent Sync can\'t be reached';
const NOT_OFFERED = 'Questions aren\'t offered on this machine.';
const UNANSWERED = 'The question couldn\'t be answered.';
const FULL = 'This conversation is full.';

// A refusal of `ask`, or the reason a Question failed, to the line that says so.
// Any other, a later release's among them, is said as unanswered.
const FAILURES = {
    unreachable: UNREACHABLE,
    serverTooOld: NOT_OFFERED,
    captureOnly: NOT_OFFERED,
    hardwareMismatch: NOT_OFFERED,
    questionsNotOffered: NOT_OFFERED,
    tooManyQuestions: 'This machine has asked too many questions this hour. Try again later.',
    questionInFlight: 'Another question from this machine is still being answered.',
    conversationFull: FULL,
    providerError: 'The answer couldn\'t be written. Try again in a moment.',
    providerDeclined: 'The assistant declined to answer this. Try asking it another way.',
    timeLimit: 'The question took too long to answer.',
};

/** The phrases the dialog may say, for the translations test. */
export const ASK_PHRASES = {
    thinking: 'Thinking…',
    stopped: 'Stopped',
    unanswered: UNANSWERED,
    ...Object.fromEntries(Object.entries(STEPS).map(([code, line]) => [`step-${code}`, line])),
    ...Object.fromEntries(Object.entries(FAILURES).map(([code, line]) => [`failed-${code}`, line])),
};

/** The line for a refusal's code or a failure's reason. */
export function failureLine(code) {
    return Object.prototype.hasOwnProperty.call(FAILURES, code) ? FAILURES[code] : UNANSWERED;
}

// Streamline's language codes that are not the tags the plugin takes.
const TAGS = { jp: 'ja', kr: 'ko', arb: 'ar', heb: 'he', no: 'nb', 'de-ch': 'de-CH', 'de-oe': 'de-AT', 'zh-hans': 'zh-Hans', 'zh-hant': 'zh-Hant' };

/**
 * The language to answer in, as the tag the plugin takes, from one of
 * Streamline's codes. A language Streamline has not finished is still the one
 * the tablet is set to.
 */
export function languageTag(code) {
    const language = String(code || 'en').replace(/[- ]unfinished$/, '').trim();
    const tag = TAGS[language] || language;
    return /^[A-Za-z0-9-]{1,35}$/.test(tag) ? tag : 'en';
}

/** What `ask` is sent: the Question, the language, and the barista, Shot and Conversation where there is one. */
export function askBody({ question, language, barista, shotId, conversationId }) {
    const name = typeof barista === 'string' ? barista.trim() : '';
    return {
        question: String(question).trim(),
        language: languageTag(language),
        ...(name && { barista: name }),
        ...(shotId != null && shotId !== '' && { shot: String(shotId) }),
        ...(conversationId && { conversation: conversationId }),
    };
}

/** The text of the field as it would be sent, or null where there is nothing to send. */
export function questionToSend(text) {
    const question = String(text ?? '').trim();
    return question && question.length <= MAX_QUESTION_LENGTH ? question : null;
}

/** No Conversation: what the dialog starts from, and returns to on New question and when the machine sleeps. */
export function initialAsk() {
    return { conversationId: null, turns: [], early: [], full: false, serial: 0 };
}

/** A Conversation kept from before the page loaded: its id alone, until it is read. */
export function resume(conversationId) {
    return { ...initialAsk(), conversationId };
}

const turnOf = (serial, question) => ({ key: serial, id: null, question, answer: '', lastPiece: 0, step: null, ended: null, reason: null, refused: null, asking: false, held: [] });
const running = turn => turn.asking || (turn.id !== null && turn.ended === null && turn.refused === null);
const replaceTurn = (state, turn) => ({ ...state, turns: state.turns.map(other => (other.key === turn.key ? turn : other)) });

/** Is a Question sent that `ask` has not answered yet? */
export function isAsking(state) {
    return state.turns.some(turn => turn.asking);
}

/** Is a Question being asked or answered? */
export function isRunning(state) {
    return state.turns.some(running);
}

/** The id of the Question being answered, for Stop, or null while there is none or its id is not known yet. */
export function runningId(state) {
    return state.turns.find(turn => turn.id !== null && running(turn))?.id ?? null;
}

/**
 * A Question is sent. One refused before it, which the server never kept, gives
 * way to it: the one asked again, or the one typed in its place.
 */
export function asking(state, question) {
    const serial = state.serial + 1;
    const turns = state.turns.filter(turn => turn.refused === null);
    return { ...state, serial, early: [], turns: [...turns, { ...turnOf(serial, question), asking: true }] };
}

// One piece folded into its Question. A piece numbered past the next is kept
// until the Conversation is read again, which says what came between.
function fold(turn, push) {
    if (push.number <= turn.lastPiece) return { turn, gap: false };
    if (push.number > turn.lastPiece + 1) {
        const held = [...turn.held.filter(other => other.number !== push.number), push].sort((a, b) => a.number - b.number);
        return { turn: { ...turn, held }, gap: true };
    }
    const next = { ...turn, lastPiece: push.number };
    if (turn.ended !== null) return { turn: next, gap: false };
    if (push.piece === 'text' && typeof push.text === 'string') return { turn: { ...next, answer: turn.answer + push.text, step: null }, gap: false };
    if (push.piece === 'step') return { turn: { ...next, step: Object.prototype.hasOwnProperty.call(STEPS, push.step) ? push.step : turn.step }, gap: false };
    if (push.piece === 'end') return { turn: { ...next, step: null, ended: typeof push.ended === 'string' ? push.ended : 'failed', reason: typeof push.reason === 'string' ? push.reason : null }, gap: false };
    return { turn: next, gap: false };
}

function foldHeld(turn) {
    let folded = { ...turn, held: [] };
    let gap = false;
    for (const push of turn.held) {
        const step = fold(folded, push);
        folded = step.turn;
        gap = gap || step.gap;
    }
    return { turn: folded, gap };
}

/** `ask` answered with the Question's id and its Conversation's: the pieces that came first are folded in. */
export function asked(state, { questionId, conversationId }) {
    const waiting = state.turns.find(turn => turn.asking);
    if (!waiting) return state;
    const mine = state.early.filter(push => push.questionId === questionId).sort((a, b) => a.number - b.number);
    const { turn } = foldHeld({ ...waiting, id: questionId, asking: false, held: mine });
    return { ...replaceTurn(state, turn), conversationId, early: [] };
}

/**
 * `ask` refused, for `code`: the Question is shown with its line. A
 * Conversation the server says is full is not asked into again; one it no
 * longer holds is dropped, and the Question refused is all that is shown.
 */
export function refused(state, code) {
    const waiting = state.turns.find(turn => turn.asking);
    if (!waiting) return state;
    const next = replaceTurn(state, { ...waiting, asking: false, refused: code });
    if (code === 'conversationFull') return { ...next, early: [], full: true };
    if (code === 'noSuchConversation') return { ...next, turns: next.turns.filter(turn => turn.key === waiting.key), early: [], full: false, conversationId: null };
    return { ...next, early: [] };
}

const isPiece = push => !!push && typeof push === 'object' && typeof push.questionId === 'string' && Number.isInteger(push.number) && push.number >= 1 && typeof push.piece === 'string';

/**
 * A piece pushed on `answers`: `{ state, gap }`, where `gap` says a piece
 * before it was missed, so the Conversation is to be read again. A piece of a
 * Question the page did not ask is dropped, but while `ask` has not answered,
 * when it may be that Question's.
 */
export function piece(state, push) {
    if (!isPiece(push)) return { state, gap: false };
    const turn = state.turns.find(other => other.id === push.questionId);
    if (!turn) {
        if (!state.turns.some(other => other.asking)) return { state, gap: false };
        return { state: { ...state, early: [...state.early, push] }, gap: false };
    }
    const step = fold(turn, push);
    return { state: replaceTurn(state, step.turn), gap: step.gap };
}

/**
 * The Conversation as the server holds it, read through the plugin. Each
 * Question takes the server's answer where it holds more than the pieces
 * heard, and the pieces heard past it are added. A Question refused as out of
 * reach that the server kept after all is shown once. While `ask` has not
 * answered, a Question the page does not know may be the one being asked, and
 * is left for that answer to name. A Question the server took after the read
 * began is kept as it was heard.
 */
export function read(state, conversation) {
    if (!conversation || !Array.isArray(conversation.questions) || conversation.conversationId !== state.conversationId) return state;
    let serial = state.serial;
    const local = new Map(state.turns.filter(turn => turn.id !== null).map(turn => [turn.id, turn]));
    const waiting = state.turns.some(turn => turn.asking);
    const listed = conversation.questions.filter(question => question && typeof question.questionId === 'string' && (!waiting || local.has(question.questionId)));
    const held = listed.map(question => {
        const known = local.get(question.questionId);
        const base = known || { ...turnOf(serial += 1, String(question.question ?? '')), id: question.questionId };
        const lastPiece = Number.isInteger(question.lastPiece) ? question.lastPiece : 0;
        const ended = typeof question.ended === 'string' ? question.ended : null;
        if (ended === null && base.lastPiece >= lastPiece) return foldHeld(base).turn;
        const written = { ...base, answer: String(question.answer ?? ''), lastPiece: ended === null ? lastPiece : Math.max(lastPiece, base.lastPiece), ended, reason: typeof question.reason === 'string' ? question.reason : null };
        if (ended !== null) return { ...written, step: null, held: [] };
        return foldHeld({ ...written, step: lastPiece > base.lastPiece ? null : base.step, held: base.held.filter(push => push.number > lastPiece) }).turn;
    });
    const ids = new Set(listed.map(question => question.questionId));
    const later = [...local.values()].filter(turn => !ids.has(turn.id));
    const texts = new Set(held.filter(turn => !local.has(turn.id)).map(turn => turn.question));
    const unkept = state.turns.filter(turn => turn.id === null && !(turn.refused === 'unreachable' && texts.has(turn.question)));
    return { ...state, serial, turns: [...held, ...later, ...unkept], full: state.full || held.length + later.length >= MAX_CONVERSATION_QUESTIONS };
}

/** The Question the dialog's Ask again sends: the last one shown, where it failed or was refused. */
export function againQuestion(state) {
    const last = state.turns[state.turns.length - 1];
    if (!last || isRunning(state) || isFull(state)) return null;
    const failed = last.refused !== null || (last.ended !== null && last.ended !== 'finished' && last.ended !== 'stopped');
    return failed ? last.question : null;
}

/** Does the Conversation hold as many Questions as it may? */
export function isFull(state) {
    return state.full || state.turns.filter(turn => turn.id !== null).length >= MAX_CONVERSATION_QUESTIONS;
}

/**
 * What the dialog shows: each Question with its answer so far, the `line`
 * that says what is being looked at, `mark` for one stopped, `failure` for one
 * refused or failed, and `again` on the one Ask again re-sends. `line`, `mark`
 * and `failure` are phrases. `full` waits for the last answer to end, so it
 * can be stopped.
 */
export function askView(state) {
    const again = againQuestion(state);
    const last = state.turns[state.turns.length - 1];
    return {
        fresh: state.turns.length === 0,
        running: isRunning(state),
        runningId: runningId(state),
        full: isFull(state) && !isRunning(state),
        turns: state.turns.map(turn => {
            const failed = turn.refused !== null || (turn.ended !== null && turn.ended !== 'finished' && turn.ended !== 'stopped');
            const line = !running(turn) ? null : turn.step ? STEPS[turn.step] : turn.answer ? null : ASK_PHRASES.thinking;
            return {
                key: turn.key,
                question: turn.question,
                answer: turn.answer,
                line,
                mark: turn.ended === 'stopped' ? ASK_PHRASES.stopped : null,
                failure: failed ? failureLine(turn.refused !== null ? turn.refused : turn.reason) : null,
                again: again !== null && turn === last,
            };
        }),
    };
}

/** The field's count, as "12 / 1,000", and whether the Question is at its length. `format` writes a number in the page's language. */
export function countLine(text, format = String) {
    const length = String(text ?? '').length;
    return { text: `${format(length)} / ${format(MAX_QUESTION_LENGTH)}`, atLimit: length >= MAX_QUESTION_LENGTH };
}
