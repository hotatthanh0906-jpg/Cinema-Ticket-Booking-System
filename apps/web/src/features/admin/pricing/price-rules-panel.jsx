import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Armchair,
  Building2,
  Calendar,
  CalendarDays,
  Crown,
  Globe,
  Heart,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '../cinemas/admin-dialog.jsx';
import {
  PRICE_RULE_SORT_KEYS,
  getApiErrorMessage,
  getDayTypeInfo,
  getSeatTypeLabel,
  normalizeCinemaId,
} from './pricing-admin-api.js';
import {
  useAdminCinemaLookup,
  useAdminPriceRules,
  useCreatePriceRuleMutation,
  useDeletePriceRuleMutation,
  useUpdatePriceRuleMutation,
} from './pricing-admin-queries.js';
import { PriceRuleFormDialog } from './price-rule-form-dialog.jsx';

function SeatTypeBadge({ seatType }) {
  const Icon = seatType === 'vip' ? Crown : seatType === 'couple' ? Heart : Armchair;
  const label = getSeatTypeLabel(seatType);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        seatType === 'vip'
          ? 'border-[#b8860b]/35 bg-[#b8860b]/10 text-[#8a6505] dark:border-[#f5c518]/35 dark:bg-[#f5c518]/12 dark:text-[#f5c518]'
          : seatType === 'couple'
            ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300'
            : 'border-border bg-muted/60 text-foreground',
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

function FormatBadge({ format }) {
  const isImax = format === 'IMAX';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tracking-wide',
        isImax
          ? 'border-[#b8860b]/45 bg-[#f5c518]/15 text-[#8a6505] dark:border-[#f5c518]/45 dark:bg-[#f5c518]/15 dark:text-[#f5c518]'
          : 'border-border bg-muted/60 text-foreground',
      )}
    >
      {format}
    </span>
  );
}

function DayTypeBadge({ dayType }) {
  const info = getDayTypeInfo(dayType);
  const isWeekend = dayType === 'weekend';
  const Icon = isWeekend ? CalendarDays : Calendar;

  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
      <Icon
        className={cn(
          'size-3.5 shrink-0',
          isWeekend ? 'text-[#b8860b] dark:text-[#f5c518]' : 'text-muted-foreground',
        )}
        aria-hidden="true"
      />
      <span>{info.shortLabel}</span>
      {info.hint ? <span className="text-xs text-muted-foreground">({info.hint})</span> : null}
    </span>
  );
}

export function PriceRulesPanel({ createOpen, onCloseCreate, onFeedback }) {
  const table = useDataTable({
    sortKeys: PRICE_RULE_SORT_KEYS,
    defaultSort: '',
  });

  const priceRulesQuery = useAdminPriceRules(table.query);
  const cinemaLookupQuery = useAdminCinemaLookup();
  const createMutation = useCreatePriceRuleMutation();
  const updateMutation = useUpdatePriceRuleMutation();
  const deleteMutation = useDeletePriceRuleMutation();

  const [editingRule, setEditingRule] = useState(null);
  const [deletingRule, setDeletingRule] = useState(null);

  const cinemas = useMemo(() => cinemaLookupQuery.data ?? [], [cinemaLookupQuery.data]);
  const cinemaMap = useMemo(() => {
    const map = new Map();
    for (const cinema of cinemas) {
      const id = normalizeCinemaId(cinema?.id);
      if (id) map.set(id, cinema);
    }
    return map;
  }, [cinemas]);

  const resolveScopeText = useMemo(
    () => (rule) => {
      const id = normalizeCinemaId(rule?.cinemaId);
      if (!id) return 'Mặc định';
      const cinema = cinemaMap.get(id);
      if (cinema?.name) return cinema.name;
      if (cinemaLookupQuery.isPending) return 'Đang tải cụm rạp…';
      return `Cụm rạp (${id.slice(0, 8)})`;
    },
    [cinemaMap, cinemaLookupQuery.isPending],
  );

  const columns = useMemo(
    () => [
      {
        key: 'cinemaId',
        label: 'Phạm vi áp dụng',
        render: (rule) => {
          const normalizedId = normalizeCinemaId(rule.cinemaId);
          if (!normalizedId) {
            return (
              <div className="min-w-0 space-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Globe
                    className="size-3.5 shrink-0 text-[#b8860b] dark:text-[#f5c518]"
                    aria-hidden="true"
                  />
                  <span>Mặc định</span>
                </span>
                <p className="text-xs font-normal text-muted-foreground">Áp dụng tất cả cụm rạp</p>
              </div>
            );
          }

          const cinema = cinemaMap.get(normalizedId);
          return (
            <div className="min-w-0 space-y-0.5">
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Building2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{resolveScopeText(rule)}</span>
              </span>
              {cinema?.city ? (
                <p className="text-xs font-normal text-muted-foreground">{cinema.city}</p>
              ) : null}
            </div>
          );
        },
      },
      {
        key: 'format',
        label: 'Định dạng',
        sortable: true,
        render: (rule) => <FormatBadge format={rule.format} />,
      },
      {
        key: 'seatType',
        label: 'Loại ghế',
        sortable: true,
        render: (rule) => <SeatTypeBadge seatType={rule.seatType} />,
      },
      {
        key: 'dayType',
        label: 'Loại ngày',
        sortable: true,
        render: (rule) => <DayTypeBadge dayType={rule.dayType} />,
      },
      {
        key: 'price',
        label: 'Giá vé',
        sortable: true,
        render: (rule) => (
          <span className="font-semibold text-foreground tabular-nums">
            {formatVnd(rule.price)}
          </span>
        ),
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (rule) => {
          const summary = `${resolveScopeText(rule)} · ${rule.format} · ${getSeatTypeLabel(rule.seatType)} · ${getDayTypeInfo(rule.dayType).shortLabel}`;
          return (
            <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Sửa quy tắc giá ${summary}`}
                onClick={() => {
                  onFeedback(null);
                  onCloseCreate();
                  setEditingRule(rule);
                }}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Sửa
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={`Xóa quy tắc giá ${summary}`}
                onClick={() => {
                  onFeedback(null);
                  setDeletingRule(rule);
                }}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Xóa
              </Button>
            </div>
          );
        },
      },
    ],
    [cinemaMap, onCloseCreate, onFeedback, resolveScopeText],
  );

  const isFormOpen = createOpen || Boolean(editingRule);
  const activeRule = editingRule ?? null;

  function handleCloseForm() {
    onCloseCreate();
    setEditingRule(null);
  }

  async function handleFormSubmit(payload) {
    if (editingRule) {
      const updated = await updateMutation.mutateAsync({
        ruleId: editingRule.id,
        values: payload,
      });
      handleCloseForm();
      onFeedback({
        type: 'success',
        message: `Đã cập nhật quy tắc giá ${updated?.format ?? editingRule.format} (${formatVnd(updated?.price ?? payload.price ?? editingRule.price)}).`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    handleCloseForm();
    onFeedback({
      type: 'success',
      message: `Đã tạo quy tắc giá ${created?.format ?? payload.format} (${formatVnd(created?.price ?? payload.price)}).`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingRule) return;
    const summary = `${resolveScopeText(deletingRule)} · ${deletingRule.format} · ${getSeatTypeLabel(deletingRule.seatType)}`;
    await deleteMutation.mutateAsync(deletingRule.id);
    onFeedback({
      type: 'success',
      message: `Đã xóa quy tắc giá "${summary}".`,
    });
  }

  const rows = priceRulesQuery.data?.data ?? [];
  const meta = priceRulesQuery.data?.meta;

  return (
    <div className="space-y-4">
      {cinemaLookupQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center dark:text-amber-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Không thể tải danh sách cụm rạp để hiển thị tên đầy đủ:{' '}
              {getApiErrorMessage(cinemaLookupQuery.error)}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => cinemaLookupQuery.refetch()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Thử lại
          </Button>
        </div>
      ) : null}

      <DataTable
        title="Danh sách quy tắc giá vé"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        loading={priceRulesQuery.isPending}
        error={priceRulesQuery.error}
        onRetry={() => priceRulesQuery.refetch()}
      />

      <PriceRuleFormDialog
        key={isFormOpen ? (activeRule ? `edit-${activeRule.id}` : 'create') : 'closed'}
        open={isFormOpen}
        rule={activeRule}
        cinemas={cinemas}
        cinemasLoading={cinemaLookupQuery.isPending}
        onSubmit={handleFormSubmit}
        onClose={handleCloseForm}
      />

      <ConfirmDialog
        open={Boolean(deletingRule)}
        title="Xóa quy tắc giá vé?"
        description={
          deletingRule
            ? `Thao tác này không thể hoàn tác. Bạn đang xóa quy tắc giá cho ${resolveScopeText(deletingRule)} (${deletingRule.format}, ${getSeatTypeLabel(deletingRule.seatType)}, ${getDayTypeInfo(deletingRule.dayType).shortLabel}, ${formatVnd(deletingRule.price)}). Hệ thống sẽ từ chối nếu có suất chiếu đang mở bán bị thiếu giá ghế.`
            : ''
        }
        confirmLabel="Xóa quy tắc giá"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingRule(null)}
      />
    </div>
  );
}
