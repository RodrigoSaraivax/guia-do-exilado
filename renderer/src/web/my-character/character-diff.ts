import type { PobBuildData } from '../background/bridge';
import type { FollowSourceKind, FollowStage } from '../background/models';

// Sites whose stages come from their own planner, not from a PoB: gems and tree may be incomplete there.
const PARTIAL_SOURCES: ReadonlySet<FollowSourceKind> = new Set(['maxroll', 'mobalytics', 'poevault']);
// Levels behind before the pasted code counts as old.
const STALE_LEVELS = 3;

export interface TreeNodeInfo {
  name: string;
  notable?: boolean;
  keystone?: boolean;
}

interface SkillSupports {
  skill: string;
  supports: string[];
}

export interface CharacterDiff {
  partial: boolean;
  missingSkills: string[];
  missingSupports: SkillSupports[];
  hasTree: boolean;
  missingNotables: string[];
  extraNotables: string[];
  missingSmall: number;
  extraSmall: number;
}

interface GemLike {
  name: string;
  support: boolean;
  enabled?: boolean;
}

interface GroupLike {
  enabled: boolean;
  gems: GemLike[];
}

const key = (name: string) => name.trim().toLowerCase();

// Supports per skill across every group (the same skill may sit in two groups); turned-off groups are alternatives.
function supportsBySkill(groups: GroupLike[]): Map<string, { skill: string; supports: Map<string, string> }> {
  const out = new Map<string, { skill: string; supports: Map<string, string> }>();
  for (const g of groups) {
    if (g.enabled === false) continue;
    const gems = g.gems.filter((x) => x.enabled !== false && x.name.trim());
    const sups = gems.filter((x) => x.support);
    for (const s of gems.filter((x) => !x.support)) {
      const entry = out.get(key(s.name)) ?? { skill: s.name, supports: new Map<string, string>() };
      for (const sup of sups) entry.supports.set(key(sup.name), sup.name);
      out.set(key(s.name), entry);
    }
  }
  return out;
}

function activeOf<T extends { active: boolean }>(list: T[]): T | null {
  return list.find((x) => x.active) ?? list[0] ?? null;
}

function isPartialSource(kind: FollowSourceKind | null | undefined): boolean {
  return !!kind && PARTIAL_SOURCES.has(kind);
}

export function isStaleLevel(now: number | null | undefined, code: number | null | undefined): boolean {
  return typeof now === 'number' && typeof code === 'number' && code > 0 && now - code >= STALE_LEVELS;
}

// What the followed build's stage has that the character lacks (and tree points the character took elsewhere).
export function characterDiff(
  character: PobBuildData,
  stage: FollowStage | null,
  sourceKind: FollowSourceKind | null,
  nodeInfo: (id: number) => TreeNodeInfo | null = () => null,
): CharacterDiff {
  const mine = supportsBySkill(activeOf(character.skillSets)?.groups ?? []);
  const wanted = supportsBySkill(stage?.groups ?? []);
  const missingSkills: string[] = [];
  const missingSupports: SkillSupports[] = [];
  for (const [k, want] of wanted) {
    const have = mine.get(k);
    if (!have) {
      missingSkills.push(want.skill);
      continue;
    }
    const supports = [...want.supports].filter(([sk]) => !have.supports.has(sk)).map(([, name]) => name);
    if (supports.length) missingSupports.push({ skill: want.skill, supports });
  }

  const spec = activeOf(character.treeSpecs);
  const hasTree = !!spec && !!stage?.tree;
  const charNodes = new Set(spec?.nodes ?? []);
  const buildNodes = new Set(stage?.tree?.nodes ?? []);
  const missing = hasTree ? [...buildNodes].filter((n) => !charNodes.has(n)) : [];
  const extra = hasTree ? [...charNodes].filter((n) => !buildNodes.has(n)) : [];
  const split = (ids: number[]) => {
    const named: string[] = [];
    let small = 0;
    for (const id of ids) {
      const info = nodeInfo(id);
      if (info && (info.notable || info.keystone) && info.name) named.push(info.name);
      else small++;
    }
    return { named: [...new Set(named)].sort((a, b) => a.localeCompare(b)), small };
  };
  const m = split(missing);
  const e = split(extra);

  return {
    partial: isPartialSource(sourceKind),
    missingSkills,
    missingSupports,
    hasTree,
    missingNotables: m.named,
    extraNotables: e.named,
    missingSmall: m.small,
    extraSmall: e.small,
  };
}
