// Собирает результаты QUnit в window.__qunitResults, чтобы headless-прогон
// (tools/test-browser.mjs) мог дождаться конца и вернуть код выхода.
import * as QUnit from 'qunit';

export interface CiTestResult {
  module: string;
  name: string;
  passed: number;
  failed: number;
  runtime: number;
  errors: string[];
}

export interface CiRunResults {
  total: number;
  passed: number;
  failed: number;
  runtime: number;
  tests: CiTestResult[];
}

declare global {
  interface Window {
    __qunitResults?: CiRunResults;
  }
}

function describe(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function setupCiReporter(): void {
  const tests: CiTestResult[] = [];
  let errors: string[] = [];

  QUnit.testStart(() => {
    errors = [];
  });

  QUnit.log((details) => {
    if (details.result) return;
    const lines = [details.message || 'assertion failed'];
    lines.push(`expected: ${describe(details.expected)}`);
    lines.push(`actual:   ${describe(details.actual)}`);
    if (details.source) lines.push(details.source);
    errors.push(lines.join('\n'));
  });

  QUnit.testDone((details) => {
    tests.push({
      module: details.module,
      name: details.name,
      passed: details.passed,
      failed: details.failed,
      runtime: details.runtime,
      errors,
    });
  });

  QUnit.done((details) => {
    window.__qunitResults = {
      total: details.total,
      passed: details.passed,
      failed: details.failed,
      runtime: details.runtime,
      tests,
    };
  });
}
