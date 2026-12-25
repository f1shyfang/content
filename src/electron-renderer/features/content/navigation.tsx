const destinations = {
  Projects: 'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18',
  Chat: 'M21 11a9 8 0 0 1-9 8q-2 0-4-.8L3 20l1.4-5A9 8 0 1 1 21 11Z',
  Ideas: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9Z M10 21h4',
  'Editorial calendar': 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Z M7 3v4m10-4v4M3 10h18M8 15h2',
  Sources: 'M4 4v16M8 4v16M12 7v13M16 4l4 16',
  'Ready to share': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z M8 12l3 3 5-6',
  'Brand & account': 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};

export function WorkspaceNavigation({ page, onNavigate }: {
  page: string;
  onNavigate: (page: string) => void;
}) {
  return <aside className="content-sidebar">
    <div className="content-wordmark"><span aria-hidden="true">C</span><strong>Content</strong></div>
    <nav aria-label="Workspace">
      {Object.entries(destinations).map(([label, path]) =>
        <button key={label} className={page === label ? 'nav active' : 'nav'}
          aria-current={page === label ? 'page' : undefined} onClick={() => onNavigate(label)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d={path} />
          </svg>
          {label}
        </button>
      )}
    </nav>
  </aside>;
}
