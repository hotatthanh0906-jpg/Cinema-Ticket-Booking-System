import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/use-auth';
import { formatDateTime } from '@/lib/format';
import UserForm, { ROLE_LABELS, STATUS_LABELS } from './user-form';
import { usersApi } from './users-api';
import { parseUserFilters, updateUserFilters } from './users-filters';

const selectClass = 'min-h-11 min-w-0 rounded-lg border border-input bg-background px-3 py-2';
export function Component() {
  const [params, setParams] = useSearchParams();
  const filters = parseUserFilters(params);
  const auth = useAuth();
  const client = useQueryClient();
  const [intent, setIntent] = useState(null);
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['admin-users', 'list', auth.version, filters],
    queryFn: ({ signal }) => usersApi.list(filters, { signal }),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: ({ user, input, action }) =>
      action === 'delete'
        ? usersApi.delete(user.id)
        : user
          ? usersApi.update(user.id, input)
          : usersApi.create(input),
  });
  const patch = (change) => setParams(updateUserFilters(params, change));
  const data = query.data?.data ?? [];
  const meta = query.data?.meta;
  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Người dùng</h1>
        <Button
          onClick={() => {
            setNotice('');
            setIntent({ user: null });
          }}
        >
          Tạo nhân sự
        </Button>
      </div>
      <form
        key={filters.q ?? ''}
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          patch({ q: String(new FormData(event.currentTarget).get('q') ?? '').trim() });
        }}
      >
        <label className="grid min-w-0 flex-1 gap-1 text-sm">
          Tìm theo email hoặc họ tên
          <input name="q" defaultValue={filters.q} maxLength={200} className={selectClass} />
        </label>
        <Button type="submit" className="self-end">
          Tìm kiếm
        </Button>
      </form>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          Vai trò
          <select
            className={selectClass}
            value={filters.role ?? ''}
            onChange={(event) => patch({ role: event.target.value || undefined })}
          >
            <option value="">Tất cả vai trò</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Trạng thái
          <select
            className={selectClass}
            value={filters.status ?? ''}
            onChange={(event) => patch({ status: event.target.value || undefined })}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Sắp xếp
          <select
            className={selectClass}
            value={filters.sort}
            onChange={(event) => patch({ sort: event.target.value })}
          >
            {[
              ['createdAt:desc', 'Mới nhất'],
              ['createdAt:asc', 'Cũ nhất'],
              ['fullName:asc', 'Họ tên A–Z'],
              ['fullName:desc', 'Họ tên Z–A'],
              ['email:asc', 'Email A–Z'],
              ['email:desc', 'Email Z–A'],
            ].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Số dòng
          <select
            className={selectClass}
            value={filters.pageSize}
            onChange={(event) => patch({ pageSize: Number(event.target.value) })}
          >
            {[20, 50, 100].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <Button
          className="self-end"
          variant="outline"
          onClick={() =>
            patch({
              q: '',
              role: undefined,
              status: undefined,
              sort: 'createdAt:desc',
              pageSize: 20,
            })
          }
        >
          Xóa bộ lọc
        </Button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {query.isPending ? (
        <p role="status">Đang tải người dùng…</p>
      ) : query.isError ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <p>{query.error?.message || 'Không thể tải người dùng.'}</p>
          <Button variant="outline" onClick={() => query.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Tổng {meta.total} người dùng · Trang {meta.page}/{Math.max(1, meta.totalPages)}
          </p>
          {!data.length ? (
            <div className="grid justify-items-start gap-3 rounded-lg border border-border p-5">
              <p>Không có người dùng phù hợp.</p>
              {filters.page > 1 && <Button onClick={() => patch({ page: 1 })}>Về trang đầu</Button>}
            </div>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[760px] text-left text-sm">
                <caption className="sr-only">Danh sách người dùng</caption>
                <thead className="bg-muted">
                  <tr>
                    {[
                      'Họ tên',
                      'Email',
                      'Vai trò',
                      'Cụm rạp',
                      'Trạng thái',
                      'Ngày tạo',
                      'Thao tác',
                    ].map((label) => (
                      <th key={label} scope="col" className="p-3">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.map((user) => (
                    <tr key={user.id} className="border-t border-border">
                      <td className="max-w-48 p-3 break-words">{user.fullName}</td>
                      <td className="max-w-56 p-3 break-all">{user.email}</td>
                      <td className="p-3">{ROLE_LABELS[user.role]}</td>
                      <td className="p-3">{user.cinemaId ?? '—'}</td>
                      <td className="p-3">{STATUS_LABELS[user.status]}</td>
                      <td className="p-3">{formatDateTime(user.createdAt)}</td>
                      <td className="p-3">
                        {user.id === auth.user.id ? (
                          <span>Tài khoản đang dùng</span>
                        ) : (
                          <Button
                            variant="outline"
                            aria-label={`Chỉnh sửa ${user.email}`}
                            onClick={() => {
                              setNotice('');
                              setIntent({ user });
                            }}
                          >
                            Chỉnh sửa
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <nav aria-label="Phân trang người dùng" className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={filters.page <= 1}
              onClick={() => patch({ page: filters.page - 1 })}
            >
              Trang trước
            </Button>
            <Button
              variant="outline"
              disabled={filters.page >= meta.totalPages}
              onClick={() => patch({ page: filters.page + 1 })}
            >
              Trang sau
            </Button>
          </nav>
        </>
      )}
      {intent && (
        <UserForm
          user={intent.user}
          onClose={() => setIntent(null)}
          onSave={async (input) => {
            await mutation.mutateAsync({ user: intent.user, input });
            setIntent(null);
            setNotice(intent.user ? 'Đã cập nhật người dùng.' : 'Đã tạo nhân sự.');
            await client.invalidateQueries({ queryKey: ['admin-users', 'list'] });
          }}
          onDelete={
            intent.user
              ? async () => {
                  let notice = 'Đã xóa tài khoản.';
                  try {
                    await mutation.mutateAsync({ user: intent.user, action: 'delete' });
                  } catch (error) {
                    if (error.status !== 404 || error.code !== 'NOT_FOUND') throw error;
                    notice = 'Tài khoản không còn tồn tại. Đã tải lại danh sách.';
                  }
                  setIntent(null);
                  setNotice(notice);
                  await client.invalidateQueries({ queryKey: ['admin-users', 'list'] });
                  const refreshed = client.getQueryData([
                    'admin-users',
                    'list',
                    auth.version,
                    filters,
                  ]);
                  const lastPage = Math.max(1, refreshed?.meta.totalPages ?? 1);
                  if (filters.page > lastPage) patch({ page: lastPage });
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
