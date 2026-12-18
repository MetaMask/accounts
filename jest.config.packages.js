/*
 * For a detailed explanation regarding each configuration property and type check, visit:
 * https://jestjs.io/docs/configuration
 */

const ESM_DEPENDENCIES_TO_TRANSPILE = [
  '@ethereumjs/common',
  '@ethereumjs/rlp',
  '@ethereumjs/tx',
  '@ethereumjs/util',
  '@metamask/byte-utils',
  '@metamask/cryptography',
  '@metamask/error-utils',
  '@metamask/eth-sig-util',
  '@metamask/key-tree',
  '@metamask/key-derivation-purposes',
  '@metamask/messenger',
  '@metamask/node-utils',
  '@metamask/type-utils',
  '@metamask/utils',
  '@noble/curves',
  '@noble/hashes',
];

/** @type {import('@jest/types').Config.InitialOptions} */
module.exports = {
  transform: {
    // Override module settings so ts-jest compiles to CommonJS for tests
    // without affecting the ESM-only dist. ts-jest runs on the default
    // `typescript` package (the JS-based TypeScript 6 compiler); builds use
    // the TypeScript 7 native compiler, which has no JavaScript API.
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          module: 'CommonJS',
          moduleResolution: 'Node16',
          verbatimModuleSyntax: false,
          // TypeScript 6 no longer auto-includes packages from
          // `node_modules/@types`, so the ambient types used by test files
          // must be listed explicitly.
          types: ['jest', 'node', 'web'],
        },
      },
    ],
    // Transpile the ESM-only `@metamask/*` dependencies so Jest's CommonJS
    // runtime can load them.
    '^.+\\.js$': require.resolve('./jest.esm-transform.cjs'),
  },
  // All imported modules in your tests should be mocked automatically
  // automock: false,

  // Stop running tests after `n` failures
  // bail: 0,

  // The directory where Jest should store its cached dependency information
  // cacheDirectory: "/private/var/folders/fk/c3y07g0576j8_2s9m01pk4qw0000gn/T/jest_dx",

  // Automatically clear mock calls, instances and results before every test.
  // This does not remove any mock implementation that may have been provided,
  // so we disable it.
  // clearMocks: true,

  // Indicates whether the coverage information should be collected while executing the test
  collectCoverage: true,

  // An array of glob patterns indicating a set of files for which coverage information should be collected
  collectCoverageFrom: [
    './src/**/*.ts',
    // Ignore typing test files
    '!./src/**/*.test-d.ts',
    // Ignore index of subdirectories
    '!./src/**/*/index.ts',
  ],

  // The directory where Jest should output its coverage files
  coverageDirectory: 'coverage',

  // An array of regexp pattern strings used to skip coverage collection
  coveragePathIgnorePatterns: ['./src/index.ts'],

  // Indicates which provider should be used to instrument code for coverage
  coverageProvider: 'babel',

  // A list of reporter names that Jest uses when writing coverage reports
  coverageReporters: ['text', 'html', 'json-summary', 'lcov'],

  // An object that configures minimum threshold enforcement for coverage results
  // (Each package defines this separately)
  // coverageThreshold: undefined

  // A path to a custom dependency extractor
  // dependencyExtractor: undefined,

  // Make calling deprecated APIs throw helpful error messages
  // errorOnDeprecated: false,

  // Force coverage collection from ignored files using an array of glob patterns
  // forceCoverageMatch: [],

  // A path to a module which exports an async function that is triggered once before all test suites
  // globalSetup: undefined,

  // A path to a module which exports an async function that is triggered once after all test suites
  // globalTeardown: undefined,

  // A set of global variables that need to be available in all test environments
  // globals: {},

  // The maximum amount of workers used to run your tests. Can be specified as % or a number. E.g. maxWorkers: 10% will use 10% of your CPU amount + 1 as the maximum worker number. maxWorkers: 2 will use a maximum of 2 workers.
  // maxWorkers: "50%",

  // An array of directory names to be searched recursively up from the requiring module's location
  // moduleDirectories: [
  //   "node_modules"
  // ],

  // An array of file extensions your modules use
  // moduleFileExtensions: [
  //   "js",
  //   "jsx",
  //   "ts",
  //   "tsx",
  //   "json",
  //   "node"
  // ],

  // A map from regular expressions to module names or to arrays of module names that allow to stub out resources with a single module
  // Here we ensure that Jest resolves `@metamask/*` imports to the uncompiled source code for packages that live in this repo.
  // NOTE: This must be synchronized with the `paths` option in `tsconfig.packages.json`.
  moduleNameMapper: {
    // Resolve .js imports to their source .ts counterparts for Jest module resolution
    '^(\\.{1,2}/.*)\\.js$': '$1',
    // Listed before the `@metamask/*` wildcard so the cryptography subpaths are
    // not rewritten to a workspace source directory.
    '^@metamask/cryptography/(.+)$':
      '<rootDir>/../../node_modules/@metamask/cryptography/dist/$1.js',
    '^@metamask/(.+)/v2$': [
      '<rootDir>/../$1/src/v2',
      // Workspace packages whose dir name differs from the package name are
      // accessed via the node_modules symlink; resolve to /src so Jest loads
      // the TypeScript source rather than the ESM-only dist.
      '<rootDir>/../../node_modules/@metamask/$1/src/v2',
      // Some @metamask/* packages we are referencing aren't in this monorepo,
      // so in that case use their published versions
      '<rootDir>/../../node_modules/@metamask/$1/v2',
    ],
    '^@metamask/(.+)$': [
      '<rootDir>/../$1/src',
      // See note above for /v2 entries.
      '<rootDir>/../../node_modules/@metamask/$1/src',
      // Some @metamask/* packages we are referencing aren't in this monorepo,
      // so in that case use their published versions
      '<rootDir>/../../node_modules/@metamask/$1',
      // Some published @metamask/* packages are ESM-only and have no `main`
      // field, so resolving their package directory fails. In that case, use
      // their ESM entrypoint directly. This is only safe for modules that are
      // mocked with `jest.mock`, since Jest's CommonJS runtime cannot execute
      // native ESM.
      '<rootDir>/../../node_modules/@metamask/$1/dist/index.js',
    ],
  },

  // An array of regexp pattern strings, matched against all module paths before considered 'visible' to the module loader
  // modulePathIgnorePatterns: [],

  // Activates notifications for test results
  // notify: false,

  // An enum that specifies notification mode. Requires { notify: true }
  // notifyMode: "failure-change",

  // Run tests from one or more projects
  // projects: undefined

  // Use this configuration option to add custom reporters to Jest
  // reporters: undefined,

  // "resetMocks" resets all mocks, including mocked modules, to jest.fn(),
  // between each test case.
  resetMocks: true,

  // Reset the module registry before running each individual test
  // resetModules: false,

  // A path to a custom resolver
  // resolver: undefined,

  // "restoreMocks" restores all mocks created using jest.spyOn to their
  // original implementations, between each test. It does not affect mocked
  // modules.
  restoreMocks: true,

  // The root directory that Jest should scan for tests and modules within
  // rootDir: undefined,

  // A list of paths to directories that Jest should use to search for files in
  // roots: [
  //   "<rootDir>"
  // ],

  // Allows you to use a custom runner instead of Jest's default test runner
  // runner: "jest-runner",

  // The paths to modules that run some code to configure or set up the testing environment before each test
  // setupFiles: ['../../tests/setup.ts'],

  // A list of paths to modules that run some code to configure or set up the testing framework before each test
  // setupFilesAfterEnv: ['../../tests/setupAfterEnv/index.ts'],

  // The number of seconds after which a test is considered as slow and reported as such in the results.
  // slowTestThreshold: 5,

  // A list of paths to snapshot serializer modules Jest should use for snapshot testing
  // snapshotSerializers: [],

  // The test environment that will be used for testing
  testEnvironment: 'node',

  // Options that will be passed to the testEnvironment
  testEnvironmentOptions: {
    customExportConditions: ['node', 'node-addons'],
  },

  // Adds a location field to test results
  // testLocationInResults: false,

  // The glob patterns Jest uses to detect test files
  // testMatch: [
  //   "**/__tests__/**/*.[jt]s?(x)",
  //   "**/?(*.)+(spec|test).[tj]s?(x)"
  // ],

  // An array of regexp pattern strings that are matched against all test paths, matched tests are skipped
  // testPathIgnorePatterns: [
  //   "/node_modules/"
  // ],

  // The regexp pattern or array of patterns that Jest uses to detect test files
  // testRegex: [],

  // This option allows the use of a custom results processor
  // testResultsProcessor: undefined,

  // This option allows use of a custom test runner
  // testRunner: "jest-circus/runner",

  // Default timeout of a test in milliseconds.
  testTimeout: 2000,

  // This option sets the URL for the jsdom environment. It is reflected in properties such as location.href
  // testURL: "http://localhost",

  // Setting this value to "fake" allows the use of fake timers for functions such as "setTimeout"
  // timers: "real",

  // An array of regexp pattern strings that are matched against all source file paths, matched files will skip transformation
  transformIgnorePatterns: [
    `/node_modules/(?!(${ESM_DEPENDENCIES_TO_TRANSPILE.join('|')})/)`,
  ],

  // An array of regexp pattern strings that are matched against all modules before the module loader will automatically return a mock for them
  // unmockedModulePathPatterns: undefined,

  // Indicates whether each individual test should be reported during the run
  // verbose: undefined,

  // An array of regexp patterns that are matched against all source file paths before re-running tests in watch mode
  // watchPathIgnorePatterns: [],

  // Whether to use watchman for file crawling
  // watchman: true,
};
