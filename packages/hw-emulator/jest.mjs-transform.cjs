/**
 * Jest's ESM transform for `.mjs` files.
 *
 * The shared transformer passes the real file name to TypeScript, which forces
 * ESM output for `.mjs` and leaves the module unconverted. Present it as `.js`
 * so TypeScript emits CommonJS.
 */
const base = require('../../jest.esm-transform.cjs');

module.exports = {
  /**
   * Transpile an ESM `.mjs` file to CommonJS.
   *
   * @param {string} sourceText - ESM source from a dependency.
   * @param {string} sourcePath - Absolute path of the source file.
   * @returns {{ code: string }} CommonJS source Jest can execute.
   */
  process(sourceText, sourcePath) {
    return base.process(sourceText, sourcePath.replace(/\.mjs$/u, '.js'));
  },
};
