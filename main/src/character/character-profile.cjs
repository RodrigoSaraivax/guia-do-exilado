'use strict';
const fs = require('node:fs');
// The player's own character: a managed PoB file that the Upgrader and the comparator prefer over the followed build.

const CHARACTER_PROFILE_ID = 'character';
const CHARACTER_FILE = 'character.xml';

function profilesOf(config) {
  return Array.isArray(config?.pob?.profiles) ? config.pob.profiles : [];
}

// The character's profile only while config.character points to it and it has a file.
function characterProfile(config) {
  const id = String(config?.character?.profileId || '');
  if (!id) return null;
  return profilesOf(config).find((p) => p && p.id === id && p.xmlPath) || null;
}

// Comparator: the character first (only if its file is still there), else the active (followed) build as before.
function comparatorProfile(config, exists = fs.existsSync) {
  const mine = characterProfile(config);
  if (mine && exists(mine.xmlPath)) return { profile: mine, isCharacter: true };
  const activeId = config?.pob?.activeProfileId;
  const active = profilesOf(config).find((p) => p && p.id === activeId && p.xmlPath) || null;
  return { profile: active, isCharacter: false };
}

Object.assign(exports, { CHARACTER_PROFILE_ID, CHARACTER_FILE, characterProfile, comparatorProfile });
