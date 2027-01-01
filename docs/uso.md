# Guía de uso

[← Volver al README](../README.md)

## Explorar el resumen

Elige mes y moneda. Pulsa el total de ingresos o gastos para ver el desglose.
Cada gráfico muestra el total y la proporción de cada categoría. Toca un segmento
o elige su fila para abrir los movimientos del mismo tipo, período y moneda.
Las transferencias entre cuentas no se incluyen. «Sin categoría» agrupa los movimientos
que no tienen una categoría asignada.

En «Últimos 6 meses», «Comparar» muestra ingresos y gastos. «Neto» muestra la diferencia.
Abre «Ver tabla» para consultar los importes exactos o elegir otro mes.

## Cuentas y saldos

- Montos en centavos enteros; máximo 2 decimales.
- Los movimientos guardan el efecto sobre la cuenta: ingresos positivos, gastos y origen de
  transferencias negativos; el monto de destino de una transferencia es positivo.
  En la API y el CSV se aceptan importes positivos o negativos para gastos y transferencias
  y se normalizan a ese esquema. El formulario pide el monto sin signo.
- El saldo suma el importe inicial, movimientos y ajustes hasta la fecha de corte.
  El resumen muestra solo saldos de cuentas activas al último día del mes o a hoy, lo que ocurra antes.
  APP_TIMEZONE define el día contable (por defecto America/Guatemala).
  Los movimientos de cuentas archivadas siguen en los informes de actividad.
- En Cuentas → ⋯ → Editar cuenta o corregir saldo, cambiar el saldo actual registra la diferencia con fecha y motivo.
  Puedes consultarlo en Ver historial de ajustes. No se considera ingreso ni gasto.
- En Cuentas, toca una cuenta para ver su estado de cuenta. Muestra por línea el monto y el saldo antes y después. El saldo
  se calcula al consultar, no se guarda: al agregar o editar un movimiento pasado, los siguientes
  se actualizan solos. Una transferencia aparece en las dos cuentas con el signo de cada una.
  Incluye movimientos con fecha futura, marcados como tales; el saldo de la cuenta los excluye.
- Entre monedas distintas, la transferencia pide el monto recibido. No hay conversión automática.
- El dashboard muestra cada moneda por separado. Las transferencias no cuentan como ingreso ni gasto.
- La moneda de una cuenta no cambia. Una cuenta con movimientos se archiva, no se borra.
- En tarjetas de crédito, el saldo negativo es deuda; el pago es una transferencia hacia la tarjeta.
  La interfaz lo muestra como «Debes».

## Importar y exportar (CSV y Excel)

Columnas: `fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion`

```csv
fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion
2026-12-01,ingreso,Banco,,8500.00,,Salario,Diciembre
2026-12-02,gasto,Efectivo,,-45.50,,Comida,Almuerzo
2026-12-03,transferencia,Banco,Efectivo,-500.00,,,Retiro
```

- Delimitador `,`, `;` o tabulador, en UTF-8 o Windows-1252 (el CSV normal de Excel).
- Fechas `AAAA-MM-DD` o `día/mes/año`. Una fecha mes/día como `12/25/2026` se rechaza.
- Montos con separador de miles, símbolo o coma decimal: `1,234.50`, `Q45.50`, `45,50`.
  En CSV se rechaza `1.234` porque puede indicar miles o decimales.
- En XLSX, Monto y Monto destino se importan en valor absoluto y se redondean a centavos
  antes de aplicar el signo según el tipo. Por ejemplo, `-12.345` queda en `12.35` para un
  ingreso y `-12.35` para un gasto. Si resulta cero, se rechaza. No se convierten monedas.
  Usa celdas numéricas para evitar confundir separadores de miles y decimales.
- También se importa `.xlsx`: la hoja «Movimientos» o, si no existe, la primera, con las mismas
  columnas. No se aceptan `.xls` ni libros con contraseña.
- La plantilla de Archivos es un `.xlsx` con listas de tus cuentas y categorías activas. Las hojas
  «Ejemplos» y «Listas» no se importan. Las listas cubren 2,000 filas; más abajo se escribe a mano.
- Las cuentas deben existir; también se aceptan las archivadas. Cuentas y categorías se reconocen
  sin distinguir mayúsculas ni acentos. Una categoría desconocida se crea.
- Antes de guardar, la vista previa muestra los movimientos, los errores por fila, las categorías
  nuevas y los posibles repetidos. Si hay errores se rechaza el archivo completo.
- Es posible repetido lo que coincide en fecha, tipo, cuentas, montos, categoría y descripción con
  el historial o con otra fila. Se omite salvo que lo marques (`include` con los números de fila en la API).
- Una importación se puede deshacer desde Archivos (las 10 más recientes). Borra los movimientos que
  queden de ese archivo, aunque los hayas editado, y las categorías que creó si nadie las usa ni las
  personalizó. Los ajustes de saldo se conservan. No aplica a lo importado antes de esta versión.
- La descarga se puede filtrar por cuenta y fechas. Con una cuenta incluye las transferencias que
  salen y las que entran, siempre con el monto de la cuenta de origen en `monto`.
- Al exportar, los textos que empiezan con `= + - @` llevan un `'` para que Excel no los ejecute.
- El CSV contiene movimientos, no cuentas ni saldos iniciales: no sustituye al respaldo.

## Uso sin conexión

En la PWA instalada y con conexión HTTPS, abre **Mi perfil → Uso sin conexión**.
Activa la copia en un dispositivo privado con una clave local de al menos 12 caracteres.
Cada usuario tiene una copia cifrada en IndexedDB. Se desbloquea al abrir la aplicación.
La primera descarga incluye todo tu historial. Después se descargan los cambios
desde la última sincronización. Si la copia quedó demasiado atrasada, la aplicación
vuelve a solicitar el historial completo automáticamente.
La clave local no se envía al servidor. Cerrar sesión bloquea la copia sin eliminarla.
Puedes eliminarla desde el perfil después de sincronizar.

Con la copia activa, el último borrador de cuenta o movimiento se cifra en el dispositivo.
Al desbloquear la copia, la app vuelve a abrir el editor si había cambios sin guardar.
Guardar o cerrar el editor con la X elimina ese borrador. Los borradores no se sincronizan
entre dispositivos. Sin copia local, el borrador solo se mantiene en memoria.

Puedes consultar el resumen y la actividad, gestionar cuentas y categorías y registrar
movimientos y ajustes. Los archivos CSV y la administración de usuarios necesitan conexión.
La app intenta sincronizar al recuperar la red, al volver al primer plano y al desbloquear
la copia. Si se cerró la app, vuelve a abrirla. Si la sesión venció, vuelve a iniciar sesión.
Un conflicto detiene la cola para que puedas revisar el cambio antes de descartarlo.

No borres el almacenamiento del sitio mientras haya cambios pendientes. La solicitud de
almacenamiento persistente depende del navegador. Perder la clave o los datos locales
impide recuperar los cambios que aún no llegaron al servidor.

## Cambiar la contraseña

Abre **Mi perfil → Cambiar contraseña**. Introduce tu contraseña actual y la nueva.
Este cambio cierra todas tus sesiones.
