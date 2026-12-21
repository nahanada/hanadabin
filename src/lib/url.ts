// GitHub Pages はパスごとの切り替えに対応しないため、画面の切り替えはハッシュ（#/…）で行う。
export const appBase = (): string => `${location.origin}${import.meta.env.BASE_URL}`;

export function listenerUrl(token: string): string {
  return `${appBase()}#/r/${token}`;
}

export function currentRoute(): string {
  return location.hash.replace(/^#/, '') || '/';
}
