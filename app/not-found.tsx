import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-6 py-12">
      <h1 className="text-[28px] font-bold">No receipt found</h1>
      <div className="paper" role="img" aria-label="A torn receipt: item not found, 0 tokens per second, total 0 dollars.">
        <div aria-hidden="true">
          <p className="paper-head">RECEIPTBENCH</p>
          <hr className="paper-rule" />
          <dl className="space-y-1">
            <div className="leader"><dt>ITEM NOT FOUND</dt><dd>0 tok/s</dd></div>
            <div className="leader"><dt>TOTAL</dt><dd>$0.00</dd></div>
          </dl>
          <hr className="paper-rule" />
          <p className="text-center text-xs">THAT PAGE OR RUN DOES NOT EXIST</p>
        </div>
      </div>
      <p className="text-center text-muted">Runs can disappear if their bundle is withdrawn.</p>
      <p className="text-center"><Link href="/" className="btn-primary">Back to the leaderboard</Link></p>
    </div>
  );
}
