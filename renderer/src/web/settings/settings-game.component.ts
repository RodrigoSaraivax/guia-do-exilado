import { ChangeDetectionStrategy, Component, inject, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { TPipe } from '../i18n/i18n';
import { SettingsPobComponent } from './settings-pob.component';
import { SettingsState } from './settings.state';
import { shortPath } from './short-path';

@Component({
  selector: 'app-settings-game',
  imports: [TPipe, IconComponent, SelectComponent, FormsModule, SettingsPobComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './settings-game.component.html',
  styleUrl: './settings-sections.scss',
})
export class SettingsGameComponent {
  protected readonly state = inject(SettingsState);
  protected readonly log = inject(LogWatcherService);
  private cfg = inject(ConfigService);

  protected readonly candidates = signal<{ file: string; mtime: number }[]>([]);
  protected readonly logFileOptions = computed<SelectOption[]>(() => {
    const cur = this.cfg.config().log.file;
    const list = this.candidates().map((c) => ({ value: c.file, label: this.shortPath(c.file) }));
    if (cur && !list.some((x) => x.value === cur)) list.push({ value: cur, label: this.shortPath(cur) });
    return list;
  });

  constructor() {
    void bridge.log.candidates().then((c) => this.candidates.set(c));
  }

  protected setLogFile(file: string | null): void {
    this.cfg.patch('log', { file });
  }

  protected async pickLog(): Promise<void> {
    const f = await bridge.log.pick();
    if (f) this.setLogFile(f);
  }

  protected async restartLog(): Promise<void> {
    await bridge.log.restart();
    this.candidates.set(await bridge.log.candidates());
  }

  protected setCharacter(name: string): void {
    this.cfg.patch('log', { character: name.trim() });
  }

  protected readonly gameTitleBad = signal(false);

  // Same rule as the main process (security.cjs): a short title would make any window count as the game.
  protected setGameTitle(text: string): void {
    const t = text.trim();
    const bad = t !== '' && (t.length < 4 || t.length > 100 || /[\u0000-\u001f\u007f-\u009f]/.test(t));
    this.gameTitleBad.set(bad);
    if (!bad) this.cfg.patch('window', { gameTitle: t });
  }

  protected async autoLog(ev: Event): Promise<void> {
    if ((ev.target as HTMLInputElement).checked) return this.setLogFile(null);
    const file = this.log.file() ?? this.candidates()[0]?.file ?? null;
    if (file) this.setLogFile(file);
    else {
      (ev.target as HTMLInputElement).checked = true;
      await this.pickLog();
    }
  }

  protected readonly shortPath = shortPath;
}
