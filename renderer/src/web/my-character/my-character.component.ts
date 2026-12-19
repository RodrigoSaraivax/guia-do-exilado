import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { CHARACTER_PROFILE_ID, PobService } from '../background/pob.service';
import { FollowService } from '../builds/follow/follow.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { characterDiff, type CharacterDiff } from './character-diff';
import { CharacterService } from './character.service';

const ERROR_KEYS: Record<string, string> = {
  'not-pob': 'character.err.notPob',
  empty: 'character.err.empty',
  fetch: 'character.err.fetch',
  invalid: 'character.err.invalid',
};

@Component({
  selector: 'app-my-character',
  imports: [TPipe, IconComponent, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-character.component.html',
  styleUrl: './my-character.component.scss',
})
export class MyCharacterComponent {
  protected readonly pob = inject(PobService);
  protected readonly character = inject(CharacterService);
  protected readonly follow = inject(FollowService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  protected readonly code = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly confirmRemove = signal(false);

  protected readonly classLine = computed(() => {
    const c = this.character.info();
    if (!c) return '';
    const cls = [c.className, c.ascendancy].filter(Boolean).map((x) => this.data.gameName(x, 'classes'));
    const level = c.level ? `${this.i18n.t('level.char')} ${c.level}` : '';
    return [...cls, level].filter(Boolean).join(' · ');
  });

  private readonly stage = computed(() => {
    const b = this.follow.build();
    return b ? (b.stages[Math.max(0, this.follow.current())] ?? null) : null;
  });

  // Re-read when the code is pasted again or the followed build or its stage changes.
  private readonly diffData = resource({
    params: () => {
      const pastedAt = this.character.info()?.pastedAt ?? 0;
      if (!this.character.active() || !bridge.isElectron) return undefined;
      return { pastedAt, stage: this.stage(), kind: this.follow.build()?.source.kind ?? null };
    },
    loader: async ({ params }): Promise<CharacterDiff | null> => {
      const res = await this.pob.buildData(CHARACTER_PROFILE_ID);
      if (!res.ok) return null;
      const spec = res.data.treeSpecs.find((s) => s.active) ?? res.data.treeSpecs[0];
      const tree = spec && params.stage?.tree ? await this.pob.pob2Tree(spec.treeVersion || undefined).then((r) => (r.ok ? r.data : null), () => null) : null;
      return characterDiff(res.data, params.stage, params.kind, (id) => tree?.nodes[String(id)] ?? null);
    },
  });
  protected readonly diff = computed(() => (this.diffData.hasValue() ? this.diffData.value() : null));
  protected readonly diffLoading = computed(() => this.diffData.isLoading());
  protected readonly diffEmpty = computed(() => {
    const d = this.diff();
    return !!d && !d.missingSkills.length && !d.missingSupports.length && !d.missingNotables.length && !d.extraNotables.length && !d.missingSmall && !d.extraSmall;
  });

  protected async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const res = await this.pob.setCharacter(this.code());
      if (res.ok) this.code.set('');
      else this.error.set(this.i18n.t(ERROR_KEYS[res.code] ?? 'character.err.invalid'));
    } catch {
      this.error.set(this.i18n.t('character.err.fetch'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    this.confirmRemove.set(false);
    await this.pob.clearCharacter();
  }
}
