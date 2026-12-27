import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-worker/**',
      '**/.wrangler/**',
      '**/coverage/**',
      // Code d'Ecole Directe Plus repris tel quel (JSX, MIT) : voir apps/web/src/vendor/edp/LICENSE.md
      '**/vendor/edp/**',
      // Projet natif : écrit par Gradle et `cap sync`
      'apps/android/android/**',
      'apps/android/www/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    files: ['**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: [
      'deploy/**/*.mjs',
      'scripts/**/*.mjs',
      'apps/web/scripts/**/*.mjs',
      'apps/api/scripts/**/*.mjs',
      'apps/android/scripts/**/*.mjs',
    ],
    languageOptions: { globals: { ...globals.node } },
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.config.{js,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
);
