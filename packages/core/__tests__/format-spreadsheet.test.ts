// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildFormatRequests } = require('../../../scripts/format-spreadsheet');

const header = ['testId', ' disabledUntil ', 'notes'];
const sheet = { properties: { sheetId: 7 } };

describe('format-spreadsheet', () => {
  it('targets the disabledUntil column below the header', () => {
    const [format, validation] = buildFormatRequests(sheet, header);
    const range = { sheetId: 7, startRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 };
    expect(format.repeatCell.range).toEqual(range);
    expect(validation.setDataValidation.range).toEqual(range);
  });

  it('replaces only its own colour rules when run again', () => {
    const added = buildFormatRequests(sheet, header)
      .filter((r: any) => r.addConditionalFormatRule)
      .map((r: any) => r.addConditionalFormatRule.rule);
    const mine = { booleanRule: { condition: { values: [{ userEnteredValue: 'x' }] } } };

    const again = buildFormatRequests(
      { ...sheet, conditionalFormats: [added[0], mine, added[1]] },
      header,
    );
    expect(again.slice(0, 2)).toEqual([
      { deleteConditionalFormatRule: { sheetId: 7, index: 2 } },
      { deleteConditionalFormatRule: { sheetId: 7, index: 0 } },
    ]);
    expect(again.filter((r: any) => r.deleteConditionalFormatRule)).toHaveLength(2);
  });

  it('fails without a disabledUntil column', () => {
    expect(() => buildFormatRequests(sheet, ['testId'])).toThrow('disabledUntil');
  });
});
