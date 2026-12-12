const PHRASE = "EARNEST PAYS ONLY FOR LIQUIDITY THAT SHOWS UP ";

export function Microprint({ vertical = false, className }: { vertical?: boolean; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`micro ${className ?? ""}`}
      style={vertical ? { writingMode: "vertical-rl", height: "100%" } : undefined}
    >
      {PHRASE.repeat(60)}
    </div>
  );
}
