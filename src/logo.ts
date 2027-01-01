/** Solo imágenes remotas por HTTPS. El servidor nunca descarga la URL. */
export function validLogo(value: string): boolean {
  if (!value) return true;
  if (value.length > 2048 || !/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const { hostname, username, password } = new URL(value);
    return !username && !password && hostname.includes('.') &&
      !/(?:^|\.)(?:localhost|local|internal|\d+)\.?$/i.test(hostname);
  } catch {
    return false;
  }
}
