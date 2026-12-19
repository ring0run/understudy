export type Files = Record<string, string>;
export interface Source {
  name: string;
  files: Files;
  digest: string;
}
export interface Turn {
  input: string;
  output?: string;
  error?: string;
  started: number;
  latency?: number;
  tokens?: number;
  cost?: number;
  edits: string[];
}
export type Phase = 'starting' | 'running' | 'sleeping' | 'archived' | 'failed';
export interface Branch {
  label: string;
  vm?: string;
  model: string;
  phase: Phase;
  turns: Turn[];
  files: Files;
  compute?: number;
  favorite?: boolean;
  attempts?: number;
}
export interface Experiment {
  id: string;
  name: string;
  source: Source;
  mode: 'ring0' | 'practice';
  created: number;
  ttl: number;
  limit: number;
  org?: string;
  seed?: string;
  race?: string;
  branches: Branch[];
  blind: boolean;
  event: string;
  failure?: string;
  closed?: boolean;
}
export interface Provider {
  id: string;
  url: string;
  tokenEnv?: string;
  tools?: boolean;
  models: string[];
}
export interface Settings {
  orgId?: string;
  keyFile?: string;
  providers: Provider[];
  maxTurns: number;
  ttl: number;
  limit: number;
}
export interface Catalog {
  busy: string[];
  sources: Source[];
  models: string[];
  org?: string;
  experiments: Experiment[];
  ttl: number;
  limit: number;
  maxTurns: number;
}
