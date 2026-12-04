// Ask: the button with Settings, Shots and Sleep, and the dialog a barista
// asks Decent Sync's built-in assistant a Question in (docs/cafe/DESIGN.md,
// "Ask"). The markup is in index.html; this module shows the button while
// Questions are offered, sends a Question, and draws the Conversation as
// ask-model.js folds it. A Question and its answer are text, never markup:
// both are written into the page as text, the answer through the renderer
// Streamline's chat with Derek draws one with.
import { renderMarkdown } from '../modules/derek-modal.js';
import { getCurrentLanguage } from '../modules/i18n.js';
import { logger } from '../modules/logger.js';
import { onStatus, onAnswers, askQuestion, readConversation, stopQuestion } from './decent-sync.js';
import { questionsOffered } from './sync-status.js';
import { askWidth, wordButtonWidth, WORD_FLOOR_PX } from './ask-width.js';
import { readCafe, writeCafe, CONVERSATION_KEY } from './cafe-store.js';
import { cafeText, setText, cafeDateLocale } from './text.js';
import { REREAD_MS, CATCH_UP_MS, initialAsk, resume, asking, asked, refused, piece, read, askView, askBody, questionToSend, againQuestion, isAsking, isRunning, isFull, runningId, countLine } from './ask-model.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = id => document.getElementById(id);
const show = (element, shown) => { if (element) element.style.display = shown ? '' : 'none'; };

let context = { barista: () => '', shot: () => null, isShotRunning: () => false };
let wired = false;
let state = initialAsk();
let epoch = 0;            // New question and the machine sleeping each begin another
let kept;                 // the Conversation's id as Decaid's store holds it; undefined until read or written
let restored = false;     // the store has been asked for a Conversation kept before the page loaded
let restoring = null;
let forgetting = false;   // the store is being asked what it holds, to forget it
let offered = false;      // the status says Questions are offered
let reading = false;      // a read of the Conversation is on its way
let readAgain = false;    // and another was asked for meanwhile
let readWhileAsking = false; // a read came back before `ask` answered, so it left out Questions it could not place
let caughtUpAt = -Infinity; // when a gap in the pieces last had the Conversation read
let catchUp = null;
let stopping = null;      // the Question a Stop was sent for
let timer = null;
const drawn = new Map();  // a Question's key to its elements, and the answer drawn in them

// As the note's dialog does: the dialog takes the height Streamline's scaling
// reports as left above the soft keyboard, in screen px, and the Conversation
// gives up the height.
function fit(detail) {
    const dialog = el('cafe-ask-dialog');
    if (detail && detail.keyboardUp === true && detail.visibleHeight > 0) {
        dialog.style.setProperty('--cafe-ask-visible', `${Math.floor(detail.visibleHeight)}px`);
    } else {
        dialog.style.removeProperty('--cafe-ask-visible');
    }
}

const isOpen = () => !!el('cafe-ask-dialog')?.open;

// ── The Conversation's id, kept in the page's store ──────────────────────────

// The id alone is kept, so a page loaded again shows the same Conversation.
// None is kept as an empty string.
function write(id) {
    kept = id;
    writeCafe(CONVERSATION_KEY, id ?? '').catch(error => logger.warn('Cafe: could not keep the Conversation\'s id', error));
}

function keep() {
    if ((kept ?? null) !== state.conversationId) write(state.conversationId);
}

function restore() {
    if (restored) return Promise.resolve();
    if (restoring) return restoring;
    const mine = epoch;
    restoring = readCafe(CONVERSATION_KEY).then(id => {
        if (mine !== epoch || restored) return;
        restored = true;
        kept = typeof id === 'string' && id ? id : null;
        if (kept && state.conversationId === null && state.turns.length === 0) state = resume(kept);
    }).catch(() => {
        // Decaid could not be asked: asked again at the next opening.
    }).finally(() => { restoring = null; });
    return restoring;
}

// The machine slept before the store was read: an id kept by a page before
// this one is forgotten too. A tablet that never asked a Question holds none,
// and nothing is written there.
function forgetKept() {
    if (forgetting) return;
    forgetting = true;
    readCafe(CONVERSATION_KEY).then(id => {
        if (kept !== undefined) return;
        if (typeof id === 'string' && id) write(null);
        else kept = null;
    }).catch(() => {
        // Decaid could not be asked: asked again the next time the machine is seen asleep.
    }).finally(() => { forgetting = false; });
}

// ── Drawing ──────────────────────────────────────────────────────────────────

function icon(size, shapes) {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
    for (const [tag, attributes] of shapes) {
        const shape = document.createElementNS(SVG, tag);
        for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
        svg.appendChild(shape);
    }
    return svg;
}

function part(tag, className, parent) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    parent?.appendChild(element);
    return element;
}

function draw(turn) {
    const root = part('div', 'cafe-ask-turn');
    const question = part('p', 'cafe-ask-question', root);
    question.textContent = turn.question;
    const answer = part('div', 'cafe-ask-answer', root);
    const step = part('p', 'cafe-ask-step', root);
    const dots = part('span', 'cafe-ask-dots', step);
    for (let dot = 0; dot < 3; dot += 1) part('i', '', dots);
    const stepText = part('span', '', step);
    const mark = part('p', 'cafe-ask-mark', root);
    const failed = part('div', 'cafe-ask-failed', root);
    failed.setAttribute('role', 'alert');
    failed.appendChild(icon(24, [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7.5v5.5M12 16.5h.01' }]]));
    const failedText = part('span', '', failed);
    const again = part('button', 'cafe-btn cafe-ask-again', failed);
    again.type = 'button';
    setText(again, 'Ask again', { translate: true });
    again.addEventListener('click', askAgain);
    const parts = { root, answer, step, stepText, mark, failed, failedText, again, answered: null };
    drawn.set(turn.key, parts);
    return parts;
}

function paintTurn(parts, turn) {
    if (parts.answered !== turn.answer) {
        renderMarkdown(parts.answer, turn.answer);
        parts.answered = turn.answer;
    }
    show(parts.step, !!turn.line);
    if (turn.line) setText(parts.stepText, turn.line, { translate: true });
    show(parts.mark, !!turn.mark);
    if (turn.mark) setText(parts.mark, turn.mark, { translate: true });
    show(parts.failed, !!turn.failure);
    if (turn.failure) setText(parts.failedText, turn.failure, { translate: true });
    show(parts.again, turn.again);
}

function formatCount(count) {
    try {
        return new Intl.NumberFormat(cafeDateLocale(), { numberingSystem: 'latn' }).format(count);
    } catch {
        return String(count);
    }
}

function paintField() {
    const field = el('cafe-ask-text');
    const count = countLine(field.value, formatCount);
    const line = el('cafe-ask-count');
    if (line.textContent !== count.text) line.textContent = count.text;
    line.classList.toggle('cafe-ask-count-full', count.atLimit);
    el('cafe-ask-send').disabled = isRunning(state) || questionToSend(field.value) === null;
}

function paintWords() {
    el('cafe-ask-text').placeholder = cafeText('Type your question');
    el('cafe-ask-btn')?.setAttribute('aria-label', cafeText('Ask'));
}

const scrollToEnd = () => { const scroll = el('cafe-ask-scroll'); scroll.scrollTop = scroll.scrollHeight; };
const scrolledToEnd = () => { const scroll = el('cafe-ask-scroll'); return scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48; };

function render() {
    const view = askView(state);
    const atEnd = scrolledToEnd();
    show(el('cafe-ask-hint'), view.fresh);
    show(el('cafe-ask-new'), !view.fresh);
    el('cafe-ask-new').disabled = view.running;
    show(el('cafe-ask-compose'), !view.full);
    show(el('cafe-ask-full'), view.full);
    show(el('cafe-ask-send'), !view.running);
    show(el('cafe-ask-stop'), view.running);
    el('cafe-ask-stop').disabled = view.runningId === null || stopping === view.runningId;
    paintField();
    const list = el('cafe-ask-turns');
    const keys = new Set(view.turns.map(turn => turn.key));
    for (const [key, parts] of drawn) {
        if (keys.has(key)) continue;
        parts.root.remove();
        drawn.delete(key);
    }
    view.turns.forEach((turn, index) => {
        const parts = drawn.get(turn.key) || draw(turn);
        if (list.children[index] !== parts.root) list.insertBefore(parts.root, list.children[index] || null);
        paintTurn(parts, turn);
    });
    if (atEnd) scrollToEnd();
}

// ── The Conversation ─────────────────────────────────────────────────────────

// While a Question runs and no piece arrives, its Conversation is read again
// every REREAD_MS: a piece pushed while the tablet's connection was down is not
// sent again, its end included. Each piece that arrives starts the wait over.
function arm() {
    clearTimeout(timer);
    timer = null;
    if (!isRunning(state) || !isOpen()) return;
    timer = setTimeout(() => {
        timer = null;
        reread();
        arm();
    }, REREAD_MS);
}

function apply(next) {
    state = next;
    if (stopping !== null && runningId(state) !== stopping) stopping = null;
    keep();
    if (isOpen()) render();
    arm();
}

function forgetReads() {
    readWhileAsking = false;
    clearTimeout(catchUp);
    catchUp = null;
}

function startOver() {
    epoch += 1;
    stopping = null;
    forgetReads();
    apply(initialAsk());
}

// The Conversation as the server holds it, which is how the page catches up on
// what it did not hear. Only while the dialog is open: opening it reads.
async function reread() {
    const id = state.conversationId;
    if (!id || !isOpen()) return;
    if (reading) {
        readAgain = true;
        return;
    }
    reading = true;
    const mine = epoch;
    try {
        const conversation = await readConversation(id);
        if (mine === epoch) {
            if (isAsking(state)) readWhileAsking = true;
            apply(read(state, conversation));
        }
    } catch (error) {
        // A Conversation the server no longer holds for this Machine is not
        // asked into again. Any other refusal leaves what is shown.
        if (mine === epoch && id === state.conversationId && error.code === 'noSuchConversation') startOver();
    } finally {
        reading = false;
        if (readAgain) {
            readAgain = false;
            reread();
        }
    }
}

// A gap that a read leaves open, as the server has not written the missed
// piece down yet, is read again a second later, not at every piece after it.
function catchUpSoon() {
    if (catchUp !== null) return;
    const wait = caughtUpAt + CATCH_UP_MS - Date.now();
    if (wait > 0) {
        catchUp = setTimeout(() => {
            catchUp = null;
            caughtUpAt = Date.now();
            reread();
        }, wait);
        return;
    }
    caughtUpAt = Date.now();
    reread();
}

// A Question is asked now or not at all: one refused is shown with its line
// and an Ask again button, and nothing is sent again by itself.
async function send(question) {
    const mine = epoch;
    await restore();
    if (mine !== epoch || isRunning(state) || isFull(state)) return;
    const body = askBody({ question, language: getCurrentLanguage(), barista: context.barista(), shotId: context.shot(), conversationId: state.conversationId });
    apply(asking(state, question));
    scrollToEnd();
    try {
        const answer = await askQuestion(body);
        if (mine === epoch) apply(asked(state, answer));
    } catch (error) {
        // Decaid answering in the plugin's place, or nothing answering, is the server out of reach.
        if (mine === epoch) apply(refused(state, typeof error.code === 'string' ? error.code : 'unreachable'));
    }
    if (mine === epoch && readWhileAsking) {
        readWhileAsking = false;
        reread();
    }
}

function sendField() {
    const field = el('cafe-ask-text');
    const question = questionToSend(field.value);
    if (question === null || isRunning(state)) return;
    field.value = '';
    send(question);
}

function askAgain() {
    const question = againQuestion(state);
    if (question !== null) send(question);
}

// The end follows as a piece. Until it does the button takes no second tap; a
// Stop that could not be sent can be tapped again.
async function stop() {
    const id = runningId(state);
    if (id === null || stopping === id) return;
    stopping = id;
    render();
    const mine = epoch;
    try {
        const answer = await stopQuestion(id);
        if (mine === epoch && answer && answer.ended != null) reread();
    } catch {
        if (stopping === id) stopping = null;
        if (mine === epoch && isOpen()) render();
    }
}

function newQuestion() {
    if (isRunning(state)) return;
    startOver();
    el('cafe-ask-text').focus();
}

// ── The dialog ───────────────────────────────────────────────────────────────

function wire(dialog) {
    if (wired) return;
    wired = true;
    el('cafe-ask-send').addEventListener('click', sendField);
    el('cafe-ask-stop').addEventListener('click', stop);
    el('cafe-ask-new').addEventListener('click', newQuestion);
    el('cafe-ask-full-new').addEventListener('click', newQuestion);
    el('cafe-ask-text').addEventListener('input', paintField);
    dialog.addEventListener('close', () => {
        fit(null);
        clearTimeout(catchUp);
        catchUp = null;
        arm();
    });
    // A keyboard coming up takes height from the Conversation, which stays at its newest.
    document.addEventListener('streamline:scaleupdate', event => {
        if (!dialog.open) return;
        const atEnd = scrolledToEnd();
        fit(event.detail);
        if (atEnd) scrollToEnd();
    });
}

function close() {
    const dialog = el('cafe-ask-dialog');
    if (dialog?.open) dialog.close();
}

function open() {
    const dialog = el('cafe-ask-dialog');
    if (!dialog || typeof dialog.showModal !== 'function' || dialog.open || !offered || context.isShotRunning()) return;
    wire(dialog);
    paintWords();
    dialog.showModal();
    render();
    scrollToEnd();
    if (!isRunning(state) && !isFull(state)) el('cafe-ask-text').focus();
    restore().then(() => {
        if (!dialog.open) return;
        render();
        reread();
        arm();
    });
}

function paintButton() {
    const button = el('cafe-ask-btn');
    if (!button) return;
    show(button, offered);
    el('cafe-system')?.classList.toggle('cafe-system-ask', offered);
    button.disabled = context.isShotRunning();
    fitButton();
}

let meter = null;

/**
 * Under the dial-in column, Ask is as wide as the language's words leave it
 * (ask-width.js), measured as Streamline's fit measures them: on a canvas,
 * from the size the buttons' CSS gives them, which Ask's own button keeps,
 * as no fit shrinks it. Left as it was while a word's font has not loaded, as
 * a fallback face measures wrong.
 */
function fitButton() {
    const system = el('cafe-system');
    const ask = el('cafe-ask-btn');
    if (!system || !ask) return;
    if (!offered || system.parentElement?.id !== 'shot-settings' || system.clientWidth === 0) {
        system.style.removeProperty('--cafe-ask-width');
        return;
    }
    const words = [...system.querySelectorAll(':scope > [data-fit-text]')];
    meter ??= document.createElement('canvas').getContext('2d');
    if (words.length === 0 || !meter) return;
    const start = parseFloat(getComputedStyle(ask).fontSize);
    const needed = [];
    for (const word of words) {
        const look = getComputedStyle(word);
        const fontAt = px => `${look.fontStyle} ${look.fontWeight} ${px}px ${look.fontFamily}`;
        if (document.fonts && !(document.fonts.check(fontAt(start)) && document.fonts.check(fontAt(WORD_FLOOR_PX)))) return;
        const widthAt = px => {
            meter.font = fontAt(px);
            return Math.ceil(meter.measureText(word.textContent).width);
        };
        const chrome = 8 + parseFloat(look.borderLeftWidth) + parseFloat(look.borderRightWidth);
        needed.push(wordButtonWidth({ atStart: widthAt(start), atFloor: widthAt(WORD_FLOOR_PX), start, chrome }));
    }
    const width = askWidth({ row: system.clientWidth, gap: parseFloat(getComputedStyle(system).columnGap) || 0, needed });
    system.style.setProperty('--cafe-ask-width', `${width}px`);
}

/** Ask is fitted again when the row's width, a word or the loaded fonts change. */
function watchButtonWidth() {
    const system = el('cafe-system');
    if (!system) return;
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitButton).observe(system);
    const words = new MutationObserver(fitButton);
    for (const word of system.querySelectorAll(':scope > [data-fit-text]')) words.observe(word, { childList: true, characterData: true, subtree: true });
    document.fonts?.addEventListener('loadingdone', fitButton);
    document.fonts?.ready.then(fitButton);
}

/**
 * The machine was seen asleep: the dialog closes and the Conversation is
 * forgotten, so the next shift does not open into this one's.
 */
export function askAsleep() {
    close();
    epoch += 1;
    stopping = null;
    forgetReads();
    restored = true;
    state = initialAsk();
    const field = el('cafe-ask-text');
    if (field) field.value = '';
    if (kept === undefined) forgetKept();
    else if (kept !== null) write(null);
    arm();
}

/**
 * Called once, when the page starts. `barista()` is the name the Workflow
 * names, or '', `shot()` the id of the Shot in the graph, or null, and
 * `isShotRunning()` says whether a shot runs.
 */
export function initAsk({ barista = () => '', shot = () => null, isShotRunning = () => false } = {}) {
    context = { barista, shot, isShotRunning };
    el('cafe-ask-btn')?.addEventListener('click', open);
    onStatus(answer => {
        offered = questionsOffered(offered, answer);
        const name = answer && answer.served === true && answer.location && typeof answer.location.name === 'string' ? answer.location.name.trim() : null;
        if (name !== null) {
            setText(el('cafe-ask-under'), name);
            show(el('cafe-ask-under'), !!name);
        }
        paintButton();
    });
    onAnswers(({ piece: push, opened }) => {
        if (opened) {
            reread();
            return;
        }
        const step = piece(state, push);
        if (step.state === state) return;
        apply(step.state);
        if (step.gap) catchUpSoon();
    });
    // A shot that starts takes the screen back, as from the page's other
    // dialogs, and the button takes no taps while it runs. The Conversation
    // stays: opening Ask again reads it, with an answer written meanwhile.
    document.addEventListener('streamline:espresso-start', () => {
        close();
        const button = el('cafe-ask-btn');
        if (button) button.disabled = true;
    });
    document.addEventListener('streamline:espresso-end', () => {
        const button = el('cafe-ask-btn');
        if (button) button.disabled = false;
    });
    document.addEventListener('streamline:mainpagehidden', close);
    document.addEventListener('streamline:languagechange', () => {
        paintWords();
        if (isOpen()) render();
    });
    watchButtonWidth();
    paintWords();
    paintButton();
}
