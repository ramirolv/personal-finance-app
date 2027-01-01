import { defineStore } from 'pinia';
import { api } from '../../core/http/api';
import type { Category } from '../../shared/types';
export const useCategories = defineStore('categories', {
  state: () => ({ categories: [] as Category[] }),
  actions: {
    async load() {
      this.categories = await api<Category[]>('/api/categories');
    },
    async save({ id, ...data }: Category) {
      const saved = await api<Category>(
        '/api/categories' + (id ? '/' + id : ''),
        id ? 'PUT' : 'POST',
        data,
      );
      this.categories = [...this.categories.filter((c) => c.id !== saved.id), saved].sort((a, b) =>
        a.name.localeCompare(b.name, 'es'),
      );
      return saved;
    },
  },
});
