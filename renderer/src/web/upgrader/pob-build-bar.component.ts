import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { PobContext } from '../background/models';
import { PobService } from '../background/pob.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CharacterService } from '../my-character/character.service';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { barStats } from './pob-sheet';

@Component({
  selector: 'app-pob-build-bar',
  imports: [TPipe, IconComponent, SelectComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-build-bar.component.html',
  styleUrl: './pob-build-bar.component.scss',
})
export class PobBuildBarComponent {
  protected readonly pob = inject(PobService);
  protected readonly character = inject(CharacterService);
  private readonly i18n = inject(I18n);

  protected readonly buildOptions = computed<SelectOption[]>(() => this.pob.profiles().map((p) => ({ value: p.id, label: p.name })));

  protected readonly stats = computed(() => barStats(this.pob.loadedBuild(), this.i18n));

  // Picking another build here follows it too; the build list handles it (and shows when it fails).
  readonly pick = output<string>();

  protected selectBuild(id: string): void {
    this.pick.emit(id);
  }

  protected setContext(context: PobContext): void {
    if (this.pob.activeProfile()?.context === context) return;
    void this.pob.updatePreset({ context });
  }
}
