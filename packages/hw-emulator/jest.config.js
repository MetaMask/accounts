const merge = require('deepmerge');
const path = require('path');
const baseConfig = require('../../jest.config.packages');

// @qntx/ur ships ESM-only `.mjs`, and @ethereumjs/util pulls ESM-only
// @noble/curves and @noble/hashes (nested under its own node_modules), so let
// Jest's ESM transform handle them instead of skipping node_modules.
const transformIgnorePatterns = baseConfig.transformIgnorePatterns.map(
  (pattern) =>
    pattern.replace(
      '(?!(',
      '(?!(@qntx/ur|@ethereumjs/[^/]+|@noble/curves|@noble/hashes|',
    ),
);

module.exports = merge(
  baseConfig,
  {
    displayName: path.basename(__dirname),
    // A crashing watchman makes Jest 30 find no tests and exit 0.
    watchman: false,
    // Spike directories contain browser-context scripts named `test.js` that
    // Jest's default testMatch would otherwise pick up as test suites.
    testPathIgnorePatterns: ['/node_modules/', '/spike/'],
    coverageThreshold: {
      global: { branches: 10, functions: 20, lines: 20, statements: 20 },
    },
    transform: {
      '^.+\\.mjs$': require.resolve('../../jest.esm-transform.cjs'),
    },
    transformIgnorePatterns,
  },
  // Replace base-config arrays (such as transformIgnorePatterns) instead of
  // concatenating them.
  { arrayMerge: (_destinationArray, sourceArray) => sourceArray },
);
