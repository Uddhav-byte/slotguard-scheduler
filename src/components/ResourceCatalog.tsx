import { BookOpen, Clock, Dumbbell, MapPin, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import type { Resource, ResourceCategory } from '../../shared/types';
import { formatCurrency } from '../../shared/time';

const CATEGORY_META: Record<ResourceCategory | 'all', { label: string; icon: typeof Stethoscope }> = {
  all: { label: 'All Spaces', icon: ShieldCheck },
  clinic: { label: 'Clinics', icon: Stethoscope },
  court: { label: 'Courts', icon: Dumbbell },
  study_room: { label: 'Study Rooms', icon: BookOpen },
};

export function ResourceCatalog({
  resources,
  category,
  selectedId,
  onCategoryChange,
  onSelect,
}: {
  resources: Resource[];
  category: ResourceCategory | 'all';
  selectedId: string | null;
  onCategoryChange: (cat: ResourceCategory | 'all') => void;
  onSelect: (resource: Resource) => void;
}) {
  return (
    <div className="card">
      <div className="filter-pills">
        {(['all', 'clinic', 'court', 'study_room'] as const).map((cat) => {
          const Icon = CATEGORY_META[cat].icon;
          return (
            <button
              key={cat}
              className={`pill ${category === cat ? 'active' : ''}`}
              onClick={() => onCategoryChange(cat)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Icon size={13} />
                {CATEGORY_META[cat].label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="resource-list">
        {resources.map((r) => {
          const badgeClass =
            r.category === 'clinic'
              ? 'badge-info'
              : r.category === 'court'
                ? 'badge-teal'
                : 'badge-violet';
          return (
            <button
              key={r.id}
              className={`resource-card ${selectedId === r.id ? 'selected' : ''}`}
              onClick={() => onSelect(r)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 14 }}>{r.name}</strong>
                <span className={`badge ${badgeClass}`}>{r.category.replace('_', ' ')}</span>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                {r.description}
              </p>
              <div className="resource-meta">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <MapPin size={12} /> {r.location}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Clock size={12} /> {r.slotDurationMinutes}m
                  {r.bufferMinutes > 0 ? ` (+${r.bufferMinutes}m buffer)` : ''}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Users size={12} /> {r.capacity}
                </span>
                <strong style={{ color: 'var(--text)' }}>
                  {r.priceCents === 0 ? 'Free' : formatCurrency(r.priceCents)}
                </strong>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
