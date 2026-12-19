import type { StepKind } from '../../../../ipc/models';

export type * from '../../../../ipc/models';

// My character's fixed entry in config.pob.profiles.
export const CHARACTER_PROFILE_ID = 'character';

export interface AreaInfo {
  id: string;
  act: number;
  name: string;
  town?: boolean;
  levelMin?: number;
  levelMax?: number;
}

type StepTag = 'optional';

export interface QuestReward {
  quest: string;
  items: string;
  from?: string;
}

export type GuideOptional =
  | string
  | {
      text: string;
      en?: string;
      items?: string;
      reward?: QuestReward;
      /** Own area: when entering it, the HUD shows this optional instead of the main one. */
      area?: string;
      /** Lightest guide style that still shows it; missing = Complete only. */
      style?: 'basic' | 'rush';
    };

interface GuideStep {
  id: string;
  area: string;
  kind: StepKind;
  title: string;
  target?: string;
  notes?: string[];
  optionals?: GuideOptional[];
  rewards?: QuestReward[];
  tags?: StepTag[];
}

interface GuideAct {
  act: number;
  draft?: boolean;
  steps: GuideStep[];
}

export interface GuideFile {
  meta: { name: string; version: string; note?: string };
  acts: GuideAct[];
}

export interface FlatStep extends GuideStep {
  act: number;
  draft: boolean;
}
