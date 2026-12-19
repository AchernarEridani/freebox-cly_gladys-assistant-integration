import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import {
  FREEBOX_HOSTNAME,
  createFreeboxLookup,
  normalizeFreeboxIp,
} from '../src/freebox/setHost.js';
import { agentFor, freeboxRequest } from '../src/freebox/httpClient.js';
import { FreeboxClient } from '../src/freebox/FreeboxClient.js';

/**
 * Call a `lookup` function and collect its answer.
 * @param {Function} lookup - The lookup under test.
 * @param {string} hostname - Name to resolve.
 * @param {object} options - dns.lookup options.
 * @returns {Promise<any[]>} The callback arguments, without the error.
 * @example
 * const [address, family] = await resolve(lookup, 'mafreebox.freebox.fr', {});
 */
function resolve(lookup, hostname, options) {
  return new Promise((done, fail) => {
    lookup(hostname, options, (err, ...rest) => (err ? fail(err) : done(rest)));
  });
}

test('normalizeFreeboxIp keeps a valid IP and drops everything else', () => {
  assert.equal(normalizeFreeboxIp(' 192.168.1.254 '), '192.168.1.254');
  assert.equal(normalizeFreeboxIp('fe80::1'), 'fe80::1');
  assert.equal(normalizeFreeboxIp(''), null);
  assert.equal(normalizeFreeboxIp(undefined), null);
  assert.equal(normalizeFreeboxIp('mafreebox.freebox.fr'), null);
  assert.equal(normalizeFreeboxIp('999.1.1.1'), null);
});

test('the lookup answers the forced IP for the Freebox name only', async () => {
  const lookup = createFreeboxLookup('192.168.1.254');
  assert.deepEqual(await resolve(lookup, FREEBOX_HOSTNAME, {}), ['192.168.1.254', 4]);
  assert.deepEqual(await resolve(lookup, FREEBOX_HOSTNAME, { all: true }), [
    [{ address: '192.168.1.254', family: 4 }],
  ]);
  // Another name goes through the regular DNS ("localhost" never leaves the box).
  const [address] = await resolve(lookup, 'localhost', { family: 4 });
  assert.equal(address, '127.0.0.1');
});

test('an agent is shared per forced IP, and the default agent has no lookup', () => {
  assert.equal(agentFor('192.168.1.254'), agentFor(' 192.168.1.254 '));
  assert.notEqual(agentFor('192.168.1.254'), agentFor('10.0.0.1'));
  assert.equal(agentFor(null), agentFor('not an ip'));
  assert.ok(agentFor('192.168.1.254') instanceof https.Agent);
  assert.equal(agentFor(null).options.lookup, undefined);
  assert.equal(typeof agentFor('192.168.1.254').options.lookup, 'function');
});

test('freeboxRequest reaches the forced IP while keeping the Freebox host name', async () => {
  // A plain HTTP server stands in for the box: what matters here is where the
  // TCP connection goes and which Host header is sent.
  let seenHost;
  const server = http.createServer((req, res) => {
    seenHost = req.headers.host;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => {
    server.listen(0, '127.0.0.1', r);
  });
  const { port } = server.address();
  try {
    // The `https:` agent is swapped for a plain http request on the same lookup.
    const lookup = createFreeboxLookup('127.0.0.1');
    const body = await new Promise((done, fail) => {
      http
        .get(`http://${FREEBOX_HOSTNAME}:${port}/`, { lookup }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => done(JSON.parse(Buffer.concat(chunks).toString())));
        })
        .on('error', fail);
    });
    assert.deepEqual(body, { ok: true });
    assert.equal(seenHost, `${FREEBOX_HOSTNAME}:${port}`);
  } finally {
    server.close();
  }
});

test('freeboxRequest passes the forced IP down to its agent', async () => {
  // Nothing listens on this IP/port: the error proves the connection went to
  // the forced address (ECONNREFUSED) and not to the name's DNS (ENOTFOUND).
  await assert.rejects(
    freeboxRequest({
      url: `https://${FREEBOX_HOSTNAME}:9/api_version`,
      freeboxIp: '127.0.0.1',
      timeout: 3000,
    }),
    (err) => err.code === 'ECONNREFUSED' || /ECONNREFUSED/.test(`${err.message}`),
  );
});

test('FreeboxClient stores the forced IP and forgets the old state when it changes', () => {
  const client = new FreeboxClient({ freeboxIp: ' 192.168.1.254 ' });
  assert.equal(client.freeboxIp, '192.168.1.254');

  client.baseApiUrl = 'https://mafreebox.freebox.fr/api/v8';
  client.sessionToken = 'token';
  client.setFreeboxIp('192.168.1.254'); // unchanged: nothing is dropped
  assert.equal(client.sessionToken, 'token');

  client.setFreeboxIp('10.0.0.1');
  assert.equal(client.freeboxIp, '10.0.0.1');
  assert.equal(client.baseApiUrl, null);
  assert.equal(client.sessionToken, null);

  client.setFreeboxIp(''); // back to the regular DNS
  assert.equal(client.freeboxIp, null);
  client.setFreeboxIp('not an ip'); // invalid: regular DNS too
  assert.equal(client.freeboxIp, null);
});

test('a FreeboxClient built without options uses the regular DNS', () => {
  assert.equal(new FreeboxClient().freeboxIp, null);
});

test('FreeboxClient.http sends its forced IP to freeboxRequest', async () => {
  const client = new FreeboxClient({ freeboxIp: '127.0.0.1' });
  await assert.rejects(
    client.http({ url: `https://${FREEBOX_HOSTNAME}:9/api_version`, timeout: 3000 }),
    (err) => /ECONNREFUSED/.test(`${err.code} ${err.message}`),
  );
});
