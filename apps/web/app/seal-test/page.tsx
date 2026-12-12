import { Seal } from "@/components/Seal";
const hours = Array.from({ length: 24 }, (_, h) => ({
  status: (h === 3 || h === 4 ? "excused" : h >= 14 && h <= 16 ? "missed" : "met") as "met" | "missed" | "excused",
  ratio: h >= 14 && h <= 16 ? 0.45 : 0.85 + 0.35 * Math.sin(h / 2),
}));
export default function Page() {
  return (
    <main style={{ background: "#ECEFE8", padding: 40, display: "flex", gap: 40, flexWrap: "wrap" }}>
      <Seal hours={hours} hash="9f2c0b7e4d1a8c33e52f6a0b91d47c2e8a5f3b6d0c9e1f2a4b7c8d9e0f1a41e" size={720} reveal={false} label="test" />
      <Seal hours={hours} hash="1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809" size={300} reveal={false} label="test" />
    </main>
  );
}
