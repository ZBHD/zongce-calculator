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
</style>
