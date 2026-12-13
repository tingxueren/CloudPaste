<template>
  <nav class="manage-shortcuts flex lg:hidden" :aria-label="$t('nav.admin')">
    <button type="button" @click="$emit('toggle-mobile-sidebar')" :aria-label="$t('nav.admin')">
      <IconHamburger size="lg" />
    </button>
    <router-link v-if="permissions.isAdmin" to="/admin/dashboard">{{ $t("pageTitle.adminModules.dashboard") }}</router-link>
    <router-link v-if="permissions.text" to="/admin/text-management">{{ $t("workspace.myText") }}</router-link>
    <router-link v-if="permissions.file" to="/admin/file-management">{{ $t("workspace.myFiles") }}</router-link>
  </nav>
</template>

<script setup>
import { IconHamburger } from "@/components/icons";
defineProps({ permissions: { type: Object, required: true } });
defineEmits(["toggle-mobile-sidebar"]);
</script>
