const merge = require('deepmerge');
const path = require('path');
const baseConfig = require('../../jest.config.packages');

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
  },
  // Replace base-config arrays (such as transformIgnorePatterns) instead of
  // concatenating them.
  { arrayMerge: (_destinationArray, sourceArray) => sourceArray },
);
