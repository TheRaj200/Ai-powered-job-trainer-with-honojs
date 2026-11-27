import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { executionsResponseSchema, executionSchema } from '@interview-trainer/contracts';
import { api } from '../../lib/api';
import { useAuth } from '../auth/auth-context';
import { BrowserExecutionPanel } from './browser-execution-panel';

type ExecutionProps = {
  spaceId: string;
  taskId: string;
  memberId: string;
  version: number;
  code: string;
  disabled: boolean;
  samples: { input: string; output: string }[];
};
export function ExecutionPanel(props: ExecutionProps) {
  const [mode, setMode] = useState<'browser' | 'server'>('browser');
  return (
    <>
      <details className="execution-settings">
        <summary>Execution settings</summary>
        <label>
          Run with
          <select
            aria-label="Run with"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'browser' | 'server')}
          >
            <option value="browser">Browser · free on this device</option>
            <option value="server">Server · optional Judge0 service</option>
          </select>
        </label>
      </details>
      {mode === 'browser' ? (
        <BrowserExecutionPanel {...props} />
      ) : (
        <ServerExecutionPanel {...props} />
      )}
    </>
  );
}

function ServerExecutionPanel({
  spaceId,
  taskId,
  memberId,
  version,
  code,
  disabled,
}: {
  spaceId: string;
  taskId: string;
  memberId: string;
  version: number;
  code: string;
  disabled: boolean;
}) {
  const { session } = useAuth();
  const client = useQueryClient();
  const path = `/executions/${spaceId}/${taskId}`;
  const queryKey = ['resource', session?.user.id, 'executions', spaceId, taskId, memberId];
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) =>
      executionsResponseSchema.parse(
        await api(`${path}?memberId=${encodeURIComponent(memberId)}`, { signal }),
      ),
    refetchInterval: (q) =>
      ['queued', 'processing'].includes(q.state.data?.latest?.status ?? '') ? 1500 : false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const denied =
    query.error && 'status' in query.error && [401, 403, 404].includes(Number(query.error.status));
  const latest = denied ? null : query.data?.latest;
  const running = latest?.status === 'queued' || latest?.status === 'processing';
  async function run() {
    if (busy) return;
    setBusy(true);
    setError('');
    const signature = JSON.stringify([version, code]);
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    try {
      const result = executionSchema.parse(
        await api(path, {
          method: 'POST',
          body: JSON.stringify({ version, code, idempotencyKey: pending.current.key }),
        }),
      );
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, { enabled: true, latest: result });
      pending.current = null;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Run failed. Your code is still here.');
    } finally {
      setBusy(false);
    }
  }
  const labels = {
    passed: 'Passed',
    wrong_output: 'Wrong output',
    runtime_error: 'Runtime error',
    timeout: 'Time limit',
    compile_error: 'Compilation error',
  };
  return (
    <section className="execution-panel" aria-label="Sample execution">
      <div className="section-heading">
        <h3>Sample tests</h3>
        <button
          type="button"
          className="secondary"
          disabled={disabled || busy || running || !code.trim() || !query.data?.enabled || !!denied}
          onClick={() => void run()}
        >
          {busy ? 'Queuing…' : running ? 'Running samples…' : 'Run samples'}
        </button>
      </div>
      {query.isPending && <p role="status">Checking code runner…</p>}
      {query.data?.enabled ? (
        <p className="muted">
          Code and sample inputs go to the runner. This does not save or submit your answer.
        </p>
      ) : (
        query.data && (
          <p className="muted">
            Code runner is not configured. Save or submit your code for AI review.
          </p>
        )
      )}
      {(error || query.error) && (
        <p role="alert">
          {error || 'Could not load execution results.'}{' '}
          {query.error && (
            <button className="quiet" onClick={() => void query.refetch()}>
              Refresh results
            </button>
          )}
        </p>
      )}
      {latest && (
        <>
          <p role="status">
            {running
              ? latest.status === 'queued'
                ? 'Queued — waiting for the runner.'
                : 'Running sample tests…'
              : latest.status === 'failed'
                ? latest.error
                : `${latest.results.filter((r) => r.status === 'passed').length} / ${latest.results.length} samples passed.`}
          </p>
          {(latest.code !== code || latest.version !== version) && (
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
            Public samples only. Passing these does not prove the solution passes all edge cases.
            Run history is retained for seven days.
          </p>
        </>
      )}
    </section>
  );
}
