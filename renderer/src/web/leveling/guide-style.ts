import type { FlatStep, GuideOptional, GuideStyle } from '../background/models';

export const GUIDE_STYLES: readonly GuideStyle[] = ['complete', 'basic', 'rush'];

// A hand-edited config can hold any string: unknown values behave as Complete.
export function guideStyleOf(v: unknown): GuideStyle {
  return GUIDE_STYLES.includes(v as GuideStyle) ? (v as GuideStyle) : 'complete';
}

export function optionalShown(o: GuideOptional, style: GuideStyle): boolean {
  if (style === 'complete') return true;
  const tag = typeof o === 'string' ? undefined : o.style;
  return tag === 'rush' || (style === 'basic' && tag === 'basic');
}

export function visibleOptionals(step: FlatStep | null | undefined, style: GuideStyle): GuideOptional[] {
  return (step?.optionals ?? []).filter((o) => optionalShown(o, style));
}

// League rewards (Ritual, Abyss...) are extras too: Rush leaves them out.
export function showsLeague(style: GuideStyle): boolean {
  return style !== 'rush';
}
