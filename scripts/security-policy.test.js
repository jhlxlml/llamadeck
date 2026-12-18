import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './security-policy.cjs';
describe('development and production CSP', () => {
  it('blocks eval, inline scripts, external connections and frames in production', () => {
    const policy = contentSecurityPolicy();
    expect(policy).toContain("script-src 'self';"); expect(policy).not.toContain('unsafe-eval'); expect(policy).not.toContain('nonce-');
    expect(policy).toContain("connect-src 'none'"); expect(policy).toContain("frame-src 'none'");
  });
  it('allows only nonced development scripts and the local HMR connection', () => {
    const policy = contentSecurityPolicy('randomDevelopmentNonce');
    expect(policy).toContain("script-src 'self' 'nonce-randomDevelopmentNonce'"); expect(policy).toContain('ws://127.0.0.1:1420');
    expect(policy).not.toContain('unsafe-eval'); expect(() => contentSecurityPolicy("bad'; script-src *")).toThrow();
  });
});
