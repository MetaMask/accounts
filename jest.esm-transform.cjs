/**
 * Jest runs the packages as CommonJS, and some dependencies ship ESM only.
 * Transpile those files when the test runtime loads them.
 *
 * This file is CommonJS because Jest loads transformers without the
 * package's TypeScript build.
 */
const ts = require('typescript');

/**
 * @type {import('@jest/transform').Transformer}
 */
module.exports = {
  /**
   * Transpile an ESM file to CommonJS.
   *
   * @param {string} sourceText - ESM source from a dependency.
   * @param {string} sourcePath - Absolute path of the source file.
   * @returns {{ code: string }} CommonJS source Jest can execute.
   */
  process(sourceText, sourcePath) {
    const result = ts.transpileModule(sourceText, {
      compilerOptions: {
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
      // TypeScript forces ESM output for `.mjs` names, which would leave the
      // module unconverted. Present it as `.js` so it emits CommonJS.
      fileName: sourcePath.replace(/\.mjs$/u, '.js'),
    });

    return { code: result.outputText };
  },
};
