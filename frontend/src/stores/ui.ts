import { defineStore } from 'pinia';
export const useUi = defineStore('ui', {
  state: () => ({
    notice: '',
    undo: null as (() => void) | null,
    profile: false,
    confirmDiscard: false,
  }),
});
