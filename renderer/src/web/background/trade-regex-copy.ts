import { bridge } from './bridge';

export type RegexCopyNote = { ok: boolean; key: string } | null;

// Long enough to read, short enough not to describe an older search.
export const COPY_NOTE_MS = 10000;

// Copied before the trade site opens: at the seller the player pastes it in the stash search and finds every match at once.
export async function copyTradeRegex(search: { text: string; over: boolean; cut?: string[] }): Promise<RegexCopyNote> {
  if (!search.text) return null;
  if (search.over) return { ok: false, key: 'trade.regexLong' };
  const ok = await bridge.clipboard.write(search.text).catch(() => false);
  if (!ok) return { ok: false, key: 'trade.regexFail' };
  return { ok: true, key: search.cut?.length ? 'trade.regexCut' : 'trade.regexCopied' };
}
