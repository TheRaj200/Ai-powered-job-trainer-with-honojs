import type { RoadmapState } from '@interview-trainer/contracts';
import type { SpaceActor } from '../spaces/spaces.model.js';
export interface RoadmapDocument extends RoadmapState {
  _id: string;
  jobActor?: SpaceActor;
  lease?: string;
  leaseUntil?: Date;
  generations?: number;
  generationDay?: string;
}
