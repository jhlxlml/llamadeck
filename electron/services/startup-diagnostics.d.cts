type StartupDiagnostic = {
  code: 'cuda' | 'memory' | 'parameter' | 'port' | 'model' | 'generic';
  title: string;
  detail: string;
  action: string;
};

declare const startupDiagnostics: {
  diagnose: (message: string) => StartupDiagnostic;
};

export = startupDiagnostics;
