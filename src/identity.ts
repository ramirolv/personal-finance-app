import { AsyncLocalStorage } from 'node:async_hooks';
import { UnauthorizedException } from '@nestjs/common';
export interface Identity {
  id: string;
  username: string;
  role: 'admin' | 'user';
}
export const context = new AsyncLocalStorage<Identity>();
export function current() {
  const user = context.getStore();
  if (!user) throw new UnauthorizedException();
  return user;
}
export const owner = () => current().id;
