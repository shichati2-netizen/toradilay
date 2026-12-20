import Image from "next/image";

const SIZE = { sm: 48, lg: 96, mobile: 76, welcome: 176 };

export function TorahLogo({ size, title = "כתבי דעת" }: {
  size: keyof typeof SIZE;
  title?: string;
}) {
  const dimension = SIZE[size];
  const screenLogo = size === "mobile" || size === "welcome";
  return (
    <div className="inline-flex shrink-0 select-none flex-col items-center">
      <Image
        src="/kitvei-daat-original.png"
        width={dimension}
        height={Math.round(dimension * 333 / 420)}
        alt={title}
        priority={screenLogo}
        className={size === "welcome" ? "pearl-logo" : screenLogo ? "object-contain" : "logo-float object-contain"}
      />
      <span className="whitespace-nowrap font-serif font-bold leading-tight text-[#825719]"
        style={{ fontSize: Math.max(10, Math.min(17, Math.round(dimension / 10))) }}>
        ישיבת דעת אהרן
      </span>
    </div>
  );
}
