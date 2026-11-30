// What the modules under src/cafe/ may write, read off their source
// (docs/cafe/DESIGN.md, "Writing DYE2's records" and "Settings").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const CAFE_DIR = new URL('../src/cafe/', import.meta.url);
const SOURCES = readdirSync(CAFE_DIR).filter(name => name.endsWith('.js'))
    .map(name => ({ name, text: readFileSync(new URL(name, CAFE_DIR), 'utf8') }));

const filesWith = pattern => SOURCES.filter(({ text }) => pattern.test(text)).map(({ name }) => name);

test('one module writes DYE2\'s recipe records', () => {
    assert.deepEqual(filesWith(/\bsetDye2KvArray\b/), ['recipe-writer.js']);
});

test('no module reaches Decaid\'s store, or anything else, around api.js', () => {
    // A request of a module's own could write DYE2's records without the writer.
    assert.deepEqual(filesWith(/\bfetch\s*\(|\bXMLHttpRequest\b|\bsendBeacon\b|\bsetValueInStore\b/), []);
});

test('one module writes Decaid\'s store by key, in the streamlineCafe namespace', () => {
    // The page's own state: the choice of reference and the graph's view.
    assert.deepEqual(filesWith(/\b(setKVValue|deleteKVValue)\b/), ['cafe-store.js']);
    const store = SOURCES.find(({ name }) => name === 'cafe-store.js').text;
    assert.match(store, /const NAMESPACE = 'streamlineCafe';/);
    assert.deepEqual([...store.matchAll(/\b[gs]etKVValue\(([^,)]*)/g)].map(match => match[1]), ['NAMESPACE', 'NAMESPACE'], 'and reads and writes no other namespace');
});

test('the page reads Shots and the choice of reference through the Shot seam only', () => {
    assert.deepEqual(filesWith(/\bgetShots?\b|\bgetLatestShotSummary\b|\bgetShotIds\b/), ['shot-seam.js']);
    assert.deepEqual(filesWith(/\bREFERENCES_KEY\b/), ['cafe-store.js', 'shot-seam.js']);
    assert.deepEqual(filesWith(/from '\.\/tablet-shots\.js'/), ['shot-seam.js']);
    assert.deepEqual(filesWith(/from '\.\/plugin-shots\.js'/), ['shot-seam.js']);
    assert.deepEqual(filesWith(/from '\.\/shot-sources\.js'/), ['shot-seam.js']);
    assert.deepEqual(filesWith(/from '\.\.\/modules\/idb\.js'/), [], 'Streamline\'s shot cache is not a source');
});

test('the Shots list and a Shot by its id are read through the seam only', () => {
    // The list is the seam's page, read by the list's dialog, and its first
    // page by the barista's, for the names on recent Shots; a Shot by its id
    // is the seam's too, read by the graph alone, for an opened Shot.
    assert.deepEqual(filesWith(/\bshotsPage\b[^;]*from '\.\/shot-seam\.js'/), ['barista-dialog.js', 'shots-dialog.js']);
    assert.match(SOURCES.find(({ name }) => name === 'barista-dialog.js').text, /\bshotsPage\(null, PAGE_SIZE\)/, 'the first page only');
    assert.deepEqual(filesWith(/\bshotById\b[^;]*from '\.\/shot-seam\.js'/), ['graph.js']);
    assert.deepEqual(filesWith(/\bopenShot\b[^;]*from '\.\/graph\.js'/), ['shots-dialog.js'], 'and a Shot is opened only by the graph, told by the list');
});

test('a grinder\'s Shots are read through the seam only, by the grinder dialog', () => {
    // The setting a grinder was last used at comes from this tablet's own
    // Shots, on a served Machine too: the seam asks the tablet source alone.
    assert.deepEqual(filesWith(/\bgrinderShots\b[^;]*from '\.\/shot-seam\.js'/), ['grinder-dialog.js']);
    assert.deepEqual(filesWith(/\bgrinderShots\b/), ['grinder-dialog.js', 'shot-seam.js', 'shot-sources.js', 'tablet-shots.js']);
    const sources = SOURCES.find(({ name }) => name === 'shot-sources.js').text;
    assert.match(sources, /grinderShots: \(grinderId, limit\) => tablet\.grinderShots\(grinderId, limit\),/);
});

test('a choice in a pick dialog writes the Workflow, through its own writer, and no DYE2 record', () => {
    // Decent Sync records the Recipe's grinder, and a batch of its own Bean,
    // from the Workflow, and DYE2 saves the basket when the plugin asks it to
    // save the dial-in; the skin writes nothing onto a recipe for those, with
    // Decent Sync or without. The profile and another bean are the two choices
    // that write a record too, each only before its one Workflow write (the
    // test below).
    assert.deepEqual(filesWith(/\bupdateWorkflow\b/), ['barista-dialog.js', 'basket-dialog.js', 'bean-changer.js', 'grinder-dialog.js', 'profile-changer.js']);
    const writes = name => [...SOURCES.find(source => source.name === name).text.matchAll(/\bupdateWorkflow\(([^)]*)\)/g)].map(match => match[1]);
    assert.deepEqual(writes('grinder-dialog.js'), ["patch, 'cafe.grinder'"]);
    // A batch goes through Streamline's own bean writer, as its bean picker writes one.
    assert.deepEqual(writes('bean-changer.js'), ["patch, 'beans.select'"]);
    assert.deepEqual(writes('basket-dialog.js'), ["patch, 'cafe.basket'"]);
    assert.deepEqual(writes('profile-changer.js'), ["patch, 'cafe.profile'"]);
    // The barista's pick and the clear as the machine sleeps, each through the
    // page's write, which waits for a dial-in change still on its way.
    assert.deepEqual(writes('barista-dialog.js'), ["patch, 'cafe.barista'", "patch, 'cafe.barista'"]);
    const barista = SOURCES.find(source => source.name === 'barista-dialog.js').text;
    assert.equal([...barista.matchAll(/await write\(/g)].length, 2, 'both writes go through write()');
    for (const name of ['grinder-dialog.js', 'grinder-model.js', 'bean-dialog.js', 'bean-model.js', 'basket-dialog.js', 'basket-model.js', 'barista-dialog.js', 'barista-model.js', 'profile-dialog.js', 'profile-model.js', 'pick-dialog.js']) {
        const { text } = SOURCES.find(source => source.name === name);
        assert.doesNotMatch(text, /from '\.\/(recipe-writer|recipe-write|arrange)\.js'|save-recipe|\/record\b|setDye2Kv|setKVValue/, name);
    }
    assert.doesNotMatch(SOURCES.find(source => source.name === 'bean-dialog.js').text, /\bupdateWorkflow\b/);
});

test('the profile and another bean are the choices saved onto a DYE2 record, through the one writer', () => {
    // DYE2 unloads a recipe whose Workflow moves to a profile its record does
    // not hold, so the record takes the profile first (profile-change.js); and
    // a batch of another bean becomes the recipe's bean (bean-change.js). Of the
    // page's modules only these two changers, and arrange.js for the strip, may
    // ask the writer for anything.
    assert.deepEqual(filesWith(/from '\.\/recipe-writer\.js'/), ['arrange.js', 'bean-changer.js', 'profile-changer.js']);
    for (const name of ['profile-changer.js', 'bean-changer.js']) {
        const changer = SOURCES.find(source => source.name === name).text;
        assert.match(changer, /import \{ setRecipeFields \} from '\.\/recipe-writer\.js';/, name);
        assert.match(changer, /saveRecord: setRecipeFields,/, name);
    }
    assert.deepEqual(filesWith(/\bsetRecipeFields\b/), ['bean-changer.js', 'profile-changer.js', 'recipe-writer.js']);
    // What they decide is worked out where no browser global is touched (the
    // modules imported below, at load), and reaches Decaid, DYE2 and Streamline
    // only through what each changer hands it.
    const model = SOURCES.find(({ name }) => name === 'profile-change.js').text;
    assert.deepEqual([...model.matchAll(/^import .* from '([^']+)';$/gm)].map(match => match[1]), ['../modules/dye-selection.js', './recipe-name.js']);
    const bean = SOURCES.find(({ name }) => name === 'bean-change.js').text;
    assert.deepEqual([...bean.matchAll(/^import .* from '([^']+)';$/gm)].map(match => match[1]), ['../modules/bean-selection.js', './recipe-name.js', './profile-change.js']);
});

test('the bean dialog writes a batch through changeBean alone', () => {
    // The record first where it is another bean, then the Workflow, both in
    // bean-changer.js: the dialog adds no write of a DYE2 record or of the Workflow.
    assert.deepEqual(filesWith(/\bchangeBean\(/), ['bean-changer.js', 'bean-dialog.js']);
    assert.deepEqual(filesWith(/from '\.\/bean-changer\.js'/), ['bean-dialog.js', 'page.js']);
    const dialog = SOURCES.find(source => source.name === 'bean-dialog.js').text;
    assert.deepEqual([...dialog.matchAll(/\bchangeBean\(([^)]*)\)/g)].map(match => match[1]), ['{ bean: row.bean, batch: row.batch, recipeId: named, still }']);
    // What the dialog showed is asked again in the pick's turn.
    assert.match(dialog, /const still = \(\) => epoch\(\) === at && sameRecipeBean\(loaded, recipe\(\), own, read\.batches, read\.recipeBatch\);/);
    // Whether it writes the record is the same rule the line under the title follows.
    assert.match(dialog, /const named = writesRecord\(loaded, own, row\.bean\?\.id\) \? String\(loaded\.id\) : null;/);
    assert.match(SOURCES.find(source => source.name === 'bean-model.js').text, /if \(!writesRecord\(recipe, ownBeanId, highlightedId\)\) return line;/);
});

test('the bean dialog alone confirms its choice with a button; the grinder, basket and barista choose on a tap', () => {
    // The profile's button is its description pane's; the bean's is `confirm`.
    assert.deepEqual(filesWith(/^\s*confirm: \{/m), ['bean-dialog.js']);
    for (const name of ['grinder-dialog.js', 'basket-dialog.js', 'barista-dialog.js']) {
        const text = SOURCES.find(source => source.name === name).text;
        assert.match(text, /\bchoose\(\{/, `${name} still opens the shared dialog`);
        assert.doesNotMatch(text, /\b(confirm|pane):/, `${name} chooses on one tap`);
    }
    // The button chooses only a row it offers: never the row in use with nothing to confirm.
    const pick = SOURCES.find(source => source.name === 'pick-dialog.js').text;
    assert.match(pick, /confirmed\.use\.onclick = \(\) => \{ if \(heldRow && confirm\.use\(heldRow\)\) pick\(heldRow\); \};/);
});

test('the bean dialog alone scans a batch\'s QR code, and the scan writes nothing', () => {
    // The button is an option of the shared dialog that one caller takes.
    assert.deepEqual(filesWith(/^\s*scan: (ask|\{)/m), ['bean-dialog.js']);
    assert.deepEqual(filesWith(/from '\.\/scan-view\.js'/), ['bean-dialog.js']);
    for (const name of ['grinder-dialog.js', 'basket-dialog.js', 'barista-dialog.js', 'profile-dialog.js']) {
        assert.doesNotMatch(SOURCES.find(source => source.name === name).text, /\bscan\b/, `${name} has no scan`);
    }
    // The camera, the decoder and the choice of camera are the scan's own modules'.
    assert.deepEqual(filesWith(/\bgetUserMedia\b|\benumerateDevices\b/), ['scan-camera.js']);
    assert.deepEqual(filesWith(/\bloadQrDecoder\b/), ['scan-camera.js']);
    assert.deepEqual(filesWith(/\bBarcodeDetector\b/), [], 'the browser\'s own detector is not used');
    assert.deepEqual(filesWith(/\bCAMERA_KEY\b/), ['cafe-store.js', 'scan-view.js']);
    // A scan brings a batch to the Location; only "Use this batch" writes the Workflow.
    for (const name of ['scan-view.js', 'scan-camera.js', 'scan-model.js']) {
        assert.doesNotMatch(SOURCES.find(source => source.name === name).text, /\b(updateWorkflow|putWorkflow|changeBean|setRecipeFields|callPluginEndpoint)\b/, name);
    }
    // The decoder is the fork's one vendor, named in Streamline's loader.
    const loader = readFileSync(new URL('../src/modules/vendor-loader.js', import.meta.url), 'utf8');
    assert.match(loader, /export function loadQrDecoder\(\) \{\s*return loadScript\('src\/vendor\/jsQR\.js', 'jsQR'\);/, 'the hook is still in vendor-loader.js after a merge of Streamline');
});

test('the Shot seam\'s edit is the page\'s only way to change a Shot', () => {
    // Decaid's own Shot edit, and its delete, are named by the seam alone.
    assert.deepEqual(filesWith(/\b(updateShot|deleteShot)\b/), ['shot-seam.js', 'tablet-shots.js']);
    const tablet = SOURCES.find(({ name }) => name === 'tablet-shots.js').text;
    assert.doesNotMatch(tablet, /^import .*modules\/api\.js/m, 'the tablet source is handed Decaid\'s edit by the seam');
    // The plugin's edit is sent by the one module that speaks to the plugin.
    assert.deepEqual(filesWith(/shot\?id=/), ['decent-sync.js']);
    assert.deepEqual(filesWith(/\beditPluginShot\b/), ['shot-seam.js']);
    // And the page reaches either only through the seam.
    assert.deepEqual(filesWith(/\beditShot\b[^;]*from '\.\/shot-seam\.js'/), ['graph.js']);
});

test('one module speaks to Decent Sync\'s plugin', () => {
    // Its Status request has two readers, the dial-in label and the Shot seam,
    // and its Reference Shot is read and chosen through the seam alone.
    assert.deepEqual(filesWith(/decent-sync\.reaplugin/), ['decent-sync.js']);
    assert.deepEqual(filesWith(/\bconnectPluginMessages\b|\bconnectPluginPush\b|\bWebSocket\b/), ['decent-sync.js'], 'and its sockets, through api.js');
    assert.deepEqual(filesWith(/\bputPluginEndpointHere\b/), ['decent-sync.js'], 'and one report of the page, at its own host');
    // Ask's dialog is the third reader: it asks, reads and stops a Question
    // through this module, and hears the status for whether its button shows.
    assert.deepEqual(filesWith(/from '\.\/decent-sync\.js'/), ['ask-dialog.js', 'page.js', 'shot-seam.js']);
    // Its scan is named there alone, and handed to the bean dialog by the page.
    assert.deepEqual(filesWith(/'scan'/), ['decent-sync.js']);
    assert.deepEqual(filesWith(/\bscanBatch\b/), ['decent-sync.js', 'page.js']);
    assert.match(SOURCES.find(({ name }) => name === 'page.js').text, /scan: \(\) => \(scans \? scanBatch : null\)/, 'only where the status says it can be asked');
    assert.deepEqual(filesWith(/\b(readReference|chooseReference|onPush)\b/), ['decent-sync.js', 'plugin-shots.js', 'shot-seam.js']);
});

test('the plugin has two sockets: what changed, and the pieces of an answer', () => {
    // `changes` says that something changed, and the page reads it again. An
    // answer to a Question is not something to read again: it comes as it is
    // written, in pieces pushed only to the sockets open then, which the
    // plugin's contract puts on a socket of their own, `answers`. So the one
    // module opens that second socket, and no third.
    const sync = SOURCES.find(({ name }) => name === 'decent-sync.js').text;
    assert.deepEqual([...sync.matchAll(/\bconnectPluginMessages\(PLUGIN_ID, '([^']*)'/g)].map(match => match[1]), ['changes', 'answers']);
    assert.equal([...sync.matchAll(/\bconnectPluginMessages\(/g)].length, 2);
    // It is opened only once the status says Questions are offered: a plugin
    // from before them has no such socket, and would be asked for it for ever.
    assert.match(sync, /if \(answer && answer\.served === true && answer\.questions === true\) listenForAnswers\(\);/);
    assert.equal([...sync.matchAll(/\blistenForAnswers\(\)/g)].length, 2, 'its definition and that one call');
});

test('Ask speaks to the plugin through the one module, and keeps only the Conversation\'s id', () => {
    // The three requests are named in decent-sync.js alone, and made by the dialog alone.
    assert.deepEqual(filesWith(/[`'"]conversation\?/), ['decent-sync.js']);
    const sync = SOURCES.find(({ name }) => name === 'decent-sync.js').text;
    assert.match(sync, /callPluginEndpoint\(PLUGIN_ID, 'ask', asking, 'POST'\)/);
    assert.match(sync, /callPluginEndpoint\(PLUGIN_ID, 'stop', \{ question: questionId \}, 'POST'\)/);
    assert.deepEqual(filesWith(/\b(askQuestion|readConversation|stopQuestion|onAnswers)\b/), ['ask-dialog.js', 'decent-sync.js']);
    assert.deepEqual(filesWith(/from '\.\/ask-dialog\.js'/), ['start.js']);
    assert.deepEqual(filesWith(/from '\.\/ask-model\.js'/), ['ask-dialog.js']);
    // What the page keeps of a Conversation is its id, in the page's own store.
    assert.deepEqual(filesWith(/\bCONVERSATION_KEY\b/), ['ask-dialog.js', 'cafe-store.js']);
    assert.match(SOURCES.find(({ name }) => name === 'cafe-store.js').text, /export const CONVERSATION_KEY = 'askConversation';/);
    const dialog = SOURCES.find(({ name }) => name === 'ask-dialog.js').text;
    assert.deepEqual([...dialog.matchAll(/\bwriteCafe\(([^)]*)\)/g)].map(match => match[1]), ["CONVERSATION_KEY, id ?? ''"]);
    assert.doesNotMatch(dialog, /localStorage|sessionStorage|indexedDB/);
    // Nothing is asked again by itself: a Question is sent from a tap alone.
    assert.deepEqual([...dialog.matchAll(/\bsend\(([^)]*)\)/g)].map(match => match[1]), ['question', 'question', 'question'], 'its definition, the Send button and Ask again');
    assert.deepEqual([...dialog.matchAll(/\baskQuestion\(/g)].length, 1);
    // The machine seen asleep forgets the Conversation, told by the page as it clears the barista.
    assert.match(SOURCES.find(({ name }) => name === 'start.js').text, /initPage\(\{[^}]*onAsleep: askAsleep \}\)/);
    assert.match(SOURCES.find(({ name }) => name === 'page.js').text, /const clearAsleep = \(\) => \{\n    clearOnSleep\(\{ write: writePick, written: seeBarista \}\);\n    onAsleep\(\);\n\};/);
});

test('an answer is drawn as text by the renderer Derek\'s chat uses, and Derek stays off the page', () => {
    // The one thing the page takes from Streamline's chat with Derek is how it
    // draws an answer: paragraphs, bullets and bold, as nodes with their text
    // set, never as markup. The chat itself is opened nowhere.
    const derek = readFileSync(new URL('../src/modules/derek-modal.js', import.meta.url), 'utf8');
    assert.match(derek, /export function renderMarkdown\(el, text\) \{/, 'the hook is still in derek-modal.js after a merge of Streamline');
    assert.doesNotMatch(derek.slice(derek.indexOf('export function renderMarkdown'), derek.indexOf('function closeDerekModal')), /innerHTML|insertAdjacentHTML|outerHTML/);
    assert.deepEqual(filesWith(/derek/i), ['ask-dialog.js']);
    const dialog = SOURCES.find(({ name }) => name === 'ask-dialog.js').text;
    assert.match(dialog, /^import \{ renderMarkdown \} from '\.\.\/modules\/derek-modal\.js';$/m);
    assert.doesNotMatch(dialog, /openDerekModal|streamDerekAnswer|shareDerekAnswer/);
    assert.doesNotMatch(dialog, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, 'a Question and its answer are written as text');
    const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(index, /shot-history-panel/, 'the panel Streamline hangs "Discuss with Derek" on is not on the page');
});

test('one module names the plugin\'s `shots` and `shot` requests', () => {
    // The Location's list and a Shot whole: the endpoints are named in
    // decent-sync.js alone, and handed to the plugin source by the seam.
    assert.deepEqual(filesWith(/[`'"]shots?\?/), ['decent-sync.js']);
    assert.deepEqual(filesWith(/\b(listLocationShots|readLocationShot)\b/), ['shot-seam.js']);
    const sync = SOURCES.find(({ name }) => name === 'decent-sync.js').text;
    assert.match(sync, /export function listShots\(cursor, limit\) \{/);
    assert.match(sync, /export function readShot\(shotId\) \{/);
    // Whether a row is this machine's or its Location's is asked nowhere above the seam.
    for (const name of ['shots-dialog.js', 'graph.js', 'graph-state.js']) {
        const { text } = SOURCES.find(source => source.name === name);
        assert.doesNotMatch(text, /from '\.\/(tablet-shots|plugin-shots|shot-sources|sync-status|decent-sync)\.js'/, name);
    }
});

test('the fork\'s hooks are still in Streamline\'s chart, renderer and api modules', () => {
    const chart = readFileSync(new URL('../src/modules/chart.js', import.meta.url), 'utf8');
    assert.match(chart, /export function setChartOverlay\(overlay\) \{/);
    assert.match(chart, /export function setShotChooser\(chooser\) \{/);
    assert.match(chart, /const drawn = traces === chartTraces \? withCafeOverlay\(traces, layout, mode, 'main'\) : \{ traces, layout \};/, 'the overlay is on the chart\'s own lines only');
    assert.match(chart, /const \{ traces, layout \} = withCafeOverlay\(own, expandedLayout\(currentTheme, own, expandedXRange\(mode, own\)\), mode, 'expanded'\);/, 'and on the full-screen chart');
    assert.match(chart, /yref: 'paper',\s*name: stepName,/, 'a stage line keeps its step\'s name');
    assert.match(chart, /export function setLiveLineLabels\(on\) \{/);
    assert.match(chart, /layout\.annotations = isLiveShot && !cafeLiveLabels \? \[\] : getAnnotations\(\);/, 'live labels keep the end labels through a shot');
    assert.match(chart, /range: cafeLiveLabels \? cafeLiveXRange\(pendingTime\) : liveXRange\(pendingTime\),/, 'and leave them room on the live axis');
    assert.match(chart, /\.\.\.\(cafeLiveLabels \? \{ series: trace\.name \} : \{\}\),/, 'each label names its line');
    const renderer = readFileSync(new URL('../src/modules/echarts-renderer.js', import.meta.url), 'utf8');
    assert.match(renderer, /function cafeShapeLabel\(shape\) \{/);
    assert.match(renderer, /\.\.\.cafeShapeLabel\(shape\)/, 'and the renderer writes a stage line\'s name');
    assert.match(chart, /export function plotHistoricalShot\(measurements, workflow = null\) \{\s*if \(cafeShotChooser && !cafeShotChooser\(measurements, workflow\)\) return;/);
    const api = readFileSync(new URL('../src/modules/api.js', import.meta.url), 'utf8');
    assert.match(api, /export async function getShot\(id\) \{/);
    assert.match(api, /export function connectPluginMessages\(pluginId, endpoint, onMessage, onOpen\) \{/);
    assert.match(api, /export async function putPluginEndpointHere\(pluginId, endpoint, body\) \{/);
    assert.match(api, /fetch\(`http:\/\/\$\{window\.location\.hostname\}:\$\{REA_PORT\}\/api\/v1\/plugins\//, 'and it asks the page\'s own host, never reaHostname');
});

test('a reload Decent Sync asks for waits on what only the page knows', () => {
    const api = readFileSync(new URL('../src/modules/api.js', import.meta.url), 'utf8');
    assert.match(api, /export const firmwareFlashInProgress = \(\) => firmwareFlashInFlight;/, 'a firmware flash, read from the flag the flash sets');
    const ui = readFileSync(new URL('../src/modules/ui.js', import.meta.url), 'utf8');
    assert.match(ui, /export function sleepExitPending\(\) \{\s*try \{ return localStorage\.getItem\(SLEEP_EXIT_KEY\) !== null; \}/, 'and the marker a hold on Sleep leaves');
    assert.match(SOURCES.find(({ name }) => name === 'decent-sync.js').text,
        /reloadDeclined\(\{ flashing: firmwareFlashInProgress\(\), sleepExitPending: sleepExitPending\(\) \}\)/, 'both asked before the page loads again');
    assert.match(SOURCES.find(({ name }) => name === 'decent-sync.js').text, /if \(declined\) logger\.audit\(/, 'and a decline logged where a tablet keeps it, as logger.info is off');
});

test('the Grind row\'s hook is still in ui.js', () => {
    // A preset's name shows as it is, a number to the step's places, and − and +
    // step nothing from a row that holds no number (#42).
    const ui = readFileSync(new URL('../src/modules/ui.js', import.meta.url), 'utf8');
    assert.match(ui, /^import \{ grindText, grindNumber \} from '\.\.\/cafe\/grind-text\.js';$/m);
    assert.match(ui, /export function updateGrindDisplay\(grinderData\) \{[^}]*grindValueEl\.textContent = grindText\(grindValue, grindStepNow\(\)\);/);
    assert.match(ui, /\(val\) => grindText\(val, grindStepNow\(\)\),\s*updateGrindValue, undefined, \(\) => workflowGrinderRange\.max, grindNumber\);/, 'the Grind row\'s − and + paint as a read does, and read its number strictly');
    assert.match(ui, /export function setGrinderGrindStep\(step\) \{[^}]*repaintGrindNumber\(\); \}/, 'a connected grinder\'s step repaints the number');
    assert.match(ui, /export function setWorkflowGrindStep\(step\) \{[^}]*repaintGrindNumber\(\); \}/, 'the Workflow grinder\'s step repaints the number');
    assert.equal(ui.match(/let currentValue = readValue\(valueEl\);\s*if \(currentValue === null\) return;/g)?.length, 2, 'and − and + both step nothing from no number');
});

test('no module opens one of DYE2\'s pages', () => {
    // The page never leaves for DYE2's editor: recipes are made, chosen and
    // taken out of a slot here.
    assert.deepEqual(filesWith(/\bopenPluginOverlay\b|recipe-edit|\bopenGrinderSurface\b|grinder-picker/), []);
});

test('DYE2\'s selection is cleared in one place, after Streamline\'s strip module is told', () => {
    // Every request to DYE2's selection but a read is in arrange.js: the
    // unload's, which a tap on the loaded card and a recipe leaving its slot
    // both go through, and the check after a profile change marking its recipe
    // loaded again. unloadSelection calls forgetAppliedItem before the post
    // (test/cafe-recipe-loader.test.mjs); this keeps the post inside it, and
    // markLoaded's after its own call.
    const posts = SOURCES.flatMap(({ name, text }) => [...text.matchAll(/callPluginEndpoint\(\s*DYE2_PLUGIN_ID\s*,\s*'selection'\s*,([^)]*)\)/g)]
        .filter(match => !/'GET'/.test(match[1])).map(() => name));
    assert.deepEqual(posts, ['arrange.js', 'arrange.js']);
    const arrange = SOURCES.find(({ name }) => name === 'arrange.js').text;
    assert.match(arrange, /unloadSelection\(\{ forget: forgetAppliedItem, post: \(\) => callPluginEndpoint\(DYE2_PLUGIN_ID, 'selection', \{\}\) \}\)/);
    assert.match(arrange, /export async function markLoaded\(recipeId\) \{\n    forgetAppliedItem\(\);\n    await callPluginEndpoint\(DYE2_PLUGIN_ID, 'selection', \{ kind: 'recipe', id: recipeId \}\);\n\}/);
    assert.deepEqual(filesWith(/\bmarkLoaded\b/), ['arrange.js', 'profile-change.js', 'profile-changer.js']);
    assert.deepEqual(filesWith(/\bunloadSelection\b/), ['arrange.js', 'recipe-loader.js']);
    assert.deepEqual(filesWith(/\bclearSelection\b/), ['arrange.js', 'strip.js']);
});

test('Streamline\'s strip module is asked for three things only', () => {
    // Its apply, its start, and the one hook the fork added to it.
    const names = new Set();
    for (const { text } of SOURCES) {
        for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/modules\/dyeStrip\.js'/g)) {
            for (const name of match[1].split(',')) names.add(name.trim());
        }
    }
    assert.deepEqual([...names].sort(), ['applyRecipe', 'forgetAppliedItem', 'initDyeStrip']);
    const strip = readFileSync(new URL('../src/modules/dyeStrip.js', import.meta.url), 'utf8');
    assert.match(strip, /export function forgetAppliedItem\(\) \{\s*applySeq\+\+;/, 'the hook is still in dyeStrip.js after a merge of Streamline');
    // And the one in its applyRecipe: a recipe load keeps the barista
    // (test/cafe-barista-apply.test.mjs runs it).
    assert.match(strip, /\n    delete patch\.context\.baristaName;\n    const seq = \+\+applySeq;\n    await withAutoSaveSuppressed\(\(\) => updateWorkflow\(patch, 'dye\.applyRecipe'\)\);/,
        'the barista hook is still in applyRecipe after a merge of Streamline');
});

test('the machine seen asleep is announced from the one socket, and clears the barista', () => {
    // The fork's hook in api.js, beside Streamline's own espresso-start: the
    // first frame from a sleeping machine is seen too, as previousMachineState
    // starts out null.
    const api = readFileSync(new URL('../src/modules/api.js', import.meta.url), 'utf8');
    assert.match(api, /if \(stateValue === 'sleeping' && previousMachineState !== 'sleeping'\) document\.dispatchEvent\(new Event\('streamline:machine-asleep'\)\);/);
    assert.match(api, /let previousMachineState = null;/);
    // page.js clears the name; pick-dialog.js closes an open dialog, which
    // would sit over the screensaver.
    assert.deepEqual(filesWith(/streamline:machine-asleep/), ['page.js', 'pick-dialog.js']);
    assert.match(SOURCES.find(({ name }) => name === 'page.js').text,
        /addEventListener\('streamline:machine-asleep', clearAsleep\);[\s\S]*getMachineState\(\).then\(snapshot => \{ if \(asleep\(snapshot\)\) clearAsleep\(\); \}\)/,
        'and the state read once at start, for a page opened on a sleeping machine');
    assert.match(SOURCES.find(({ name }) => name === 'pick-dialog.js').text,
        /addEventListener\('streamline:machine-asleep', drop\);/, 'and an open dialog closes, as on a shot');
});

test('a return from a hold on Sleep clears the barista', () => {
    const ui = readFileSync(new URL('../src/modules/ui.js', import.meta.url), 'utf8');
    assert.match(ui, /export const cameBackFromSleepExit = \(\) => sleepExitReturned;/);
    assert.match(ui, /if \(deriveReturnWake\(currentMachineState\) !== 'wake'\) return;\s*sleepExitReturned = true;\s*document\.dispatchEvent\(new Event\('streamline:sleep-exit-return'\)\);/,
        'set, and announced, only where the return wakes the machine');
    assert.match(SOURCES.find(({ name }) => name === 'page.js').text,
        /addEventListener\('streamline:sleep-exit-return', clearAsleep\);\s*if \(cameBackFromSleepExit\(\)\) clearAsleep\(\);/,
        'heard while the page runs, and asked at its start, which comes after the return');
});

test('the barista lives in the Workflow alone', () => {
    // No copy in the page's own store, or in the browser's: DYE2's dashboard
    // field and the page then always agree.
    for (const name of ['barista-dialog.js', 'barista-model.js']) {
        const { text } = SOURCES.find(source => source.name === name);
        assert.doesNotMatch(text, /localStorage|sessionStorage|indexedDB|writeCafe|setKVValue/, name);
    }
    assert.doesNotMatch(SOURCES.find(({ name }) => name === 'cafe-store.js').text, /barista/i);
});

test('the profile dialog changes the profile through changeProfile alone', () => {
    // The record first, then the Workflow, both in profile-changer.js: the
    // dialog adds no write of a DYE2 record or of the Workflow.
    assert.deepEqual(filesWith(/\bchangeProfile\(/), ['profile-changer.js', 'profile-dialog.js']);
    assert.deepEqual(filesWith(/from '\.\/profile-changer\.js'/), ['page.js', 'profile-dialog.js']);
    const dialog = SOURCES.find(source => source.name === 'profile-dialog.js').text;
    assert.deepEqual([...dialog.matchAll(/\bchangeProfile\(([^)]*)\)/g)].map(match => match[1]), ['row.id, { recipeId: named }']);
    for (const name of ['profile-dialog.js', 'profile-model.js']) {
        const { text } = SOURCES.find(source => source.name === name);
        assert.doesNotMatch(text, /\b(updateWorkflow|putWorkflow|sendProfile|setActiveProfile|setRecipeFields|markLoaded|callPluginEndpoint)\b/, name);
    }
});

test('one module writes a batch\'s record: its weight alone, or its archive alone', () => {
    // The whole record is never sent: its `extras` hold Decent Sync's id and Batch Code.
    assert.deepEqual(filesWith(/\b(updateBeanBatch|createBeanBatch|deleteBeanBatch|updateBean|createBean|deleteBean)\b/), ['batch-writer.js']);
    const writer = SOURCES.find(({ name }) => name === 'batch-writer.js').text;
    assert.deepEqual([...writer.matchAll(/\bupdateBeanBatch\(([^;]*)\);/g)].map(match => match[1]), ['encodeURIComponent(String(batchId)), patch']);
    assert.deepEqual([...writer.matchAll(/\bwrite\(batchId, ([^)]*\))\)/g)].map(match => match[1]), ['weightWrite(left)', 'finishWrite()']);
    const model = SOURCES.find(({ name }) => name === 'weight-model.js').text;
    assert.match(model, /\? \{ weightRemaining: left \} : null;/);
    assert.match(model, /return \{ archived: true \};/);
    assert.deepEqual(filesWith(/from '\.\/batch-writer\.js'/), ['bean-dialog.js']);
});

test('the bean dialog alone enters a batch\'s weight, which writes no Workflow or recipe and asks the plugin nothing', () => {
    assert.deepEqual(filesWith(/^\s*weigh: \{/m), ['bean-dialog.js']);
    assert.deepEqual(filesWith(/from '\.\/weight-view\.js'/), ['bean-dialog.js']);
    for (const name of ['grinder-dialog.js', 'basket-dialog.js', 'barista-dialog.js', 'profile-dialog.js']) {
        assert.doesNotMatch(SOURCES.find(source => source.name === name).text, /\bweigh\b/, `${name} has no weight to enter`);
    }
    for (const name of ['weight-view.js', 'weight-model.js', 'batch-writer.js', 'cafe-settings.js', 'cafe-settings-draft.js']) {
        const { text } = SOURCES.find(source => source.name === name);
        assert.doesNotMatch(text, /\b(updateWorkflow|putWorkflow|changeBean|setRecipeFields|callPluginEndpoint|putPluginEndpointHere)\b|from '\.\/(decent-sync|sync-status|recipe-writer)\.js'/, name);
    }
    // The container's weight is the skin's own, kept through its one store module.
    assert.deepEqual(filesWith(/\bCONTAINER_KEY\b/), ['bean-dialog.js', 'cafe-settings-draft.js', 'cafe-settings.js', 'cafe-store.js']);
    assert.match(SOURCES.find(({ name }) => name === 'cafe-store.js').text, /export const CONTAINER_KEY = 'batchContainerWeight';/);
});

test('no module writes Streamline\'s strip mode', () => {
    assert.deepEqual(filesWith(/\bsetStripMode\b|dyeStripMode/), []);
});

test('the modules the page\'s decisions live in touch no browser global at load', async () => {
    assert.equal(typeof globalThis.window, 'undefined');
    assert.equal(typeof globalThis.document, 'undefined');
    for (const name of ['finished-batch.js', 'recipe-write.js', 'slot-menu.js', 'translations.js', 'shot-model.js', 'shot-list.js', 'tablet-shots.js', 'plugin-shots.js', 'shot-sources.js', 'sync-status.js', 'reference-overlay.js', 'comparison.js', 'stage-names.js', 'remarks.js', 'graph-state.js', 'grinder-model.js', 'bean-model.js', 'basket-model.js', 'barista-model.js', 'page-model.js', 'recipe-name.js', 'profile-change.js', 'profile-model.js', 'bean-change.js', 'page-report.js', 'scan-model.js', 'weight-model.js', 'ask-model.js']) {
        await assert.doesNotReject(import(new URL(name, CAFE_DIR)), name);
    }
});

test('the graph\'s Shot is assigned only from what graph-state.js answers', () => {
    // graph.js keeps the module's state whole: it never sets the Shot in the
    // graph, its reference or its rating and note itself.
    const graph = SOURCES.find(({ name }) => name === 'graph.js').text;
    assert.deepEqual([...graph.matchAll(/\bstate\s*=(?!=)[^;]*/g)].map(match => match[0]), ['state = initialGraphState()', 'state = step.state', 'state = initialGraphState()']);
    assert.doesNotMatch(graph, /\b(latest|reference|remarks|recipe|live|settling|handed)\s*=(?!=)/);
    assert.doesNotMatch(graph, /\bstate\.\w+\s*=(?!=)/);
});
