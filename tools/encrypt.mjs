#!/usr/bin/env node
// Verschlüsselt eine JSON-Datei in die VolleyCoach-Hülle (z. B. recommended.enc.json).
// Nutzung: COACH_SYNC_PASSPHRASE='…' node tools/encrypt.mjs plain.json [ziel.enc.json]
// Ohne Zieldatei geht die Hülle nach stdout. Node 18+, keine Abhängigkeiten.
// Passphrase nur über die Umgebung, nie als Argument.

import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;
const ITER = 600000;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function b64FromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function encryptString(plaintext, passphrase) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const keyMat = await subtle.importKey('raw', new TextEncoder().encode(String(passphrase)), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(String(plaintext))));
  return { v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64FromBytes(salt), iv: b64FromBytes(iv), ct: b64FromBytes(ct) };
}

const pass = process.env.COACH_SYNC_PASSPHRASE;
if (!pass) fail('COACH_SYNC_PASSPHRASE fehlt');
const file = process.argv[2];
const out = process.argv[3];
if (!file || file.startsWith('-')) fail('Nutzung: COACH_SYNC_PASSPHRASE=… node tools/encrypt.mjs plain.json [ziel.enc.json]');

let text;
try { text = readFileSync(file, 'utf8'); }
catch (e) { fail('Datei konnte nicht gelesen werden'); }

const envelope = await encryptString(text, pass);
const json = JSON.stringify(envelope);
if (!out || out === '-') process.stdout.write(json + '\n');
else writeFileSync(out, json + '\n');
