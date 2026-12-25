import { ref, watch } from 'vue';
export function useInfiniteScroll(load: () => Promise<void>) {
  const sentinel = ref<HTMLButtonElement>();
  watch(
    sentinel,
    (button, _, cleanup) => {
      if (!button || !('IntersectionObserver' in window)) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) void load();
        },
        { rootMargin: '240px' },
      );
      observer.observe(button);
      cleanup(() => observer.disconnect());
    },
    { flush: 'post' },
  );
  return sentinel;
}
