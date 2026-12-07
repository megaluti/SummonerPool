import type { CatalogCard } from "../../lib/catalog";

export const DOMAIN_COLORS: Record<string, string> = {
  Fury: "#e5645a", Calm: "#6fcf8e", Mind: "#6fa8ff", Body: "#f0a04b", Chaos: "#b47cf0", Order: "#f2d25c", Colorless: "#9a9da3",
};
export const domainColor = (domain: string) => DOMAIN_COLORS[domain] ?? "#9a9da3";

export function DomainIcon({ domain, size = 14 }: { domain: string; size?: number }) {
  return <span className="domain-icon" title={domain} style={{ width: size, height: size, background: domainColor(domain), fontSize: size * 0.6 }}>{domain.slice(0, 1)}</span>;
}

export function PowerCost({ card }: { card: CatalogCard }) {
  if (!card.power) return <span className="cost-cell muted">—</span>;
  return <span className="cost-cell" title={`Power ${card.power} (${card.domains.join(" / ") || "colorless"})`}>
    {card.power}{(card.domains.length ? card.domains : ["Colorless"]).map((domain) => <DomainIcon key={domain} domain={domain} size={12} />)}
  </span>;
}

export function CardThumb({ card, onClick }: { card: CatalogCard; onClick?: () => void }) {
  return card.imageUrl
    ? <button type="button" className="thumb-button" onClick={onClick} aria-label={`View art of ${card.name}`}><img className="card-thumb small" src={card.imageUrl} alt="" loading="lazy" /></button>
    : <span className="card-thumb small placeholder-card" />;
}
