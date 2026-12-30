export default function BackButton({ label, onClick }) {
  return (
    <button
      onClick={onClick}
      className="text-[15px] text-link mb-6 inline-flex items-center gap-1 transition hover:opacity-75 active:opacity-60"
    >
      <svg width="8" height="13" viewBox="0 0 8 13" fill="none" aria-hidden>
        <path d="M6.5 1.5L1.5 6.5L6.5 11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </button>
  );
}
