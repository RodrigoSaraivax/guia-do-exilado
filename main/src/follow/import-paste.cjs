'use strict';
// PoB code, PoB XML and the PoB paste sites (same list as PoB2's build site tools).
const zlib = require('node:zlib');
const { isPobXml } = require('../pob/pob-build-data.cjs');
const { buildFromPobXml } = require('./pob-follow.cjs');
const { fail } = require('./follow-errors.cjs');

const MAX_XML_BYTES = 20 * 1024 * 1024;

function decodePobCode(code) {
  let s = String(code || '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (!s || !/^[A-Za-z0-9+/=]+$/.test(s)) fail('invalid');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  try {
    return zlib
      .inflateSync(Buffer.from(s, 'base64'), { maxOutputLength: MAX_XML_BYTES })
      .toString('utf8');
  } catch {
    return fail('invalid');
  }
}

// PoB code or XML → validated PoB XML.
function pobXmlFromText(text) {
  const t = String(text || '').trim();
  const xml = t.startsWith('<') ? t : decodePobCode(t);
  if (!isPobXml(xml)) fail('invalid');
  return xml;
}

function buildFromPobText(text, opts = {}) {
  const xml = pobXmlFromText(text);
  try {
    return buildFromPobXml(xml, opts);
  } catch {
    return fail('invalid');
  }
}

// target from classifyInput (kind 'paste'); poe.ninja may refuse plain requests, then the page window fetches it.
async function textFromPaste(target, deps) {
  try {
    return await deps.fetchText(target.rawUrl, { hosts: [target.host] });
  } catch (err) {
    if (err?.code !== 'blocked' || target.sourceKind !== 'ninja' || !deps.pageFetch) throw err;
    const res = await deps.pageFetch('ninja', target.url, new URL(target.rawUrl).pathname);
    if (res.status !== 200) throw err;
    return res.body;
  }
}

async function xmlFromPaste(target, deps) {
  return pobXmlFromText(await textFromPaste(target, deps));
}

async function importPaste(target, opts, deps) {
  const text = await textFromPaste(target, deps);
  return buildFromPobText(text, { ...opts, sourceKind: target.sourceKind, sourceUrl: target.url });
}

Object.assign(exports, { decodePobCode, pobXmlFromText, buildFromPobText, xmlFromPaste, importPaste });
