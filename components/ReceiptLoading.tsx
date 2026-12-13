/** Shown only when loading really takes longer than 300ms (the delay is in CSS). */
export default function Loading() {
  return (
    <div className="printing py-12" role="status" aria-live="polite">
      <div className="paper">
        <p className="paper-head paper-caret">PRINTING</p>
        <hr className="paper-rule" />
        <div aria-hidden="true" className="space-y-3">
          <div className="ghost-bar w-3/4" />
          <div className="ghost-bar w-1/2" />
          <div className="ghost-bar w-2/3" />
          <div className="ghost-bar w-1/3" />
        </div>
        <span className="sr-only">Loading</span>
      </div>
    </div>
  );
}
