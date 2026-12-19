import Image from "next/image";

const SIZE = { sm: 48, lg: 96 };

export function TorahLogo({ size, title = "כתבי דעת" }: {
  size: keyof typeof SIZE;
  title?: string;
}) {
  const dimension = SIZE[size];
  return (
    <Image
      src="/kitvei-daat-yeshiva.png"
      width={dimension}
      height={dimension}
      alt={title}
      className="logo-float shrink-0 select-none object-contain"
    />
  );
}
