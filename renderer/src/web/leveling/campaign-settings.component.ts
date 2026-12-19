import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { SETTINGS_PANEL_STYLES } from '../ui/settings-panel.styles';
import { GUIDE_STYLES, guideStyleOf } from './guide-style';

@Component({
  selector: 'app-campaign-settings',
  imports: [TPipe, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: SETTINGS_PANEL_STYLES,
  template: `
    <div class="panel">
      <h3 class="set-group">{{ 'settings.guide' | t }}</h3>
      <div class="set-row">
        <div class="set-label">
          <span class="t">{{ 'settings.guideStyle' | t }}</span>
          <span class="d">{{ 'settings.guideStyle.' + style() + '.d' | t }}</span>
        </div>
        <div class="set-ctrl">
          <app-select [options]="styleOptions()" [value]="style()" [sort]="false" (valueChange)="setStyle($event)" />
        </div>
      </div>
      <label class="set-row">
        <div class="set-label">
          <span class="t">{{ 'settings.autoAdvance' | t }}</span>
          <span class="d">{{ 'fs.autoAdvance.d' | t }}</span>
        </div>
        <div class="set-ctrl"><input type="checkbox" class="toggle" [checked]="c().guide.autoAdvance" (change)="bool('guide', 'autoAdvance', $event)" /></div>
      </label>

      <h3 class="set-group gap">{{ 'settings.timer' | t }}</h3>
      <label class="set-row">
        <div class="set-label">
          <span class="t">{{ 'settings.timerEnabled' | t }}</span>
        </div>
        <div class="set-ctrl"><input type="checkbox" class="toggle" [checked]="c().timer.enabled" (change)="bool('timer', 'enabled', $event)" /></div>
      </label>
      <label class="set-row">
        <div class="set-label">
          <span class="t">{{ 'settings.autoStart' | t }}</span>
          <span class="d">{{ 'fs.autoStart.d' | t }}</span>
        </div>
        <div class="set-ctrl"><input type="checkbox" class="toggle" [checked]="c().timer.autoStart" (change)="bool('timer', 'autoStart', $event)" /></div>
      </label>
      <p class="set-note">{{ 'settings.timerRules' | t }}</p>
    </div>
  `,
})
export class CampaignSettingsComponent {
  protected cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly style = computed(() => guideStyleOf(this.cfg.config().guide.style));
  protected readonly styleOptions = computed<SelectOption[]>(() => GUIDE_STYLES.map((value) => ({ value, label: this.i18n.t('settings.guideStyle.' + value) })));

  protected c() {
    return this.cfg.config();
  }

  protected setStyle(v: string | number): void {
    this.cfg.patch('guide', { style: guideStyleOf(v) });
  }

  protected bool(section: 'guide' | 'timer', key: string, ev: Event): void {
    this.cfg.patch(section, { [key]: (ev.target as HTMLInputElement).checked } as never);
  }
}
