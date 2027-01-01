import { defineStore } from 'pinia';
export const useUi = defineStore('ui', {
  state: () => ({
    notice: '',
    summaryMonth: '',
    summaryCurrency: '',
    undo: null as (() => void) | null,
    profile: false,
    confirmDiscard: false,
  }),
});
