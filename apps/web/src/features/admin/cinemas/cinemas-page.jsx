import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Building2, DoorOpen, MapPin, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { AdminFeedbackBanner, ConfirmDialog, GOLD_CTA_CLASS } from './admin-dialog.jsx';
import { CINEMA_SORT_KEYS } from './cinema-admin-api.js';
import {
  useAdminCinemas,
  useCreateCinemaMutation,
  useDeleteCinemaMutation,
  useUpdateCinemaMutation,
} from './cinema-admin-queries.js';
import { CinemaFormDialog } from './cinema-form-dialog.jsx';

export function Component() {
  const table = useDataTable({
    sortKeys: CINEMA_SORT_KEYS,
    defaultSort: 'name:asc',
  });

  const cinemasQuery = useAdminCinemas(table.query);
  const createMutation = useCreateCinemaMutation();
  const updateMutation = useUpdateCinemaMutation();
  const deleteMutation = useDeleteCinemaMutation();

  const [formDialog, setFormDialog] = useState(null);
  const [deletingCinema, setDeletingCinema] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: 'Cụm rạp',
        sortable: true,
        render: (cinema) => (
          <div className="min-w-0 space-y-1">
            <Link
              to={`/admin/cinemas/${encodeURIComponent(cinema.id)}/rooms`}
              className="inline-block font-semibold text-foreground transition-colors hover:text-[#b8860b] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:hover:text-[#f5c518]"
            >
              {cinema.name}
            </Link>
            <p className="flex items-start gap-1.5 text-xs font-normal text-muted-foreground">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{cinema.address || 'Chưa cập nhật địa chỉ'}</span>
            </p>
          </div>
        ),
      },
      {
        key: 'city',
        label: 'Thành phố',
        sortable: true,
        render: (cinema) =>
          cinema.city ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-foreground">
              <Building2 className="size-3 text-muted-foreground" aria-hidden="true" />
              {cinema.city}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        key: 'phone',
        label: 'Liên hệ',
        render: (cinema) =>
          cinema.phone ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-foreground tabular-nums">
              <Phone className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {cinema.phone}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Chưa cập nhật</span>
          ),
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (cinema) => (
          <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
            <Button asChild variant="outline" size="sm">
              <Link to={`/admin/cinemas/${encodeURIComponent(cinema.id)}/rooms`}>
                <DoorOpen className="size-3.5" aria-hidden="true" />
                Phòng chiếu
              </Link>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sửa cụm rạp ${cinema.name}`}
              onClick={() => {
                setFeedback(null);
                setFormDialog({ mode: 'edit', cinema });
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Xóa cụm rạp ${cinema.name}`}
              onClick={() => {
                setFeedback(null);
                setDeletingCinema(cinema);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  async function handleFormSubmit(payload) {
    if (formDialog?.mode === 'edit' && formDialog.cinema) {
      const updated = await updateMutation.mutateAsync({
        cinemaId: formDialog.cinema.id,
        values: payload,
      });
      setFormDialog(null);
      setFeedback({
        type: 'success',
        message: `Đã cập nhật cụm rạp "${updated?.name ?? payload.name}".`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    setFormDialog(null);
    setFeedback({
      type: 'success',
      message: `Đã tạo cụm rạp "${created?.name ?? payload.name}".`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingCinema) return;
    const targetName = deletingCinema.name;
    await deleteMutation.mutateAsync(deletingCinema.id);
    setFeedback({
      type: 'success',
      message: `Đã xóa cụm rạp "${targetName}".`,
    });
  }

  const rows = cinemasQuery.data?.data ?? [];
  const meta = cinemasQuery.data?.meta;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-6 w-1 shrink-0 rounded-full bg-[#b8860b] dark:bg-[#f5c518]"
            />
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cụm rạp</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Quản lý hệ thống cụm rạp, địa điểm, liên hệ và điều hướng cấu hình phòng chiếu.
          </p>
        </div>

        <Button
          type="button"
          className={GOLD_CTA_CLASS}
          onClick={() => {
            setFeedback(null);
            setFormDialog({ mode: 'create', cinema: null });
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          Thêm cụm rạp
        </Button>
      </div>

      <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <DataTable
        title="Danh sách cụm rạp"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        loading={cinemasQuery.isPending}
        error={cinemasQuery.error}
        onRetry={() => cinemasQuery.refetch()}
      />

      <CinemaFormDialog
        key={formDialog ? `${formDialog.mode}-${formDialog.cinema?.id ?? 'new'}` : 'closed'}
        open={Boolean(formDialog)}
        cinema={formDialog?.cinema ?? null}
        onSubmit={handleFormSubmit}
        onClose={() => setFormDialog(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingCinema)}
        title={`Xóa cụm rạp "${deletingCinema?.name ?? ''}"?`}
        description="Thao tác này không thể hoàn tác. Cụm rạp chỉ có thể xóa khi chưa có phòng chiếu, nhân sự hoặc bảng giá liên kết."
        confirmLabel="Xóa cụm rạp"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingCinema(null)}
      />
    </section>
  );
}
