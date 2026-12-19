'use strict';
// GGG moved the PoE2 trade site to its own domain on 18/12/2026; the old one still serves the league list (the new one refuses it).

const SITE = 'https://pathofexile2.com';
const SITE_HOST = 'pathofexile2.com';
const API = `${SITE}/api/trade`;
const LIVE_ORIGIN = 'wss://pathofexile2.com';
const LIVE_PATH = '/api/trade/live/';
const LEGACY_SITE = 'https://www.pathofexile.com';
const LEGACY_HOST = 'www.pathofexile.com';
// The new site reads item names in the language of this header (the br. subdomain is gone); Electron sends the Windows one.
const EN_HEADERS = Object.freeze({ 'Accept-Language': 'en-US,en;q=0.9' });
const PT_HEADERS = Object.freeze({ 'Accept-Language': 'pt-BR' });
const SITE_HOST_RE = /(^|\.)pathofexile2\.com$/i;
// Start of a search link, new or old address (players still paste old links).
const SEARCH_LINK_PREFIX = String.raw`https:\/\/(?:(?:www\.|br\.)?pathofexile\.com\/trade2|pathofexile2\.com(?:\/[a-z]{2})?\/trade)\/search\/`;
const SEARCH_LINK_RE = new RegExp(`^${SEARCH_LINK_PREFIX}`, 'i');

Object.assign(exports, { SITE, SITE_HOST, API, LIVE_ORIGIN, LIVE_PATH, LEGACY_SITE, LEGACY_HOST, EN_HEADERS, PT_HEADERS, SITE_HOST_RE, SEARCH_LINK_PREFIX, SEARCH_LINK_RE });
