import { randomUUID } from 'node:crypto';
import { createServer, request } from 'node:http';
import { pipeline, Transform } from 'node:stream';
import { once } from 'node:events';

const captureHeader = 'x-tobu-test-response-id';
const maxBodyBytes = 8 * 1024 * 1024;
const maxStoredBytes = 64 * 1024 * 1024;
const expiryMs = 120_000;
const hopByHop = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function endToEndHeaders(headers) {
    const result = { ...headers };
    const nominated = (headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase());
    for (const name of [...hopByHop, ...nominated, captureHeader]) delete result[name];
    return result;
}

export async function startBrowserResponseProxy(apiOrigin) {
    const api = new URL(apiOrigin);
    if (api.protocol !== 'http:' || api.hostname !== '127.0.0.1' || api.origin !== apiOrigin || !api.port) {
        throw new Error('Browser response capture requires an isolated loopback API');
    }

    const lookupPath = `/_test_responses/${randomUUID()}/`;
    const captures = new Map();
    const activeCaptures = new Map();
    let storedBytes = 0;
    const forget = (id) => {
        const entry = captures.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        storedBytes -= entry.body.length;
        captures.delete(id);
    };
    function store(id, body, encoding) {
        while (captures.size >= 1024 || storedBytes + body.length > maxStoredBytes) {
            forget(captures.keys().next().value);
        }
        const timer = setTimeout(() => forget(id), expiryMs).unref();
        captures.set(id, { body, encoding, timer });
        storedBytes += body.length;
    }

    const server = createServer(async (incoming, outgoing) => {
        if (incoming.method === 'GET' && incoming.url.startsWith(lookupPath)) {
            const id = incoming.url.slice(lookupPath.length);
            await activeCaptures.get(id);
            if (outgoing.destroyed) return;
            const entry = captures.get(id);
            if (!entry) return outgoing.writeHead(404).end();
            const headers = { 'content-length': entry.body.length, 'cache-control': 'no-store' };
            if (entry.encoding) headers['content-encoding'] = entry.encoding;
            return outgoing.writeHead(200, headers).end(entry.body);
        }
        if (!incoming.url.startsWith('/api/')) return outgoing.writeHead(404).end();

        const id = randomUUID();
        const headers = endToEndHeaders(incoming.headers);
        headers.host = api.host;
        const upstream = request(api, { method: incoming.method, path: incoming.url, headers });
        outgoing.on('close', () => {
            if (outgoing.writableFinished) return;
            forget(id);
            upstream.destroy();
        });
        incoming.on('error', () => upstream.destroy());
        upstream.on('error', () => {
            if (!outgoing.headersSent && !outgoing.destroyed) outgoing.writeHead(502).end();
        });
        upstream.on('response', (response) => {
            const completion = Promise.withResolvers();
            activeCaptures.set(id, completion.promise);
            const responseHeaders = endToEndHeaders(response.headers);
            // A revalidation can reuse the browser's original body and capture ID.
            if (response.statusCode !== 304) responseHeaders[captureHeader] = id;
            outgoing.writeHead(response.statusCode, responseHeaders);
            let size = 0;
            let chunks = [];
            const capture = new Transform({
                transform(chunk, _encoding, done) {
                    size += chunk.length;
                    if (size <= maxBodyBytes) chunks.push(chunk);
                    else chunks = [];
                    done(null, chunk);
                },
                flush(done) {
                    if (response.statusCode !== 304 && size <= maxBodyBytes && !outgoing.destroyed) {
                        store(id, Buffer.concat(chunks, size), response.headers['content-encoding']);
                    }
                    done();
                }
            });
            pipeline(response, capture, outgoing, (error) => {
                if (error) forget(id);
                activeCaptures.delete(id);
                completion.resolve();
            });
        });
        incoming.pipe(upstream);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    return {
        origin,
        lookup: origin + lookupPath,
        async stop() {
            const closed = new Promise((resolve) => server.close(resolve));
            server.closeAllConnections();
            await closed;
            for (const id of captures.keys()) forget(id);
        }
    };
}
