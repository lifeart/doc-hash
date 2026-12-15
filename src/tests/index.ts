import 'decorator-transforms/globals';
import 'qunit/qunit/qunit.css';
import 'qunit-theme-ember/qunit.css';

import * as QUnit from 'qunit';
import { setup } from 'qunit-dom';
import { cleanupRender } from '@lifeart/gxt/test-utils';
import { setupCiReporter } from './ci-reporter';

setupCiReporter();

setup(QUnit.assert, {
  getRootElement() {
    return document.getElementById('ember-testing')!;
  },
});

QUnit.hooks.afterEach(async function () {
  await cleanupRender();
});

// чистые тесты: идут и в node (pnpm run test:node), и здесь, в браузере
import.meta.glob('./node/**/*-test.{ts,js}', { eager: true });
import.meta.glob('./unit/**/*-test.{gts,ts,js,gjs}', { eager: true });
import.meta.glob('./integration/**/*-test.{gts,ts,js,gjs}', {
  eager: true,
});
