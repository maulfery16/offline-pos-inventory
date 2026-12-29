import { describe, expect, it, vi } from 'vitest';
import type { ExportDocument } from '../document';
import { runExportDocument, type ExportRunnerDeps, type PrintTarget } from '../runner';

const doc: ExportDocument = {
  title: 'Laporan Uji',
  filename: 'laporan-uji',
  sections: [{ headers: ['Nama', 'Qty'], rows: [['Gula', 2]] }],
};

function makeDeps(overrides: Partial<ExportRunnerDeps> = {}) {
  const win: PrintTarget = {
    close: vi.fn(),
    focus: vi.fn(),
    document: { write: vi.fn(), close: vi.fn() },
  };
  const deps: ExportRunnerDeps = {
    openPrintWindow: vi.fn(() => win),
    downloadCsv: vi.fn(),
    downloadXlsx: vi.fn(async () => {}),
    writePrint: vi.fn(),
    notifyError: vi.fn(),
    ...overrides,
  };
  return { deps, win };
}

describe('runExportDocument', () => {
  it('shows an error and does not build when the print popup is blocked', async () => {
    const { deps } = makeDeps({ openPrintWindow: vi.fn(() => null) });
    const build = vi.fn(() => doc);

    await runExportDocument('print', build, deps);

    expect(deps.notifyError).toHaveBeenCalledWith(
      'Popup diblokir. Izinkan popup untuk mencetak laporan.',
    );
    expect(build).not.toHaveBeenCalled();
    expect(deps.writePrint).not.toHaveBeenCalled();
  });

  it('closes the opened tab when the document build returns null', async () => {
    const { deps, win } = makeDeps();

    await runExportDocument('print', () => null, deps);

    expect(win.close).toHaveBeenCalledTimes(1);
    expect(deps.writePrint).not.toHaveBeenCalled();
    expect(deps.notifyError).not.toHaveBeenCalled();
  });

  it('closes the opened tab and reports build errors', async () => {
    const { deps, win } = makeDeps();

    await runExportDocument(
      'print',
      async () => {
        throw new Error('Gagal memuat data');
      },
      deps,
    );

    expect(win.close).toHaveBeenCalledTimes(1);
    expect(deps.notifyError).toHaveBeenCalledWith('Gagal memuat data');
  });

  it('reports an error if opening the print tab throws', async () => {
    const { deps } = makeDeps({
      openPrintWindow: vi.fn(() => {
        throw new Error('Popup diblokir browser');
      }),
    });

    await runExportDocument('print', () => doc, deps);

    expect(deps.notifyError).toHaveBeenCalledWith('Popup diblokir browser');
    expect(deps.writePrint).not.toHaveBeenCalled();
  });

  it('writes the print document without closing the tab on success', async () => {
    const { deps, win } = makeDeps();

    await runExportDocument('print', () => doc, deps);

    expect(deps.writePrint).toHaveBeenCalledWith(win, doc);
    expect(win.close).not.toHaveBeenCalled();
    expect(deps.notifyError).not.toHaveBeenCalled();
  });

  it('downloads CSV and XLSX documents', async () => {
    const { deps } = makeDeps();

    await runExportDocument('csv', () => doc, deps);
    await runExportDocument('xlsx', async () => doc, deps);

    expect(deps.downloadCsv).toHaveBeenCalledWith(doc);
    expect(deps.downloadXlsx).toHaveBeenCalledWith(doc);
    expect(deps.openPrintWindow).not.toHaveBeenCalled();
  });
});
