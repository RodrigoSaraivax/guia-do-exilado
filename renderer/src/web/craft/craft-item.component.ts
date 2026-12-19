import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CraftCardComponent } from './craft-card.component';
import { modText } from './craft-engine';
import { CraftRevealComponent } from './craft-reveal.component';
import { CraftState } from './craft.state';

@Component({
  selector: 'app-craft-item',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, CraftCardComponent, CraftRevealComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-item.component.html',
  styleUrls: ['./shared.scss', './craft-item.component.scss'],
})
export class CraftItemComponent {
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);

  protected setRepeat(v: string): void {
    this.state.repeat.set(Math.max(1, Math.min(500, Math.round(Number(v)) || 1)));
  }

  protected async copyItem(): Promise<void> {
    const v = this.state.view();
    const it = this.state.item();
    if (!v || !it) return;
    const lines = [`Item Class: ${this.state.data()?.title.en ?? ''}`, `Rarity: ${v.rarity === 'rare' ? 'Rare' : v.rarity === 'magic' ? 'Magic' : 'Normal'}`, v.name, it.base.name, '--------', `Item Level: ${it.ilvl}`];
    if (it.socketed.length) {
      lines.push('--------');
      for (const s of it.socketed) lines.push(s.en + ' (rune)');
    }
    if (it.mods.length) {
      lines.push('--------');
      for (const m of it.mods) lines.push(m.unrevealed ? '(unrevealed desecrated modifier)' : modText(m, 'en') + (m.fractured ? ' (fractured)' : ''));
    }
    for (const flag of [it.sanctified && 'Sanctified', it.corrupted && 'Corrupted']) if (flag) lines.push('--------', flag);
    const ok = await bridge.clipboard.write(lines.join('\n')).catch(() => false);
    if (ok) this.state.say(this.i18n.t('craft.copied'), 'ok');
    else this.state.say(this.i18n.t('regex.copyFail'), 'err');
  }
}
