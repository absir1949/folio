import { describe, expect, it } from 'vitest';
import { rewritePromotedRootLinks, stripFrontmatterId } from './spacePromote.js';

describe('server/spacePromote helpers', () => {
  it('strips id from YAML frontmatter while keeping other keys intact', () => {
    const input = '---\nid: 01ABC\nicon: "🚀"\ntags:\n  - product\n---\n\n# Orbia\n';
    expect(stripFrontmatterId(input)).toBe('---\nicon: "🚀"\ntags:\n  - product\n---\n\n# Orbia\n');
  });

  it('drops an empty frontmatter block when id was the only key', () => {
    const input = '---\nid: 01ABC\n---\n# Orbia\n';
    expect(stripFrontmatterId(input)).toBe('# Orbia\n');
  });

  it('rewrites relative child links when promoting a leaf page to space root', () => {
    const md = '# Orbia\n\n- [Philosophy](./orbia/philosophy.md)\n- [Plan](orbia/plan.md)\n- [External](https://example.com/orbia/x)\n';
    expect(rewritePromotedRootLinks(md, 'orbia')).toBe(
      '# Orbia\n\n- [Philosophy](./philosophy.md)\n- [Plan](./plan.md)\n- [External](https://example.com/orbia/x)\n',
    );
  });
});
