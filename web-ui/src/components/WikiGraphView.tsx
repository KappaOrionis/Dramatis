import React, { useMemo, useState } from 'react';

export interface GraphWikiNote {
  slug: string;
  category: string;
  relative_path: string;
  content: string;
}

interface WikiGraphViewProps {
  notes: GraphWikiNote[];
  selectedNote: GraphWikiNote | null;
  onSelectNote: (note: GraphWikiNote) => void;
  onCreateMissing?: (title: string) => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  lieux: '#38bdf8',
  pnj: '#34d399',
  factions: '#a78bfa',
  histoire: '#fbbf24',
  objets: '#f472b6',
  bestiaire: '#f87171',
  concepts: '#60a5fa',
};

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function extractWikiLinks(content: string): string[] {
  const links: string[] = [];
  const regex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const target = match[1].trim();
    if (target && !links.includes(target)) {
      links.push(target);
    }
  }
  return links;
}

export const WikiGraphView: React.FC<WikiGraphViewProps> = ({
  notes,
  selectedNote,
  onSelectNote,
  onCreateMissing,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const { nodes, edges } = useMemo(() => {
    const width = 860;
    const height = 500;
    const cx = width / 2;
    const cy = height / 2;

    const noteByKey = new Map<string, GraphWikiNote>();
    for (const n of notes) {
      noteByKey.set(normalizeKey(n.slug), n);
      noteByKey.set(normalizeKey(n.slug.replace(/[_-]+/g, ' ')), n);
      const fmTitle = n.content.match(/^title:\s*(.+)$/m)?.[1]?.trim();
      if (fmTitle) {
        noteByKey.set(normalizeKey(fmTitle), n);
      }
    }

    type NodeItem = {
      id: string;
      label: string;
      category: string;
      note: GraphWikiNote | null;
      x: number;
      y: number;
      degree: number;
    };

    const nodeMap = new Map<string, NodeItem>();
    notes.forEach((n, idx) => {
      const id = n.relative_path || `${n.category}/${n.slug}`;
      const angle = (idx / Math.max(1, notes.length)) * Math.PI * 2;
      const radius = Math.min(width, height) * 0.32;
      nodeMap.set(id, {
        id,
        label: n.slug.replace(/[_-]+/g, ' '),
        category: n.category,
        note: n,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        degree: 0,
      });
    });

    const edgeList: { source: string; target: string }[] = [];
    for (const n of notes) {
      const sourceId = n.relative_path || `${n.category}/${n.slug}`;
      const targets = extractWikiLinks(n.content);
      for (const rawTarget of targets) {
        const resolved = noteByKey.get(normalizeKey(rawTarget));
        const targetId = resolved
          ? resolved.relative_path || `${resolved.category}/${resolved.slug}`
          : `missing:${normalizeKey(rawTarget)}`;

        if (!nodeMap.has(targetId)) {
          nodeMap.set(targetId, {
            id: targetId,
            label: rawTarget,
            category: 'missing',
            note: null,
            x: cx + (nodeMap.size % 2 === 0 ? 120 : -120),
            y: cy + ((nodeMap.size * 47) % 160) - 80,
            degree: 0,
          });
        }

        if (sourceId !== targetId) {
          edgeList.push({ source: sourceId, target: targetId });
          const sn = nodeMap.get(sourceId);
          const tn = nodeMap.get(targetId);
          if (sn) sn.degree += 1;
          if (tn) tn.degree += 1;
        }
      }
    }

    const nodeList = Array.from(nodeMap.values());

    // Simple deterministic force-directed relaxation (45 iterations)
    for (let iter = 0; iter < 45; iter++) {
      for (let i = 0; i < nodeList.length; i++) {
        for (let j = i + 1; j < nodeList.length; j++) {
          const a = nodeList[i];
          const b = nodeList[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const minDist = 110;
          if (dist < minDist * 1.6) {
            const force = (minDist * 1.6 - dist) * 0.08;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.x -= fx;
            a.y -= fy;
            b.x += fx;
            b.y += fy;
          }
        }
      }

      for (const e of edgeList) {
        const a = nodeMap.get(e.source);
        const b = nodeMap.get(e.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const targetDist = 135;
        const force = (dist - targetDist) * 0.05;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.x += fx;
        a.y += fy;
        b.x -= fx;
        b.y -= fy;
      }

      for (const n of nodeList) {
        n.x += (cx - n.x) * 0.025;
        n.y += (cy - n.y) * 0.025;
        n.x = Math.max(60, Math.min(width - 60, n.x));
        n.y = Math.max(45, Math.min(height - 45, n.y));
      }
    }

    return { nodes: nodeList, edges: edgeList };
  }, [notes]);

  const activeId = hoveredId || (selectedNote ? selectedNote.relative_path || `${selectedNote.category}/${selectedNote.slug}` : null);
  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeId) return set;
    set.add(activeId);
    for (const e of edges) {
      if (e.source === activeId) set.add(e.target);
      if (e.target === activeId) set.add(e.source);
    }
    return set;
  }, [activeId, edges]);

  if (notes.length === 0) {
    return (
      <div style={{ padding: '48px 24px', textAlign: 'center', borderRadius: '12px', background: 'var(--surface-container-low)', border: '1px solid var(--border)', color: 'var(--text-dim)' }}>
        Aucune note dans le Codex. Créez des fiches avec des liens <code style={{ color: 'var(--gold)' }}>[[Nom de la note]]</code> pour visualiser le graphe des dépendances.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderRadius: '12px', background: 'var(--surface-container-lowest)', border: '1px solid var(--border)', padding: '16px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {nodes.length} nœud(s) • {edges.length} lien(s) <code>[[WikiLinks]]</code> — Cliquez sur un nœud pour ouvrir la note.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '0.72rem' }}>
          {Object.entries(CATEGORY_COLORS).map(([cat, col]) => (
            <span key={cat} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-dim)', textTransform: 'capitalize' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: col }} />
              {cat}
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox="0 0 860 500"
        style={{ width: '100%', height: '500px', background: 'radial-gradient(circle at center, rgba(37, 99, 235, 0.06) 0%, rgba(11, 12, 16, 0.95) 75%)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}
        role="img"
        aria-label="Graphe des dépendances entre les notes du Codex"
      >
        {edges.map((e, idx) => {
          const a = nodes.find((n) => n.id === e.source);
          const b = nodes.find((n) => n.id === e.target);
          if (!a || !b) return null;
          const highlighted = activeId ? e.source === activeId || e.target === activeId : false;
          return (
            <line
              key={idx}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={highlighted ? '#f59e0b' : 'rgba(148, 163, 184, 0.25)'}
              strokeWidth={highlighted ? 2 : 1.2}
              strokeDasharray={b.category === 'missing' ? '4 4' : undefined}
            />
          );
        })}

        {nodes.map((n) => {
          const isMissing = n.category === 'missing';
          const color = isMissing ? '#64748b' : CATEGORY_COLORS[n.category] || '#93c5fd';
          const isSelected = selectedNote && (selectedNote.relative_path || `${selectedNote.category}/${selectedNote.slug}`) === n.id;
          const isDimmed = activeId !== null && !connectedIds.has(n.id);
          const radius = Math.min(18, 8 + n.degree * 2);

          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              style={{ cursor: 'pointer', opacity: isDimmed ? 0.32 : 1, transition: 'opacity 0.15s ease' }}
              onMouseEnter={() => setHoveredId(n.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => {
                if (n.note) {
                  onSelectNote(n.note);
                } else if (onCreateMissing) {
                  onCreateMissing(n.label);
                }
              }}
            >
              <circle
                r={radius + (isSelected ? 4 : 0)}
                fill={isMissing ? 'transparent' : color}
                stroke={isSelected ? '#fbbf24' : color}
                strokeWidth={isSelected ? 3 : 1.5}
                strokeDasharray={isMissing ? '3 3' : undefined}
                fillOpacity={isMissing ? 0 : 0.85}
              />
              <text
                y={radius + 14}
                textAnchor="middle"
                fill={isSelected ? '#fbbf24' : '#dfe2eb'}
                fontSize="11"
                fontWeight={isSelected ? 700 : 500}
                style={{ pointerEvents: 'none', textTransform: 'capitalize' }}
              >
                {n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
