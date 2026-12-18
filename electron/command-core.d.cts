type OfficialOption = { enabled: boolean; value: string; takesValue?: boolean };
type PresetShape = {
  modelPath: string;
  draftModelPath?: string;
  speculativeType?: string;
  mmprojPath?: string;
  loraPaths?: string[];
  host: string;
  port: number;
  apiKey: string;
  contextSize: number;
  gpuLayers: number;
  parallel: number;
  temperature: number;
  extraArgs: string;
  officialArgs?: Record<string, OfficialOption>;
};
type CommandCore = {
  buildServerArguments: (preset: PresetShape) => string[];
  canonicalFlag: (value: string) => string;
  findConflictingArgument: (text: string) => string | undefined;
  formatCommand: (executable: string, args: string[], shell?: 'cmd' | 'powershell') => string;
  managedFlags: Set<string>;
  normalizeOfficialArgs: (source?: Record<string, OfficialOption>) => Record<string, OfficialOption>;
  splitArguments: (text: string) => string[];
};
declare const core: CommandCore;
export = core;
