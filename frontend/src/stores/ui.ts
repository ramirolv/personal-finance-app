import { defineStore } from 'pinia';
export const useUi = defineStore('ui', {
  state: () => ({ notice: '', profile: false, confirmDiscard: false }),
});
