// https://nuxt.com/docs/api/configuration/nuxt-config
import {
  appLocales,
  defaultLocaleCode,
  localeVariants,
  publicSiteDescription,
  publicSiteName,
} from './shared/utils/app-locales';
import { bundledFontFaces, bundledFontWeights } from './shared/utils/bundled-fonts';
import { normalizeEnvBoolean } from './shared/utils/env-boolean';
import {
  defaultUserSettingsStorageBase,
  normalizeOptionalString,
  normalizeUserSettingsStorageDriver,
  resolveOptionalUpstashRedisCredentials,
} from './shared/utils/user-settings-storage-env';

type UserSettingsStorageConfig = {
  driver: string;
  base?: string;
  url?: string;
  token?: string;
};

type UserSettingsStorageAdapter = {
  defaultBase?: string;
  createConfig: (context: UserSettingsStorageContext) => UserSettingsStorageConfig;
};

type UserSettingsStorageContext = {
  driver: string;
  base?: string;
};

const DEFAULT_NITRO_USER_SETTINGS_STORAGE_DRIVER = 'fs';
const BASE_SCOPED_USER_SETTINGS_STORAGE_ADAPTERS: Record<string, UserSettingsStorageAdapter> = {
  fs: {
    createConfig: createBaseScopedUserSettingsStorageConfig,
  },
  upstash: {
    createConfig: createUpstashUserSettingsStorageConfig,
  },
};

const USER_SETTINGS_STORAGE_DRIVER = normalizeUserSettingsStorageDriver(
  process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER
);
const USER_SETTINGS_STORAGE_BASE =
  normalizeOptionalString(process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE) ||
  defaultUserSettingsStorageBase(USER_SETTINGS_STORAGE_DRIVER);

function createBaseScopedUserSettingsStorageConfig(context: UserSettingsStorageContext) {
  return {
    driver: context.driver,
    ...(context.base ? { base: context.base } : {}),
  };
}

function createUpstashUserSettingsStorageConfig(context: UserSettingsStorageContext) {
  const credentials = resolveOptionalUpstashRedisCredentials(process.env);

  return {
    ...createBaseScopedUserSettingsStorageConfig(context),
    ...(credentials ? { url: credentials.url, token: credentials.token } : {}),
  };
}

function userSettingsStorageConfig() {
  const context = {
    driver: USER_SETTINGS_STORAGE_DRIVER,
    base: USER_SETTINGS_STORAGE_BASE,
  };

  if (context.driver === 'redis') {
    // Redis settings are handled by the server adapter; keep Nitro's mount local.
    return createBaseScopedUserSettingsStorageConfig({
      driver: DEFAULT_NITRO_USER_SETTINGS_STORAGE_DRIVER,
      base: defaultUserSettingsStorageBase(DEFAULT_NITRO_USER_SETTINGS_STORAGE_DRIVER),
    });
  }

  const adapter =
    BASE_SCOPED_USER_SETTINGS_STORAGE_ADAPTERS[context.driver] ??
    ({
      createConfig: createBaseScopedUserSettingsStorageConfig,
    } satisfies UserSettingsStorageAdapter);

  return adapter.createConfig(context);
}

const tokenEnabled = normalizeEnvBoolean(process.env.NUXT_AUTH_PAT_ENABLED, true);
const oauthRequested = normalizeEnvBoolean(process.env.NUXT_AUTH_GITHUB_OAUTH_ENABLED, true);
const oauthEnvReady = Boolean(
  process.env.NUXT_OAUTH_GITHUB_CLIENT_ID && process.env.NUXT_OAUTH_GITHUB_CLIENT_SECRET
);
const effectiveOAuthEnabled = oauthRequested && oauthEnvReady;
const personalModeEnabled = normalizeEnvBoolean(process.env.NUXT_AUTH_PERSONAL_MODE_ENABLED, true);

function siteConfig() {
  return personalModeEnabled ? { indexable: false } : {};
}

/**
 * One rule, one explicit key per locale. Route-rule keys are interpreted by two
 * matchers that disagree on any wildcard before the last segment: Nuxt's rou3
 * matcher drops everything after `**` (the key becomes a catch-all), and Nitro
 * 2's radix3 matcher never matches it. Expanded keys are portable to both.
 */
function localeRouteRules<const T extends Record<string, unknown>>(
  path: string,
  rule: T
): Record<string, T> {
  return Object.fromEntries(localeVariants(path).map((variant) => [variant, { ...rule }]));
}

// Baseline headers only. A script-restricting CSP needs per-response Nuxt nonces.
const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
};

if (!personalModeEnabled && !tokenEnabled && !oauthRequested) {
  throw new Error(
    'GitPulse auth configuration is invalid: both token input and GitHub OAuth are disabled. Enable NUXT_AUTH_PAT_ENABLED or NUXT_AUTH_GITHUB_OAUTH_ENABLED before starting the app.'
  );
}

if (!personalModeEnabled && oauthRequested && !oauthEnvReady) {
  console.warn(
    '[auth] GitHub OAuth is enabled by configuration, but NUXT_OAUTH_GITHUB_CLIENT_ID or NUXT_OAUTH_GITHUB_CLIENT_SECRET is missing. OAuth has been disabled for this runtime.'
  );
}

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  app: {
    head: {
      // Note: titleTemplate function is set in app.vue to prevent "GitPulse - GitPulse" on homepage
      title: 'GitPulse',
      link: [
        {
          rel: 'icon',
          type: 'image/x-icon',
          href: '/favicon.ico',
        },
      ],
    },
  },
  ignore: [
    'flutter/**',
    'extension/**',
    'extension/.output/**',
    'extension/.wxt/**',
    'extension/node_modules/**',
  ],

  runtimeConfig: {
    // nuxt-auth-utils seals the session with a secret derived from `appSecret`
    // (`NUXT_APP_SECRET`); `session.password` no longer exists.
    session: {
      cookie: {
        secure: process.env.NODE_ENV === 'production',
      },
    },
    // `gitpulseAuth` keeps the env names on NUXT_GITPULSE_AUTH_*.
    // NUXT_GIT_PULSE_AUTH_* is applied later, only when that value is blank.
    gitpulseAuth: {
      personalModeEnabled: String(personalModeEnabled),
      tokenEnabled: String(personalModeEnabled ? false : tokenEnabled),
      githubOAuthEnabled: String(personalModeEnabled ? false : effectiveOAuthEnabled),
      githubOAuthRequested: String(personalModeEnabled ? false : oauthRequested),
      githubOAuthEnvReady: String(oauthEnvReady),
      githubToken: '',
      personalPassword: '',
      personalCookieSecret: '',
    },
    // Git is a capability of the server, not of one feature: `NUXT_GITPULSE_GIT_ENABLED`
    // says this deployment offers it, and the startup probe says the host can run it.
    gitpulse: {
      gitEnabled: 'true',
    },
  },

  css: ['~/assets/scss/main.scss'],

  build: {
    // Nuxt 4.7 emits a synthetic ESM-only `vue` package in server output; packages
    // with a CJS `main` and no `exports` map would otherwise `require('vue')` at
    // runtime and fail with ERR_REQUIRE_ESM under Vercel's Node loader.
    transpile: ['@lucide/vue', 'simplebar-vue'],
  },

  nitro: {
    minify: true,
    storage: {
      userSettings: userSettingsStorageConfig(),
    },
    devStorage: {
      userSettings: userSettingsStorageConfig(),
    },
  },

  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          quietDeps: true,
          silenceDeprecations: ['if-function', 'global-builtin', 'import'],
        },
      },
    },
  },

  routeRules: {
    '/**': { headers: SECURITY_HEADERS },
    ...localeRouteRules('/native-login', {
      prerender: false,
      headers: {
        'Cache-Control': 'no-store',
      },
    }),
    ...localeRouteRules('/dashboard', { appLayout: 'dashboard' }),
    ...localeRouteRules('/dashboard/**', { appLayout: 'dashboard' }),
  },

  // Canonical origin is NUXT_SITE_URL, applied when the server process starts.
  // Do not default `site.url` here. A value in this file is fixed at image build.
  site: {
    ...siteConfig(),
    name: publicSiteName,
    description: publicSiteDescription,
    defaultLocale: defaultLocaleCode,
  },

  // Site-wide extras that nuxt-seo-utils does not infer from `site`.
  // description / og:site_name / og:type come from site config + module defaults.
  seo: {
    // nuxt-seo-utils otherwise infers a twitter:card (summary / summary_large_image)
    // from the page's og:image, and unhead 3 flags every twitter:* meta as deprecated.
    // Open Graph tags are inferred either way; only the Twitter duplicates go.
    automaticTwitterTags: false,
    meta: {
      themeColor: [
        { content: '#1f2937', media: '(prefers-color-scheme: dark)' },
        { content: '#ffffff', media: '(prefers-color-scheme: light)' },
      ],
    },
  },

  modules: [
    '@nuxtjs/i18n',
    'nuxt-site-config',
    '@nuxtjs/robots',
    'nuxt-seo-utils',
    '@nuxt/image',
    'nuxt-auth-utils',
    '@comark/vue',
    '@nuxtjs/color-mode',
    '@nuxt/fonts',
    './modules/route-table',
    // The hover gate (ADR 0049): every `:hover` rule in the built CSS is moved
    // inside the hover-capable query, so a stylesheet cannot forget to.
    './modules/hover-gate',
  ],

  fonts: {
    // Faces are explicit files, so no provider is set. v1 applies a provider to
    // every discovered family and fails the production build when that provider
    // does not ship it. Leave CSS variables unprocessed: the v1 default
    // (`font-prefixed-only`) would try to download `--gitpulse-*-font-family`,
    // whose stacks include system faces.
    processCSSVariables: false,
    defaults: {
      weights: [...bundledFontWeights],
      styles: ['normal'],
      subsets: ['latin'],
      preload: false,
    },
    families: bundledFontFaces,
  },

  colorMode: {
    preference: 'system',
    fallback: 'light',
    classPrefix: '',
    classSuffix: '',
    dataValue: 'theme',
    storage: 'localStorage',
    storageKey: 'gitpulse-color-mode',
    persistOnLoad: false,
    disableTransition: true,
  },

  robots: {
    disallow: [
      ...localeVariants('/dashboard'),
      ...localeVariants('/dashboard/**'),
      ...localeVariants('/open'),
      '/api/**',
      '/auth/**',
    ],
  },

  i18n: {
    locales: appLocales.map((locale) => ({
      code: locale.code,
      language: locale.language,
      name: locale.name,
      file: locale.file,
    })),
    defaultLocale: defaultLocaleCode,
    strategy: 'prefix_except_default',
    experimental: {
      preserveScrollOnLocaleSwitch: true,
    },
  },

  // Pages and locale prefixes are fixed at build time. This builds the server
  // matcher once and turns on early404. A root catch-all, `app/router.options`,
  // or `router.addRoute()` would make it wrong. Unmatched paths stay 404s.
  experimental: {
    prefetchPreloadTags: true,
    routeTypedFetch: true,
    staticRoutes: true,
  },
});
