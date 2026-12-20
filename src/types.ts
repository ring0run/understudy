export type Files = Record<string, string>;
export type Runtime = 'gascity' | 'workspace';
export interface Source {
  runtime?: Runtime;
  example?: 'port-ember';
  name: string;
  files: Files;
  digest: string;
}
export interface Inventory {
  changes: { path: string; before: string | null; after: string | null }[];
  count: number;
  incomplete: boolean;
  sampled: number;
}
export interface ShellResult {
  pid: number;
  output: string;
  exitCode: number | null;
  log?: string;
}
export interface Turn {
  input: string;
  output?: string;
  error?: string;
  started: number;
  latency?: number;
  tokens?: number;
  tokenUsage?: {
    requests: number;
    input?: number;
    cachedInput?: number;
    output?: number;
  };
  cost?: number;
  edits: string[];
  before?: Record<string, string | null>;
  commands?: { command: string; exitCode?: number | null; log?: string; pid?: number }[];
  inventory?: Inventory;
}
export type Phase = 'starting' | 'running' | 'sleeping' | 'archived' | 'failed';
export interface Branch {
  label: string;
  vm?: string;
  model: string;
  reasoningEffort?: string;
  phase: Phase;
  turns: Turn[];
  files: Files;
  compute?: number;
  favorite?: boolean;
  attempts?: number;
  root?: boolean;
  previewPartial?: boolean;
  inventoryEnabled?: boolean;
  inventory?: Inventory;
  inventoryError?: boolean;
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
  forkPendingUntil?: number;
  branches: Branch[];
  blind: boolean;
  event: string;
  failure?: string;
  closed?: boolean;
  parent?: string;
  pendingPrompt?: { input: string; target: string };
}
export interface Provider {
  id: string;
  url: string;
  tokenEnv?: string;
  tokenFile?: string;
  reasoningEffort?: string;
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
  answering: string[];
  sources: Source[];
  models: string[];
  org?: string;
  experiments: Experiment[];
  ttl: number;
  limit: number;
  maxTurns: number;
}
