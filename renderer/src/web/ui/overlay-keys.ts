// Default keys of graphics card and game overlays: they hook the keyboard below us, so our shortcut registers fine and never fires.
// Only combos the hotkey field can save (Win, Shift+Tab and Shift+` never get there).
const OVERLAY_KEYS: ReadonlySet<string> = new Set(
  [
    // NVIDIA App / GeForce Experience
    'Alt+Z',
    'Alt+R',
    'Alt+F1',
    'Alt+F2',
    'Alt+F3',
    'Alt+F9',
    'Alt+F10',
    'Alt+F12',
    // AMD Adrenalin (Alt+R and Alt+Z above)
    'Ctrl+Shift+O',
    'Ctrl+Shift+S',
    'Ctrl+Shift+E',
    'Ctrl+Shift+R',
    // Steam screenshot
    'F12',
  ].map((k) => k.toLowerCase()),
);

export function isOverlayKey(combo: string): boolean {
  return OVERLAY_KEYS.has(String(combo || '').trim().toLowerCase());
}
