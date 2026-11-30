// Ask (#126; docs/cafe/DESIGN.md, "Ask"): the button with Settings, Shots and
// Sleep, shown only while Decent Sync offers Questions; the dialog a barista
// types a Question in, and its answer arriving in pieces; follow-ups, Stop,
// each failure's line with Ask again, a full Conversation and New question;
// the dialog closing on a shot and reopening to the same Conversation; a
// reload keeping the Conversation and sleep forgetting it; the Conversation
// read again on opening, on a gap in piece numbers, as the `answers` socket
// opens again and at a slow interval; and the dialog above a soft keyboard at
// each supported size.
//
// Decent Sync's plugin is the fake's (fake-decaid/decent-sync.js), made the
// release that answers Questions with `fake.decentSync.canAsk()`. Its `ask`,
// `conversation` and `stop` endpoints and its `answers` socket are modelled
// from Decent Sync's main, in no release the pins reach, so no recording
// backs them (docs/cafe/TESTING.md, "What no test covers"). Nothing answers a
// Question by itself there: each test writes the answer, piece by piece, as
// the built-in assistant would (`answerStep`, `answerText`, `answerEnd`).
//
// What stays a check on a real tablet: a real soft keyboard over the field,
// and an answer from a real model.

import { test, expect } from './support/test.mjs';
import { load, paint } from './support/page-reads.mjs';
import { recording } from './support/adapter.mjs';
import { RECIPES } from './support/sample-data.mjs';
import { REREAD_MS } from '../../src/cafe/ask-model.js';
import { ASK_NARROW_PX, ASK_WIDE_PX, WORD_FLOOR_PX } from '../../src/cafe/ask-width.js';
import { hold } from './support/faults.mjs';

const [house, single] = RECIPES;
const PLUGIN = '/api/v1/plugins/decent-sync.reaplugin';
const ANSWERS = '/ws/v1/plugins/decent-sync.reaplugin/answers';
const WORKFLOW = '/api/v1/workflow';
const CAFE = 'streamlineCafe';
const KEPT = 'askConversation';
const SETTINGS = 'streamlineSettings';
const SIZES = [{ width: 1920, height: 1200 }, { width: 1340, height: 800 }, { width: 1280, height: 800 }];
const KEYBOARD = 360;
const { A } = recording('decent-sync').labels;

const FAST = 'Why are my shots pulling so fast this morning?';
const SOUR = 'That was better but still a bit sour.';
const ANSWER = [
    'Your last three Shots on **House espresso** ran fast: 21 to 23 s, against the Reference Shot\'s 29 s.\n\n',
    '- Pressure peaked at only **7.1 bar**.\n- The grind has been **2.4** since yesterday.\n\n',
    'Try grinding finer, around **2.2**.',
];
const ANSWER_TEXT = 'Your last three Shots on House espresso ran fast: 21 to 23 s, against the Reference Shot\'s 29 s.Pressure peaked at only 7.1 bar.The grind has been 2.4 since yesterday.Try grinding finer, around 2.2.';

// ── On the page ──────────────────────────────────────────────────────────────

const button = page => page.locator('#cafe-ask-btn');
const dialog = page => page.locator('#cafe-ask-dialog[open]');
const closed = page => page.locator('#cafe-ask-dialog:not([open])');
const field = page => page.locator('#cafe-ask-text');
/** The widths of Ask and the three words' buttons, in CSS px, as the page is drawn scaled. */
const widths = page => page.locator('#cafe-system > button').evaluateAll(buttons => buttons.map(each => each.offsetWidth));
/** Each word's text, its fitted size, and whether it fits its button. */
const wordSizes = page => page.locator('#cafe-system > [data-fit-text]').evaluateAll(buttons => buttons.map(each => [each.textContent, parseFloat(getComputedStyle(each).fontSize), each.scrollWidth <= each.clientWidth + 1]));
const setLanguage = (page, language) => page.evaluate(async language => {
    const { setLanguage } = await import('/src/modules/i18n.js');
    await setLanguage(language);
}, language);

/** Each Question the dialog shows, with the parts of it that show. */
const shown = page => page.evaluate(() => [...document.querySelectorAll('#cafe-ask-turns .cafe-ask-turn')].map(turn => {
    const visible = selector => { const part = turn.querySelector(selector); return part && part.offsetParent !== null ? part.textContent.trim() : null; };
    return {
        question: visible('.cafe-ask-question'),
        answer: visible('.cafe-ask-answer'),
        step: visible('.cafe-ask-step'),
        mark: visible('.cafe-ask-mark'),
        failure: visible('.cafe-ask-failed > span'),
        again: visible('.cafe-ask-again') !== null,
    };
}));
const turn = (question, parts = {}) => ({ question, answer: null, step: null, mark: null, failure: null, again: false, ...parts });

/** The dialog's own controls, as they show. */
const controls = page => page.evaluate(() => {
    const seen = id => { const part = document.getElementById(id); return !!part && part.offsetParent !== null; };
    return {
        hint: seen('cafe-ask-hint'),
        field: seen('cafe-ask-text'),
        send: seen('cafe-ask-send') ? (document.getElementById('cafe-ask-send').disabled ? 'muted' : 'live') : null,
        stop: seen('cafe-ask-stop') ? (document.getElementById('cafe-ask-stop').disabled ? 'muted' : 'live') : null,
        newQuestion: seen('cafe-ask-new') ? (document.getElementById('cafe-ask-new').disabled ? 'muted' : 'live') : null,
        full: seen('cafe-ask-full'),
        count: document.getElementById('cafe-ask-count').textContent,
    };
});

const asks = (cafe, mark = 0) => cafe.since(mark, entry => entry.method === 'POST' && entry.path === `${PLUGIN}/ask`);
const reads = (cafe, mark = 0) => cafe.since(mark, entry => entry.method === 'GET' && entry.path === `${PLUGIN}/conversation`);
const stops = (cafe, mark = 0) => cafe.since(mark, entry => entry.method === 'POST' && entry.path === `${PLUGIN}/stop`);
const kept = fake => fake.store.get(CAFE, KEPT);

/** The page, on a machine with its own buttons unless `column`, with Questions offered unless `offered` is false. */
async function openPage(cafe, fake, { column = false, canAsk = {}, recipe = house } = {}) {
    if (!column) fake.patchBoot('GET /api/v1/machine/info', info => ({ ...info, GHC: true }));
    if (canAsk) fake.decentSync.canAsk(canAsk);
    const page = await cafe.open();
    if (recipe) await load(cafe, recipe);
    return page;
}

async function openAsk(cafe, page = cafe.page) {
    await button(page).click();
    await expect(dialog(page)).toBeVisible();
    await cafe.settle(page);
}

async function ask(cafe, question, page = cafe.page) {
    await field(page).fill(question);
    await page.locator('#cafe-ask-send').click();
    await cafe.settle(page);
}

/** The built-in assistant writes: what `write` does to the fake's plugin reaches the page. */
async function writes(cafe, write) {
    write(cafe.fake.decentSync);
    cafe.fake.flush();
    await cafe.settle();
}

/** A whole answer, in pieces, to its end. */
const answers = (cafe, pieces = ANSWER) => writes(cafe, plugin => {
    plugin.answerStep('shots');
    for (const piece of pieces) plugin.answerText(piece);
    plugin.answerEnd();
});

/** Another recipe loaded, then House espresso again: each load asks the status again. */
async function statusAskedAgain(cafe) {
    await load(cafe, single);
    await load(cafe, house);
}

async function machineTo(cafe, state) {
    cafe.fake.machine.setState(state);
    cafe.fake.flush();
    await cafe.settle();
}

async function resize(cafe, { width, height }) {
    const { page } = cafe;
    await page.setViewportSize({ width, height });
    await cafe.advance(1000);
    await expect.poll(async () => Number(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--streamline-scale-x')))).toBeCloseTo(width / 1920, 6);
}

const scale = (page, detail) => page.evaluate(d => document.dispatchEvent(new CustomEvent('streamline:scaleupdate', { detail: d })), detail);
const boxOf = locator => locator.evaluate(element => { const { top, bottom, left, right, height } = element.getBoundingClientRect(); return { top, bottom, left, right, height }; });

// ── The button ───────────────────────────────────────────────────────────────

test.describe('Ask, on a tablet without Decent Sync', { tag: '@ask' }, () => {
    test('there is no Ask button, and the row is as it was', async ({ cafe, fake }) => {
        fake.patchBoot('GET /api/v1/machine/info', info => ({ ...info, GHC: true }));
        const page = await cafe.open();
        await load(cafe, house);
        await expect(button(page)).toBeHidden();
        await expect(page.locator('#cafe-system')).not.toHaveClass(/cafe-system-ask/);
        expect(await page.locator('#cafe-system > button').evaluateAll(buttons => buttons.filter(each => each.offsetParent !== null).map(each => each.id))).toEqual(['settings-btn', 'cafe-shots-btn', 'sleep-button']);
    });
});

test.describe('Ask', { tag: '@ask' }, () => {
    test.use({ decentSync: true });

    test('the button sits before Settings, an icon under the dial-in column, as far from Sleep as the row allows', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await expect(button(page)).toBeVisible();
        expect(await page.locator('#cafe-system > button').evaluateAll(buttons => buttons.filter(each => each.offsetParent !== null).map(each => each.id)), 'to the left of Settings').toEqual(['cafe-ask-btn', 'settings-btn', 'cafe-shots-btn', 'sleep-button']);
        expect(await page.locator('#cafe-system').evaluate(system => system.parentElement.id)).toBe('shot-settings');
        await expect(page.locator('#cafe-ask-btn svg'), 'an icon alone').toBeVisible();
        await expect(page.locator('#cafe-ask-btn-word')).toBeHidden();
        await expect(button(page), 'named for a screen reader').toHaveAttribute('aria-label', 'Ask');
        const row = await page.locator('#cafe-system > button').evaluateAll(buttons => buttons.map(each => { const box = each.getBoundingClientRect(); return { id: each.id, top: Math.round(box.top), height: Math.round(box.height), right: box.right, left: box.left }; }));
        expect(new Set(row.map(each => each.top)).size, 'one row').toBe(1);
        expect(new Set(row.map(each => each.height)).size, 'the same height').toBe(1);
        const column = await boxOf(page.locator('#shot-settings'));
        expect(row[0].left, 'inside the column').toBeGreaterThanOrEqual(column.left);
        expect(row.at(-1).right).toBeLessThanOrEqual(column.right);
        expect(row.map(each => each.id), 'left to right, with Sleep at the far end').toEqual([...row].sort((a, b) => a.left - b.left).map(each => each.id));
        await cafe.screenshot('ask-button-row-1920x1200-light');
        await resize(cafe, SIZES[1]);
        const [ask] = await widths(page);
        expect(ask, 'in English as wide as the dial-in\'s + and − buttons, for a finger').toBe(await page.locator('#dose-in-minus').evaluate(minus => minus.offsetWidth));
        for (const [word, size] of await wordSizes(page)) expect(size, `"${word}" at ${size} px`).toBeGreaterThanOrEqual(14);
        await cafe.screenshot('ask-button-row-1340x800-light');
        await paint(page, 'dark');
        await cafe.screenshot('ask-button-row-1340x800-dark');
    });

    test('with the machine buttons showing it moves with Settings, Shots and Sleep, above them, and carries its word', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake, { column: true });
        await expect(button(page)).toBeVisible();
        expect(await page.locator('#cafe-system').evaluate(system => system.parentElement.id)).toBe('ghc-controls');
        await expect(page.locator('#cafe-ask-btn-word')).toHaveText('Ask');
        await expect(page.locator('#cafe-ask-btn svg')).toBeHidden();
        const tops = await page.locator('#cafe-system > button').evaluateAll(buttons => buttons.map(each => [each.id, Math.round(each.getBoundingClientRect().top)]));
        expect(tops.map(([id]) => id), 'above Settings').toEqual(['cafe-ask-btn', 'settings-btn', 'cafe-shots-btn', 'sleep-button']);
        expect([...tops].sort((a, b) => a[1] - b[1]).map(([id]) => id)).toEqual(tops.map(([id]) => id));
        const [ask, sleep] = [await boxOf(button(page)), await boxOf(page.locator('#sleep-button'))];
        expect(Math.round(ask.height), 'the same size as the others').toBe(Math.round(sleep.height));
        expect(Math.round(ask.right - ask.left)).toBe(Math.round(sleep.right - sleep.left));
        await cafe.screenshot('ask-button-column-1920x1200-light');
        await resize(cafe, SIZES[1]);
        const [low, stop] = [await boxOf(page.locator('#ghc-stop-btn')), await boxOf(page.locator('#ghc-controls'))];
        expect(low.bottom, 'the column still fits its machine buttons on a short screen').toBeLessThanOrEqual(stop.bottom);
        await cafe.screenshot('ask-button-column-1340x800-light');
    });

    for (const [why, arrange] of [
        ['beside a plugin from before Questions', (fake) => { fake.decentSync.olderPlugin(); }],
        ['beside the pinned plugin, its Location answering none', () => {}],
        ['with the Location switched off, or a server with no key', (fake) => { fake.decentSync.canAsk({ offered: false }); }],
        ['beside a server from before Questions', (fake) => { fake.decentSync.canAsk({ server: false }); }],
        ['on a Capture-only Machine', (fake) => { fake.decentSync.canAsk(); fake.decentSync.setSharing(false); }],
        ['with the server out of reach', (fake) => { fake.decentSync.canAsk(); fake.decentSync.setState('unreachable'); }],
    ]) {
        test(`${why}, the button is absent, not muted`, async ({ cafe, fake }) => {
            arrange(fake);
            const page = await openPage(cafe, fake, { canAsk: null });
            await expect(button(page)).toBeHidden();
            await expect(page.locator('#cafe-system')).not.toHaveClass(/cafe-system-ask/);
            expect(cafe.routes.sockets.has(ANSWERS), 'and no socket is opened for answers').toBe(false);
            expect(asks(cafe)).toEqual([]);
        });
    }

    test('the button goes when the status says Questions are no longer offered, and comes back with them', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await expect(button(page)).toBeVisible();
        fake.decentSync.canAsk({ offered: false });
        await statusAskedAgain(cafe);
        await expect(button(page)).toBeHidden();
        fake.decentSync.canAsk();
        await statusAskedAgain(cafe);
        await expect(button(page)).toBeVisible();
    });

    test('the icon narrows when the language changes to one that needs the row, and widens again on the way back', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await resize(cafe, SIZES[2]);
        await expect.poll(async () => (await widths(page))[0], 'wide in English').toBeGreaterThan(ASK_NARROW_PX);
        const wide = (await widths(page))[0];
        await setLanguage(page, 'de');
        await expect(page.locator('#settings-btn')).toHaveText('Einstellungen');
        await expect.poll(async () => (await widths(page))[0], 'narrow in German').toBe(ASK_NARROW_PX);
        for (const [word, size] of await wordSizes(page)) expect(size, `"${word}" at ${size} px`).toBeGreaterThanOrEqual(14);
        await setLanguage(page, 'en');
        await expect.poll(async () => (await widths(page))[0], 'wide again in English').toBe(wide);
    });

    test('in Italian, whose words need part of its room, the icon gives them what keeps each at 15 px, at each size', async ({ cafe, fake }) => {
        fake.store.set(SETTINGS, 'language', 'it');
        const page = await openPage(cafe, fake);
        for (const size of SIZES) {
            await resize(cafe, size);
            await expect(button(page)).toHaveAttribute('aria-label', 'Chiedi');
            const ask = (await widths(page))[0];
            expect(ask, 'between its narrow and its wide width').toBeGreaterThan(ASK_NARROW_PX);
            expect(ask).toBeLessThan(ASK_WIDE_PX);
            for (const [word, size, fits] of await wordSizes(page)) {
                expect(size, `"${word}" at ${size} px`).toBeGreaterThanOrEqual(WORD_FLOOR_PX);
                expect(fits, `"${word}" fits its button`).toBe(true);
            }
        }
    });

    test('in German the three words keep 14 px or more beside the icon, at each size', async ({ cafe, fake }) => {
        fake.store.set(SETTINGS, 'language', 'de');
        const page = await openPage(cafe, fake);
        for (const size of SIZES) {
            await resize(cafe, size);
            await expect(button(page)).toBeVisible();
            await expect(button(page)).toHaveAttribute('aria-label', 'Fragen');
            expect((await widths(page))[0], 'the icon gives the row to the words').toBe(ASK_NARROW_PX);
            for (const [word, size, fits] of await wordSizes(page)) {
                expect(size, `"${word}" at ${size} px`).toBeGreaterThanOrEqual(14);
                expect(fits, `"${word}" fits its button`).toBe(true);
            }
        }
        await cafe.screenshot('ask-button-row-1280x800-de');
        await openAsk(cafe);
        await expect(page.locator('#cafe-ask-title')).toHaveText('Fragen');
        await expect(page.locator('#cafe-ask-send')).toHaveText('Senden');
        await expect(field(page)).toHaveAttribute('placeholder', 'Frage eingeben');
        await ask(cafe, 'Warum laufen meine Kaffees so schnell?');
        expect(asks(cafe).at(-1).body.language, 'the answer is asked for in the tablet\'s language').toBe('de');
        await writes(cafe, plugin => plugin.answerStep('batches'));
        expect((await shown(page))[0].step).toBe('Bohnenchargen werden angesehen…');
        await writes(cafe, plugin => plugin.answerEnd('failed', 'providerDeclined'));
        expect(await shown(page)).toEqual([turn('Warum laufen meine Kaffees so schnell?', { failure: 'Der Assistent hat die Antwort abgelehnt. Versuche, die Frage anders zu stellen.', again: true })]);
        await expect(page.locator('.cafe-ask-again:visible')).toHaveText('Erneut fragen');
        await cafe.screenshot('ask-dialog-failed-1280x800-de');
    });

    // ── Asking ───────────────────────────────────────────────────────────────

    test('a Question is sent with the language, the barista and the Shot in the graph, and its answer arrives as it is written', async ({ cafe, fake }) => {
        fake.request({ method: 'PUT', url: WORKFLOW, body: { context: { baristaName: 'Sample Barista' } } });
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await expect(page.locator('#cafe-ask-title')).toHaveText('Ask');
        await expect(page.locator('#cafe-ask-under'), 'the Location\'s name under the title').toHaveText(fake.decentSync.location().name);
        await expect(field(page), 'ready to type in').toBeFocused();
        await expect(field(page)).toHaveAttribute('placeholder', 'Type your question');
        expect(await controls(page)).toEqual({ hint: true, field: true, send: 'muted', stop: null, newQuestion: null, full: false, count: '0 / 1,000' });
        await expect(page.locator('#cafe-ask-hint')).toHaveText(/Ask about this machine, this location or your shots\s*Decent Sync's built-in assistant reads your data to answer\./);
        expect(reads(cafe), 'with no Conversation kept there is nothing to read').toEqual([]);
        await cafe.screenshot('ask-dialog-empty-1920x1200-light');

        await field(page).fill(`  ${FAST}  `);
        expect((await controls(page)).send).toBe('live');
        expect((await controls(page)).count).toBe(`${FAST.length + 4} / 1,000`);
        await page.locator('#cafe-ask-send').click();
        await cafe.settle();
        expect(asks(cafe).map(entry => entry.body)).toEqual([{ question: FAST, language: 'en', barista: 'Sample Barista', shot: A }]);
        const [asked] = fake.decentSync.questions();
        expect(kept(fake), 'the Conversation\'s id is kept, and nothing else').toBe(asked.conversationId);
        expect(await shown(page)).toEqual([turn(FAST, { step: 'Thinking…' })]);
        expect(await controls(page)).toEqual({ hint: false, field: true, send: null, stop: 'live', newQuestion: 'muted', full: false, count: '0 / 1,000' });
        await expect(field(page), 'the field is cleared for the next').toHaveValue('');

        await writes(cafe, plugin => plugin.answerStep('shots'));
        expect(await shown(page)).toEqual([turn(FAST, { step: 'Looking at the shots…' })]);
        await cafe.screenshot('ask-dialog-step-1920x1200-light');

        await writes(cafe, plugin => { plugin.answerText(ANSWER[0]); plugin.answerText(ANSWER[1]); });
        await writes(cafe, plugin => plugin.answerStep('batches'));
        const partial = (await shown(page))[0];
        expect(partial.step, 'a step under what is written so far').toBe('Looking at the bean batches…');
        expect(partial.answer).toContain('Pressure peaked at only 7.1 bar.');
        await cafe.screenshot('ask-dialog-arriving-1920x1200-light');
        await paint(page, 'dark');
        await cafe.screenshot('ask-dialog-arriving-1920x1200-dark');
        await paint(page, 'light');

        await writes(cafe, plugin => { plugin.answerText(ANSWER[2]); plugin.answerEnd(); });
        expect(await shown(page)).toEqual([turn(FAST, { answer: ANSWER_TEXT })]);
        expect(await controls(page)).toEqual({ hint: false, field: true, send: 'muted', stop: null, newQuestion: 'live', full: false, count: '0 / 1,000' });
        // Paragraphs, bullets and bold, and nothing else.
        const drawn = await page.locator('.cafe-ask-answer').evaluate(answer => ({
            children: [...answer.children].map(child => child.tagName),
            bullets: [...answer.querySelectorAll('li')].map(item => item.textContent),
            bold: [...answer.querySelectorAll('strong')].map(strong => strong.textContent),
            others: [...answer.querySelectorAll('*')].map(node => node.tagName).filter(tag => !['P', 'UL', 'LI', 'STRONG', 'SPAN'].includes(tag)),
        }));
        expect(drawn).toEqual({ children: ['P', 'UL', 'P'], bullets: ['Pressure peaked at only 7.1 bar.', 'The grind has been 2.4 since yesterday.'], bold: ['House espresso', '7.1 bar', '2.4', '2.2'], others: [] });
        expect(asks(cafe), 'one Question, asked once').toHaveLength(1);
        await expect(page.locator('.derek-modal-overlay'), 'Derek stays off the page').toHaveCount(0);
    });

    test('an answer is text, whatever it holds: markup in it is shown as it is written', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        const sly = '<img src=x onerror="window.__cafeAskRan = true"> <b>bold</b> <script>window.__cafeAskRan = true</script>';
        await ask(cafe, sly);
        await writes(cafe, plugin => { plugin.answerText(`${sly}\n\n# A heading\n\n1. numbered\n[a link](https://example.invalid)`); plugin.answerEnd(); });
        const [only] = await shown(page);
        expect(only.question).toBe(sly);
        expect(only.answer).toBe(`${sly}A heading1. numbered[a link](https://example.invalid)`);
        expect(await page.locator('#cafe-ask-turns').evaluate(turns => turns.querySelectorAll('img, b, script, a, h1, ol').length), 'no element made of it').toBe(0);
        expect(await page.evaluate(() => window.__cafeAskRan ?? false)).toBe(false);
    });

    test('with no barista and no Shot in the graph, neither is sent', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake, { recipe: null });
        await page.evaluate(() => document.dispatchEvent(new Event('streamline:espresso-start')));
        await cafe.settle();
        await page.evaluate(() => document.dispatchEvent(new Event('streamline:espresso-end')));
        await openAsk(cafe);
        await ask(cafe, FAST);
        const [{ body }] = asks(cafe);
        expect(Object.keys(body).filter(key => key !== 'shot').sort(), 'no barista, and no Conversation yet').toEqual(['language', 'question']);
    });

    test('a Question is at most 1,000 characters: the count says so, and the field takes no more', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await field(page).fill('a'.repeat(999));
        expect((await controls(page)).count).toBe('999 / 1,000');
        await expect(page.locator('#cafe-ask-count')).not.toHaveClass(/cafe-ask-count-full/);
        await field(page).pressSequentially('bcd');
        expect((await controls(page)).count, 'the field stops at its length').toBe('1,000 / 1,000');
        await expect(page.locator('#cafe-ask-count'), 'and the count turns red').toHaveClass(/cafe-ask-count-full/);
        expect((await field(page).inputValue()).length).toBe(1000);
        await cafe.screenshot('ask-dialog-at-length-1920x1200-light');
        await page.locator('#cafe-ask-send').click();
        await cafe.settle();
        expect(asks(cafe).at(-1).body.question.length, 'and what is sent is within it').toBe(1000);
        expect(asks(cafe).at(-1).status).toBe(200);
    });

    // ── Conversations ────────────────────────────────────────────────────────

    test('a follow-up is asked in the same Conversation, and New question starts another', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await answers(cafe);
        const first = kept(fake);
        await ask(cafe, SOUR);
        expect(asks(cafe).at(-1).body.conversation, 'the follow-up names its Conversation').toBe(first);
        await writes(cafe, plugin => { plugin.answerText('Better: that Shot ran **27 s**.'); plugin.answerEnd(); });
        expect(await shown(page), 'the dialog shows the whole Conversation').toEqual([turn(FAST, { answer: ANSWER_TEXT }), turn(SOUR, { answer: 'Better: that Shot ran 27 s.' })]);
        expect(fake.decentSync.questions().map(question => question.conversationId)).toEqual([first, first]);
        await field(page).fill('Which batch should I open next?');
        await cafe.screenshot('ask-dialog-follow-up-1920x1200-light');

        await page.locator('#cafe-ask-new').click();
        await cafe.settle();
        expect(await shown(page)).toEqual([]);
        expect(await controls(page)).toMatchObject({ hint: true, newQuestion: null, full: false });
        expect(kept(fake), 'the Conversation is forgotten').toBe('');
        await expect(field(page)).toBeFocused();
        await ask(cafe, 'Which batch should I open next?');
        expect('conversation' in asks(cafe).at(-1).body, 'a fresh Conversation').toBe(false);
        expect(kept(fake)).not.toBe(first);
        expect(kept(fake)).toBe(fake.decentSync.questions().at(-1).conversationId);
    });

    test('a full Conversation says so, and offers New question in the field\'s place', async ({ cafe, fake }) => {
        fake.decentSync.canAsk();
        const full = fake.decentSync.heldConversation(Array.from({ length: 10 }, (unused, index) => ({ question: `Sample question ${index + 1}`, answer: `Sample answer ${index + 1}.` })));
        fake.store.set(CAFE, KEPT, full);
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await expect(page.locator('#cafe-ask-turns .cafe-ask-turn')).toHaveCount(10);
        expect(await controls(page)).toMatchObject({ field: false, send: null, full: true, newQuestion: 'live' });
        await expect(page.locator('#cafe-ask-full')).toHaveText(/This conversation is full\.\s*New question/);
        const last = await boxOf(page.locator('#cafe-ask-turns .cafe-ask-turn').last());
        const scroll = await boxOf(page.locator('#cafe-ask-scroll'));
        expect(last.bottom, 'opened at its newest Question').toBeLessThanOrEqual(scroll.bottom + 1);
        await cafe.screenshot('ask-dialog-full-1920x1200-light');
        await page.locator('#cafe-ask-full-new').click();
        await cafe.settle();
        expect(await controls(page)).toMatchObject({ hint: true, field: true, full: false });
        expect(kept(fake)).toBe('');
        expect(asks(cafe), 'nothing was asked into the full one').toEqual([]);
    });

    test('a shot that starts closes the dialog, and Ask opened again shows the same Conversation with the answer written meanwhile', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => { plugin.answerStep('shots'); plugin.answerText(ANSWER[0]); });
        await field(page).fill('a follow-up being typed');

        await cafe.pour(3000);
        await expect(closed(page), 'the shot takes the screen back').toBeAttached();
        await expect(button(page), 'and while it runs the button takes no taps').toBeDisabled();
        // The answer goes on being written, and its end is lost on the way.
        await writes(cafe, plugin => plugin.answerText(ANSWER[1]));
        fake.decentSync.answersLost();
        await writes(cafe, plugin => { plugin.answerText(ANSWER[2]); plugin.answerEnd(); });
        fake.decentSync.answersLost(false);
        await cafe.pour();
        await cafe.untilStored();
        await cafe.storeShot();
        await cafe.advance(4000);
        expect(reads(cafe), 'nothing is read while the dialog is closed').toEqual([]);

        await expect(button(page)).toBeEnabled();
        const mark = fake.log.length;
        await openAsk(cafe);
        expect(reads(cafe, mark), 'opening reads the Conversation').toHaveLength(1);
        expect(await shown(page), 'the same Conversation, its answer now complete').toEqual([turn(FAST, { answer: ANSWER_TEXT })]);
        await expect(field(page), 'and what was being typed is still there').toHaveValue('a follow-up being typed');
        await ask(cafe, SOUR);
        expect(asks(cafe).at(-1).body.conversation, 'a follow-up after the shot is in it').toBe(kept(fake));
        expect(asks(cafe).at(-1).body.shot, 'and names the Shot now in the graph').not.toBe(A);
    });

    test('opened again while an answer is still being written, it goes on arriving', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => plugin.answerText('Both of today\'s Shots '));
        await page.locator('#cafe-ask-close').click();
        await expect(closed(page)).toBeAttached();
        await writes(cafe, plugin => plugin.answerText('ran fast. '));
        await openAsk(cafe);
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots ran fast.' })]);
        expect((await controls(page)).stop).toBe('live');
        await writes(cafe, plugin => { plugin.answerText('Grind finer.'); plugin.answerEnd(); });
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots ran fast. Grind finer.' })]);
    });

    test('a page loaded again shows the same Conversation, from its id alone', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await answers(cafe);
        await ask(cafe, SOUR);
        await writes(cafe, plugin => plugin.answerText('Better. One more'));
        const conversation = kept(fake);

        const again = await cafe.another();
        const mark = fake.log.length;
        await button(again).click();
        await expect(dialog(again)).toBeVisible();
        await cafe.settle(again);
        expect(reads(cafe, mark).map(entry => entry.search), 'read by its id').toEqual([`?id=${conversation}`]);
        expect(await shown(again)).toEqual([turn(FAST, { answer: ANSWER_TEXT }), turn(SOUR, { answer: 'Better. One more' })]);
        expect((await controls(again)).stop, 'the one still being written can be stopped').toBe('live');
        write: {
            fake.decentSync.answerText(' small step finer.');
            fake.decentSync.answerEnd();
            fake.flush();
            await cafe.settle(again);
        }
        expect((await shown(again))[1].answer, 'and goes on arriving').toBe('Better. One more small step finer.');
        expect(kept(fake)).toBe(conversation);
    });

    test('the machine sleeping closes the dialog and forgets the Conversation', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await answers(cafe);
        await field(page).fill('left behind');
        expect(kept(fake)).not.toBe('');
        await machineTo(cafe, 'sleeping');
        await expect(closed(page)).toBeAttached();
        expect(kept(fake), 'forgotten').toBe('');
        await machineTo(cafe, 'idle');
        await cafe.advance(1000);
        const mark = fake.log.length;
        await openAsk(cafe);
        expect(await shown(page), 'the next shift opens onto nothing').toEqual([]);
        expect(await controls(page)).toMatchObject({ hint: true, newQuestion: null });
        await expect(field(page)).toHaveValue('');
        expect(reads(cafe, mark)).toEqual([]);
        await ask(cafe, SOUR);
        expect('conversation' in asks(cafe).at(-1).body).toBe(false);
    });

    test('a Question tapped before the store answered, on a machine that sleeps meanwhile, is not sent', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        const store = hold(cafe, { method: 'GET', path: new RegExp(`^/api/v1/store/${CAFE}/${KEPT}$`) });
        await button(page).click();
        await store.reached;
        await field(page).fill(FAST);
        await page.locator('#cafe-ask-send').click();
        fake.machine.setState('sleeping');
        fake.flush();
        await expect(closed(page)).toBeAttached();
        store.release();
        await cafe.settle();
        await cafe.advance(1000);
        expect(asks(cafe)).toEqual([]);
        expect(kept(fake) ?? null).toBeNull();
    });

    test('a follow-up sent while a page loaded again is still reading its Conversation keeps the Questions before it', async ({ cafe, fake }) => {
        fake.decentSync.canAsk();
        fake.store.set(CAFE, KEPT, fake.decentSync.heldConversation([{ question: FAST, answer: 'Grind finer.' }]));
        const page = await openPage(cafe, fake);
        const opening = hold(cafe, { method: 'GET', path: /\/plugins\/decent-sync\.reaplugin\/conversation/ });
        const asked = hold(cafe, { method: 'POST', path: /\/plugins\/decent-sync\.reaplugin\/ask$/ });
        await button(page).click();
        await opening.reached;
        await field(page).fill(SOUR);
        await page.locator('#cafe-ask-send').click();
        await asked.reached;
        opening.release();
        await expect.poll(() => shown(page)).toEqual([turn(SOUR, { step: 'Thinking…' })]);
        asked.release();
        await cafe.settle();
        await answers(cafe, ['Better.']);
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Grind finer.' }), turn(SOUR, { answer: 'Better.' })]);
    });

    test('a read of a Conversation the server no longer holds, answered after another has begun, leaves the new one', async ({ cafe, fake }) => {
        fake.decentSync.canAsk();
        fake.store.set(CAFE, KEPT, '00000000-0000-4000-8000-00000000ffff');
        const page = await openPage(cafe, fake);
        const opening = hold(cafe, { method: 'GET', path: /\/plugins\/decent-sync\.reaplugin\/conversation/ });
        await button(page).click();
        await opening.reached;
        await field(page).fill(FAST);
        await page.locator('#cafe-ask-send').click();
        await expect.poll(() => shown(page)).toEqual([turn(FAST, { failure: 'The question couldn\'t be answered.', again: true })]);
        await page.locator('.cafe-ask-again').click();
        await expect.poll(() => shown(page)).toEqual([turn(FAST, { step: 'Thinking…' })]);
        opening.release();
        await cafe.settle();
        expect(asks(cafe)).toHaveLength(2);
        expect(kept(fake), 'the new Conversation is kept').toMatch(/^[0-9a-f-]{36}$/);
        expect(kept(fake)).not.toBe('00000000-0000-4000-8000-00000000ffff');
        await answers(cafe, ['Grind finer.']);
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Grind finer.' })]);
    });

    test('a page opened on a sleeping machine forgets a Conversation kept before it slept', async ({ cafe, fake }) => {
        fake.decentSync.canAsk();
        fake.store.set(CAFE, KEPT, fake.decentSync.heldConversation([{ question: FAST, answer: 'Grind finer.' }]));
        fake.machine.setState('sleeping');
        fake.patchBoot('GET /api/v1/machine/info', info => ({ ...info, GHC: true }));
        await cafe.open();
        await cafe.advance(1000);
        expect(kept(fake)).toBe('');
    });

    test('a machine that sleeps with no Conversation kept writes nothing to the store', async ({ cafe, fake }) => {
        await openPage(cafe, fake);
        const mark = fake.log.length;
        await machineTo(cafe, 'sleeping');
        await cafe.advance(1000);
        await machineTo(cafe, 'idle');
        await machineTo(cafe, 'sleeping');
        await cafe.advance(1000);
        const store = cafe.since(mark, entry => entry.path === `/api/v1/store/${CAFE}/${KEPT}`).map(entry => entry.method);
        expect(store, 'the store is asked once what it holds, and holds nothing to forget').toEqual(['GET']);
        expect(kept(fake) ?? null).toBeNull();
    });

    // ── Reading the Conversation again ───────────────────────────────────────

    test('a gap a read leaves open, the server not having written the piece down yet, is read again a second later, not at every piece', async ({ cafe, fake }) => {
        await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => plugin.answerText('Both '));
        const mark = fake.log.length;
        await writes(cafe, plugin => plugin.answerText('of today\'s Shots ', { pushed: false, written: false }));
        for (const words of ['ran ', 'fast ', 'this ']) await writes(cafe, plugin => plugin.answerText(words, { written: false }));
        expect(reads(cafe, mark), 'the first piece past the gap reads it').toHaveLength(1);
        await cafe.advance(1000);
        expect(reads(cafe, mark), 'and one more a second later').toHaveLength(2);
        expect((await shown(cafe.page))[0].answer, 'nothing added out of place meanwhile').toBe('Both');
        await writes(cafe, plugin => plugin.answerText('morning.'));
        await cafe.advance(1000);
        expect(reads(cafe, mark)).toHaveLength(3);
        expect((await shown(cafe.page))[0].answer).toBe('Both of today\'s Shots ran fast this morning.');
    });

    test('a read a gap put off is not made after the dialog is closed and opened again', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => plugin.answerText('Both '));
        await writes(cafe, plugin => plugin.answerText('of today\'s Shots ', { pushed: false, written: false }));
        for (const words of ['ran ', 'fast ']) await writes(cafe, plugin => plugin.answerText(words, { written: false }));
        await page.keyboard.press('Escape');
        await expect(closed(page)).toBeAttached();
        const mark = fake.log.length;
        await openAsk(cafe);
        expect(reads(cafe, mark), 'opening reads').toHaveLength(1);
        await cafe.advance(1000);
        expect(reads(cafe, mark), 'and the read put off is not made too').toHaveLength(1);
    });

    test('a piece missed is caught up on: a gap in the numbers, and a silence, each read the Conversation again', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => plugin.answerText('Both '));
        let mark = fake.log.length;
        // One piece never reaches the tablet; the next shows the gap.
        await writes(cafe, plugin => { plugin.answerText('of today\'s Shots ', { pushed: false }); plugin.answerText('ran fast.'); });
        expect(reads(cafe, mark), 'the gap has the Conversation read').toHaveLength(1);
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots ran fast.' })]);

        // Then nothing arrives at all, the end included.
        fake.decentSync.answersLost();
        await writes(cafe, plugin => { plugin.answerText(' Grind finer.'); plugin.answerEnd(); });
        expect((await controls(page)).stop, 'still shown as being written').toBe('live');
        mark = fake.log.length;
        await cafe.advance(REREAD_MS + 500);
        expect(reads(cafe, mark).length, 'read again after a silence').toBeGreaterThanOrEqual(1);
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots ran fast. Grind finer.' })]);
        expect((await controls(page)).stop).toBeNull();
        mark = fake.log.length;
        await cafe.advance(REREAD_MS * 3);
        expect(reads(cafe, mark), 'and no more once it has ended').toEqual([]);
    });

    test('the answers socket opening again reads the Conversation', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await answers(cafe);
        const mark = fake.log.length;
        expect(await cafe.routes.drop(ANSWERS), 'the socket was open').toBe(1);
        await expect.poll(async () => { await cafe.advance(1000); return reads(cafe, mark).length; }, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
        expect(await shown(page)).toEqual([turn(FAST, { answer: ANSWER_TEXT })]);
    });

    // ── Stop, and failures ───────────────────────────────────────────────────

    test('Stop stops an answer being written, and what was written is kept, marked', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await writes(cafe, plugin => { plugin.answerStep('shots'); plugin.answerText('Both of today\'s Shots'); });
        const [{ id }] = fake.decentSync.questions();
        await page.locator('#cafe-ask-stop').click();
        await cafe.settle();
        cafe.fake.flush();
        await cafe.settle();
        expect(stops(cafe).map(entry => entry.body)).toEqual([{ question: id }]);
        expect(fake.decentSync.questions()[0].ended).toBe('stopped');
        expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots', mark: 'Stopped' })]);
        expect(await controls(page)).toMatchObject({ send: 'muted', stop: null, newQuestion: 'live' });
        await cafe.screenshot('ask-dialog-stopped-1920x1200-light');
        await ask(cafe, SOUR);
        expect(asks(cafe).at(-1).status, 'and another can be asked').toBe(200);
    });

    for (const [reason, line] of [
        ['providerError', 'The answer couldn\'t be written. Try again in a moment.'],
        ['providerDeclined', 'The assistant declined to answer this. Try asking it another way.'],
        ['timeLimit', 'The question took too long to answer.'],
    ]) {
        test(`an answer that failed (${reason}) has its line in the dialog, keeps what was written, and Ask again re-sends the Question`, async ({ cafe, fake }) => {
            const page = await openPage(cafe, fake);
            await openAsk(cafe);
            await ask(cafe, FAST);
            await writes(cafe, plugin => { plugin.answerText('Both of today\'s Shots'); plugin.answerEnd('failed', reason); });
            expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots', failure: line, again: true })]);
            await expect(page.locator('#cafe-ask-dialog .cafe-ask-failed'), 'a line in the dialog').toBeVisible();
            await expect(page.locator('#app-toast'), 'not a toast').toBeHidden();
            if (reason === 'timeLimit') await cafe.screenshot('ask-dialog-failed-1920x1200-light');
            await cafe.advance(60_000);
            expect(asks(cafe), 'nothing is asked again by itself').toHaveLength(1);
            await page.locator('.cafe-ask-again:visible').click();
            await cafe.settle();
            expect(asks(cafe).map(entry => entry.body.question), 'the same Question, sent again').toEqual([FAST, FAST]);
            expect(asks(cafe).at(-1).body.conversation, 'in its Conversation').toBe(kept(fake));
            await answers(cafe);
            expect(await shown(page)).toEqual([turn(FAST, { answer: 'Both of today\'s Shots', failure: line }), turn(FAST, { answer: ANSWER_TEXT })]);
        });
    }

    test('Decent Sync out of reach: the Question has its line, nothing is queued, and Ask again sends it once it is back', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await writes(cafe, plugin => plugin.stopServer());
        await ask(cafe, FAST);
        expect(await shown(page)).toEqual([turn(FAST, { failure: 'Decent Sync can\'t be reached', again: true })]);
        expect(await controls(page)).toMatchObject({ send: 'muted', stop: null });
        await expect(page.locator('#app-toast')).toBeHidden();
        expect(kept(fake) ?? '', 'no Conversation was begun').toBe('');
        await cafe.screenshot('ask-dialog-unreachable-1920x1200-light');
        await writes(cafe, plugin => plugin.startServer());
        await cafe.advance(60_000);
        expect(asks(cafe), 'the one refused is not sent again by itself').toHaveLength(1);
        expect(fake.decentSync.questions()).toEqual([]);
        await page.locator('.cafe-ask-again:visible').click();
        await cafe.settle();
        expect(asks(cafe).map(entry => [entry.body.question, entry.status])).toEqual([[FAST, 503], [FAST, 200]]);
        expect(await shown(page), 'the refused one gives way to the one asked again').toEqual([turn(FAST, { step: 'Thinking…' })]);
    });

    test('Questions not offered here, too many this hour, and another being answered each have their line and Ask again', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake, { canAsk: { perHour: 2 } });
        await openAsk(cafe);
        // Another Skin on the tablet asks first: one Question at a time for a Machine.
        expect(fake.request({ method: 'POST', url: `${PLUGIN}/ask`, body: { question: 'Asked elsewhere', language: 'en' } }).status).toBe(200);
        await ask(cafe, FAST);
        expect(await shown(page)).toEqual([turn(FAST, { failure: 'Another question from this machine is still being answered.', again: true })]);
        await writes(cafe, plugin => { plugin.answerText('Elsewhere\'s answer.'); plugin.answerEnd(); });
        expect(await shown(page), 'another page\'s answer is not shown here').toEqual([turn(FAST, { failure: 'Another question from this machine is still being answered.', again: true })]);

        await page.locator('.cafe-ask-again:visible').click();
        await cafe.settle();
        await answers(cafe);
        await ask(cafe, SOUR);
        expect(asks(cafe).at(-1).status).toBe(429);
        expect(await shown(page)).toEqual([turn(FAST, { answer: ANSWER_TEXT }), turn(SOUR, { failure: 'This machine has asked too many questions this hour. Try again later.', again: true })]);
        await cafe.screenshot('ask-dialog-refused-1920x1200-light');
        await paint(page, 'dark');
        await cafe.screenshot('ask-dialog-refused-1920x1200-dark');
        await paint(page, 'light');

        // An hour on, the Location has been switched off.
        fake.decentSync.canAsk({ offered: false });
        await page.locator('.cafe-ask-again:visible').click();
        await cafe.settle();
        expect(await shown(page)).toEqual([turn(FAST, { answer: ANSWER_TEXT }), turn(SOUR, { failure: 'Questions aren\'t offered on this machine.', again: true })]);
        await expect(button(page), 'and the refusal has the status asked, which takes the button away').toBeHidden();
        await expect(dialog(page), 'the dialog stays, with the Conversation').toBeVisible();
        expect(asks(cafe).map(entry => entry.status), 'the other Skin\'s, then this page\'s four').toEqual([200, 409, 200, 429, 409]);
    });

    // ── Sizes, and the soft keyboard ─────────────────────────────────────────

    test('at each supported size the dialog fits above a soft keyboard, the field and Send with it', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await ask(cafe, FAST);
        await answers(cafe);
        await ask(cafe, SOUR);
        await writes(cafe, plugin => { plugin.answerText('Better: that Shot ran **27 s** and reached 8.5 bar, close to the reference.\n\nFor the sourness that is left, go one more small step finer, to **2.1**, or raise the yield from 36 g to 38 g.'); plugin.answerEnd(); });
        await page.locator('#cafe-ask-close').click();
        for (const size of SIZES) {
            const name = `${size.width}x${size.height}`;
            await resize(cafe, size);
            await openAsk(cafe);
            const resting = await boxOf(page.locator('#cafe-ask-dialog .cafe-dialog'));
            expect(resting.top >= 0 && resting.bottom <= size.height && resting.left >= 0 && resting.right <= size.width, `${name}: the dialog is on the screen`).toBe(true);
            await cafe.screenshot(`ask-dialog-conversation-${name}-light`);

            const visible = size.height - KEYBOARD;
            await field(page).fill('Which batch should I open next?');
            await scale(page, { keyboardUp: true, visibleHeight: visible });
            const lifted = await boxOf(page.locator('#cafe-ask-dialog .cafe-dialog'));
            expect(lifted.top, `${name}: its top on the screen`).toBeGreaterThanOrEqual(0);
            expect(lifted.bottom, `${name}: the dialog above the keyboard, in ${visible}`).toBeLessThanOrEqual(visible + 1);
            for (const id of ['cafe-ask-text', 'cafe-ask-send', 'cafe-ask-count', 'cafe-ask-close']) {
                const part = await boxOf(page.locator(`#${id}`));
                expect(part.top >= lifted.top && part.bottom <= lifted.bottom + 1, `${name}: #${id} is in the dialog, above the keyboard`).toBe(true);
            }
            const [text, send] = [await boxOf(field(page)), await boxOf(page.locator('#cafe-ask-send'))];
            expect(text.height / (size.width / 1920), `${name}: the field keeps its two lines`).toBeGreaterThan(80);
            expect(send.left, `${name}: Send beside the field`).toBeGreaterThanOrEqual(text.right);
            const scroll = await boxOf(page.locator('#cafe-ask-scroll'));
            expect(scroll.height, `${name}: and the Conversation keeps some height`).toBeGreaterThan(60);
            if (size.height < 1000) expect(await page.locator('#cafe-ask-scroll').evaluate(area => area.scrollHeight > area.clientHeight), `${name}: on a short screen it scrolls`).toBe(true);
            const newest = await boxOf(page.locator('#cafe-ask-turns .cafe-ask-turn').last());
            expect(newest.bottom, `${name}: at its newest`).toBeLessThanOrEqual(scroll.bottom + 1);
            await cafe.screenshot(`ask-dialog-above-keyboard-${name}-light`);

            await scale(page, { keyboardUp: false, visibleHeight: size.height });
            const back = await boxOf(page.locator('#cafe-ask-dialog .cafe-dialog'));
            expect(Math.round(back.height), `${name}: it goes back after`).toBe(Math.round(resting.height));
            await field(page).fill('');
            await page.locator('#cafe-ask-close').click();
            await expect(closed(page)).toBeAttached();
        }
    });

    test('the dialog closes by Close, Escape and a tap outside it, keeps a Question being typed, and leaves the page behind it as it was', async ({ cafe, fake }) => {
        const page = await openPage(cafe, fake);
        await openAsk(cafe);
        await field(page).fill(FAST);
        await page.mouse.click(20, 20);
        await expect(closed(page), 'a tap outside closes it').toBeAttached();
        expect(asks(cafe), 'and sends nothing').toEqual([]);
        await openAsk(cafe);
        await expect(field(page), 'the Question being typed is still there').toHaveValue(FAST);
        await field(page).fill('');
        await page.keyboard.press('Escape');
        await expect(closed(page)).toBeAttached();
        await openAsk(cafe);
        await page.locator('#cafe-ask-close').click();
        await expect(closed(page)).toBeAttached();
        await expect(page.locator('#cafe-title')).toHaveText(house.name);
    });
});
