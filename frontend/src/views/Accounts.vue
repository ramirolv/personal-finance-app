<script setup lang="ts">
import { Plus, Wallet } from '@lucide/vue';
import { api } from '../services/api';
import { useFinance } from '../stores/finance';
import { money, kinds, type Account } from '../types';
const store = useFinance();
async function update(a: Account, remove = false) {
  if (remove && !confirm('¿Borrar la cuenta ' + a.name + '?')) return;
  await api(
    '/api/accounts/' + a.id,
    remove ? 'DELETE' : 'PATCH',
    remove ? undefined : { archived: !a.archived },
  );
  await store.changed(remove ? 'Cuenta eliminada' : 'Cuenta actualizada');
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Cuentas</h1>
      <button class="add ml-auto" @click="store.editor = { kind: 'account' }">
        <Plus />Cuenta
      </button>
    </div>
    <article class="panel">
      <p v-if="!store.accounts.length">Aún no tienes cuentas.</p>
      <div class="record" v-for="a in store.accounts" :key="a.id">
        <Wallet />
        <div>
          <b>{{ a.name }}</b
          ><small
            >{{ kinds[a.type] }} · {{ a.currency }} {{ a.archived ? '· Archivada' : '' }}</small
          >
        </div>
        <strong>{{ money(a.balance, a.currency) }}</strong>
        <div class="actions">
          <button @click="store.editor = { kind: 'account', item: a }">Editar</button
          ><button @click="update(a)">{{ a.archived ? 'Reactivar' : 'Archivar' }}</button
          ><button @click="update(a, true)">Borrar</button>
        </div>
      </div>
    </article>
  </section>
</template>
