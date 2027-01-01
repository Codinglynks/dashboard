/**
 * Sortie du relais par un serveur WireGuard, à partir du contenu d'un fichier `.conf`. Le tunnel est ouvert par
 * le programme `bin/wireguard-tunnel` (source : wireguard/main.go), en espace utilisateur : ni root, ni interface.
 *
 * Un tunnel par requête : une même clé WireGuard n'a qu'une session à la fois côté serveur, et deux requêtes
 * successives peuvent tomber sur deux machines Lambda. Le Worker n'envoie donc qu'une requête à la fois.
 * Le TLS va de Node à École Directe : le serveur WireGuard ne voit que des données chiffrées.
 */
import { spawn } from 'node:child_process';
import { chmod, copyFile, mkdtemp } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import tls from 'node:tls';
import { gunzipSync } from 'node:zlib';

/** Tunnel impossible à ouvrir : la requête n'est jamais envoyée en direct à la place. */
export class TunnelError extends Error {
  name = 'TunnelError';
}

const list = (value) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

function keyToHex(value, name) {
  const key = Buffer.from(value ?? '', 'base64');
  if (key.length !== 32) throw new TunnelError(`${name} absente ou invalide`);
  return key.toString('hex');
}

function integer(value, name, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new TunnelError(`${name} invalide`);
  return n;
}

/** Lit un `.conf` (un seul [Peer]). Les clés sans effet ici (DNS, PostUp…) sont ignorées. */
export function parseWireguardConf(text) {
  const sections = { interface: [], peer: [] };
  let current;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[#;].*$/, '').trim();
    if (!line) continue;
    const header = /^\[(\w+)\]$/.exec(line);
    if (header) {
      current = {};
      sections[header[1].toLowerCase()]?.push(current);
      continue;
    }
    const at = line.indexOf('=');
    if (at < 0 || !current) throw new TunnelError('ligne illisible dans le .conf');
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    // Address et AllowedIPs peuvent être répétées.
    current[key] = current[key] === undefined ? value : `${current[key]},${value}`;
  }
  const [iface] = sections.interface;
  const [peer] = sections.peer;
  if (!iface || sections.interface.length > 1)
    throw new TunnelError('[Interface] absente ou double');
  if (!peer || sections.peer.length > 1) throw new TunnelError('un seul [Peer] est accepté');

  const addresses = list(iface.address).map((a) => a.split('/')[0]);
  if (addresses.length === 0 || !addresses.every(isIP)) throw new TunnelError('Address invalide');
  const allowedIps = list(peer.allowedips).map((range) => {
    const [ip, bits] = range.split('/');
    const max = isIP(ip) === 4 ? 32 : 128;
    if (!isIP(ip)) throw new TunnelError('AllowedIPs invalide');
    return `${ip}/${bits === undefined ? max : integer(bits, 'AllowedIPs', 0, max)}`;
  });
  if (allowedIps.length === 0) throw new TunnelError('AllowedIPs absente');
  const endpoint = /^(?:\[([^\]]+)\]|([^:\s]+)):(\d+)$/.exec(peer.endpoint ?? '');
  if (!endpoint) throw new TunnelError('Endpoint absent ou invalide');

  return {
    privateKey: keyToHex(iface.privatekey, 'PrivateKey'),
    addresses,
    mtu: iface.mtu === undefined ? 1420 : integer(iface.mtu, 'MTU', 576, 65_535),
    publicKey: keyToHex(peer.publickey, 'PublicKey'),
    presharedKey: peer.presharedkey ? keyToHex(peer.presharedkey, 'PresharedKey') : undefined,
    allowedIps,
    endpointHost: endpoint[1] ?? endpoint[2],
    endpointPort: integer(endpoint[3], 'Endpoint', 1, 65_535),
  };
}

const hostPort = (ip, port) => (isIP(ip) === 6 ? `[${ip}]:${port}` : `${ip}:${port}`);

async function resolveHost(host, options) {
  try {
    return (await lookup(host, options)).address;
  } catch {
    throw new TunnelError(`nom introuvable : ${host}`);
  }
}

/** Le paquet de la fonction est en lecture seule et peut perdre le droit d'exécution : copie dans /tmp. */
async function executableCopy(binary) {
  const path = join(await mkdtemp(join(tmpdir(), 'ed-proxy-')), 'wireguard-tunnel');
  await copyFile(binary, path);
  await chmod(path, 0o700);
  return path;
}

/**
 * Flux TCP porté par stdin/stdout. Une écriture refusée est ignorée : École Directe ferme la connexion dès sa réponse
 * envoyée, et l'erreur ferait perdre cette réponse si elle n'est pas encore lue.
 */
function childStream({ stdin, stdout }) {
  const stream = new Duplex({
    read: () => stdout.resume(),
    write: (chunk, _encoding, next) => stdin.write(chunk, () => next()),
  });
  stdout.on('data', (chunk) => {
    if (!stream.push(chunk)) stdout.pause();
  });
  stdout.on('end', () => stream.push(null));
  return stream;
}

/** `tunnelFetch(conf, url, init)` : équivalent de `fetch` (HTTPS uniquement) à travers le tunnel. */
export function createTunnelFetch({ binary, maxResponseBytes = 5 * 1024 * 1024, resolve, ca }) {
  let executable;

  return async function tunnelFetch(conf, url, { method, headers, body, signal }) {
    const wg = parseWireguardConf(conf);
    const { hostname, port, pathname, search } = new URL(url);
    const family = wg.addresses.some((a) => isIP(a) === 4) ? 4 : 6;
    const [endpoint, target] = await Promise.all([
      resolveHost(wg.endpointHost),
      resolve ? resolve(hostname) : resolveHost(hostname, { family }),
    ]);
    const uapi = [
      `private_key=${wg.privateKey}`,
      `public_key=${wg.publicKey}`,
      ...(wg.presharedKey ? [`preshared_key=${wg.presharedKey}`] : []),
      `endpoint=${hostPort(endpoint, wg.endpointPort)}`,
      ...wg.allowedIps.map((range) => `allowed_ip=${range}`),
      '',
    ].join('\n');

    executable ??= executableCopy(binary);
    let path;
    try {
      path = await executable;
    } catch {
      executable = undefined;
      throw new TunnelError('programme wireguard-tunnel absent : relancer le build du relais');
    }
    signal?.throwIfAborted();

    // Environnement vide : le programme n'a pas à connaître RELAY_KEY.
    const child = spawn(path, [], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] });
    try {
      return await new Promise((done, fail) => {
        let reason = '';
        let closed = false;
        child.stderr.on('data', (chunk) => (reason += chunk));
        child.on('error', () =>
          fail(new TunnelError('programme wireguard-tunnel impossible à lancer')),
        );
        child.on('close', (code) => {
          closed = true;
          if (code) fail(new TunnelError(reason.trim() || 'tunnel interrompu'));
        });
        child.stdin.on('error', () => {}); // signalé par « close »
        child.stdin.write(
          `${JSON.stringify({ addresses: wg.addresses, mtu: wg.mtu, uapi, target: hostPort(target, Number(port) || 443) })}\n`,
        );
        const stream = childStream(child);

        const req = https.request(
          {
            method,
            path: `${pathname}${search}`,
            headers: { host: new URL(url).host, 'accept-encoding': 'gzip', ...headers },
            signal,
            createConnection: () => tls.connect({ socket: stream, servername: hostname, ca }),
          },
          async (res) => {
            try {
              const chunks = [];
              let size = 0;
              for await (const chunk of res) {
                size += chunk.length;
                if (size > maxResponseBytes) throw new Error('réponse trop volumineuse');
                chunks.push(chunk);
              }
              let content = Buffer.concat(chunks);
              if (res.headers['content-encoding'] === 'gzip' && content.length > 0) {
                content = gunzipSync(content, { maxOutputLength: maxResponseBytes });
              }
              const out = new Headers();
              for (let i = 0; i < res.rawHeaders.length; i += 2) {
                out.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
              }
              const empty = [204, 205, 304].includes(res.statusCode);
              done(new Response(empty ? null : content, { status: res.statusCode, headers: out }));
            } catch (err) {
              fail(err);
            }
          },
        );
        req.on('error', (err) => {
          if (signal?.aborted) return fail(signal.reason);
          // Programme en train de s'arrêter : sa propre raison, donnée par « close », est plus précise.
          if (child.stdout.readableEnded && !closed) child.once('close', () => fail(err));
          else fail(err);
        });
        req.end(body);
      });
    } finally {
      child.kill('SIGKILL');
    }
  };
}
