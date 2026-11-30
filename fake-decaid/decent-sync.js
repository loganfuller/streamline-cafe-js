// Decent Sync's plugin, as a Skin reads it: its endpoints `status`,
// `reference`, `shots`, `shot`, `page`, `scan`, `ask`, `conversation` and
// `stop`, its `changes` and `answers` sockets, and the `skin` answer and
// `changed` socket Streamline reads of every plugin. Behind them,
// as much of its server as those answers show: the Machine and its Location,
// the Location's Recipes and their Reference Shots, and the Location's Shots,
// whichever Machine pulled them.
//
// Read from loganfuller/decent-sync v1.11.1: plugin/src/skin-api.ts (every
// endpoint, each refusal's status and sentence, the edit's checks),
// plugin/src/reference-copies.ts (the tablet's copies, a Recipe in a slot
// only, and the push when one changes), plugin/src/skins.ts (`skin`),
// server/src/shots/location-shots.ts (the list's rows, its order and cursor,
// a Shot whole, `referenceOf`), server/src/shots/location-references.ts (a
// Reference Shot whole, which Shots may be chosen), server/src/shots/links.ts
// (`referenceProfileDiffers`), server/src/shots/extraction.ts (a Shot's
// duration past its Preheat, its target yield), protocol/src/index.ts
// (`shotRatingAndNote`, `isShotRating`, `isShotNote`); and docs/PLUGIN.md,
// "For a Skin's author"; plugin/src/loaded-recipes.ts (`observe`, `decide`,
// `sharing`, `saveSoon`), plugin/src/loaded-recipe-rules.ts (`loadable`),
// plugin/src/dye2.ts (`recordIntoRecipe`) and protocol/src/index.ts
// (`dye2GlobalIdOf`, `dye2Fingerprint`) for the save into the Loaded Recipe.
// Recorded against the pins (fake-decaid/pins.json: Decent Sync at main
// eba5cf87, the v1.16.0 release being built): recordings/decent-sync.json (the
// state a served Machine starts from, its status naming `scan` and
// `questions`) and recordings/decent-sync-*.json; the save, in
// recordings/decent-sync-saves.json.
//
// - **status:** 200 `{ connected, served: true, machine, location }` when
//   served; any other state answers its refusal's HTTP status with `code` and
//   `message` beside the same fields: `captureOnly` (409, its Machine set; its
//   Location too when it is sharing turned off, none for `setState`, a Machine
//   at no Location), `hardwareMismatch` (409, no Machine), `serverTooOld` (503,
//   still connected), and `unreachable` (503, not connected, no Machine or
//   Location), which is also what a plugin not yet connected answers.
// - **Every other endpoint** refuses with the status's refusal while the
//   Machine is not served, but for the two the plugin answers without the
//   server: `reference` from the tablet's copy, and an edit of the tablet's
//   own Shot through Decaid.
// - **reference?recipe=<DYE2 record id>:** the record's `decentSyncId` is the
//   Recipe; a record with none, or no record, is `noSuchRecipe` (404).
//   `{ recipe, reference: { shot, recipe, referenceOf, rating, note,
//   profileDiffers } | null, source: 'server' }`. Unreachable or too old to
//   ask, a Recipe in a slot is answered from the copy with `source: 'tablet'`;
//   any other is refused so. A PUT `{ shotId }` chooses: a Shot the Location's
//   list lists, or one already a Reference Shot of its Recipes, else
//   `noSuchShot`; an Archived Recipe is `archived` (409). A tablet can't clear one.
// - **shots?limit=1..50&cursor=:** `{ shots, nextCursor }`, newest first by
//   pull time, then id; the cursor is the page's last Shot's pull time and id.
// - **shot?id=:** `{ shot, recipe, referenceOf }`, a Shot the list lists only,
//   else `noSuchShot`. A PUT `{ rating?, note? }` writes the tablet's own Shot
//   through Decaid's `PUT /shots/<id>` whatever the status, and any other
//   through the server, refused while it can't be asked. Answers
//   `{ rating, note }`.
// - **page:** a PUT `{ skinId, version?, loadedAt }` is kept and answered 204
//   whatever the status; a body of another shape is `invalidRequest` (400),
//   naming each field wrong, and any other method 405. `loadedAt` is an ISO
//   8601 instant at most a minute ahead of the fake's clock. Read from
//   loganfuller/decent-sync main at bdf23d36 (plugin/src/skin-page.ts, #661),
//   recorded by no scenario; a plugin from before it answers 404 `{ error:
//   'Not found' }`, as a test makes it with `fake.refuse`. The
//   plugin keeps a report only from a `Host` of localhost, 127.0.0.1 or
//   [::1]; the model keeps every one, as the page tests' page is at
//   127.0.0.1.
// - **scan:** a PUT `{ text }`, the text a scanned QR code held, or
//   `{ match }`, the id of one batch an earlier answer listed, has the server
//   find the Bean Batch and bring it to the Machine's Location. Read from
//   loganfuller/decent-sync main at 55856c22 (plugin/src/skin-api.ts
//   `answerScan` and `readScan`, server/src/library/batch-scans.service.ts,
//   scanned-text.ts, #708), recorded by no scenario but the status. The
//   pinned plugin has it, its status carrying `scan`, and so does the model,
//   with no batches of the server's until a test calls `canScan(batches)`; a
//   plugin from before it (a recording whose status names no `scan`) has no
//   such endpoint. The status carries `scan`: true while the plugin is
//   connected to a server that can be asked to, in every state, served or not. The request is
//   `invalidRequest` (400) for a body with neither or both, text over 2,048
//   characters or with a NUL or an unpaired surrogate, or a `match` that is no
//   id; `unreachable` while not connected and `serverTooOld` while the server
//   is from before the request, each before anything is asked; and the
//   status's refusal for a Machine not served. Matching, among batches not
//   Archived of Beans that are not, stops at the first step that finds any:
//   the whole text is a Batch Code, ignoring case and the white space around
//   it; or the text names a Bean, every word of the text in the Bean's roaster
//   and name, or every word of the Bean's name in the text, which matches each
//   of that Bean's batches. Text that is an Archived batch's code matches
//   nothing. One match, or a `match`, answers `{ outcome, batchId, beanId }`
//   with the tablet's own ids, once Decaid holds the batch un-archived:
//   `alreadyThere` and nothing changed; `moved`, from the one other Location
//   it was at, with its weight there; or `added`, from several or from none,
//   with no weight. Several answer `{ outcome: 'several', matches, more }`,
//   newest roast first, at most 20, each `{ id, roaster, name, roastDate,
//   batchCode }`; none, or a `match` naming no such batch, `{ outcome:
//   'noMatch' }`.
// - **ask, conversation, stop and answers:** a barista's Questions to the
//   server's built-in assistant. Read from loganfuller/decent-sync main at
//   02eb31d1 (plugin/src/skin-api.ts `answerAsk`, `readAsk`,
//   `answerConversation` and `answerStop`, server/src/skin-requests/
//   skin-requests.service.ts `ask` and `ownsQuestions`, server/src/questions/
//   questions.service.ts `store`, protocol/src/index.ts `QuestionPiece` and
//   `SkinConversation`, and the site's page for a Skin's author, #771 and
//   #772), recorded by no scenario but the status. The pinned plugin has
//   them, its status carrying `questions`, false as the stack's Location
//   answers none, and so does the model until a test calls `canAsk()`, which
//   offers them; a plugin from before them (a recording whose status names no
//   `questions`) has none of the three endpoints and no `answers` socket. The
//   status carries `questions`: true while the plugin is connected to a server
//   of that release, the Machine is served, and Questions are offered to it
//   (the server has its key and the Location answers them). The real journey
//   `@real-sync-ask` asks the pinned plugin and server, its answers scripted
//   on Decent Sync's fake model provider.
//   - **ask:** a POST `{ question, language, barista?, shot?, conversation? }`.
//     `invalidRequest` (400) for a body that is not one, a `language` that is
//     no tag, a `shot` that is no record id or a `conversation` that is no id;
//     `questionTooLong` (413) past 1,000 characters once trimmed; then
//     `unreachable` while not connected and `serverTooOld` while the server is
//     from before Questions, each before anything is asked; the status's
//     refusal for a Machine not served; `questionsNotOffered` (409); and, in
//     the server's order, `questionInFlight` (409) while one of the Machine's
//     has no end, `tooManyQuestions` (429) at its Questions an hour,
//     `noSuchConversation` (404) and `conversationFull` (409, at 10). Else
//     200 `{ questionId, conversationId }` at once, the Question stored.
//   - **answers:** each piece of an answer, `{ questionId, number, piece }`
//     with `step`, `text`, or `ended` and its `reason`, numbered from 1 within
//     its Question. The model answers nothing by itself: a test writes the
//     answer (`answerStep`, `answerText`, `answerEnd`), as the page tests'
//     model of the built-in assistant.
//   - **conversation?id=:** `{ conversationId, questions }`, oldest first,
//     each `{ questionId, question, answer, ended, reason?, lastPiece,
//     askedAt }`, the answer as the server last wrote it down. Refused as
//     `unreachable`, `serverTooOld`, `hardwareMismatch` or
//     `noSuchConversation`, and read whether or not Questions are still
//     offered.
//   - **stop:** a POST `{ question }` answers `{ questionId, ended }` with how
//     it had ended, and its `reason` where it failed, or null where it was
//     still being answered: its `end` piece then follows, as `stopped`.
//     Refused as `conversation` is, and as `noSuchQuestion`.
// - **changes:** `{ what: 'connection', connected }` as the connection comes
//   and goes, and `{ what: 'reference', recipe }` whenever the tablet's copy of
//   a slotted Recipe's reference changes or comes: chosen, its Shot rated or
//   noted, its Recipe renamed, on a reconnection for a copy that changed
//   meanwhile, and for every copy when sharing is turned on again (sharing off
//   empties them with no push). The plugin may push one twice; the model
//   pushes it once.
// - **The save into the Loaded Recipe (ADR-0022):** the plugin hears every
//   Workflow change Decaid announces, the plugin's own load aside. One naming
//   another Recipe than the one loaded (by its DYE2 record's `decentSyncId`, a
//   global id) is a load, saving nothing; the plugin starts having decided on
//   the Workflow it finds. Any other change while a Recipe is loaded is saved
//   into it, but not one changing the profile (as DYE2 fingerprints one), on
//   a Capture-only Machine (sharing off, or the server's word: the plugin
//   keeps the last it heard while it can't be asked, so it saves on through
//   an outage), or while DYE2 is not loaded. One save waits for the next
//   flush, covering the changes after it of the same Recipe, load and
//   profile; then, if the Workflow still names that Recipe on that profile
//   and no load came meanwhile, the plugin asks DYE2's `record` (`POST`, `{}`),
//   which writes the record and pushes on DYE2's `changed`. Its ask is not in
//   the fake's request log, since it is no request of the page's.
//
// What the test makes happen (`events`): the connection lost and found
// (`stopServer`, `startServer`), sharing off and on (`setSharing`), any other
// state (`setState`), the plugin never connected yet (`firstStart`), the plugin
// and server of the release that match scanned text (`canScan`) and of the one
// that answers Questions (`canAsk`), or of one from before both
// (`olderPlugin`), an answer written piece by piece
// (`answerStep`, `answerText`, `answerEnd`), a Conversation the server holds
// from before the page loaded (`heldConversation`), a Reference
// Shot chosen or cleared on the server, a Recipe renamed there, a Shot rated
// or noted there; and, as faults rather than rules, a frame of the test's own
// on `changes` (`push`), a Shot of the tablet's counted at the Location
// without a pour (`atLocation`), and the pieces of an answer lost on their way
// to the tablet (`answersLost`).
//
// Not kept: the server's own matching of a Shot's Profile (title, steps,
// temperatures and weight; the model matches the title alone, which tells the
// sample Profiles apart); a Shot's `unfinished`, which the server works out
// from its samples, recorded for the recorded Shots and false for one stored
// during a test; a rename reaching DYE2's record (the plugin writes it a poll
// later); the Library's sync (the records it leaves are recorded); a slot
// changed; Shots of another Location chosen as a Reference Shot; what the
// server does with a Shot stored while it refuses the Machine (the model
// lists it nowhere). Of the save into the Loaded Recipe: the saved dial-in
// reaching the server and its Recipes (the page reads the dial-in from DYE2's
// records); the plugin's own writes into the Workflow, a load's included;
// the rule for steam turned back on, which writes the Recipe's steam settings
// first (the model's machine has no steam); the Workflow's changes held back
// from the server while a save is under way; DYE2 seen as away only after two
// polls not loaded (the model: at once); the seconds DYE2 may take to read the
// machine's settings before it writes (the model saves at the next flush).
// Of a scan: text that is a URL or JSON holding a code, a date in the text
// narrowing a Bean's batches, the history entry and its credit, the weight
// leaving the other Location, and the seconds the tablet's record may take to
// arrive (the model writes Decaid's records as it answers).
// Of a Question: the built-in assistant itself, its model, tools and time
// limit (a test writes each piece and each end); what the Question's
// `language`, `barista` and `shot` change in an answer (they are kept for a
// test to read); the wait for the tablet to catch up before a Question is
// stored; the second or so between the pieces pushed and the answer written
// down (the model writes each piece down as it is pushed, unless a test holds
// one back); and a Stop reaching a Question as it ends by itself.
// Nor, seen in the recording and not modelled yet: the server unloading the
// Machine's Loaded Recipe as its sharing is turned off, which the plugin makes
// by clearing the Workflow's recipe (a DYE2 push follows).

import { copy, isObject } from './workflow.js';
import { localTime } from './machine.js';
import { profileFingerprint, recipeIdOf } from './dye2.js';

export const DECENT_SYNC_ID = 'decent-sync.reaplugin';
const DYE2_NAMESPACE = 'dye2.reaplugin';
const MAX_SHOTS_PAGE = 50;
const MAX_SHOT_RATING = 10;
const MAX_SKIN_NOTE_LENGTH = 40_000;
const MAX_ASKED_LENGTH = 2048;
const MAX_SOFTWARE_NAME_LENGTH = 200;
const MAX_LOAD_AHEAD_MS = 60_000;
const MAX_SCANNED_TEXT_LENGTH = 2048;
const MAX_BATCH_MATCHES = 20;
const MAX_QUESTION_LENGTH = 1000;
const MAX_CONVERSATION_QUESTIONS = 10;
const MAX_BARISTA_LENGTH = 200;
const MAX_RECORD_ID_LENGTH = 200;
const MAX_PIECE_TEXT_LENGTH = 2000;
const DEFAULT_QUESTIONS_PER_HOUR = 30;
const QUESTION_STEPS = ['locations', 'library', 'batches', 'machines', 'activity', 'settings', 'shots', 'steam', 'simulation'];
const QUESTION_ENDINGS = ['finished', 'stopped', 'failed'];
const QUESTION_FAILURES = ['providerError', 'providerDeclined', 'timeLimit', 'incomplete', 'interrupted', 'serverError'];
const LANGUAGE_TAG = /^[A-Za-z0-9-]{1,35}$/;
const BATCH_CODE_KEY = 'decentSyncBatchCode';
const GLOBAL_ID_KEY = 'decentSyncId';
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export const REFUSALS = {
    unreachable: { status: 503, message: "The Decent Sync server can't be reached from this tablet right now." },
    serverTooOld: { status: 503, message: 'The Decent Sync server this tablet is connected to is a release too old to ask. It can be asked once it is upgraded.' },
    captureOnly: { status: 409, message: 'This Machine is a Capture-only Machine: it is at no Location, or its sharing is off, so it takes no part in the Library.' },
    hardwareMismatch: { status: 409, message: 'The machine connected to this tablet is not the one this tablet\'s token was issued for, so the server serves it nothing until an Admin settles which Machine it is.' },
    noSuchShot: { status: 404, message: "No Shot at this Machine's Location has that id." },
    noSuchRecipe: { status: 404, message: 'No DYE2 recipe on this tablet with that id is a Recipe of this Machine\'s Location.' },
    notAtThisLocation: { status: 403, message: "That Recipe belongs to another Location than this Machine's, so its Reference Shot can't be chosen on this tablet." },
    archived: { status: 409, message: 'That Recipe is Archived. Its Reference Shot can be chosen once it is restored.' },
    questionsNotOffered: { status: 409, message: 'Questions are not offered to this Machine: its Location does not answer them, or the server has no key for the model provider.' },
    questionInFlight: { status: 409, message: 'Another Question from this Machine is still being answered. Ask again once it has ended, or stop it.' },
    tooManyQuestions: { status: 429, message: 'This Machine has asked as many Questions as it may in an hour. Ask again later.' },
    noSuchConversation: { status: 404, message: 'This Machine has no Conversation with that id.' },
    conversationFull: { status: 409, message: `A Conversation holds at most ${MAX_CONVERSATION_QUESTIONS} Questions. Start a new one.` },
    noSuchQuestion: { status: 404, message: 'This Machine has asked no Question with that id.' },
    questionTooLong: { status: 413, message: `A Question is at most ${MAX_QUESTION_LENGTH} characters.` },
    recipesUnread: { status: 500, message: "DYE2's recipes can't be read on this tablet right now." },
    shotUnwritten: { status: 500, message: "Decaid didn't take the edit of this tablet's own Shot." },
    invalidRequest: { status: 400, message: 'The request is not one this endpoint answers.' },
};
/** The states a Machine may be in other than served, and whether the plugin is connected in each. */
const NOT_SERVED = { captureOnly: true, hardwareMismatch: true, serverTooOld: true, unreachable: false };

const refusal = (code, body = {}, message = REFUSALS[code].message) => ({ status: REFUSALS[code].status, body: { ...body, code, message } });
const invalid = message => refusal('invalidRequest', {}, message);
const json = body => ({ status: 200, body });
const methodNotAllowed = (...allowed) => ({ status: 405, body: { error: `Only ${allowed.join(' and ')} ${allowed.length === 1 ? 'is' : 'are'} answered` } });
const GLOBAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const askable = value => typeof value === 'string' && value.length <= MAX_ASKED_LENGTH;
const recordedText = value => (typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' && value.trim() !== '' ? value : null);
const numberOf = value => (typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
const textOf = value => (typeof value === 'string' ? value : null);

/** `readScan` (skin-api.ts): what a scan asks, `{ text }` or `{ batchId }`, or what is wrong with it. */
export function readScan(body) {
    const NOTHING_TO_MATCH = "Give the text the scanned code held as text, or the id of a batch from an earlier answer's matches as match, in a JSON body.";
    if (!isObject(body)) return NOTHING_TO_MATCH;
    const { text, match } = body;
    if (text !== undefined && match !== undefined) return 'Give text or match, not both.';
    if (match !== undefined) return typeof match === 'string' && GLOBAL_ID.test(match) ? { batchId: match.toLowerCase() } : "Give match as the id of a batch from an earlier answer's matches.";
    if (text === undefined) return NOTHING_TO_MATCH;
    if (!(typeof text === 'string' && !text.includes('\u0000') && text.isWellFormed() && text.length <= MAX_SCANNED_TEXT_LENGTH)) {
        return `Give text as the text the scanned code held, of at most ${MAX_SCANNED_TEXT_LENGTH} characters, without a NUL or an unpaired surrogate.`;
    }
    return { text };
}

const storable = text => !text.includes('\u0000') && text.isWellFormed();

/**
 * `readAsk` (skin-api.ts): what a request to `ask` puts to the server, as
 * `{ text, language, barista?, shotId?, conversationId? }`; or, as text, what
 * is wrong with it; or null for a Question over the length.
 */
export function readAsk(body) {
    const NOTHING_TO_ASK = 'Give the Question as question and the language to answer in as language, such as en or pt-BR, in a JSON body.';
    if (!isObject(body)) return NOTHING_TO_ASK;
    const { question, language, barista, shot, conversation } = body;
    if (typeof question !== 'string' || question.trim() === '') return NOTHING_TO_ASK;
    const text = question.trim();
    if (text.length > MAX_QUESTION_LENGTH) return null;
    if (!storable(text)) return 'Give question as text without a NUL or an unpaired surrogate.';
    if (!(typeof language === 'string' && LANGUAGE_TAG.test(language))) return 'Give language as the language to answer in, a BCP 47 tag such as en or pt-BR.';
    if (barista !== undefined && typeof barista !== 'string') return "Give barista as the name the tablet's Workflow names, or leave it out.";
    // A name the server would not take is left out, rather than the Question refused.
    const named = typeof barista === 'string' ? barista.trim() : '';
    const kept = named !== '' && named.length <= MAX_BARISTA_LENGTH && storable(named) ? named : undefined;
    if (shot !== undefined && !(typeof shot === 'string' && RECORD_ID.test(shot))) return `Give shot as the id of the Shot in the graph, of at most ${MAX_RECORD_ID_LENGTH} characters, or leave it out.`;
    if (conversation !== undefined && !(typeof conversation === 'string' && GLOBAL_ID.test(conversation))) return 'Give conversation as the conversationId an earlier answer gave, to follow up in that Conversation, or leave it out to start one.';
    return { text, language, ...(kept !== undefined && { barista: kept }), ...(shot !== undefined && { shotId: shot }), ...(conversation !== undefined && { conversationId: conversation.toLowerCase() }) };
}

/** `wordsOf` (scanned-text.ts): the runs of letters and digits in some text, in lower case. */
const wordsOf = text => String(text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** `namesBean` (scanned-text.ts), with no date read out of the text: does the text name this Bean? */
export function namesBean(text, bean) {
    const words = wordsOf(text);
    const nameWords = wordsOf(bean.name);
    if (nameWords.length > 0 && nameWords.every(word => words.includes(word))) return true;
    if (words.length === 0) return false;
    const beanWords = new Set([...wordsOf(bean.roaster), ...nameWords]);
    return words.every(word => beanWords.has(word));
}

/** `shotRatingAndNote` (protocol): a Shot's rating and note as an edit answers them. */
export function ratingAndNote(record) {
    const annotations = isObject(record?.annotations) ? record.annotations : {};
    const { enjoyment, espressoNotes } = annotations;
    return {
        rating: typeof enjoyment === 'number' && Number.isFinite(enjoyment) ? enjoyment : null,
        note: typeof espressoNotes === 'string' && espressoNotes.trim() !== '' ? espressoNotes : null,
    };
}

/** `readEdit` (skin-api.ts): the fields an edit sets, or what is wrong with it. */
export function readEdit(body) {
    const NOTHING_TO_SET = "Give the Shot's rating, its note or both in a JSON body.";
    if (!isObject(body)) return NOTHING_TO_SET;
    const { rating, note, ...others } = body;
    const other = Object.keys(others)[0];
    if (other !== undefined) return `Only a Shot's rating and note can be set: ${JSON.stringify(other.slice(0, 40))} is neither.`;
    if (rating !== undefined && !(typeof rating === 'number' && rating >= 0 && rating <= MAX_SHOT_RATING)) return `Give rating as a number from 0 to ${MAX_SHOT_RATING}, where 0 is unrated.`;
    if (note !== undefined && !(typeof note === 'string' && !note.includes('\u0000') && note.isWellFormed() && note.length <= MAX_SKIN_NOTE_LENGTH)) {
        return `Give note as text of at most ${MAX_SKIN_NOTE_LENGTH} characters, where empty is none, without a NUL or an unpaired surrogate.`;
    }
    if (rating === undefined && note === undefined) return NOTHING_TO_SET;
    return { ...(rating !== undefined && { rating }), ...(note !== undefined && { note }) };
}

/** A time Decaid wrote local to `timeZone` with no offset (or UTC with a Z), as epoch milliseconds. */
export function instantOf(text, timeZone) {
    if (typeof text !== 'string') return null;
    if (/[zZ]$/.test(text)) return Date.parse(text);
    const asUtc = Date.parse(`${text.slice(0, 23)}Z`);
    if (Number.isNaN(asUtc)) return null;
    // The zone's offset at that moment, found from what it writes for a guess and corrected once.
    const offsetAt = ms => Date.parse(`${localTime(ms, timeZone).slice(0, 23)}Z`) - ms;
    const guess = asUtc - offsetAt(asUtc);
    return asUtc - offsetAt(guess);
}

/** `extractCurves` (extraction.ts): seconds from the first sample past the Preheat to the last, to the millisecond; null with no samples. */
export function shownDuration(record, timeZone) {
    const samples = Array.isArray(record?.measurements) ? record.measurements : [];
    const times = [];
    let preheatTimes = 0;
    let preheat = true;
    for (const sample of samples) {
        const machine = isObject(sample?.machine) ? sample.machine : {};
        if (preheat && machine.state?.substate !== 'preparingForShot') preheat = false;
        const at = instantOf(machine.timestamp, timeZone);
        if (at !== null && !Number.isNaN(at)) {
            times.push(at);
            if (preheat) preheatTimes += 1;
        }
    }
    if (!times.length) return null;
    const after = times.slice(preheatTimes);
    if (!after.length) return 0;
    return Math.round(Math.max(...after) - Math.min(...after)) / 1000;
}

/** `targetYield` (extraction.ts): the Workflow's yield above 0, or else the profile's target weight above 0. */
function targetYield(workflowYield, profileWeight) {
    const above = value => (value !== null && value > 0 ? value : null);
    const held = numberOf(workflowYield);
    return held !== null ? above(held) : above(numberOf(profileWeight));
}

const base64url = text => btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = text => decodeURIComponent(escape(atob(text.replace(/-/g, '+').replace(/_/g, '/'))));
const RECORD_ID = /^[A-Za-z0-9._:-]{1,200}$/;
/** A cursor the list gave, or null for text that is none (`readCursor`). */
function readCursor(text) {
    let value;
    try { value = JSON.parse(fromBase64url(text)); } catch { return null; }
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [pulledAt, id] = value;
    if (!Number.isInteger(pulledAt) || typeof id !== 'string' || !RECORD_ID.test(id)) return null;
    return [pulledAt, id];
}

/**
 * @param {{
 *   recording: object,
 *   decaid: { store: object, shots: object, library: { beans: object[], batches: object[] }, timeZone: string, now: () => number, nextId: () => string, putShot: (id: string, body: object) => { status: number, body: any } },
 *   announce: (frame: object) => void,
 *   announceAnswer: (frame: object) => void,
 *   moved?: (record: object) => object,
 * }} options
 *   `recording` is recordings/decent-sync.json; `announce` pushes on `changes`
 *   and `announceAnswer` on `answers`; `moved` moves a recorded Shot of another
 *   Machine in time as the fake moves its own.
 */
export function createDecentSync({ recording, decaid, announce, announceAnswer = () => {}, moved = record => record }) {
    const server = recording.server;
    const timeZone = decaid.timeZone;
    let state = 'served';
    let sharing = true;
    /** Whether the server last told the plugin its Machine is Capture-only: kept while it is out of reach or the Machine is mismatched (`setCaptureOnly`). */
    let captureOnly = false;
    const machine = copy(server.machine);
    const location = copy(server.location);
    const recipes = new Map(server.recipes.map(recipe => [recipe.id, copy(recipe)]));
    const profiles = copy(server.profiles);
    /** The tablet's own Shots at the Location, by id, and what the server worked out of each. */
    const own = new Map(Object.entries(server.own || {}).map(([id, values]) => [id, copy(values)]));
    /** Other Machines' Shots at the Location: the record whole as the server holds it, its Machine and Recipe. */
    const others = new Map((server.others || []).map(other => [other.shot.id, { ...copy(other), shot: moved(copy(other.shot)) }]));
    /** The tablet's copies, for each Recipe in a slot: the reference as last pushed, by Recipe id. */
    const copies = new Map();
    /** The tablet's Shots stored while the server was out of reach, which the plugin reports once it is back. */
    const unreported = new Set();

    const records = () => {
        const list = decaid.store.get(DYE2_NAMESPACE, 'recipes');
        return Array.isArray(list) ? list : null;
    };
    const recordIdOf = recipeId => (records() || []).find(row => row?.decentSyncId === recipeId)?.id ?? null;
    const skinRecipe = recipe => ({ id: recipe.id, name: recipe.name, recordId: recordIdOf(recipe.id) });

    // ── The save into the Loaded Recipe (`LoadedRecipes`).
    /** The Recipe the Workflow names, by the global id its DYE2 record carries (`loadable`, `dye2GlobalIdOf`), or null. */
    const loadedIn = workflow => {
        const recordId = recipeIdOf(workflow);
        const globalId = recordId && (records() || []).find(row => row && row.id === recordId)?.decentSyncId;
        return typeof globalId === 'string' && GLOBAL_ID.test(globalId) ? globalId.toLowerCase() : null;
    };
    /** `sharing()`: the plugin writes into the Workflow and saves into its recipes. */
    const saving = () => !captureOnly && decaid.dye2Loaded();
    let loadedRecipe = null;
    let loads = 0;
    let queuedSave = null;
    /** The plugin has decided on the Workflow as it stands: its Recipe loaded, nothing waiting. */
    const decided = () => {
        loadedRecipe = loadedIn(decaid.workflow());
        queuedSave = null;
    };
    decided();
    /**
     * The release that matches scanned text, where the recorded status says
     * `scan` or a test says so (`canScan`): whether its server can be asked
     * to, and the server's batches, each `{ id, batchCode, roastDate, roaster,
     * name, at, weight, archived, beanArchived, beanId, batchId }`, where `at`
     * is `here`, `one` (one other Location), `several` or `none`, and `beanId`
     * and `batchId` are the tablet's own ids for its records.
     */
    const recordedStatus = recording.status || {};
    let scans = 'scan' in recordedStatus ? { server: true, batches: [] } : null;
    /**
     * The plugin and server of the release that answers Questions (#771 and
     * #772), set by `canAsk`: whether the `server` is of that release, whether
     * Questions are `offered` to the Machine, how many it may ask an hour
     * (`perHour`), whether an answer's pieces are `lost` on their way to the
     * tablet, and the server's `questions`, oldest first. Null for a plugin
     * from before Questions. Where the recorded status says `questions`, the
     * plugin is of that release, offered Questions as it says.
     */
    let asks = 'questions' in recordedStatus ? { server: true, offered: recordedStatus.questions === true, perHour: DEFAULT_QUESTIONS_PER_HOUR, lost: false, questions: [] } : null;
    const servedNow = () => state === 'served' && sharing;
    const connected = () => state !== 'unreachable';
    const notServed = () => (state === 'served' ? (sharing ? null : 'captureOnly') : state);

    const ownRecord = id => (own.has(id) ? decaid.shots.get(id) : null);
    const wholeOf = id => ownRecord(id) || others.get(id)?.shot || null;
    const listed = id => own.has(id) && !!decaid.shots.get(id) || others.has(id);

    // A Shot's Recipe: the one its Workflow named, through the record that names it on its tablet.
    const recipeOfShot = id => {
        if (others.has(id)) return others.get(id).recipeId ? recipes.get(others.get(id).recipeId) || null : null;
        const recordId = ownRecord(id)?.workflow?.context?.extras?.dye?.recipeId;
        const recipeId = (records() || []).find(row => row?.id === recordId)?.decentSyncId;
        return recipeId ? recipes.get(recipeId) || null : null;
    };
    const shotProfileId = record => profiles.find(profile => profile.title === record?.workflow?.profile?.title)?.id ?? null;
    // The Recipes each Shot is the Reference Shot of: not Archived, by name ignoring case, then id.
    const referenceOf = id => [...recipes.values()]
        .filter(recipe => recipe.referenceShotId === id && !recipe.archived)
        .sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : a.id < b.id ? -1 : 1))
        .map(skinRecipe);

    function row(id) {
        const record = wholeOf(id);
        const context = record.workflow?.context || {};
        const annotations = isObject(record.annotations) ? record.annotations : {};
        const recipe = recipeOfShot(id);
        const other = others.get(id);
        return {
            id,
            pulledAt: new Date(instantOf(record.timestamp, other ? 'UTC' : timeZone)).toISOString(),
            machine: other ? copy(other.machine) : { id: machine.id, name: machine.name },
            onThisTablet: !other,
            recipe: recipe ? skinRecipe(recipe) : null,
            bean: { roaster: textOf(context.coffeeRoaster), name: textOf(context.coffeeName) },
            dose: numberOf(annotations.actualDoseWeight),
            targetDose: numberOf(context.targetDoseWeight),
            yield: numberOf(annotations.actualYield),
            targetYield: targetYield(context.targetYield, record.workflow?.profile?.target_weight),
            duration: shownDuration(record, other ? 'UTC' : timeZone),
            rating: numberOf(annotations.enjoyment),
            barista: textOf(context.baristaName),
            hasNote: recordedText(annotations.espressoNotes) !== null,
            unfinished: (other || own.get(id))?.unfinished === true,
            referenceOf: referenceOf(id),
        };
    }

    function referenceAnswer(recipe) {
        const id = recipe.referenceShotId;
        const record = id ? wholeOf(id) : null;
        if (!record) return { recipe: skinRecipe(recipe), reference: null };
        const pulledWith = recipeOfShot(id);
        const { note } = ratingAndNote(record);
        const named = recipe.profileId;
        return {
            recipe: skinRecipe(recipe),
            reference: {
                shot: copy(record),
                recipe: pulledWith ? skinRecipe(pulledWith) : null,
                referenceOf: referenceOf(id),
                rating: numberOf(record.annotations?.enjoyment),
                note,
                profileDiffers: typeof named === 'string' && shotProfileId(record) !== named,
            },
        };
    }

    // The copies follow the server while it serves the Machine: one that
    // changed or came new is kept, and its Recipe pushed (`keep` in
    // reference-copies.ts). A Machine not served has no slots, so it gets
    // none; what changed meanwhile comes once it is served again. The fake
    // starts with them held, as a plugin connected before.
    function refreshCopies({ quiet = false } = {}) {
        if (!servedNow()) return;
        for (const recipe of recipes.values()) {
            if (!recipe.slot) { copies.delete(recipe.id); continue; }
            const now = JSON.stringify(referenceAnswer(recipe));
            if (copies.get(recipe.id) === now) continue;
            copies.set(recipe.id, now);
            if (!quiet) announce({ what: 'reference', recipe: skinRecipe(recipe) });
        }
    }
    refreshCopies({ quiet: true });

    const statusBody = () => ({
        connected: connected(),
        served: servedNow(),
        machine: state === 'unreachable' || state === 'hardwareMismatch' || state === 'serverTooOld' ? null : { id: machine.id, name: machine.name },
        // Sharing off, the Machine is still at its Location, and the server names it.
        location: state === 'served' ? { id: location.id, name: location.name } : null,
        ...(scans ? { scan: connected() && scans.server } : {}),
        ...(asks ? { questions: connected() && asks.server && servedNow() && asks.offered } : {}),
    });
    const refused = () => {
        const code = notServed();
        return code ? refusal(code) : null;
    };

    function status(method) {
        if (method !== 'GET') return methodNotAllowed('GET');
        const code = notServed();
        return code ? refusal(code, statusBody()) : json(statusBody());
    }

    // ── A scan (`answerScan`, `BatchScansService`).
    const newestRoastFirst = (a, b) => ((a.roastDate || '') < (b.roastDate || '') ? 1 : (a.roastDate || '') > (b.roastDate || '') ? -1 : a.id < b.id ? -1 : 1);
    function matching(text) {
        const asked = text.trim().toLowerCase();
        if (asked === '') return [];
        const live = scans.batches.filter(batch => !batch.archived && !batch.beanArchived);
        const byCode = live.filter(batch => typeof batch.batchCode === 'string' && batch.batchCode.trim().toLowerCase() === asked);
        if (byCode.length) return byCode;
        // A label for a retired batch matches nothing, though it may name the Bean too.
        if (scans.batches.some(batch => typeof batch.batchCode === 'string' && batch.batchCode.trim().toLowerCase() === asked)) return [];
        return live.filter(batch => namesBean(text, batch));
    }
    // The tablet's records as the server writes them when a batch comes: its
    // bean where Decaid has none, and the batch, not archived, with its code,
    // the server's id for it, and what was moved with it.
    function bring(batch) {
        const outcome = batch.at === 'here' ? 'alreadyThere' : batch.at === 'one' ? 'moved' : 'added';
        if (outcome !== 'alreadyThere') {
            const at = localTime(decaid.now(), timeZone);
            const { beans, batches } = decaid.library;
            if (!beans.some(bean => bean.id === batch.beanId)) {
                beans.push({ id: batch.beanId, roaster: batch.roaster, name: batch.name, decaf: false, archived: false, createdAt: at, updatedAt: at });
            }
            const held = batches.find(record => record.id === batch.batchId);
            const record = {
                ...(held || { id: batch.batchId, beanId: batch.beanId, frozen: false, createdAt: at }),
                ...(batch.roastDate ? { roastDate: `${batch.roastDate}T00:00:00.000Z` } : {}),
                archived: false,
                extras: { ...(held?.extras || {}), [GLOBAL_ID_KEY]: batch.id, ...(batch.batchCode ? { [BATCH_CODE_KEY]: batch.batchCode } : {}) },
                updatedAt: at,
            };
            if (outcome === 'moved' && typeof batch.weight === 'number') record.weightRemaining = batch.weight;
            else delete record.weightRemaining;
            if (held) Object.assign(held, record);
            else batches.push(record);
            batch.at = 'here';
        }
        return json({ outcome, batchId: batch.batchId, beanId: batch.beanId });
    }
    function scan(method, body) {
        if (!scans) return { status: 404, body: { error: 'Not found' } };
        if (method !== 'PUT') return methodNotAllowed('PUT');
        const asking = readScan(body);
        if (typeof asking === 'string') return invalid(asking);
        if (!connected()) return refusal('unreachable');
        if (!scans.server) return refusal('serverTooOld');
        const not = refused();
        if (not) return not;
        const live = batch => !batch.archived && !batch.beanArchived;
        const found = asking.batchId !== undefined ? scans.batches.filter(batch => batch.id.toLowerCase() === asking.batchId && live(batch)) : matching(asking.text);
        if (found.length === 0) return json({ outcome: 'noMatch' });
        if (found.length === 1) return bring(found[0]);
        const listed = [...found].sort(newestRoastFirst);
        return json({
            outcome: 'several',
            matches: listed.slice(0, MAX_BATCH_MATCHES).map(batch => ({ id: batch.id, roaster: batch.roaster ?? null, name: batch.name ?? null, roastDate: batch.roastDate ?? null, batchCode: batch.batchCode ?? null })),
            more: listed.length > MAX_BATCH_MATCHES,
        });
    }

    // ── A barista's Questions (`answerAsk`, `QuestionsService`).
    const NOT_FOUND = { status: 404, body: { error: 'Not found' } };
    /** What the plugin refuses before the server is asked, and the server for a Machine it can't tell is this one. */
    const unasked = () => (!connected() ? refusal('unreachable') : !asks.server ? refusal('serverTooOld') : state === 'hardwareMismatch' ? refusal('hardwareMismatch') : null);
    const inFlight = () => asks.questions.find(question => question.ended === null) ?? null;
    const endOf = question => ({ ended: question.ended, ...(question.ended === 'failed' && question.reason ? { reason: question.reason } : {}) });
    function store(asking, conversationId) {
        const question = {
            id: decaid.nextId(), conversationId, question: asking.text, language: asking.language, barista: asking.barista ?? null, shotId: asking.shotId ?? null,
            answer: '', pieces: 0, written: { answer: '', lastPiece: 0 }, ended: null, reason: null, askedAt: decaid.now(),
        };
        asks.questions.push(question);
        return question;
    }
    function ask(method, body) {
        if (!asks) return NOT_FOUND;
        if (method !== 'POST') return methodNotAllowed('POST');
        const asking = readAsk(body);
        if (typeof asking === 'string') return invalid(asking);
        if (asking === null) return refusal('questionTooLong');
        if (!connected()) return refusal('unreachable');
        if (!asks.server) return refusal('serverTooOld');
        const not = refused();
        if (not) return not;
        if (!asks.offered) return refusal('questionsNotOffered');
        if (inFlight()) return refusal('questionInFlight');
        if (asks.questions.filter(question => question.askedAt > decaid.now() - 3_600_000).length >= asks.perHour) return refusal('tooManyQuestions');
        if (asking.conversationId !== undefined) {
            const before = asks.questions.filter(question => question.conversationId === asking.conversationId);
            if (before.length === 0) return refusal('noSuchConversation');
            if (before.length >= MAX_CONVERSATION_QUESTIONS) return refusal('conversationFull');
        }
        const question = store(asking, asking.conversationId ?? decaid.nextId());
        return json({ questionId: question.id, conversationId: question.conversationId });
    }
    function conversation(method, query) {
        if (!asks) return NOT_FOUND;
        if (method !== 'GET') return methodNotAllowed('GET');
        const id = query.get('id');
        if (!(typeof id === 'string' && GLOBAL_ID.test(id))) return invalid('Give id as the conversationId the answer to a Question gave.');
        const not = unasked();
        if (not) return not;
        const questions = asks.questions.filter(question => question.conversationId === id.toLowerCase());
        if (questions.length === 0) return refusal('noSuchConversation');
        return json({
            conversationId: id.toLowerCase(),
            questions: questions.map(question => ({ questionId: question.id, question: question.question, answer: question.written.answer, ...endOf(question), lastPiece: question.written.lastPiece, askedAt: new Date(question.askedAt).toISOString() })),
        });
    }
    /** One piece of the answer being written: counted, written down, and pushed to the tablet. */
    function sendPiece(fields, { pushed = true, written = true } = {}) {
        const question = asks && inFlight();
        if (!question) throw new Error('no Question is being answered');
        question.pieces += 1;
        if (fields.piece === 'text') question.answer += fields.text;
        if (fields.piece === 'end') Object.assign(question, { ended: fields.ended, reason: fields.reason ?? null });
        if (written || fields.piece === 'end') question.written = { answer: question.answer, lastPiece: question.pieces };
        if (pushed && !asks.lost) announceAnswer({ questionId: question.id, number: question.pieces, ...fields });
        return question.id;
    }
    function stop(method, body) {
        if (!asks) return NOT_FOUND;
        if (method !== 'POST') return methodNotAllowed('POST');
        const id = isObject(body) ? body.question : undefined;
        if (!(typeof id === 'string' && GLOBAL_ID.test(id))) return invalid('Give question as the questionId the answer to the Question gave, in a JSON body.');
        const not = unasked();
        if (not) return not;
        const question = asks.questions.find(asked => asked.id === id.toLowerCase());
        if (!question) return refusal('noSuchQuestion');
        if (question.ended !== null) return json({ questionId: question.id, ...endOf(question) });
        sendPiece({ piece: 'end', ended: 'stopped' });
        return json({ questionId: question.id, ended: null });
    }

    let shownPage = null;
    function page(method, body) {
        if (method !== 'PUT') return methodNotAllowed('PUT');
        const fields = isObject(body) ? body : {};
        const { skinId, version, loadedAt } = fields;
        const loadTime = typeof loadedAt === 'string' && INSTANT.test(loadedAt) ? Date.parse(loadedAt) : NaN;
        const problems = [
            ...(typeof skinId === 'string' && skinId !== '' && skinId.length <= MAX_SOFTWARE_NAME_LENGTH ? [] : ["Give skinId, the Skin's id as Decaid's Skin list names it"]),
            ...(version === undefined || version === null || (typeof version === 'string' && version.length <= MAX_SOFTWARE_NAME_LENGTH) ? [] : ['Give version as text, or leave it out']),
            ...(Number.isFinite(loadTime) && loadTime <= decaid.now() + MAX_LOAD_AHEAD_MS ? [] : ['Give loadedAt, when the page loaded, as an ISO 8601 time such as new Date(performance.timeOrigin).toISOString() gives']),
        ];
        if (problems.length) return invalid(`${problems.join('. ')}.`);
        shownPage = {
            skinId,
            ...(typeof version === 'string' && version !== '' ? { version } : {}),
            loadedAt: new Date(loadTime).toISOString(),
            reportedAt: new Date(decaid.now()).toISOString(),
        };
        return { status: 204 };
    }

    function shots(method, query) {
        if (method !== 'GET') return methodNotAllowed('GET');
        const limit = query.get('limit');
        const cursor = query.get('cursor');
        if (limit !== null && !(/^\d{1,3}$/.test(limit) && Number(limit) >= 1 && Number(limit) <= MAX_SHOTS_PAGE)) return invalid(`Give limit as a whole number from 1 to ${MAX_SHOTS_PAGE}.`);
        const badCursor = invalid('Give cursor as the nextCursor of the page before, or leave it out for the first page.');
        if (cursor !== null && !askable(cursor)) return badCursor;
        const not = refused();
        if (not) return not;
        const after = cursor === null ? undefined : readCursor(cursor);
        if (after === null) return badCursor;
        const size = limit === null ? MAX_SHOTS_PAGE : Number(limit);
        const rows = [...own.keys(), ...others.keys()].filter(listed).map(row)
            .sort((a, b) => (a.pulledAt < b.pulledAt ? 1 : a.pulledAt > b.pulledAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
            .filter(r => !after || Date.parse(r.pulledAt) < after[0] || (Date.parse(r.pulledAt) === after[0] && r.id > after[1]));
        const page = rows.slice(0, size);
        const last = page.at(-1);
        return json({ shots: page, nextCursor: rows.length > size && last ? base64url(JSON.stringify([Date.parse(last.pulledAt), last.id])) : null });
    }

    function shot(method, query, body) {
        if (method === 'PUT') return editShot(query, body);
        if (method !== 'GET') return methodNotAllowed('GET', 'PUT');
        const id = query.get('id');
        if (!askable(id) || id === '') return invalid("Give the Shot's id as id.");
        const not = refused();
        if (not) return not;
        if (!listed(id)) return refusal('noSuchShot');
        const recipe = recipeOfShot(id);
        return json({ shot: copy(wholeOf(id)), recipe: recipe ? skinRecipe(recipe) : null, referenceOf: referenceOf(id) });
    }

    function editShot(query, body) {
        const id = query.get('id');
        if (!askable(id) || id === '') return invalid("Give the Shot's id as id.");
        const fields = readEdit(body);
        if (typeof fields === 'string') return invalid(fields);
        const annotations = { ...(fields.rating !== undefined && { enjoyment: fields.rating }), ...(fields.note !== undefined && { espressoNotes: fields.note }) };
        // The tablet's own Shot: through Decaid, whatever the server.
        const held = decaid.putShot(id, { annotations });
        if (held.status !== 404) {
            if (held.status >= 400) return refusal('shotUnwritten', {}, `Decaid refused the edit of this tablet's own Shot (${held.status}).`);
            if (servedNow()) refreshCopies();
            return json(ratingAndNote(held.body));
        }
        const not = refused();
        if (not) return not;
        const other = others.get(id);
        if (!other) return refusal('noSuchShot');
        other.shot.annotations = { ...(other.shot.annotations || {}), ...annotations };
        refreshCopies();
        return json(ratingAndNote(other.shot));
    }

    function reference(method, query, body) {
        if (method !== 'GET' && method !== 'PUT') return methodNotAllowed('GET', 'PUT');
        const recordId = query.get('recipe');
        if (!askable(recordId) || recordId === '') return invalid("Give the id of the Recipe's DYE2 record on this tablet as recipe.");
        let shotId;
        if (method === 'PUT') {
            shotId = isObject(body) ? body.shotId : undefined;
            if (!askable(shotId) || shotId === '') return invalid("Give the Shot's id as shotId in a JSON body. A tablet can't clear a Reference Shot.");
        }
        const list = records();
        if (list === null) return refusal('recipesUnread');
        const recipeId = list.find(row => row?.id === recordId)?.decentSyncId;
        if (typeof recipeId !== 'string' || recipeId === '') return refusal('noSuchRecipe');
        const recipe = recipes.get(recipeId);
        if (method === 'GET') {
            const not = refused();
            if (!not) return recipe ? json({ ...referenceAnswer(recipe), source: 'server' }) : refusal('noSuchRecipe');
            // Only while the server can't be asked (out of reach, or too old to ask) does the copy answer.
            if (notServed() !== 'unreachable' && notServed() !== 'serverTooOld') return not;
            const held = copies.get(recipeId);
            return held ? json({ ...JSON.parse(held), source: 'tablet' }) : not;
        }
        const not = refused();
        if (not) return not;
        if (!recipe) return refusal('noSuchRecipe');
        if (recipe.archived) return refusal('archived');
        const readable = listed(shotId) || [...recipes.values()].some(r => r.referenceShotId === shotId && wholeOf(shotId));
        if (!readable) return refusal('noSuchShot', {}, 'No Shot this tablet may read whole has that id.');
        recipe.referenceShotId = shotId;
        refreshCopies();
        return json({ ...referenceAnswer(recipe), source: 'server' });
    }

    const recipeOfRecord = recordId => {
        const recipeId = (records() || []).find(row => row?.id === recordId)?.decentSyncId;
        const recipe = recipeId && recipes.get(recipeId);
        if (!recipe) throw new Error(`no Recipe of the Location has DYE2 record ${recordId}`);
        return recipe;
    };

    return {
        /** Decaid announced a Workflow change, from `previous` to `workflow` (`observe`, `decide`). */
        workflowChanged(previous, workflow) {
            const globalId = loadedIn(workflow);
            if (globalId !== loadedRecipe) {
                loadedRecipe = globalId;
                loads++;
                return;
            }
            if (globalId === null || !saving()) return;
            const fingerprint = profileFingerprint(workflow.profile);
            if (profileFingerprint(previous && previous.profile) !== fingerprint) return;
            const save = { globalId, load: loads, fingerprint };
            if (queuedSave && queuedSave.globalId === save.globalId && queuedSave.load === save.load && queuedSave.fingerprint === save.fingerprint) return;
            queuedSave = save;
        },
        /** The save waiting, made at the flush (`saveSoon`): DYE2's `record`, where the Workflow still names its Recipe on its profile. */
        settle() {
            const save = queuedSave;
            queuedSave = null;
            if (!save || loadedRecipe !== save.globalId || loads !== save.load || !saving()) return;
            const workflow = decaid.workflow();
            if (loadedIn(workflow) !== save.globalId || profileFingerprint(workflow.profile) !== save.fingerprint) return;
            // `recordIntoRecipe`: what DYE2 answers is reported to the server, which the model leaves out.
            decaid.record();
        },
        decided,
        /** Whether the plugin has a socket of that name: `answers` only from the release that answers Questions. */
        listens: endpoint => endpoint === 'changes' || endpoint === 'changed' || (endpoint === 'answers' && asks !== null),
        /** Answers a request to one of the plugin's endpoints, or null for none it has. */
        answer(method, endpoint, query, body) {
            switch (endpoint) {
                case 'status': return status(method);
                case 'shots': return shots(method, query);
                case 'shot': return shot(method, query, body);
                case 'reference': return reference(method, query, body);
                case 'skin': return method === 'GET' ? json(copy(recording.skin)) : null;
                case 'page': return page(method, body);
                case 'scan': return scan(method, body);
                case 'ask': return ask(method, body);
                case 'conversation': return conversation(method, query);
                case 'stop': return stop(method, body);
                default: return null;
            }
        },
        /**
         * A Shot the tablet stored: it joins the Location's Shots while the
         * Machine is served at it; stored while the server is out of reach,
         * once the plugin reports it, as the connection comes back. In any
         * other state (a Machine at no Location, or one the server refuses)
         * it joins no Location's.
         */
        shotStored(id) {
            if (own.has(id)) return;
            if (state === 'unreachable') unreported.add(id);
            else if (servedNow()) own.set(id, { unfinished: false });
        },
        /** A Shot of the tablet's own changed in Decaid: the copies follow. */
        ownShotChanged() {
            if (servedNow()) refreshCopies();
        },
        events: {
            /** The server stopped: the connection goes. */
            stopServer() {
                if (state === 'unreachable') return;
                state = 'unreachable';
                announce({ what: 'connection', connected: false });
            },
            /** The server back: the connection comes, and the copies that changed meanwhile are sent. */
            startServer() {
                if (state !== 'unreachable') return;
                state = 'served';
                captureOnly = !sharing;
                // Reported now, to a server that lists them only if the Machine shares.
                if (sharing) for (const id of unreported) if (!own.has(id)) own.set(id, { unfinished: false });
                unreported.clear();
                announce({ what: 'connection', connected: true });
                refreshCopies();
            },
            /**
             * The Machine's sharing turned off or on, on the server. Off, the
             * server sends each slot empty, which the plugin keeps with no push;
             * on again, every copy comes, and is pushed.
             */
            setSharing(on) {
                sharing = !!on;
                // The server tells every connection but a mismatched one (a server too old
                // to answer the plugin's asks included); one out of reach hears it once
                // connected.
                if (state !== 'unreachable' && state !== 'hardwareMismatch') captureOnly = state === 'captureOnly' || !sharing;
                if (!sharing) copies.clear();
                if (servedNow()) refreshCopies();
            },
            /**
             * Any state: 'served', or a refusal code (`captureOnly`,
             * `hardwareMismatch`, `serverTooOld`, `unreachable`), with no
             * push: for a state the page finds as it opens. 'unreachable' keeps
             * the copies, as a plugin connected before does.
             */
            setState(next) {
                if (next !== 'served' && !Object.hasOwn(NOT_SERVED, next)) throw new Error(`no such state: ${next}`);
                state = next;
                if (state === 'captureOnly') captureOnly = true;
                else if (state === 'served') captureOnly = !sharing;
                // A Capture-only Machine has no slots, so no copies, as sharing off leaves it.
                if (state === 'captureOnly') copies.clear();
                if (servedNow()) refreshCopies();
            },
            /**
             * The plugin installed and never connected, as on a tablet whose
             * Decaid has just started it for the first time: not connected,
             * holding no copy. `startServer()` connects it, and each copy then
             * comes and is pushed.
             */
            firstStart() {
                state = 'unreachable';
                captureOnly = false;
                copies.clear();
            },
            /**
             * The plugin of a release from before the scan and Questions:
             * its status names neither, and it has neither's endpoints nor
             * the `answers` socket.
             */
            olderPlugin() {
                scans = null;
                asks = null;
            },
            /**
             * The plugin, and its server, of the release that matches scanned
             * text (#708, after v1.14.0), with these the server's batches (see
             * `scans`). `server: false` is that plugin connected to a server
             * from before the request, as during an upgrade.
             */
            canScan(batches = [], { server = true } = {}) {
                for (const batch of batches) {
                    if (!GLOBAL_ID.test(batch.id ?? '')) throw new Error(`a batch's id is the server's, a global id: ${batch.id}`);
                    if (!['here', 'one', 'several', 'none'].includes(batch.at)) throw new Error(`no such place for a batch: ${batch.at}`);
                    if (!batch.beanId || !batch.batchId) throw new Error("a batch needs the tablet's ids for its records, beanId and batchId");
                }
                scans = { server, batches: batches.map(copy) };
            },
            /**
             * The plugin, and its server, of the release that answers
             * Questions (#771 and #772, after v1.15.2), which is one that
             * matches scanned text too. `server: false` is that plugin
             * connected to a server from before Questions, as during an
             * upgrade; `offered: false` a Location that answers none, or a
             * server with no key for the model provider; `perHour` how many
             * Questions the Machine may ask an hour.
             */
            canAsk({ server = true, offered = true, perHour = DEFAULT_QUESTIONS_PER_HOUR } = {}) {
                asks = { server, offered, perHour, lost: false, questions: asks ? asks.questions : [] };
                if (!scans) scans = { server: true, batches: [] };
            },
            /** The built-in assistant reads something: a `step` piece of the Question being answered. */
            answerStep(step, options) {
                if (!QUESTION_STEPS.includes(step)) throw new Error(`no such step: ${step}`);
                return sendPiece({ piece: 'step', step }, options);
            },
            /** It writes some of its answer: a `text` piece, or several for text past a piece's length. */
            answerText(text, options) {
                let id = null;
                for (let from = 0; from < text.length; from += MAX_PIECE_TEXT_LENGTH) id = sendPiece({ piece: 'text', text: text.slice(from, from + MAX_PIECE_TEXT_LENGTH) }, options);
                return id;
            },
            /** The Question ends: `finished`, `stopped`, or `failed` with its `reason`. */
            answerEnd(ended = 'finished', reason, options) {
                if (!QUESTION_ENDINGS.includes(ended)) throw new Error(`no such ending: ${ended}`);
                if (ended === 'failed' && !QUESTION_FAILURES.includes(reason)) throw new Error(`no such reason: ${reason}`);
                return sendPiece({ piece: 'end', ended, ...(ended === 'failed' ? { reason } : {}) }, options);
            },
            /**
             * The pieces of an answer lost on their way to the tablet, or
             * arriving again: as while the tablet's connection to the server is
             * down, when the Question still runs to its end and is stored. A
             * fault the test makes, not a rule.
             */
            answersLost(lost = true) {
                if (!asks) throw new Error('canAsk() first');
                asks.lost = !!lost;
            },
            /**
             * A Conversation the server holds from before the page loaded:
             * each `{ question, answer?, ended?, reason? }`, oldest first,
             * `ended` null for one still being answered. Answers its id.
             */
            heldConversation(questions) {
                if (!asks) throw new Error('canAsk() first');
                const conversationId = decaid.nextId();
                for (const held of questions) {
                    const question = store({ text: held.question, language: 'en' }, conversationId);
                    const answer = held.answer ?? '';
                    const ended = held.ended === undefined ? 'finished' : held.ended;
                    const pieces = (answer ? 1 : 0) + (ended === null ? 0 : 1);
                    Object.assign(question, { answer, pieces, written: { answer, lastPiece: pieces }, ended, reason: held.reason ?? null });
                }
                return conversationId;
            },
            /** A Recipe's Reference Shot chosen on the server, or cleared with null, by its DYE2 record's id. */
            chooseReference(recordId, shotId) {
                const recipe = recipeOfRecord(recordId);
                if (shotId !== null && !wholeOf(shotId)) throw new Error(`the server holds no Shot ${shotId}`);
                recipe.referenceShotId = shotId;
                refreshCopies();
            },
            /**
             * A frame on `changes` that no event of the model sends: a push the
             * plugin repeats, or a `what` a later release may add. A fault the
             * test makes, as `fake.refuse` is, not a rule.
             */
            push(frame) {
                announce(frame);
            },
            /**
             * The tablet's own Shot, already in Decaid, counted at the
             * Location, as one pulled while the Machine was there: for a test
             * that needs more of the Location's Shots than a pour each makes cheap.
             */
            atLocation(shotId) {
                if (!decaid.shots.get(shotId)) throw new Error(`Decaid holds no Shot ${shotId}`);
                if (!own.has(shotId)) own.set(shotId, { unfinished: false });
            },
            /** A Recipe renamed on the server, by its DYE2 record's id. */
            renameRecipe(recordId, name) {
                recipeOfRecord(recordId).name = name;
                refreshCopies();
            },
            /**
             * A Shot's rating or note edited on the server: the tablet's own
             * is written into Decaid as the plugin writes it, only the fields given.
             */
            editShot(shotId, { rating, note }) {
                const annotations = { ...(rating !== undefined && { enjoyment: rating }), ...(note !== undefined && { espressoNotes: note }) };
                if (own.has(shotId)) decaid.putShot(shotId, { annotations });
                else if (others.has(shotId)) others.get(shotId).shot.annotations = { ...(others.get(shotId).shot.annotations || {}), ...annotations };
                else throw new Error(`the server holds no Shot ${shotId}`);
                refreshCopies();
            },
        },
        /** What the test reads: the Location's Recipes, by their DYE2 record's id, with their Reference Shot. */
        recipe: recordId => copy(recipeOfRecord(recordId)),
        state: () => ({ state, sharing }),
        /** The server's batches as a scan reads them, each where it is now, or null for a plugin from before the request. */
        batches: () => (scans ? scans.batches.map(copy) : null),
        /** The server's Questions, oldest first, each as it was asked and as far as it is answered, or null for a plugin from before them. */
        questions: () => (asks ? asks.questions.map(({ written, pieces, ...question }) => copy(question)) : null),
        page: () => copy(shownPage),
        others: () => [...others.values()].map(other => copy(other)),
        own: () => [...own.keys()],
        machine: () => copy(machine),
        location: () => copy(location),
    };
}
