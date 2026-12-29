import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DataTable, useDataTable } from '@/components/data-table';
import AccountForm from '@/features/auth/account-form';
import { SeatMap } from '@/features/booking/seat-map';
import { ApiError } from '@/lib/api-error';

const formSchema = z.object({
  email: z.string().email('Email không hợp lệ'),
  fullName: z.string().min(2, 'Họ tên tối thiểu 2 ký tự'),
});

function buildNineSeatRow() {
  return Array.from({ length: 10 }, (_, idx) => ({
    id: `seat-a-${idx + 1}`,
    row: 'A',
    number: idx + 1,
    colSpan: 1,
    type: 'standard',
    status: idx === 8 ? 'sold' : idx === 9 ? 'held' : 'available',
    price: 90000,
  }));
}

function StatefulSeatMapHarness({ rows, seats, onLimitReached }) {
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  return (
    <SeatMap
      rows={rows}
      seats={seats}
      selectedSeatIds={selectedSeatIds}
      onSelectionChange={setSelectedSeatIds}
      onLimitReached={onLimitReached}
    />
  );
}

function StatefulDataTableHarness({ onQueryChange }) {
  const table = useDataTable({
    filterKeys: ['status'],
    sortKeys: ['name'],
  });

  onQueryChange?.(table.query);

  const rows = [
    { id: '1', name: 'Suất 1', status: 'on_sale' },
    { id: '2', name: 'Suất 2', status: 'draft' },
  ];

  return (
    <DataTable
      title="Bảng kiểm tra rà soát 7.3"
      columns={[
        { key: 'name', label: 'Tên', sortable: true },
        { key: 'status', label: 'Trạng thái' },
      ]}
      data={rows}
      meta={{ page: table.query.page, pageSize: table.query.pageSize, total: 25, totalPages: 3 }}
      table={table}
      filters={[
        {
          key: 'status',
          label: 'Trạng thái',
          options: [
            { value: 'on_sale', label: 'Đang mở bán' },
            { value: 'draft', label: 'Nháp' },
          ],
        },
      ]}
    />
  );
}

describe('7.3 – Rà soát component test (Form, SeatMap, DataTable)', () => {
  it('Form: hiển thị lỗi cạnh đúng trường và gán lỗi 422 theo details[].field', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockRejectedValueOnce(
      new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu không hợp lệ',
        details: [{ field: 'body.email', message: 'Email đã được sử dụng trên hệ thống' }],
      }),
    );

    render(
      <AccountForm
        schema={formSchema}
        defaultValues={{ email: '', fullName: '' }}
        fields={[
          { name: 'email', label: 'Email', type: 'email' },
          { name: 'fullName', label: 'Họ và tên' },
        ]}
        action={action}
        submitLabel="Lưu"
      />,
    );

    const emailInput = screen.getByLabelText('Email');
    const nameInput = screen.getByLabelText('Họ và tên');

    await user.type(emailInput, 'khong-hop-le');
    await user.type(nameInput, 'A');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    expect(await screen.findByText('Email không hợp lệ')).toBeInTheDocument();
    expect(screen.getByText('Họ tên tối thiểu 2 ký tự')).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(action).not.toHaveBeenCalled();

    await user.clear(emailInput);
    await user.type(emailInput, 'an@example.com');
    await user.clear(nameInput);
    await user.type(nameInput, 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    expect(await screen.findByText('Email đã được sử dụng trên hệ thống')).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveValue('an@example.com');
    expect(nameInput).toHaveValue('Nguyễn Văn An');
  });

  it('SeatMap: chặn ghế sold/held, chặn chọn quá 8 ghế và cảnh báo ghế lẻ bằng userEvent', async () => {
    const user = userEvent.setup();
    const onLimitReached = vi.fn();
    const seats = [
      ...buildNineSeatRow(),
      {
        id: 'seat-b-1',
        row: 'B',
        number: 1,
        colSpan: 1,
        type: 'standard',
        status: 'available',
        price: 90000,
      },
      {
        id: 'seat-b-2',
        row: 'B',
        number: 2,
        colSpan: 1,
        type: 'standard',
        status: 'available',
        price: 90000,
      },
      {
        id: 'seat-b-3',
        row: 'B',
        number: 3,
        colSpan: 1,
        type: 'standard',
        status: 'available',
        price: 90000,
      },
    ];

    render(
      <StatefulSeatMapHarness rows={['A', 'B']} seats={seats} onLimitReached={onLimitReached} />,
    );

    const soldSeat = screen.getByRole('button', { name: /A9/ });
    const heldSeat = screen.getByRole('button', { name: /A10/ });
    expect(soldSeat).toBeDisabled();
    expect(heldSeat).toBeDisabled();

    // Chọn B2, bỏ trống B1 (sát tường) -> cảnh báo ghế lẻ B1
    await user.click(screen.getByRole('button', { name: /B2,/ }));
    expect(screen.getByRole('alert').textContent).toContain('B1');
    expect(screen.getByRole('button', { name: /B1,/ })).toHaveAttribute('data-warning', 'true');

    // Chọn thêm 7 ghế ở hàng A (tổng 8 ghế) rồi bấm ghế thứ 9 (A8) -> bị chặn
    for (let num = 1; num <= 7; num += 1) {
      await user.click(screen.getByRole('button', { name: new RegExp(`A${num},`) }));
    }
    const ninthSeat = screen.getByRole('button', { name: /A8,/ });
    await user.click(ninthSeat);
    expect(ninthSeat).toHaveAttribute('aria-pressed', 'false');
    expect(onLimitReached).toHaveBeenCalledWith(8);
  });

  it('DataTable: lọc, đổi chiều sắp xếp và chuyển trang cập nhật đúng qua userEvent', async () => {
    const user = userEvent.setup();
    const queries = [];

    render(
      <MemoryRouter initialEntries={['/admin/test?page=2']}>
        <StatefulDataTableHarness onQueryChange={(q) => queries.push(q)} />
      </MemoryRouter>,
    );

    // Chuyển trang sau (2 -> 3)
    await user.click(screen.getByRole('button', { name: /Trang sau/i }));
    expect(queries.at(-1).page).toBe(3);

    // Chọn bộ lọc -> reset về trang 1
    await user.selectOptions(screen.getByLabelText('Trạng thái'), 'on_sale');
    expect(queries.at(-1)).toMatchObject({ page: 1, status: 'on_sale' });

    // Bấm cột sắp xếp -> đặt sort & trang 1
    await user.click(screen.getByRole('button', { name: /Tên/i }));
    expect(queries.at(-1)).toMatchObject({ page: 1, sort: 'name:asc' });
  });
});
