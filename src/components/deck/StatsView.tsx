import type { CardIndex } from "../../lib/catalog";
import type { DeckEntry } from "../../lib/deckList";
import { computeDeckStats, type DomainShare } from "../../lib/deckStats";
import { domainColor, DomainIcon } from "./cardBits";

const TYPE_COLORS = { Unit: "#b9f15a", Spell: "#7fb2ff", Gear: "#e8ad5b" } as const;

export function StatsView({ entries, index }: { entries: DeckEntry[]; index: CardIndex }) {
  const stats = computeDeckStats(entries, index);
  const fmt = (value: number | null) => value == null ? "—" : value.toFixed(2);
  return <div className="stats-view">
    <div className="stat-grid">
      <div className="stat-card"><span>MAIN DECK</span><strong>{stats.mainCount}</strong><small>+ {stats.championCount} champion</small></div>
      <div className="stat-card"><span>AVG. ENERGY</span><strong>{fmt(stats.averageEnergy)}</strong><small>main + champion</small></div>
      <div className="stat-card"><span>AVG. MIGHT</span><strong>{fmt(stats.averageMight)}</strong><small>units only</small></div>
      <div className="stat-card"><span>POWER-COST CARDS</span><strong>{stats.powerCardCount}</strong><small>cards needing runes</small></div>
    </div>

    <section className="panel chart-panel">
      <h3>Energy curve</h3>
      <div className="chart-legend">
        {(["Unit", "Spell", "Gear"] as const).map((type) => <span key={type}><i style={{ background: TYPE_COLORS[type] }} />{type} {stats.typeTotals[type]}</span>)}
        <span><i className="champion-swatch" />Champion {stats.typeTotals.champion}</span>
      </div>
      <CurveChart curve={stats.curve} />
    </section>

    <section className="panel chart-panel">
      <h3>Power &amp; Runes</h3>
      <ShareBar label="Power" shares={stats.powerShares} />
      <ShareBar label="Runes" shares={stats.runeShares} />
      <div className="table-panel"><table className="compact-table"><thead><tr><th>DOMAIN</th><th>CARDS</th><th>POWER</th><th>RUNES</th></tr></thead><tbody>
        {stats.domainRows.map((row) => <tr key={row.key}><td><span className="domain-name">{row.key.split(" / ").map((d) => <DomainIcon key={d} domain={d} />)}{row.key}</span></td><td>{row.cards}</td><td>{row.power}</td><td>{row.multi ? "—" : row.runes}</td></tr>)}
      </tbody></table></div>
      <h4>Power cost distribution</h4>
      <MiniBars items={stats.powerDistribution.map((item) => ({ label: `${item.cost}`, value: item.count }))} color="#6fa8ff" empty="No card has a power cost." />
    </section>

    <div className="chart-columns">
      <section className="panel chart-panel">
        <h3>Unit might</h3>
        <MiniBars items={stats.might.map((item) => ({ label: `${item.value}`, value: item.count }))} color="#b9f15a" empty="No units with might." />
      </section>
      <section className="panel chart-panel">
        <h3>Keywords</h3>
        {stats.keywords.length === 0 ? <p className="muted small-copy">No keywords found.</p> : <div className="keyword-bars">
          {stats.keywords.map((item) => <div key={item.keyword}><span>{item.keyword}</span><div className="keyword-track"><i style={{ width: `${(item.count / stats.keywords[0].count) * 100}%` }} /></div><strong>{item.count}</strong></div>)}
        </div>}
      </section>
    </div>
  </div>;
}

function CurveChart({ curve }: { curve: ReturnType<typeof computeDeckStats>["curve"] }) {
  const max = Math.max(1, ...curve.map((bucket) => bucket.total));
  const width = 900, height = 260, pad = 26, slot = (width - pad) / curve.length, barWidth = Math.min(38, slot * 0.66);
  const scale = (value: number) => (value / max) * (height - 2 * pad);
  return <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Energy curve by card type">
    {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={pad} x2={width} y1={height - pad - f * (height - 2 * pad)} y2={height - pad - f * (height - 2 * pad)} className="grid-line" />)}
    {curve.map((bucket, i) => {
      const x = pad + i * slot + (slot - barWidth) / 2;
      let y = height - pad;
      const segments = (["Unit", "Spell", "Gear"] as const).map((type) => {
        const h = scale(bucket[type]);
        y -= h;
        return h > 0 ? <rect key={type} x={x} y={y} width={barWidth} height={h} fill={TYPE_COLORS[type]} rx={2}><title>{`${bucket[type]} ${type} at ${bucket.label}`}</title></rect> : null;
      });
      const ch = scale(bucket.champion);
      y -= ch;
      return <g key={bucket.cost}>
        {segments}
        {ch > 0 && <rect x={x + 1} y={y + 1} width={barWidth - 2} height={ch - 2} fill={TYPE_COLORS.Unit} fillOpacity={0.35} stroke="#fff" strokeDasharray="4 3" strokeWidth={1.5} rx={2}><title>{`${bucket.champion} Champion at ${bucket.label}`}</title></rect>}
        {bucket.total > 0 && <text x={x + barWidth / 2} y={y - 5} className="bar-value">{bucket.total}</text>}
        <text x={x + barWidth / 2} y={height - 8} className="axis-label">{bucket.label}</text>
      </g>;
    })}
  </svg>;
}

function ShareBar({ label, shares }: { label: string; shares: DomainShare[] }) {
  return <div className="share-row"><span className="share-label">{label}</span>
    <div className="share-bar">{shares.length === 0 ? <span className="share-empty">none</span> : shares.map((share) => {
      const domains = share.key.split(" / ");
      const background = domains.length > 1 ? `repeating-linear-gradient(135deg, ${domains.map((d, i) => `${domainColor(d)} ${i * 8}px ${(i + 1) * 8}px`).join(", ")})` : domainColor(share.key);
      return <div key={share.key} style={{ width: `${share.percent}%`, background }} title={`${share.key}: ${share.percent}%`}><span>{share.percent >= 12 ? `${Math.round(share.percent)}% ${share.key}` : ""}</span></div>;
    })}</div>
  </div>;
}

function MiniBars({ items, color, empty }: { items: { label: string; value: number }[]; color: string; empty: string }) {
  if (!items.length) return <p className="muted small-copy">{empty}</p>;
  const max = Math.max(...items.map((item) => item.value));
  return <div className="mini-bars">{items.map((item) => <div key={item.label} className="mini-bar"><span className="mini-value">{item.value}</span><i style={{ height: `${(item.value / max) * 100}%`, background: color }} /><span className="mini-label">{item.label}</span></div>)}</div>;
}
