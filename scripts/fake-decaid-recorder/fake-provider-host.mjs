// Runs in a container of its own beside Decent Sync's server (decent-sync.mjs):
// Decent Sync's scripted fake model provider, copied in beside this file as
// fake-provider.mjs from the pinned commit or release, and a forward to it from
// every address on port 8080. The provider listens on its container's loopback
// only, where the server's container can't reach it. Nothing here is the
// provider's own: how it is scripted is in its file.

import net from 'node:net';

import { startFakeProvider } from './fake-provider.mjs';

const provider = await startFakeProvider();
const { port } = new URL(provider.url);

net.createServer(client => {
    const upstream = net.connect(Number(port), '127.0.0.1');
    client.pipe(upstream).pipe(client);
    const end = () => { client.destroy(); upstream.destroy(); };
    client.on('error', end);
    upstream.on('error', end);
}).listen(8080, '0.0.0.0', () => console.log('the fake model provider answers on port 8080'));
