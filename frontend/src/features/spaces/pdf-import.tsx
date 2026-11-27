import { useEffect, useRef, useState } from 'react';
import { post } from './spaces-ui';

export function PdfImport({
  spaceId,
  revision,
  disabled,
  remaining,
  onSaved,
  onPending,
}: {
  spaceId: string;
  revision: number;
  disabled: boolean;
  remaining: number;
  onSaved: () => void;
  onPending: (pending: boolean) => void;
}) {
  const abort = useRef<AbortController | null>(null);
  const [fileName, setFileName] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [pages, setPages] = useState(0);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    onPending(reading || !!text);
  }, [reading, text, onPending]);
  async function select(file: File | undefined) {
    if (!file) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setText('');
    setFileName(file.name);
    setTitle(file.name.replace(/\.pdf$/i, '').slice(0, 120));
    setError('');
    setWarning('');
    setReading(true);
    setStatus('Reading PDF…');
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('Choose a PDF smaller than 30 MB.');
      const { extractPdf } = await import('./pdf-extract');
      const result = await extractPdf(file, controller.signal, (page, total) => {
        if (!controller.signal.aborted) setStatus(`Reading page ${page} of ${total}…`);
      });
      if (controller.signal.aborted) return;
      setText(result.text);
      setPages(result.pages);
      setStatus('Text ready for review.');
      setWarning(
        [
          result.truncated
            ? 'Only the first 12,000 characters were extracted. Review the cutoff or import a shorter PDF.'
            : '',
          result.unreadable.length
            ? `No text found on pages ${result.unreadable.join(', ')}. Images and scanned text need OCR.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : 'Could not read this PDF. Try another file.');
        setStatus('');
      }
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }
  async function save() {
    setSaving(true);
    setError('');
    try {
      await post(`/roadmaps/${spaceId}/materials`, {
        expectedRevision: revision,
        material: {
          title: title.trim(),
          kind: 'pdf',
          text: text.trim(),
          url: '',
          pdf: { fileName: fileName.slice(0, 255), pages },
        },
      });
      onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not save. Your extracted text is still here.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="pdf-import" aria-label="PDF import">
      <div className="pdf-import-heading">
        <div>
          <h3>Import a PDF</h3>
          <p>Text-based PDF · up to 30 MB / 50 pages</p>
        </div>
        <label className="pdf-file-label">
          Choose PDF
          <input
            aria-label="Choose PDF"
            type="file"
            accept="application/pdf,.pdf"
            disabled={disabled || saving}
            onChange={(e) => {
              void select(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <p className="muted">
        Review the extracted text before saving. Only text and filename are saved; the original PDF
        stays on your device.
      </p>
      {status && <p role="status">{status}</p>}
      {reading && (
        <button
          type="button"
          onClick={() => {
            abort.current?.abort();
            setReading(false);
            setStatus('Import cancelled.');
          }}
        >
          Cancel import
        </button>
      )}
      {warning && <p className="notice-strip">{warning}</p>}
      {error && <p role="alert">{error}</p>}
      {text && (
        <div className="prep-form">
          <label>
            PDF source title
            <input
              value={title}
              maxLength={120}
              disabled={disabled || saving}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Extracted PDF text
            <textarea
              value={text}
              maxLength={12000}
              disabled={disabled || saving}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p className="muted">
            {text.length.toLocaleString()} characters · {remaining.toLocaleString()} available in
            this library
          </p>
          {text.length > remaining && (
            <p role="alert">Shorten the text or remove another source before saving.</p>
          )}
          <button
            type="button"
            disabled={
              disabled ||
              saving ||
              reading ||
              !title.trim() ||
              !text.trim() ||
              text.length > remaining
            }
            onClick={() => void save()}
          >
            {saving ? 'Saving PDF text…' : 'Save PDF material'}
          </button>
        </div>
      )}
    </section>
  );
}
