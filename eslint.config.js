import js from '@eslint/js';
import globals from 'globals';
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  security.configs.recommended,
  {
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-alert': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      'security/detect-object-injection': 'off',
      'no-restricted-properties': [
        'error',
        {
          property: 'innerHTML',
          message: 'Prohibido usar innerHTML por riesgo de XSS. Usa lit-html o textContent.',
        },
        {
          property: 'outerHTML',
          message: 'Prohibido usar outerHTML por riesgo de XSS. Usa lit-html.',
        },
        {
          property: 'insertAdjacentHTML',
          message: 'Prohibido usar insertAdjacentHTML por riesgo de XSS.',
        },
        {
          object: 'document',
          property: 'write',
          message: 'Prohibido usar document.write.',
        },
      ],
    },
  },
  {
    files: ['vite.config.ts', 'scripts/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-object-injection': 'off',
    },
  }
);
