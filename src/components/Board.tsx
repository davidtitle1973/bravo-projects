import { useState, type ReactNode } from 'react';

/** Kanban columns with drag and drop. Cards move optimistically; onMove decides whether it sticks. */
export function Board<T extends { id: string }, K extends string>({
  columns,
  items,
  columnOf,
  renderCard,
  onMove,
  canMove,
}: {
  columns: { key: K; label: string; className?: string }[];
  items: T[];
  columnOf: (item: T) => K;
  renderCard: (item: T) => ReactNode;
  onMove: (item: T, to: K) => void;
  canMove: (item: T) => boolean;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<K | null>(null);

  return (
    <div className="board" role="list">
      {columns.map((c) => {
        const list = items.filter((i) => columnOf(i) === c.key);
        return (
          <section
            key={c.key}
            className={`board-col ${c.className ?? ''} ${over === c.key ? 'is-over' : ''}`}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(c.key);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const item = items.find((i) => i.id === dragging);
              setOver(null);
              setDragging(null);
              if (item && columnOf(item) !== c.key) onMove(item, c.key);
            }}
          >
            <h3 className="board-head">
              <span className="board-dot" /> {c.label} <span className="count">{list.length}</span>
            </h3>
            <div className="board-cards">
              {list.map((i) => (
                <div
                  key={i.id}
                  className={`board-card card ${dragging === i.id ? 'is-dragging' : ''}`}
                  draggable={canMove(i)}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', i.id);
                    setDragging(i.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                >
                  {renderCard(i)}
                </div>
              ))}
              {list.length === 0 && <div className="board-empty">Drop here</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
