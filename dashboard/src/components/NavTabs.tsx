export type Tab = 'live' | 'analytics' | 'notes' | 'knowledge';

interface Props {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live Capture' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'notes', label: 'Meeting Notes' },
  { id: 'knowledge', label: 'Knowledge Graph' },
];

export function NavTabs({ activeTab, onTabChange }: Props) {
  return (
    <nav className="flex gap-1">
      {TABS.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className="px-4 py-2 text-sm transition-colors relative"
            style={{
              color: isActive ? '#f0fdf4' : '#7a9e87',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              borderBottom: isActive ? '2px solid #22c55e' : '2px solid transparent',
              marginBottom: -1,
              fontWeight: isActive ? 600 : 400,
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}
