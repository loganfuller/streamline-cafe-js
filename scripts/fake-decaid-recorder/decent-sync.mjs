// The second setup of the pinned real stack: Decent Sync's server
// (fake-decaid/pins.json: its published image, or an image built from the
// pinned commit) with its PostgreSQL and its scripted fake model provider, on a
// Docker network of its own, the pinned plugin installed on the recorder's
// Decaid and connected as a Machine at a Location, and a second Decaid (a
// simulated Bengle, with the pinned DYE2) connected as a second Machine there.
// The fake plugin (fake-decaid/decent-sync.js) is recorded against it. How to
// run it is in docs/cafe/TESTING.md.

import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { asset, fetched, standUp, CACHE, LABEL, PINS } from './stack.mjs';

export const PLUGIN = 'decent-sync.reaplugin';
export const LOCATION = 'Sample Cafe';
export const MACHINE = 'Sample Machine';
export const MACHINE_TWO = 'Sample Machine Two';
// A throwaway server's, bound to this computer's loopback only: fixed, so a
// kept stack can be signed in to again (`serverClient`).
export const EMAIL = 'admin@sample.invalid';
export const PASSWORD = 'sample-admin-password-1';
// Any key: the fake provider takes every one, and the server asks it nothing without one.
const PROVIDER_KEY = 'fake-provider-key-for-the-cafe-stack';
const PROVIDER_IMAGE = 'node:26-bookworm-slim';
const HERE = dirname(fileURLToPath(import.meta.url));

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Until `check()` answers something truthy, every `every` ms, for up to `timeout` ms: its answer, or null. */
export async function until(check, { timeout = 60_000, every = 500 } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
        let got = null;
        try { got = await check(); } catch { got = null; }
        if (got) return got;
        if (Date.now() > deadline) return null;
        await sleep(every);
    }
}

/** A client for a Decaid's REST API: answers JSON, throws on an error status. */
export function decaidClient(api, token) {
    return async function decaid(method, path, body, { manage = false } = {}) {
        const res = await fetch(`${api}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', ...(manage ? { Authorization: `Bearer ${token}` } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
        try { return text ? JSON.parse(text) : null; } catch { return text; }
    };
}

/**
 * Stands up the server, its database, its fake model provider where the pins
 * name one, and the network the Decaids reach it on, then connects `first`
 * (the recorder's stack) as the Location's first Machine, and a second Decaid
 * as its second. Answers what the recorder needs, and `stop()`, which removes
 * everything it made; a start that fails removes it too.
 *
 * The provider is a container of its own, so it outlasts the server's outage
 * (`stopServer`). The server is given its address and a key, so Questions are
 * available; no Location answers them until an Admin switches it on.
 *
 * @param {{ first: { id: string, api: string, token: string }, port?: number, secondPort?: number, providerPort?: number }} options
 */
export async function standUpSync({ first, port = 18159, secondPort = 18158, providerPort = 18160 }) {
    const tag = randomBytes(4).toString('hex');
    const network = `cafe-fake-decaid-net-${tag}`;
    const dbName = `cafe-fake-decaid-db-${tag}`;
    const serverName = `cafe-fake-decaid-sync-${tag}`;
    const providerName = `cafe-fake-decaid-provider-${tag}`;
    const made = { network: null, containers: [], second: null };
    const stop = () => {
        made.second?.stop();
        for (const id of made.containers.reverse()) {
            try { docker('rm', '-f', id); } catch (error) { console.error(`could not remove container ${id.slice(0, 12)}: ${error.message.split('\n')[0]}`); }
        }
        if (made.network) {
            try { docker('network', 'disconnect', '-f', made.network, first.id); } catch { /* gone with its container */ }
            try { docker('network', 'rm', made.network); } catch (error) { console.error(`could not remove network ${made.network}: ${error.message.split('\n')[0]}`); }
        }
    };
    try {
        made.network = docker('network', 'create', '--label', `${LABEL}=recorder`, network) && network;
        // The database's password is the server's only, on a network nothing else is on.
        const dbPassword = randomBytes(12).toString('hex');
        made.containers.push(docker('run', '-d', '--name', dbName, '--label', `${LABEL}=recorder`, '--network', network,
            '-e', 'POSTGRES_USER=decent_sync', '-e', `POSTGRES_PASSWORD=${dbPassword}`, '-e', 'POSTGRES_DB=decent_sync', 'postgres:17'));
        // The server exits at start if its database isn't accepting connections yet.
        if (!await until(() => { docker('exec', dbName, 'pg_isready', '-U', 'decent_sync', '-d', 'decent_sync'); return true; }, { timeout: 60_000 })) throw new Error('PostgreSQL did not start in 60 s');
        await sleep(1500);
        const { image, pluginFiles, providerFile } = await prepareSync();
        const provider = providerFile ? await startProvider({ name: providerName, network, port: providerPort, file: providerFile, made }) : null;
        const url = `http://127.0.0.1:${port}`;
        made.containers.push(docker('run', '-d', '--name', serverName, '--label', `${LABEL}=recorder`, '--network', network,
            '-e', `DATABASE_URL=postgresql://decent_sync:${dbPassword}@${dbName}:5432/decent_sync`,
            '-e', `PUBLIC_URL=${url}`, '-e', 'DRAIN_GRACE_SECONDS=0',
            ...(provider ? ['-e', `ANTHROPIC_BASE_URL=${provider.forServer}`, '-e', `ANTHROPIC_API_KEY=${PROVIDER_KEY}`] : []),
            '-p', `127.0.0.1:${port}:3000`, image));
        const server = serverClient(url);
        if (!await until(async () => (await fetch(`${url}/api/setup`)).ok, { timeout: 120_000, every: 1000 })) {
            throw new Error(`the server did not answer in 120 s:\n${docker('logs', '--tail', '40', serverName)}`);
        }
        const running = await (await fetch(`${url}/api/version`).catch(() => null))?.json().catch(() => null);
        if (running?.version && running.version !== PINS.decentSync.version) throw new Error(`Decent Sync ${running.version} is running, pinned ${PINS.decentSync.version}`);
        await server('POST', '/setup', { name: 'Sample Admin', email: EMAIL, password: PASSWORD });
        const { location } = await server('POST', '/locations', { name: LOCATION, timeZone: 'UTC' });
        const forTablet = `http://${serverName}:3000`;

        docker('network', 'connect', network, first.id);
        const firstDecaid = decaidClient(first.api, first.token);
        const machine = await connect({ server, decaid: firstDecaid, name: MACHINE, location, pluginFiles, forTablet });

        made.second = await standUp({ port: secondPort, devices: ['bengle', 'scale'] });
        docker('network', 'connect', network, made.second.id);
        const secondDecaid = decaidClient(made.second.api, made.second.token);
        // Streamline's "DYE2 on" setting, as on a tablet the skin runs on.
        await secondDecaid('POST', '/store/streamlineSettings/streamline.dye2Enabled', 'true');
        const machineTwo = await connect({ server, decaid: secondDecaid, name: MACHINE_TWO, location, pluginFiles, forTablet });

        return {
            server, url, location, machine, machineTwo,
            /** The server's container, and its address as the Decaids reach it. */
            serverName, forTablet,
            /** The fake model provider: its address from this computer, where it is scripted (`/fake/*`), and its container; null where the pins name none. */
            provider: provider && { url: provider.url, name: providerName },
            first: firstDecaid,
            second: { ...made.second, decaid: secondDecaid },
            /** The server stopped and started, as an outage: its container, so the plugin loses its connection. */
            stopServer: () => docker('stop', '-t', '2', serverName),
            startServer: async () => {
                docker('start', serverName);
                if (!await until(async () => (await fetch(`${url}/api/setup`)).ok, { timeout: 120_000, every: 1000 })) throw new Error('the server did not answer again in 120 s');
                await server('POST', '/session', { email: EMAIL, password: PASSWORD });
            },
            stop,
        };
    } catch (error) {
        stop();
        throw error;
    }
}

/** The server's REST API as its signed-in Admin. A request with no Origin is a non-browser client's, which it takes from anywhere. */
export function serverClient(url) {
    let cookie = '';
    return async function server(method, path, body) {
        const res = await fetch(`${url}/api${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const set = res.headers.getSetCookie();
        if (set.length) cookie = set.map(line => line.split(';')[0]).join('; ');
        const text = await res.text();
        if (!res.ok) throw new Error(`${method} /api${path} answered ${res.status}: ${text.slice(0, 300)}`);
        try { return text ? JSON.parse(text) : null; } catch { return text; }
    };
}

let prepared = null;

/**
 * What the second setup needs from Decent Sync's pin, made ready once: the
 * server's image, the plugin's files and the fake model provider's (null where
 * the pins name none). The stack calls it again as it stands the server up; a
 * caller with other work first calls it early, as building an image from a
 * commit takes minutes.
 */
export function prepareSync() {
    prepared ||= Promise.all([serverImage(), pluginSource(), providerSource()])
        .then(([image, pluginFiles, providerFile]) => ({ image, pluginFiles, providerFile }));
    return prepared;
}

let tree = null;

/**
 * The pinned commit's files, downloaded once into the cache and unpacked: the
 * directory they are in. Only a pin at a commit (`commit`, for a release still
 * being built) has one; a release's server and plugin are its published files.
 */
function commitTree() {
    tree ||= unpackCommit();
    return tree;
}

async function unpackCommit() {
    const { repo, commit } = PINS.decentSync;
    const dir = join(CACHE, `decent-sync-${commit}`);
    if (existsSync(join(dir, 'Dockerfile'))) return dir;
    const url = `https://codeload.github.com/${repo}/tar.gz/${commit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    await mkdir(CACHE, { recursive: true });
    const part = `${dir}.${randomBytes(4).toString('hex')}.part`;
    try {
        await mkdir(part);
        await writeFile(`${part}.tar.gz`, Buffer.from(await res.arrayBuffer()));
        execFileSync('tar', ['-xzf', `${part}.tar.gz`, '-C', part, '--strip-components=1']);
        await rename(part, dir);
    } finally {
        await rm(part, { recursive: true, force: true });
        await rm(`${part}.tar.gz`, { force: true });
    }
    return dir;
}

/**
 * The server's image: the release's published one, or for a pin at a commit
 * one built from it once and kept under the commit's name. It is built for
 * this computer's own platform, which Decent Sync's Dockerfile names for its
 * build stage only to cross-build, and which Docker's builder before BuildKit
 * can't read.
 */
async function serverImage() {
    const { commit, image } = PINS.decentSync;
    if (!commit) return image;
    const tag = `streamline-cafe-decent-sync:${commit.slice(0, 12)}`;
    if (docker('images', '-q', tag)) return tag;
    const dir = await commitTree();
    const dockerfile = join(dir, 'Dockerfile.cafe-stack');
    await writeFile(dockerfile, (await readFile(join(dir, 'Dockerfile'), 'utf8')).replaceAll('--platform=$BUILDPLATFORM ', ''));
    console.log(`building Decent Sync's server at ${commit.slice(0, 12)} (once; a few minutes)`);
    await promisify(execFile)('docker', ['build', '-q', '--label', `${LABEL}=image`, '-f', dockerfile, '-t', tag, dir], { maxBuffer: 64 * 1024 * 1024 })
        .catch(error => { throw new Error(`Decent Sync's server did not build at ${commit.slice(0, 12)}:\n${String(error.stderr).slice(-2000)}`); });
    return tag;
}

/** The pinned plugin's manifest and code: from its release asset, checked against its sum, or from the pinned commit's tree. */
async function pluginSource() {
    if (PINS.decentSync.commit) {
        const dir = join(await commitTree(), PLUGIN);
        return checked(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), await readFile(join(dir, 'plugin.js'), 'utf8'));
    }
    const zip = await asset(PINS.decentSync.repo, `v${PINS.decentSync.version}`, PINS.decentSync.asset);
    const dir = await mkdtemp(join(tmpdir(), 'cafe-decent-sync-plugin-'));
    try {
        execFileSync('unzip', ['-q', '-o', zip, '-d', dir]);
        return checked(JSON.parse(await readFile(join(dir, PLUGIN, 'manifest.json'), 'utf8')), await readFile(join(dir, PLUGIN, 'plugin.js'), 'utf8'));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

function checked(manifest, plugin) {
    if (manifest.version !== undefined && manifest.version !== PINS.decentSync.version) throw new Error(`the plugin says ${manifest.version}, pinned ${PINS.decentSync.version}`);
    return { manifest, plugin };
}

/** Decent Sync's fake model provider, its server/test/support/fake-provider.mjs at the pinned commit or release, checked against its pinned sum; null where the pins name none. */
function providerSource() {
    const { repo, commit, version, fakeProvider } = PINS.decentSync;
    if (!fakeProvider) return null;
    const ref = commit || `v${version}`;
    return fetched(`https://raw.githubusercontent.com/${repo}/${ref}/server/test/support/fake-provider.mjs`,
        { name: `decent-sync-fake-provider-${ref.slice(0, 12)}.mjs`, sha256: fakeProvider.sha256 });
}

/**
 * The fake model provider started in a Node container on `network`, with
 * fake-provider-host.mjs beside it. Answers its address from this computer
 * and from the server's container.
 */
async function startProvider({ name, network, port, file, made }) {
    const id = docker('create', '--name', name, '--label', `${LABEL}=recorder`, '--network', network, '-w', '/tmp',
        '-p', `127.0.0.1:${port}:8080`, PROVIDER_IMAGE, 'node', 'fake-provider-host.mjs');
    made.containers.push(id);
    docker('cp', join(HERE, 'fake-provider-host.mjs'), `${id}:/tmp/fake-provider-host.mjs`);
    docker('cp', file, `${id}:/tmp/fake-provider.mjs`);
    docker('start', id);
    const url = `http://127.0.0.1:${port}`;
    if (!await until(async () => (await fetch(`${url}/fake/requests`)).ok, { timeout: 30_000 })) {
        throw new Error(`the fake model provider did not answer in 30 s:\n${docker('logs', '--tail', '20', name)}`);
    }
    return { url, forServer: `http://${name}:8080` };
}

/**
 * A Machine made at the Location, the plugin installed on `decaid` from the
 * pinned source and connected as it, its sharing on, and served.
 */
async function connect({ server, decaid, name, location, pluginFiles, forTablet }) {
    const { machine, token } = await server('POST', '/machines', { name, locationId: location.id });
    await decaid('PUT', `/plugins/${PLUGIN}/source`, pluginFiles, { manage: true });
    const settings = { ServerUrl: forTablet, Token: token, PollSeconds: 5 };
    // Decaid started with no account keeps a secure setting in memory, and its first save can fail.
    await decaid('POST', `/plugins/${PLUGIN}/settings`, settings, { manage: true })
        .catch(() => decaid('POST', `/plugins/${PLUGIN}/settings`, settings, { manage: true }));
    await decaid('POST', `/plugins/${PLUGIN}/enable`, undefined, { manage: true }).catch(() => {});
    await server('PUT', `/machines/${machine.id}/sharing`, { sharing: true });
    const served = await until(async () => (await decaid('GET', `/plugins/${PLUGIN}/status`)).served === true, { timeout: 90_000, every: 1000 });
    if (!served) throw new Error(`Decent Sync's plugin did not come to serve ${name} in 90 s`);
    const plugin = (await decaid('GET', '/plugins')).find(p => p.id === PLUGIN);
    if (plugin?.version !== PINS.decentSync.version) throw new Error(`the plugin loaded is ${plugin?.version}, pinned ${PINS.decentSync.version}`);
    return machine;
}

/**
 * A Shot pulled on a Decaid, with `workflow` written first where given: for
 * `seconds`, or until the simulated machine stops itself (30 s at most), then
 * idle, and answers the Shot Decaid stored. Pulled in Decaid's `tracking`
 * mode, as the recorder's own pulls are (record.mjs).
 */
export async function pull(decaid, { workflow, seconds } = {}) {
    const { gatewayMode } = await decaid('GET', '/settings');
    await decaid('POST', '/settings', { gatewayMode: 'tracking' });
    try {
        if (workflow) await decaid('PUT', '/workflow', workflow);
        const before = (await decaid('GET', '/shots?limit=1')).items?.[0]?.id ?? null;
        await decaid('PUT', '/machine/state/espresso');
        const state = async () => (await decaid('GET', '/machine/state')).state.state;
        if (seconds !== undefined) await sleep(seconds * 1000);
        else {
            await until(async () => (await state()) === 'espresso', { timeout: 10_000, every: 100 });
            await until(async () => (await state()) !== 'espresso', { timeout: 30_000, every: 200 });
        }
        await decaid('PUT', '/machine/state/idle');
        const shot = await until(async () => {
            const newest = (await decaid('GET', '/shots?limit=1')).items?.[0];
            return newest && newest.id !== before ? newest : null;
        }, { timeout: 20_000, every: 250 });
        if (!shot) throw new Error('Decaid stored no Shot within 20 s of the pull');
        // After a shot, Decaid starts no other until it is asked for idle.
        await decaid('PUT', '/machine/state/idle');
        await sleep(2000);
        return decaid('GET', `/shots/${shot.id}`);
    } finally {
        await decaid('POST', '/settings', { gatewayMode });
    }
}

/** The Workflow Streamline's apply writes for a DYE2 record (scenarios.mjs `applied`), with a barista. */
export function appliedWith(record, barista) {
    return {
        context: {
            ...record.workflow.context,
            extras: { ...record.workflow.context.extras, dye: { v: 1, recipeId: record.id }, rpm: null, feedRate: null },
            drinkerName: null,
            baristaName: barista,
        },
        profile: record.workflow.profile,
    };
}
