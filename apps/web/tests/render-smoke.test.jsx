import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function CounterDemo() {
  const [count, setCount] = useState(0);

  return (
    <div>
      <p data-testid="count-text">Số ghế đã chọn: {count}</p>
      <button type="button" onClick={() => setCount((prev) => prev + 1)}>
        Chọn thêm ghế
      </button>
    </div>
  );
}

describe('Web component test tooling (jsdom + RTL)', () => {
  it('render component, xử lý sự kiện click và kiểm tra matcher jest-dom', async () => {
    const user = userEvent.setup();
    render(<CounterDemo />);

    const status = screen.getByTestId('count-text');
    expect(status).toBeInTheDocument();
    expect(status).toHaveTextContent('Số ghế đã chọn: 0');

    await user.click(screen.getByRole('button', { name: 'Chọn thêm ghế' }));
    expect(status).toHaveTextContent('Số ghế đã chọn: 1');
  });
});
