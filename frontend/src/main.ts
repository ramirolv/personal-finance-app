import { validate } from './validation';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import './style.css';
const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', component: () => import('./views/Dashboard.vue') },
    { path: '/movimientos', component: () => import('./views/Transactions.vue') },
    {
      path: '/cuentas',
      children: [
        { path: '', component: () => import('./views/Accounts.vue') },
        { path: ':id', component: () => import('./views/Statement.vue') },
      ],
    },
    { path: '/archivos', component: () => import('./views/Files.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
createApp(App).directive('validate', validate).use(createPinia()).use(router).mount('#app');
