import Link from "next/link";

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Agentic Calendar home">
      <img width="36" height="36" src="/icon.svg" alt="" />
      <span>
        Agentic<span> Calendar</span>
      </span>
    </Link>
  );
}

export function Star() {
  return (
    <span aria-hidden="true" className="star">
      <svg width="68%" height="68%" viewBox="0 0 32 32" fill="currentColor">
        <path d="M15 3C16.9 13.2 18.7 15.4 28 17c-9.3 1.7-11.3 4-13 14C13.2 21 11 18.6 2 17 11 15.5 13 13 15 3ZM25 0c.9 4.3 1.3 4.9 6 6-4.7 1-5.2 1.9-6 6-1-4-1.4-5-6-6 4.6-1 5-1.8 6-6Z" />
      </svg>
    </span>
  );
}
