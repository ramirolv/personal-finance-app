import { createRouter, createWebHistory } from 'vue-router';
import { legacyRoute } from '../../../../src/shared/routes';

const legacy = legacyRoute(location.pathname, location.hash);
if (legacy) history.replaceState(history.state, '', legacy);

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', component: () => import('../../modules/dashboard/Dashboard.vue') },
    { path: '/movimientos', component: () => import('../../modules/transactions/Transactions.vue') },
    {
      path: '/cuentas',
      children: [
        { path: '', component: () => import('../../modules/accounts/Accounts.vue') },
        { path: ':id', component: () => import('../../modules/accounts/Statement.vue') },
      ],
    },
    { path: '/archivos', component: () => import('../../modules/files/Files.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
