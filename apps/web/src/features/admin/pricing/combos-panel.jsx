import { useMemo, useState } from 'react';
import { Ban, Info, Pencil, Popcorn, Trash2 } from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format';
import { ConfirmDialog } from '../cinemas/admin-dialog.jsx';
import { COMBO_SORT_KEYS, normalizeNullableText } from './pricing-admin-api.js';
import {
  useAdminCombos,
  useCreateComboMutation,
  useDeactivateComboMutation,
  useDeleteComboMutation,
  useUpdateComboMutation,
} from './pricing-admin-queries.js';
import { ComboFormDialog } from './combo-form-dialog.jsx';

function ComboThumbnail({ imageUrl, name }) {
  const normalizedUrl = normalizeNullableText(imageUrl);
  const [failedUrl, setFailedUrl] = useState(null);
  const showImage = Boolean(normalizedUrl) && failedUrl !== normalizedUrl;

  if (showImage) {
    return (
      <img
        src={normalizedUrl}
        alt={`Hình ảnh ${name}`}
        loading="lazy"
        onError={() => setFailedUrl(normalizedUrl)}
        className="size-11 shrink-0 rounded-lg border border-border bg-muted object-cover"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/70 text-[#b8860b] dark:bg-muted/40 dark:text-[#f5c518]"
    >
      <Popcorn className="size-5" />
    </div>
  );
}

export function CombosPanel({ createOpen, onCloseCreate, onFeedback }) {
  const table = useDataTable({
    sortKeys: COMBO_SORT_KEYS,
    defaultSort: 'name:asc',
  });

  const combosQuery = useAdminCombos(table.query);
  const createMutation = useCreateComboMutation();
  const updateMutation = useUpdateComboMutation();
  const deactivateMutation = useDeactivateComboMutation();
  const deleteMutation = useDeleteComboMutation();

  const [editingCombo, setEditingCombo] = useState(null);
  const [deactivatingCombo, setDeactivatingCombo] = useState(null);
  const [deletingCombo, setDeletingCombo] = useState(null);

  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: 'Combo',
        sortable: true,
        render: (combo) => {
          const description = normalizeNullableText(combo.description);
          return (
            <div className="flex min-w-0 items-center gap-3">
              <ComboThumbnail imageUrl={combo.imageUrl} name={combo.name} />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-foreground">{combo.name}</p>
                <p className="line-clamp-2 text-xs font-normal text-muted-foreground">
                  {description ?? 'Chưa có mô tả'}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'price',
        label: 'Giá bán',
        sortable: true,
        render: (combo) => (
          <span className="font-semibold text-foreground tabular-nums">
            {formatVnd(combo.price)}
          </span>
        ),
      },
      {
        key: 'status',
        label: 'Trạng thái',
        render: () => (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
            Đang bán
          </span>
        ),
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (combo) => (
          <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sửa combo ${combo.name}`}
              onClick={() => {
                onFeedback(null);
                onCloseCreate();
                setEditingCombo(combo);
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Ngừng bán combo ${combo.name}`}
              className="hover:border-amber-500/60 hover:text-amber-700 dark:hover:border-[#f5c518]/60 dark:hover:text-[#f5c518]"
              onClick={() => {
                onFeedback(null);
                setDeactivatingCombo(combo);
              }}
            >
              <Ban className="size-3.5" aria-hidden="true" />
              Ngừng bán
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Xóa combo ${combo.name}`}
              onClick={() => {
                onFeedback(null);
                setDeletingCombo(combo);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
          </div>
        ),
      },
    ],
    [onCloseCreate, onFeedback],
  );

  const isFormOpen = createOpen || Boolean(editingCombo);
  const activeCombo = editingCombo ?? null;

  function handleCloseForm() {
    onCloseCreate();
    setEditingCombo(null);
  }

  async function handleFormSubmit(payload) {
    if (editingCombo) {
      const updated = await updateMutation.mutateAsync({
        comboId: editingCombo.id,
        values: payload,
      });
      handleCloseForm();
      onFeedback({
        type: 'success',
        message: `Đã cập nhật combo "${updated?.name ?? payload.name ?? editingCombo.name}".`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    handleCloseForm();
    onFeedback({
      type: 'success',
      message: `Đã tạo combo "${created?.name ?? payload.name}".`,
    });
  }

  async function handleConfirmDeactivate() {
    if (!deactivatingCombo) return;
    const targetName = deactivatingCombo.name;
    await deactivateMutation.mutateAsync(deactivatingCombo.id);
    onFeedback({
      type: 'success',
      message: `Đã ngừng bán combo "${targetName}". Combo đã được ẩn khỏi danh sách đang bán.`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingCombo) return;
    const targetName = deletingCombo.name;
    await deleteMutation.mutateAsync(deletingCombo.id);
    onFeedback({
      type: 'success',
      message: `Đã xóa vĩnh viễn combo "${targetName}".`,
    });
  }

  const rows = combosQuery.data?.data ?? [];
  const meta = combosQuery.data?.meta;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/35 px-4 py-3 text-xs text-muted-foreground">
        <Info
          className="mt-0.5 size-4 shrink-0 text-[#b8860b] dark:text-[#f5c518]"
          aria-hidden="true"
        />
        <p>
          Danh sách chỉ hiển thị các combo đang mở bán. Khi chọn{' '}
          <span className="font-semibold text-foreground">Ngừng bán</span>, combo sẽ biến mất khỏi
          danh sách này và không thể bật bán lại trên giao diện hiện tại.
        </p>
      </div>

      <DataTable
        title="Danh sách combo bắp nước"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        loading={combosQuery.isPending}
        error={combosQuery.error}
        onRetry={() => combosQuery.refetch()}
      />

      <ComboFormDialog
        key={isFormOpen ? (activeCombo ? `edit-${activeCombo.id}` : 'create') : 'closed'}
        open={isFormOpen}
        combo={activeCombo}
        onSubmit={handleFormSubmit}
        onClose={handleCloseForm}
      />

      <ConfirmDialog
        open={Boolean(deactivatingCombo)}
        title={`Ngừng bán combo "${deactivatingCombo?.name ?? ''}"?`}
        description="Cảnh báo: Sau khi xác nhận ngừng bán, combo này sẽ ẩn khỏi khách hàng, biến mất ngay khỏi danh sách quản trị hiện tại và không thể bật bán lại trên giao diện hiện tại. Chỉ thực hiện nếu bạn chắc chắn muốn ngừng kinh doanh combo này."
        confirmLabel="Xác nhận ngừng bán"
        onConfirm={handleConfirmDeactivate}
        onClose={() => setDeactivatingCombo(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingCombo)}
        title={`Xóa vĩnh viễn combo "${deletingCombo?.name ?? ''}"?`}
        description='Thao tác này không thể hoàn tác. Combo đã từng xuất hiện trong đơn đặt vé sẽ không thể xóa vĩnh viễn — trong trường hợp đó hãy dùng thao tác "Ngừng bán".'
        confirmLabel="Xóa vĩnh viễn"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingCombo(null)}
      />
    </div>
  );
}
