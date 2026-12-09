#!/usr/bin/env node
// Erzeugt einen Einrichtungslink. Das Geheimnis steckt nur im URL-Fragment.
// COACH_SYNC_REPO=owner/name COACH_SYNC_TOKEN=… COACH_SYNC_PASSPHRASE=… node tools/make-setup-link.mjs
// Node 18+, keine Abhängigkeiten. Werte nur über die Umgebung, nie als Argument.

import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;
const ITER = 600000;
const LINK = 'https://fischeld.github.io/coach/app.html#vcsetup=';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function b64FromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64urlFromUtf8(str) {
  return b64FromBytes(new TextEncoder().encode(str)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function parseRepo(s) {
  const t = String(s || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})$/.exec(t);
  if (!m) return null;
  return { owner: m[1], name: m[2], full: (m[1] + '/' + m[2]).toLowerCase() };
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

const repoRaw = process.env.COACH_SYNC_REPO;
const token = String(process.env.COACH_SYNC_TOKEN || '').trim();
const pass = process.env.COACH_SYNC_PASSPHRASE;
if (!repoRaw || !token || !pass) fail('COACH_SYNC_REPO, COACH_SYNC_TOKEN und COACH_SYNC_PASSPHRASE werden gebraucht');
const repo = parseRepo(repoRaw);
if (!repo) fail('COACH_SYNC_REPO muss owner/name sein');
if (repo.full === 'fischeld/coach') fail('Das App-Repository ist öffentlich und wird nicht eingerichtet');

const envelope = await encryptString(JSON.stringify({ repo: repo.owner + '/' + repo.name, token }), pass);
process.stdout.write(LINK + b64urlFromUtf8(JSON.stringify(envelope)) + '\n');
