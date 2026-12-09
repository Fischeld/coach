#!/usr/bin/env node
// Entschlüsselt eine VolleyCoach-Hülle (data.enc.json oder recommended.enc.json).
// Nutzung: COACH_SYNC_PASSPHRASE='…' node tools/decrypt.mjs datei.enc.json
// Node 18+, keine Abhängigkeiten. Passphrase nur über die Umgebung, nie als Argument.

import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function bytesFromB64(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptEnvelope(env, passphrase) {
  if (!env || env.v !== 1 || env.alg !== 'AES-256-GCM' || env.kdf !== 'PBKDF2-SHA256') fail('Unbekanntes Format');
  const iter = env.iter;
  if (!Number.isInteger(iter) || iter < 100000 || iter > 2000000) fail('Unbrauchbare KDF-Parameter');
  const salt = bytesFromB64(env.salt);
  const iv = bytesFromB64(env.iv);
  const ct = bytesFromB64(env.ct);
  if (salt.length < 16 || iv.length !== 12 || !ct.length || ct.length > 8 * 1024 * 1024) fail('Ungültige Hülle');
  const keyMat = await subtle.importKey('raw', new TextEncoder().encode(String(passphrase)), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  try {
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return new TextDecoder().decode(plain);
  } catch (e) {
    fail('Entschlüsselung fehlgeschlagen (Passphrase oder Datei).');
  }
}

const pass = process.env.COACH_SYNC_PASSPHRASE;
if (!pass) fail('COACH_SYNC_PASSPHRASE fehlt');
const file = process.argv[2];
if (!file || file.startsWith('-')) fail('Nutzung: COACH_SYNC_PASSPHRASE=… node tools/decrypt.mjs datei.enc.json');

let env;
try { env = JSON.parse(readFileSync(file, 'utf8')); }
catch (e) { fail('Datei ist kein JSON'); }

const text = await decryptEnvelope(env, pass);
let out = text;
try { out = JSON.stringify(JSON.parse(text), null, 2) + '\n'; }
catch (e) { if (!out.endsWith('\n')) out += '\n'; }
process.stdout.write(out);
