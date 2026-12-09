import Image from "next/image";

export function Logo() {
  return <Image src="/logo-horizontal-dark.svg" alt="ReceiptBench" width={151} height={28} priority unoptimized />;
}
