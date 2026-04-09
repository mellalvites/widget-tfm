import type { ImmutableObject } from 'seamless-immutable'

export interface Config {
  urlFeatureLayer: string
}

export type IMConfig = ImmutableObject<Config>
