// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildMessage } = require('../../../scripts/notify-expiring');

describe('notify-expiring', () => {
  const rows = [
    ['testId', 'disabledUntil', 'owner'],
    ['late', '2026-01-17', 'ann'],
    ['today <!channel>', '2026-01-10', 'ann'],
    ['no owner', '2026-01-12'],
    ['expired', '2026-01-09', 'ann'],
    ['far', '2026-01-18', 'ann'],
    ['bad', 'soon', 'ann'],
    ['', '2026-01-11', 'ann'],
  ];

  it('lists what ends within the window, grouped by owner and escaped', () => {
    expect(buildMessage(rows, '2026-01-10', 7)).toBe(
      [
        '*Skipper: quarantines ending by 2026-01-17*',
        '',
        '*ann*',
        '• 2026-01-10 — today &lt;!channel&gt;',
        '• 2026-01-17 — late',
        '',
        '*No owner*',
        '• 2026-01-12 — no owner',
      ].join('\n'),
    );
  });

  it('is silent when nothing expires, and works without an owner column', () => {
    expect(buildMessage(rows, '2026-02-01', 7)).toBeNull();
    const plain = [['testId', 'disabledUntil'], ['a', '2026-01-10']];
    expect(buildMessage(plain, '2026-01-10', 0)).toContain('*No owner*');
  });
});
