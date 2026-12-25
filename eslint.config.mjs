import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import prettierRecommended from 'eslint-plugin-prettier/recommended'

// Flat-config port of the former .eslintrc (eslint >= 10 no longer reads .eslintrc / .eslintignore)
export default tseslint.config(
  { ignores: ['dist/', 'docs/'] },
  {
    // .ts only, as before: src/layout/hierarchy/tree/index.js is vendored d3 code
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.eslintRecommended, prettierRecommended],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 2018,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        Atomics: 'readonly',
        SharedArrayBuffer: 'readonly'
      }
    },
    rules: {
      'prettier/prettier': ['error'],
      'no-console': ['error', { allow: ['warn'] }],
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // new in eslint 9/10 `recommended`; existing findings tracked in #163, then promote back to 'error'
      'no-constant-binary-expression': 'warn',
      'no-useless-assignment': 'warn',
      'preserve-caught-error': 'warn'
    }
  }
)
