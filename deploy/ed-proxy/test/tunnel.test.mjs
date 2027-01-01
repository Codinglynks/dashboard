import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createHandler } from '../handler.mjs';
import { createTunnelFetch, parseWireguardConf, TunnelError } from '../tunnel.mjs';

const KEY = 'cle-de-test-0123456789-abcdefghij';
const b64 = (byte) => Buffer.alloc(32, byte).toString('base64');
const CONF = `[Interface]
PrivateKey = ${b64(1)} # commentaire
Address = 10.0.0.2/32, fd00::2/128
DNS = 1.1.1.1
PostUp = iptables -A FORWARD

[Peer]
PublicKey = ${b64(2)}
PresharedKey = ${b64(3)}
AllowedIPs = 0.0.0.0/0
AllowedIPs = ::/0
Endpoint = vpn.exemple.fr:51820
PersistentKeepalive = 25
`;

const request = (conf) =>
  new Request('https://relais.example/v3/login.awp', {
    method: 'POST',
    headers: {
      'x-relay-key': KEY,
      'x-relay-wireguard': Buffer.from(conf).toString('base64'),
    },
    body: 'data={}',
  });

const handlerWith = (options) =>
  createHandler({
    relayKey: KEY,
    log: () => {},
    fetchImpl: () => assert.fail('appel direct'),
    ...options,
  });

describe('.conf WireGuard', () => {
  it('lit un fichier complet et ignore les clés sans effet', () => {
    assert.deepEqual(parseWireguardConf(CONF.replaceAll('\n', '\r\n')), {
      privateKey: '01'.repeat(32),
      addresses: ['10.0.0.2', 'fd00::2'],
      mtu: 1420,
      publicKey: '02'.repeat(32),
      presharedKey: '03'.repeat(32),
      allowedIps: ['0.0.0.0/0', '::/0'],
      endpointHost: 'vpn.exemple.fr',
      endpointPort: 51820,
    });
    assert.equal(
      parseWireguardConf(CONF.replace('vpn.exemple.fr', '[2001:db8::1]')).endpointHost,
      '2001:db8::1',
    );
  });

  it('refuse un fichier incomplet ou invalide, sans citer de clé', () => {
    for (const conf of [
      '',
      'bonjour',
      CONF.replace('PrivateKey', 'Autre'),
      CONF.replace(b64(2), 'trop-court'),
      CONF.replace(/Endpoint.*/, ''),
      CONF.replace(/AllowedIPs.*\n/g, ''),
      CONF.replace('10.0.0.2/32', 'x'),
      CONF.replace('0.0.0.0/0', '0.0.0.0/99'),
      `${CONF}\n[Peer]\nPublicKey = ${b64(4)}`,
    ]) {
      assert.throws(
        () => parseWireguardConf(conf),
        (err) => err instanceof TunnelError && !err.message.includes(b64(1)),
      );
    }
  });
});

describe('relais par WireGuard', () => {
  it('passe par le tunnel, le signale, et ne transmet pas le .conf à École Directe', async () => {
    let seen;
    const handler = handlerWith({
      tunnelFetch: async (conf, url, init) => {
        seen = { conf, url, init };
        return new Response('{"code":200}');
      },
    });
    const res = await handler(request(CONF));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-relay-tunnel'), 'wireguard');
    assert.equal(seen.conf, CONF);
    assert.equal(seen.url, 'https://api.ecoledirecte.com/v3/login.awp');
    assert.equal(seen.init.headers['x-relay-wireguard'], undefined);
  });

  it('répond 523 sans appel direct si le tunnel échoue, est mal configuré ou absent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tunnel-test-'));
    const binary = join(dir, 'faux-tunnel');
    await writeFile(binary, '#!/bin/sh\necho "aucune réponse" >&2\nexit 1\n');
    await chmod(binary, 0o755);
    const local = CONF.replace('vpn.exemple.fr', '127.0.0.1');
    const resolve = async () => '10.0.0.1';
    const lines = [];
    const log = (line) => lines.push(line);

    const failing = handlerWith({ log, tunnelFetch: createTunnelFetch({ binary, resolve }) });
    assert.equal((await failing(request(local))).status, 523);
    assert.equal((await failing(request('[Interface]'))).status, 523);
    const missing = createTunnelFetch({ binary: join(dir, 'absent'), resolve });
    assert.equal((await handlerWith({ log, tunnelFetch: missing })(request(local))).status, 523);
    assert.equal((await handlerWith({ log })(request(local))).status, 523);
    assert.ok(lines.includes('wireguard : aucune réponse'));
    assert.ok(!lines.join().includes(b64(1)));
  });
});
