import Image from "next/image";

export function Logo() {
  return (
    <span className="inline-flex items-center gap-1.5 min-[421px]:gap-2.5">
      <Image src="/mark-dark.svg" alt="" aria-hidden="true" width={64} height={64} priority unoptimized className="logo-on-dark logo-mark" />
      <Image src="/mark-light.svg" alt="" aria-hidden="true" width={64} height={64} priority unoptimized className="logo-on-light logo-mark" />
      <span className="logo-word whitespace-nowrap">ReceiptBench</span>
    </span>
  );
}
