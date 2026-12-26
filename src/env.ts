import { fileURLToPath } from 'node:url';

/**
 * Carga el .env de la raíz del proyecto, sin importar desde qué carpeta se inicie la app.
 * Debe importarse antes que cualquier módulo que lea process.env. Las variables que ya
 * existen en el entorno (Docker, terminal) tienen prioridad. En Docker no hay .env.
 */
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}
