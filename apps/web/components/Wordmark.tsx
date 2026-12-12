export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: size * 0.45 }}>
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="15" fill="none" stroke="currentColor" strokeWidth="1.2" />
        {Array.from({ length: 12 }, (_, i) => (
          <ellipse key={i} cx="16" cy="16" rx="11.5" ry="4.2" fill="none" stroke="currentColor" strokeWidth="0.55"
            transform={`rotate(${i * 15} 16 16)`} opacity="0.9" />
        ))}
        <circle cx="16" cy="16" r="3.2" fill="var(--paper)" stroke="currentColor" strokeWidth="0.9" />
      </svg>
      <span style={{ fontStretch: "125%", fontWeight: 560, fontSize: size * 0.95, letterSpacing: "-0.02em" }}>Earnest</span>
    </span>
  );
}
