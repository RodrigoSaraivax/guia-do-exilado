import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { NoteTemplate, Note, ToolsService, noteTemplates } from '../tools/tools.service';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent } from '../ui/page-head.component';
import { ClickOutsideDirective } from '../ui/click-outside.directive';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';

const NOTE_ICONS = ['target', 'shield', 'map', 'hammer', 'edit', 'gem', 'skull', 'swords', 'flame', 'star', 'book', 'bag'];

@Component({
  selector: 'app-notes',
  imports: [TPipe, FormsModule, IconComponent, PageHeadComponent, ClickOutsideDirective, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notes.component.html',
  styleUrl: './notes.component.scss',
})
export class NotesComponent {
  protected tools = inject(ToolsService);

  private readonly i18n = inject(I18n);
  protected readonly templates = computed(() => noteTemplates(this.i18n.lang()));
  protected readonly icons = NOTE_ICONS;
  protected readonly search = signal('');
  protected readonly selected = signal<string | null>(null);
  protected readonly menu = signal(false);
  protected readonly iconMenu = signal(false);
  protected readonly newTask = signal('');

  private readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.tools.notes().filter((n) => !q || this.titleOf(n).toLowerCase().includes(q) || n.text.toLowerCase().includes(q));
  });
  protected readonly pinned = computed(() => this.filtered().filter((n) => n.pinned));
  protected readonly others = computed(() => this.filtered().filter((n) => !n.pinned));

  protected readonly note = computed(() => this.tools.notes().find((n) => n.id === this.selected()) ?? this.tools.notes()[0] ?? null);

  protected titleOf(n: Note): string {
    return n.title.trim() || n.text.trim().split('\n')[0].slice(0, 40);
  }

  protected iconOf(n: Note): string {
    return n.icon || 'edit';
  }

  protected done(n: Note): number {
    return (n.tasks ?? []).filter((t) => t.done).length;
  }

  protected pct(n: Note): number {
    const total = n.tasks?.length ?? 0;
    return total ? Math.round((this.done(n) / total) * 100) : 0;
  }

  protected create(tpl: NoteTemplate): void {
    this.selected.set(this.tools.addNote(tpl));
    this.menu.set(false);
  }

  protected remove(n: Note): void {
    this.tools.removeNote(n.id);
    if (this.selected() === n.id) this.selected.set(null);
  }

  protected addTask(n: Note): void {
    this.tools.addTask(n.id, this.newTask());
    this.newTask.set('');
  }

  protected pickIcon(n: Note, icon: string): void {
    this.tools.updateNote(n.id, { icon });
    this.iconMenu.set(false);
  }

  protected value(ev: Event): string {
    return (ev.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
}
