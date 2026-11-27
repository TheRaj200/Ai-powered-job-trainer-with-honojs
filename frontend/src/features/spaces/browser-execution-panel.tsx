import { useEffect, useRef, useState } from 'react';
import type { SampleResult } from '@interview-trainer/contracts';
type Samples = { input: string; output: string }[];
type LocalRun = { code: string; version: number; samples: Samples; results: SampleResult[] };
const labels = {
  passed: 'Passed',
  wrong_output: 'Wrong output',
  runtime_error: 'JavaScript error',
  timeout: 'Time limit',
  compile_error: 'Syntax error',
};
export function BrowserExecutionPanel({
  code,
  version,
  samples,
  disabled,
}: {
  code: string;
  version: number;
  samples: Samples;
  disabled: boolean;
}) {
  const [latest, setLatest] = useState<LocalRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  useEffect(() => {
    if (disabled) active.current?.abort();
  }, [disabled]);
  async function run() {
    if (active.current || disabled) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    setProgress(0);
    const snapshot = { code, version, samples: samples.map((s) => ({ ...s })) };
    try {
      const { runBrowserSamples } = await import('./browser-runner');
      const results = await runBrowserSamples(
        snapshot.code,
        snapshot.samples,
        controller.signal,
        setProgress,
      );
      if (active.current === controller && !controller.signal.aborted)
        setLatest({ ...snapshot, results });
    } catch (e) {
      if (active.current === controller)
        setError(e instanceof Error ? e.message : 'Browser run failed. Your code is unchanged.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="execution-panel" aria-label="Sample execution">
      <div className="section-heading">
        <h3>Sample tests</h3>
        <div>
          <button
            type="button"
            className="secondary"
            disabled={disabled || busy || !code.trim()}
            onClick={() => void run()}
          >
            {busy ? 'Running samples…' : 'Run samples'}
          </button>
          {busy && (
            <button type="button" className="quiet" onClick={() => active.current?.abort()}>
              Cancel run
            </button>
          )}
        </div>
      </div>
      <p className="muted">
        Runs on this device. No execution API charge. Code stays here until you save or submit.
      </p>
      <details>
        <summary>JavaScript input and limits</summary>
        <p>
          Use <code>input</code> for the full sample input, <code>readline()</code> for one line,
          and <code>console.log()</code> or <code>print()</code> for output.
        </p>
        <pre>
          {
            'const numbers = input.trim().split(/\\s+/).map(Number);\nconsole.log(numbers.reduce((sum, n) => sum + n, 0));'
          }
        </pre>
        <p>
          Synchronous JavaScript only. Node.js imports, npm, DOM, network and timers are
          unavailable. Each sample has a 2-second engine limit, a 3-second worker watchdog, a 64 MiB
          WebAssembly memory cap and an 8,000-character output limit.
        </p>
      </details>
      {busy && (
        <p role="status">
          {progress
            ? `Running sample ${progress} of ${samples.length}…`
            : 'Loading browser runner…'}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {latest && (
        <>
          <p role="status">
            {latest.results.filter((r) => r.status === 'passed').length} / {latest.results.length}{' '}
            samples passed.
          </p>
          {(latest.code !== code ||
            latest.version !== version ||
            JSON.stringify(latest.samples) !== JSON.stringify(samples)) && (
            <p className="notice-strip">
              These results belong to earlier code or task version. Run again to check your current
              code.
            </p>
          )}
          <details>
            <summary>Code used for this run · task v{latest.version}</summary>
            <pre>{latest.code}</pre>
          </details>
          {latest.results.map((result, i) => (
            <details key={i} open={result.status !== 'passed'}>
              <summary>
                Sample {i + 1} · {labels[result.status]}
              </summary>
              <h4>Input</h4>
              <pre>{latest.samples[i]?.input || '(empty)'}</pre>
              <h4>Expected output</h4>
              <pre>{latest.samples[i]?.output || '(empty)'}</pre>
              <h4>Your output</h4>
              <pre>{result.stdout || '(empty)'}</pre>
              {result.stderr && (
                <>
                  <h4>Runner message</h4>
                  <pre>{result.stderr}</pre>
                </>
              )}
            </details>
          ))}
          <p className="muted">
            Browser sample results are temporary and not server-verified. They do not change your
            preparation progress.
          </p>
        </>
      )}
    </section>
  );
}
