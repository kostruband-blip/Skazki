'use client';
export function Mascot({ src, alt = '', small = false }: { src: string; alt?: string; small?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={small ? 'ak-img sm' : 'ak-img'} src={src} alt={alt} width={small ? 260 : 420} height={small ? 200 : 300} />
  );
}
