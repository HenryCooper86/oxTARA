import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default tseslint.config(
  // Build output, Tauri/Rust side (including generated src-tauri/gen), test
  // coverage, agent artifacts and dependencies are not lint targets.
  {
    ignores: [
      'dist/',
      'dist-desktop-tests/',
      'src-tauri/',
      'coverage/',
      'artifacts/',
      'node_modules/',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: {
      // The codebase has an established `_`-prefix convention for
      // intentionally-unused parameters/vars (callback arity, mock args,
      // deliberately-ignored destructure slots). tsconfig keeps
      // noUnusedLocals/noUnusedParameters off on purpose; this rule still
      // catches genuinely dead code while honoring that convention.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.flat['recommended-latest'].rules,
      // The three React-Compiler-powered rules below flag deliberate
      // pre-compiler patterns used throughout this codebase (latest-ref
      // subscriptions in store.tsx / modal.tsx, effect-driven external-state
      // synchronization, hand-managed memoization). Migrating those ~80 sites
      // is behavior-changing refactoring out of scope for introducing ESLint;
      // the classic react-hooks guarantees (rules-of-hooks,
      // exhaustive-deps) stay fully enforced.
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      // Warn-only: colocated non-component exports (constants, hooks,
      // helpers) are an established pattern here; fast-refresh edge cases
      // should not block CI.
      'react-refresh/only-export-components': 'warn',
    },
  },
);
