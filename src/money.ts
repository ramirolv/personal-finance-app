import { dayInZone } from './shared/money.js';
export * from './shared/money.js';

export const currencies = Intl.supportedValuesOf('currency');
export const businessZone = process.env.APP_TIMEZONE || 'America/Guatemala';
export const businessDate = () => dayInZone(businessZone);
