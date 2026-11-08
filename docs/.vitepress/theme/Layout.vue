<script setup>
import DefaultTheme from 'vitepress/theme'
import { useData } from 'vitepress'
import Landing from './Landing.vue'
const { frontmatter } = useData()
</script>
<template>
  <Landing v-if="frontmatter.layout === 'landing'" />
  <DefaultTheme.Layout v-else>
    <template #nav-bar-content-after><a class="docs-app-link" href="/">Открыть мессенджер ↗</a></template>
  </DefaultTheme.Layout>
</template>
