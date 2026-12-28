import { useMemo, useState } from 'react';
import { Pencil, Tag, Trash2 } from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '../cinemas/admin-dialog.jsx';
import {
  useAdminGenres,
  useCreateGenreMutation,
  useDeleteGenreMutation,
  useUpdateGenreMutation,
} from './movie-admin-queries.js';
import { GenreFormDialog } from './genre-form-dialog.jsx';

export function GenresTabPanel({ createOpen, onCloseCreate, onFeedback }) {
  const table = useDataTable();

  const genresQuery = useAdminGenres(table.query);
  const createMutation = useCreateGenreMutation();
  const updateMutation = useUpdateGenreMutation();
  const deleteMutation = useDeleteGenreMutation();

  const [editingGenre, setEditingGenre] = useState(null);
  const [deletingGenre, setDeletingGenre] = useState(null);

  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: 'Tên thể loại',
        render: (genre) => (
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <Tag
              className="size-4 shrink-0 text-[#b8860b] dark:text-[#f5c518]"
              aria-hidden="true"
            />
            <span className="break-words">{genre.name}</span>
          </span>
        ),
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (genre) => (
          <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sửa thể loại ${genre.name}`}
              onClick={() => {
                onFeedback(null);
                setEditingGenre(genre);
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Xóa thể loại ${genre.name}`}
              onClick={() => {
                onFeedback(null);
                setDeletingGenre(genre);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
          </div>
        ),
      },
    ],
    [onFeedback],
  );

  const isFormOpen = createOpen || Boolean(editingGenre);
  const dialogMode = editingGenre ? 'edit' : 'create';

  function closeFormDialog() {
    setEditingGenre(null);
    onCloseCreate();
  }

  async function handleFormSubmit(payload) {
    if (editingGenre) {
      const updated = await updateMutation.mutateAsync({
        genreId: editingGenre.id,
        values: payload,
      });
      closeFormDialog();
      onFeedback({
        type: 'success',
        message: `Đã cập nhật thể loại "${updated?.name ?? payload.name}".`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    closeFormDialog();
    onFeedback({
      type: 'success',
      message: `Đã tạo thể loại "${created?.name ?? payload.name}".`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingGenre) return;
    const targetName = deletingGenre.name;
    await deleteMutation.mutateAsync(deletingGenre.id);
    onFeedback({
      type: 'success',
      message: `Đã xóa thể loại "${targetName}".`,
    });
  }

  const rows = genresQuery.data?.data ?? [];
  const meta = genresQuery.data?.meta;

  return (
    <div
      id="admin-genres-panel"
      role="tabpanel"
      aria-labelledby="admin-genres-tab"
      className="space-y-4"
    >
      <DataTable
        title="Danh sách thể loại"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        loading={genresQuery.isPending}
        error={genresQuery.error}
        onRetry={() => genresQuery.refetch()}
      />

      <GenreFormDialog
        key={isFormOpen ? `${dialogMode}-${editingGenre?.id ?? 'new'}` : 'closed'}
        open={isFormOpen}
        genre={editingGenre}
        onSubmit={handleFormSubmit}
        onClose={closeFormDialog}
      />

      <ConfirmDialog
        open={Boolean(deletingGenre)}
        title={`Xóa thể loại "${deletingGenre?.name ?? ''}"?`}
        description="Thao tác này không thể hoàn tác. Không thể xóa thể loại đang được phim sử dụng."
        confirmLabel="Xóa thể loại"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingGenre(null)}
      />
    </div>
  );
}
