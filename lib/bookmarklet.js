import { minify } from 'terser';

export async function compileBookmarklet(source) {
  const { code } = await minify(source, { compress: false, mangle: false });
  return code;
}

export function bookmarkletHref(code, origin, version) {
  return 'javascript:' + encodeURIComponent(code.replaceAll('__ORIGIN__', origin).replaceAll('__VERSION__', version));
}
