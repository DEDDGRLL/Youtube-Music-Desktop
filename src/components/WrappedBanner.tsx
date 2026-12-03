/** The Home page entry to Wrapped. Always available: it covers 1 January up to today. */
export default function WrappedBanner({ onOpen }: { onOpen: () => void }) {
  const now = new Date();
  const today = now.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  return (
    <button className="wr-banner" onClick={onOpen}>
      <span className="wr-banner-shape s1" aria-hidden="true" />
      <span className="wr-banner-shape s2" aria-hidden="true" />
      <span className="wr-banner-text">
        <strong>Your {now.getFullYear()} Wrapped</strong>
        <span>Your year in music so far, from 1 January to {today}.</span>
      </span>
      <span className="wr-banner-cta">See it</span>
    </button>
  );
}
