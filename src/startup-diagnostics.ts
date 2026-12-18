import startupDiagnostics from '../electron/services/startup-diagnostics.cjs';
import type { StartupDiagnostic } from './types';

export function diagnoseFailure(message: string): StartupDiagnostic {
  return startupDiagnostics.diagnose(message);
}
