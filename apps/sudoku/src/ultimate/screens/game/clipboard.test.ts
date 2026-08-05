import { copyTextToClipboard } from './clipboard';

describe('copyTextToClipboard', () => {
  it('uses the async clipboard API when it works', async () => {
    const writeText = jest.fn(async () => {});
    await expect(copyTextToClipboard('hello', { writeText })).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('falls back to the legacy copy when the clipboard API rejects', async () => {
    const writeText = jest.fn(async () => {
      throw new Error('not allowed');
    });
    const legacyCopy = jest.fn(() => true);
    await expect(copyTextToClipboard('hello', { writeText, legacyCopy })).resolves.toBe(true);
    expect(legacyCopy).toHaveBeenCalledWith('hello');
  });

  it('reports failure rather than throwing when both paths fail', async () => {
    const writeText = jest.fn(async () => {
      throw new Error('not allowed');
    });
    const legacyCopy = jest.fn(() => {
      throw new Error('no execCommand');
    });
    await expect(copyTextToClipboard('hello', { writeText, legacyCopy })).resolves.toBe(false);
  });

  it('reports failure when the browser offers nothing', async () => {
    await expect(copyTextToClipboard('hello', {})).resolves.toBe(false);
  });

  it('reports failure when the legacy copy says it did not copy', async () => {
    await expect(copyTextToClipboard('hello', { legacyCopy: () => false })).resolves.toBe(false);
  });

  it('does not claim to have copied nothing', async () => {
    const writeText = jest.fn(async () => {});
    await expect(copyTextToClipboard('', { writeText })).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});
