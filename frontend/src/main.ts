import { validate } from './shared/validation';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { router } from './core/router/router';
import App from './App.vue';
import './style.css';
createApp(App).directive('validate', validate).use(createPinia()).use(router).mount('#app');
