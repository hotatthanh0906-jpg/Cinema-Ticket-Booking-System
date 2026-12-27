import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Plus, Popcorn, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AdminFeedbackBanner, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import { CombosPanel } from './combos-panel.jsx';
import { PriceRulesPanel } from './price-rules-panel.jsx';

const TABS = Object.freeze([
  { id: 'rules', label: 'Bảng giá', icon: Tag },
  { id: 'combos', label: 'Combo', icon: Popcorn },
]);

export function Component() {
  const location = useLocation();
  const navigate = useNavigate();
  const tabIdPrefix = useId();

  const activeTab = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('tab') === 'combos' ? 'combos' : 'rules';
  }, [location.search]);

  const isCombosTab = activeTab === 'combos';
  const [createOpen, setCreateOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setCreateOpen(false);
    setFeedback(null);
  }, [activeTab]);

  const handleCloseCreate = useCallback(() => {
    setCreateOpen(false);
  }, []);

  function handleTabChange(nextTab) {
    if (nextTab === activeTab) return;
    setCreateOpen(false);
    setFeedback(null);
    navigate({
      pathname: location.pathname,
      search: nextTab === 'combos' ? '?tab=combos' : '',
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
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Giá vé và combo</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Quản lý quy tắc giá vé theo cụm rạp, định dạng, loại ghế và danh mục combo bắp nước đang
            mở bán.
          </p>
        </div>

        <Button
          type="button"
          className={GOLD_CTA_CLASS}
          onClick={() => {
            setFeedback(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          {isCombosTab ? 'Thêm combo' : 'Thêm quy tắc giá'}
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Danh mục quản lý giá vé và combo"
        className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`${tabIdPrefix}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${tabIdPrefix}-panel-${tab.id}`}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                isSelected
                  ? 'bg-[#f5c518] font-semibold text-[#111318] shadow-xs'
                  : 'font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div
        id={`${tabIdPrefix}-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`${tabIdPrefix}-tab-${activeTab}`}
      >
        {isCombosTab ? (
          <CombosPanel
            createOpen={createOpen}
            onCloseCreate={handleCloseCreate}
            onFeedback={setFeedback}
          />
        ) : (
          <PriceRulesPanel
            createOpen={createOpen}
            onCloseCreate={handleCloseCreate}
            onFeedback={setFeedback}
          />
        )}
      </div>
    </section>
  );
}
