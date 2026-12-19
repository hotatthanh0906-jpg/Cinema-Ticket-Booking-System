import { describe, expect, it } from 'vitest';
import App from '../src/app/App.jsx';

describe('Web App shell', () => {
  it('xuất component App hợp lệ', () => {
    expect(typeof App).toBe('function');
  });
});
