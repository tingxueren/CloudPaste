<template>
  <section class="share-settings surface">
    <h3><IconAdjustments />{{ $t('workspace.settings') }}</h3>
    <div class="privacy" :data-update-blocked="Boolean(password || isPublic || expiry !== '0') || undefined">
      <div class="choice" role="group" :aria-label="$t('markdown.form.visibility')">
        <button type="button" :disabled="disabled" :aria-pressed="!isPublic" @click="isPublic = false">
          <IconLockClosed />{{ $t('markdown.form.privateAccess') }}
        </button>
        <button type="button" :disabled="disabled" :aria-pressed="isPublic" @click="isPublic = true">
          <IconGlobeAlt />{{ $t('markdown.form.publicAccess') }}
        </button>
      </div>
      <p :class="{ 'public-hint': isPublic }">{{ $t(isPublic ? 'workspace.publicHint' : 'workspace.privateHint') }}</p>
    </div>
    <slot name="storage" />
    <label class="option-field">
      <span><IconClock />{{ $t('markdown.form.expiryTime') }}</span>
      <select v-model="expiry" :disabled="disabled" class="form-input">
        <option value="0">{{ $t('markdown.form.expiryNever') }}</option>
        <option v-for="hours in [1,24,168,720]" :key="hours" :value="String(hours)">
          {{ hours === 1 ? 1 : hours / 24 }} {{ $t(hours === 1 ? 'markdown.form.expiryHour' : 'markdown.form.expiryDay') }}
        </option>
      </select>
    </label>
    <div class="option-field password-field">
      <span><IconKey />{{ $t('markdown.form.password') }}</span>
      <input :type="showPassword ? 'text' : 'password'" v-model="password" :aria-label="$t('markdown.form.password')" :disabled="disabled" autocomplete="new-password" class="form-input" :placeholder="$t('workspace.password')" />
      <button v-if="password" type="button" :aria-label="$t(showPassword ? 'workspace.hidePassword' : 'workspace.showPassword')" @click="showPassword = !showPassword">
        <IconEyeOff v-if="showPassword" />
        <IconEye v-else />
      </button>
    </div>
    <details class="share-options" ref="options">
      <summary @click="invalid && options?.open && $event.preventDefault()"><IconPlus />{{ $t('workspace.more') }}<IconChevronDown /></summary>
      <div class="option-list">
        <slot />
      </div>
    </details>
    <div class="submit-section">
      <slot name="submit" />
    </div>
  </section>
</template>

<script setup>
import { ref, watch } from "vue";
import { IconAdjustments, IconEye, IconEyeOff, IconGlobeAlt, IconLockClosed, IconKey, IconClock, IconPlus, IconChevronDown } from "@/components/icons";

const props = defineProps({ disabled: Boolean, invalid: Boolean });
const isPublic = defineModel("isPublic", { type: Boolean, required: true });
const expiry = defineModel("expiry", { type: String, required: true });
const password = defineModel("password", { type: String, required: true });
const showPassword = ref(false);
watch(password, (value) => {
  if (!value) showPassword.value = false;
});
const options = ref(null);
watch(() => props.invalid, (invalid) => {
  if (invalid && options.value) options.value.open = true;
});
</script>
