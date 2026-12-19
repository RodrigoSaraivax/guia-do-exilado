import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';

export type Section = 'interface' | 'game' | 'hotkeys' | 'campaign' | 'regex' | 'price' | 'obs' | 'version' | 'about' | 'support' | 'community';
const SECTION_KEY = 'gde.settings.section';

export const SECTIONS: { id: Section; icon: string }[] = [
  { id: 'interface', icon: 'layers' },
  { id: 'game', icon: 'gamepad' },
  { id: 'hotkeys', icon: 'keyboard' },
  { id: 'campaign', icon: 'route' },
  { id: 'regex', icon: 'code' },
  { id: 'price', icon: 'diamond' },
  { id: 'obs', icon: 'broadcast' },
  { id: 'version', icon: 'download' },
  { id: 'about', icon: 'info' },
];

// Old section ids (links and the remembered section) still work.
export function sectionAlias(id: string | null | undefined): Section | null {
  if (!id) return null;
  if (id === 'pob') return 'game';
  if (id === 'appearance' || id === 'overlays' || id === 'behavior') return 'interface';
  return id as Section;
}

export const SUPPORT_SECTION: { id: Section; icon: string } = { id: 'support', icon: 'coffee' };
export const COMMUNITY_SECTION: { id: Section; icon: string } = { id: 'community', icon: 'users' };

@Injectable()
export class SettingsState {
  private cfg = inject(ConfigService);

  readonly section = signal<Section>(this.savedSection());
  readonly query = signal('');
  readonly searching = computed(() => this.query().trim().length > 0);

  c() {
    return this.cfg.config();
  }

  patchBool(section: 'updates' | 'window' | 'hud' | 'itemInfo' | 'mapInfo' | 'price' | 'pob' | 'layouts' | 'gems' | 'tree' | 'stash' | 'runes' | 'follow' | 'castles', key: string, ev: Event): void {
    this.cfg.patch(section, { [key]: (ev.target as HTMLInputElement).checked } as never);
  }

  go(id: Section): void {
    this.query.set('');
    this.section.set(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* no storage: it just does not remember the section */
    }
  }

  openUrl(url: string): void {
    void bridge.files.openExternal(url);
  }

  private savedSection(): Section {
    try {
      const v = sectionAlias(/[?&]s=([a-z]+)/.exec(location.hash)?.[1] ?? localStorage.getItem(SECTION_KEY));
      if (v && (v === SUPPORT_SECTION.id || v === COMMUNITY_SECTION.id || SECTIONS.some((s) => s.id === v))) return v;
    } catch {
      /* ignore */
    }
    return 'interface';
  }
}
