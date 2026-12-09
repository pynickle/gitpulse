<template>
  <div class="auth-gateway">
    <div class="auth-gateway__header">
      <p class="auth-gateway__eyebrow">{{ modeLabel }}</p>
      <h2 class="auth-gateway__title">{{ t('landing.authCardTitle') }}</h2>
      <p class="auth-gateway__subtitle">{{ t('landing.authCardSubtitle') }}</p>
    </div>

    <div class="auth-gateway__content">
      <Button v-if="providers.oauthEnabled" :href="oauthHref" size="large" block>
        <GitHubIcon class="auth-gateway__btn-icon" />
        {{ t('auth.connectWithGithub') }}
      </Button>

      <div v-if="showDivider" class="auth-gateway__divider" aria-hidden="true">
        <span>{{ t('auth.or') }}</span>
      </div>

      <form v-if="showPatSection" class="auth-gateway__pat" @submit.prevent="handlePatSubmit">
        <div class="gp-field">
          <label class="gp-label auth-gateway__label" for="github-pat-input">{{
            t('auth.tokenLabel')
          }}</label>
          <div class="gp-control gp-control--icon-left">
            <input
              id="github-pat-input"
              v-model="token"
              class="gp-input"
              type="password"
              autocomplete="off"
              spellcheck="false"
              :placeholder="t('auth.tokenPlaceholder')"
              :disabled="submitting"
            />
            <span class="gp-control__icon auth-gateway__input-icon">
              <KeyRoundIcon :size="18" />
            </span>
          </div>
          <p class="gp-help auth-gateway__help">
            {{ t('auth.tokenHelp') }}
            <a href="https://github.com/settings/tokens" target="_blank" rel="noreferrer">
              {{ t('auth.tokenHelpLink') }}
            </a>
          </p>

          <div class="auth-gateway__gh-auth-tip">
            <template v-for="(part, index) in tokenTipParts" :key="index">
              <code v-if="index % 2" class="auth-gateway__code">{{ part }}</code>
              <template v-else>{{ part }}</template>
            </template>
          </div>
        </div>

        <div v-if="tokenError" class="gp-notice gp-notice--danger auth-gateway__error" role="alert">
          {{ tokenError }}
        </div>

        <Button type="submit" size="large" block :disabled="submitting">
          <LoadingIcon v-if="submitting" class="auth-gateway__btn-icon" :size="18" />
          <KeyRoundIcon v-else class="auth-gateway__btn-icon" :size="18" />
          {{ submitting ? t('auth.connectingWithPat') : t('auth.continueWithPat') }}
        </Button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { KeyRoundIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import Button from '~/components/ui/Button.vue';
import GitHubIcon from '~/components/ui/GitHubIcon.vue';
import LoadingIcon from '~/components/ui/LoadingIcon.vue';

const { providers } = defineProps<{
  providers: AuthProviderState;
}>();

const { t } = useI18n();
const { fetch: fetchUserSession } = useUserSession();
const apiFetch = useGitPulseApiFetch();
const { continueToReturnTarget, oauthHref } = useAuthReturnNavigation();
const token = ref('');
const tokenError = ref('');
const submitting = ref(false);
const tokenTipParts = computed(() => t('auth.tokenTipGhAuth').split(/`([^`]+)`/g));

const getTokenLoginErrorMessage = (error: unknown) => {
  if (typeof error !== 'object' || error === null) {
    return '';
  }

  const data = 'data' in error ? error.data : undefined;
  const dataStatusMessage =
    typeof data === 'object' &&
    data !== null &&
    'statusMessage' in data &&
    typeof data.statusMessage === 'string'
      ? data.statusMessage
      : '';

  if (dataStatusMessage) {
    return dataStatusMessage;
  }

  return 'statusMessage' in error && typeof error.statusMessage === 'string'
    ? error.statusMessage
    : '';
};

watch(
  () => providers,
  (_) => {
    tokenError.value = '';
    token.value = '';
  },
  { deep: true }
);

const modeLabel = computed(() => {
  switch (providers.mode) {
    case 'hybrid':
      return t('landing.authStatusHybrid');
    case 'oauth-only':
      return t('landing.authStatusOAuthOnly');
    default:
      return t('landing.authStatusPatOnly');
  }
});

const showDivider = computed(() => providers.oauthEnabled && providers.patEnabled);
const showPatSection = computed(() => providers.patEnabled);

const handlePatSubmit = async () => {
  const normalizedToken = token.value.trim();

  if (!normalizedToken) {
    tokenError.value = t('auth.tokenRequired');
    return;
  }

  submitting.value = true;
  tokenError.value = '';

  try {
    await apiFetch('/auth/pat', {
      method: 'POST',
      body: {
        token: normalizedToken,
      },
    });

    await fetchUserSession();
    await continueToReturnTarget();
  } catch (error) {
    if (isRateLimitedError(error)) {
      tokenError.value = t('auth.rateLimited');
      return;
    }

    const statusMessage = getTokenLoginErrorMessage(error);

    tokenError.value =
      statusMessage === 'Invalid GitHub token'
        ? t('auth.tokenInvalid')
        : statusMessage || t('auth.tokenLoginFailed');
  } finally {
    submitting.value = false;
  }
};
</script>

<style scoped lang="scss">
.auth-gateway {
  height: 100%;
}

.auth-gateway__header {
  margin-bottom: 1rem;
}

.auth-gateway__eyebrow {
  margin-bottom: 0.5rem;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--gitpulse-accent);
}

.auth-gateway__title {
  margin-bottom: 0.5rem;
  color: var(--gitpulse-text-strong);
  font-size: 1.5rem;
  font-weight: 800;
  line-height: 1.125;
}

.auth-gateway__subtitle {
  margin-bottom: 0;
  color: var(--gitpulse-text-muted);
  font-size: 1rem;
  font-weight: 400;
  line-height: 1.25;
}

.auth-gateway__btn-icon {
  margin-inline-end: 0.75rem;
}

.auth-gateway__divider {
  position: relative;
  margin: 1.2rem 0;
  text-align: center;
}

.auth-gateway__divider::before {
  position: absolute;
  inset: 50% 0 auto;
  border-top: 1px solid var(--gitpulse-border);
  content: '';
}

.auth-gateway__divider span {
  position: relative;
  display: inline-block;
  padding: 0 0.85rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--gitpulse-text-muted);
  background: var(--gitpulse-surface);
}

.auth-gateway__label {
  font-size: 0.9rem;
  margin-bottom: 0.55rem;
}

.auth-gateway__input-icon {
  color: var(--gitpulse-text-muted);
}

.auth-gateway__help {
  margin-top: 0.55rem;
  line-height: 1.55;
}

.auth-gateway__help a {
  font-weight: 600;
}

.auth-gateway__pat {
  display: grid;
  gap: 0.9rem;
}

.auth-gateway__error {
  margin: 0;
}

.auth-gateway__gh-auth-tip {
  margin-top: 0.25rem;
  padding: 0.5rem 0.65rem;
  font-size: 0.8rem;
  line-height: 1.45;
  color: var(--gitpulse-text-muted);
  background: var(--gitpulse-accent-soft);
  border: 1px solid color-mix(in srgb, var(--gitpulse-accent) 18%, transparent);
  border-radius: var(--gitpulse-radius-md);
}

.auth-gateway__gh-auth-tip :deep(.auth-gateway__code) {
  padding: 0.15em 0.4em;
  font-size: 0.92em;
  font-weight: 600;
  font-family: var(--gitpulse-code-font-family);
  background: var(--gitpulse-code-bg);
  border: 1px solid color-mix(in srgb, var(--gitpulse-accent) 15%, transparent);
  border-radius: 4px;
  color: var(--gitpulse-text-strong);
}
</style>
