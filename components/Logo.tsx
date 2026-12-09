import Image from "next/image";

export function Logo() {
  return (
    <span className="inline-flex items-center">
      <Image src="/logo-horizontal-dark.svg" alt="ReceiptBench" width={151} height={28} priority unoptimized className="logo-on-dark h-6 w-auto md:h-7" />
      <Image src="/logo-horizontal-light.svg" alt="" aria-hidden="true" width={151} height={28} priority unoptimized className="logo-on-light h-6 w-auto md:h-7" />
    </span>
  );
}
