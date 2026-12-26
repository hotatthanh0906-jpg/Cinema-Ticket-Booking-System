import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Film, Plus, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AdminFeedbackBanner, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import { GenresTabPanel } from './genres-tab-panel.jsx';
import { MoviesTabPanel } from './movies-tab-panel.jsx';

const TABS = Object.freeze([
  { id: 'movies', label: 'Phim', tabId: 'admin-movies-tab', panelId: 'admin-movies-panel' },
  { id: 'genres', label: 'Thể loại', tabId: 'admin-genres-tab', panelId: 'admin-genres-panel' },
]);

export function Component() {
  const location = useLocation();
  const navigate = useNavigate();

  const activeTab = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('tab') === 'genres' ? 'genres' : 'movies';
  }, [location.search]);

  const [createTarget, setCreateTarget] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setCreateTarget(null);
  }, [activeTab]);

  const handleCloseCreate = useCallback(() => {
    setCreateTarget(null);
  }, []);

  function handleTabChange(nextTab) {
    if (nextTab === activeTab) return;
    setCreateTarget(null);
    setFeedback(null);
    navigate({
      search: nextTab === 'genres' ? '?tab=genres' : '',
      hash: location.hash,
    });
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-6 w-1 shrink-0 rounded-full bg-[#b8860b] dark:bg-[#f5c518]"
            />
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Phim</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Quản lý danh mục phim, áp phích, lịch khởi chiếu và hệ thống thể loại của rạp.
          </p>
        </div>

        <Button
          type="button"
          className={GOLD_CTA_CLASS}
          onClick={() => {
            setFeedback(null);
            setCreateTarget(activeTab);
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          {activeTab === 'genres' ? 'Thêm thể loại' : 'Thêm phim'}
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Mục quản lý phim và thể loại"
        className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.id === 'genres' ? Tags : Film;
          return (
            <button
              key={tab.id}
              id={tab.tabId}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={tab.panelId}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                isActive
                  ? 'bg-[#f5c518] font-semibold text-[#111318] shadow-xs'
                  : 'text-muted-foreground hover:bg-background/70 hover:text-foreground',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {activeTab === 'genres' ? (
        <GenresTabPanel
          createOpen={createTarget === 'genres'}
          onCloseCreate={handleCloseCreate}
          onFeedback={setFeedback}
        />
      ) : (
        <MoviesTabPanel
          createOpen={createTarget === 'movies'}
          onCloseCreate={handleCloseCreate}
          onFeedback={setFeedback}
        />
      )}
    </section>
  );
}
