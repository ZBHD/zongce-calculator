<script setup>
import { onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const onAuthExpired = () => {
  if (router.currentRoute.value.path !== '/login') router.push('/login')
}
onMounted(() => window.addEventListener('auth:expired', onAuthExpired))
onBeforeUnmount(() => window.removeEventListener('auth:expired', onAuthExpired))
</script>

<template>
  <router-view v-slot="{ Component }">
    <Transition name="route" mode="out-in">
      <component :is="Component" />
    </Transition>
  </router-view>
</template>

<style>
.route-enter-active {
  transition: opacity 0.35s cubic-bezier(0.22, 1, 0.36, 1), transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}
.route-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.route-enter-from {
  opacity: 0;
  transform: translateY(14px);
}
.route-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

@media (prefers-reduced-motion: reduce) {
  .route-enter-active,
  .route-leave-active { transition: opacity 160ms ease !important; }
  .route-enter-from,
  .route-leave-to { transform: none !important; }
}
</style>
