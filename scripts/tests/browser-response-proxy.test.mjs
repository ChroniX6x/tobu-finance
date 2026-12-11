import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { startBrowserResponseProxy } from '../lib/browser-response-proxy.mjs';

const idHeader = 'x-tobu-test-response-id';

async function setup(t, handler) {
    const api = createServer(handler).listen(0, '127.0.0.1');
    t.after(async () => {
        const closed = new Promise((resolve) => api.close(resolve));
        api.closeAllConnections();
        await closed;
    });
    await once(api, 'listening');
    const proxy = await startBrowserResponseProxy(`http://127.0.0.1:${api.address().port}`);
    t.after(() => proxy.stop());
    return proxy;
}

test('captures exact complete responses and keeps independent request IDs', { timeout: 5000 }, async (t) => {
    const seen = [];
    const proxy = await setup(t, async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        seen.push([req.method, req.url, req.headers.authorization, Buffer.concat(chunks).toString()]);
        if (req.url === '/api/empty') return res.writeHead(204).end();
        if (req.headers['if-none-match'] === 'test-tag') return res.writeHead(304).end();
        return res
            .writeHead(201, {
                'content-encoding': 'gzip',
                'content-type': 'application/json',
                etag: 'test-tag',
                'set-cookie': ['one=1; HttpOnly', 'two=2; HttpOnly']
            })
            .end(gzipSync(JSON.stringify({ url: req.url })));
    });

    const urls = ['/api/create?kind=a', '/api/create?kind=b'];
    const replies = await Promise.all(
        urls.map((url) =>
            fetch(proxy.origin + url, {
                method: 'POST',
                headers: { authorization: 'Bearer fixture' },
                body: 'payload'
            })
        )
    );
    const ids = replies.map((reply) => reply.headers.get(idHeader));
    assert.ok(ids.every(Boolean));
    assert.equal(new Set(ids).size, 2);
    for (const [i, reply] of replies.entries()) {
        assert.equal(reply.status, 201);
        assert.deepEqual(reply.headers.getSetCookie(), ['one=1; HttpOnly', 'two=2; HttpOnly']);
        const actual = await reply.text();
        const captured = await fetch(proxy.lookup + ids[i]);
        assert.equal(captured.status, 200);
        assert.equal(await captured.text(), actual);
        assert.deepEqual(JSON.parse(actual), { url: urls[i] });
    }
    assert.deepEqual(
        seen.sort(),
        urls.map((url) => ['POST', url, 'Bearer fixture', 'payload'])
    );
    const empty = await fetch(`${proxy.origin}/api/empty`);
    assert.equal(empty.status, 204);
    assert.equal(await (await fetch(proxy.lookup + empty.headers.get(idHeader))).text(), '');
    const revalidation = await fetch(`${proxy.origin}/api/cache`, { headers: { 'if-none-match': 'test-tag' } });
    assert.equal(revalidation.status, 304);
    assert.equal(revalidation.headers.has(idHeader), false);
    assert.equal((await fetch(proxy.lookup + ids[0])).status, 200);
});

test('cancels the upstream and never exposes a partially delivered body', { timeout: 5000 }, async (t) => {
    let markClosed;
    const closed = new Promise((resolve) => {
        markClosed = resolve;
    });
    const proxy = await setup(t, (_req, res) => {
        res.on('close', () => markClosed(res.writableEnded));
        res.writeHead(200).write('partial');
    });
    const id = await new Promise((resolve, reject) => {
        const downstream = get(`${proxy.origin}/api/held`, (res) => {
            res.once('data', () => {
                downstream.destroy();
                resolve(res.headers[idHeader]);
            });
        });
        downstream.once('error', reject);
    });
    assert.ok(id);
    assert.equal(await closed, false);
    assert.equal((await fetch(proxy.lookup + id)).status, 404);
});

test('a lookup made after headers waits for the full body', { timeout: 5000 }, async (t) => {
    const bodyReleased = Promise.withResolvers();
    const proxy = await setup(t, async (_req, res) => {
        res.writeHead(200).write('partial');
        await bodyReleased.promise;
        res.end(' completed');
    });
    const reply = await fetch(`${proxy.origin}/api/held`);
    const lookup = proxy.lookup + reply.headers.get(idHeader);
    try {
        // Keep the body paused beyond this one lookup's deadline.
        await assert.rejects(fetch(lookup, { signal: AbortSignal.timeout(100) }), { name: 'TimeoutError' });
    } finally {
        bodyReleased.resolve();
    }
    const captured = await fetch(lookup);
    assert.equal(captured.status, 200);
    assert.equal(await captured.text(), 'partial completed');
    assert.equal(await reply.text(), 'partial completed');
});
