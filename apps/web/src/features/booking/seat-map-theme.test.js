import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.resolve(__dirname, 'seat-map.css');
const css = fs.readFileSync(cssPath, 'utf8');

/**
 * Lưu ý: File test này chỉ là hàng rào tự động chống màu/font cố định quay lại
 * trong seat-map.css, không thay thế cho việc kiểm tra bằng mắt ở cả hai chế độ sáng/tối.
 */
describe('seat-map.css theme tokens guard', () => {
  it('1. only uses font-family: inherit (no hardcoded font families)', () => {
    const matches = [...css.matchAll(/font-family\s*:\s*([^;]+);/gi)];
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches) {
      expect(match[1].trim()).toBe('inherit');
    }
  });

  it('2. defines a .dark .seat-map override block', () => {
    expect(css).toMatch(/\.dark\s+\.seat-map\s*\{[\s\S]*?--seat-vip-ring\s*:/);
    expect(css).toMatch(/\.dark\s+\.seat-map\s*\{[\s\S]*?--seat-couple-ring\s*:/);
  });

  it('3. uses all required theme tokens from styles.css', () => {
    const requiredTokens = [
      '--primary',
      '--primary-foreground',
      '--muted',
      '--border',
      '--destructive',
      '--ring',
    ];
    for (const token of requiredTokens) {
      expect(css).toContain(`var(${token}`);
    }
  });

  it('4. restricts literal colors to var(--token, fallback) or local variable declarations in .seat-map / .dark .seat-map', () => {
    const colorPattern = /#[0-9a-fA-F]{3,8}\b|rgb\([^)]*\)|hsl\([^)]*\)|oklch\([^)]*\)/gi;
    const blocks = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)];

    for (const [, rawSelector, body] of blocks) {
      const selector = rawSelector.trim();
      const isThemeScope = selector === '.seat-map' || selector === '.dark .seat-map';
      const lines = body
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('/*') && !line.startsWith('*'));

      for (const line of lines) {
        if (!colorPattern.test(line)) {
          continue;
        }
        colorPattern.lastIndex = 0;

        if (isThemeScope && line.startsWith('--seat-')) {
          continue;
        }

        // Outside local variable declarations on .seat-map / .dark .seat-map,
        // literal colors must only appear as fallbacks inside var(--token, ...).
        const strippedVarFallbacks = line.replace(/var\(--[a-z0-9-]+\s*,\s*[^)]+\)/gi, '');
        expect(
          strippedVarFallbacks,
          `Unexpected hardcoded color in "${selector}": ${line}`,
        ).not.toMatch(colorPattern);
      }
    }
  });

  it('5. uses --muted-foreground for available and held seat borders', () => {
    expect(css).toMatch(/--seat-available-border\s*:\s*var\(--muted-foreground\s*,/);
    expect(css).toMatch(/--seat-held-border\s*:\s*var\(--muted-foreground\s*,/);
  });
});
