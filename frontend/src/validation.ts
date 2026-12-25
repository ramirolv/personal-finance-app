import type { Directive } from 'vue';

function message(field: HTMLInputElement) {
  const state = field.validity;
  if (state.badInput) return 'Introduce un número válido.';
  if (state.valueMissing)
    return field.type === 'file' ? 'Selecciona un archivo CSV.' : 'Completa este campo.';
  if (state.tooShort) return 'Usa al menos ' + field.minLength + ' caracteres.';
  if (state.patternMismatch)
    return field.name === 'username'
      ? 'Usa de 3 a 64 letras, números o los símbolos . _ @ -'
      : 'Usa un color hexadecimal como #08795d.';
  if (state.rangeUnderflow) return 'El importe mínimo es ' + field.min + '.';
  if (state.stepMismatch) return 'Usa como máximo dos decimales.';
  return 'Revisa este valor.';
}

let sequence = 0;
function clear(field: HTMLInputElement) {
  const id = field.dataset.feedback;
  if (!id) return;
  document.getElementById(id)?.remove();
  field.removeAttribute('aria-invalid');
  field.removeAttribute('aria-describedby');
  delete field.dataset.feedback;
}
export const validate: Directive<HTMLFormElement> = {
  mounted(form) {
    form.noValidate = true;
    form.addEventListener('input', (e) => {
      if (e.target instanceof HTMLInputElement) clear(e.target);
    });
    form.addEventListener(
      'submit',
      (event) => {
        let first: HTMLInputElement | undefined;
        for (const field of form.querySelectorAll('input')) {
          clear(field);
          if (!field.willValidate || field.validity.valid) continue;
          first ??= field;
          const text = document.createElement('small');
          text.id = 'feedback-' + ++sequence;
          text.setAttribute('role', 'alert');
          text.textContent = message(field);
          field.dataset.feedback = text.id;
          field.setAttribute('aria-invalid', 'true');
          field.setAttribute('aria-describedby', text.id);
          field.after(text);
        }
        if (first) {
          event.preventDefault();
          event.stopImmediatePropagation();
          first.focus();
        }
      },
      true,
    );
  },
};
